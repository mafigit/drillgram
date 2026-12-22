//! What a native editor asks around editing a box (#105): which details a kind takes
//! (`kindDetails`, workspace.ts, what the web's form shows), what "Delete" on cards of a view takes
//! with it (`deletionImpact`, usages.ts: the delete itself, counted) and that in words
//! (`impactText`). `js/__tests__/deleting.spec.ts` holds them to the reference.

use crate::boxes::{ELEMENT_KINDS, can_be_external, can_have_shape, find_view, has_technology};
use crate::event::Applied;
use crate::model::Workspace;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashSet;

/// Which details a box of a kind takes beside its name and description.
#[derive(Debug, PartialEq, Serialize)]
pub struct KindDetails {
    pub technology: bool,
    pub language: bool,
    pub instances: bool,
    pub external: bool,
    pub shape: bool,
}

/// `kindDetails`.
pub fn kind_details(kind: &str) -> KindDetails {
    KindDetails {
        technology: has_technology(kind) && kind != "code",
        language: kind == "code",
        instances: kind == "deploymentNode",
        external: can_be_external(kind),
        shape: can_have_shape(kind),
    }
}

/// What a delete takes with it besides the cards it was asked for (`DeletionImpact`).
#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Impact {
    pub deleted: Vec<String>,
    pub parts: IndexMap<String, u64>,
    pub diagrams: u64,
    pub flows: Vec<FlowGone>,
    pub connections: u64,
    pub steps: i64,
    pub views: u64,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub struct FlowGone {
    pub name: String,
    pub steps: u64,
}

/// `deletionImpact`: the delete itself (`removeCards`), counted.
pub fn deletion_impact(ws: &Workspace, view_id: &str, ids: &[String]) -> Applied<Impact> {
    let after = crate::boxes::remove_cards(ws, view_id, ids)?;
    let left: HashSet<&str> = after.model.objects.iter().map(|o| o.id.as_str()).collect();
    let asked: HashSet<&str> = ids.iter().map(String::as_str).collect();
    let mut impact = Impact::default();
    for object in &ws.model.objects {
        if left.contains(object.id.as_str()) {
            continue;
        }
        if asked.contains(object.id.as_str()) {
            impact.deleted.push(object.name.clone());
        } else {
            *impact.parts.entry(object.kind.clone()).or_insert(0) += 1;
        }
    }
    for view in &ws.views {
        let Some(now) = find_view(&after, &view.id) else {
            match &view.flow {
                Some(flow) => impact.flows.push(FlowGone {
                    name: view.name.clone().unwrap_or_else(|| view.id.clone()),
                    steps: flow.steps.len() as u64,
                }),
                None => impact.diagrams += 1,
            }
            continue;
        };
        let steps =
            |flow: &Option<crate::model::Flow>| flow.as_ref().map_or(0, |f| f.steps.len() as i64);
        impact.steps += steps(&view.flow) - steps(&now.flow);
        if view.id != view_id
            && view
                .positions
                .keys()
                .any(|id| !now.positions.contains_key(id))
        {
            impact.views += 1;
        }
    }
    impact.connections = (ws.model.connections.len() - after.model.connections.len()) as u64;
    Ok(impact)
}

fn counted(n: u64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The words for boxes of a kind, one and many, in the order they are said.
const KIND_WORDS: [(&str, &str, &str); 8] = [
    ("box", "box", "boxes"),
    ("person", "person", "people"),
    ("softwareSystem", "software system", "software systems"),
    ("container", "container", "containers"),
    ("component", "component", "components"),
    ("code", "code element", "code elements"),
    (
        "infrastructureNode",
        "infrastructure node",
        "infrastructure nodes",
    ),
    ("deploymentNode", "deployment node", "deployment nodes"),
];

/// "a, b and c".
fn listed(items: &[String]) -> String {
    match items {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `impactText`: a delete's impact in words, for `cards` cards; none when it takes nothing with it.
pub fn impact_text(impact: &Impact, cards: usize) -> Option<String> {
    let parts: Vec<String> = KIND_WORDS
        .iter()
        .filter_map(|(kind, one, many)| {
            let n = impact.parts.get(*kind).copied().unwrap_or(0);
            (n > 0).then(|| counted(n, one, many))
        })
        .collect();
    let mut deletes: Vec<String> = Vec::new();
    if !parts.is_empty() {
        let whose = if impact.deleted.len() == 1 {
            "its"
        } else {
            "their"
        };
        deletes.push(format!("{whose} {}", listed(&parts)));
    }
    if impact.diagrams > 0 {
        deletes.push(counted(impact.diagrams, "diagram", "diagrams"));
    }
    for flow in &impact.flows {
        let steps = if flow.steps > 0 {
            format!(" ({})", counted(flow.steps, "step", "steps"))
        } else {
            String::new()
        };
        deletes.push(format!("the flow \"{}\"{steps}", flow.name));
    }
    // What goes with the boxes themselves: then they are named first, as the rest is theirs.
    let whole = !deletes.is_empty();
    if whole {
        let named = match impact.deleted.as_slice() {
            [one] => one.clone(),
            all => counted(all.len() as u64, "box", "boxes"),
        };
        deletes.insert(0, named);
    }
    if impact.connections > 0 {
        deletes.push(counted(impact.connections, "connection", "connections"));
    }
    if impact.steps > 0 {
        deletes.push(format!(
            "{} {}",
            impact.steps,
            if impact.steps == 1 {
                "flow step"
            } else {
                "flow steps"
            }
        ));
    }
    let them = if whole || cards != 1 { "them" } else { "it" };
    let off = (impact.views > 0).then(|| {
        format!(
            "takes {them} off {}",
            counted(impact.views, "view", "views")
        )
    });
    let said = match (deletes.is_empty(), off) {
        (true, None) => return None,
        (false, off) => format!(
            "Deletes {}{}",
            listed(&deletes),
            off.map_or_else(String::new, |off| format!(", and {off}"))
        ),
        (true, Some(off)) => {
            let mut letters = off.chars();
            let first = letters.next().map(|c| c.to_uppercase().to_string());
            format!("{}{}", first.unwrap_or_default(), letters.as_str())
        }
    };
    Some(format!("{said}."))
}

#[derive(Deserialize)]
struct KindAsked {
    kind: String,
}

/// `{kind}` → `{technology, language, instances, external, shape}`, or `{refused}` for no kind.
pub fn kind_details_json(input: &str) -> String {
    match serde_json::from_str::<KindAsked>(input) {
        Ok(KindAsked { kind }) if ELEMENT_KINDS.contains(&kind.as_str()) => {
            serde_json::to_string(&kind_details(&kind)).expect("details are JSON")
        }
        Ok(KindAsked { kind }) => {
            json!({ "refused": format!("{kind} is no kind of box") }).to_string()
        }
        Err(error) => json!({ "error": format!("the request is no kind: {error}") }).to_string(),
    }
}

#[derive(Deserialize)]
struct DeletingAsked {
    workspace: Workspace,
    view: String,
    objects: Vec<String>,
}

/// `{workspace, view, objects}` → `{impact, text?}`: what "Delete" on those cards of the view takes
/// with it and its words; `{unported}` where the core does not take the cards off as the reference.
pub fn deletion_impact_json(input: &str) -> String {
    let asked: DeletingAsked = match serde_json::from_str(input) {
        Ok(asked) => asked,
        Err(error) => {
            return json!({ "error": format!("the request is no workspace, view and cards: {error}") })
                .to_string();
        }
    };
    match deletion_impact(&asked.workspace, &asked.view, &asked.objects) {
        Ok(impact) => {
            let text = impact_text(&impact, asked.objects.len());
            let mut answer = json!({ "impact": impact });
            if let Some(text) = text {
                answer["text"] = json!(text);
            }
            answer.to_string()
        }
        Err(crate::event::NotApplied::Unported(why) | crate::event::NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

#[derive(Deserialize)]
struct TextAsked {
    impact: Impact,
    cards: usize,
}

/// `{impact, cards}` → the words, or null where it takes nothing with it.
pub fn impact_text_json(input: &str) -> String {
    match serde_json::from_str::<TextAsked>(input) {
        Ok(asked) => json!(impact_text(&asked.impact, asked.cards)).to_string(),
        Err(error) => json!({ "error": format!("the request is no impact: {error}") }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_the_words_of_the_reference() {
        let none = Impact {
            deleted: vec!["API".into()],
            ..Impact::default()
        };
        assert_eq!(impact_text(&none, 1), None);
        let off = Impact {
            views: 1,
            ..Impact::default()
        };
        assert_eq!(
            impact_text(&off, 1).as_deref(),
            Some("Takes it off 1 view.")
        );
        let many = Impact {
            deleted: vec!["A".into(), "B".into()],
            parts: IndexMap::from([("container".into(), 2), ("person".into(), 1)]),
            connections: 4,
            ..Impact::default()
        };
        assert_eq!(
            impact_text(&many, 2).as_deref(),
            Some("Deletes 2 boxes, their 1 person and 2 containers and 4 connections.")
        );
    }

    #[test]
    fn says_which_details_a_kind_takes() {
        assert!(kind_details("deploymentNode").instances);
        assert!(!kind_details("code").technology && kind_details("code").language);
        assert!(kind_details_json(r#"{"kind":"dragon"}"#).contains("refused"));
    }
}
