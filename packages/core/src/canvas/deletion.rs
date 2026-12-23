//! What Delete does with cards (apps/web `components/canvas/deletion.ts`): at once, after a question
//! that says what goes with them, or an offer to leave them off the view instead. What goes with
//! them is counted from the delete itself (`deletionImpact` of the model's `usages.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::boxes::{can_leave_off, find_view, is_placed, object, remove_cards};
use crate::event::Applied;
use crate::model::Workspace;
use crate::opened::holds;

/// What a delete takes with it besides the cards it was asked for.
struct Impact {
    /// The names of the boxes asked for that are deleted from the model.
    deleted: Vec<String>,
    /// The other boxes deleted with them, counted by kind.
    parts: HashMap<String, usize>,
    /// Diagrams deleted with them, flows aside; flows, with how many steps each had.
    diagrams: usize,
    flows: Vec<(String, usize)>,
    connections: usize,
    /// Steps of flows deleted, on the flows that stay.
    steps: usize,
    /// Other views that lose a card, and stay.
    views: usize,
}

/// `deletionImpact`.
fn impact_of(ws: &Workspace, view_id: &str, ids: &[String]) -> Applied<Impact> {
    let after = remove_cards(ws, view_id, ids)?;
    let left: HashSet<&str> = after.model.objects.iter().map(|o| o.id.as_str()).collect();
    let mut impact = Impact {
        deleted: Vec::new(),
        parts: HashMap::new(),
        diagrams: 0,
        flows: Vec::new(),
        connections: ws
            .model
            .connections
            .len()
            .saturating_sub(after.model.connections.len()),
        steps: 0,
        views: 0,
    };
    let gone = |o: &&crate::model::ModelObject| !left.contains(o.id.as_str());
    for object in ws.model.objects.iter().map(|o| &**o).filter(gone) {
        if ids.contains(&object.id) {
            impact.deleted.push(object.name.clone());
        } else {
            *impact.parts.entry(object.kind.clone()).or_default() += 1;
        }
    }
    for view in &ws.views {
        let steps = view.flow.as_ref().map_or(0, |flow| flow.steps.len());
        let Some(now) = find_view(&after, &view.id) else {
            match &view.flow {
                Some(_) => {
                    let name = view.name.as_ref().unwrap_or(&view.id);
                    impact.flows.push((name.clone(), steps));
                }
                None => impact.diagrams += 1,
            }
            continue;
        };
        let kept = now.flow.as_ref().map_or(0, |flow| flow.steps.len());
        impact.steps += steps.saturating_sub(kept);
        if view.id != view_id && view.positions.keys().any(|id| !is_placed(now, id)) {
            impact.views += 1;
        }
    }
    Ok(impact)
}

fn counted(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The words for boxes of a kind, one and many.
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
        [before @ .., last] => format!("{} and {last}", before.join(", ")),
    }
}

/// `impactText`: a delete's impact in words, for `cards` cards; none when it takes nothing with it.
fn impact_text(impact: &Impact, cards: usize) -> Option<String> {
    let parts: Vec<String> = KIND_WORDS
        .iter()
        .filter_map(|(kind, one, many)| Some(counted(*impact.parts.get(*kind)?, one, many)))
        .collect();
    let mut deletes = Vec::new();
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
    for (name, steps) in &impact.flows {
        let had = if *steps > 0 {
            format!(" ({})", counted(*steps, "step", "steps"))
        } else {
            String::new()
        };
        deletes.push(format!("the flow \"{name}\"{had}"));
    }
    // What goes with the boxes themselves: then they are named first, as the rest is theirs.
    let whole = !deletes.is_empty();
    if whole {
        let named = match impact.deleted.as_slice() {
            [one] => one.clone(),
            all => counted(all.len(), "box", "boxes"),
        };
        deletes.insert(0, named);
    }
    if impact.connections > 0 {
        deletes.push(counted(impact.connections, "connection", "connections"));
    }
    if impact.steps > 0 {
        deletes.push(counted(impact.steps, "flow step", "flow steps"));
    }
    let them = if whole || cards != 1 { "them" } else { "it" };
    let off = (impact.views > 0).then(|| counted(impact.views, "view", "views"));
    match (deletes.is_empty(), off) {
        (true, None) => None,
        (true, Some(off)) => Some(format!("Takes {them} off {off}.")),
        (false, None) => Some(format!("Deletes {}.", listed(&deletes))),
        (false, Some(off)) => Some(format!(
            "Deletes {}, and takes {them} off {off}.",
            listed(&deletes)
        )),
    }
}

fn name_of<'a>(ws: &'a Workspace, id: &'a str) -> &'a str {
    object(ws, id).map_or(id, |object| &object.name)
}

/// `removalOf`: a box used elsewhere (on another view, in a flow) is not deleted at once: the delete
/// says first what goes with it (J88).
pub(crate) fn removal_of(ws: &Workspace, view_id: &str, cards: &[String]) -> Applied<Value> {
    let impact = impact_of(ws, view_id, cards)?;
    let text = impact_text(&impact, cards.len()).filter(|_| impact.views > 0 || impact.steps > 0);
    let Some(text) = text else {
        return Ok(json!({ "do": "remove", "cards": cards }));
    };
    let title = match cards {
        [one] => format!("Delete \"{}\"?", name_of(ws, one)),
        all => format!("Delete {} cards?", all.len()),
    };
    Ok(json!({ "do": "ask", "cards": cards, "title": title, "text": text }))
}

/// `deletionOf`: inside a box a card from outside its frame is not deleted there: Delete offers to
/// leave it off this view (J94), as a neighbour on a System Context view (J95). Parts selected with
/// it are deleted after.
pub(crate) fn deletion_of(ws: &Workspace, view_id: &str, cards: &[String]) -> Applied<Value> {
    let view = find_view(ws, view_id).filter(|view| view.scope.is_some() || view.context.is_some());
    let mut off: Vec<&String> = Vec::new();
    if let Some(view) = view {
        for id in cards {
            if can_leave_off(ws, view, id)? && !holds(ws, view, id) {
                off.push(id);
            }
        }
    }
    let title = match off.as_slice() {
        [] => return removal_of(ws, view_id, cards),
        [one] => format!("Leave \"{}\" off this view?", name_of(ws, one)),
        all => format!("Leave {} cards off this view?", all.len()),
    };
    let rest: Vec<&String> = cards.iter().filter(|id| !off.contains(id)).collect();
    Ok(json!({ "do": "leaveOff", "cards": off, "rest": rest, "title": title }))
}

/// `deletionTitle`: what Delete deletes, in the title of its button: the selected cards, else the
/// chosen line, by its ends.
pub(crate) fn deletion_title(
    ws: &Workspace,
    cards: &[String],
    line: Option<(&str, &str)>,
) -> String {
    match (cards, line) {
        ([], None) => "Select the cards to delete first, or a line".to_string(),
        ([], Some((from, to))) => format!(
            "Delete the line \"{}\" to \"{}\"",
            name_of(ws, from),
            name_of(ws, to)
        ),
        ([one], _) => format!("Delete \"{}\"", name_of(ws, one)),
        (all, _) => format!("Delete {} cards", all.len()),
    }
}
