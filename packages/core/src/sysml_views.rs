//! SysML v2's views as drillgram's views (SysML 8/10, `packages/model/src/sysml/views.ts` and
//! `viewData.ts`): a view's SysML data (`View.sysml`, JSON in the order the model writes it), tidied
//! as the model tidies it, its notation by its rendering or type, the boxes it exposes as its cards;
//! the data edited, with what its filters say of its boxes; a view moved to another box.

use std::borrow::Cow;
use std::collections::HashSet;

use serde_json::{Map, Value};

use crate::boxes::{self, CARD, find_view};
use crate::event::{Applied, NotApplied};
use crate::js;
use crate::model::{Point, View, Workspace};

const METACLASSES: &[&str] = &["ViewUsage", "ViewDefinition"];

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
        .filter(|m| METACLASSES.contains(m))?;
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

/// A table of the model looked up as a JavaScript object is: a name of `Object.prototype` finds
/// something, which is no notation, so the general view (`known`).
fn looked_up(name: Option<String>, table: &[(&str, &'static str)]) -> Option<&'static str> {
    let name = name?;
    if let Some((_, notation)) = table.iter().find(|(key, _)| *key == name) {
        return Some(notation);
    }
    js::inherited(&name).then_some("sysmlGeneral")
}

/// `sysmlViewNotation`: the notation a SysML view is drawn in, by its rendering, else by the
/// standard view definition it is typed by, else the general view.
pub fn view_notation(sysml: &Value) -> &'static str {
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
    let text = |key: &str| sysml.get(key).and_then(Value::as_str);
    looked_up(last_name(text("render")), RENDER)
        .or_else(|| looked_up(last_name(text("type")), VIEW_DEF))
        .unwrap_or("sysmlGeneral")
}

/// `selfAndAround`: the boxes an object stands in, and itself: what a view inside it cannot show.
fn self_and_around(ws: &Workspace, id: Option<&str>) -> HashSet<String> {
    let mut found = HashSet::new();
    let mut at = id.map(str::to_string);
    while let Some(here) = at {
        if !found.insert(here.clone()) {
            break;
        }
        at = boxes::object(ws, &here).and_then(|o| o.parent.clone());
    }
    found
}

/// `withCards`: a view's cards, a card of no place on a grid after those there; the connections
/// between them.
fn with_cards(ws: &Workspace, mut view: View, exposes: &[String]) -> View {
    let mut free = 0usize;
    for id in exposes {
        if view.positions.contains_key(id) || boxes::object(ws, id).is_none() {
            continue;
        }
        let at = Point {
            x: 40.0 + (free % 4) as f64 * (CARD.width + 100.0),
            y: 40.0 + (free / 4) as f64 * (CARD.height + 60.0),
        };
        view.positions.insert(id.clone(), at);
        free += 1;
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
    let next = with_cards(ws, next, &shown);
    let mut out = ws.clone();
    for one in out.views.iter_mut().filter(|one| one.id == view_id) {
        *one = next.clone();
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
    // `changedSysmlView`: a list given replaces the one there, `null` takes a text off.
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
        Some(wanted) => {
            let refused = wanted.as_str() == Some("ViewDefinition")
                && before.get("metaclass").and_then(Value::as_str) != Some("ViewDefinition")
                && !view.positions.is_empty();
            Some(if refused {
                before.get("metaclass").cloned().unwrap_or(Value::Null)
            } else {
                wanted.clone()
            })
        }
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
    let Some(data) = tidy_view(&Value::Object(wanted)) else {
        return Ok(Cow::Borrowed(ws));
    };
    let text = |of: &Value, key: &str| of.get(key).cloned();
    let same = ["filters", "viewpoints", "aliases"]
        .iter()
        .all(|key| list_of(&data, key) == list_of(before, key))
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
    let carded = with_cards(&next, now, &shown);
    let mut out = next;
    for one in out.views.iter_mut().filter(|one| one.id == view.id) {
        *one = carded.clone();
    }
    Ok(Cow::Owned(out))
}

/// `canMoveSysmlView`: an added view of SysML data, to a box that is there and holds views, not
/// the one it is of; or to the Overview.
fn can_move(ws: &Workspace, view: &View, into: Option<&str>) -> bool {
    if view.sysml.is_none()
        || view.name.is_none()
        || view.flow.is_some()
        || view.interaction.is_some()
        || view.context.is_some()
    {
        return false;
    }
    if view.scope.as_deref() == into {
        return false;
    }
    let Some(into) = into else {
        return true;
    };
    let box_ = boxes::object(ws, into);
    box_.is_some() && !boxes::is_sticky_note(box_) && !crate::uml::is_port(box_)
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
