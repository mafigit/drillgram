//! C4's rules as hints (`diagram/c4Hints.ts`): what c4model.com asks of every diagram, said of the
//! boxes of C4's library on views drawn in C4.

use std::collections::{HashMap, HashSet};

use super::parts::{Hint, keys_in_order};
use crate::boxes::{is_deployment_node, is_infrastructure_node};
use crate::js;
use crate::model::{Connection, ModelObject, View, Workspace};
use crate::scene::frames::kind_label;
use crate::sysml_layout::view_title;

/// `C4_KINDS`: the kinds of the C4 library.
pub(super) fn is_c4(object: &ModelObject) -> bool {
    matches!(
        object.kind.as_str(),
        "person"
            | "softwareSystem"
            | "container"
            | "component"
            | "infrastructureNode"
            | "deploymentNode"
    )
}

/// `shownInC4`: the boxes on a view drawn in C4, its own notation or one taken on.
pub(super) fn shown_in_c4(ws: &Workspace) -> HashSet<&str> {
    ws.views
        .iter()
        .filter(|view| crate::sysml::nearest_notation(ws, view) == Some("c4"))
        .flat_map(|view| view.positions.keys().map(String::as_str))
        .collect()
}

fn blank(text: Option<&String>) -> bool {
    text.is_none_or(|text| js::trim(text).is_empty())
}

fn called(object: &ModelObject) -> String {
    let kind = kind_label(&object.kind).unwrap_or("undefined");
    format!("{kind} '{}'", object.name)
}

type ById<'w> = HashMap<&'w str, &'w ModelObject>;

/// `chain`: an object and the boxes it stands in, nearest first.
fn chain<'w>(objects: &ById<'w>, id: &str) -> Vec<&'w ModelObject> {
    let mut found: Vec<&ModelObject> = Vec::new();
    let mut at = objects.get(id).copied();
    while let Some(here) = at.filter(|here| !found.iter().any(|one| one.id == here.id)) {
        found.push(here);
        at = here.parent.as_deref().and_then(|p| objects.get(p).copied());
    }
    found
}

/// `isDeploymentView`: an added view, or the view inside a deployment or infrastructure node.
fn is_deployment_view(objects: &ById, view: &View) -> bool {
    if view.flow.is_some() {
        return false;
    }
    let scope = view.scope.as_deref().and_then(|s| objects.get(s).copied());
    view.name.is_some() || is_deployment_node(scope) || is_infrastructure_node(scope)
}

/// The rules, in the reference's order.
pub(super) fn check(ws: &Workspace) -> Vec<Hint> {
    let objects: ById = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let mut hints = Vec::new();
    hints.extend(relationship_label(ws, &objects));
    hints.extend(relationship_technology(ws, &objects));
    hints.extend(technology(ws));
    hints.extend(description(ws));
    hints.extend(deployment_only(ws, &objects));
    hints.extend(outside(ws, &objects));
    hints.extend(directly_connected(ws, &objects));
    hints
}

/// Each relationship between two boxes there are, with its ends.
fn ended<'w>(
    ws: &'w Workspace,
    objects: &ById<'w>,
) -> Vec<(&'w Connection, &'w ModelObject, &'w ModelObject)> {
    let ends = |c: &'w Connection| {
        let (from, to) = (objects.get(c.from.as_str())?, objects.get(c.to.as_str())?);
        Some((c, *from, *to))
    };
    ws.model
        .connections
        .iter()
        .map(|c| &**c)
        .filter_map(ends)
        .collect()
}

/// 1. Every relationship says what it is for.
fn relationship_label(ws: &Workspace, objects: &ById) -> Vec<Hint> {
    ended(ws, objects)
        .into_iter()
        .filter(|(c, from, to)| is_c4(from) && is_c4(to) && blank(c.label.as_ref()))
        .map(|(c, from, to)| {
            let said = format!(
                "Relationship '{}' to '{}' has no label: C4 asks every relationship to say what it is for",
                from.name, to.name
            );
            Hint::on_line("c4.relationship-label", &c.id, said).info()
        })
        .collect()
}

/// 2. A relationship between containers says its technology or protocol.
fn relationship_technology(ws: &Workspace, objects: &ById) -> Vec<Hint> {
    ended(ws, objects)
        .into_iter()
        .filter(|(c, from, to)| {
            from.kind == "container" && to.kind == "container" && blank(c.technology.as_ref())
        })
        .map(|(c, from, to)| {
            let said = format!(
                "Relationship '{}' to '{}' has no technology: C4 asks for the protocol between containers",
                from.name, to.name
            );
            Hint::on_line("c4.relationship-technology", &c.id, said).info()
        })
        .collect()
}

/// 3. Every container and component says its technology.
fn technology(ws: &Workspace) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &ws.model.objects {
        if matches!(o.kind.as_str(), "container" | "component") && blank(o.technology.as_ref()) {
            let said = format!(
                "{} has no technology: C4 asks for one on every {}",
                called(o),
                o.kind
            );
            hints.push(Hint::on_box("c4.technology", &o.id, said).info());
        }
    }
    hints
}

/// 4. Every element has a short description.
fn description(ws: &Workspace) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &ws.model.objects {
        if is_c4(o) && blank(o.description.as_ref()) {
            let said = format!(
                "{} has no description: C4 asks every element for a short one",
                called(o)
            );
            hints.push(Hint::on_box("c4.description", &o.id, said).info());
        }
    }
    hints
}

/// 5. Infrastructure and deployment nodes stand on deployment views only.
fn deployment_only(ws: &Workspace, objects: &ById) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &ws.model.objects {
        if !is_infrastructure_node(Some(o)) && !is_deployment_node(Some(o)) {
            continue;
        }
        for view in &ws.views {
            if view.positions.contains_key(&o.id) && !is_deployment_view(objects, view) {
                let said = format!(
                    "{} stands on '{}', which is no deployment view: C4 draws it on deployment diagrams only",
                    called(o),
                    view_title(ws, view)
                );
                hints.push(Hint::on_box("c4.deployment-only", &o.id, said).at(&view.id));
            }
        }
    }
    hints
}

/// 6. A container is a part of a software system, a component a part of a container.
fn outside(ws: &Workspace, objects: &ById) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &ws.model.objects {
        let (holder, of) = match o.kind.as_str() {
            "container" => ("softwareSystem", "Software System"),
            "component" => ("container", "Container"),
            _ => continue,
        };
        if !chain(objects, &o.id)[1..].iter().any(|a| a.kind == holder) {
            let said = format!(
                "{} stands in no {of}: C4 makes every {} a part of one",
                called(o),
                o.kind
            );
            hints.push(Hint::on_box("c4.outside", &o.id, said));
        }
    }
    hints
}

/// 7. A person or software system on a Container or Component diagram (the first view inside a
///    software system or a container) is connected to something on it: a card there, a part of the
///    opened box, or the box itself.
fn directly_connected(ws: &Workspace, objects: &ById) -> Vec<Hint> {
    let mut hints = Vec::new();
    for view in &ws.views {
        let scope = view.scope.as_deref().and_then(|s| objects.get(s));
        let Some(scope) = scope.filter(|_| view.name.is_none() && view.flow.is_none()) else {
            continue;
        };
        let diagram = match scope.kind.as_str() {
            "softwareSystem" => "Container",
            "container" => "Component",
            _ => continue,
        };
        // Where an end of a connection stands on this view: its card, the frame, or nowhere.
        let at = |id: &str| {
            let around = chain(objects, id).into_iter();
            around
                .map(|o| o.id.as_str())
                .find(|id| *id == scope.id || view.positions.contains_key(*id))
        };
        let ends: Vec<_> = ws
            .model
            .connections
            .iter()
            .map(|c| (at(&c.from), at(&c.to)))
            .collect();
        for id in keys_in_order(&view.positions) {
            let card = objects.get(id);
            let Some(card) =
                card.filter(|card| matches!(card.kind.as_str(), "person" | "softwareSystem"))
            else {
                continue;
            };
            let connected = ends.iter().any(|(from, to)| {
                from.is_some()
                    && to.is_some()
                    && from != to
                    && (*from == Some(id) || *to == Some(id))
            });
            if connected || chain(objects, id).iter().any(|o| o.id == scope.id) {
                continue;
            }
            let said = format!(
                "{} is connected to nothing on '{}': a {diagram} diagram shows only the people and software systems directly connected to it",
                called(card),
                view_title(ws, view)
            );
            hints.push(Hint::on_box("c4.directly-connected", id, said).at(&view.id));
        }
    }
    hints
}
