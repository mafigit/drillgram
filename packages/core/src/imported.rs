//! `diagramImported` for a plain diagram, as `importDiagram` in
//! `packages/model/src/diagram/workspace.ts` makes it: the boxes and relationships of a file
//! (Mermaid, D2, Structurizr DSL, a drawing) onto a view, with a boundary, frames and the boxes
//! inside others on views of their own. What a plain workspace cannot hold (UML, SysML, an
//! interaction, a notation, drawn figures) and a deployment diagram answer "not ported".

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use crate::boxes::{
    self, BOX_SHAPES, CARD, COLUMN_KEYS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES, STICKY_NOTE,
    apart, card_size, find_view, grid_slot, is_placed, replace_view,
};
use crate::event::{Applied, NotApplied};
use crate::frames::{self, GROUP_STYLES};
use crate::js::{inherited, trim};
use crate::model::{Connection, ModelObject, Point, Size, TableColumn, View, Workspace};
use crate::opened::{can_show, ensure_view_inside, find_view_inside, is_within};

fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(format!("diagramImported: {what}"))
}

/// What a plain diagram has that `importDiagram` reads, read as it reads it.
struct Element<'v> {
    id: &'v str,
    kind: &'v str,
    name: &'v str,
    description: Option<&'v str>,
    technology: Option<&'v str>,
    external: bool,
    shape: Option<&'v Value>,
    columns: Option<&'v Value>,
    inside: Option<&'v Value>,
    attached_to: Option<&'v Value>,
    fill: Option<&'v Value>,
    icons: Option<&'v Value>,
    instances: Option<&'v Value>,
}

struct Relationship<'v> {
    from: &'v str,
    to: &'v str,
    label: Option<&'v str>,
    technology: Option<&'v str>,
    colour: Option<&'v Value>,
    line: Option<&'v Value>,
}

struct Boundary<'v> {
    id: &'v str,
    kind: &'v str,
    name: &'v str,
    members: Vec<&'v str>,
}

struct Frame<'v> {
    id: &'v str,
    name: &'v str,
    members: Vec<&'v str>,
    parent: Option<&'v str>,
    style: Option<&'v Value>,
    colour: Option<&'v Value>,
}

struct Diagram<'v> {
    elements: Vec<Element<'v>>,
    relationships: Vec<Relationship<'v>>,
    boundary: Option<Boundary<'v>>,
    enclosing: Option<Boundary<'v>>,
    frames: Vec<Frame<'v>>,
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

/// What only a diagram the gate `plain` keeps out has.
const NOT_PLAIN: &[&str] = &[
    "notation",
    "interaction",
    "communication",
    "inlineMessages",
    "referred",
    "profiles",
    "layout",
    "sysmlSource",
    "sysmlViews",
];
const ELEMENT_NOT_PLAIN: &[&str] = &[
    "uml",
    "sysml",
    "svg",
    "drawnText",
    "viewEnclosing",
    "region",
];

fn boundary(value: Option<&Value>) -> Applied<Option<Boundary<'_>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let Value::Object(b) = value else {
        return Err(unported("a boundary that is no object"));
    };
    if b.contains_key("uml") {
        return Err(unported("a boundary in UML"));
    }
    Ok(Some(Boundary {
        id: required_text(b, "id")?,
        kind: required_text(b, "kind")?,
        name: required_text(b, "name")?,
        members: texts(b.get("members"), "members")?,
    }))
}

/// The diagram of the event, or "not ported" for what the core does not read.
fn read(value: &Value) -> Applied<Diagram<'_>> {
    let Value::Object(diagram) = value else {
        return Err(unported("a diagram that is no object"));
    };
    if let Some(key) = NOT_PLAIN.iter().find(|key| diagram.contains_key(**key)) {
        return Err(unported(&format!("a diagram with {key}")));
    }
    if diagram.get("level").and_then(Value::as_str) == Some("deployment") {
        return Err(unported("a deployment diagram"));
    }
    let elements = diagram
        .get("elements")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("elements that are no list"))?
        .iter()
        .map(|element| {
            let Value::Object(e) = element else {
                return Err(unported("an element that is no object"));
            };
            if let Some(key) = ELEMENT_NOT_PLAIN.iter().find(|key| e.contains_key(**key)) {
                return Err(unported(&format!("an element with {key}")));
            }
            let id = required_text(e, "id")?;
            // `places[id]` and the maps of ids find what every object has.
            if inherited(id) {
                return Err(unported("an element named as what every object has"));
            }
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
            })
        })
        .collect::<Applied<Vec<_>>>()?;
    let relationships = diagram
        .get("relationships")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("relationships that are no list"))?
        .iter()
        .map(|relationship| {
            let Value::Object(r) = relationship else {
                return Err(unported("a relationship that is no object"));
            };
            if ["uml", "sysml", "constraints"]
                .iter()
                .any(|key| r.contains_key(*key))
            {
                return Err(unported("a relationship in UML or SysML"));
            }
            Ok(Relationship {
                from: required_text(r, "from")?,
                to: required_text(r, "to")?,
                label: optional_text(r, "label")?,
                technology: optional_text(r, "technology")?,
                colour: r.get("colour"),
                line: r.get("line"),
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
    })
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
fn members_in_order(diagram: &Diagram, members: &[&str]) -> bool {
    let in_order: Vec<&str> = diagram
        .elements
        .iter()
        .map(|e| e.id)
        .filter(|id| members.contains(id))
        .collect();
    in_order == members
}

/// `validateDiagram`, for what a plain diagram has: whether the reference takes it.
fn is_valid(diagram: &Diagram) -> bool {
    let mut ids: HashSet<&str> = HashSet::new();
    for element in &diagram.elements {
        if !is_element_id(element.id) || !ids.insert(element.id) {
            return false;
        }
        if element.technology.is_some()
            && matches!(element.kind, "person" | "softwareSystem" | "box")
        {
            return false;
        }
    }
    let find = |id: &str| diagram.elements.iter().find(|e| e.id == id);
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
            let Some(inside) = inside.as_str().filter(|id| ids.contains(id)) else {
                return false;
            };
            // Inside itself by no way round.
            let mut above: HashSet<&str> = HashSet::from([element.id]);
            let mut at = Some(inside);
            while let Some(id) = at {
                if !above.insert(id) {
                    return false;
                }
                at = find(id).and_then(|e| e.inside).and_then(Value::as_str);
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
            // A sticky note only: a port (J109) is UML or SysML, which come in no plain diagram.
            if element.shape.and_then(Value::as_str) != Some("stickyNote") {
                return false;
            }
            let on = on.as_str().and_then(find);
            match on {
                Some(on) if on.id != element.id => {
                    if on.shape.and_then(Value::as_str) == Some("stickyNote") {
                        return false;
                    }
                }
                _ => return false,
            }
        }
    }
    if let Some(boundary) = &diagram.boundary
        && (!is_element_id(boundary.id)
            || ids.contains(boundary.id)
            || !matches!(boundary.kind, "softwareSystem" | "container")
            || !members_in_order(diagram, &boundary.members))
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
            || !members_in_order(diagram, &enclosing.members)
            || enclosing
                .members
                .iter()
                .any(|id| boundary.members.contains(id))
        {
            return false;
        }
    }
    for frame in &diagram.frames {
        if frame.style.is_some() && !among(GROUP_STYLES, frame.style) {
            return false;
        }
        if frame.colour.is_some() && !among(LINE_COLOURS, frame.colour) {
            return false;
        }
        if frame
            .parent
            .is_some_and(|parent| !diagram.frames.iter().any(|other| other.id == parent))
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
        return Ok(HashMap::new());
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
    let mut near: IndexMap<String, (Point, Size)> = view
        .positions
        .iter()
        .filter(|(id, _)| !attached(id))
        .map(|(id, at)| (id.clone(), (*at, size_of(&sizes, id))))
        .collect();
    let free = |near: &IndexMap<String, (Point, Size)>, at: Point, size: Size| {
        near.values()
            .all(|(other, other_size)| apart(at, size, *other, *other_size))
    };
    let frames: Vec<frames::Rect> = if view.groups.as_ref().is_some_and(|g| !g.is_empty()) {
        frames::frame_boxes(view, &HashSet::new())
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
        let mut to = card.at.filter(|at| card.as_drawn || free(&near, *at, size));
        let mut index = count;
        while to.is_none() {
            let slot = grid_slot(index);
            if free(&near, slot, size)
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
            near.insert(card.id.clone(), (to, size_of(&sizes, &card.id)));
        }
    }
    // As `place` leaves it: the sizes last once a card brought one, and none when there are none.
    if sized {
        out.sizes = (!sizes.is_empty()).then_some(sizes);
    }
    out
}

/// `importDiagram` for a plain diagram, on a view that is open.
pub fn import_diagram<'a>(
    ws: &'a Workspace,
    view_id: &str,
    value: Option<&Value>,
    places_value: Option<&Value>,
    inside_value: Option<&Value>,
    as_drawn: bool,
) -> Applied<Cow<'a, Workspace>> {
    let diagram = read(value.ok_or_else(|| unported("no diagram"))?)?;
    let places = read_places(places_value)?;
    let inside_places = read_places(inside_value)?;
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !is_valid(&diagram) {
        return Ok(Cow::Borrowed(ws));
    }
    let view = view.clone();
    // A frame inside itself (refused nowhere) the reference walks for ever.
    for frame in &diagram.frames {
        let mut seen = HashSet::from([frame.id]);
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
    let mut ids: HashMap<&str, String> = HashMap::new();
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
    for element in &diagram.elements {
        let parent = match element.inside.and_then(Value::as_str) {
            Some(inside) => ids.get(inside).cloned(),
            None if members.contains(element.id) => frame.clone(),
            None => outside.clone(),
        };
        let sticky = element.shape.and_then(Value::as_str) == Some("stickyNote");
        let columns = match element.columns {
            None => None,
            Some(columns) => {
                let read: Vec<TableColumn> = serde_json::from_value(columns.clone())
                    .map_err(|_| unported("columns the core does not read"))?;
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
            ..ModelObject::default()
        });
    }
    let mut next = ws.model.connections.len() + 1;
    let mut used: HashSet<String> = ws.model.connections.iter().map(|c| c.id.clone()).collect();
    let mut connections: Vec<Connection> = Vec::new();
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
        connections.push(Connection {
            id,
            from,
            to,
            label: r.label.map(str::to_string),
            technology: r.technology.map(str::to_string),
            colour: r.colour.and_then(Value::as_str).map(str::to_string),
            line: r.line.and_then(Value::as_str).map(str::to_string),
            ..Connection::default()
        });
    }

    let mut result = ws.clone();
    result.model.objects.extend(objects.iter().cloned());
    result.model.connections.extend(connections.iter().cloned());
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
        let lands: Vec<&ModelObject> = objects
            .iter()
            .filter(|o| only.is_none_or(|only| o.parent.as_deref() == Some(only)))
            .filter(|o| lands_on(result, on_view, o))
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
                let own = (o.shape.as_deref() == Some("stickyNote")).then_some(STICKY_NOTE);
                Card {
                    id: o.id.clone(),
                    at: given.map(|g| g.at),
                    size: own.or(given.and_then(|g| g.size)),
                    as_drawn,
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
    let shown = show(&result, &view, &places, None)?;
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
        sorted.sort_by_key(|frame| std::cmp::Reverse(depth(frame)));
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
        if let Some(inside) = find_view_inside(&result, holder).cloned() {
            let shown = show(&result, &inside, &inside_places, Some(holder))?;
            replace_view(&mut result, shown);
        }
    }
    Ok(Cow::Owned(result))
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
