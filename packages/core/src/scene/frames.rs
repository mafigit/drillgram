//! The frames a view draws (apps/web `scene/frames.ts`): the frame of the opened box (C4's
//! boundary), the box around it (J96), the frames of groups (J79) and the lines from sticky notes
//! (J69). Each goes around the cards where they stand now: they come in as boxes by card.

use crate::quick::HashSet;

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value;

use super::geometry::{
    Shaped, elbow, joins, loop_of, route_path, tether, tether_to_line, to_outlines,
};
use super::lines::ViewLine;
use crate::boxes::{CARD, is_sticky_note};
use crate::frames::Rect;
use crate::model::{ModelObject, Point, Size, View, Workspace};
use crate::opened::{
    ENCLOSING_BOTTOM, ENCLOSING_SIDE, ENCLOSING_TOP, FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP,
    enclosing_of, holds,
};

/// The cards where they stand now, by id, in the order they are drawn (`CardBoxes`).
pub type CardBoxes = IndexMap<String, Rect>;

/// A line as the engine laid it: its route and where its label goes.
#[derive(Clone, Debug, PartialEq)]
pub struct Route {
    pub route: Vec<Point>,
    pub label_at: Option<Point>,
}

/// The lines as the engine laid them, by line (`Routes`).
pub type Routes = IndexMap<String, Route>;

/// The size of a line's label (`LabelSize`).
pub type LabelSize<'a> = &'a dyn Fn(&str) -> Size;

/// What each kind of box is called (`KIND_LABEL`): in a frame's tag, the key and the forms.
pub fn kind_label(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "box" => "Box",
        "person" => "Person",
        "softwareSystem" => "Software System",
        "container" => "Container",
        "component" => "Component",
        "code" => "Code",
        "infrastructureNode" => "Infrastructure Node",
        "deploymentNode" => "Deployment Node",
        _ => return None,
    })
}

/// `SYSML_KEYWORD`: the keyword SysML v2 writes for a metaclass.
pub fn sysml_keyword(metaclass: &str) -> Option<&'static str> {
    Some(match metaclass {
        "PartDefinition" => "part def",
        "PortDefinition" => "port def",
        "AttributeDefinition" => "attribute def",
        "ItemDefinition" => "item def",
        "PartUsage" => "part",
        "PortUsage" => "port",
        "AttributeUsage" => "attribute",
        "ItemUsage" => "item",
        "Package" => "package",
        "ConnectionDefinition" => "connection def",
        "InterfaceDefinition" => "interface def",
        "FlowDefinition" => "flow def",
        "ConnectionUsage" => "connection",
        "InterfaceUsage" => "interface",
        "ActionDefinition" => "action def",
        "StateDefinition" => "state def",
        "ActionUsage" => "action",
        "PerformActionUsage" => "perform action",
        "SendActionUsage" => "send",
        "AcceptActionUsage" => "accept",
        "StateUsage" => "state",
        "StartNode" => "start",
        "DoneNode" => "done",
        "ForkNode" => "fork",
        "JoinNode" => "join",
        "DecisionNode" => "decide",
        "MergeNode" => "merge",
        "RequirementDefinition" => "requirement def",
        "RequirementUsage" => "requirement",
        "ConstraintDefinition" => "constraint def",
        "ConstraintUsage" => "constraint",
        "ConcernDefinition" => "concern def",
        "ConcernUsage" => "concern",
        "ViewpointDefinition" => "viewpoint def",
        "ViewpointUsage" => "viewpoint",
        "UseCaseDefinition" => "use case def",
        "UseCaseUsage" => "use case",
        "AnalysisCaseDefinition" => "analysis def",
        "AnalysisCaseUsage" => "analysis",
        "VerificationCaseDefinition" => "verification def",
        "VerificationCaseUsage" => "verification",
        "ActorUsage" => "actor",
        "OccurrenceDefinition" => "occurrence def",
        "OccurrenceUsage" => "occurrence",
        _ => return None,
    })
}

/// Whether a value is what JavaScript's `filter(Boolean)` keeps.
fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|n| n != 0.0 && !n.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `sysmlKeywordOf`: the keyword over a SysML card's name, «part def», «abstract part», «in port».
pub fn sysml_keyword_of(sysml: &Value) -> String {
    let mut words: Vec<String> = Vec::new();
    if let Some(direction) = sysml.get("direction").filter(|d| truthy(Some(d))) {
        words.push(crate::js::value_string(direction));
    }
    if truthy(sysml.get("isAbstract")) {
        words.push("abstract".into());
    }
    if let Some(keyword) = sysml
        .get("metaclass")
        .and_then(Value::as_str)
        .and_then(sysml_keyword)
    {
        words.push(keyword.into());
    }
    format!("«{}»", words.join(" "))
}

/// `frameTag`: what a frame says its box is, beside its name: its SysML keyword, else its kind.
pub fn frame_tag(o: &ModelObject) -> String {
    match (&o.sysml, &o.uml) {
        (Some(sysml), None) => sysml_keyword_of(sysml),
        _ => format!("[{}]", kind_label(&o.kind).unwrap_or("undefined")),
    }
}

/// `framedOf`: the box the view is about, drawn as a frame around its parts; none on a view about no box.
pub fn framed_of<'w>(ws: &'w Workspace, view: &View) -> Option<&'w ModelObject> {
    let about = ws
        .model
        .objects
        .iter()
        .find(|o| Some(o.id.as_str()) == view.scope.as_deref())?;
    // A SysML view whose exposed boxes are none of its box's own: no frame over its cards.
    if view.sysml.is_some() && !view.positions.keys().any(|id| holds(ws, view, id)) {
        return None;
    }
    Some(about)
}

/// `linesInside`: what runs between two cards inside the frame: the points of its route and its label.
pub(crate) fn lines_inside(
    lines: &[ViewLine],
    is_inside: &dyn Fn(&str) -> bool,
    routes: &Routes,
    label_size: LabelSize,
) -> Vec<Rect> {
    let mut found = Vec::new();
    for line in lines {
        if !is_inside(&line.from) || !is_inside(&line.to) {
            continue;
        }
        let drawn = routes.get(&line.id);
        for p in drawn.map_or(&[][..], |d| d.route.as_slice()) {
            found.push(Rect {
                x: p.x,
                y: p.y,
                width: 0.0,
                height: 0.0,
            });
        }
        if let (Some(at), Some(label)) = (
            drawn.and_then(|d| d.label_at),
            line.label.as_deref().filter(|l| !l.is_empty()),
        ) {
            let size = label_size(label);
            found.push(Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            });
        }
    }
    found
}

/// `frameAround`: the frame of the opened box around its cards and what runs between them; with
/// nothing inside yet, where the first card will stand.
pub fn frame_around(cards: &[Rect], lines: &[Rect]) -> Rect {
    let first = [Rect {
        x: 40.0,
        y: 40.0,
        width: CARD.width,
        height: CARD.height,
    }];
    let all: Vec<Rect> = if cards.is_empty() { &first[..] } else { cards }
        .iter()
        .chain(lines)
        .copied()
        .collect();
    Rect::around(&all, FRAME_SIDE, FRAME_TOP, FRAME_BOTTOM)
}

/// The frame of the opened box: its name and what it is, where it stands (`Boundary`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Boundary {
    pub name: String,
    pub kind: String,
    pub tag: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instances: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Boundary {
    pub fn rect(&self) -> Rect {
        Rect {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }
}

pub(crate) fn boundary(about: &ModelObject, around: Rect) -> Boundary {
    Boundary {
        name: about.name.clone(),
        kind: about.kind.clone(),
        tag: frame_tag(about),
        instances: about.instances.clone(),
        x: around.x,
        y: around.y,
        width: around.width,
        height: around.height,
    }
}

/// `boundaryOf`: the frame of the box the view is about, around its parts where they stand now and
/// what runs between them. As a sequence (`sequence`: the frame the sequence lays out, if any).
pub fn boundary_of(
    ws: &Workspace,
    view: &View,
    boxes: &CardBoxes,
    lines: &[ViewLine],
    routes: &Routes,
    label_size: LabelSize,
    sequence: Option<Option<Rect>>,
) -> Option<Boundary> {
    let about = framed_of(ws, view)?;
    if let Some(around) = sequence {
        return around.map(|r| boundary(about, r));
    }
    let within = within_frame(ws, view);
    let cards = cards_inside(ws, &within, boxes);
    let around = frame_around(&cards, &lines_inside(lines, &within, routes, label_size));
    Some(boundary(about, around))
}

/// Which cards the frame of the opened box goes round: its parts, no sticky note. The box's own ports
/// stand on its frame (J109), not in it.
pub(crate) fn within_frame<'w>(ws: &'w Workspace, view: &'w View) -> impl Fn(&str) -> bool + 'w {
    let ports: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    move |id| holds(ws, view, id) && !is_sticky_note(ws.model.object(id)) && !ports.contains(id)
}

/// What of these cards the frame goes round.
pub(crate) fn cards_inside(
    ws: &Workspace,
    within: &dyn Fn(&str) -> bool,
    boxes: &CardBoxes,
) -> Vec<Rect> {
    let inner: Vec<(&String, &Rect)> = boxes.iter().filter(|(id, _)| within(id)).collect();
    // The names of their ports that stand outside them (SysML) are inside it too.
    let names = inner.iter().filter_map(|(id, b)| {
        let port = ws.model.object(id)?;
        let owner = boxes.get(port.parent.as_deref()?)?;
        crate::sysml::port_name_outside(port).then(|| {
            crate::sysml::outside_name_box(
                *owner,
                **b,
                &crate::sysml::title(&port.name, port.sysml.as_ref()),
            )
        })
    });
    inner.iter().map(|(_, b)| **b).chain(names).collect()
}

/// `framePorts`: the ports on the frame of the view inside their box, in the model's order.
pub fn frame_ports<'w>(ws: &'w Workspace, view: &View) -> Vec<&'w str> {
    ws.model
        .objects
        .iter()
        .filter(|o| crate::uml::on_frame(view, Some(o)) && view.positions.contains_key(&o.id))
        .map(|o| o.id.as_str())
        .collect()
}

/// The box around the opened one (J96): its name and what it is, its members, where it stands.
#[derive(Clone, Debug, PartialEq)]
pub struct Enclosure {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub tag: String,
    pub members: Vec<String>,
    pub rect: Rect,
}

/// `enclosureOf`: a dashed boundary around the frame and the cards of the box's other parts.
pub fn enclosure_of(
    ws: &Workspace,
    view: &View,
    frame: Option<Rect>,
    boxes: &CardBoxes,
) -> Option<Enclosure> {
    let frame = frame?;
    let (around, members) = enclosing_of(ws, view)?;
    let inside = boxes.iter().filter(|(id, _)| members.contains(id));
    let rect = enclosing_frame(frame, inside.map(|(_, b)| *b).collect());
    Some(Enclosure {
        id: around.id.clone(),
        name: around.name.clone(),
        kind: around.kind.clone(),
        tag: frame_tag(around),
        members,
        rect,
    })
}

/// The boundary around the frame of the opened box and these cards.
pub(crate) fn enclosing_frame(frame: Rect, mut cards: Vec<Rect>) -> Rect {
    cards.push(frame);
    Rect::around(&cards, ENCLOSING_SIDE, ENCLOSING_TOP, ENCLOSING_BOTTOM)
}

/// How a cloud draws a group's frame (`GROUP_STYLE`, apps/web `components/canvas/groupStyles.ts`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupStyleLook {
    pub id: String,
    pub label: &'static str,
    pub cloud: &'static str,
    pub colour: &'static str,
    pub dashed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tinted: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<&'static str>,
}

/// `GROUP_STYLE`: label, cloud, colour, dashed, tinted, icon.
#[allow(clippy::type_complexity)]
const GROUP_STYLES: &[(&str, &str, &str, &str, bool, bool, Option<&str>)] = &[
    (
        "awsCloud",
        "AWS Cloud",
        "AWS",
        "#232f3e",
        false,
        false,
        Some("aws-group-aws-cloud"),
    ),
    (
        "awsAccount",
        "AWS account",
        "AWS",
        "#e7157b",
        false,
        false,
        Some("aws-group-aws-account"),
    ),
    (
        "awsRegion",
        "Region",
        "AWS",
        "#00a4a6",
        true,
        false,
        Some("aws-group-region"),
    ),
    (
        "awsAvailabilityZone",
        "Availability Zone",
        "AWS",
        "#00a4a6",
        true,
        false,
        None,
    ),
    (
        "awsVpc",
        "VPC",
        "AWS",
        "#8c4fff",
        false,
        false,
        Some("aws-group-virtual-private-cloud-vpc"),
    ),
    (
        "awsPublicSubnet",
        "Public subnet",
        "AWS",
        "#7aa116",
        false,
        true,
        Some("aws-group-public-subnet"),
    ),
    (
        "awsPrivateSubnet",
        "Private subnet",
        "AWS",
        "#00a4a6",
        false,
        true,
        Some("aws-group-private-subnet"),
    ),
    (
        "awsSecurityGroup",
        "Security group",
        "AWS",
        "#dd344c",
        false,
        false,
        None,
    ),
    (
        "awsAutoScalingGroup",
        "Auto Scaling group",
        "AWS",
        "#ed7100",
        true,
        false,
        Some("aws-group-auto-scaling-group"),
    ),
    (
        "awsCorporateDataCenter",
        "Corporate data center",
        "AWS",
        "#7d8998",
        false,
        false,
        Some("aws-group-corporate-data-center"),
    ),
    (
        "gcpProject",
        "Project",
        "Google Cloud",
        "#5f6368",
        false,
        true,
        Some("gcp-project"),
    ),
    (
        "gcpRegion",
        "Region",
        "Google Cloud",
        "#4285f4",
        true,
        false,
        None,
    ),
    (
        "gcpZone",
        "Zone",
        "Google Cloud",
        "#5f6368",
        true,
        false,
        None,
    ),
    (
        "gcpVpc",
        "VPC network",
        "Google Cloud",
        "#4285f4",
        false,
        false,
        Some("gcp-virtual-private-cloud"),
    ),
    (
        "gcpSubnet",
        "Subnet",
        "Google Cloud",
        "#34a853",
        true,
        true,
        None,
    ),
    (
        "azureSubscription",
        "Subscription",
        "Azure",
        "#c69c00",
        false,
        false,
        Some("azure-subscriptions"),
    ),
    (
        "azureResourceGroup",
        "Resource group",
        "Azure",
        "#767676",
        true,
        false,
        Some("azure-resource-groups"),
    ),
    (
        "azureRegion",
        "Region",
        "Azure",
        "#0078d4",
        true,
        false,
        None,
    ),
    (
        "azureVnet",
        "Virtual network",
        "Azure",
        "#0078d4",
        false,
        true,
        Some("azure-virtual-networks"),
    ),
    (
        "azureSubnet",
        "Subnet",
        "Azure",
        "#50a0d4",
        true,
        false,
        Some("azure-subnet"),
    ),
    (
        "k8sCluster",
        "Cluster",
        "Kubernetes",
        "#326ce5",
        false,
        false,
        Some("kubernetes"),
    ),
    (
        "k8sNamespace",
        "Namespace",
        "Kubernetes",
        "#326ce5",
        true,
        false,
        Some("k8s-namespace"),
    ),
    (
        "k8sNode",
        "Node",
        "Kubernetes",
        "#326ce5",
        false,
        true,
        Some("k8s-worker-node"),
    ),
    (
        "umlPartition",
        "Partition",
        "UML",
        "#52525b",
        false,
        false,
        None,
    ),
    (
        "umlInterruptibleRegion",
        "Interruptible region",
        "UML",
        "#52525b",
        true,
        false,
        None,
    ),
];

/// A group's look by its style's id, `{ id, ...GROUP_STYLE[id] }`: the id alone for a style the
/// table has not.
pub fn group_style(id: &str) -> Value {
    match GROUP_STYLES.iter().find(|s| s.0 == id) {
        Some((key, label, cloud, colour, dashed, tinted, icon)) => {
            serde_json::to_value(GroupStyleLook {
                id: (*key).to_string(),
                label,
                cloud,
                colour,
                dashed: *dashed,
                tinted: tinted.then_some(true),
                icon: *icon,
            })
            .unwrap_or(Value::Null)
        }
        None => serde_json::json!({ "id": id }),
    }
}

/// The frame of a group of the view (`groupFramesOf`'s items).
#[derive(Clone, Debug, PartialEq)]
pub struct GroupFrame {
    pub id: String,
    pub name: String,
    pub group_type: Option<String>,
    pub style: Option<Value>,
    pub colour: Option<String>,
    pub opacity: Option<f64>,
    pub parent: Option<String>,
    pub depth: usize,
    pub members: Vec<String>,
    pub rect: Rect,
}

/// `frameBoxes(view, boxes, notes)`: the frame of each group around its cards where they stand
/// now (a card not among `boxes` where the view places it) and the frames in it.
fn group_boxes(view: &View, boxes: &CardBoxes, notes: &HashSet<String>) -> IndexMap<String, Rect> {
    let groups = view.groups();
    let mut found: IndexMap<String, Rect> = IndexMap::new();
    let mut seen: HashSet<String> = HashSet::default();
    fn frame_of(
        index: usize,
        groups: &[crate::model::ViewGroup],
        view: &View,
        boxes: &CardBoxes,
        notes: &HashSet<String>,
        found: &mut IndexMap<String, Rect>,
        seen: &mut HashSet<String>,
    ) -> Option<Rect> {
        let group = &groups[index];
        if let Some(b) = found.get(&group.id) {
            return Some(*b);
        }
        if !seen.insert(group.id.clone()) {
            return None;
        }
        let mut inside: Vec<Rect> = group
            .members
            .iter()
            .filter(|id| view.positions.contains_key(*id) && !notes.contains(*id))
            .map(|id| {
                boxes.get(id).copied().unwrap_or_else(|| {
                    let (at, size) = (view.positions[id], crate::boxes::card_size(view, id));
                    Rect {
                        x: at.x,
                        y: at.y,
                        width: size.width,
                        height: size.height,
                    }
                })
            })
            .collect();
        for child in 0..groups.len() {
            if groups[child].parent.as_deref() == Some(group.id.as_str())
                && let Some(b) = frame_of(child, groups, view, boxes, notes, found, seen)
            {
                inside.push(b);
            }
        }
        if inside.is_empty() {
            return None;
        }
        let b = Rect::around(&inside, 14.0, 40.0, 14.0);
        found.insert(group.id.clone(), b);
        Some(b)
    }
    for index in 0..groups.len() {
        frame_of(index, groups, view, boxes, notes, &mut found, &mut seen);
    }
    found
}

/// `groupFramesOf`: the frames of a view's groups, each around its cards where they stand now and
/// the frames in it; an outer frame first, so that it is drawn under those in it.
pub fn group_frames_of(view: &View, boxes: &CardBoxes, notes: &HashSet<String>) -> Vec<GroupFrame> {
    let groups = view.groups();
    let framed = group_boxes(view, boxes, notes);
    let depth = |group: &crate::model::ViewGroup| {
        let mut found = 0;
        let mut at = group.parent.as_deref();
        while let Some(id) = at {
            if found >= groups.len() {
                break;
            }
            found += 1;
            at = groups
                .iter()
                .find(|g| g.id == id)
                .and_then(|g| g.parent.as_deref());
        }
        found
    };
    let mut frames: Vec<GroupFrame> = groups
        .iter()
        .filter_map(|group| {
            let rect = *framed.get(&group.id)?;
            let colour = group.colour.clone().filter(|c| !c.is_empty());
            Some(GroupFrame {
                id: group.id.clone(),
                name: group.name.clone(),
                group_type: group.group_type.clone(),
                style: group
                    .style
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .map(group_style),
                opacity: group.opacity.or(colour.as_ref().map(|_| 10.0)),
                colour,
                parent: group.parent.clone(),
                depth: depth(group),
                members: group.members.clone(),
                rect,
            })
        })
        .collect();
    crate::js::sort_by(&mut frames, |a, b| a.depth.cmp(&b.depth));
    frames
}

/// `courseOf`: the points a line runs through, from the outline of one card to the other's: along
/// the route the engine laid when it fits the cards, else with one bend, and back to the card it
/// comes from in a loop.
pub fn course_of(
    line: &ViewLine,
    from: &Rect,
    to: &Rect,
    routes: &Routes,
    shape_of: &dyn Fn(&str) -> Option<String>,
) -> Vec<Point> {
    course_along(line, from, to, routes.get(&line.id), shape_of)
}

/// `course_of`, with the line's route at hand.
pub fn course_along(
    line: &ViewLine,
    from: &Rect,
    to: &Rect,
    route: Option<&Route>,
    shape_of: &dyn Fn(&str) -> Option<String>,
) -> Vec<Point> {
    let points = match route {
        Some(drawn) if joins(&drawn.route, from, to) => drawn.route.clone(),
        _ if line.from == line.to => return loop_of(from),
        _ => elbow(from, to),
    };
    let (from_shape, to_shape) = (shape_of(&line.from), shape_of(&line.to));
    to_outlines(
        &points,
        &Shaped {
            rect: *from,
            shape: from_shape.as_deref(),
        },
        &Shaped {
            rect: *to,
            shape: to_shape.as_deref(),
        },
    )
}

/// A line from a sticky note to what it is stuck on.
#[derive(Clone, Debug, PartialEq)]
pub struct Tether {
    pub note: String,
    pub from: Point,
    pub to: Point,
}

/// `tethersOf`: the lines from sticky notes to the cards they are stuck on, and from a
/// constraint on a line (#42) to the middle of that line, where the view shows both.
pub fn tethers_of(
    ws: &Workspace,
    view: &View,
    boxes: &CardBoxes,
    lines: &[ViewLine],
    routes: &Routes,
) -> Vec<Tether> {
    let objects: std::collections::HashMap<&str, &ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let mut found = Vec::new();
    for (note, on) in view.attached.iter().flatten() {
        if !is_sticky_note(objects.get(note.as_str()).copied()) {
            continue;
        }
        if let (Some(a), Some(b)) = (boxes.get(note), boxes.get(on))
            && let Some((from, to)) = tether(a, b)
        {
            found.push(Tether {
                note: note.clone(),
                from,
                to,
            });
        }
    }
    let shape_of = |id: &str| objects.get(id).and_then(|o| o.shape.clone());
    for id in boxes.keys() {
        let uml = objects.get(id.as_str()).and_then(|o| o.uml.as_ref());
        let on = uml
            .filter(|u| u.get("metaclass").and_then(Value::as_str) == Some("Constraint"))
            .and_then(|u| u.get("connection"))
            .and_then(Value::as_str);
        let Some(link) = on.and_then(|on| lines.iter().find(|l| l.id == on)) else {
            continue;
        };
        let (Some(note), Some(from), Some(to)) =
            (boxes.get(id), boxes.get(&link.from), boxes.get(&link.to))
        else {
            continue;
        };
        let middle = route_path(&course_of(link, from, to, routes, &shape_of));
        if let Some((from, to)) = tether_to_line(
            note,
            Point {
                x: middle.label_x,
                y: middle.label_y,
            },
        ) {
            found.push(Tether {
                note: id.clone(),
                from,
                to,
            });
        }
    }
    found
}

/// A frame style's label (`GROUP_STYLE[style].label`), the name of a frame given none.
pub fn group_style_label(id: &str) -> Option<&'static str> {
    GROUP_STYLES.iter().find(|s| s.0 == id).map(|s| s.1)
}
