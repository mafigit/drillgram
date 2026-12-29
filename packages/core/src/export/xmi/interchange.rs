//! `uml/xmiDiagramInterchange.ts`: where the view draws its boxes and lines, as UML's diagram interchange: a
//! diagram of UMLDI at the root of the file, a shape of each box, an edge of each line.

use std::collections::{HashMap, HashSet, VecDeque};

use indexmap::IndexMap;
use serde_json::Value;

use super::activity::{ACTIVITY, frame_id};
use super::context::{Context, ends};
use super::interaction::{INTERACTION, lifeline_id};
use super::node::{Id, Node, node};
use super::state::MACHINE;
use crate::export::drawn::Drawn;
use crate::export::words::{id, list, metaclass, text};
use crate::frames::Rect;
use crate::js::number_string;
use crate::model::Point;

/// A diagram of UMLDI: its metaclass, its interaction's kind, and the behaviour it shows, which must be in the file.
type Kind = (&'static str, Option<&'static str>, Option<&'static str>);

const CLASS: Kind = ("UMLClassDiagram", None, None);
const INTERACTIONS: &str = "UMLInteractionDiagram";
const STRUCTURE: &str = "UMLCompositeStructureDiagram";

/// `DIAGRAM_KINDS`: the diagram of each notation, the first whose behaviour the file has; none for a timing diagram.
fn kinds_of(notation: &str) -> &'static [Kind] {
    match notation {
        "umlUseCase" => &[("UMLUseCaseDiagram", None, None)],
        "umlSequence" | "sysmlSequence" => &[(INTERACTIONS, Some("sequence"), Some(INTERACTION))],
        "umlState" => &[("UMLStateMachineDiagram", None, Some(MACHINE))],
        "umlActivity" => &[("UMLActivityDiagram", None, Some(ACTIVITY))],
        "umlCommunication" => &[
            (INTERACTIONS, Some("communication"), Some(INTERACTION)),
            ("UMLObjectDiagram", None, None),
        ],
        "umlComponent" => &[("UMLComponentDiagram", None, None)],
        "umlCompositeStructure" => &[(STRUCTURE, None, None)],
        "umlDeployment" => &[("UMLDeploymentDiagram", None, None)],
        "umlPackage" => &[("UMLPackageDiagram", None, None)],
        "umlObject" => &[("UMLObjectDiagram", None, None)],
        "umlProfile" => &[("UMLProfileDiagram", None, None)],
        "umlInteractionOverview" => &[
            (INTERACTIONS, Some("overview"), Some(INTERACTION)),
            ("UMLActivityDiagram", None, Some(ACTIVITY)),
        ],
        "umlTiming" => &[],
        _ => &[CLASS],
    }
}

fn middle(of: &Rect) -> Point {
    Point {
        x: of.x + of.width / 2.0,
        y: of.y + of.height / 2.0,
    }
}

fn is_finite(of: &Rect) -> bool {
    [of.x, of.y, of.width, of.height]
        .iter()
        .all(|n| n.is_finite())
        && of.width >= 0.0
        && of.height >= 0.0
}

/// Where the line from the middle of a box towards a point leaves its outline.
fn outline(of: &Rect, to: Point) -> Point {
    let from = middle(of);
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    if dx == 0.0 && dy == 0.0 {
        return from;
    }
    let share = |half: f64, along: f64| match along == 0.0 {
        true => f64::INFINITY,
        false => half / along.abs(),
    };
    let t = share(of.width / 2.0, dx).min(share(of.height / 2.0, dy));
    Point {
        x: from.x + dx * t,
        y: from.y + dy * t,
    }
}

fn shape_id(of: &str) -> String {
    format!("drillgram-shape-{of}")
}

/// The messages of an interaction, in their order, those in fragments too.
fn messages_of<'v>(fragments: &'v [Value], found: &mut Vec<&'v Value>) {
    for fragment in fragments {
        if fragment.get("kind").is_some() {
            found.push(fragment);
            continue;
        }
        for operand in list(fragment, "operands") {
            messages_of(list(operand, "fragments"), found);
        }
    }
}

struct Shapes<'c, 'd> {
    context: &'c Context<'d>,
}

impl Shapes<'_, '_> {
    fn shape(&self, of: &str, at: &Rect) -> Node {
        let bounds = node("bounds")
            .with("xmi:type", "dc:Bounds")
            .with("x", number_string(at.x))
            .with("y", number_string(at.y))
            .with("width", number_string(at.width))
            .with("height", number_string(at.height));
        node("ownedElement")
            .with("xmi:type", "umldi:UMLShape")
            .with("xmi:id", shape_id(of))
            .with("modelElement", of)
            .holding([self.context.add(bounds)])
    }

    fn edge(&self, of: &str, is_there: bool, [from, to]: [&str; 2], along: &[Point]) -> Id {
        let waypoint = |point: &Point| {
            self.context.add(
                node("waypoint")
                    .with("xmi:type", "dc:Point")
                    .with("x", number_string(point.x))
                    .with("y", number_string(point.y)),
            )
        };
        self.context.add(
            node("ownedElement")
                .with("xmi:type", "umldi:UMLEdge")
                .with("xmi:id", format!("drillgram-edge-{of}"))
                .with("modelElement", is_there.then_some(of))
                .with("source", shape_id(from))
                .with("target", shape_id(to))
                .holding(along.iter().map(waypoint)),
        )
    }
}

/// `umlDiagramInterchange`; `written` are the elements of the file by their ids.
pub(super) fn write(
    context: &Context,
    drawn: &Drawn,
    written: &IndexMap<String, Id>,
) -> Option<Id> {
    let diagram = context.diagram;
    let kinds = kinds_of(text(diagram, "notation").unwrap_or("c4"));
    if kinds.is_empty() {
        return None;
    }
    let is_there = |kind: &&Kind| {
        kind.2
            .is_none_or(|behaviour| written.contains_key(behaviour))
    };
    let (metaclass_of, kind, behaviour) = *kinds.iter().find(is_there).unwrap_or(&CLASS);
    let shapes = Shapes { context };
    let box_at = |id: &str| drawn.boxes.get(id).filter(|at| is_finite(at));

    // The lifelines of a sequence diagram drawn as such are their shapes, not their boxes'.
    let interaction = diagram.get("interaction");
    let lifelines: Vec<(&str, &Rect)> = (interaction
        .map_or(&[][..], |one| list(one, "lifelines"))
        .iter())
    .filter_map(|one| {
        let object = text(one, "object")?;
        let at = drawn.lifelines.get(object).filter(|at| is_finite(at))?;
        Some((object, at))
    })
    .collect();
    let as_lifeline: HashSet<&str> = lifelines.iter().map(|one| one.0).collect();

    // The shapes of the boxes, each in the shape of the box it stands in or on.
    let frames: Vec<&Value> = (["boundary", "enclosing"].iter())
        .filter_map(|key| diagram.get(key))
        .collect();
    let ids: Vec<&str> = (context.boxes.iter().map(id))
        .filter(|id| !as_lifeline.contains(id) && box_at(id).is_some() && written.contains_key(*id))
        .collect();
    let shown: HashSet<&str> = ids.iter().copied().collect();
    let mut inside: HashMap<&str, &str> = HashMap::new();
    for frame in &frames {
        for member in list(frame, "members").iter().filter_map(Value::as_str) {
            inside.insert(member, id(frame));
        }
    }
    if let [boundary, enclosing] = frames[..] {
        inside.insert(id(boundary), id(enclosing));
    }
    for one in &context.boxes[..context.elements] {
        if let Some(on) = text(one, "attachedTo").filter(|_| metaclass(one) == Some("Port")) {
            inside.insert(id(one), on);
        }
    }
    let parent_of = |id: &str| {
        inside
            .get(id)
            .copied()
            .filter(|parent| shown.contains(parent))
    };
    let made: HashMap<&str, Id> = (ids.iter())
        .filter_map(|id| Some((*id, context.add(shapes.shape(id, box_at(id)?)))))
        .collect();
    let mut held = Vec::new();
    for frame in list(diagram, "frames") {
        let of = frame_id(frame);
        if let Some(at) = box_at(id(frame)).filter(|_| written.contains_key(&of)) {
            held.push(context.add(shapes.shape(&of, at)));
        }
    }
    for id in &ids {
        match parent_of(id) {
            None => held.push(made[id]),
            Some(parent) => {
                (context.nodes).change(made[parent], |node| node.children.push(made[id]));
            }
        }
    }

    // A sequence diagram's lifelines and fragments, by the ids the file gives them.
    let mut parts: HashMap<String, &str> = HashMap::new();
    for (id, at) in written {
        let Some(own) = id
            .strip_prefix(INTERACTION)
            .and_then(|id| id.strip_prefix('-'))
        else {
            continue;
        };
        context.nodes.read(*at, |node| {
            let of = node.attributes.get("xmi:type").unwrap_or_default();
            if matches!(
                of,
                "uml:Message" | "uml:CombinedFragment" | "uml:InteractionUse"
            ) {
                parts.insert(node.kept.get("id").unwrap_or(own).to_string(), id);
            }
        });
    }
    for (object, at) in &lifelines {
        held.push(context.add(shapes.shape(&lifeline_id(object, INTERACTION), at)));
    }
    for (own, at) in &drawn.fragments {
        if let Some(id) = parts.get(own).filter(|_| is_finite(at)) {
            held.push(context.add(shapes.shape(id, at)));
        }
    }

    // The lines, each along the first line drawn between its ends that no other took.
    let mut between: HashMap<(&str, &str), VecDeque<&[Point]>> = HashMap::new();
    for line in &drawn.lines {
        let well = |points: &[Point]| points.iter().all(|p| p.x.is_finite() && p.y.is_finite());
        if line.points.len() >= 2 && well(&line.points) {
            let ends = (line.from.as_str(), line.to.as_str());
            between.entry(ends).or_default().push_back(&line.points);
        }
    }
    for (at, line) in context.lines.iter().enumerate() {
        let (from, to) = ends(line);
        if !shown.contains(from) || !shown.contains(to) {
            continue;
        }
        let (Some(first), Some(second)) = (box_at(from), box_at(to)) else {
            continue;
        };
        let of = &context.line_ids[at];
        let there = written.contains_key(of);
        let along = between.get_mut(&(from, to)).and_then(VecDeque::pop_front);
        let straight = [
            outline(first, middle(second)),
            outline(second, middle(first)),
        ];
        held.push(shapes.edge(of, there, [from, to], along.unwrap_or(&straight)));
    }
    let mut messages = Vec::new();
    messages_of(
        interaction.map_or(&[], |one| list(one, "fragments")),
        &mut messages,
    );
    for message in messages {
        let (from, to) = ends(message);
        let along = drawn
            .messages
            .get(id(message))
            .filter(|points| points.len() >= 2);
        let (Some(of), Some(along)) = (parts.get(id(message)), along) else {
            continue;
        };
        if as_lifeline.contains(from) && as_lifeline.contains(to) {
            let (from, to) = (lifeline_id(from, INTERACTION), lifeline_id(to, INTERACTION));
            held.push(shapes.edge(of, true, [&from, &to], along));
        }
    }

    let frame = diagram.get("boundary").map(id);
    let showing = behaviour
        .or_else(|| frame.filter(|id| metaclass_of == STRUCTURE && written.contains_key(*id)));
    Some(
        context.add(
            node(&format!("umldi:{metaclass_of}"))
                .with("xmi:id", "drillgram-diagram")
                .with("name", context.title())
                .with("kind", kind)
                .with("modelElement", showing)
                .holding(held),
        ),
    )
}
