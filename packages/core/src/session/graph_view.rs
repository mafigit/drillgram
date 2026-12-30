//! The model's graph (J98) as its dialog draws it, for a native editor (#105), as apps/web
//! `session/modelGraph.ts` has it: each box as large as its words need, each connection with what it says,
//! the key, and what the layout is asked (`force_layout.rs`, which asks no session).

use serde_json::{Value, json};

use super::about::graph_of;
use crate::display::notation::type_said;
use crate::js::round;
use crate::model::Workspace;
use crate::scene::frames::kind_label;
use crate::text::{Measure, Role};

/// The kinds of edge in the order of the key: how long each likes to be, its words, how it is drawn
/// (`LINK_LENGTH`, `GRAPH_EDGE_LOOK`).
pub(super) const EDGES: [(&str, f64, &str, f64, Option<&str>); 3] = [
    ("connection", 100.0, "Connection", 1.5, None),
    ("partOf", 40.0, "Part of", 1.0, Some("2 3")),
    ("deployedIn", 60.0, "Deployed in", 1.0, Some("6 4")),
];

/// `graphNodeSize`: room for an icon at the left, the name over the type.
fn size_of(name: &str, kind: &str, measure: &Measure) -> (f64, f64) {
    let words = f64::max(
        measure.width(Role::Heading, name),
        measure.width(Role::Description, kind),
    );
    (round((words + 28.0 + 20.0).clamp(96.0, 220.0)), 44.0)
}

/// `graphDrawn`.
pub(super) fn drawn(ws: &Workspace, measure: &Measure) -> Value {
    let (mut nodes, mut edges) = graph_of(ws);
    let text = |of: &Value, key: &str| of[key].as_str().unwrap_or_default().to_string();
    let mut kinds: Vec<String> = vec![];
    let mut boxes = vec![];
    for node in &mut nodes {
        let kind = text(node, "kind");
        let said = type_said(&kind, node["external"] == true, node["technology"].as_str());
        let label = kind_label(&kind).unwrap_or_default();
        let said = if said.is_empty() {
            label.to_string()
        } else {
            said
        };
        let (width, height) = size_of(&text(node, "name"), &said, measure);
        node["type"] = json!(said);
        node["width"] = json!(width);
        node["height"] = json!(height);
        boxes.push(json!({ "id": node["id"], "width": width, "height": height }));
        if !kinds.contains(&kind) {
            kinds.push(kind);
        }
    }
    let mut links = vec![];
    for edge in &mut edges {
        let technology = edge["technology"].as_str().map(|one| format!("[{one}]"));
        let said: Vec<String> = (edge["label"].as_str().map(str::to_string).into_iter())
            .chain(technology)
            .collect();
        edge["says"] = json!(said.join(" "));
        let length = (EDGES.iter())
            .find(|(kind, ..)| edge["type"] == *kind)
            .map(|(_, length, ..)| length);
        links.push(json!({ "from": edge["from"], "to": edge["to"], "length": length }));
    }
    let key: Vec<Value> = (EDGES.iter())
        .filter(|(kind, ..)| edges.iter().any(|edge| edge["type"] == *kind))
        .map(|(kind, _, label, width, dashes)| {
            let mut look = json!({ "type": kind, "label": label, "width": width });
            if let Some(dashes) = dashes {
                look["dashes"] = json!(dashes);
            }
            look
        })
        .collect();
    let kinds: Vec<Value> = kinds
        .iter()
        .map(|kind| json!({ "kind": kind, "label": kind_label(kind) }))
        .collect();
    json!({
        "nodes": nodes,
        "edges": edges,
        "key": { "kinds": kinds, "edges": key },
        "layout": { "nodes": boxes, "links": links, "seed": 1 },
    })
}
