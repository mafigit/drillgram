//! SysML v2's views as drillgram's views (SysML 8/10, `packages/model/src/sysml/views.ts` and
//! `viewData.ts`): a view's SysML data (`View.sysml`, JSON in the order the model writes it), tidied
//! as the model tidies it, its notation by its rendering or type, the boxes it exposes as its cards;
//! the data edited, with what its filters say of its boxes; a view moved to another box.

use std::borrow::Cow;

use serde_json::{Map, Value};

use crate::boxes::{self, CARD, find_view};
use crate::event::{Applied, NotApplied};
use crate::js;
use crate::model::{ModelObject, Point, Size, View, Workspace};
use crate::quick::{HashMap, HashSet};

/// `SYSML_VIEW_METACLASSES`.
pub(crate) const SYSML_VIEW_METACLASSES: &[&str] = &["ViewUsage", "ViewDefinition"];

/// `said`: a text with more than spaces, on one line.
fn said(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|t| !js::trim(t).is_empty() && !t.contains(['\r', '\n']))
}

/// `text.replace(/\s*[\r\n]+\s*/g, ' ')`: each run of spaces with a line break in it one space.
fn one_line(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut run = String::new();
    let flush = |run: &mut String, out: &mut String| {
        if run.contains(['\r', '\n']) {
            out.push(' ');
        } else {
            out.push_str(run);
        }
        run.clear();
    };
    for c in text.chars() {
        if js::is_space(c) {
            run.push(c);
        } else {
            flush(&mut run, &mut out);
            out.push(c);
        }
    }
    flush(&mut run, &mut out);
    out
}

/// An origin that names an element: a source, a path of member indexes, a qualified name or none.
fn origin_names_one(origin: &Value) -> bool {
    let Some(origin) = origin.as_object() else {
        return false;
    };
    let path_ok = origin
        .get("path")
        .and_then(Value::as_array)
        .is_some_and(|path| {
            !path.is_empty()
                && path.iter().all(|index| {
                    index
                        .as_f64()
                        .is_some_and(|n| n.is_finite() && n.fract() == 0.0 && n >= 0.0)
                })
        });
    said(origin.get("source"))
        && path_ok
        && origin
            .get("qualifiedName")
            .is_none_or(|name| said(Some(name)))
}

/// `tidySysmlView`: a view's SysML data as the model keeps it; none for what is no SysML view.
pub fn tidy_view(value: &Value) -> Option<Value> {
    let map = value.as_object()?;
    let metaclass = map
        .get("metaclass")
        .and_then(Value::as_str)
        .filter(|m| SYSML_VIEW_METACLASSES.contains(m))?;
    let one = |key: &str| {
        map.get(key)
            .and_then(Value::as_str)
            .map(|t| js::trim(&one_line(t)).to_string())
            .filter(|t| !t.is_empty())
    };
    let list = |key: &str, trim: bool| -> Vec<Value> {
        map.get(key)
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|t| !js::trim(t).is_empty())
                    .map(|t| Value::String(if trim { js::trim(t) } else { t }.to_string()))
                    .collect()
            })
            .unwrap_or_default()
    };
    let doc = map
        .get("doc")
        .and_then(Value::as_str)
        .map(js::trim)
        .filter(|t| !t.is_empty());
    let undecided: Vec<Value> = map
        .get("undecided")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_object)
                .filter(|one| {
                    said(one.get("box")) && said(one.get("filter")) && said(one.get("why"))
                })
                .map(|one| {
                    let mut kept = Map::new();
                    for key in ["box", "filter", "why"] {
                        kept.insert(key.to_string(), one[key].clone());
                    }
                    Value::Object(kept)
                })
                .collect()
        })
        .unwrap_or_default();
    let origin = map.get("origin").filter(|o| origin_names_one(o));
    let mut out = Map::new();
    out.insert("metaclass".into(), Value::String(metaclass.to_string()));
    for key in ["type", "render", "within"] {
        if let Some(text) = one(key) {
            out.insert(key.into(), Value::String(text));
        }
    }
    if map.get("moved") == Some(&Value::Bool(true)) {
        out.insert("moved".into(), Value::Bool(true));
    }
    let lists = |key: &str, items: Vec<Value>, out: &mut Map<String, Value>| {
        if !items.is_empty() {
            out.insert(key.into(), Value::Array(items));
        }
    };
    lists("filters", list("filters", true), &mut out);
    lists("viewpoints", list("viewpoints", true), &mut out);
    if let Some(doc) = doc {
        out.insert("doc".into(), Value::String(doc.to_string()));
    }
    lists("aliases", list("aliases", true), &mut out);
    if let Some(origin) = origin {
        out.insert("origin".into(), origin.clone());
    }
    lists("unmapped", list("unmapped", false), &mut out);
    lists("undecided", undecided, &mut out);
    Some(Value::Object(out))
}

/// `lastName`: the last name of a qualified name as written, unquoted.
fn last_name(text: Option<&str>) -> Option<String> {
    let text = text?;
    let allowed = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | ':' | '\'' | ' ');
    if text.is_empty() || !text.chars().all(allowed) {
        return None;
    }
    let last = js::trim(text.split("::").last().unwrap_or_default());
    if last.len() >= 2 && last.starts_with('\'') && last.ends_with('\'') {
        return Some(last[1..last.len() - 1].to_string());
    }
    Some(last.to_string())
}

/// What a table of the model says of a name.
fn looked_up(name: Option<String>, table: &[(&str, &'static str)]) -> Option<&'static str> {
    let name = name?;
    let found = table.iter().find(|(key, _)| *key == name);
    found.map(|(_, notation)| *notation)
}

/// `RENDER_NOTATION` and `VIEW_DEF_NOTATION`: the notations the standard renderings and view definitions stand for.
const RENDER: &[(&str, &str)] = &[
    ("asTreeDiagram", "sysmlGeneral"),
    ("asInterconnectionDiagram", "sysmlInterconnection"),
];
const VIEW_DEF: &[(&str, &str)] = &[
    ("GeneralView", "sysmlGeneral"),
    ("gv", "sysmlGeneral"),
    ("InterconnectionView", "sysmlInterconnection"),
    ("iv", "sysmlInterconnection"),
    ("ActionFlowView", "sysmlActionFlow"),
    ("afv", "sysmlActionFlow"),
    ("StateTransitionView", "sysmlStateTransition"),
    ("stv", "sysmlStateTransition"),
    ("SequenceView", "sysmlSequence"),
    ("sv", "sysmlSequence"),
];

/// `sysmlViewWritten`: the rendering and the type a view is written with, for its notation: as it says them while
/// they give that notation; else the notation's rendering, or its standard view definition as the type.
#[cfg(feature = "full")]
pub(crate) fn written<'v>(
    sysml: Option<&'v Value>,
    notation: Option<&str>,
) -> [Option<&'v str>; 2] {
    let wanted = notation.unwrap_or("sysmlGeneral");
    let [render, typed] = ["render", "type"].map(|key| sysml?.get(key)?.as_str());
    let said = sysml.map_or("sysmlGeneral", view_notation);
    if said == wanted || !wanted.starts_with("sysml") {
        return [render, typed];
    }
    let own_type = typed.filter(|_| looked_up(last_name(typed), VIEW_DEF).is_none());
    match wanted {
        "sysmlInterconnection" => [Some("Views::asInterconnectionDiagram"), own_type],
        "sysmlActionFlow" => [None, Some("StandardViewDefinitions::ActionFlowView")],
        "sysmlStateTransition" => [None, Some("StandardViewDefinitions::StateTransitionView")],
        "sysmlSequence" => [None, Some("StandardViewDefinitions::SequenceView")],
        _ => [None, own_type],
    }
}

/// `sysmlViewNotation`: the notation a SysML view is drawn in, by its rendering, else by the
/// standard view definition it is typed by, else the general view.
pub fn view_notation(sysml: &Value) -> &'static str {
    let text = |key: &str| sysml.get(key).and_then(Value::as_str);
    looked_up(last_name(text("render")), RENDER)
        .or_else(|| looked_up(last_name(text("type")), VIEW_DEF))
        .unwrap_or("sysmlGeneral")
}

/// `selfAndAround`: the boxes an object stands in, and itself: what a view inside it cannot show.
fn self_and_around(ws: &Workspace, id: Option<&str>) -> HashSet<String> {
    let mut found = HashSet::default();
    let mut at = id.map(str::to_string);
    while let Some(here) = at {
        if !found.insert(here.clone()) {
            break;
        }
        at = boxes::object(ws, &here).and_then(|o| o.parent.clone());
    }
    found
}

/// Where a file or the app places a box on a view (`Partial<DrawnBox>`): each part, where said.
#[derive(Clone, Copy, Default)]
pub(crate) struct Placed {
    x: Option<f64>,
    y: Option<f64>,
    width: Option<f64>,
    height: Option<f64>,
}

/// A place as a file gives it: an object of numbers; what is no object places nothing. A part
/// that is no number the core does not read, and `null` the reference cannot read.
fn placed(value: &Value) -> Applied<Placed> {
    let Some(place) = value.as_object() else {
        return if value.is_null() {
            Err(NotApplied::Odd("a place that is null".into()))
        } else {
            Ok(Placed::default())
        };
    };
    let part = |key: &str| match place.get(key) {
        None => Ok(None),
        Some(Value::Number(n)) => Ok(n.as_f64()),
        Some(_) => Err(NotApplied::Unported(
            "diagramImported: a place of a SysML view that is no number".into(),
        )),
    };
    Ok(Placed {
        x: part("x")?,
        y: part("y")?,
        width: part("width")?,
        height: part("height")?,
    })
}

/// `withCards`: a view's cards at these places, in this order, a card of no place on a grid after
/// them; the connections between them.
fn with_cards(
    ws: &Workspace,
    mut view: View,
    exposes: &[String],
    places: &HashMap<String, Placed>,
) -> View {
    let mut free = 0usize;
    let bottom = places
        .values()
        .map(|p| p.y.unwrap_or(0.0) + p.height.unwrap_or(CARD.height))
        .fold(0.0, f64::max);
    let mut sizes = view.sizes.clone().unwrap_or_default();
    for id in exposes {
        if view.positions.contains_key(id) {
            continue;
        }
        let Some(object) = boxes::object(ws, id) else {
            continue;
        };
        let place = places.get(id).copied().unwrap_or_default();
        let at = match (place.x, place.y) {
            (Some(x), Some(y)) => Point { x, y },
            _ => {
                let at = Point {
                    x: 40.0 + (free % 4) as f64 * (CARD.width + 100.0),
                    y: (if bottom > 0.0 { bottom + 80.0 } else { 40.0 })
                        + (free / 4) as f64 * (CARD.height + 60.0),
                };
                free += 1;
                at
            }
        };
        view.positions.insert(id.clone(), at);
        if let (None, Some(width), Some(height)) = (
            crate::uml::own_size_of(Some(object)),
            place.width,
            place.height,
        ) && (width != CARD.width || height != CARD.height)
        {
            sizes.insert(id.clone(), Size { width, height });
        }
    }
    if !sizes.is_empty() {
        view.sizes = Some(sizes);
    }
    let shown: HashSet<String> = view.connections.iter().cloned().collect();
    let more: Vec<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| {
            !shown.contains(&c.id)
                && view.positions.contains_key(&c.from)
                && view.positions.contains_key(&c.to)
        })
        .map(|c| c.id.clone())
        .collect();
    view.connections.extend(more);
    view
}

/// The ids of a list of an event that are texts; what is no text is no box's.
fn texts_of(list: &[Value]) -> Vec<String> {
    list.iter()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect()
}

/// `withSysmlViewData`: a view just added given SysML data and the boxes it exposes, its notation
/// as its rendering or type says. Unchanged for data that is no SysML view.
pub fn with_view_data<'a>(
    ws: &'a Workspace,
    view_id: &str,
    sysml: Option<&Value>,
    exposes: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let usage = serde_json::json!({ "metaclass": "ViewUsage" });
    let data = match sysml {
        None | Some(Value::Null) => tidy_view(&usage),
        Some(given) => tidy_view(given),
    };
    let Some(data) = data else {
        return Ok(Cow::Borrowed(ws));
    };
    let exposes = match exposes {
        None => Vec::new(),
        Some(Value::Array(list)) => texts_of(list),
        Some(_) => return Err(NotApplied::Odd("what a view exposes is no list".into())),
    };
    let around = self_and_around(ws, view.scope.as_deref());
    let shown: Vec<String> = exposes
        .into_iter()
        .filter(|id| boxes::object(ws, id).is_some() && !around.contains(id))
        .collect();
    let mut next = view.clone();
    next.notation = Some(view_notation(&data).to_string());
    next.sysml = Some(data);
    let next = with_cards(ws, next, &shown, &HashMap::default());
    let mut out = ws.clone();
    for one in out.views.iter_mut().filter(|one| one.id == view_id) {
        *one = next.clone().into();
    }
    Ok(Cow::Owned(out))
}

/// A list of a view's SysML data as `sameList` reads it: none is an empty one.
fn list_of<'v>(sysml: &'v Value, key: &str) -> Cow<'v, [Value]> {
    match sysml.get(key) {
        Some(Value::Array(items)) => Cow::Borrowed(items.as_slice()),
        None | Some(Value::Null) => Cow::Owned(Vec::new()),
        Some(other) => Cow::Owned(vec![other.clone()]),
    }
}

/// `sysmlViewMetaclassProblem`: why a view cannot become a view def, in words; nothing where it can,
/// and a view def becomes a view whenever.
pub(crate) fn metaclass_problem(view: &View, wanted: &Value) -> Option<String> {
    let before = view.sysml.as_ref().and_then(|sysml| sysml.get("metaclass"));
    let refused = wanted.as_str() == Some("ViewDefinition")
        && before.and_then(Value::as_str) != Some("ViewDefinition")
        && !view.positions.is_empty();
    refused.then(|| {
        format!(
            "A view def exposes nothing in SysML 2.0: take the boxes off the view \"{}\" first, or keep it a view",
            view.name.as_deref().unwrap_or(&view.id)
        )
    })
}

/// `changedSysmlView`: the SysML data of a view after a change, tidied: a list given replaces the one
/// there, `null` takes a text off.
pub(crate) fn changed_view(view: &View, before: &Value, change: &Value) -> Option<Value> {
    let asked = |key: &str| change.as_object().and_then(|m| m.get(key));
    let pick = |key: &str| match asked(key) {
        None => before.get(key).cloned(),
        Some(Value::Null) => None,
        Some(given) => Some(given.clone()),
    };
    let list = |key: &str| match asked(key) {
        None | Some(Value::Null) => before.get(key).cloned(),
        Some(given) => Some(given.clone()),
    };
    // A view that exposes boxes stays a view (`sysmlViewMetaclassProblem`).
    let metaclass = match asked("metaclass") {
        None => before.get("metaclass").cloned(),
        Some(wanted) => Some(if metaclass_problem(view, wanted).is_some() {
            before.get("metaclass").cloned().unwrap_or(Value::Null)
        } else {
            wanted.clone()
        }),
    };
    let mut wanted = before.as_object().cloned().unwrap_or_default();
    let mut put = |key: &str, value: Option<Value>| match value {
        Some(value) => {
            wanted.insert(key.to_string(), value);
        }
        None => {
            wanted.shift_remove(key);
        }
    };
    put("metaclass", metaclass);
    put("filters", list("filters"));
    put("viewpoints", list("viewpoints"));
    put("aliases", list("aliases"));
    put("type", pick("type"));
    put("render", pick("render"));
    put("doc", pick("doc"));
    tidy_view(&Value::Object(wanted))
}

/// `sameList`: whether a list of two views' SysML data is the same, none and an empty one alike.
pub(crate) fn same_list(a: &Value, b: &Value, key: &str) -> bool {
    list_of(a, key) == list_of(b, key)
}

/// `setSysmlView`: a view's SysML data edited, its notation as its rendering or type now says;
/// with what its filters say (`filtered`), its cards those boxes. Unchanged for a view that is no
/// SysML view, or when nothing changes.
pub fn set_view<'a>(
    ws: &'a Workspace,
    view_id: Option<&Value>,
    change: Option<&Value>,
    filtered: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = view_id
        .and_then(Value::as_str)
        .and_then(|id| find_view(ws, id))
    else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(before) = view.sysml.as_ref() else {
        return Ok(Cow::Borrowed(ws));
    };
    let change = match change {
        None | Some(Value::Null) => {
            return Err(NotApplied::Odd(
                "a SysML view's change that is nothing".into(),
            ));
        }
        Some(change) => change,
    };
    let Some(data) = changed_view(view, before, change) else {
        return Ok(Cow::Borrowed(ws));
    };
    let text = |of: &Value, key: &str| of.get(key).cloned();
    let same = ["filters", "viewpoints", "aliases"]
        .iter()
        .all(|key| same_list(&data, before, key))
        && ["type", "render", "doc", "metaclass"]
            .iter()
            .all(|key| text(&data, key) == text(before, key));
    if same && filtered.is_none() {
        return Ok(Cow::Borrowed(ws));
    }
    let notation = if text(&data, "type") != text(before, "type")
        || text(&data, "render") != text(before, "render")
    {
        Some(view_notation(&data).to_string())
    } else {
        view.notation.clone()
    };
    let undecided = match filtered {
        None => before.get("undecided").cloned(),
        Some(Value::Object(filtered)) => filtered.get("undecided").cloned(),
        Some(_) => {
            return Err(NotApplied::Odd(
                "what a view's filters say is no object".into(),
            ));
        }
    };
    let mut kept = data.as_object().cloned().unwrap_or_default();
    kept.shift_remove("undecided");
    match undecided {
        None => {}
        Some(Value::Array(items)) if items.is_empty() => {}
        Some(items @ Value::Array(_)) => {
            kept.insert("undecided".into(), items);
        }
        Some(Value::Null) => {
            return Err(NotApplied::Odd("undecided boxes that are nothing".into()));
        }
        Some(_) => return Err(boxes::unported("undecided boxes that are no list")),
    }
    let mut next = ws.clone();
    for one in next.views.iter_mut().filter(|one| one.id == view.id) {
        one.sysml = Some(Value::Object(kept.clone()));
        if notation.is_some() {
            one.notation = notation.clone();
        }
    }
    let Some(filtered) = filtered else {
        return Ok(Cow::Owned(next));
    };
    let Some(Value::Array(shown)) = filtered.get("shown") else {
        return Err(NotApplied::Odd(
            "the boxes a view's filters show are no list".into(),
        ));
    };
    let around = self_and_around(ws, view.scope.as_deref());
    let shown: Vec<String> = texts_of(shown)
        .into_iter()
        .filter(|id| boxes::object(ws, id).is_some() && !around.contains(id))
        .collect();
    let off: Vec<String> = view
        .positions
        .keys()
        .filter(|id| !shown.contains(id))
        .cloned()
        .collect();
    let next = boxes::take_cards_off(&next, &view.id, &off).into_owned();
    let now = find_view(&next, &view.id).expect("there").clone();
    let carded = with_cards(&next, now, &shown, &HashMap::default());
    let mut out = next;
    for one in out.views.iter_mut().filter(|one| one.id == view.id) {
        *one = carded.clone().into();
    }
    Ok(Cow::Owned(out))
}

/// `canMoveSysmlView` of the view alone: an added view of SysML data.
pub(crate) fn moves(view: &View) -> bool {
    view.sysml.is_some()
        && view.name.is_some()
        && view.flow.is_none()
        && view.interaction.is_none()
        && view.context.is_none()
}

/// `canMoveSysmlView` of the box alone: one that holds views.
pub(crate) fn holds_views(box_: &ModelObject) -> bool {
    !boxes::is_sticky_note(Some(box_)) && !crate::uml::is_port(Some(box_))
}

/// `canMoveSysmlView`: an added view of SysML data, to a box that is there and holds views, not
/// the one it is of; or to the Overview.
pub(crate) fn can_move(ws: &Workspace, view: &View, into: Option<&str>) -> bool {
    moves(view)
        && view.scope.as_deref() != into
        && into.is_none_or(|into| boxes::object(ws, into).is_some_and(holds_views))
}

/// `moveSysmlView`: a SysML view moved to another box (none: the Overview), with the views inside
/// it, without the cards it cannot show there.
pub fn move_view<'a>(
    ws: &'a Workspace,
    view_id: Option<&Value>,
    into: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = view_id
        .and_then(Value::as_str)
        .and_then(|id| find_view(ws, id))
    else {
        return Ok(Cow::Borrowed(ws));
    };
    let into = match into {
        None => None,
        Some(Value::String(into)) => Some(into.as_str()),
        // No box has another id: no such move.
        Some(_) => return Ok(Cow::Borrowed(ws)),
    };
    if !can_move(ws, view, into) {
        return Ok(Cow::Borrowed(ws));
    }
    let mut moving: Vec<String> = vec![view.id.clone()];
    let mut grew = true;
    while grew {
        grew = false;
        for one in &ws.views {
            let within = one
                .sysml
                .as_ref()
                .and_then(|s| s.get("within"))
                .and_then(Value::as_str);
            if within.is_some_and(|w| moving.iter().any(|m| m == w)) && !moving.contains(&one.id) {
                moving.push(one.id.clone());
                grew = true;
            }
        }
    }
    let hidden = self_and_around(ws, into);
    let mut next = Cow::Borrowed(ws);
    for id in &moving {
        let cards: Vec<String> = find_view(&next, id)
            .map(|v| {
                v.positions
                    .keys()
                    .filter(|card| hidden.contains(*card))
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        next = Cow::Owned(boxes::take_cards_off(&next, id, &cards).into_owned());
    }
    let mut out = next.into_owned();
    for one in out.views.iter_mut().filter(|one| moving.contains(&one.id)) {
        let mut sysml = one.sysml.clone().unwrap_or(Value::Null);
        if one.id == view.id
            && let Some(map) = sysml.as_object_mut()
        {
            map.shift_remove("within");
            map.insert("moved".into(), Value::Bool(true));
        }
        one.sysml = Some(sysml);
        one.scope = into.map(str::to_string);
    }
    Ok(Cow::Owned(out))
}

/// `withSysmlViews`: the SysML views of an imported text as views of the workspace (SysML 8/10),
/// each a view of the box that owns it in the text (of `scope` at the top of the text), or of the
/// Overview where it exposes that box or one around it; the boxes it exposes on it, where the file
/// places them. `ids`: the workspace's id of each element of the diagram.
pub(crate) fn with_sysml_views(
    ws: &mut Workspace,
    views: &[Value],
    ids: &HashMap<&str, String>,
    scope: Option<&str>,
) -> Applied<()> {
    let mut made: Vec<String> = Vec::new();
    for one in views {
        let new_id = |id: &Value| id.as_str().and_then(|id| ids.get(id)).cloned();
        let owner = match one.get("owner") {
            None => scope.map(str::to_string),
            Some(owner) => new_id(owner),
        };
        let exposes: Vec<String> = one
            .get("exposes")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .filter_map(new_id)
            .collect();
        let around = self_and_around(ws, owner.as_deref());
        let at = if exposes.iter().any(|id| around.contains(id)) {
            None
        } else {
            owner
        };
        let mut places = HashMap::default();
        if let Some(given) = one.get("places").and_then(Value::as_object) {
            for (id, place) in given {
                let place = placed(place)?;
                if let Some(id) = ids.get(id.as_str()) {
                    places.insert(id.clone(), place);
                }
            }
        }
        let Some(read) = one.get("sysml").and_then(tidy_view) else {
            return Err(NotApplied::Odd("a SysML view of no SysML view".into()));
        };
        let Value::Object(mut sysml) = read else {
            return Err(NotApplied::Odd("a SysML view of no SysML view".into()));
        };
        // The boxes a filter could not be evaluated for, by their ids in the workspace.
        let undecided: Vec<Value> = match sysml.shift_remove("undecided") {
            Some(Value::Array(entries)) => entries
                .into_iter()
                .filter_map(|mut entry| {
                    let id = new_id(entry.get("box")?)?;
                    entry
                        .as_object_mut()?
                        .insert("box".into(), Value::String(id));
                    Some(entry)
                })
                .collect(),
            _ => Vec::new(),
        };
        if !undecided.is_empty() {
            sysml.insert("undecided".into(), Value::Array(undecided));
        }
        let within = one
            .get("within")
            .and_then(Value::as_f64)
            .and_then(|at| made.get(at as usize))
            .cloned();
        if let Some(within) = within {
            sysml.insert("within".into(), Value::String(within));
        }
        made.push(boxes::next_view_id(ws)?);
        let sysml = Value::Object(sysml);
        let notation = match one.get("notation").and_then(Value::as_str) {
            Some(notation) => notation.to_string(),
            None => view_notation(&sysml).to_string(),
        };
        let view = View {
            id: made.last().cloned().unwrap_or_default(),
            name: one.get("name").and_then(Value::as_str).map(str::to_string),
            scope: at,
            positions: Default::default(),
            connections: Default::default(),
            sizes: None,
            groups: None,
            deployed: None,
            around: None,
            attached: None,
            flow: None,
            notation: Some(notation),
            left_off: None,
            context: None,
            enclosing: None,
            interaction: None,
            sysml: Some(sysml),
        };
        let view = with_cards(ws, view, &exposes, &places);
        ws.views.push(view.into());
    }
    Ok(())
}
