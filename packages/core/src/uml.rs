//! UML as a typed layer on the box model (`packages/model/src/uml`): what a box or a connection is
//! in UML stays its `uml` data, JSON in the order the model writes it. Here what the model's
//! changes read of it: the sizes a card has by its metaclass, and the ports of a box (J109,
//! `uml/ports.ts`, `withPorts` in `diagram/workspace.ts`), kept on their boxes' borders after every
//! change.

use serde_json::Value;

use crate::boxes::{self, card_size, is_placed, is_sticky_note};
use crate::event::Applied;
use crate::frames::{Rect, card_box};
use crate::js;
use crate::model::{ModelObject, Point, Record, Size, View, Workspace};
use crate::opened;
use crate::quick::{HashMap, HashSet};

/// The metaclass of a box's or a connection's `uml` data; none for what has none.
pub fn metaclass(uml: Option<&Value>) -> Option<&str> {
    uml.and_then(|u| u.get("metaclass")).and_then(Value::as_str)
}

fn sysml_metaclass(object: &ModelObject) -> Option<&str> {
    object
        .sysml
        .as_ref()
        .and_then(|s| s.get("metaclass"))
        .and_then(Value::as_str)
}

/// `isSysmlPin`: a SysML action's parameter, drawn as a pin (SysML 6/10).
fn is_sysml_pin(object: &ModelObject) -> bool {
    matches!(
        sysml_metaclass(object),
        Some("ItemUsage" | "AttributeUsage")
    ) && object
        .sysml
        .as_ref()
        .and_then(|s| s.get("isParameter"))
        .is_some_and(|p| p == &Value::Bool(true))
}

/// `isPort`: a UML port, a SysML port usage or a SysML parameter's pin.
pub fn is_port(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| {
        metaclass(o.uml.as_ref()) == Some("Port")
            || sysml_metaclass(o) == Some("PortUsage")
            || is_sysml_pin(o)
    })
}

/// The size of a port's card on any view: a small square on its box's border.
pub const PORT_SIZE: Size = Size {
    width: 24.0,
    height: 24.0,
};

const fn size(width: f64, height: f64) -> Size {
    Size { width, height }
}

/// `vertexSize`: the sign alone of a pseudostate or a final state (J105); a bar for a fork and a join.
pub(crate) fn vertex_size(uml: Option<&Value>) -> Option<Size> {
    match metaclass(uml)? {
        "FinalState" => Some(size(40.0, 40.0)),
        "Pseudostate" => {
            let kind = uml.and_then(|u| u.get("kind")).and_then(Value::as_str);
            Some(if matches!(kind, Some("fork" | "join")) {
                size(120.0, 20.0)
            } else {
                size(40.0, 40.0)
            })
        }
        _ => None,
    }
}

/// `controlNodeSize`: the sign alone of an activity's control node (J106).
pub(crate) fn control_node_size(uml: Option<&Value>) -> Option<Size> {
    match metaclass(uml)? {
        "InitialNode" | "ActivityFinalNode" | "FlowFinalNode" => Some(size(40.0, 40.0)),
        "DecisionNode" | "MergeNode" => Some(size(60.0, 60.0)),
        "ForkNode" | "JoinNode" => Some(size(160.0, 20.0)),
        _ => None,
    }
}

/// `ownSize`: the size a card has by what its box is, on any view: a sticky note's, the sign of a
/// UML vertex or control node, a SysML junction or control node (`sysmlNodeSize`), a port's. None
/// for a card sized by its text.
pub fn own_size(
    shape: Option<&str>,
    uml: Option<&Value>,
    sysml: Option<&Value>,
    port: bool,
) -> Option<Size> {
    if shape == Some("stickyNote") {
        return Some(boxes::STICKY_NOTE);
    }
    vertex_size(uml)
        .or_else(|| control_node_size(uml))
        .or_else(|| crate::sysml_data::node_size(sysml))
        .or_else(|| port.then_some(PORT_SIZE))
}

/// `ownSize` of a box of the model.
pub fn own_size_of(object: Option<&ModelObject>) -> Option<Size> {
    let object = object?;
    own_size(
        object.shape.as_deref(),
        object.uml.as_ref(),
        object.sysml.as_ref(),
        is_port(Some(object)),
    )
}

/// `umlShape`: the outline a box is drawn with by what it is in UML (`vertexShape`, then
/// `METACLASS_SHAPE`); none for most.
pub fn uml_shape(uml: Option<&Value>) -> Option<&'static str> {
    let kind = uml.and_then(|u| u.get("kind")).and_then(Value::as_str);
    Some(match metaclass(uml)? {
        "FinalState" => "finalState",
        "Pseudostate" => match kind? {
            "initial" => "filledCircle",
            "choice" => "diamond",
            "fork" | "join" => "bar",
            "shallowHistory" => "shallowHistory",
            "deepHistory" => "deepHistory",
            "entryPoint" => "entryPoint",
            "exitPoint" => "exitPoint",
            "terminate" => "terminate",
            _ => return None,
        },
        "Node" | "ExecutionEnvironment" => "cube",
        "Package" | "Profile" => "folder",
        _ => return None,
    })
}

/// `notationInside`: the notation the view inside a box starts with, by its metaclass (`OPENS_AS`).
pub fn notation_inside(uml: Option<&Value>) -> Option<&'static str> {
    Some(match metaclass(uml)? {
        "State" => "umlState",
        "CallBehaviorAction" => "umlActivity",
        "Component" => "umlCompositeStructure",
        "Package" => "umlPackage",
        "Profile" => "umlProfile",
        "InteractionUse" | "Interaction" => "umlSequence",
        _ => return None,
    })
}

/// `sticksOn`: a sticky note on any card that is no sticky note (J69), a port on its box (J109).
pub fn sticks_on(card: Option<&ModelObject>, on: Option<&ModelObject>) -> bool {
    match (card, on) {
        (Some(card), Some(on)) if card.id != on.id => {
            if is_sticky_note(Some(card)) {
                return !is_sticky_note(Some(on));
            }
            is_port(Some(card)) && card.parent.as_deref() == Some(on.id.as_str())
        }
        _ => false,
    }
}

/// `onFrame`: a port of the box the view is inside, which stands on that view's frame.
pub fn on_frame(view: &View, object: Option<&ModelObject>) -> bool {
    view.scope.is_some()
        && is_port(object)
        && object.and_then(|o| o.parent.as_deref()) == view.scope.as_deref()
}

/// A side of a box's border.
#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

/// `portSide`: the side of its box's border a port stands on, the one its middle is nearest to;
/// outside the box, the side it is furthest out of.
pub fn port_side(b: Rect, port: Rect) -> Side {
    let middle = Point {
        x: port.x + port.width / 2.0,
        y: port.y + port.height / 2.0,
    };
    let (right, bottom) = (b.x + b.width, b.y + b.height);
    let dx = if middle.x < b.x {
        b.x - middle.x
    } else if middle.x > right {
        middle.x - right
    } else {
        0.0
    };
    let dy = if middle.y < b.y {
        b.y - middle.y
    } else if middle.y > bottom {
        middle.y - bottom
    } else {
        0.0
    };
    if dx > 0.0 || dy > 0.0 {
        if dx >= dy {
            return if middle.x < b.x {
                Side::Left
            } else {
                Side::Right
            };
        }
        return if middle.y < b.y {
            Side::Top
        } else {
            Side::Bottom
        };
    }
    let distances = [
        (Side::Right, (b.x + b.width - middle.x).abs()),
        (Side::Bottom, (b.y + b.height - middle.y).abs()),
        (Side::Left, (middle.x - b.x).abs()),
        (Side::Top, (middle.y - b.y).abs()),
    ];
    let mut best = distances[0];
    for each in &distances[1..] {
        if each.1 < best.1 {
            best = *each;
        }
    }
    best.0
}

fn rect(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// `portPlace`: where a port's card goes when it is wanted at a place, its middle on the box's
/// border at the point nearest to the middle it would have there, kept off the corners by half its
/// size. In whole pixels.
pub fn port_place(b: Rect, size: Size, wanted: Point) -> Point {
    let middle = Point {
        x: wanted.x + size.width / 2.0,
        y: wanted.y + size.height / 2.0,
    };
    let side = port_side(b, rect(wanted, size));
    let along =
        |from: f64, length: f64, at: f64, half: f64| at.max(from + half).min(from + length - half);
    let on = match side {
        Side::Left | Side::Right => Point {
            x: if side == Side::Left {
                b.x
            } else {
                b.x + b.width
            },
            y: along(b.y, b.height, middle.y, size.height / 2.0),
        },
        _ => Point {
            x: along(b.x, b.width, middle.x, size.width / 2.0),
            y: if side == Side::Top {
                b.y
            } else {
                b.y + b.height
            },
        },
    };
    Point {
        x: js::round(on.x - size.width / 2.0),
        y: js::round(on.y - size.height / 2.0),
    }
}

/// How far apart the ports a box is given one after the other stand on its border.
pub const PORT_STEP: f64 = 36.0;

/// `nextPortPlace`: the `index`th place on a box's border, clockwise from the middle of its right
/// side, a step apart.
pub fn next_port_place(b: Rect, size: Size, index: usize) -> Point {
    let sides = [
        (Side::Right, b.height),
        (Side::Bottom, b.width),
        (Side::Left, b.height),
        (Side::Top, b.width),
    ];
    let perimeter = 2.0 * (b.width + b.height);
    // `%` of JavaScript keeps the sign of the dividend, as Rust's does.
    let mut distance = (b.height / 2.0 + PORT_STEP * index as f64) % perimeter;
    for (side, length) in sides {
        if distance <= length {
            let point = match side {
                Side::Right => Point {
                    x: b.x + b.width,
                    y: b.y + distance,
                },
                Side::Bottom => Point {
                    x: b.x + b.width - distance,
                    y: b.y + b.height,
                },
                Side::Left => Point {
                    x: b.x,
                    y: b.y + b.height - distance,
                },
                Side::Top => Point {
                    x: b.x + distance,
                    y: b.y,
                },
            };
            return port_place(
                b,
                size,
                Point {
                    x: point.x - size.width / 2.0,
                    y: point.y - size.height / 2.0,
                },
            );
        }
        distance -= length;
    }
    port_place(
        b,
        size,
        Point {
            x: b.x + b.width,
            y: b.y,
        },
    )
}

/// `portElsewhere`: where a port that comes onto a view is wanted on its box there: where it is on
/// its box on another view, as a part of the box's width and height.
fn port_elsewhere(ws: &Workspace, port: &str, owner: &str, b: Rect, size: Size) -> Option<Point> {
    let other = ws.views.iter().find(|v| {
        v.attached
            .as_ref()
            .and_then(|a| a.get(port))
            .is_some_and(|on| on == owner)
            && is_placed(v, port)
            && is_placed(v, owner)
    })?;
    let (p, o) = (card_box(other, port), card_box(other, owner));
    let across = (p.x + p.width / 2.0 - o.x) / o.width;
    let down = (p.y + p.height / 2.0 - o.y) / o.height;
    Some(Point {
        x: b.x + across * b.width - size.width / 2.0,
        y: b.y + down * b.height - size.height / 2.0,
    })
}

fn moved_to(view: &mut View, id: &str, to: Point) {
    view.positions.insert(id.to_string(), to);
}

/// The ports of a workspace by the boxes they are on (`portsByBox`): made once for all its views.
pub type PortsByBox = HashMap<String, Vec<String>>;

pub fn ports_by_box(ws: &Workspace) -> PortsByBox {
    let mut by_box = PortsByBox::default();
    crate::work::did(ws.model.objects.len());
    for object in &ws.model.objects {
        if let Some(parent) = object.parent.as_ref().filter(|_| is_port(Some(object))) {
            let own = by_box.entry(parent.clone()).or_default();
            own.push(object.id.clone());
        }
    }
    by_box
}

/// `portsAbout`: the ports a view has to do with, in the model's order: those on it, and those of
/// its cards, of the box it is inside and of these ports.
fn ports_about<'w>(ws: &'w Workspace, view: &View, by_box: &PortsByBox) -> Vec<&'w ModelObject> {
    if by_box.is_empty() {
        return Vec::new();
    }
    let mut about: HashSet<&String> = HashSet::default();
    let mut left: Vec<&String> = Vec::new();
    for id in view.positions.keys() {
        let object = ws.model.object(id);
        if is_port(object) && object.is_some_and(|o| o.parent.is_some()) {
            left.push(id);
        }
        left.extend(by_box.get(id).into_iter().flatten());
    }
    left.extend(view.scope.iter().filter_map(|s| by_box.get(s)).flatten());
    while let Some(id) = left.pop() {
        crate::work::did(1);
        if about.insert(id) {
            left.extend(by_box.get(id).into_iter().flatten());
        }
    }
    ws.model.in_order(about)
}

/// `withPorts`: a view with the ports of its boxes where they belong (J109): stuck on the borders
/// of their boxes' cards, those of the box the view is inside on its frame; one not there yet
/// comes, where `wanted` says, else where it is on its box elsewhere, else at the next step of the
/// border; one the view leaves off stays off; one whose box is not here goes, with its
/// connections. Nothing on a flow or a view of an interaction. `None` when nothing changes.
pub fn with_ports(
    ws: &Workspace,
    view: &View,
    wanted: &dyn Fn(&str) -> Option<Point>,
    by_box: &PortsByBox,
) -> Applied<Option<View>> {
    if view.flow.is_some() || view.interaction.is_some() {
        return Ok(None);
    }
    let ports = ports_about(ws, view, by_box);
    if ports.is_empty() {
        return Ok(None);
    }
    let mut shown = view.clone();
    let mut changed = false;
    let arrive = |shown: &mut View, port: &ModelObject, b: Rect, index: usize| -> Applied<()> {
        let size = own_size_of(Some(port)).unwrap_or(PORT_SIZE);
        // A SysML parameter's pin on the side its direction gives it (SysML 6/10), after the pins there.
        let next = || match crate::sysml::pin_side(port) {
            Some(side) => {
                let on_side = ports
                    .iter()
                    .filter(|other| {
                        other.id != port.id
                            && other.parent == port.parent
                            && is_placed(shown, &other.id)
                            && port_side(b, card_box(shown, &other.id)) == side
                    })
                    .count();
                crate::sysml::next_pin_place(b, size, side, on_side)
            }
            None => next_port_place(b, size, index),
        };
        let at = wanted(&port.id)
            .or_else(|| port_elsewhere(ws, &port.id, port.parent.as_deref().unwrap_or(""), b, size))
            .unwrap_or_else(next);
        *shown = boxes::place(shown, &port.id, Some(port_place(b, size, at)), Some(size))?;
        Ok(())
    };
    let coming = |shown: &View, port: &ModelObject| {
        !is_placed(shown, &port.id)
            && !shown
                .left_off
                .as_ref()
                .is_some_and(|l| l.contains(&port.id))
    };
    // On the cards of their boxes first.
    let mut stuck: Record<usize> = Record::default();
    for (id, on) in view.attached.iter().flatten() {
        if is_port(boxes::object(ws, id)) {
            *stuck.entry(on.clone()).or_insert(0) += 1;
        }
    }
    let mut attached = shown.attached.clone();
    let mut attached_changed = false;
    for port in &ports {
        let owner = port.parent.as_deref().unwrap_or("");
        if !is_placed(&shown, owner) {
            continue;
        }
        let b = card_box(&shown, owner);
        if coming(&shown, port) {
            let index = stuck.get(owner).copied().unwrap_or(0);
            arrive(&mut shown, port, b, index)?;
            changed = true;
            *stuck.entry(owner.to_string()).or_insert(0) += 1;
        }
        if !is_placed(&shown, &port.id) {
            continue;
        }
        if attached
            .as_ref()
            .and_then(|a| a.get(&port.id))
            .map(String::as_str)
            != Some(owner)
        {
            attached
                .get_or_insert_with(Record::default)
                .insert(port.id.clone(), owner.to_string());
            attached_changed = true;
        }
        let at = shown.positions[&port.id];
        let kept = port_place(b, card_size(&shown, &port.id), at);
        if kept.x != at.x || kept.y != at.y {
            moved_to(&mut shown, &port.id, kept);
            changed = true;
        }
    }
    if attached_changed {
        shown.attached = attached;
        changed = true;
    }
    // Then on the frame, around the cards now.
    let own: Vec<&&ModelObject> = ports
        .iter()
        .filter(|p| p.parent.is_some() && p.parent == view.scope)
        .collect();
    if !own.is_empty() {
        let frame = opened::frame_of(ws, &shown);
        let mut index = own.iter().filter(|p| is_placed(&shown, &p.id)).count();
        for port in own {
            if coming(&shown, port) {
                arrive(&mut shown, port, frame, index)?;
                index += 1;
                changed = true;
            }
            if !is_placed(&shown, &port.id) {
                continue;
            }
            let at = shown.positions[&port.id];
            let kept = port_place(frame, card_size(&shown, &port.id), at);
            if kept.x != at.x || kept.y != at.y {
                moved_to(&mut shown, &port.id, kept);
                changed = true;
            }
        }
    }
    // A port whose box is not here: it goes.
    let gone: HashSet<String> = ports
        .iter()
        .filter(|p| {
            is_placed(&shown, &p.id)
                && !is_placed(&shown, p.parent.as_deref().unwrap_or(""))
                && p.parent != view.scope
        })
        .map(|p| p.id.clone())
        .collect();
    if !gone.is_empty() {
        let kept: HashSet<String> = shown
            .connections
            .iter()
            .filter(|id| {
                ws.model
                    .connections
                    .iter()
                    .find(|c| &c.id == *id)
                    .is_some_and(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
            })
            .cloned()
            .collect();
        let mut without = boxes::without_cards(&shown, &gone, &kept);
        let left: Record<String> = without
            .attached
            .take()
            .into_iter()
            .flatten()
            .filter(|(id, _)| !gone.contains(id))
            .collect();
        shown = boxes::with_attached(without, left);
        changed = true;
    }
    Ok(changed.then_some(shown))
}

/// `keptPorts`: every view with the ports of its boxes where they belong, after every change.
pub fn kept_ports(ws: Workspace) -> Applied<Workspace> {
    let by_box = ports_by_box(&ws);
    if by_box.is_empty() {
        return Ok(ws);
    }
    let mut views = Vec::with_capacity(ws.views.len());
    let mut changed = false;
    for view in &ws.views {
        match with_ports(&ws, view, &|_| None, &by_box)? {
            Some(kept) => {
                changed = true;
                views.push(kept.into());
            }
            None => views.push(view.clone()),
        }
    }
    if !changed {
        return Ok(ws);
    }
    Ok(Workspace { views, ..ws })
}

/// `addPort`: a port added to a box that is on a view (J109), a box of the metaclass `Port`
/// inside it, its card stuck on the box's border at the point nearest to `at`, else at the next
/// free step of the border; on the view inside the box, on the frame and stuck on nothing.
/// Refused for a box on the view neither as a card nor as its frame, a sticky note and a port.
pub fn add_port<'a>(
    ws: &'a Workspace,
    view_id: &str,
    owner_id: &str,
    name: Option<&Value>,
    uml: Option<&Value>,
    at: boxes::PointArg,
) -> Applied<std::borrow::Cow<'a, Workspace>> {
    use std::borrow::Cow;
    let view = boxes::find_view(ws, view_id);
    let owner = boxes::object(ws, owner_id);
    let (Some(view), Some(owner)) = (view, owner) else {
        return Ok(Cow::Borrowed(ws));
    };
    let framed = view.scope.as_deref() == Some(owner_id);
    if !(framed || is_placed(view, owner_id)) || is_sticky_note(Some(owner)) || is_port(Some(owner))
    {
        return Ok(Cow::Borrowed(ws));
    }
    let name = name
        .and_then(Value::as_str)
        .ok_or_else(|| crate::event::NotApplied::Odd("name is no text".into()))?;
    if js::trim(name).is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    // `{ ...uml, metaclass: 'Port' }`: what is no object spreads nothing; a text would spread its letters.
    let mut said = match uml {
        None | Some(Value::Null | Value::Bool(_) | Value::Number(_)) => serde_json::Map::new(),
        Some(Value::Object(fields)) => fields.clone(),
        Some(_) => {
            return Err(crate::event::NotApplied::Unported(
                "a port's UML data that is no object".into(),
            ));
        }
    };
    said.insert("metaclass".into(), Value::from("Port"));
    let port = crate::uml_data::tidy_uml_element(Some(&Value::Object(said)));
    let mut details = serde_json::Map::new();
    if let Some(port) = port {
        details.insert("uml".into(), port);
    }
    let added = boxes::add_object(
        ws,
        view_id,
        Some(&Value::from("box")),
        Some(&Value::from(name)),
        Some(&Value::Object(details)),
        boxes::PointArg::None,
        None,
    )?;
    let Cow::Owned(mut added) = added else {
        return Ok(Cow::Borrowed(ws));
    };
    let made = added.model.objects.len() - 1;
    let made_id = added.model.objects[made].id.clone();
    let shown = boxes::find_view(&added, view_id)
        .cloned()
        .expect("the view it was added on");
    let b = if framed {
        opened::frame_of(ws, view)
    } else {
        card_box(&shown, owner_id)
    };
    let size = card_size(&shown, &made_id);
    let others = if framed {
        ws.model
            .objects
            .iter()
            .filter(|o| on_frame(view, Some(o)) && is_placed(view, &o.id))
            .count()
    } else {
        shown
            .attached
            .iter()
            .flatten()
            .filter(|(id, on)| {
                on.as_str() == owner_id && **id != made_id && is_port(boxes::object(&added, id))
            })
            .count()
    };
    let place = match at {
        boxes::PointArg::At(at) => port_place(b, size, at),
        _ => next_port_place(b, size, others),
    };
    added.model.objects[made].parent = Some(owner_id.to_string());
    let mut view = shown;
    view.positions.insert(made_id.clone(), place);
    if !framed {
        view.attached
            .get_or_insert_with(Record::default)
            .insert(made_id, owner_id.to_string());
    }
    boxes::replace_view(&mut added, view);
    Ok(Cow::Owned(added))
}
