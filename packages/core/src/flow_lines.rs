//! The lines a flow draws (J13, `flowLines` in `diagram/workspace.ts`): one per pair of cards and
//! way round, in the order of their first step, each listing its steps by number; a communication
//! diagram (J112) draws its interaction's links so (`communication.rs`).

use indexmap::IndexMap;

use crate::boxes::{find_view, step_ends};
use crate::communication::{
    LinkedMessage, communication_label, communication_lines, is_communication_view,
};
use crate::event::truthy;
use crate::js;
use crate::model::{FlowStep, Point, View, Workspace};

/// `flowStyle`: the style a flow is drawn in (J97), collaboration unless it says sequence; none for
/// a view that is no flow.
pub fn flow_style(view: Option<&View>) -> Option<&str> {
    let flow = view?.flow.as_ref()?;
    Some(flow.style.as_deref().unwrap_or("collaboration"))
}

/// A step with its number on its flow (1 the first).
#[derive(Clone, Debug)]
pub struct NumberedStep<'w> {
    pub number: usize,
    pub step: &'w FlowStep,
}

/// `stepLabel`: what a step says on its line, "1. Submits the cart [HTTPS]".
pub fn step_label(numbered: &NumberedStep) -> String {
    let technology = match numbered.step.technology.as_deref() {
        Some(technology) if !technology.is_empty() => format!(" [{technology}]"),
        _ => String::new(),
    };
    format!(
        "{}. {}{technology}",
        js::number_string(numbered.number as f64),
        numbered.step.text
    )
}

/// A line of a flow (`FlowLine`): between two cards, one way round, with the steps along it, or
/// on a communication diagram the messages; its label lists them.
#[derive(Clone, Debug)]
pub struct FlowLine<'w> {
    pub from: String,
    pub to: String,
    pub steps: Vec<NumberedStep<'w>>,
    pub messages: Option<Vec<LinkedMessage<'w>>>,
    pub label: String,
}

/// `flowLines`: the lines a flow draws, or a communication diagram's links.
pub fn flow_lines<'w>(ws: &'w Workspace, view_id: &str) -> Vec<FlowLine<'w>> {
    let view = find_view(ws, view_id);
    if let Some(view) = view.filter(|v| is_communication_view(Some(v))) {
        let interaction = view
            .interaction
            .as_ref()
            .and_then(|id| ws.interactions.as_ref()?.get(id));
        if !truthy(interaction) {
            return Vec::new();
        }
        let interaction = interaction.expect("a truthy interaction is there");
        return communication_lines(interaction, view)
            .into_iter()
            .map(|line| {
                let label =
                    communication_label(&line, Point { x: 0.0, y: 0.0 }, Point { x: 1.0, y: 0.0 });
                FlowLine {
                    from: line.from,
                    to: line.to,
                    steps: Vec::new(),
                    messages: Some(line.messages),
                    label,
                }
            })
            .collect();
    }
    let Some(flow) = view.and_then(|v| v.flow.as_ref()) else {
        return Vec::new();
    };
    let mut lines: IndexMap<String, FlowLine<'w>> = IndexMap::new();
    for (i, step) in flow.steps.iter().enumerate() {
        let Some((from, to)) = step_ends(ws, step) else {
            continue;
        };
        let line = lines
            .entry(format!("{from} {to}"))
            .or_insert_with(|| FlowLine {
                from,
                to,
                steps: Vec::new(),
                messages: None,
                label: String::new(),
            });
        line.steps.push(NumberedStep {
            number: i + 1,
            step,
        });
    }
    lines
        .into_values()
        .map(|mut line| {
            line.label = line
                .steps
                .iter()
                .map(step_label)
                .collect::<Vec<_>>()
                .join(" / ");
            line
        })
        .collect()
}
