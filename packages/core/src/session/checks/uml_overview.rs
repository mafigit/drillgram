//! The hints of an interaction overview (J116, `uml/overviewHints.ts`): what its nodes stand for,
//! and how its flows go through its control nodes, which are an activity's (J106) too.

use super::parts::{Hint, Layer, Line, says, text};
use super::uml::called;

/// The rules, in the reference's order.
pub(super) fn check(uml: &Layer) -> Vec<Hint> {
    let mut hints = interaction_node(uml);
    hints.extend(control_node_flows(uml));
    hints.extend(decision_guards(uml));
    hints
}

/// A node of an interaction overview that names no interaction, or one the workspace does not have.
fn interaction_node(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &uml.objects {
        if !matches!(o.metaclass, "InteractionUse" | "Interaction") {
            continue;
        }
        let hint = |said: &str| {
            let said = format!("{} names {said}", called(o));
            Hint::on_box("uml.interaction-node", o.id(), said)
        };
        let there = uml.ws.interactions.as_ref();
        match text(o.data, "interaction") {
            None => hints.push(hint("no interaction yet: UML's node of an interaction overview stands for an interaction; opening it makes one").info()),
            Some(id) if there.is_some_and(|all| all.contains_key(id)) => {}
            Some(_) => hints.push(hint("an interaction the workspace does not have: UML's node of an interaction overview stands for an interaction; opening it makes a new one")),
        }
    }
    hints
}

fn is_activity_edge(l: &&Line) -> bool {
    matches!(l.metaclass, "ControlFlow" | "ObjectFlow")
}

/// Flows where a control node takes none, or more than one.
fn control_node_flows(uml: &Layer) -> Vec<Hint> {
    let edges: Vec<&Line> = uml.lines.iter().filter(is_activity_edge).collect();
    let mut hints = Vec::new();
    for o in &uml.objects {
        let into = edges.iter().filter(|l| l.to.id() == o.id()).count();
        let out_of = edges.iter().filter(|l| l.from.id() == o.id()).count();
        let (count, most, way, why) = match o.metaclass {
            "InitialNode" => (
                into,
                0,
                "coming in",
                "UML's initial node starts flows and takes none",
            ),
            "ActivityFinalNode" | "FlowFinalNode" => (
                out_of,
                0,
                "going out",
                "UML's final node ends flows and starts none",
            ),
            "ForkNode" => (
                into,
                1,
                "coming in",
                "UML's fork takes one flow in and splits it; a join or a merge takes several",
            ),
            "JoinNode" => (
                out_of,
                1,
                "going out",
                "UML's join gives one flow out; a fork splits it",
            ),
            "MergeNode" => (
                out_of,
                1,
                "going out",
                "UML's merge gives one flow out; a decision chooses between several",
            ),
            _ => continue,
        };
        if count > most {
            let flows = match count {
                1 => "a flow".to_string(),
                _ => format!("{count} flows"),
            };
            let said = format!("{} has {flows} {way}: {why}", called(o));
            hints.push(Hint::on_box("uml.control-node-flows", o.id(), said));
        }
    }
    hints
}

/// A decision with more than one flow out without a guard.
fn decision_guards(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in uml.objects.iter().filter(|o| o.metaclass == "DecisionNode") {
        let edges = uml.lines.iter().filter(is_activity_edge);
        let unguarded = edges
            .filter(|l| l.from.id() == o.id() && !says(l.data, "guard"))
            .count();
        if unguarded >= 2 {
            let said = format!(
                "{} has {unguarded} flows going out without a guard: UML then takes any of them; give each a guard, one of them else",
                called(o)
            );
            hints.push(Hint::on_box("uml.decision-guards", o.id(), said).info());
        }
    }
    hints
}
