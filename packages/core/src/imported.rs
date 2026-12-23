//! `diagramImported`, as `importDiagram` in `packages/model/src/diagram/workspace.ts` makes it:
//! the boxes and relationships of a file (Mermaid, D2, Structurizr DSL, XMI, a drawing) onto a
//! view, with a boundary, frames and the boxes inside others on views of their own; their UML and
//! SysML, the ports on their boxes, the constraints on relationships, the regions of a state, the
//! notation of the view; a deployment diagram (`importDeployment`). An interaction is brought in by
//! `imported_interactions.rs`, the interactions a diagram names after the boxes. A box kept as
//! drawn keeps its figures (`svg_drawing.rs` checks them). A SysML text with its views answers
//! "not ported" yet.

use std::borrow::Cow;
use std::ops::RangeInclusive;

use serde_json::{Map, Value, json};

use crate::boxes::{
    self, BOX_SHAPES, CARD, CARD_GAP, COLUMN_KEYS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES,
    STICKY_NOTE, apart, card_size, find_view, grid_slot, is_placed, replace_view,
};
use crate::event::{Applied, NotApplied};
use crate::frames::{self, GROUP_STYLES};
use crate::js::{self, trim};
use crate::model::{Connection, ModelObject, Point, Size, TableColumn, View, Workspace};
use crate::opened::{can_show, ensure_view_inside, find_view_inside, frame_of, is_within};
use crate::quick::{HashMap, HashSet, IndexMap};
use crate::shared::Shared;
use crate::sysml_data;
use crate::uml::{self, Side};
use crate::uml_data;
use crate::valid;

fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(format!("diagramImported: {what}"))
}

/// What a plain diagram has that `importDiagram` reads, read as it reads it.
#[derive(Clone)]
pub(crate) struct Element<'v> {
    pub(crate) id: &'v str,
    pub(crate) kind: &'v str,
    pub(crate) name: &'v str,
    pub(crate) description: Option<&'v str>,
    technology: Option<&'v str>,
    external: bool,
    shape: Option<&'v Value>,
    columns: Option<&'v Value>,
    inside: Option<&'v Value>,
    attached_to: Option<&'v Value>,
    fill: Option<&'v Value>,
    icons: Option<&'v Value>,
    instances: Option<&'v Value>,
    pub(crate) uml: Option<&'v Value>,
    sysml: Option<&'v Value>,
    region: Option<&'v Value>,
    view_enclosing: Option<&'v Value>,
    /// Kept as drawn (J181): its figures; its text a drawing's (J180).
    svg: Option<&'v Value>,
    drawn_text: Option<&'v Value>,
}

struct Relationship<'v> {
    from: &'v str,
    to: &'v str,
    label: Option<&'v str>,
    technology: Option<&'v str>,
    colour: Option<&'v Value>,
    line: Option<&'v Value>,
    uml: Option<&'v Value>,
    sysml: Option<&'v Value>,
    constraints: Option<&'v Value>,
}

struct Boundary<'v> {
    id: &'v str,
    kind: &'v str,
    name: &'v str,
    members: Vec<&'v str>,
    uml: Option<&'v Value>,
}

struct Frame<'v> {
    id: &'v str,
    name: &'v str,
    members: Vec<&'v str>,
    parent: Option<&'v str>,
    style: Option<&'v Value>,
    colour: Option<&'v Value>,
}

/// An interaction a diagram names (`Diagram.referred`, #43): a sequence diagram of its own.
pub(crate) struct Referred<'v> {
    pub(crate) id: &'v str,
    pub(crate) name: &'v str,
    pub(crate) boxes: Vec<Element<'v>>,
    pub(crate) interaction: Option<&'v Value>,
    pub(crate) notation: Option<&'v Value>,
    pub(crate) owner: Option<&'v Value>,
}

pub(crate) struct Diagram<'v> {
    pub(crate) elements: Vec<Element<'v>>,
    relationships: Vec<Relationship<'v>>,
    boundary: Option<Boundary<'v>>,
    enclosing: Option<Boundary<'v>>,
    frames: Vec<Frame<'v>>,
    pub(crate) notation: Option<&'v Value>,
    pub(crate) title: Option<&'v Value>,
    pub(crate) interaction: Option<&'v Value>,
    pub(crate) referred: Vec<Referred<'v>>,
    /// The SysML v2 text it was read from (SysML 2/10) and the views that text defines (SysML 8/10).
    sysml_source: Option<&'v Value>,
    sysml_views: Option<&'v Value>,
    /// C4's deployment diagram (`isDeployment`): its nodes nest, what is deployed in them is an instance (J91).
    deployment: bool,
}

/// A text the reference takes as it is: absent, or a string. Anything else it would carry along
/// as no workspace holds it.
fn optional_text<'v>(item: &'v Map<String, Value>, key: &str) -> Applied<Option<&'v str>> {
    match item.get(key) {
        None => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        Some(_) => Err(unported(&format!("a {key} that is no text"))),
    }
}

fn required_text<'v>(item: &'v Map<String, Value>, key: &str) -> Applied<&'v str> {
    item.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| unported(&format!("a {key} that is no text")))
}

fn texts<'v>(value: Option<&'v Value>, what: &str) -> Applied<Vec<&'v str>> {
    value
        .and_then(Value::as_array)
        .and_then(|items| items.iter().map(Value::as_str).collect::<Option<Vec<_>>>())
        .ok_or_else(|| unported(&format!("{what} that are no list of texts")))
}

fn boundary(value: Option<&Value>) -> Applied<Option<Boundary<'_>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let Value::Object(b) = value else {
        return Err(unported("a boundary that is no object"));
    };
    Ok(Some(Boundary {
        id: required_text(b, "id")?,
        kind: required_text(b, "kind")?,
        name: required_text(b, "name")?,
        members: texts(b.get("members"), "members")?,
        uml: b.get("uml"),
    }))
}

impl<'v> Diagram<'v> {
    /// `{ level: 'context', elements: boxes, relationships: [], interaction }`: an interaction a
    /// diagram names, brought in as a diagram of its own.
    pub(crate) fn of_boxes(elements: Vec<Element<'v>>, interaction: Option<&'v Value>) -> Self {
        Diagram {
            elements,
            relationships: Vec::new(),
            boundary: None,
            enclosing: None,
            frames: Vec::new(),
            notation: None,
            title: None,
            interaction,
            referred: Vec::new(),
            sysml_source: None,
            sysml_views: None,
            deployment: false,
        }
    }
}

/// The elements of a diagram, or the boxes of an interaction it names, read as `importDiagram` reads them.
fn read_elements(elements: &[Value]) -> Applied<Vec<Element<'_>>> {
    elements
        .iter()
        .map(|element| {
            let Value::Object(e) = element else {
                return Err(unported("an element that is no object"));
            };
            let id = required_text(e, "id")?;
            let kind = required_text(e, "kind")?;
            if !boxes::ELEMENT_KINDS.contains(&kind) {
                return Err(unported("an element of no kind there is"));
            }
            let shape = e.get("shape");
            Ok(Element {
                id,
                kind,
                name: required_text(e, "name")?,
                description: optional_text(e, "description")?,
                technology: optional_text(e, "technology")?,
                external: e.get("external") == Some(&Value::Bool(true)),
                shape,
                columns: e.get("columns"),
                inside: e.get("inside"),
                attached_to: e.get("attachedTo"),
                fill: e.get("fill"),
                icons: e.get("icons"),
                instances: e.get("instances"),
                uml: e.get("uml"),
                sysml: e.get("sysml"),
                region: e.get("region"),
                view_enclosing: e.get("viewEnclosing"),
                svg: e.get("svg"),
                drawn_text: e.get("drawnText"),
            })
        })
        .collect()
}

/// The interactions a diagram names, by their ids in the file; what the reference would read
/// otherwise than as an object of them is not ported.
fn read_referred(value: Option<&Value>) -> Applied<Vec<Referred<'_>>> {
    let all = match value {
        None | Some(Value::Null) => return Ok(Vec::new()),
        Some(Value::Object(all)) => all,
        Some(_) => return Err(unported("interactions named that are no object")),
    };
    all.iter()
        .map(|(id, one)| {
            let Value::Object(one) = one else {
                return Err(unported("an interaction named that is no object"));
            };
            let boxes = one
                .get("boxes")
                .and_then(Value::as_array)
                .ok_or_else(|| unported("boxes of an interaction named that are no list"))?;
            Ok(Referred {
                id,
                name: required_text(one, "name")?,
                boxes: read_elements(boxes)?,
                interaction: one.get("interaction"),
                notation: one.get("notation"),
                owner: one.get("owner"),
            })
        })
        .collect()
}

/// The diagram of the event, or "not ported" for what the core does not read.
pub(crate) fn read(value: &Value) -> Applied<Diagram<'_>> {
    let mut diagram = read_file(value)?;
    // `withPortsFreed`: logs of before 2026-12-23 may hold a port on a box in or on it.
    let circling = ports_on_themselves(&diagram.elements);
    for element in &mut diagram.elements {
        if circling.contains(element.id) {
            element.attached_to = None;
        }
    }
    Ok(diagram)
}

/// The diagram as a file gives it, whatever its elements are named: a reader of an import
/// (src/import/) only asks whether it is valid.
pub(crate) fn read_file(value: &Value) -> Applied<Diagram<'_>> {
    let Value::Object(diagram) = value else {
        return Err(unported("a diagram that is no object"));
    };
    let elements = read_elements(
        diagram
            .get("elements")
            .and_then(Value::as_array)
            .ok_or_else(|| unported("elements that are no list"))?,
    )?;
    let relationships = diagram
        .get("relationships")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("relationships that are no list"))?
        .iter()
        .map(|relationship| {
            let Value::Object(r) = relationship else {
                return Err(unported("a relationship that is no object"));
            };
            Ok(Relationship {
                from: required_text(r, "from")?,
                to: required_text(r, "to")?,
                label: optional_text(r, "label")?,
                technology: optional_text(r, "technology")?,
                colour: r.get("colour"),
                line: r.get("line"),
                uml: r.get("uml"),
                sysml: r.get("sysml"),
                constraints: r.get("constraints"),
            })
        })
        .collect::<Applied<Vec<_>>>()?;
    let frames = match diagram.get("frames") {
        None => Vec::new(),
        Some(Value::Array(frames)) => frames
            .iter()
            .map(|frame| {
                let Value::Object(f) = frame else {
                    return Err(unported("a frame that is no object"));
                };
                Ok(Frame {
                    id: required_text(f, "id")?,
                    name: required_text(f, "name")?,
                    members: texts(f.get("members"), "members")?,
                    parent: optional_text(f, "parent")?,
                    style: f.get("style"),
                    colour: f.get("colour"),
                })
            })
            .collect::<Applied<Vec<_>>>()?,
        Some(_) => return Err(unported("frames that are no list")),
    };
    Ok(Diagram {
        elements,
        relationships,
        boundary: boundary(diagram.get("boundary"))?,
        enclosing: boundary(diagram.get("enclosing"))?,
        frames,
        notation: diagram.get("notation"),
        title: diagram.get("title"),
        interaction: diagram.get("interaction"),
        referred: read_referred(diagram.get("referred"))?,
        sysml_source: diagram.get("sysmlSource"),
        sysml_views: diagram.get("sysmlViews"),
        deployment: diagram.get("level").and_then(Value::as_str) == Some("deployment"),
    })
}

/// `sysmlDiagramViewsProblem`: the SysML views of a diagram, each named, owned by an element of
/// it or none, of a notation there is, exposing its elements, inside a view before it.
fn sysml_views_ok(views: Option<&Value>, ids: &HashSet<&str>) -> bool {
    let Some(views) = views else {
        return true;
    };
    let Some(views) = views.as_array() else {
        return false;
    };
    let known = |id: &Value| id.as_str().is_some_and(|id| ids.contains(id));
    views.iter().enumerate().all(|(at, view)| {
        view.as_object().is_some_and(|view| {
            valid::said(view.get("name"))
                && view.get("owner").is_none_or(known)
                && view
                    .get("notation")
                    .is_none_or(|n| among(boxes::VIEW_NOTATIONS, Some(n)))
                && view
                    .get("exposes")
                    .and_then(Value::as_array)
                    .is_some_and(|exposes| exposes.iter().all(known))
                && view.get("within").is_none_or(|within| {
                    within
                        .as_f64()
                        .is_some_and(|n| n.fract() == 0.0 && n >= 0.0 && n < at as f64)
                })
                && view.get("places").is_none_or(Value::is_object)
                && view.get("sysml").is_some_and(valid::sysml_view_ok)
        })
    })
}

/// `freeSysmlSourceId`: `s1`, `s2`, the first id no text of the workspace has.
fn free_sysml_source_id(ws: &Workspace) -> String {
    let taken: HashSet<&str> = ws
        .sysml_sources
        .as_deref()
        .unwrap_or_default()
        .iter()
        .filter_map(|s| s.get("id").and_then(Value::as_str))
        .collect();
    (1..)
        .map(|n| format!("s{n}"))
        .find(|id| !taken.contains(id.as_str()))
        .unwrap_or_default()
}

/// `/^[A-Za-z_][A-Za-z0-9_]*$/`.
fn is_element_id(id: &str) -> bool {
    let mut chars = id.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn among(list: &[&str], value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|s| list.contains(&s))
}

/// `columnsProblem`, as a yes or no.
fn columns_valid(columns: &Value) -> bool {
    let Value::Array(columns) = columns else {
        return false;
    };
    columns.iter().all(|column| {
        let Value::Object(c) = column else {
            return false;
        };
        c.get("name")
            .and_then(Value::as_str)
            .is_some_and(|name| !trim(name).is_empty())
            && c.get("type")
                .is_none_or(|t| t.as_str().is_some_and(|t| !trim(t).is_empty()))
            && c.get("key").is_none_or(|k| among(COLUMN_KEYS, Some(k)))
    })
}

/// Whether a boundary's members are elements, each once, in their order.
pub(crate) fn in_order<'v>(elements: impl Iterator<Item = &'v str>, members: &[&str]) -> bool {
    let named: HashSet<&str> = members.iter().copied().collect();
    elements
        .filter(|id| named.contains(id))
        .eq(members.iter().copied())
}

/// The chains of boxes each inside the next, walked once each.
#[derive(Default)]
pub(crate) struct Chains<'v> {
    ends: HashMap<&'v str, bool>,
}

impl<'v> Chains<'v> {
    /// Whether the way out of a box ends: it stands inside itself by no way round, nor does a box
    /// around it. `inside`: what a box stands in.
    pub(crate) fn end(&mut self, id: &'v str, inside: impl Fn(&str) -> Option<&'v str>) -> bool {
        let mut way = Vec::new();
        let mut at = Some(id);
        let ends = loop {
            let Some(id) = at else {
                break true;
            };
            // A box on this way is not said to end yet: met again, it is around itself.
            if let Some(known) = self.ends.get(id) {
                break *known;
            }
            self.ends.insert(id, false);
            way.push(id);
            at = inside(id);
        };
        for id in way {
            self.ends.insert(id, ends);
        }
        ends
    }
}

/// `isPortOf`: whether an element is a port, which a box's border holds (J109).
fn is_port(element: &Element) -> bool {
    let is = |data: Option<&Value>, metaclass: &str| {
        data.and_then(|d| d.get("metaclass"))
            .and_then(Value::as_str)
            == Some(metaclass)
    };
    is(element.uml, "Port") || is(element.sysml, "PortUsage")
}

/// `portsOnThemselves`: the ports stuck on a box that stands in or on them, each on its own way out.
fn ports_on_themselves<'v>(elements: &[Element<'v>]) -> HashSet<&'v str> {
    let mut found = HashSet::default();
    let ports: Vec<&Element> = (elements.iter())
        .filter(|e| e.attached_to.is_some() && is_port(e))
        .collect();
    if ports.is_empty() {
        return found;
    }
    let by_id: HashMap<&str, &Element> = elements.iter().map(|e| (e.id, e)).collect();
    let around = |id: &str| {
        let element = by_id.get(id)?;
        let on = element.attached_to.filter(|_| is_port(element));
        element.inside.or(on)?.as_str()
    };
    for port in ports {
        let mut passed = HashSet::default();
        let mut at = port.attached_to.and_then(Value::as_str);
        while let Some(id) = at {
            if !passed.insert(id) {
                break;
            }
            if id == port.id {
                found.insert(port.id);
            }
            at = around(id);
        }
    }
    found
}

/// `validateDiagram`, for what a plain diagram has: whether the reference takes it.
pub(crate) fn is_valid(diagram: &Diagram) -> bool {
    let mut ids: HashSet<&str> = HashSet::default();
    let mut by_id: HashMap<&str, &Element> = HashMap::default();
    for element in &diagram.elements {
        if !is_element_id(element.id) || !ids.insert(element.id) {
            return false;
        }
        by_id.insert(element.id, element);
    }
    if diagram
        .sysml_source
        .is_some_and(|source| !valid::sysml_source_ok(source))
        || !sysml_views_ok(diagram.sysml_views, &ids)
    {
        return false;
    }
    for element in &diagram.elements {
        if element.technology.is_some()
            && matches!(element.kind, "person" | "softwareSystem" | "box")
        {
            return false;
        }
    }
    let find = |id: &str| by_id.get(id).copied();
    let circling = ports_on_themselves(&diagram.elements);
    let mut chains = Chains::default();
    for element in &diagram.elements {
        if let Some(shape) = element.shape
            && (!among(BOX_SHAPES, Some(shape)) || !boxes::can_have_shape(element.kind))
        {
            return false;
        }
        if let Some(columns) = element.columns
            && (element.shape.and_then(Value::as_str) != Some("table") || !columns_valid(columns))
        {
            return false;
        }
        if let Some(inside) = element.inside {
            if !inside.as_str().is_some_and(|id| ids.contains(id)) {
                return false;
            }
            let around = |id: &str| find(id)?.inside?.as_str();
            if !chains.end(element.id, around) {
                return false;
            }
        }
        if let Some(instances) = element.instances
            && (element.kind != "deploymentNode"
                || boxes::tidy_instances(Some(instances)).as_deref() != instances.as_str())
        {
            return false;
        }
        if element.fill.is_some() && !among(FILL_COLOURS, element.fill) {
            return false;
        }
        if element.drawn_text.is_some_and(|d| *d != Value::Bool(true))
            || element
                .svg
                .is_some_and(|svg| !crate::svg_drawing::is_drawing(svg))
        {
            return false;
        }
        if let Some(icons) = element.icons {
            let named = icons.as_array().is_some_and(|icons| {
                icons.iter().all(|icon| {
                    icon.as_str().is_some_and(|icon| {
                        let mut chars = icon.chars();
                        chars
                            .next()
                            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
                            && chars
                                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
                    })
                })
            });
            if !named {
                return false;
            }
        }
        if let Some(on) = element.attached_to {
            // A sticky note, or a UML port on its box's border (J109).
            if element.shape.and_then(Value::as_str) != Some("stickyNote") && !is_port(element) {
                return false;
            }
            let on = on.as_str().and_then(find);
            match on {
                Some(on) if on.id != element.id => {
                    if on.shape.and_then(Value::as_str) == Some("stickyNote")
                        || circling.contains(element.id)
                    {
                        return false;
                    }
                }
                _ => return false,
            }
        }
    }
    for element in &diagram.elements {
        if element.view_enclosing.is_some_and(|v| !v.is_boolean()) {
            return false;
        }
        if let Some(region) = element.region
            && (element.inside.is_none() || !region.as_str().is_some_and(|r| !trim(r).is_empty()))
        {
            return false;
        }
        // A diagram names a constraint's relationship there (#42): it has no ids of relationships.
        if let Some(uml) = element.uml
            && (!valid::uml_element_ok(uml) || uml.get("connection").is_some())
        {
            return false;
        }
        if element
            .sysml
            .is_some_and(|sysml| !valid::sysml_element_ok(sysml))
        {
            return false;
        }
    }
    // Each constraint a relationship names is a constraint of the diagram, on one relationship.
    let mut constraining: HashSet<&str> = HashSet::default();
    for r in &diagram.relationships {
        let Some(constraints) = r.constraints else {
            continue;
        };
        let Some(constraints) = constraints.as_array().filter(|c| !c.is_empty()) else {
            return false;
        };
        for id in constraints {
            let note = id.as_str().and_then(find);
            let Some(note) = note.filter(|note| {
                note.uml.and_then(|u| u.get("metaclass")) == Some(&json!("Constraint"))
            }) else {
                return false;
            };
            if !constraining.insert(note.id) {
                return false;
            }
        }
    }
    if diagram
        .notation
        .is_some_and(|n| !among(boxes::VIEW_NOTATIONS, Some(n)))
    {
        return false;
    }
    // An interaction's lifelines are elements of the file; those of one it names are its boxes.
    if diagram
        .interaction
        .is_some_and(|interaction| !valid::interaction_ok(interaction, &ids))
    {
        return false;
    }
    for one in &diagram.referred {
        let mut named: HashSet<&str> = HashSet::default();
        if one
            .boxes
            .iter()
            .any(|b| !is_element_id(b.id) || !named.insert(b.id))
            || !one
                .interaction
                .is_some_and(|interaction| valid::interaction_ok(interaction, &named))
            || one
                .notation
                .is_some_and(|n| !among(boxes::VIEW_NOTATIONS, Some(n)))
            || one
                .owner
                .is_some_and(|owner| !owner.as_str().is_some_and(|o| ids.contains(o)))
        {
            return false;
        }
    }
    let uml_ok = |b: &Boundary| b.uml.is_none_or(valid::uml_element_ok);
    if diagram.boundary.as_ref().is_some_and(|b| !uml_ok(b))
        || diagram.enclosing.as_ref().is_some_and(|b| !uml_ok(b))
    {
        return false;
    }
    if let Some(boundary) = &diagram.boundary
        && (!is_element_id(boundary.id)
            || ids.contains(boundary.id)
            || !matches!(boundary.kind, "softwareSystem" | "container")
            || !in_order(diagram.elements.iter().map(|e| e.id), &boundary.members))
    {
        return false;
    }
    if let Some(enclosing) = &diagram.enclosing {
        let Some(boundary) = &diagram.boundary else {
            return false;
        };
        if !is_element_id(enclosing.id)
            || ids.contains(enclosing.id)
            || enclosing.id == boundary.id
            || !matches!(enclosing.kind, "softwareSystem" | "container")
            || !in_order(diagram.elements.iter().map(|e| e.id), &enclosing.members)
            || !enclosing
                .members
                .iter()
                .copied()
                .collect::<HashSet<_>>()
                .is_disjoint(&boundary.members.iter().copied().collect())
        {
            return false;
        }
    }
    let frame_ids: HashSet<&str> = diagram.frames.iter().map(|frame| frame.id).collect();
    for frame in &diagram.frames {
        if frame.style.is_some() && !among(GROUP_STYLES, frame.style) {
            return false;
        }
        if frame.colour.is_some() && !among(LINE_COLOURS, frame.colour) {
            return false;
        }
        if frame
            .parent
            .is_some_and(|parent| !frame_ids.contains(parent))
        {
            return false;
        }
        if frame.members.iter().any(|id| !ids.contains(id)) {
            return false;
        }
    }
    let boundary_id = diagram.boundary.as_ref().map(|b| b.id);
    if let Some(enclosing) = &diagram.enclosing
        && diagram
            .relationships
            .iter()
            .any(|r| r.from == enclosing.id || r.to == enclosing.id)
    {
        return false;
    }
    diagram.relationships.iter().all(|r| {
        (r.colour.is_none() || among(LINE_COLOURS, r.colour))
            && (r.line.is_none() || among(LINE_STYLES, r.line))
            && r.uml.is_none_or(valid::uml_connection_ok)
            && r.sysml.is_none_or(valid::sysml_connection_ok)
            && [r.from, r.to]
                .iter()
                .all(|end| ids.contains(end) || boundary_id == Some(*end))
    })
}

/// A place an event gives for a card: `{x, y}` with numbers, and a size where it says one.
#[derive(Clone, Copy)]
struct Wanted {
    at: Point,
    size: Option<Size>,
}

/// `places` and `inside` of the event, by the file's ids.
fn read_places(value: Option<&Value>) -> Applied<HashMap<&str, Wanted>> {
    let Some(value) = value else {
        return Ok(HashMap::default());
    };
    let Value::Object(places) = value else {
        return Err(unported("places that are no record"));
    };
    let number = |p: &Map<String, Value>, key: &str| p.get(key).and_then(Value::as_f64);
    places
        .iter()
        .map(|(id, place)| {
            let Value::Object(p) = place else {
                return Err(unported("a place that is no point"));
            };
            let (Some(x), Some(y)) = (number(p, "x"), number(p, "y")) else {
                return Err(unported("a place that is no point"));
            };
            // `isSize`: finite numbers above nothing.
            let size = match (number(p, "width"), number(p, "height")) {
                (Some(width), Some(height))
                    if width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0 =>
                {
                    Some(Size { width, height })
                }
                _ => None,
            };
            Ok((
                id.as_str(),
                Wanted {
                    at: Point { x, y },
                    size,
                },
            ))
        })
        .collect()
}

/// A card for `placeEach`.
struct Card {
    id: String,
    at: Option<Point>,
    size: Option<Size>,
    as_drawn: bool,
}

/// The cards of a view by cells of the plane, for `place_each`: each where it is now, the place it
/// was before forgotten. A drawing of thousands of cards is not gone over for each of them.
#[derive(Default)]
struct PlacedCards {
    cards: Vec<Option<(Point, Size)>>,
    of: HashMap<String, usize>,
    cells: HashMap<(i64, i64), Vec<usize>>,
    /// Those over more cells than are worth a list each: near every card.
    everywhere: Vec<usize>,
}

impl PlacedCards {
    const CELL: f64 = 256.0;
    const MANY: f64 = 4096.0;

    /// The cells a card covers with the gap round it, the first and the last each way; none where
    /// they are too many.
    fn cells_of(at: Point, size: Size) -> Option<[RangeInclusive<i64>; 2]> {
        let along = |from: f64, length: f64| {
            let first = ((from - CARD_GAP) / Self::CELL).floor();
            (first, ((from + length + CARD_GAP) / Self::CELL).floor())
        };
        let (x, y) = (along(at.x, size.width), along(at.y, size.height));
        ((x.1 - x.0 + 1.0) * (y.1 - y.0 + 1.0) <= Self::MANY)
            .then(|| [x, y].map(|(first, last)| first as i64..=last as i64))
    }

    fn put(&mut self, id: &str, at: Point, size: Size) {
        let index = self.cards.len();
        self.cards.push(Some((at, size)));
        if let Some(before) = self.of.insert(id.to_owned(), index) {
            self.cards[before] = None;
        }
        match Self::cells_of(at, size) {
            Some([xs, ys]) => {
                for x in xs {
                    for y in ys.clone() {
                        self.cells.entry((x, y)).or_default().push(index);
                    }
                }
            }
            None => self.everywhere.push(index),
        }
    }

    /// Whether a card there is clear of them all.
    fn free(&self, at: Point, size: Size) -> bool {
        let clear = |index: &usize| {
            crate::work::did(1);
            self.cards[*index].is_none_or(|(other, other_size)| apart(at, size, other, other_size))
        };
        match Self::cells_of(at, size) {
            Some([xs, ys]) => {
                self.everywhere.iter().all(clear)
                    && xs.into_iter().all(|x| {
                        let mut cells = ys.clone().filter_map(|y| self.cells.get(&(x, y)));
                        cells.all(|cell| cell.iter().all(clear))
                    })
            }
            None => (0..self.cards.len()).all(|index| clear(&index)),
        }
    }
}

/// `placeEach`: `placeWanted` for many cards in turn, each seeing those before it.
fn place_each(view: &View, cards: &[Card]) -> View {
    if cards.is_empty() {
        return view.clone();
    }
    let mut out = view.clone();
    let mut sizes = view.sizes.clone().unwrap_or_default();
    let attached = |id: &str| view.attached.as_ref().is_some_and(|a| a.contains_key(id));
    let size_of = |sizes: &IndexMap<String, Size>, id: &str| sizes.get(id).copied().unwrap_or(CARD);
    // The cards in the way of a new one: a note stuck on a card is in nobody's way.
    let mut near = PlacedCards::default();
    for (id, at) in view.positions.iter().filter(|(id, _)| !attached(id)) {
        near.put(id, *at, size_of(&sizes, id));
    }
    let frames: Vec<frames::Rect> = if view.groups.as_ref().is_some_and(|g| !g.is_empty()) {
        frames::frame_boxes(view, &HashSet::default())
            .into_values()
            .collect()
    } else {
        Vec::new()
    };
    let mut count = out.positions.len();
    let mut sized = false;
    for card in cards {
        let size = card.size.unwrap_or(CARD);
        // Kept as drawn (J181): where the drawing has it, in the way of none.
        let mut to = card.at.filter(|at| card.as_drawn || near.free(*at, size));
        let mut index = count;
        while to.is_none() {
            let slot = grid_slot(index);
            if near.free(slot, size)
                && frames.iter().all(|f| {
                    apart(
                        slot,
                        size,
                        Point { x: f.x, y: f.y },
                        Size {
                            width: f.width,
                            height: f.height,
                        },
                    )
                })
            {
                to = Some(slot);
            }
            index += 1;
        }
        let to = to.expect("a free slot");
        if !out.positions.contains_key(&card.id) {
            count += 1;
        }
        out.positions.insert(card.id.clone(), to);
        if let Some(size) = card.size {
            sized = true;
            if size == CARD {
                sizes.shift_remove(&card.id);
            } else {
                sizes.insert(card.id.clone(), size);
            }
        }
        if !attached(&card.id) && !card.as_drawn {
            near.put(&card.id, to, size_of(&sizes, &card.id));
        }
    }
    // As `place` leaves it: the sizes last once a card brought one, and none when there are none.
    if sized {
        out.sizes = (!sizes.is_empty()).then_some(sizes);
    }
    out
}

/// `importDiagram` for a plain diagram, on a view that is open, and the interactions it names
/// after it (`importNamedInteractions`).
pub fn import_diagram<'a>(
    ws: &'a Workspace,
    view_id: &str,
    value: Option<&Value>,
    places_value: Option<&Value>,
    inside_value: Option<&Value>,
    as_drawn: bool,
) -> Applied<Cow<'a, Workspace>> {
    let diagram = read(value.ok_or_else(|| unported("no diagram"))?)?;
    let imported = import_boxes(ws, view_id, &diagram, places_value, inside_value, as_drawn)?;
    crate::imported_interactions::import_named_interactions(ws, imported, view_id, &diagram, None)
}

/// `importedLines`: the lines a view draws between the elements of a diagram brought onto it, one
/// level up and one per pair of boxes and way round for what is inside them: from and to by the
/// ids of the elements, with what each says.
pub(crate) fn imported_lines(
    ws: &Workspace,
    view_id: &str,
    value: &Value,
) -> Applied<Vec<(String, String, Option<String>)>> {
    // Without the interactions the diagram names, whose boxes would come after its own.
    let diagram = read(value)?;
    let after = import_boxes(ws, view_id, &diagram, None, None, false)?;
    let (Cow::Owned(after), Some(view)) = (&after, find_view(&after, view_id)) else {
        return Ok(Vec::new());
    };
    // The elements are added last, in their order; of a deployment diagram not the instances of
    // boxes the workspace has.
    let made: Vec<&str> = (diagram.elements.iter())
        .filter(|e| !diagram.deployment || deployment_instance(ws, &diagram, e).is_none())
        .map(|e| e.id)
        .collect();
    let added = &after.model.objects[ws.model.objects.len()..];
    let last = match added.len().checked_sub(made.len()) {
        Some(before) => &added[before..],
        // `slice(-n)`: the last `n`.
        None => &added[added.len().saturating_sub(made.len() - added.len())..],
    };
    let file_ids: HashMap<&str, &str> = (last.iter().map(|o| o.id.as_str())).zip(made).collect();
    let says = |label: Option<&str>, technology: Option<&str>| {
        let filled = |text: &&str| !text.is_empty();
        let how = technology.filter(filled).map(|t| format!("[{t}]"));
        let said: Vec<String> = (label.filter(filled).map(str::to_string).into_iter())
            .chain(how)
            .collect();
        (!said.is_empty()).then(|| said.join(" "))
    };
    let own: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    let mut lines = Vec::new();
    let mut line = |from: &str, to: &str, label: Option<String>| {
        if let (Some(from), Some(to)) = (file_ids.get(from), file_ids.get(to)) {
            lines.push((from.to_string(), to.to_string(), label));
        }
    };
    for c in &after.model.connections {
        if own.contains(c.id.as_str()) {
            line(
                &c.from,
                &c.to,
                says(c.label.as_deref(), c.technology.as_deref()),
            );
        }
    }
    for lifted in crate::lifted::lifted_connections(after, view_id) {
        let (label, technology) = crate::lifted::lifted_label(&lifted);
        let said = says(label.as_deref(), technology.as_deref());
        line(&lifted.from, &lifted.to, said);
    }
    Ok(lines)
}

fn import_boxes<'a>(
    ws: &'a Workspace,
    view_id: &str,
    diagram: &Diagram,
    places_value: Option<&Value>,
    inside_value: Option<&Value>,
    as_drawn: bool,
) -> Applied<Cow<'a, Workspace>> {
    let places = read_places(places_value)?;
    let inside_places = read_places(inside_value)?;
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !is_valid(diagram) {
        return Ok(Cow::Borrowed(ws));
    }
    if diagram.deployment {
        if view.flow.is_some() {
            return Ok(Cow::Borrowed(ws));
        }
        return import_deployment(ws, &view.clone(), diagram, &places);
    }
    let view = view.clone();
    // A frame inside itself (refused nowhere) the reference walks for ever.
    for frame in &diagram.frames {
        let mut seen = HashSet::from_iter([frame.id]);
        let mut at = frame.parent;
        while let Some(id) = at {
            if !seen.insert(id) {
                return Err(unported("a frame inside itself"));
            }
            at = diagram
                .frames
                .iter()
                .find(|f| f.id == id)
                .and_then(|f| f.parent);
        }
    }
    let mut taken: HashSet<String> = ws.model.objects.iter().map(|o| o.id.clone()).collect();
    let scope = view
        .scope
        .as_deref()
        .and_then(|id| ws.model.objects.iter().find(|o| o.id == id));

    let mut objects: Vec<ModelObject> = Vec::new();
    let mut ids: HashMap<&str, String> = HashMap::default();
    let mut frame: Option<String> = None;
    let mut own_frame = false;
    if let Some(boundary) = &diagram.boundary {
        let id = match scope {
            Some(scope) if scope.kind == boundary.kind => scope.id.clone(),
            _ => {
                own_frame = true;
                let id = crate::gather::unique_id(boundary.name, &mut taken);
                objects.push(ModelObject {
                    id: id.clone(),
                    kind: boundary.kind.to_string(),
                    name: boundary.name.to_string(),
                    parent: scope.map(|s| s.id.clone()),
                    uml: uml_data::tidy_uml_element(boundary.uml),
                    ..ModelObject::default()
                });
                id
            }
        };
        ids.insert(boundary.id, id.clone());
        frame = Some(id);
    }
    let members: HashSet<&str> = diagram
        .boundary
        .as_ref()
        .map(|b| b.members.iter().copied().collect())
        .unwrap_or_default();
    let outside = if diagram.boundary.is_some() && !own_frame {
        scope.and_then(|s| s.parent.clone())
    } else {
        scope.map(|s| s.id.clone())
    };
    for element in &diagram.elements {
        let name = trim(element.name);
        let id =
            crate::gather::unique_id(if name.is_empty() { element.id } else { name }, &mut taken);
        ids.insert(element.id, id);
    }
    // The SysML v2 text it was read from (SysML 2/10), kept under an id of its own that its boxes name.
    let given_source = diagram.sysml_source.and_then(|s| s.get("id"));
    let sysml_source = diagram
        .sysml_source
        .and_then(Value::as_object)
        .map(|given| {
            let mut source = given.clone();
            source.shift_remove("context");
            source.insert("id".into(), json!(free_sysml_source_id(ws)));
            source.insert("view".into(), json!(view.id));
            source
        });
    let sourced = |sysml: Option<Value>| match (sysml, &sysml_source) {
        (Some(mut sysml), Some(source)) => {
            if let Some(origin) = sysml.get_mut("origin").and_then(Value::as_object_mut)
                && origin.get("source") == given_source
            {
                origin.insert("source".into(), source["id"].clone());
            }
            Some(sysml)
        }
        (sysml, _) => sysml,
    };
    for element in &diagram.elements {
        // A port stuck on a box of the file is a part of that box (J109), and stands on it.
        let uml = uml_data::tidy_uml_element(element.uml);
        let sysml = sourced(sysml_data::tidy_element(element.sysml));
        let port = uml::is_port(Some(&ModelObject {
            uml: element.uml.cloned(),
            sysml: element.sysml.cloned(),
            ..ModelObject::default()
        }));
        let stuck = element
            .attached_to
            .and_then(Value::as_str)
            .filter(|_| port)
            .and_then(|on| ids.get(on).cloned());
        let parent = match element.inside.and_then(Value::as_str) {
            Some(inside) => ids.get(inside).cloned(),
            None if stuck.is_some() => stuck,
            None if members.contains(element.id) => frame.clone(),
            None => outside.clone(),
        };
        let sticky = element.shape.and_then(Value::as_str) == Some("stickyNote");
        let columns = match element.columns {
            None => None,
            Some(columns) => {
                let read: Vec<TableColumn> =
                    js::read(columns).ok_or_else(|| unported("columns the core does not read"))?;
                if serde_json::to_value(&read).ok().as_ref() != Some(columns) {
                    return Err(unported("columns with more than a name, a type and a key"));
                }
                Some(read)
            }
        };
        let fill = element.fill.and_then(Value::as_str);
        objects.push(ModelObject {
            id: ids[element.id].clone(),
            kind: element.kind.to_string(),
            name: element.name.to_string(),
            parent,
            description: element.description.map(str::to_string),
            technology: element
                .technology
                .filter(|_| boxes::has_technology(element.kind))
                .map(str::to_string),
            external: (boxes::can_be_external(element.kind) && element.external).then_some(true),
            shape: element.shape.and_then(Value::as_str).map(str::to_string),
            columns,
            fill: fill
                .filter(|fill| !(*fill == "yellow" && sticky))
                .map(str::to_string),
            icons: if sticky {
                None
            } else {
                boxes::valid_icons(ws, element.icons).filter(|icons| !icons.is_empty())
            },
            uml,
            sysml,
            // Kept as drawn (J181): its figures, until it is converted to a shape of ours.
            svg: element.svg.cloned(),
            // Its text a drawing's (J180): far out, shown small as the drawing shows it.
            drawn_text: (element.drawn_text == Some(&Value::Bool(true))).then_some(true),
            ..ModelObject::default()
        });
    }
    let mut next = ws.model.connections.len() + 1;
    let mut used: HashSet<String> = ws.model.connections.iter().map(|c| c.id.clone()).collect();
    let mut connections: Vec<Connection> = Vec::new();
    // A constraint on a relationship (#42) names the connection made of it.
    let mut constrained: HashMap<String, String> = HashMap::default();
    for r in &diagram.relationships {
        let (from, to) = (ids[r.from].clone(), ids[r.to].clone());
        // A card connected with itself is kept only where the file says so (J105).
        if from == to && r.from != r.to {
            continue;
        }
        while used.contains(&format!("c{next}")) {
            next += 1;
        }
        let id = format!("c{next}");
        next += 1;
        used.insert(id.clone());
        for note in r
            .constraints
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if let Some(note) = note.as_str().and_then(|note| ids.get(note)) {
                constrained.insert(note.clone(), id.clone());
            }
        }
        connections.push(Connection {
            id,
            from,
            to,
            label: r.label.map(str::to_string),
            technology: r.technology.map(str::to_string),
            colour: r.colour.and_then(Value::as_str).map(str::to_string),
            line: r.line.and_then(Value::as_str).map(str::to_string),
            uml: uml_data::tidy_uml_connection(r.uml),
            sysml: sysml_data::tidy_connection(r.sysml),
            ..Connection::default()
        });
    }
    for object in &mut objects {
        if let Some(on) = constrained.get(&object.id)
            && let Some(Value::Object(uml)) = &mut object.uml
            && uml.get("metaclass") == Some(&json!("Constraint"))
        {
            uml.insert("connection".to_string(), json!(on));
        }
    }

    let mut result = ws.clone();
    result
        .model
        .objects
        .extend(objects.iter().cloned().map(Shared::from));
    result
        .model
        .connections
        .extend(connections.iter().cloned().map(Shared::from));
    let by_new: HashMap<&str, &str> = ids.iter().map(|(file, id)| (id.as_str(), *file)).collect();
    // Each sticky note of the file stuck on a card, to that card, by their new ids.
    let stuck_on: HashMap<&str, &str> = diagram
        .elements
        .iter()
        .filter(|e| e.shape.and_then(Value::as_str) == Some("stickyNote"))
        .filter_map(|e| {
            let on = e.attached_to?.as_str()?;
            Some((ids[e.id].as_str(), ids[on].as_str()))
        })
        .collect();

    let show = |result: &Workspace,
                on_view: &View,
                wanted: &HashMap<&str, Wanted>,
                only: Option<&str>|
     -> Applied<View> {
        let wanted_of = |id: &str| by_new.get(id).and_then(|file| wanted.get(file)).copied();
        // A port of the box the view is inside goes onto its frame with `withPorts`, as any port (J109).
        let lands: Vec<&ModelObject> = objects
            .iter()
            .filter(|o| only.is_none_or(|only| o.parent.as_deref() == Some(only)))
            .filter(|o| !uml::is_port(Some(o)) && lands_on(result, on_view, o))
            .collect();
        let landing: HashSet<&str> = lands.iter().map(|o| o.id.as_str()).collect();
        let on_a_card = |o: &ModelObject| {
            stuck_on
                .get(o.id.as_str())
                .is_some_and(|on| landing.contains(on))
        };
        let cards: Vec<Card> = lands
            .iter()
            .filter(|o| !on_a_card(o))
            .map(|o| {
                let given = wanted_of(&o.id);
                let own = uml::own_size_of(Some(o));
                Card {
                    id: o.id.clone(),
                    at: given.map(|g| g.at),
                    size: own.or(given.and_then(|g| g.size)),
                    as_drawn: as_drawn || o.svg.is_some(),
                }
            })
            .collect();
        let mut shown = place_each(on_view, &cards);
        // A note stuck on a card lies where it is wanted, on anything; else over the card's top right corner.
        for o in lands.iter().filter(|o| on_a_card(o)) {
            let on = stuck_on[o.id.as_str()];
            let card = shown.positions[on];
            let size = card_size(&shown, on);
            let at = wanted_of(&o.id).map(|g| g.at).unwrap_or(Point {
                x: card.x + size.width - STICKY_NOTE.width / 2.0,
                y: card.y - STICKY_NOTE.height / 2.0,
            });
            let mut attached = shown.attached.clone().unwrap_or_default();
            attached.insert(o.id.clone(), on.to_string());
            shown = boxes::with_attached(
                boxes::place(&shown, &o.id, Some(at), Some(STICKY_NOTE))?,
                attached,
            );
        }
        // A port on its box's border where the file has it, or on the frame (J109); one the file
        // places nowhere and no other view shows, on the side its connectors go to (#44).
        let point = |id: &str| wanted_of(id).map(|g| g.at);
        let elsewhere = |port: &ModelObject| {
            let owner = port.parent.as_deref().unwrap_or_default();
            result.views.iter().any(|v| {
                v.attached
                    .as_ref()
                    .and_then(|a| a.get(&port.id))
                    .is_some_and(|on| on == owner)
                    && is_placed(v, &port.id)
                    && is_placed(v, owner)
            })
        };
        let free: Vec<&ModelObject> = objects
            .iter()
            .filter(|o| {
                uml::is_port(Some(o))
                    && o.parent.is_some()
                    && !is_placed(&shown, &o.id)
                    && point(&o.id).is_none()
                    && !elsewhere(o)
            })
            .collect();
        if let Some(ported) = uml::with_ports(result, &shown, &point, &uml::ports_by_box(result))? {
            shown = ported;
        }
        shown = imported_ports(result, shown, &free);
        // A flow shows no connection of the model (J13).
        if shown.flow.is_none() {
            let added: Vec<String> = connections
                .iter()
                .filter(|c| is_placed(&shown, &c.from) && is_placed(&shown, &c.to))
                .map(|c| c.id.clone())
                .collect();
            shown.connections.extend(added);
        }
        Ok(shown)
    };
    let mut shown = show(&result, &view, &places, None)?;
    // A class diagram brought onto a view without a notation makes it one: its export writes it back so.
    if let Some(notation) = diagram.notation.and_then(Value::as_str)
        && view.notation.is_none()
        && view.flow.is_none()
    {
        shown.notation = Some(notation.to_string());
    }
    replace_view(&mut result, shown);

    // The frames of the file, the innermost made first, so that the one around takes it in whole.
    // Depth first, in the order of the reference's recursion.
    fn walk<'f>(frame: &Frame<'f>, frames: &[Frame<'f>], found: &mut Vec<&'f str>) {
        found.extend(frame.members.iter().copied());
        for child in frames.iter().filter(|f| f.parent == Some(frame.id)) {
            walk(child, frames, found);
        }
    }
    let deep_members = |frame: &Frame<'_>| -> Vec<String> {
        let mut found: Vec<&str> = Vec::new();
        walk(frame, &diagram.frames, &mut found);
        found.into_iter().map(str::to_string).collect()
    };
    let depth = |frame: &Frame| -> usize {
        let mut found = 0;
        let mut at = frame.parent;
        while let Some(id) = at {
            if found >= diagram.frames.len() {
                break;
            }
            found += 1;
            at = diagram
                .frames
                .iter()
                .find(|f| f.id == id)
                .and_then(|f| f.parent);
        }
        found
    };
    let had_groups: HashSet<String> = view.groups.iter().flatten().map(|g| g.id.clone()).collect();
    let mut made_groups: Vec<(&str, String)> = Vec::new();
    if view.flow.is_none() {
        let mut sorted: Vec<&Frame> = diagram.frames.iter().collect();
        js::sort_by(&mut sorted, |a, b| depth(b).cmp(&depth(a)));
        for frame in sorted {
            let cards: Vec<Value> = deep_members(frame)
                .iter()
                .filter_map(|id| ids.get(id.as_str()).map(|id| json!(id)))
                .collect();
            let before: HashSet<String> = find_view(&result, view_id)
                .and_then(|v| v.groups.as_ref())
                .into_iter()
                .flatten()
                .map(|g| g.id.clone())
                .collect();
            result = frames::group_cards(
                &result,
                view_id,
                Some(&Value::Array(cards)),
                frame.name,
                None,
                frame.style,
                frame.colour,
                None,
            )?
            .into_owned();
            let made = find_view(&result, view_id)
                .and_then(|v| v.groups.as_ref())
                .and_then(|groups| groups.iter().find(|g| !before.contains(&g.id)))
                .map(|g| g.id.clone());
            // `Map.set`: a frame's id met again keeps its place.
            if let Some(made) = made {
                match made_groups.iter_mut().find(|(file, _)| *file == frame.id) {
                    Some(entry) => entry.1 = made,
                    None => made_groups.push((frame.id, made)),
                }
            }
        }
    }
    // They keep the file's ids where the view has none of them and they are ids of frames (`g1`).
    let is_group_id = |id: &str| {
        id.strip_prefix('g')
            .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
    };
    if !made_groups.is_empty()
        && made_groups.len() == diagram.frames.len()
        && made_groups
            .iter()
            .all(|(file, _)| is_group_id(file) && !had_groups.contains(*file))
    {
        let renamed: HashMap<&str, &str> = made_groups
            .iter()
            .map(|(file, made)| (made.as_str(), *file))
            .collect();
        let now = find_view(&result, view_id)
            .expect("the view is there")
            .clone();
        let groups = now
            .groups
            .iter()
            .flatten()
            .map(|group| {
                let mut group = group.clone();
                if let Some(file) = renamed.get(group.id.as_str()) {
                    group.id = file.to_string();
                }
                if let Some(parent) = &group.parent
                    && let Some(file) = renamed.get(parent.as_str())
                {
                    group.parent = Some(file.to_string());
                }
                group
            })
            .collect();
        let renamed_view = frames::with_groups(&now, groups);
        replace_view(&mut result, renamed_view);
    }
    // Every new box that has something inside gets its diagram, with those cards on it.
    let holding: HashSet<&str> = diagram
        .elements
        .iter()
        .filter_map(|e| e.inside.and_then(Value::as_str))
        .collect();
    let holders: Vec<String> = frame
        .iter()
        .filter(|_| own_frame)
        .cloned()
        .chain(
            diagram
                .elements
                .iter()
                .filter(|e| holding.contains(e.id))
                .map(|e| ids[e.id].clone()),
        )
        .collect();
    for holder in &holders {
        ensure_view_inside(&mut result, holder);
        // A SysML box whose parts are connected opens onto an interconnection view (SysML 4/10, J152).
        if let Some(opened) = find_view_inside(&result, holder)
            && opened.notation.as_deref() == Some("sysmlGeneral")
            && connects_parts(&result, holder)
        {
            let mut opened = opened.clone();
            opened.notation = Some("sysmlInterconnection".to_string());
            replace_view(&mut result, opened);
        }
        let Some(inside) = find_view_inside(&result, holder).cloned() else {
            continue;
        };
        let shown = show(&result, &inside, &inside_places, Some(holder))?;
        replace_view(&mut result, shown);
        // The regions of a composite state (J105): a frame each on the view inside it.
        let mut regions: Vec<(&str, Vec<Value>)> = Vec::new();
        for element in &diagram.elements {
            let (Some(region), Some(within)) = (
                element.region.and_then(Value::as_str),
                element.inside.and_then(Value::as_str),
            ) else {
                continue;
            };
            if by_new.get(holder.as_str()) != Some(&within) {
                continue;
            }
            let id = json!(ids[element.id]);
            match regions.iter_mut().find(|(name, _)| *name == region) {
                Some((_, members)) => members.push(id),
                None => regions.push((region, vec![id])),
            }
        }
        for (name, members) in regions {
            result = frames::group_cards(
                &result,
                &inside.id,
                Some(&Value::Array(members)),
                name,
                None,
                None,
                None,
                None,
            )?
            .into_owned();
        }
    }
    // The switch of the box around the view inside a box (J96), as the file says it (SysML 3/10).
    for element in &diagram.elements {
        let Some(enclosing) = element.view_enclosing.and_then(Value::as_bool) else {
            continue;
        };
        let id = &ids[element.id];
        if boxes::object(&result, id).is_none_or(|o| o.parent.is_none()) {
            continue;
        }
        ensure_view_inside(&mut result, id);
        if let Some(inside) = find_view_inside(&result, id) {
            let mut inside = inside.clone();
            inside.enclosing = Some(enclosing);
            replace_view(&mut result, inside);
        }
    }
    // SysML v2's views (SysML 8/10): a view each, of the box that owns it in the text. Their
    // origins name the text's id in the workspace, as its boxes' do.
    if let Some(views) = diagram.sysml_views.and_then(Value::as_array) {
        let views: Vec<Value> = views
            .iter()
            .map(|one| {
                let mut one = one.clone();
                if let (Some(source), Some(origin)) = (
                    &sysml_source,
                    one.pointer_mut("/sysml/origin")
                        .and_then(Value::as_object_mut),
                ) && origin.get("source") == given_source
                {
                    origin.insert("source".into(), source["id"].clone());
                }
                one
            })
            .collect();
        crate::sysml_views::with_sysml_views(&mut result, &views, &ids, view.scope.as_deref())?;
    }
    let Some(mut sysml_source) = sysml_source else {
        return Ok(Cow::Owned(result));
    };
    // The ports of its boxes on every view those stand on, as after every change (`keptPorts`).
    let ported = result.clone();
    let by_box = uml::ports_by_box(&ported);
    for one in &mut result.views {
        if let Some(with) = uml::with_ports(&ported, one, &|_| None, &by_box)? {
            *one = with.into();
        }
    }
    // What the export would write at the end of the text now (SysML 3/10), each box named by what
    // stays the same through a rename: while it would write the same, the text comes back as it was read.
    let mut sources = ws.sysml_sources.clone().unwrap_or_default();
    let mut with_source = result.clone();
    with_source.sysml_sources =
        Some([sources.clone(), vec![Value::Object(sysml_source.clone())]].concat());
    let layout = find_view(&with_source, &view.id)
        .map(|on| crate::sysml_layout::layout_of(&with_source, on))
        .unwrap_or_default();
    sysml_source.insert("layout".into(), Value::String(layout));
    sources.push(Value::Object(sysml_source));
    result.sysml_sources = Some(sources);
    Ok(Cow::Owned(result))
}

/// `deploymentInstance`: the box of the workspace an element of a deployment diagram is an
/// instance of, a container or software system in a node, of the same kind and name (J91).
fn deployment_instance<'w>(
    ws: &'w Workspace,
    diagram: &Diagram,
    element: &Element,
) -> Option<&'w ModelObject> {
    let in_node = element
        .inside
        .and_then(Value::as_str)
        .and_then(|inside| diagram.elements.iter().find(|e| e.id == inside))
        .is_some_and(|e| e.kind == "deploymentNode");
    if !in_node || !matches!(element.kind, "container" | "softwareSystem") {
        return None;
    }
    ws.model
        .objects
        .iter()
        .map(|o| &**o)
        .find(|o| o.kind == element.kind && o.name == element.name)
}

/// `importDeployment`: a deployment diagram (Mermaid's C4Deployment) onto an open view (J91). Its
/// nodes are new nodes, nested as in the file, the outermost on the open view; a container or
/// software system in a node is an instance of the box of its kind and name, deployed there once
/// more, else a new box of that node. A relationship the model has already is not made twice.
fn import_deployment<'a>(
    ws: &'a Workspace,
    view: &View,
    diagram: &Diagram,
    places: &HashMap<&str, Wanted>,
) -> Applied<Cow<'a, Workspace>> {
    let mut taken: HashSet<String> = ws.model.objects.iter().map(|o| o.id.clone()).collect();
    let scope = view.scope.as_deref().and_then(|id| boxes::object(ws, id));
    let mut ids: HashMap<&str, String> = HashMap::default();
    let mut deployed_there: HashSet<&str> = HashSet::default();
    for element in &diagram.elements {
        let id = match deployment_instance(ws, diagram, element) {
            Some(existing) => {
                deployed_there.insert(element.id);
                existing.id.clone()
            }
            None => {
                let name = trim(element.name);
                crate::gather::unique_id(
                    if name.is_empty() { element.id } else { name },
                    &mut taken,
                )
            }
        };
        ids.insert(element.id, id);
    }
    let objects: Vec<ModelObject> = diagram
        .elements
        .iter()
        .filter(|e| !deployed_there.contains(e.id))
        .map(|e| ModelObject {
            id: ids[e.id].clone(),
            kind: e.kind.to_string(),
            name: e.name.to_string(),
            parent: match e.inside.and_then(Value::as_str) {
                Some(inside) => ids.get(inside).cloned(),
                None => scope.map(|s| s.id.clone()),
            },
            description: e.description.map(str::to_string),
            technology: e
                .technology
                .filter(|_| boxes::has_technology(e.kind))
                .map(str::to_string),
            instances: (e.kind == "deploymentNode")
                .then(|| boxes::tidy_instances(e.instances))
                .flatten(),
            external: (boxes::can_be_external(e.kind) && e.external).then_some(true),
            shape: e.shape.and_then(Value::as_str).map(str::to_string),
            fill: e.fill.and_then(Value::as_str).map(str::to_string),
            ..ModelObject::default()
        })
        .collect();
    let mut connections = ws.model.connections.clone();
    let mut used: HashSet<String> = connections.iter().map(|c| c.id.clone()).collect();
    let mut next = connections.len() + 1;
    for r in &diagram.relationships {
        let (from, to) = (ids[r.from].clone(), ids[r.to].clone());
        let label = r.label.map(str::to_string);
        let technology = r.technology.map(str::to_string);
        if from == to
            || connections.iter().any(|c| {
                c.from == from && c.to == to && c.label == label && c.technology == technology
            })
        {
            continue;
        }
        while used.contains(&format!("c{next}")) {
            next += 1;
        }
        let id = format!("c{next}");
        next += 1;
        used.insert(id.clone());
        connections.push(Shared::from(Connection {
            id,
            from,
            to,
            label,
            technology,
            colour: r.colour.and_then(Value::as_str).map(str::to_string),
            line: r.line.and_then(Value::as_str).map(str::to_string),
            ..Connection::default()
        }));
    }
    let made: Vec<String> = connections[ws.model.connections.len()..]
        .iter()
        .map(|c| c.id.clone())
        .collect();
    let mut result = ws.clone();
    result
        .model
        .objects
        .extend(objects.into_iter().map(Shared::from));
    result.model.connections = connections;
    // The outermost elements on the open view, each at its place when that is free, as large as the
    // place says.
    let mut open = find_view(&result, &view.id)
        .expect("the view is there")
        .clone();
    for element in diagram.elements.iter().filter(|e| e.inside.is_none()) {
        let given = places.get(element.id);
        let note = element.shape.and_then(Value::as_str) == Some("stickyNote");
        let size = given.and_then(|w| w.size).filter(|_| !note);
        let at = given
            .map(|w| w.at)
            .filter(|at| boxes::is_free(&open, *at, None, size));
        open = boxes::place(&open, &ids[element.id], at, size)?;
    }
    replace_view(&mut result, open);
    // Each node with what stands in it on its own view: its parts, and the instances deployed there.
    for node in diagram
        .elements
        .iter()
        .filter(|e| e.kind == "deploymentNode")
    {
        let node_id = ids[node.id].clone();
        let children: Vec<&Element> = diagram
            .elements
            .iter()
            .filter(|e| e.inside.and_then(Value::as_str) == Some(node.id))
            .collect();
        if children.is_empty() {
            continue;
        }
        ensure_view_inside(&mut result, &node_id);
        let inside_id = find_view_inside(&result, &node_id)
            .expect("a view inside the node")
            .id
            .clone();
        for child in children {
            let child_id = &ids[child.id];
            if deployed_there.contains(child.id) {
                result = boxes::place_object(&result, &inside_id, child_id, boxes::PointArg::None)?
                    .into_owned();
            } else {
                let inside = find_view_inside(&result, &node_id).expect("the view inside the node");
                if !is_placed(inside, child_id) {
                    let placed = boxes::place(inside, child_id, None, None)?;
                    replace_view(&mut result, placed);
                }
            }
        }
    }
    // Every view gets the connections between its cards that it shows.
    let placed = result.clone();
    for v in &mut result.views {
        if v.flow.is_some() || v.interaction.is_some() {
            continue;
        }
        let add: Vec<String> = made
            .iter()
            .filter(|id| {
                let c = placed
                    .model
                    .connections
                    .iter()
                    .find(|c| &c.id == *id)
                    .expect("made");
                !v.connections.contains(id)
                    && is_placed(v, &c.from)
                    && is_placed(v, &c.to)
                    && (v.id == view.id
                        || crate::opened::holds(&placed, v, &c.from)
                        || crate::opened::holds(&placed, v, &c.to))
            })
            .cloned()
            .collect();
        v.connections.extend(add);
    }
    Ok(Cow::Owned(result))
}

/// `connectsParts`: whether an interconnection line runs between two parts of a box, or their ports.
fn connects_parts(ws: &Workspace, id: &str) -> bool {
    let owned = |end: &str| {
        let object = boxes::object(ws, end);
        object.is_some_and(|o| o.parent.as_deref() == Some(id))
            || (uml::is_port(object)
                && object
                    .and_then(|o| o.parent.as_deref())
                    .and_then(|p| boxes::object(ws, p))
                    .is_some_and(|p| p.parent.as_deref() == Some(id)))
    };
    ws.model.connections.iter().any(|c| {
        sysml_data::is_interconnection_line(
            c.sysml
                .as_ref()
                .and_then(|s| s.get("metaclass"))
                .and_then(Value::as_str),
        ) && owned(&c.from)
            && owned(&c.to)
    })
}

/// `landsOn`: on the Overview what stands inside no other; on the view inside an object that
/// object's parts and anything from outside it, but nothing deeper inside one of its parts.
fn lands_on(ws: &Workspace, view: &View, object: &ModelObject) -> bool {
    match &view.scope {
        None => object.parent.is_none(),
        Some(scope) => {
            can_show(ws, view, &object.id)
                && (!is_within(ws, view, &object.id) || object.parent.as_ref() == Some(scope))
        }
    }
}

/// How far below a SysML card's top its ports on the left and the right begin: clear of its name
/// (`SYSML_PORTS_TOP`).
const SYSML_PORTS_TOP: f64 = 72.0;

/// A port `portsAround` places: its size, the middle of what its connectors go to, the side it
/// must stand on, the sides it may stand on.
struct AroundPort {
    id: String,
    size: Size,
    toward: Option<Point>,
    side: Option<Side>,
    sides: Option<[Side; 2]>,
}

fn side_index(side: Side) -> usize {
    match side {
        Side::Right => 0,
        Side::Left => 1,
        Side::Bottom => 2,
        Side::Top => 3,
    }
}

/// `portsAround`: where the ports of one box go that an import places nowhere (#44), each on the
/// side its connectors go to, one wired to nothing on the side with fewest ports of those it may
/// stand on, the ports of a side evenly along it in the order of what they go to.
fn ports_around(
    b: frames::Rect,
    ports: &[AroundPort],
    taken: [usize; 4],
    top: f64,
) -> Vec<(String, Point)> {
    let mut count = taken;
    // Each side the ports put on it, by their index, with where along it they go.
    let mut sides: Vec<(Side, Vec<(usize, f64)>)> = Vec::new();
    let mut put = |side: Side, port: usize, along: f64, count: &mut [usize; 4]| {
        match sides.iter_mut().find(|(s, _)| *s == side) {
            Some((_, on)) => on.push((port, along)),
            None => sides.push((side, vec![(port, along)])),
        }
        count[side_index(side)] += 1;
    };
    let along_of = |side: Side, toward: Point| match side {
        Side::Left | Side::Right => toward.y,
        Side::Top | Side::Bottom => toward.x,
    };
    // A side of its own first: a SysML parameter's pin, `in` on the left, `out` on the right.
    for (i, port) in ports.iter().enumerate() {
        if let Some(side) = port.side {
            let along = port.toward.map_or(f64::INFINITY, |t| along_of(side, t));
            put(side, i, along, &mut count);
        }
    }
    for (i, port) in ports.iter().enumerate() {
        if let (Some(toward), None) = (port.toward, port.side) {
            let side = uml::port_side(
                b,
                frames::Rect {
                    x: toward.x,
                    y: toward.y,
                    width: 0.0,
                    height: 0.0,
                },
            );
            put(side, i, along_of(side, toward), &mut count);
        }
    }
    for (i, port) in ports.iter().enumerate() {
        if port.toward.is_some() || port.side.is_some() {
            continue;
        }
        let all = [Side::Right, Side::Left, Side::Bottom, Side::Top];
        let may: &[Side] = match &port.sides {
            Some(sides) => sides,
            None => &all,
        };
        let mut fewest = may[0];
        for side in &may[1..] {
            if count[side_index(*side)] < count[side_index(fewest)] {
                fewest = *side;
            }
        }
        put(fewest, i, f64::INFINITY, &mut count);
    }
    let mut places = Vec::new();
    for (side, mut on) in sides {
        // JavaScript's sort by `a.along - b.along`: two endless ones are alike.
        js::sort_by(&mut on, |a, b| {
            a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal)
        });
        let n = on.len() as f64;
        for (at, (port, _)) in on.iter().enumerate() {
            let port = &ports[*port];
            let part = (at as f64 + 1.0) / (n + 1.0);
            let middle = match side {
                Side::Left | Side::Right => Point {
                    x: if side == Side::Left {
                        b.x
                    } else {
                        b.x + b.width
                    },
                    y: b.y + top + part * (b.height - top),
                },
                Side::Top | Side::Bottom => Point {
                    x: b.x + part * b.width,
                    y: if side == Side::Top {
                        b.y
                    } else {
                        b.y + b.height
                    },
                },
            };
            let wanted = Point {
                x: middle.x - port.size.width / 2.0,
                y: middle.y - port.size.height / 2.0,
            };
            places.push((port.id.clone(), uml::port_place(b, port.size, wanted)));
        }
    }
    places
}

/// `importedPorts`: the ports of an import a file places nowhere and no other view shows (#44),
/// already on their boxes by `withPorts`, each moved to the side of its box (a card, or the frame)
/// its connectors go to, the others spread around the border.
fn imported_ports(ws: &Workspace, view: View, free: &[&ModelObject]) -> View {
    let ports: Vec<&ModelObject> = free
        .iter()
        .copied()
        .filter(|port| is_placed(&view, &port.id))
        .collect();
    if ports.is_empty() {
        return view;
    }
    let moving: HashSet<&str> = ports.iter().map(|port| port.id.as_str()).collect();
    let objects: HashMap<&str, &ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let frame = view.scope.as_ref().map(|_| frame_of(ws, &view));
    let box_of = |port: &ModelObject| -> Option<frames::Rect> {
        let parent = port.parent.as_deref()?;
        if Some(parent) == view.scope.as_deref() {
            frame
        } else if is_placed(&view, parent) {
            Some(frames::card_box(&view, parent))
        } else {
            None
        }
    };
    let middle = |b: frames::Rect| Point {
        x: b.x + b.width / 2.0,
        y: b.y + b.height / 2.0,
    };
    let at = |id: &str| -> Option<Point> {
        if moving.contains(id)
            && let Some(object) = objects.get(id)
        {
            return box_of(object).map(middle);
        }
        (is_placed(&view, id) && Some(id) != view.scope.as_deref())
            .then(|| middle(frames::card_box(&view, id)))
    };
    let mut by_box: Vec<(&str, Vec<&ModelObject>)> = Vec::new();
    for port in &ports {
        let owner = port.parent.as_deref().expect("a port of a box");
        match by_box.iter_mut().find(|(o, _)| *o == owner) {
            Some((_, own)) => own.push(port),
            None => by_box.push((owner, vec![port])),
        }
    }
    let mut shown = view.clone();
    for (owner, own) in &by_box {
        let Some(b) = box_of(own[0]) else {
            continue;
        };
        // The box's other ports, by side: those that stand there already.
        let mut taken = [0usize; 4];
        for other in &ws.model.objects {
            if !uml::is_port(Some(other))
                || other.parent.as_deref() != Some(*owner)
                || moving.contains(other.id.as_str())
                || !is_placed(&view, &other.id)
            {
                continue;
            }
            taken[side_index(uml::port_side(b, frames::card_box(&view, &other.id)))] += 1;
        }
        // On a SysML card a port wired to nothing stands on its left or its right, below its name.
        let sysml_card = Some(*owner) != view.scope.as_deref()
            && objects.get(owner).is_some_and(|o| o.sysml.is_some());
        let wanted: Vec<AroundPort> = own
            .iter()
            .map(|port| {
                let ends: Vec<Point> = ws
                    .model
                    .connections
                    .iter()
                    .filter_map(|c| {
                        if c.from == port.id {
                            Some(c.to.as_str())
                        } else if c.to == port.id {
                            Some(c.from.as_str())
                        } else {
                            None
                        }
                    })
                    .filter_map(at)
                    .collect();
                let toward = (!ends.is_empty()).then(|| {
                    let n = ends.len() as f64;
                    Point {
                        x: ends.iter().fold(0.0, |sum, p| sum + p.x) / n,
                        y: ends.iter().fold(0.0, |sum, p| sum + p.y) / n,
                    }
                });
                AroundPort {
                    id: port.id.clone(),
                    size: card_size(&view, &port.id),
                    toward,
                    side: crate::sysml::pin_side(port),
                    sides: (sysml_card && crate::sysml::port_name_outside(port))
                        .then_some([Side::Right, Side::Left]),
                }
            })
            .collect();
        let top = if sysml_card { SYSML_PORTS_TOP } else { 0.0 };
        for (id, place) in ports_around(b, &wanted, taken, top) {
            shown.positions.insert(id, place);
        }
    }
    shown
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_way_out_of_a_box_that_comes_round_has_no_end_for_a_box_before_the_round_either() {
        let around =
            HashMap::from_iter([("a", "b"), ("b", "c"), ("c", "b"), ("d", "e"), ("f", "d")]);
        let mut chains = Chains::default();
        let ends = ["a", "b", "c", "d", "e", "f", "a"]
            .map(|id| chains.end(id, |id| around.get(id).copied()));
        assert_eq!(ends, [false, false, false, true, true, true, false]);
    }

    /// A drawing of 3,000 boxes comes in at once: each is held against the cards near it.
    #[test]
    fn a_card_looks_at_the_cards_near_it_not_at_all_of_them() {
        crate::work::tests::assert_grows_along(150, |count| {
            let card = |i: usize| Card {
                id: format!("c{i}"),
                at: Some(Point {
                    x: (i % 20 * 130) as f64,
                    y: (i / 20 * 70) as f64,
                }),
                size: Some(Size {
                    width: 120.0,
                    height: 60.0,
                }),
                as_drawn: false,
            };
            let cards: Vec<Card> = (0..count).map(card).collect();
            let view: View = serde_json::from_value(
                json!({ "id": "root", "positions": { "there": { "x": -900, "y": 0 } }, "connections": [] }),
            )
            .expect("a view");
            let mut placed = None;
            let work = crate::work::tests::work_of(|| placed = Some(place_each(&view, &cards)));
            assert_eq!(placed.expect("a view").positions.len(), count + 1);
            work
        });
    }

    #[test]
    fn a_card_is_free_by_cells_where_it_is_apart_from_every_other() {
        let mut seed = 7u64;
        let mut upto = |most: u64| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 33) % most
        };
        let (mut near, mut all) = (PlacedCards::default(), IndexMap::default());
        let mut told = [0; 2];
        for _ in 0..3_000 {
            let long = [300, 300, 300, 100_000, 1_000_000_000][upto(5) as usize];
            let at = Point {
                x: upto(40_000) as f64 - 20_000.0,
                y: upto(40_000) as f64 - 20_000.0,
            };
            let size = Size {
                width: upto(long) as f64,
                height: upto(300) as f64,
            };
            let free =
                (all.values()).all(|&(other, other_size)| apart(at, size, other, other_size));
            assert_eq!(near.free(at, size), free, "{at:?}, {size:?}");
            told[usize::from(free)] += 1;
            // Some of them where another was: its old place is free again.
            let id = format!("c{}", upto(60));
            near.put(&id, at, size);
            all.insert(id, (at, size));
        }
        assert!(told.iter().all(|times| *times > 300), "{told:?}");
    }

    /// What a text of SysML brings has no line of a kind that shows this whole: see js/__tests__/blocks.spec.ts.
    #[test]
    fn the_lines_of_a_diagram_brought_are_those_the_reference_draws() {
        let all: Value = serde_json::from_str(include_str!("session/testdata/arrange.json"))
            .expect("the file reads");
        for case in all["lines"].as_array().expect("cases") {
            let ws: Workspace = serde_json::from_value(case["ws"].clone()).expect("a workspace");
            let said = imported_lines(&ws, "landscape", &case["diagram"]);
            let said = said.unwrap_or_else(|_| panic!("the diagram comes in: {case}"));
            assert_eq!(serde_json::json!(said), case["said"], "{case}");
        }
    }
}
