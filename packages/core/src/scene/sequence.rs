//! A flow drawn as a sequence diagram (J97, `sequenceOfView` of apps/web `scene/layouts.ts`, laid
//! out by `sequenceLayout.ts`): the participants left to right at the top, a lifeline down from
//! each, the steps top to bottom as arrows from lifeline to lifeline, each with its label over it.
//! The flow as a sequence is the model's `flowSequence` (`diagram/sequence.ts`).

use std::collections::HashMap;

use indexmap::IndexSet;

use crate::boxes::{card_size, is_sticky_note, step_ends};
use crate::flow_lines::{NumberedStep, flow_style, step_label};
use crate::frames::Rect;
use crate::model::{Size, View, Workspace};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds};

use super::frames::LabelSize;
use super::geometry::{js_max, js_min};

/// A step of the flow as a message (`FlowSequence.messages`).
pub(crate) struct Told {
    /// The step it tells.
    step: String,
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) label: String,
    pub(crate) reply: bool,
}

/// `flowSequence`: the steps that can be told, numbered as the canvas numbers them, and the cards
/// in the order they first take part, then the others; sticky notes take no part.
pub(crate) fn flow_sequence(ws: &Workspace, view: &View) -> Option<(Vec<String>, Vec<Told>)> {
    let flow = view.flow.as_ref()?;
    let messages: Vec<Told> = flow
        .steps
        .iter()
        .enumerate()
        .filter_map(|(i, step)| {
            let (from, to) = step_ends(ws, step)?;
            let label = step_label(&NumberedStep {
                number: i + 1,
                step,
            });
            Some(Told {
                step: step.id.clone(),
                from,
                to,
                label,
                reply: step.reverse == Some(true),
            })
        })
        .collect();
    let objects: HashMap<&str, &crate::model::ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let taking = messages.iter().flat_map(|m| [m.from.clone(), m.to.clone()]);
    let cards = view
        .positions
        .keys()
        .filter(|id| !is_sticky_note(objects.get(id.as_str()).copied()))
        .cloned();
    let order: IndexSet<String> = taking.chain(cards).collect();
    let participants = order
        .into_iter()
        .filter(|id| objects.contains_key(id.as_str()))
        .collect();
    Some((participants, messages))
}

/// A step's arrow (`SequenceMessage`): its height, its ends on the lifelines, its label's box.
#[derive(Clone, Debug)]
pub struct SequenceMessage {
    /// The step of the flow, and the participants it runs between.
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: String,
    pub reply: bool,
    pub y: f64,
    pub x1: f64,
    pub x2: f64,
    pub label_box: Rect,
}

/// A lifeline down from a participant's card.
#[derive(Clone, Debug)]
pub struct Lifeline {
    /// The participant.
    pub id: String,
    pub x: f64,
    pub top: f64,
    pub bottom: f64,
}

/// `SequenceLayout`: where each card stands, the lifelines, the steps and the frame of the flow's
/// box around the participants inside it.
#[derive(Clone, Debug)]
pub struct SequenceLayout {
    pub cards: indexmap::IndexMap<String, Rect>,
    pub lifelines: Vec<Lifeline>,
    pub messages: Vec<SequenceMessage>,
    pub boundary: Option<Rect>,
}

/// Room between two cards; between the label of a step and the ends of its arrow; under a card
/// before the first step.
const GAP: f64 = 80.0;
const LABEL_ROOM: f64 = 16.0;
const FIRST: f64 = 28.0;
/// Between the label and its arrow, and from one step to the next.
const OVER: f64 = 4.0;
const BETWEEN: f64 = 20.0;
/// The lifelines reach this far past the last step.
const TAIL: f64 = 32.0;

struct Participant {
    id: String,
    size: Size,
    inside: bool,
}

/// `sequenceOfView`: the flow `view` as a sequence diagram; none unless it is drawn as one.
pub fn sequence_of_view(
    ws: &Workspace,
    view: &View,
    label_size: LabelSize<'_>,
) -> Option<SequenceLayout> {
    if flow_style(Some(view)) != Some("sequence") {
        return None;
    }
    let (participants, messages) = flow_sequence(ws, view)?;
    let scoped = view.scope.is_some();
    let participants = participants
        .into_iter()
        .map(|id| Participant {
            size: card_size(view, &id),
            inside: scoped && holds(ws, view, &id),
            id,
        })
        .collect();
    Some(sequence_layout(participants, messages, label_size))
}

/// `sequenceLayout`: the participants left to right, their lifelines and the steps.
fn sequence_layout(
    participants: Vec<Participant>,
    messages: Vec<Told>,
    measure: LabelSize<'_>,
) -> SequenceLayout {
    // Those inside the flow's box stand together, where the first of them takes part: the
    // boundary is one frame around them.
    let first_inside = participants.iter().position(|p| p.inside);
    let (inside, outside): (Vec<Participant>, Vec<Participant>) =
        participants.into_iter().partition(|p| p.inside);
    let before = first_inside.unwrap_or(outside.len());
    let mut ordered: Vec<Participant> = Vec::new();
    let mut outside = outside.into_iter();
    ordered.extend(outside.by_ref().take(before));
    ordered.extend(inside);
    ordered.extend(outside);
    let column: HashMap<&str, usize> = ordered
        .iter()
        .enumerate()
        .map(|(i, p)| (p.id.as_str(), i))
        .collect();

    // The middles of the columns: the cards GAP apart, and where the boundary's edge runs
    // between two of them, its room too.
    let mut middle: Vec<f64> = Vec::with_capacity(ordered.len());
    for (i, p) in ordered.iter().enumerate() {
        if i == 0 {
            middle.push(p.size.width / 2.0);
            continue;
        }
        let last = &ordered[i - 1];
        let gap = GAP
            + if last.inside != p.inside {
                FRAME_SIDE
            } else {
                0.0
            };
        middle.push(middle[i - 1] + last.size.width / 2.0 + gap + p.size.width / 2.0);
    }
    let labels: Vec<Size> = messages.iter().map(|m| measure(&m.label)).collect();
    // Each step's label fits between the ends of its arrow: the columns right of a step that is
    // too short move right. A later move only widens what was wide enough already.
    for (i, m) in messages.iter().enumerate() {
        let (Some(&a), Some(&b)) = (column.get(m.from.as_str()), column.get(m.to.as_str())) else {
            continue;
        };
        if a == b {
            continue;
        }
        let (lo, hi) = if a < b { (a, b) } else { (b, a) };
        let short = labels[i].width + 2.0 * LABEL_ROOM - (middle[hi] - middle[lo]);
        if short > 0.0 {
            for m in &mut middle[hi..] {
                *m += short;
            }
        }
    }

    let cards = ordered
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let at = Rect {
                x: middle[i] - p.size.width / 2.0,
                y: 0.0,
                width: p.size.width,
                height: p.size.height,
            };
            (p.id.clone(), at)
        })
        .collect::<indexmap::IndexMap<_, _>>();
    let bottom = ordered
        .iter()
        .fold(0.0, |most, p| js_max(most, p.size.height));

    let mut laid = Vec::new();
    let mut y = bottom + FIRST;
    for (i, m) in messages.into_iter().enumerate() {
        let (Some(&a), Some(&b)) = (column.get(m.from.as_str()), column.get(m.to.as_str())) else {
            continue;
        };
        let size = labels[i];
        y += size.height + OVER;
        let (x1, x2) = (middle[a], middle[b]);
        laid.push(SequenceMessage {
            id: m.step,
            from: m.from,
            to: m.to,
            label: m.label,
            reply: m.reply,
            y,
            x1,
            x2,
            label_box: Rect {
                x: (x1 + x2) / 2.0 - size.width / 2.0,
                y: y - OVER - size.height,
                width: size.width,
                height: size.height,
            },
        });
        y += BETWEEN;
    }
    let end = laid
        .last()
        .map_or(bottom + FIRST + TAIL, |last| last.y + TAIL);
    let lifelines = ordered
        .iter()
        .enumerate()
        .map(|(i, p)| Lifeline {
            id: p.id.clone(),
            x: middle[i],
            top: p.size.height,
            bottom: end,
        })
        .collect();

    let framed: Vec<&Participant> = ordered.iter().filter(|p| p.inside).collect();
    let boundary = (!framed.is_empty()).then(|| {
        let left = framed
            .iter()
            .map(|p| cards[&p.id].x)
            .fold(f64::INFINITY, js_min)
            - FRAME_SIDE;
        let right = framed
            .iter()
            .map(|p| cards[&p.id].x + p.size.width)
            .fold(f64::NEG_INFINITY, js_max)
            + FRAME_SIDE;
        Rect {
            x: left,
            y: -FRAME_TOP,
            width: right - left,
            height: end + FRAME_BOTTOM + FRAME_TOP,
        }
    });
    SequenceLayout {
        cards,
        lifelines,
        messages: laid,
        boundary,
    }
}
