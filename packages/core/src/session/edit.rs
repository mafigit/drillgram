//! The tools of boxes and lines (slice 2 of #119), as apps/web's `runAgentTool`
//! (lib/agentEditor.ts) runs them on a `sessionEditor`: add, edit, place, size, move, delete and
//! copy boxes, change their kind, colour, tags, ports and notes, draw and change relationships,
//! frames, views and their key. Each checks what it is given in the reference's words, makes the
//! change the reference makes (session/boxes.ts and places.ts: where a card goes and how large it
//! is, measured by the core's text layout), and answers in the reference's words.
//!
//! A card wanted somewhere, one that grew with its text and a copy go to the free place nearest to
//! that, as the layout engine linked into the core finds it (`places.rs`).

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::icon_tools::{icon_known, icon_name, icon_names};
use super::places::{SNAP_GRID, free_place_near, place_for_size};
use super::schema::{Schema, id, ids, moves, object, parse_args, position};
use super::{Answered, Fault, ROOT_VIEW_ID, Session, refused};
use crate::boxes::{
    BOX_SHAPES, BoxKind, CARD, COLUMN_KEYS, ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES,
    VIEW_NOTATIONS, card_size, is_placed,
};
use crate::frames::Rect;
use crate::model::{ModelObject, Point, Size, View, Workspace};
use crate::text::Measure;
use crate::text::card::{CardText, card_room};

/// A box of the model by its id (`box`).
pub(crate) fn box_of<'w>(ws: &'w Workspace, id: &str) -> Result<&'w ModelObject, Fault> {
    crate::boxes::object(ws, id).ok_or_else(|| Fault::Refused(format!("Unknown box: {id}.")))
}

/// A box on the open view (`visible`).
pub(crate) fn visible(view: &View, id: &str) -> Result<(), Fault> {
    if is_placed(view, id) {
        Ok(())
    } else {
        refused(format!("Box {id} is not on this view."))
    }
}

/// A relationship of the model by its id (`relationship`).
pub(crate) fn relationship<'w>(
    ws: &'w Workspace,
    id: &str,
) -> Result<&'w crate::model::Connection, Fault> {
    ws.model
        .connections
        .iter()
        .map(|c| &**c)
        .find(|c| c.id == id)
        .ok_or_else(|| Fault::Refused(format!("Unknown relationship: {id}.")))
}

/// A sticky note on the open view (`note`).
fn note(ws: &Workspace, view: &View, id: &str) -> Result<(), Fault> {
    visible(view, id)?;
    if box_of(ws, id)?.shape.as_deref() != Some("stickyNote") {
        return refused(format!("Box {id} is no sticky note."));
    }
    Ok(())
}

/// A frame of the open view (`group`).
fn group_of<'v>(view: &'v View, id: &str) -> Result<&'v crate::model::ViewGroup, Fault> {
    view.groups
        .iter()
        .flatten()
        .find(|g| g.id == id)
        .ok_or_else(|| Fault::Refused(format!("Unknown group on this view: {id}.")))
}

/// A tag by its id (`tag`).
fn tag(ws: &Workspace, id: &str) -> Result<(), Fault> {
    if ws
        .tags
        .iter()
        .flatten()
        .any(|g| g.tags.iter().any(|t| t.id == id))
    {
        Ok(())
    } else {
        refused(format!(
            "Unknown tag: {id}. read_workspace lists tag_groups with their tag IDs."
        ))
    }
}

/// A group of tags by its id (`tagGroup`).
fn tag_group(ws: &Workspace, id: &str) -> Result<(), Fault> {
    if ws.tags.iter().flatten().any(|g| g.id == id) {
        Ok(())
    } else {
        refused(format!(
            "Unknown group of tags: {id}. read_workspace lists tag_groups."
        ))
    }
}

/// An argument as text; the schema gave it as one.
pub(crate) fn text<'a>(args: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

pub(crate) fn texts(args: &Map<String, Value>, key: &str) -> Vec<String> {
    args.get(key)
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

/// The keys of an event with the values given, those left out (`undefined`) not written.
pub(crate) fn event(pairs: Vec<(&str, Option<Value>)>) -> Value {
    let mut out = Map::new();
    for (key, value) in pairs {
        if let Some(value) = value {
            out.insert(key.to_string(), value);
        }
    }
    Value::Object(out)
}

pub(crate) fn changed(yes: bool) -> Value {
    json!({ "changed": yes })
}

/// What a tool gives an agent: the JSON of a value of the model.
pub(crate) fn value<T: serde::Serialize>(of: &T) -> Value {
    serde_json::to_value(of).expect("it is JSON")
}

/// The ids of the cards of the open view.
fn cards(view: &View) -> HashSet<String> {
    view.positions.keys().cloned().collect()
}

/// `showAdded`: the first card of the open view that was not there before.
fn added(view: &View, before: &HashSet<String>) -> Option<String> {
    view.positions
        .keys()
        .find(|k| !before.contains(*k))
        .cloned()
}

pub(super) fn point_of(value: &Value) -> Point {
    Point {
        x: value.get("x").and_then(Value::as_f64).unwrap_or(0.0),
        y: value.get("y").and_then(Value::as_f64).unwrap_or(0.0),
    }
}

fn point_json(p: Point) -> Value {
    json!({ "x": p.x, "y": p.y })
}

fn size_json(s: Size) -> Value {
    json!({ "width": s.width, "height": s.height })
}

/// `noteTitle`: what a sticky note is called, the first line of its text without the marks of
/// Markdown, at most 80 UTF-16 units.
pub(crate) fn note_title(text: &str) -> Result<String, Fault> {
    let line = text
        .split('\n')
        .map(crate::js::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let rest = without_list_mark(line);
    let unmarked: String = rest
        .chars()
        .filter(|c| !matches!(c, '*' | '_' | '`' | '~'))
        .collect();
    let plain = crate::js::collapse_spaces(&unmarked);
    let plain = crate::js::trim(&plain);
    if plain.is_empty() {
        return Ok("Note".into());
    }
    crate::js::slice_utf16(plain, 80)
        .ok_or_else(|| Fault::Unported("a note's title cut in a character".into()))
}

/// The first of `^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)` taken off.
fn without_list_mark(line: &str) -> &str {
    let spaces = |s: &str| s.len() - s.trim_start_matches(crate::js::is_space).len();
    let hashes = line.len() - line.trim_start_matches('#').len();
    if (1..=6).contains(&hashes) || hashes > 6 {
        // `#{1,6}` then a blank: past six marks no blank can follow the sixth.
        if hashes <= 6 {
            let after = &line[hashes..];
            let n = spaces(after);
            if n > 0 {
                return &after[n..];
            }
        }
    }
    if let Some(after) = line.strip_prefix('>') {
        return &after[spaces(after)..];
    }
    if let Some(after) = line.strip_prefix(['-', '*', '+']) {
        let n = spaces(after);
        if n > 0 {
            let after = &after[n..];
            for check in ["[ ]", "[x]", "[X]"] {
                if let Some(rest) = after.strip_prefix(check) {
                    let m = spaces(rest);
                    if m > 0 {
                        return &rest[m..];
                    }
                }
            }
            return after;
        }
    }
    let digits = line.len() - line.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    if digits > 0
        && let Some(after) = line[digits..].strip_prefix(['.', ')'])
    {
        let n = spaces(after);
        if n > 0 {
            return &after[n..];
        }
    }
    line
}

/// The room a card's text needs (the platform's `cardRoom`), measured by the core.
pub(crate) fn room_of(measure: &Measure, card: &CardText) -> Result<Size, Fault> {
    card_room(measure, card).map_err(|why| Fault::Unported(format!("the room of {why}")))
}

fn opt_text(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::to_string)
}

/// `umlNamesKnown`: what a box's UML data names that must be there, an interaction overview's
/// node its interaction (J116).
pub(crate) fn uml_names_known(ws: &Workspace, uml: Option<&Value>) -> Result<(), Fault> {
    match uml.and_then(|u| u.get("interaction")) {
        Some(Value::String(id)) => known_interaction(ws, id),
        _ => Ok(()),
    }
}

/// `knownInteraction`: an interaction a node or a ref names (J116), one of the workspace; said with
/// the ones there are when it is none.
pub(crate) fn known_interaction(ws: &Workspace, id: &str) -> Result<(), Fault> {
    let interactions = ws.interactions.as_ref();
    if interactions.is_some_and(|all| all.contains_key(id)) {
        return Ok(());
    }
    // `Object.keys`: those that are array indices first.
    let known: Vec<String> = crate::uml_data::js_object(
        interactions
            .into_iter()
            .flat_map(|all| all.keys())
            .map(|key| (key.clone(), Value::Null)),
    )
    .into_iter()
    .map(|(key, _)| key)
    .collect();
    refused(if known.is_empty() {
        format!("Unknown interaction: {id}. Make one with create_interaction.")
    } else {
        format!(
            "Unknown interaction: {id}. The interactions are {}: read_diagram on a sequence diagram names its interaction_id.",
            known.join(", ")
        )
    })
}

/// The details of a box as `add_box` and `edit_box` take them (`details`).
fn details() -> Vec<(&'static str, Schema)> {
    let column = object(vec![
        ("name", Schema::text(Some(1.0), 200.0)),
        ("type", Schema::text(None, 200.0).optional()),
        ("key", Schema::Enum(COLUMN_KEYS).optional()),
    ]);
    vec![
        ("description", Schema::text(None, 20_000.0).optional()),
        ("technology", Schema::text(None, 200.0).optional()),
        (
            "instances",
            Schema::Str {
                trim: false,
                min: None,
                max: Some(20.0),
            }
            .optional(),
        ),
        ("external", Schema::Bool.optional()),
        (
            "shape",
            Schema::Union(vec![Schema::Enum(BOX_SHAPES), Schema::Literal("")]).optional(),
        ),
        (
            "columns",
            Schema::Array {
                item: Box::new(column),
                min: None,
                max: Some(100.0),
                refines: Vec::new(),
            }
            .optional(),
        ),
        ("uml", super::typed::uml_box().nullable().optional()),
        ("sysml", super::typed::sysml_box().nullable().optional()),
    ]
}

/// The details given, as the change keeps them (`{ ...rest }`): those of `details` that are there.
fn details_given(args: &Map<String, Value>) -> Map<String, Value> {
    let mut out = Map::new();
    for key in [
        "description",
        "technology",
        "instances",
        "external",
        "shape",
        "columns",
    ] {
        if let Some(v) = args.get(key) {
            out.insert(key.to_string(), v.clone());
        }
    }
    out
}

/// A card's text from details, as `addBoxEvent` and `editBoxEvent` measure it.
#[allow(clippy::too_many_arguments)]
fn card_text(
    name: String,
    kind: String,
    description: Option<String>,
    technology: Option<String>,
    external: Option<bool>,
    icons: u32,
    shape: Option<String>,
    columns: Option<Value>,
    uml: Option<Value>,
    sysml: Option<Value>,
) -> CardText {
    CardText {
        name,
        kind,
        description,
        technology,
        external,
        icons,
        shape,
        columns,
        uml,
        sysml,
    }
}

/// Runs a tool of slice 2; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
    measure: &Measure,
) -> Option<Answered> {
    let ran = match tool {
        "add_box" => add_box(session, args, at, measure),
        "edit_box" => edit_box(session, args, at, measure),
        "delete_boxes" => delete_boxes(session, args, at),
        "set_box_color" => set_box_color(session, args, at),
        "resize_box" => resize_box(session, args, at),
        "attach_note" => attach_note(session, args, at),
        "detach_note" => detach_note(session, args, at),
        "add_port" => add_port(session, args, at),
        "tag_box" | "untag_box" => tag_box(session, tool, args, at),
        "rename_tag" | "delete_tag" | "rename_tag_group" | "delete_tag_group" => {
            tags(session, tool, args, at)
        }
        "leave_off_view" => leave_off_view(session, args, at),
        "show_on_view_again" => show_on_view_again(session, args, at),
        "remove_boxes_from_view" => remove_boxes_from_view(session, args, at),
        "place_box" => place_box(session, args, at),
        "duplicate_boxes" => duplicate_boxes(session, args, at),
        "move_boxes" => move_boxes(session, args, at),
        "add_relationship" => add_relationship(session, args, at),
        "edit_relationship" => edit_relationship(session, args, at),
        "set_relationship_color" | "set_relationship_line" | "delete_relationships" => {
            lines(session, tool, args, at)
        }
        "group_boxes" => group_boxes(session, args, at),
        "edit_group" => edit_group(session, args, at),
        "ungroup_boxes" | "delete_group" => frames(session, tool, args, at),
        "create_view" => create_view(session, args, at),
        "rename_view" | "delete_view" => rename_or_delete_view(session, tool, args, at),
        "set_view_notation" => set_view_notation(session, args, at),
        "set_enclosing_boundary" => set_enclosing_boundary(session, args, at),
        "set_key_meaning" => set_key_meaning(session, args, at, measure),
        "move_box_into" => move_box_into(session, args, at),
        "change_box_kind" => change_box_kind(session, args, at),
        "find_usages" => find_usages(session, args),
        _ => return None,
    };
    Some(ran)
}

/// The tools `run` runs.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 38] = [
    "add_box",
    "edit_box",
    "delete_boxes",
    "set_box_color",
    "resize_box",
    "attach_note",
    "detach_note",
    "add_port",
    "tag_box",
    "untag_box",
    "rename_tag",
    "delete_tag",
    "rename_tag_group",
    "delete_tag_group",
    "leave_off_view",
    "show_on_view_again",
    "remove_boxes_from_view",
    "place_box",
    "duplicate_boxes",
    "move_boxes",
    "add_relationship",
    "edit_relationship",
    "set_relationship_color",
    "set_relationship_line",
    "delete_relationships",
    "group_boxes",
    "edit_group",
    "ungroup_boxes",
    "delete_group",
    "create_view",
    "set_key_meaning",
    "set_enclosing_boundary",
    "set_view_notation",
    "rename_view",
    "delete_view",
    "move_box_into",
    "change_box_kind",
    "find_usages",
];

/// `{ changed }` of a change made (`commit` with no answer of its own).
fn commit(session: &mut Session, change: &Value, at: &str) -> Answered {
    Ok(changed(session.commit(change, at)?))
}

fn add_box(session: &mut Session, args: Option<&Value>, at: &str, measure: &Measure) -> Answered {
    let mut fields = vec![
        ("name", Schema::text(Some(1.0), 200.0)),
        (
            "kind",
            Schema::Default(Box::new(Schema::Enum(ELEMENT_KINDS)), json!("box")),
        ),
    ];
    fields.extend(details());
    fields.push(("icons", icon_names().optional()));
    fields.push(("at", position().optional()));
    let args = parse_args("add_box", &object(fields), args)?;
    let opened = session.opened()?;
    let view = opened.view();
    uml_names_known(&opened.workspace, args.get("uml"))?;
    let icons = args.get("icons").and_then(Value::as_array);
    for icon in icons.into_iter().flatten().filter_map(Value::as_str) {
        icon_known(session, &opened.workspace, icon)?;
    }
    let given = text(&args, "name").unwrap_or_default().to_string();
    let kind = text(&args, "kind").unwrap_or("box").to_string();
    let mut details = details_given(&args);
    if let Some(icons) = args.get("icons") {
        details.insert("icons".into(), icons.clone());
    }
    // What it is in UML and in SysML v2 (J140), where it is anything (`uml && { uml }`).
    for key in ["uml", "sysml"] {
        if let Some(typed) = args.get(key).filter(|t| t.is_object()) {
            details.insert(key.to_string(), typed.clone());
        }
    }
    let change = add_box_event(
        &opened,
        measure,
        &kind,
        given.clone(),
        details,
        args.get("at").map(point_of).map(Wanted::Corner),
    )?;
    let before = cards(view);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    let made = added(now.view(), &before);
    let kept = made
        .as_deref()
        .and_then(|m| crate::boxes::object(&now.workspace, m))
        .and_then(|o| o.sysml.clone());
    Ok(event(vec![
        ("id", made.map(Value::String)),
        ("name", Some(json!(given))),
        ("kind", Some(json!(kind))),
        ("sysml", kept),
    ]))
}

/// A sticky note that is nothing in UML or SysML is its text alone, named by its first line (J69).
fn is_plain_note(shape: Option<&str>, uml: Option<&Value>, sysml: Option<&Value>) -> bool {
    shape == Some("stickyNote") && uml.is_none() && sysml.is_none()
}

/// The UML of a box that is an OCL constraint.
fn constraint_of(uml: Option<&Value>) -> Option<&Value> {
    uml.filter(|uml| uml.get("metaclass").and_then(Value::as_str) == Some("Constraint"))
}

/// What a constraint says in OCL, nothing where it has none.
fn ocl_of(constraint: &Value) -> Result<&str, Fault> {
    match constraint.get("specification") {
        None | Some(Value::Null) => Ok(""),
        Some(Value::String(said)) => Ok(said),
        Some(_) => Err(Fault::Unported("a constraint whose OCL is no text".into())),
    }
}

/// `constraintCalled`: what a constraint is called whose OCL is `specification` now (J113), `given` a
/// name: that one, unless it says nothing or is still the one the box (`was`) had from its text.
pub(super) fn constraint_called(
    given: String,
    specification: &str,
    was: Option<&ModelObject>,
) -> Result<String, Fault> {
    let name = crate::js::trim(&given);
    let taken = match was.filter(|was| was.name == name) {
        None => false,
        Some(was) if is_plain_note(was.shape.as_deref(), was.uml.as_ref(), was.sysml.as_ref()) => {
            true
        }
        Some(was) => match constraint_of(was.uml.as_ref()) {
            None => false,
            // One cut within a character is nobody's name here.
            Some(old) => crate::constraint::constraint_name(ocl_of(old)?)
                .is_ok_and(|from_ocl| crate::js::trim(&from_ocl) == name),
        },
    };
    if name.is_empty() || taken {
        return Ok(crate::constraint::constraint_name(specification)?);
    }
    Ok(given)
}

/// Where a new card is wanted (`Wanted`): its corner, or the point it was asked for at, its middle as large as it is.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Wanted {
    Corner(Point),
    #[cfg_attr(not(feature = "full"), expect(dead_code, reason = "a form's alone"))]
    Middle(Point),
}

impl Wanted {
    /// What a form is saved with: `middle`, else `at`.
    #[cfg(feature = "full")]
    pub(super) fn of(asked: &Value) -> Option<Wanted> {
        let point = |key| asked.get(key).filter(|at| at.is_object()).map(point_of);
        let corner = || point("at").map(Wanted::Corner);
        point("middle").map(Wanted::Middle).or_else(corner)
    }
}

/// `droppedPlace` of a card that is no note: its middle on the point, or in the free place nearest to that.
fn middle_near(opened: &super::Opened, at: Point, size: Size) -> Result<Point, Fault> {
    let (x, y) = (at.x - size.width / 2.0, at.y - size.height / 2.0);
    free_place_near(opened, Point { x, y }, size, &[])
}

/// `addBoxEvent`: the change that adds a box to the open view, its card as large as its text needs, at a
/// free place near the one `wanted` (session/boxes.ts).
pub(crate) fn add_box_event(
    opened: &super::Opened,
    measure: &Measure,
    kind: &str,
    given: String,
    details: Map<String, Value>,
    wanted: Option<Wanted>,
) -> Result<Value, Fault> {
    // An OCL constraint goes by its OCL where it is given no name (J113), a sticky note always by its
    // text (J69).
    let note = details.get("shape").and_then(Value::as_str) == Some("stickyNote");
    let description = opt_text(details.get("description"));
    let name = if let Some(constraint) = constraint_of(details.get("uml")) {
        constraint_called(given, ocl_of(constraint)?, None)?
    } else if note {
        note_title(description.as_deref().unwrap_or(""))?
    } else {
        given
    };
    let room = room_of(
        measure,
        &card_text(
            name.clone(),
            kind.to_string(),
            description,
            opt_text(details.get("technology")),
            details.get("external").and_then(Value::as_bool),
            0,
            opt_text(details.get("shape")),
            details.get("columns").cloned(),
            crate::uml_data::tidy_uml_element(details.get("uml")),
            crate::sysml_data::tidy_element(details.get("sysml")),
        ),
    )?;
    let size = (room != CARD).then_some(room);
    let place = match (wanted, size) {
        (Some(Wanted::Middle(at)), _) => Some(middle_near(opened, at, room)?),
        (Some(Wanted::Corner(at)), Some(size)) => Some(free_place_near(opened, at, size, &[])?),
        (Some(Wanted::Corner(at)), None) => Some(at),
        (None, _) => None,
    };
    Ok(event(vec![
        ("type", Some(json!("objectAdded"))),
        ("view", Some(json!(opened.view().id))),
        ("kind", Some(json!(kind))),
        ("name", Some(json!(name))),
        ("details", Some(Value::Object(details))),
        ("at", place.map(point_json)),
        ("size", size.map(size_json)),
    ]))
}

fn edit_box(session: &mut Session, args: Option<&Value>, at: &str, measure: &Measure) -> Answered {
    let mut fields = vec![
        ("box_id", id()),
        ("name", Schema::text(Some(1.0), 200.0).optional()),
    ];
    fields.extend(details());
    let args = parse_args("edit_box", &object(fields), args)?;
    let opened = session.opened()?;
    let object_id = text(&args, "box_id").unwrap_or_default();
    let old = box_of(&opened.workspace, object_id)?;
    uml_names_known(&opened.workspace, args.get("uml"))?;
    let given = text(&args, "name").map_or_else(|| old.name.clone(), str::to_string);
    let mut details = details_given(&args);
    // What is given of UML and SysML replaces it whole; null makes it nothing there.
    for key in ["uml", "sysml"] {
        if let Some(typed) = args.get(key) {
            details.insert(key.to_string(), typed.clone());
        }
    }
    let change = edit_box_event(&opened, measure, object_id, given, details)?;
    commit(session, &change, at)
}

/// `editBoxEvent`: the change that edits a box, its card growing or shrinking with its text on the
/// open view (session/boxes.ts).
pub(crate) fn edit_box_event(
    opened: &super::Opened,
    measure: &Measure,
    object_id: &str,
    given: String,
    details: Map<String, Value>,
) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let old = box_of(ws, object_id)?;
    // So are the compartments of a UML classifier (J89) and of a SysML element (J140), tidied as
    // the model keeps them.
    let uml_now = match details.get("uml") {
        None => old.uml.clone(),
        given => crate::uml_data::tidy_uml_element(given),
    };
    let sysml_now = match details.get("sysml") {
        None => old.sysml.clone(),
        given => crate::sysml_data::tidy_element(given),
    };
    let description = details
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| old.description.clone())
        .unwrap_or_default();
    let shape = details
        .get("shape")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| old.shape.clone());
    // An OCL constraint's note (UML 10/15) is named by its OCL, of the UML given, as it was given, while
    // it has no name of its own; a note that is nothing in UML or SysML always by its text. A class drawn
    // as one keeps its name.
    let name = if let Some(constraint) = constraint_of(details.get("uml").or(old.uml.as_ref())) {
        constraint_called(given, ocl_of(constraint)?, Some(old))?
    } else if is_plain_note(shape.as_deref(), uml_now.as_ref(), sysml_now.as_ref()) {
        note_title(&description)?
    } else {
        given
    };
    let rows_changed = shape.as_deref() == Some("table")
        || old.shape.as_deref() == Some("table")
        || !crate::uml_data::same_uml(uml_now.as_ref(), old.uml.as_ref())
        || uml_now.is_some()
        || !crate::uml_data::same_uml(sysml_now.as_ref(), old.sysml.as_ref())
        || sysml_now.is_some();
    let mut card = None;
    if is_placed(view, object_id)
        && (old.description.as_deref().unwrap_or("") != crate::js::trim(&description)
            || rows_changed)
    {
        let size = room_of(
            measure,
            &card_text(
                name.clone(),
                old.kind.clone(),
                Some(description.clone()),
                opt_text(details.get("technology")).or_else(|| old.technology.clone()),
                details
                    .get("external")
                    .and_then(Value::as_bool)
                    .or(old.external),
                old.icons.as_ref().map_or(0, |i| i.len() as u32),
                shape.clone(),
                details
                    .get("columns")
                    .cloned()
                    .or_else(|| old.columns.as_ref().map(value)),
                uml_now.clone(),
                sysml_now.clone(),
            ),
        )?;
        if size != card_size(view, object_id) {
            let mut sized = json!({ "view": view.id, "size": size_json(size) });
            if let Some(to) = place_for_size(view, object_id, size)? {
                sized["to"] = point_json(to);
            }
            card = Some(sized);
        }
    }
    Ok(event(vec![
        ("type", Some(json!("objectEdited"))),
        ("object", Some(json!(object_id))),
        ("name", Some(json!(name))),
        ("details", Some(Value::Object(details))),
        ("card", card),
    ]))
}

/// `placeBoxEvent`: the event that puts a `box` of the model on the open view ("Add existing object",
/// J48), with its `middle` on the point pressed in the quick menu (J34), as large as its card then
/// is, or as near as there is room; without one the model gives it its usual place.
#[cfg(feature = "full")]
pub(super) fn box_placed(opened: &super::Opened, asked: &Value) -> Answered {
    let (ws, view) = (&opened.workspace, opened.view());
    let id = asked["box"].as_str().unwrap_or_default();
    box_of(ws, id)?;
    if !crate::boxes::placeable(ws, view, id) {
        return refused(NOT_PLACEABLE);
    }
    let place = match asked.get("middle").filter(|at| at.is_object()) {
        Some(middle) => {
            let size = crate::uml::own_size_of(crate::boxes::object(ws, id)).unwrap_or(CARD);
            Some(middle_near(opened, point_of(middle), size)?)
        }
        None => None,
    };
    Ok(json!({ "event": event(vec![
        ("type", Some(json!("objectPlaced"))),
        ("view", Some(json!(view.id))),
        ("object", Some(json!(id))),
        ("at", place.map(point_json)),
    ]) }))
}

/// What a person's form of a box saves: the event the web's form makes, for `session_event`. A form has
/// no limits as the tools have. `box`, else `kind` and where the card is wanted
/// (`at` its corner, `middle` the point pressed).
#[cfg(feature = "full")]
pub(super) fn box_saved(
    session: &mut Session,
    asked: &Value,
    measure: &Measure,
) -> Result<Value, Fault> {
    let opened = session.opened()?;
    let given = asked["name"].as_str().unwrap_or_default().to_string();
    let details = asked["details"].as_object().cloned().unwrap_or_default();
    let event = match (asked["box"].as_str(), asked["kind"].as_str()) {
        (Some(id), _) => edit_box_event(&opened, measure, id, given, details)?,
        (None, Some(kind)) => {
            add_box_event(&opened, measure, kind, given, details, Wanted::of(asked))?
        }
        _ => return refused("A form is of a box or of a kind."),
    };
    Ok(json!({ "event": event }))
}

fn delete_boxes(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("delete_boxes", &object(vec![("box_ids", ids())]), args)?;
    let ws = session.opened()?.workspace;
    let boxes = texts(&args, "box_ids");
    for one in &boxes {
        box_of(&ws, one)?;
    }
    commit(
        session,
        &json!({ "type": "objectsRemoved", "objects": boxes }),
        at,
    )
}

fn set_box_color(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("box_id", id()),
        ("color", Schema::Enum(FILL_COLOURS).nullable()),
    ]);
    let args = parse_args("set_box_color", &schema, args)?;
    let ws = session.opened()?.workspace;
    let object_id = text(&args, "box_id").unwrap_or_default();
    box_of(&ws, object_id)?;
    let change = event(vec![
        ("type", Some(json!("objectFilled"))),
        ("object", Some(json!(object_id))),
        (
            "colour",
            args.get("color").filter(|c| !c.is_null()).cloned(),
        ),
    ]);
    commit(session, &change, at)
}

fn resize_box(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let length = || Schema::Num {
        int: true,
        min: Some(40.0),
        max: Some(5_000.0),
    };
    let schema = object(vec![
        ("box_id", id()),
        ("width", length()),
        ("height", length()),
    ]);
    let args = parse_args("resize_box", &schema, args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let object_id = text(&args, "box_id").unwrap_or_default();
    visible(view, object_id)?;
    let size = Size {
        width: args["width"].as_f64().unwrap_or_default(),
        height: args["height"].as_f64().unwrap_or_default(),
    };
    let change = json!({ "type": "cardResized", "view": view.id, "object": object_id, "size": size_json(size) });
    let unchanged = session.tried(&change)?.is_none();
    let same = card_size(view, object_id) == size;
    if !same && (unchanged || !super::places::fits_at(&opened, object_id, size)) {
        return refused(
            "At that size the card would reach into another card or a frame; it keeps its size.",
        );
    }
    commit(session, &change, at)
}

fn attach_note(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("note_id", id()), ("box_id", id())]);
    let args = parse_args("attach_note", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let note_id = text(&args, "note_id").unwrap_or_default();
    let object_id = text(&args, "box_id").unwrap_or_default();
    note(ws, view, note_id)?;
    visible(view, object_id)?;
    if note_id == object_id || box_of(ws, object_id)?.shape.as_deref() == Some("stickyNote") {
        return refused("A sticky note sticks on a box that is no sticky note.");
    }
    let change =
        json!({ "type": "noteAttached", "view": view.id, "note": note_id, "object": object_id });
    commit(session, &change, at)
}

fn detach_note(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("detach_note", &object(vec![("note_id", id())]), args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let note_id = text(&args, "note_id").unwrap_or_default();
    note(ws, view, note_id)?;
    if !view
        .attached
        .as_ref()
        .is_some_and(|a| a.contains_key(note_id))
    {
        return refused("That sticky note is not stuck on a box.");
    }
    let change = json!({ "type": "noteDetached", "view": view.id, "note": note_id });
    commit(session, &change, at)
}

/// The box a port goes on: one on the open view, or the one the view is inside.
pub(super) fn port_owner(ws: &Workspace, view: &View, id: &str) -> Result<(), Fault> {
    if view.scope.as_deref() != Some(id) {
        visible(view, id)?;
    }
    let owner = box_of(ws, id)?;
    if owner.shape.as_deref() == Some("stickyNote")
        || owner.uml.as_ref().and_then(|u| u.get("metaclass")) == Some(&json!("Port"))
    {
        return refused("A port goes on a box that is no sticky note and no port.");
    }
    Ok(())
}

fn add_port(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let uml_text = || Schema::text(Some(1.0), 200.0);
    let names = || Schema::Array {
        item: Box::new(uml_text()),
        min: None,
        max: Some(50.0),
        refines: Vec::new(),
    };
    let uml = object(vec![
        ("type", uml_text().optional()),
        ("multiplicity", Schema::text(Some(1.0), 40.0).optional()),
        ("provided", names().optional()),
        ("required", names().optional()),
    ]);
    let schema = object(vec![
        ("box_id", id()),
        ("name", Schema::text(Some(1.0), 200.0)),
        ("at", position().optional()),
        ("uml", uml.optional()),
    ]);
    let args = parse_args("add_port", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let owner_id = text(&args, "box_id").unwrap_or_default();
    port_owner(ws, view, owner_id)?;
    let name = text(&args, "name").unwrap_or_default().to_string();
    let change = event(vec![
        ("type", Some(json!("portAdded"))),
        ("view", Some(json!(view.id))),
        ("object", Some(json!(owner_id))),
        ("name", Some(json!(name))),
        ("uml", args.get("uml").cloned()),
        ("at", args.get("at").cloned()),
    ]);
    let before = cards(view);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    let made = added(now.view(), &before);
    let port = made
        .as_deref()
        .and_then(|m| crate::boxes::object(&now.workspace, m));
    let place = made
        .as_deref()
        .and_then(|m| now.view().positions.get(m))
        .map(|p| point_json(*p));
    Ok(event(vec![
        ("id", made.clone().map(Value::String)),
        ("name", Some(json!(name))),
        ("box_id", Some(json!(owner_id))),
        ("uml", port.and_then(|p| p.uml.clone())),
        ("position", place),
    ]))
}

/// `tagsNow`: a box's tags, by group and tag name, as they are after a change.
fn tags_now(ws: &Workspace, object_id: &str) -> Value {
    let has: HashSet<&str> = crate::boxes::object(ws, object_id)
        .and_then(|o| o.tags.as_ref())
        .map(|t| t.iter().map(String::as_str).collect())
        .unwrap_or_default();
    let mut out = Vec::new();
    for group in ws.tags.iter().flatten() {
        for one in &group.tags {
            if has.contains(one.id.as_str()) {
                out.push(json!({ "group": group.name, "group_id": group.id, "tag": one.name, "tag_id": one.id }));
            }
        }
    }
    Value::Array(out)
}

fn tag_box(session: &mut Session, tool: &'static str, args: Option<&Value>, at: &str) -> Answered {
    let schema = if tool == "tag_box" {
        object(vec![
            ("box_id", id()),
            ("group", Schema::text(Some(1.0), 200.0)),
            ("tag", Schema::text(Some(1.0), 200.0)),
        ])
    } else {
        object(vec![("box_id", id()), ("tag_id", id())])
    };
    let args = parse_args(tool, &schema, args)?;
    let ws = session.opened()?.workspace;
    let object_id = text(&args, "box_id").unwrap_or_default();
    box_of(&ws, object_id)?;
    let change = if tool == "tag_box" {
        json!({ "type": "objectTagged", "object": object_id, "group": args["group"], "tag": args["tag"] })
    } else {
        let tag_id = text(&args, "tag_id").unwrap_or_default();
        tag(&ws, tag_id)?;
        json!({ "type": "objectUntagged", "object": object_id, "tag": tag_id })
    };
    let made = session.commit(&change, at)?;
    let now = session.opened()?.workspace;
    Ok(json!({ "changed": made, "box_id": object_id, "tags": tags_now(&now, object_id) }))
}

fn tags(session: &mut Session, tool: &'static str, args: Option<&Value>, at: &str) -> Answered {
    let named = tool.starts_with("rename");
    let key = if tool.ends_with("group") {
        "group_id"
    } else {
        "tag_id"
    };
    let mut fields = vec![(key, id())];
    if named {
        fields.push(("name", Schema::text(Some(1.0), 200.0)));
    }
    let args = parse_args(tool, &object(fields), args)?;
    let ws = session.opened()?.workspace;
    let which = text(&args, key).unwrap_or_default();
    if key == "group_id" {
        tag_group(&ws, which)?;
    } else {
        tag(&ws, which)?;
    }
    let change = match tool {
        "rename_tag" => json!({ "type": "tagRenamed", "tag": which, "name": args["name"] }),
        "delete_tag" => json!({ "type": "tagRemoved", "tag": which }),
        "rename_tag_group" => {
            json!({ "type": "tagGroupRenamed", "group": which, "name": args["name"] })
        }
        _ => json!({ "type": "tagGroupRemoved", "group": which }),
    };
    commit(session, &change, at)
}

/// The left-off cards of the open view after a change.
fn left_off_now(session: &mut Session) -> Result<Value, Fault> {
    let now = session.opened()?;
    Ok(json!(now.view().left_off.clone().unwrap_or_default()))
}

fn leave_off_view(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("leave_off_view", &object(vec![("box_ids", ids())]), args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let boxes = texts(&args, "box_ids");
    for one in &boxes {
        visible(view, one)?;
        if !crate::boxes::can_leave_off(ws, view, one)? {
            return refused(format!(
                "Box {one} cannot be left off this view (a part on the first view of the opened box, or a view that brings nothing): use delete_boxes or remove_boxes_from_view."
            ));
        }
    }
    let change = json!({ "type": "cardsLeftOff", "view": view.id, "objects": boxes });
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    Ok(json!({ "left_off": left_off_now(session)? }))
}

fn show_on_view_again(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("show_on_view_again", &object(vec![("box_id", id())]), args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let object_id = text(&args, "box_id").unwrap_or_default();
    if !view.left_off.iter().flatten().any(|one| one == object_id) {
        return refused(format!(
            "Box {object_id} is not left off this view. read_diagram lists left_off."
        ));
    }
    let change = json!({ "type": "cardShownAgain", "view": view.id, "object": object_id });
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    Ok(json!({ "id": object_id, "left_off": left_off_now(session)? }))
}

fn remove_boxes_from_view(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args(
        "remove_boxes_from_view",
        &object(vec![("box_ids", ids())]),
        args,
    )?;
    let opened = session.opened()?;
    let view = opened.view();
    let boxes = texts(&args, "box_ids");
    for one in &boxes {
        visible(view, one)?;
    }
    // On a node's first view an instance deployed there comes off; the box and its other instances stay (J91).
    let instances = view.deployed.as_deref().unwrap_or_default();
    if view.name.as_deref().is_none_or(str::is_empty)
        && !boxes.iter().all(|one| instances.contains(one))
    {
        return refused(
            "This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.",
        );
    }
    let change = json!({ "type": "cardsRemoved", "view": view.id, "objects": boxes });
    commit(session, &change, at)
}

const NOT_PLACEABLE: &str = "That box is already on this view or cannot be placed here.";

fn place_box(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("box_id", id()), ("at", position().optional())]);
    let args = parse_args("place_box", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let object_id = text(&args, "box_id").unwrap_or_default();
    box_of(ws, object_id)?;
    if !crate::boxes::placeable(ws, view, object_id) {
        return refused(NOT_PLACEABLE);
    }
    let change = event(vec![
        ("type", Some(json!("objectPlaced"))),
        ("view", Some(json!(view.id))),
        ("object", Some(json!(object_id))),
        ("at", args.get("at").cloned()),
    ]);
    let before = cards(view);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    Ok(event(vec![(
        "id",
        added(now.view(), &before).map(Value::String),
    )]))
}

fn duplicate_boxes(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("duplicate_boxes", &object(vec![("box_ids", ids())]), args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let boxes = texts(&args, "box_ids");
    for one in &boxes {
        visible(view, one)?;
    }
    let existing: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    // `copyPlacements`: beside each original, with room for the other copies in the same change.
    let mut taken: Vec<Rect> = Vec::new();
    let mut copies: Vec<Value> = Vec::new();
    for one in boxes.iter().filter(|one| is_placed(view, one)) {
        let size = card_size(view, one);
        let from = view.positions[one.as_str()];
        let beside = Point {
            x: from.x + size.width + 3.0 * SNAP_GRID,
            y: from.y,
        };
        let place = free_place_near(&opened, beside, size, &taken)?;
        taken.push(Rect {
            x: place.x,
            y: place.y,
            width: size.width,
            height: size.height,
        });
        copies.push(json!({ "object": one, "at": point_json(place) }));
    }
    let change = json!({ "type": "objectsCopied", "view": view.id, "copies": copies });
    let existing: HashSet<String> = existing.into_iter().map(str::to_string).collect();
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    let made: Vec<Value> = now
        .workspace
        .model
        .objects
        .iter()
        .filter(|o| !existing.contains(&o.id))
        .map(value)
        .collect();
    Ok(json!({ "boxes": made }))
}

fn move_boxes(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("move_boxes", &object(vec![("moves", moves())]), args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let mut said = Vec::new();
    let mut wanted = Vec::new();
    for one in args["moves"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let object_id = one["box_id"].as_str().unwrap_or_default();
        visible(view, object_id)?;
        let to = point_of(one);
        said.push(json!({ "object": object_id, "to": { "x": one["x"], "y": one["y"] } }));
        wanted.push((object_id.to_string(), to));
    }
    let change = json!({ "type": "objectsMoved", "view": view.id, "moves": said });
    let fits = {
        // Without a change the cards lie as they are shown.
        let planned = session.tried(&change)?;
        let moved = match &planned {
            None => Some(view),
            Some(after) => after.views.iter().map(|v| &**v).find(|v| v.id == view.id),
        };
        wanted.iter().all(|(object_id, to)| {
            moved
                .and_then(|v| v.positions.get(object_id))
                .is_some_and(|p| p.x == to.x && p.y == to.y)
        })
    };
    if !fits {
        return refused("The requested positions do not fit on this view.");
    }
    commit(session, &change, at)
}

/// `connectable`: two cards of the view a line may join; on the view inside a box one end at least inside it.
fn connectable(ws: &Workspace, view: &View, from: &str, to: &str) -> bool {
    is_placed(view, from)
        && is_placed(view, to)
        && connectable_within(ws, view, from, [to].into_iter()).is_none_or(|with| with.contains(to))
}

/// Those of these cards of the view a line from one of it may join; every one where none are said.
/// Asked for all of them at once: whether each is in the box is a look through all there is.
pub(super) fn connectable_within<'c>(
    ws: &Workspace,
    view: &View,
    from: &str,
    cards: impl Iterator<Item = &'c str>,
) -> Option<crate::quick::HashSet<String>> {
    if view.flow.is_some() || view.interaction.is_some() {
        return Some(Default::default());
    }
    let scope = view.scope.as_ref()?;
    if crate::opened::holds(ws, view, from) {
        return None;
    }
    let inside = crate::boxes::all_inside(ws, [scope.clone()]);
    let holds = |id: &&str| {
        *id != scope && (inside.contains(*id) || crate::opened::deployed_in(ws, scope, id))
    };
    Some(cards.filter(holds).map(str::to_string).collect())
}

fn add_relationship(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("from", id()),
        ("to", id()),
        ("label", Schema::text(None, 200.0).optional()),
        ("technology", Schema::text(None, 200.0).optional()),
        ("uml", super::typed::uml_relationship().optional()),
        ("sysml", super::typed::sysml_relationship().optional()),
    ]);
    let args = parse_args("add_relationship", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let from = text(&args, "from").unwrap_or_default();
    let to = text(&args, "to").unwrap_or_default();
    if !connectable(ws, view, from, to) {
        return refused(
            "These boxes cannot be connected on this view. Check the diagram and their IDs.",
        );
    }
    let change = event(vec![
        ("type", Some(json!("connected"))),
        ("view", Some(json!(view.id))),
        ("from", Some(json!(from))),
        ("to", Some(json!(to))),
        ("label", args.get("label").cloned()),
        ("technology", args.get("technology").cloned()),
        ("uml", args.get("uml").cloned()),
        ("sysml", args.get("sysml").cloned()),
    ]);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    Ok(now
        .workspace
        .model
        .connections
        .last()
        .map_or_else(|| json!({}), value))
}

fn edit_relationship(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("relationship_id", id()),
        ("label", Schema::text(None, 200.0).optional()),
        ("technology", Schema::text(None, 200.0).optional()),
        (
            "uml",
            super::typed::uml_relationship().nullable().optional(),
        ),
        (
            "sysml",
            super::typed::sysml_relationship().nullable().optional(),
        ),
    ]);
    let args = parse_args("edit_relationship", &schema, args)?;
    let ws = session.opened()?.workspace;
    let line_id = text(&args, "relationship_id").unwrap_or_default();
    let old = relationship(&ws, line_id)?;
    let (uml, sysml) = (args.contains_key("uml"), args.contains_key("sysml"));
    let label = args.get("label").cloned();
    let technology = args.get("technology").cloned();
    // Its label, what it is in UML and what it is in SysML v2 (J140) are a change each.
    let labelled = if (!uml && !sysml) || label.is_some() || technology.is_some() {
        let change = event(vec![
            ("type", Some(json!("connectionLabelled"))),
            ("connection", Some(json!(line_id))),
            (
                "label",
                Some(label.unwrap_or_else(|| json!(old.label.clone().unwrap_or_default()))),
            ),
            ("technology", technology),
        ]);
        session.commit(&change, at)?
    } else {
        false
    };
    let typed = if uml {
        let change = event(vec![
            ("type", Some(json!("connectionTyped"))),
            ("connection", Some(json!(line_id))),
            ("uml", args.get("uml").filter(|u| u.is_object()).cloned()),
        ]);
        session.commit(&change, at)?
    } else {
        false
    };
    let system = if sysml {
        let change =
            json!({ "type": "connectionTyped", "connection": line_id, "sysml": args["sysml"] });
        session.commit(&change, at)?
    } else {
        false
    };
    Ok(changed(labelled || typed || system))
}

fn lines(session: &mut Session, tool: &'static str, args: Option<&Value>, at: &str) -> Answered {
    let schema = match tool {
        "set_relationship_color" => object(vec![
            ("relationship_id", id()),
            ("color", Schema::Enum(LINE_COLOURS).nullable()),
        ]),
        "set_relationship_line" => object(vec![
            ("relationship_id", id()),
            ("line", Schema::Enum(&["solid", "dashed", "dotted"])),
        ]),
        _ => object(vec![("relationship_ids", ids())]),
    };
    debug_assert_eq!(LINE_STYLES, ["dashed", "dotted"]);
    let args = parse_args(tool, &schema, args)?;
    let ws = session.opened()?.workspace;
    let change = match tool {
        "set_relationship_color" => {
            let line_id = text(&args, "relationship_id").unwrap_or_default();
            relationship(&ws, line_id)?;
            event(vec![
                ("type", Some(json!("connectionColoured"))),
                ("connection", Some(json!(line_id))),
                (
                    "colour",
                    args.get("color").filter(|c| !c.is_null()).cloned(),
                ),
            ])
        }
        "set_relationship_line" => {
            let line_id = text(&args, "relationship_id").unwrap_or_default();
            relationship(&ws, line_id)?;
            event(vec![
                ("type", Some(json!("connectionLined"))),
                ("connection", Some(json!(line_id))),
                ("line", args.get("line").filter(|l| *l != "solid").cloned()),
            ])
        }
        _ => {
            let all = texts(&args, "relationship_ids");
            for one in &all {
                relationship(&ws, one)?;
            }
            json!({ "type": "connectionsRemoved", "connections": all })
        }
    };
    commit(session, &change, at)
}

fn group_boxes(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("box_ids", ids()),
            ("name", Schema::text(Some(1.0), 200.0).optional()),
            ("description", Schema::text(None, 200.0).optional()),
            (
                "style",
                Schema::Enum(crate::frames::GROUP_STYLES).optional(),
            ),
            ("color", Schema::Enum(LINE_COLOURS).optional()),
            (
                "opacity",
                Schema::Num {
                    int: true,
                    min: Some(0.0),
                    max: Some(100.0),
                }
                .optional(),
            ),
        ],
        refines: vec![(
            |args| args.get("name").is_some() || args.get("style").is_some(),
            "Supply a name or a style.",
        )],
    };
    let args = parse_args("group_boxes", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let boxes = texts(&args, "box_ids");
    let name = match text(&args, "name") {
        Some(name) => name.to_string(),
        None => crate::scene::frames::group_style_label(text(&args, "style").unwrap_or_default())
            .ok_or_else(|| Fault::Unported("a frame's style without its label".into()))?
            .to_string(),
    };
    if crate::frames::groupable(ws, view, &boxes)?.len() != boxes.len() {
        return refused("These boxes cannot all be grouped on this view.");
    }
    let change = event(vec![
        ("type", Some(json!("cardsGrouped"))),
        ("view", Some(json!(view.id))),
        ("objects", Some(json!(boxes))),
        ("name", Some(json!(name))),
        ("what", args.get("description").cloned()),
        ("style", args.get("style").cloned()),
        ("colour", args.get("color").cloned()),
        ("opacity", args.get("opacity").cloned()),
    ]);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    Ok(now
        .view()
        .groups
        .iter()
        .flatten()
        .find(|g| g.name == name)
        .map_or_else(|| json!({}), value))
}

fn edit_group(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let or_none = |schema: Schema| Schema::Union(vec![schema, Schema::Literal("")]).optional();
    let schema = object(vec![
        ("group_id", id()),
        ("name", Schema::text(Some(1.0), 200.0).optional()),
        ("description", Schema::text(None, 200.0).optional()),
        ("style", or_none(Schema::Enum(crate::frames::GROUP_STYLES))),
        ("color", or_none(Schema::Enum(LINE_COLOURS))),
        (
            "opacity",
            Schema::Num {
                int: true,
                min: Some(0.0),
                max: Some(100.0),
            }
            .optional(),
        ),
        ("parent_group_id", or_none(id())),
    ]);
    let args = parse_args("edit_group", &schema, args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let group_id = text(&args, "group_id").unwrap_or_default();
    let old = group_of(view, group_id)?;
    let parent = text(&args, "parent_group_id");
    if let Some(parent) = parent.filter(|p| !p.is_empty()) {
        group_of(view, parent)?;
        if crate::frames::frames_within(view.groups(), group_id).contains(parent) {
            return refused("A frame cannot stand in itself or in a frame inside it.");
        }
    }
    let change = event(vec![
        ("type", Some(json!("groupEdited"))),
        ("view", Some(json!(view.id))),
        ("group", Some(json!(group_id))),
        (
            "name",
            Some(args.get("name").cloned().unwrap_or_else(|| json!(old.name))),
        ),
        (
            "what",
            Some(
                args.get("description")
                    .cloned()
                    .unwrap_or_else(|| json!(old.group_type.clone().unwrap_or_default())),
            ),
        ),
        ("style", args.get("style").cloned()),
        ("parent", args.get("parent_group_id").cloned()),
        ("colour", args.get("color").cloned()),
        ("opacity", args.get("opacity").cloned()),
    ]);
    commit(session, &change, at)
}

fn frames(session: &mut Session, tool: &'static str, args: Option<&Value>, at: &str) -> Answered {
    let opened;
    let change = if tool == "ungroup_boxes" {
        let args = parse_args(tool, &object(vec![("box_ids", ids())]), args)?;
        opened = session.opened()?;
        let view = opened.view();
        let boxes = texts(&args, "box_ids");
        for one in &boxes {
            visible(view, one)?;
        }
        json!({ "type": "cardsUngrouped", "view": view.id, "objects": boxes })
    } else {
        let args = parse_args(tool, &object(vec![("group_id", id())]), args)?;
        opened = session.opened()?;
        let view = opened.view();
        let group_id = text(&args, "group_id").unwrap_or_default();
        group_of(view, group_id)?;
        json!({ "type": "groupRemoved", "view": view.id, "group": group_id })
    };
    commit(session, &change, at)
}

/// The summary of a view of the open workspace, by its id, after a change.
pub(crate) fn summary_of(
    session: &mut Session,
    find: impl Fn(&Workspace) -> Option<&View>,
) -> Answered {
    let now = session.opened()?;
    let Some(view) = find(&now.workspace) else {
        return Ok(json!({}));
    };
    super::read::view_summary(&now.workspace, view)
}

fn create_view(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("name", Schema::text(Some(1.0), 200.0).optional()),
            (
                "copy",
                Schema::Default(Box::new(Schema::Bool), json!(false)),
            ),
            ("context_of", id().optional()),
            ("interaction_id", id().optional()),
            (
                "notation",
                Schema::Enum(&["umlCommunication", "umlTiming"]).optional(),
            ),
            ("sysml", super::typed::sysml_view().optional()),
            ("view_id", id().optional()),
            (
                "inside_box_id",
                Schema::Union(vec![id(), Schema::Literal("")]).optional(),
            ),
        ],
        refines: vec![
            (
                |a| {
                    a.get("view_id").is_some()
                        || (a.get("name").is_none() != a.get("context_of").is_none())
                },
                "Supply either a name or context_of.",
            ),
            (
                |a| {
                    a.get("view_id").is_none()
                        || ((a.get("sysml").is_some() || a.get("inside_box_id").is_some())
                            && a.get("name").is_none()
                            && a.get("context_of").is_none()
                            && a.get("interaction_id").is_none())
                },
                "Supply view_id with sysml or inside_box_id alone: it changes that SysML view.",
            ),
            (
                |a| a.get("inside_box_id").is_none() || a.get("view_id").is_some(),
                "Supply inside_box_id with view_id: it moves that view.",
            ),
            (
                |a| a.get("interaction_id").is_none() || a.get("context_of").is_none(),
                "Supply interaction_id with a name, not with context_of.",
            ),
            (
                |a| a.get("notation").is_none() || a.get("interaction_id").is_some(),
                "Supply notation with interaction_id.",
            ),
        ],
    };
    let args = parse_args("create_view", &schema, args)?;
    if let Some(target) = text(&args, "view_id") {
        return sysml_view_changed(session, &args, target, at);
    }
    let opened = session.opened()?;
    let (ws, view_id) = (&opened.workspace, opened.view_id.clone());
    if let Some(shown) = text(&args, "interaction_id") {
        // A communication diagram (J112) or a timing diagram (J115) of an interaction: beside a
        // view that shows it, where its lifelines stand.
        let showing = |v: &&View| v.interaction.as_deref() == Some(shown);
        let beside = ws
            .views
            .iter()
            .map(|v| &**v)
            .filter(showing)
            .find(|v| !crate::communication::is_communication_view(Some(v)))
            .or_else(|| ws.views.iter().map(|v| &**v).find(showing));
        known_interaction(ws, shown)?;
        let change = event(vec![
            ("type", Some(json!("viewAdded"))),
            ("view", Some(json!(beside.map_or(&view_id, |v| &v.id)))),
            ("name", args.get("name").cloned()),
            ("copy", Some(json!(false))),
            ("interaction", Some(json!(shown))),
            ("notation", args.get("notation").cloned()),
        ]);
        if !session.commit(&change, at)? {
            let drawing = match text(&args, "notation") {
                Some("umlTiming") => "timing diagram",
                _ => "communication diagram",
            };
            return refused(format!(
                "The {drawing} could not be added: a lifeline of {shown} cannot stand on a view of this box."
            ));
        }
        let made = summary_of(session, |w| w.views.last().map(|v| &**v))?;
        navigate_to(session, &made, &view_id)?;
        return Ok(made);
    }
    if let Some(focus) = text(&args, "context_of") {
        let of = box_of(ws, focus)?;
        let of_name = of.name.clone();
        let made = if let Some(known) = ws
            .views
            .iter()
            .find(|v| v.context.as_deref() == Some(focus))
        {
            super::read::view_summary(ws, known)?
        } else if session.commit(&json!({ "type": "contextViewAdded", "object": focus }), at)? {
            summary_of(session, |w| {
                w.views
                    .iter()
                    .map(|v| &**v)
                    .find(|v| v.context.as_deref() == Some(focus))
            })?
        } else {
            return refused(format!(
                "{of_name} does not stand on the Overview by itself: only such a box has a System Context view."
            ));
        };
        navigate_to(session, &made, &view_id)?;
        return Ok(made);
    }
    // A SysML v2 view (SysML 8/10): its data, and the boxes it exposes on it; its filters then
    // applied to them, as an edit of it.
    let mut filters = Vec::new();
    let mut change =
        json!({ "type": "viewAdded", "view": view_id, "name": args["name"], "copy": args["copy"] });
    if let Some(Value::Object(sysml)) = args.get("sysml") {
        let expose = texts(sysml, "expose");
        for one in &expose {
            box_of(ws, one)?;
        }
        filters = texts(sysml, "filters");
        if !filters.is_empty() {
            readable(&json!({ "filters": filters }))?;
        }
        let mut data: Map<String, Value> = sysml
            .iter()
            .filter(|(key, _)| *key != "expose" && *key != "filters")
            .map(|(key, v)| (key.clone(), v.clone()))
            .collect();
        if !data.contains_key("metaclass") {
            data.insert("metaclass".into(), json!("ViewUsage"));
        }
        change["sysml"] = Value::Object(data);
        change["expose"] = json!(expose);
    }
    // Two changes: where the core cannot say the second, it makes neither.
    let before = (!filters.is_empty()).then(|| session.clone());
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let mut made = summary_of(session, |w| w.views.last().map(|v| &**v))?;
    if let (Some(before), Some(id)) = (before, made.get("id").and_then(Value::as_str)) {
        let id = id.to_string();
        if let Err(fault) = commit_sysml_view(session, &id, json!({ "filters": filters }), at) {
            *session = before;
            return Err(fault);
        }
        made = summary_of(session, |w| {
            w.views.iter().map(|v| &**v).find(|v| v.id == id)
        })?;
    }
    navigate_to(session, &made, &view_id)?;
    Ok(made)
}

/// `sysmlViewChangeProblem` of a change of a SysML view: refused in its words where a filter, a
/// viewpoint or an alias does not read.
fn readable(change: &Value) -> Result<(), Fault> {
    match crate::sysml_text::views::change_problem(change).map_err(Fault::Unported)? {
        Some((_, problem)) => refused(problem),
        None => Ok(()),
    }
}

/// The change of a SysML view's data made (`viewSysmlSet`), with what its filters now say of its
/// boxes, as the web app's worker works it out (`sysmlViewFiltered`). Whether it changed anything.
fn commit_sysml_view(
    session: &mut Session,
    id: &str,
    change: Value,
    at: &str,
) -> Result<bool, Fault> {
    let now = session.opened()?;
    let filtered = crate::sysml_text::views::view_filtered(&now.workspace, id, &change)
        .map_err(Fault::Unported)?;
    let set = event(vec![
        ("type", Some(json!("viewSysmlSet"))),
        ("view", Some(json!(id))),
        ("sysml", Some(change)),
        ("filtered", filtered),
    ]);
    session.commit(&set, at)
}

/// `create_view` with `view_id`: a SysML view changed after it is made (SysML 8/10), moved into a
/// box (or to the Overview, `''`) with the views inside it.
fn sysml_view_changed(
    session: &mut Session,
    args: &Map<String, Value>,
    target_id: &str,
    at: &str,
) -> Answered {
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let Some(target) = ws
        .views
        .iter()
        .find(|v| v.id == target_id)
        .filter(|v| v.sysml.is_some())
    else {
        return refused(format!(
            "{target_id} is no SysML view: create_view with a name and sysml makes one."
        ));
    };
    let into = text(args, "inside_box_id");
    if let Some(into) = into.filter(|i| !i.is_empty()) {
        box_of(ws, into)?;
    }
    // `into || undefined`: the Overview.
    let to = into.filter(|i| !i.is_empty());
    let moves = into.is_some() && to != target.scope.as_deref();
    if moves && !crate::sysml_views::can_move(ws, target, to) {
        return refused(format!(
            "{} cannot move there: only an added SysML view moves, into a box that is no port or sticky note.",
            target.name.as_deref().unwrap_or(&target.id)
        ));
    }
    let mut made = false;
    if let Some(sysml) = args.get("sysml") {
        if sysml.get("expose").is_some() {
            return refused(
                "expose names the boxes of a new view: place_box and remove_boxes_from_view change the boxes on this one.",
            );
        }
        if let Some(metaclass) = sysml.get("metaclass")
            && let Some(problem) = crate::sysml_views::metaclass_problem(target, metaclass)
        {
            return refused(format!("{problem}."));
        }
        let given = |key: &'static str| (key, sysml.get(key).cloned());
        let change = event(
            [
                "filters",
                "viewpoints",
                "type",
                "render",
                "doc",
                "aliases",
                "metaclass",
            ]
            .map(given)
            .to_vec(),
        );
        readable(&change)?;
        made = commit_sysml_view(session, &target.id, change, at)?;
    }
    if moves {
        let change = event(vec![
            ("type", Some(json!("viewMoved"))),
            ("view", Some(json!(target.id))),
            ("into", to.map(|i| json!(i))),
        ]);
        made |= session.commit(&change, at)?;
    }
    let now = session.opened()?;
    let Some(view) = now.workspace.views.iter().find(|v| v.id == target_id) else {
        return Err(Fault::Unported("a SysML view gone after it moved".into()));
    };
    let Value::Object(mut said) = super::read::view_summary(&now.workspace, view)? else {
        unreachable!("a summary is an object");
    };
    // `Object.keys(positions)`: those that are array indices first.
    let boxes: Vec<String> =
        crate::uml_data::js_object(view.positions.keys().map(|k| (k.clone(), Value::Null)))
            .into_iter()
            .map(|(key, _)| key)
            .collect();
    said.insert("boxes".into(), json!(boxes));
    let mut out = Map::new();
    out.insert("changed".into(), json!(made));
    out.extend(said);
    Ok(Value::Object(out))
}

/// Opens the view a tool made, where the session still shows the view it was asked on.
pub(crate) fn navigate_to(
    session: &mut Session,
    made: &Value,
    asked_on: &str,
) -> Result<(), Fault> {
    if let Some(Value::String(id)) = made.get("id")
        && session.opened()?.view_id == asked_on
    {
        session.view = id.clone();
    }
    Ok(())
}

fn rename_or_delete_view(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let mut fields = vec![("view_id", id())];
    if tool == "rename_view" {
        fields.push(("name", Schema::text(Some(1.0), 200.0)));
    }
    let args = parse_args(tool, &object(fields), args)?;
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let target_id = text(&args, "view_id").unwrap_or_default();
    let target = ws.views.iter().find(|v| v.id == target_id);
    let Some(target) = target.filter(|v| v.name.as_deref().is_some_and(|n| !n.is_empty())) else {
        return refused("Choose an added view. Its first view cannot be renamed or deleted.");
    };
    if tool == "rename_view" {
        let change = json!({ "type": "viewRenamed", "view": target_id, "name": args["name"] });
        return commit(session, &change, at);
    }
    let fallback = ws
        .views
        .iter()
        .find(|v| v.scope == target.scope && v.name.is_none())
        .map(|v| v.id.clone());
    let was_open = opened.view_id == target_id;
    let made = session.commit(&json!({ "type": "viewRemoved", "view": target_id }), at)?;
    if was_open
        && session.opened()?.view_id == ROOT_VIEW_ID
        && let Some(fallback) = fallback
    {
        session.view = fallback;
    }
    Ok(changed(made))
}

fn set_view_notation(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let mut notations: Vec<&'static str> = VIEW_NOTATIONS.to_vec();
    notations.push("none");
    let notations: &'static [&'static str] = Box::leak(notations.into_boxed_slice());
    let args = parse_args(
        "set_view_notation",
        &object(vec![("notation", Schema::Enum(notations))]),
        args,
    )?;
    let view_id = session.opened()?.view_id;
    let notation = text(&args, "notation").unwrap_or_default();
    let change = event(vec![
        ("type", Some(json!("viewNotationSet"))),
        ("view", Some(json!(view_id))),
        ("notation", (notation != "none").then(|| json!(notation))),
    ]);
    session.commit(&change, at)?;
    let now = session.opened()?;
    Ok(json!({ "view": super::read::view_summary(&now.workspace, now.view())? }))
}

fn set_enclosing_boundary(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args(
        "set_enclosing_boundary",
        &object(vec![("shown", Schema::Bool)]),
        args,
    )?;
    let opened = session.opened()?;
    if crate::opened::enclosing_switch(&opened.workspace, opened.view()).is_none() {
        return refused(
            "Open the view inside a box that stands in another box: only there is a box around to draw.",
        );
    }
    let change =
        json!({ "type": "viewEnclosingSet", "view": opened.view_id, "shown": args["shown"] });
    session.commit(&change, at)?;
    let now = session.opened()?;
    Ok(json!({ "view": super::read::view_summary(&now.workspace, now.view())? }))
}

fn set_key_meaning(
    session: &mut Session,
    args: Option<&Value>,
    at: &str,
    measure: &Measure,
) -> Answered {
    let schema = object(vec![
        ("entry_id", id()),
        (
            "meaning",
            Schema::Str {
                trim: true,
                min: None,
                max: Some(300.0),
            },
        ),
    ]);
    let args = parse_args("set_key_meaning", &schema, args)?;
    let entry_id = text(&args, "entry_id").unwrap_or_default();
    let opened = session.opened()?;
    let entries = super::read::key_now(session, &opened, measure)?;
    let Some(entry) = entries.iter().find(|e| e["id"] == entry_id) else {
        return refused(format!(
            "The key of this diagram has no entry {entry_id}: read_diagram lists its entries."
        ));
    };
    let meaning = text(&args, "meaning").unwrap_or_default();
    let change = event(vec![
        ("type", Some(json!("keyMeaningSet"))),
        ("entry", Some(json!(entry_id))),
        ("label", Some(entry["label"].clone())),
        ("meaning", (!meaning.is_empty()).then(|| json!(meaning))),
    ]);
    session.commit(&change, at)?;
    let now = session.opened()?;
    let entries = super::read::key_now(session, &now, measure)?;
    entries
        .into_iter()
        .find(|e| e["id"] == entry_id)
        .ok_or_else(|| Fault::Unported("a key entry gone with its meaning".into()))
}

fn move_box_into(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("box_id", id()), ("into_box_id", id().optional())]);
    let args = parse_args("move_box_into", &schema, args)?;
    let ws = session.opened()?.workspace;
    let object_id = text(&args, "box_id").unwrap_or_default();
    let into = text(&args, "into_box_id");
    box_of(&ws, object_id)?;
    if let Some(into) = into {
        box_of(&ws, into)?;
    }
    if !crate::boxes::can_move_into(&ws, object_id, into) {
        return refused(match into {
            None => format!("Box {object_id} cannot move out to the top: it stands there already."),
            Some(into) => format!(
                "Box {object_id} cannot move into {into}: not into itself, a box inside it, or the box it stands in already."
            ),
        });
    }
    let change = event(vec![
        ("type", Some(json!("objectMovedInto"))),
        ("object", Some(json!(object_id))),
        ("into", into.map(|i| json!(i))),
    ]);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?.workspace;
    let parent = crate::boxes::object(&now, object_id).and_then(|o| o.parent.clone());
    Ok(event(vec![
        ("id", Some(json!(object_id))),
        ("parent", parent.map(Value::String)),
    ]))
}

fn change_box_kind(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("box_id", id()),
        ("kind", Schema::Enum(ELEMENT_KINDS)),
        ("shape", Schema::Enum(BOX_SHAPES).optional()),
        (
            "uml",
            object(vec![
                ("metaclass", Schema::Enum(crate::uml_data::UML_METACLASSES)),
                (
                    "kind",
                    Schema::Enum(crate::uml_data::PSEUDOSTATE_KINDS).optional(),
                ),
            ])
            .optional(),
        ),
        (
            "sysml",
            object(vec![(
                "metaclass",
                Schema::Enum(super::typed::SYSML_METACLASSES),
            )])
            .optional(),
        ),
        ("technology", Schema::text(None, 200.0).optional()),
        ("icon", icon_name().optional()),
    ]);
    let args = parse_args("change_box_kind", &schema, args)?;
    let (uml, sysml) = (args.get("uml"), args.get("sysml"));
    let ws = session.opened()?.workspace;
    let object_id = text(&args, "box_id").unwrap_or_default();
    let was = box_of(&ws, object_id)?.clone();
    if let Some(icon) = text(&args, "icon") {
        icon_known(session, &ws, icon)?;
    }
    let metaclass = uml.as_ref().and_then(|u| u.get("metaclass")).cloned();
    let pseudostate = uml.as_ref().and_then(|u| u.get("kind")).cloned();
    let system = sysml.as_ref().and_then(|s| s.get("metaclass")).cloned();
    let to = BoxKind {
        kind: args.get("kind"),
        shape: args.get("shape"),
        pseudostate: pseudostate.as_ref(),
        technology: args.get("technology"),
        icon: args.get("icon"),
        uml: metaclass.as_ref(),
        sysml: system.as_ref(),
    };
    if let Some(problem) = crate::boxes::kind_change_problem(&ws, object_id, &to)? {
        return refused(format!("Box {object_id} cannot change its kind: {problem}"));
    }
    let change = event(vec![
        ("type", Some(json!("objectKindChanged"))),
        ("object", Some(json!(object_id))),
        ("kind", args.get("kind").cloned()),
        ("shape", args.get("shape").cloned()),
        ("uml", metaclass),
        ("pseudostate", pseudostate),
        ("sysml", system),
        ("technology", args.get("technology").cloned()),
        ("icon", args.get("icon").cloned()),
    ]);
    if !session.commit(&change, at)? {
        return Ok(changed(false));
    }
    let now_ws = session.opened()?.workspace;
    let Some(now) = crate::boxes::object(&now_ws, object_id) else {
        return Err(Fault::Unported("a box gone with its kind".into()));
    };
    Ok(event(vec![
        ("id", Some(json!(object_id))),
        ("kind", Some(json!(now.kind))),
        ("shape", now.shape.clone().map(Value::String)),
        ("uml", now.uml.clone()),
        ("sysml", now.sysml.clone()),
        ("technology", now.technology.clone().map(Value::String)),
        ("icon", now.icons.iter().flatten().next().map(|i| json!(i))),
        (
            "dropped",
            Some(json!(crate::boxes::dropped_by_kind_change(&was, now))),
        ),
    ]))
}

/// `cardsFor`: the boxes whose card stands for an object, nearest first: itself, the boxes it
/// stands in, and those of every node an instance of it runs in.
pub(crate) fn cards_for<'w>(
    ws: &'w Workspace,
    deployments: &crate::opened::Deployments<'w>,
    id: &str,
) -> Vec<&'w ModelObject> {
    let mut found = crate::boxes::ancestors(ws, Some(id));
    if let Some((_, nodes)) = deployments.instances_of(id) {
        for node in nodes {
            for above in crate::boxes::ancestors(ws, Some(node)) {
                if !found.iter().any(|o| std::ptr::eq(*o, above)) {
                    found.push(above);
                }
            }
        }
    }
    found
}

/// How a box that is placed on a view stands there (`ViewUse`): itself, around the frame of another, or
/// deployed in the node the view is inside.
fn stands_as(ws: &Workspace, view: &View, id: &str) -> &'static str {
    let found = crate::boxes::find_view(ws, &view.id);
    let held = found.is_some_and(|v| crate::opened::holds(ws, v, id));
    match &view.scope {
        Some(scope) if crate::opened::deployed_in(ws, scope, id) => "deployed",
        Some(_) if !held => "around",
        _ => "card",
    }
}

/// The first view a box stands on as itself, no flow.
#[cfg(feature = "full")]
pub(super) fn first_as_card<'w>(ws: &'w Workspace, id: &str) -> Option<&'w View> {
    let mut views = ws.views.iter().map(|v| &**v);
    views.find(|v| v.flow.is_none() && is_placed(v, id) && stands_as(ws, v, id) == "card")
}

fn find_usages(session: &mut Session, args: Option<&Value>) -> Answered {
    let args = parse_args("find_usages", &object(vec![("box_id", id())]), args)?;
    let ws = session.opened()?.workspace;
    let object_id = text(&args, "box_id").unwrap_or_default();
    let found = box_of(&ws, object_id)?;
    let deployments = crate::opened::Deployments::of(&ws);
    let within = |end: &str| {
        cards_for(&ws, &deployments, end)
            .iter()
            .any(|o| o.id == object_id)
    };
    let mut relationships = Vec::new();
    let mut others = Vec::new();
    for c in &ws.model.connections {
        let (from, to) = (within(&c.from), within(&c.to));
        if from == to {
            continue;
        }
        let (end, other) = if from {
            (&c.from, &c.to)
        } else {
            (&c.to, &c.from)
        };
        let Value::Object(mut said) = value(c) else {
            unreachable!("a connection is an object")
        };
        said.insert(
            "direction".into(),
            json!(if from { "outgoing" } else { "incoming" }),
        );
        said.insert("end_box_id".into(), json!(end));
        said.insert("other_box_id".into(), json!(other));
        relationships.push(Value::Object(said));
        others.push(other.clone());
    }
    let holders: HashSet<&str> = cards_for(&ws, &deployments, object_id)
        .iter()
        .map(|o| o.id.as_str())
        .collect();
    let card_on = |view: &View, id: &str| -> Option<String> {
        cards_for(&ws, &deployments, id)
            .into_iter()
            .find(|o| is_placed(view, &o.id))
            .map(|o| o.id.clone())
    };
    let mut views = Vec::new();
    for view in &ws.views {
        if view.flow.is_some() {
            continue;
        }
        let title = crate::sysml_layout::view_title(&ws, view);
        if is_placed(view, object_id) {
            let as_ = stands_as(&ws, view, object_id);
            views.push(
                json!({ "view_id": view.id, "title": title, "as": as_, "card_id": object_id }),
            );
            continue;
        }
        let Some(card) = card_on(view, object_id) else {
            continue;
        };
        let drawn = others.iter().any(|other| {
            card_on(view, other).is_some_and(|there| !holders.contains(there.as_str()))
        });
        if drawn {
            views.push(
                json!({ "view_id": view.id, "title": title, "as": "lifted", "card_id": card }),
            );
        }
    }
    let mut flows = Vec::new();
    for view in &ws.views {
        let Some(flow) = &view.flow else { continue };
        let mut steps = Vec::new();
        for (i, step) in flow.steps.iter().enumerate() {
            let through = crate::boxes::step_ends(&ws, step)
                .is_some_and(|(from, to)| within(&from) || within(&to));
            if through {
                steps.push(i + 1);
            }
        }
        if !steps.is_empty() {
            flows.push(json!({ "view_id": view.id, "title": crate::sysml_layout::view_title(&ws, view), "steps": steps }));
        }
    }
    let mut deployment = Vec::new();
    for node in &ws.model.objects {
        if crate::boxes::is_deployment_node(Some(node))
            && crate::opened::deployed_in(&ws, &node.id, object_id)
        {
            deployment.push(json!({ "box_id": node.id, "name": box_of(&ws, &node.id)?.name }));
        }
    }
    Ok(json!({
        "box": { "id": object_id, "name": found.name, "kind": found.kind },
        "views": views,
        "relationships": relationships,
        "flows": flows,
        "deployment": deployment,
    }))
}
