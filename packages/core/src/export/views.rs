//! The diagrams the writers are given beside `diagramOfView`: C4's deployment diagram with all that stands in
//! its nodes (J91, `deploymentDiagramOfView`), a state machine with the states inside its states (J105,
//! `stateDiagramOfView`).

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use crate::boxes::{ancestors, is_deployment_node, is_placed, object};
use crate::js::lower;
use crate::model::{ModelObject, View, Workspace};
use crate::opened::{Deployments, deployed_in, find_view_inside};
use crate::scene::diagram_title;

/// A box as an element, without what no format writes.
fn element(o: &ModelObject, without: &[&str]) -> Map<String, Value> {
    let Ok(Value::Object(mut said)) = serde_json::to_value(o) else {
        unreachable!("a box is an object")
    };
    for key in without {
        said.shift_remove(*key);
    }
    said
}

/// What stands for a box or an instance of one, and in which environment.
struct End {
    card: String,
    environment: Option<String>,
}

/// What is still to be written, the next last: by a list, as nodes stand in each other to any depth.
enum Next<'w> {
    Box(&'w ModelObject, Option<String>),
    /// A box deployed in a node: one element for each.
    Instance {
        node: &'w str,
        of: &'w ModelObject,
        inside: String,
    },
}

#[derive(Default)]
struct Deployed<'w> {
    taken: HashSet<String>,
    elements: Vec<Value>,
    /// The element of each box written as itself.
    written: HashMap<&'w str, String>,
    /// The element of each instance, by its node and its box.
    instances: HashMap<(&'w str, &'w str), String>,
}

impl<'w> Deployed<'w> {
    fn write(&mut self, o: &ModelObject, inside: Option<String>) -> String {
        let mut id = o.id.clone();
        let mut n = 2;
        while !self.taken.insert(lower(&id)) {
            id = format!("{}{n}", o.id);
            n += 1;
        }
        let mut said = element(o, &["parent", "icons"]);
        said.insert("id".into(), json!(id));
        if let Some(inside) = inside {
            said.insert("inside".into(), json!(inside));
        }
        self.elements.push(Value::Object(said));
        id
    }

    /// `writeBox`: a box and, for a deployment node, all it holds.
    fn write_box(
        &mut self,
        ws: &'w Workspace,
        parts: &HashMap<&str, Vec<&'w ModelObject>>,
        o: &'w ModelObject,
    ) {
        let mut left = vec![Next::Box(o, None)];
        while let Some(next) = left.pop() {
            match next {
                Next::Instance { node, of, inside } => {
                    let id = self.write(of, Some(inside));
                    self.instances.insert((node, &of.id), id);
                }
                Next::Box(o, inside) => {
                    if self.written.contains_key(o.id.as_str()) {
                        continue;
                    }
                    let id = self.write(o, inside);
                    self.written.insert(&o.id, id.clone());
                    if !is_deployment_node(Some(o)) {
                        continue;
                    }
                    let deployed = find_view_inside(ws, &o.id).and_then(|v| v.deployed.as_ref());
                    let deployed = deployed.into_iter().flatten().rev();
                    left.extend(
                        deployed
                            .filter(|one| deployed_in(ws, &o.id, one))
                            .filter_map(|one| object(ws, one))
                            .map(|of| Next::Instance {
                                node: &o.id,
                                of,
                                inside: id.clone(),
                            }),
                    );
                    let inside = parts.get(o.id.as_str()).into_iter().flatten().rev();
                    left.extend(inside.map(|part| Next::Box(part, Some(id.clone()))));
                }
            }
        }
    }
}

/// `deploymentDiagramOfView`: none for a view neither inside a deployment node nor showing one, or a flow.
pub(super) fn deployment_diagram(ws: &Workspace, view: &View) -> Option<Value> {
    if view.flow.is_some() || view.interaction.is_some() {
        return None;
    }
    let scope = view.scope.as_deref().and_then(|id| object(ws, id));
    let node = scope.filter(|scope| is_deployment_node(Some(scope)));
    let all = || ws.model.objects.iter().map(|o| &**o);
    let placed: Vec<&ModelObject> = all().filter(|o| is_placed(view, &o.id)).collect();
    if node.is_none() && !placed.iter().any(|o| is_deployment_node(Some(o))) {
        return None;
    }
    let mut parts: HashMap<&str, Vec<&ModelObject>> = HashMap::new();
    for o in all() {
        if let Some(parent) = &o.parent {
            parts.entry(parent).or_default().push(o);
        }
    }
    let mut to = Deployed::default();
    if let Some(node) = node {
        to.write_box(ws, &parts, node);
    }
    // What stands in a node on the view is written in it.
    for o in placed {
        let around = ancestors(ws, Some(&o.id));
        let held = (around.iter().skip(1))
            .any(|above| is_deployment_node(Some(above)) && is_placed(view, &above.id));
        if !held {
            to.write_box(ws, &parts, o);
        }
    }

    let deployments = Deployments::of(ws);
    let within = deployments.environment_of_object(view.scope.as_deref());
    let other = |environment: Option<&String>| matches!((&within, environment), (Some(within), Some(e)) if e != within);
    // `endCards`: the elements that hold a line's end.
    let ends = |end: &str| -> Vec<End> {
        let around = ancestors(ws, Some(end));
        for o in around {
            if let Some(card) = to.written.get(o.id.as_str()) {
                let environment = deployments.environment_of_object(Some(&o.id));
                if other(environment.as_ref()) {
                    return Vec::new();
                }
                return vec![End {
                    card: card.clone(),
                    environment,
                }];
            }
        }
        let Some((deployed, nodes)) = deployments.instances_of(end) else {
            return Vec::new();
        };
        let instance = |node: &String| {
            let environment = Some(deployments.environment(node));
            let card = to.instances.get(&(node.as_str(), deployed.id.as_str()))?;
            (!other(environment.as_ref())).then(|| End {
                card: card.clone(),
                environment,
            })
        };
        nodes.iter().filter_map(instance).collect()
    };
    let mut relationships = Vec::new();
    let mut seen = HashSet::new();
    for c in &ws.model.connections {
        let tos = ends(&c.to);
        for from in ends(&c.from) {
            for to in &tos {
                let apart =
                    matches!((&from.environment, &to.environment), (Some(a), Some(b)) if a != b);
                if apart || from.card == to.card {
                    continue;
                }
                let Ok(Value::Object(mut said)) = serde_json::to_value(&**c) else {
                    unreachable!("a line is an object")
                };
                said.shift_remove("id");
                said.insert("from".into(), json!(from.card));
                said.insert("to".into(), json!(to.card));
                let said = Value::Object(said);
                if seen.insert(said.to_string()) {
                    relationships.push(said);
                }
            }
        }
    }
    Some(json!({
        "level": "deployment",
        "title": diagram_title(ws, view),
        "elements": to.elements,
        "relationships": relationships,
    }))
}

/// `regionOf`: the name of the top frame of a view that holds a card.
fn region_of<'v>(view: &'v View, id: &str) -> Option<&'v str> {
    let groups = view.groups();
    let mut frame = groups.iter().find(|g| g.members.iter().any(|m| m == id))?;
    for _ in groups {
        let Some(parent) = &frame.parent else { break };
        frame = groups.iter().find(|g| &g.id == parent)?;
    }
    Some(&frame.name)
}

/// `stateDiagramOfView`: none for a view not drawn as a state machine, or a flow.
pub(super) fn state_diagram(ws: &Workspace, view: &View) -> Option<Value> {
    if view.flow.is_some() || view.notation.as_deref() != Some("umlState") {
        return None;
    }
    let mut elements = Vec::new();
    let mut written: HashSet<&str> = HashSet::new();
    let mut write = |o: &ModelObject, inside: Option<&str>, region: Option<&str>| {
        let mut said = element(o, &["parent", "icons", "sources", "tags"]);
        if let Some(inside) = inside {
            said.insert("inside".into(), json!(inside));
        }
        if let Some(region) = region {
            said.insert("region".into(), json!(region));
        }
        elements.push(Value::Object(said));
    };
    let all = || ws.model.objects.iter().map(|o| &**o);
    let mut parts: HashMap<&str, Vec<&ModelObject>> = HashMap::new();
    for o in all() {
        if let Some(parent) = &o.parent {
            parts.entry(parent).or_default().push(o);
        }
    }
    let opened = view.scope.as_deref().and_then(|id| object(ws, id));
    let mut holders: Vec<&ModelObject> = match opened {
        Some(opened) => vec![opened],
        None => all().filter(|o| is_placed(view, &o.id)).collect(),
    };
    for o in &holders {
        write(o, None, None);
        written.insert(&o.id);
    }
    // Level by level: what stands inside each box written, on the view inside it.
    let mut at = 0;
    while at < holders.len() {
        let holder = holders[at];
        at += 1;
        let inside = if opened.is_some_and(|o| std::ptr::eq(o, holder)) {
            Some(view)
        } else {
            find_view_inside(ws, &holder.id)
        };
        let Some(inside) = inside else { continue };
        for part in parts.get(holder.id.as_str()).into_iter().flatten() {
            if is_placed(inside, &part.id) && written.insert(&part.id) {
                write(part, Some(&holder.id), region_of(inside, &part.id));
                holders.push(part);
            }
        }
    }
    let relationships: Vec<Value> = (ws.model.connections.iter())
        .filter(|c| written.contains(c.from.as_str()) && written.contains(c.to.as_str()))
        .map(|c| {
            let mut said = serde_json::to_value(&**c).expect("it is JSON");
            if let Some(said) = said.as_object_mut() {
                said.shift_remove("id");
                said.shift_remove("sources");
            }
            said
        })
        .collect();
    Some(json!({
        "level": "context",
        "title": diagram_title(ws, view),
        "notation": "umlState",
        "elements": elements,
        "relationships": relationships,
    }))
}
