//! A UML sequence diagram (J107) and SysML's sequence view (SysML 7/10), laid out as apps/web's
//! scene lays them out: `interactionLaidOf` and `interactionEventsOf` of `scene/layouts.ts`, the
//! model's `interactionLayout` (`uml/interactionLayout.ts`): the heads of the lifelines side by
//! side at the top, each message a row top to bottom with its label over its arrow, a combined
//! fragment a box around its rows and the lifelines it covers, the activations a synchronous call
//! opens and its reply closes, a created head at its row, a destroyed lifeline ending in a cross;
//! and SysML's event occurrences on the lifelines (`sysmlEventMarks`, `sysmlLifelineEventsOf` of
//! `sysml/sequence.ts`). Pure: the sizes of the cards and a measure of the labels come in. The
//! interaction stays JSON (`interactions.rs`), read after `shaped`.

use std::collections::{HashMap, HashSet};

use indexmap::{IndexMap, IndexSet};
use serde::Serialize;
use serde_json::Value;

use crate::boxes::card_size;
use crate::event::{Applied, NotApplied};
use crate::interactions::{self, Fields};
use crate::model::{ModelObject, Size, View, Workspace};
use crate::shared::Shared;

use super::frames::LabelSize;
use super::geometry::js_max;

/// A box the layout puts something in (`InteractionBox`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct LaidBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl LaidBox {
    fn sized(x: f64, y: f64, size: Size) -> Self {
        LaidBox {
            x,
            y,
            width: size.width,
            height: size.height,
        }
    }
}

/// Which way a message's arrow runs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Direction {
    Left,
    Right,
    SelfMessage,
}

/// A message in its row (`LaidMessage`).
#[derive(Clone, Debug)]
pub struct LaidMessage {
    pub id: String,
    /// Its row, 1 the first.
    pub number: usize,
    pub kind: String,
    pub from: String,
    pub to: String,
    pub text: String,
    pub y: f64,
    pub x1: f64,
    pub x2: f64,
    pub direction: Direction,
    pub label_box: LaidBox,
}

/// An operand of a combined fragment: where it starts, its guard and its guard's box.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaidOperand {
    pub top: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard_box: Option<LaidBox>,
}

/// A combined fragment where it stands (`LaidFragment`), as the scene carries it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LaidFragment {
    pub id: Value,
    pub operator: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    pub depth: usize,
    #[serde(rename = "box")]
    pub at: LaidBox,
    pub operands: Vec<LaidOperand>,
}

/// An activation on a lifeline, as the scene carries it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Activation {
    pub lifeline: String,
    #[serde(rename = "box")]
    pub at: LaidBox,
}

/// The dashed line down from a head; `destroyed`: it ends in a cross.
#[derive(Clone, Debug)]
pub struct LaidLifeline {
    pub id: String,
    pub x: f64,
    pub top: f64,
    pub bottom: f64,
    pub destroyed: bool,
}

/// `InteractionLayout`: where each head stands, the lifelines, the messages, the activations and
/// the fragments, outer ones before those inside them.
#[derive(Clone, Debug)]
pub struct InteractionLayout {
    pub cards: IndexMap<String, LaidBox>,
    pub lifelines: Vec<LaidLifeline>,
    pub messages: Vec<LaidMessage>,
    pub activations: Vec<Activation>,
    pub fragments: Vec<LaidFragment>,
}

/// Between two heads; between a label and the ends of its arrow; under the heads before the first row.
const GAP: f64 = 80.0;
const LABEL_ROOM: f64 = 16.0;
const FIRST: f64 = 28.0;
/// Between a label and its arrow, and from one row to the next.
pub(crate) const OVER: f64 = 4.0;
const BETWEEN: f64 = 20.0;
/// The lifelines reach this far past the last row.
const TAIL: f64 = 32.0;
/// A message to itself (`SELF_MESSAGE`): how far out it goes, and how much lower it comes back.
pub(crate) const SELF_WIDTH: f64 = 36.0;
pub(crate) const SELF_HEIGHT: f64 = 14.0;
/// An activation's width, and how far a nested one stands to the right (`ACTIVATION_BAR`).
const BAR_WIDTH: f64 = 10.0;
const BAR_NEST: f64 = 6.0;
/// A combined fragment (`FRAGMENT`): its room beside its outer lifelines (less for each level
/// inside another), its header, a guard's line, under its last row, between operands.
const FRAGMENT_SIDE: f64 = 48.0;
const FRAGMENT_NEST: f64 = 10.0;
const FRAGMENT_HEADER: f64 = 24.0;
const FRAGMENT_GUARD: f64 = 18.0;
const FRAGMENT_BOTTOM: f64 = 10.0;
const FRAGMENT_BETWEEN: f64 = 8.0;
const FRAGMENT_LABEL: f64 = 64.0;
/// A `ref`'s height.
const REF: f64 = 36.0;

/// What a layout of an interaction is made from (`InteractionLayoutInput`): the lifelines whose
/// cards are on the view, left to right, each with its card's size, and the interaction.
pub struct LifelinesOn<'w> {
    pub lifelines: Vec<(String, Size)>,
    pub interaction: &'w Value,
}

/// `lifelinesOn`: the lifelines of the interaction the view shows whose cards are on it, when the
/// view draws it in `notation`. An interaction not shaped as the model writes one is not ported.
pub fn lifelines_on<'w>(
    ws: &'w Workspace,
    view: &View,
    notation: &str,
) -> Applied<Option<LifelinesOn<'w>>> {
    if crate::overview::interaction_notation(view) != Some(notation) {
        return Ok(None);
    }
    let Some(interaction) = interaction_of_view(ws, view)? else {
        return Ok(None);
    };
    let lifelines = interactions::lifelines_of(interaction)
        .iter()
        .filter_map(interactions::lifeline_object)
        .filter(|object| view.positions.contains_key(*object))
        .map(|object| (object.to_string(), card_size(view, object)))
        .collect();
    Ok(Some(LifelinesOn {
        lifelines,
        interaction,
    }))
}

/// `interactionOfView`: the interaction a view shows, shaped as the model writes one.
fn interaction_of_view<'w>(ws: &'w Workspace, view: &View) -> Applied<Option<&'w Value>> {
    let Some(id) = view.interaction.as_deref() else {
        return Ok(None);
    };
    let found = interactions::interaction_of(ws, id);
    if let Some(interaction) = found {
        interactions::shaped(interaction)?;
    }
    Ok(found)
}

/// `interactionLaidOf`: the sequence diagram the view is laid out; none unless it is drawn as one.
pub fn interaction_laid_of(
    ws: &Workspace,
    view: &View,
    measure: LabelSize<'_>,
) -> Applied<Option<InteractionLayout>> {
    match lifelines_on(ws, view, "umlSequence")? {
        None => Ok(None),
        Some(input) => interaction_layout(&input, measure).map(Some),
    }
}

/// A message as the layout reads it.
struct Said<'v> {
    id: &'v str,
    kind: &'v str,
    from: &'v str,
    to: &'v str,
    text: &'v str,
}

fn text_of<'v>(fields: &'v Fields, key: &str) -> &'v str {
    fields.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn said(message: &Fields) -> Said<'_> {
    Said {
        id: text_of(message, "id"),
        kind: text_of(message, "kind"),
        from: text_of(message, "from"),
        to: text_of(message, "to"),
        text: text_of(message, "text"),
    }
}

/// The fragments of an operand.
fn operand_fragments(operand: &Value) -> &[Value] {
    operand
        .get("fragments")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// A guard as the layout reads it: `operand.guard`, when it is a text that is not empty.
fn guard_of(operand: &Value) -> Option<&str> {
    operand
        .get("guard")
        .and_then(Value::as_str)
        .filter(|g| !g.is_empty())
}

/// The top, bottom and operands of a fragment: its sides come when the rows are known.
struct Span {
    top: f64,
    bottom: f64,
    depth: usize,
    operands: Vec<(f64, Option<String>)>,
}

/// What the walk down the tree of fragments keeps.
struct Walk<'a> {
    y: f64,
    labels: &'a HashMap<&'a str, Size>,
    size: &'a HashMap<&'a str, Size>,
    created_at: HashMap<String, f64>,
    laid: Vec<LaidMessage>,
    spans: IndexMap<String, Span>,
}

fn walk(items: &[Value], depth: usize, at: &mut Walk) {
    for item in items.iter().filter_map(Value::as_object) {
        if interactions::is_message(item) {
            let m = said(item);
            let label = at.labels[m.id];
            let created = if m.kind == "create" && m.from != m.to {
                at.size.get(m.to).copied()
            } else {
                None
            };
            at.y += js_max(
                label.height + OVER,
                created.map_or(0.0, |c| c.height / 2.0 + OVER),
            );
            if created.is_some() {
                at.created_at.insert(m.to.to_string(), at.y);
            }
            at.laid.push(LaidMessage {
                id: m.id.to_string(),
                number: at.laid.len() + 1,
                kind: m.kind.to_string(),
                from: m.from.to_string(),
                to: m.to.to_string(),
                text: m.text.to_string(),
                y: at.y,
                x1: 0.0,
                x2: 0.0,
                direction: Direction::Right,
                label_box: LaidBox::sized(0.0, at.y - OVER - label.height, label),
            });
            at.y += js_max(
                js_max(
                    BETWEEN,
                    if m.from == m.to {
                        SELF_HEIGHT + OVER
                    } else {
                        0.0
                    },
                ),
                created.map_or(0.0, |c| c.height / 2.0 + OVER),
            );
            continue;
        }
        let top = at.y;
        let mut operands = Vec::new();
        if item.get("operator").and_then(Value::as_str) == Some("ref") {
            at.y += REF;
        } else {
            at.y += FRAGMENT_HEADER;
            for (i, operand) in interactions::operands_of(item).iter().enumerate() {
                if i > 0 {
                    at.y += FRAGMENT_BETWEEN;
                }
                let guard = guard_of(operand);
                operands.push((
                    at.y - if i > 0 { FRAGMENT_BETWEEN / 2.0 } else { 0.0 },
                    guard.map(str::to_string),
                ));
                if guard.is_some() {
                    at.y += FRAGMENT_GUARD;
                }
                let inside = operand_fragments(operand);
                walk(inside, depth + 1, at);
                if inside.is_empty() {
                    at.y += BETWEEN;
                }
            }
            at.y += FRAGMENT_BOTTOM;
        }
        // A Map's `set`: a fragment of an id met before takes its place.
        at.spans.insert(
            text_of(item, "id").to_string(),
            Span {
                top,
                bottom: at.y,
                depth,
                operands,
            },
        );
        at.y += BETWEEN;
    }
}

/// A bar of an activation before it is a box.
struct Bar {
    lifeline: String,
    depth: usize,
    top: f64,
    bottom: f64,
}

/// `Math.max(...values)`: -Infinity for none, NaN where one is.
fn max_of(values: impl IntoIterator<Item = f64>) -> f64 {
    values.into_iter().fold(f64::NEG_INFINITY, js_max)
}

/// `coveredLifelines`: the lifelines a combined fragment covers: said, else those of its
/// messages, else every one; left to right.
fn covered_lifelines<'v>(interaction: &'v Value, fragment: &'v Fields) -> Vec<&'v str> {
    let order: Vec<&str> = interactions::lifelines_of(interaction)
        .iter()
        .filter_map(interactions::lifeline_object)
        .collect();
    let covers: Vec<&str> = fragment
        .get("covers")
        .and_then(Value::as_array)
        .map(|c| c.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    if !covers.is_empty() {
        return order.into_iter().filter(|id| covers.contains(id)).collect();
    }
    let touched: HashSet<&str> = inside(fragment)
        .into_iter()
        .flat_map(|m| [text_of(m, "from"), text_of(m, "to")])
        .collect();
    if touched.is_empty() {
        return order;
    }
    order
        .into_iter()
        .filter(|id| touched.contains(id))
        .collect()
}

/// The messages inside a fragment, at any depth.
fn inside(fragment: &Fields) -> Vec<&Fields> {
    interactions::operands_of(fragment)
        .iter()
        .flat_map(|operand| interactions::messages(operand_fragments(operand)))
        .collect()
}

/// `interactionLayout`: the heads, lifelines, rows, activations and fragments of an interaction,
/// for cards and labels of these sizes. Where the reference throws (a create message to what is
/// no lifeline on the view), odd.
pub fn interaction_layout(
    input: &LifelinesOn<'_>,
    measure: LabelSize<'_>,
) -> Applied<InteractionLayout> {
    let lifelines = &input.lifelines;
    let interaction = input.interaction;
    // `new Map(…)`: of an id met twice, the last.
    let column: HashMap<&str, usize> = lifelines
        .iter()
        .enumerate()
        .map(|(i, (id, _))| (id.as_str(), i))
        .collect();
    let size: HashMap<&str, Size> = lifelines
        .iter()
        .map(|(id, size)| (id.as_str(), *size))
        .collect();
    let messages = interactions::messages(interactions::fragments_of(interaction));
    let labels: HashMap<&str, Size> = messages
        .iter()
        .map(|m| (text_of(m, "id"), measure(text_of(m, "text"))))
        .collect();
    // `middle[i]` where there is no column i: undefined, NaN once counted with.
    let middle_at = |middle: &[f64], c: Option<usize>| c.map_or(f64::NAN, |c| middle[c]);

    // The middles of the columns: the heads GAP apart, then wider where a label needs it.
    let mut middle: Vec<f64> = Vec::with_capacity(lifelines.len());
    for (i, (_, own)) in lifelines.iter().enumerate() {
        if i == 0 {
            middle.push(own.width / 2.0);
            continue;
        }
        let last = lifelines[i - 1].1;
        middle.push(middle[i - 1] + last.width / 2.0 + GAP + own.width / 2.0);
    }
    let widen = |middle: &mut Vec<f64>, from: usize, by: f64| {
        if by > 0.0 {
            for m in middle.iter_mut().skip(from) {
                *m += by;
            }
        }
    };
    for m in &messages {
        let m = said(m);
        let (Some(&a), Some(&b)) = (column.get(m.from), column.get(m.to)) else {
            continue;
        };
        let label = labels[m.id];
        if a == b {
            // A message to itself: its label beside its loop, before the next column.
            if a + 1 < middle.len() {
                let next = size[lifelines[a + 1].0.as_str()];
                let by = SELF_WIDTH + label.width + 2.0 * LABEL_ROOM
                    - (middle[a + 1] - middle[a] - next.width / 2.0);
                widen(&mut middle, a + 1, by);
            }
            continue;
        }
        let (lo, hi) = if a < b { (a, b) } else { (b, a) };
        // A create message ends at the edge of the head it creates.
        let head = if m.kind == "create" {
            size[m.to].width / 2.0
        } else {
            0.0
        };
        let by = label.width + 2.0 * LABEL_ROOM + head - (middle[hi] - middle[lo]);
        widen(&mut middle, hi, by);
    }

    let head_bottom = lifelines
        .iter()
        .fold(0.0, |most, (_, size)| js_max(most, size.height));
    let mut at = Walk {
        y: head_bottom + FIRST,
        labels: &labels,
        size: &size,
        created_at: HashMap::new(),
        laid: Vec::new(),
        spans: IndexMap::new(),
    };
    walk(interactions::fragments_of(interaction), 0, &mut at);
    let Walk {
        y,
        created_at,
        mut laid,
        spans,
        ..
    } = at;
    let end = if !laid.is_empty() || !spans.is_empty() {
        y - BETWEEN
    } else {
        head_bottom + FIRST
    } + TAIL;

    // Activations: a synchronous call opens one on its receiver, its reply closes it; a destroy
    // closes every one of its lifeline; what stays open ends under the last row.
    let mut open: IndexMap<String, Vec<f64>> = IndexMap::new();
    let mut bars: Vec<Bar> = Vec::new();
    for m in &laid {
        if m.kind == "sync" && m.from != m.to {
            open.entry(m.to.clone()).or_default().push(m.y);
        } else if m.kind == "reply" {
            if let Some(stack) = open.get_mut(&m.from)
                && let Some(top) = stack.pop()
            {
                bars.push(Bar {
                    lifeline: m.from.clone(),
                    depth: stack.len(),
                    top,
                    bottom: m.y,
                });
            }
        } else if m.kind == "destroy"
            && let Some(stack) = open.get_mut(&m.to)
        {
            while let Some(top) = stack.pop() {
                bars.push(Bar {
                    lifeline: m.to.clone(),
                    depth: stack.len(),
                    top,
                    bottom: m.y,
                });
            }
        }
    }
    let last = laid.last().map_or(head_bottom, |m| m.y);
    for (lifeline, stack) in &open {
        for (depth, &top) in stack.iter().enumerate() {
            bars.push(Bar {
                lifeline: lifeline.clone(),
                depth,
                top,
                bottom: js_max(top + BETWEEN, last + BETWEEN / 2.0),
            });
        }
    }
    // `sort` with `a.depth - b.depth || a.top - b.top`: stable, NaN as equal.
    crate::js::sort_by(&mut bars, |a, b| {
        a.depth.cmp(&b.depth).then_with(|| {
            (a.top - b.top)
                .partial_cmp(&0.0)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
    });
    let activations = bars
        .iter()
        .map(|bar| Activation {
            lifeline: bar.lifeline.clone(),
            at: LaidBox {
                x: middle_at(&middle, column.get(bar.lifeline.as_str()).copied()) - BAR_WIDTH / 2.0
                    + bar.depth as f64 * BAR_NEST,
                y: bar.top,
                width: BAR_WIDTH,
                height: bar.bottom - bar.top,
            },
        })
        .collect();
    // How far from its lifeline an arrow starts or ends at a height: past the activations there.
    let beside = |lifeline: &str, at: f64, right: bool| {
        let here: Vec<&Bar> = bars
            .iter()
            .filter(|bar| bar.lifeline == lifeline && bar.top <= at && at <= bar.bottom)
            .collect();
        if here.is_empty() {
            return 0.0;
        }
        let deepest = here.iter().map(|bar| bar.depth).max().unwrap_or(0);
        if right {
            BAR_WIDTH / 2.0 + deepest as f64 * BAR_NEST
        } else {
            -BAR_WIDTH / 2.0
        }
    };

    for m in &mut laid {
        let a = middle_at(&middle, column.get(m.from.as_str()).copied());
        let b = middle_at(&middle, column.get(m.to.as_str()).copied());
        let label = m.label_box;
        if m.from == m.to {
            let x = a + beside(&m.from, m.y, true);
            m.x1 = x;
            m.x2 = x;
            m.direction = Direction::SelfMessage;
            m.label_box = LaidBox {
                x: x + SELF_WIDTH + OVER,
                y: m.y + SELF_HEIGHT / 2.0 - label.height / 2.0,
                ..label
            };
            continue;
        }
        let right = b > a;
        let side = if right { 1.0 } else { -1.0 };
        let x1 = a + beside(&m.from, m.y, right);
        let x2 = if m.kind == "create" {
            let Some(head) = size.get(m.to.as_str()) else {
                return Err(NotApplied::Odd(format!(
                    "a create message to {}, no lifeline on the view",
                    m.to
                )));
            };
            b - (side * head.width) / 2.0
        } else {
            b + beside(&m.to, m.y, !right)
        };
        m.x1 = x1;
        m.x2 = x2;
        m.direction = if right {
            Direction::Right
        } else {
            Direction::Left
        };
        m.label_box = LaidBox {
            x: (x1 + x2) / 2.0 - label.width / 2.0,
            ..label
        };
    }

    let mut cards: IndexMap<String, LaidBox> = IndexMap::new();
    for (i, (id, own)) in lifelines.iter().enumerate() {
        let y = created_at.get(id).map_or(0.0, |at| at - own.height / 2.0);
        cards.insert(
            id.clone(),
            LaidBox::sized(middle[i] - own.width / 2.0, y, *own),
        );
    }
    let laid_lifelines = lifelines
        .iter()
        .enumerate()
        .map(|(i, (id, own))| {
            let top = cards[id].y + own.height;
            // A destroyed lifeline ends at its destroy, unless something later still goes to or from it.
            let destroy = laid.iter().find(|m| m.kind == "destroy" && m.to == *id);
            let later = destroy.is_some_and(|d| {
                laid.iter()
                    .any(|m| m.number > d.number && (m.from == *id || m.to == *id))
            });
            let ended = destroy.filter(|_| !later);
            LaidLifeline {
                id: id.clone(),
                x: middle[i],
                top,
                bottom: ended.map_or(end, |d| d.y),
                destroyed: ended.is_some(),
            }
        })
        .collect();

    // The sides of the fragments, outer ones first: around the lifelines each covers, wider than
    // the fragments inside it, and wide enough for its label and guards and the messages to
    // itself in it.
    let mut fragments = Vec::new();
    for fragment in interactions::combined(interactions::fragments_of(interaction)) {
        let Some(span) = spans.get(text_of(fragment, "id")) else {
            continue;
        };
        let covered: Vec<usize> = covered_lifelines(interaction, fragment)
            .into_iter()
            .filter_map(|id| column.get(id).copied())
            .collect();
        let (Some(&first), Some(&rightmost)) = (covered.iter().min(), covered.iter().max()) else {
            continue;
        };
        let inset = FRAGMENT_SIDE - span.depth.min(3) as f64 * FRAGMENT_NEST;
        let left = middle[first] - inset;
        let within: HashSet<&str> = inside(fragment)
            .into_iter()
            .map(|m| text_of(m, "id"))
            .collect();
        let selfs = laid
            .iter()
            .filter(|m| within.contains(m.id.as_str()) && m.direction == Direction::SelfMessage)
            .map(|m| m.label_box.x + m.label_box.width + OVER);
        let text = fragment
            .get("text")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty());
        let own = FRAGMENT_LABEL + text.map_or(0.0, |t| measure(t).width);
        let guards = span.operands.iter().map(|(_, guard)| {
            guard
                .as_deref()
                .map_or(0.0, |g| FRAGMENT_LABEL + measure(&format!("[{g}]")).width)
        });
        let words = max_of(std::iter::once(own).chain(guards));
        let right = max_of(
            [middle[rightmost] + inset, left + words]
                .into_iter()
                .chain(selfs),
        );
        fragments.push(LaidFragment {
            id: fragment.get("id").cloned().unwrap_or(Value::Null),
            operator: fragment.get("operator").cloned().unwrap_or(Value::Null),
            text: text.map(str::to_string),
            depth: span.depth,
            at: LaidBox {
                x: left,
                y: span.top,
                width: right - left,
                height: span.bottom - span.top,
            },
            operands: span
                .operands
                .iter()
                .map(|(top, guard)| LaidOperand {
                    top: *top,
                    guard: guard.clone(),
                    guard_box: guard.as_deref().map(|g| {
                        LaidBox::sized(left + FRAGMENT_LABEL, top + 2.0, measure(&format!("[{g}]")))
                    }),
                })
                .collect(),
        });
    }
    Ok(InteractionLayout {
        cards,
        lifelines: laid_lifelines,
        messages: laid,
        activations,
        fragments,
    })
}

/// The points a message runs through (`messagePoints` of apps/web scene.ts): one to itself a loop.
pub fn message_points(message: &LaidMessage) -> Vec<crate::model::Point> {
    use crate::model::Point;
    if message.direction == Direction::SelfMessage {
        return vec![
            Point {
                x: message.x1,
                y: message.y,
            },
            Point {
                x: message.x1 + SELF_WIDTH,
                y: message.y,
            },
            Point {
                x: message.x1 + SELF_WIDTH,
                y: message.y + SELF_HEIGHT,
            },
            Point {
                x: message.x1,
                y: message.y + SELF_HEIGHT,
            },
        ];
    }
    vec![
        Point {
            x: message.x1,
            y: message.y,
        },
        Point {
            x: message.x2,
            y: message.y,
        },
    ]
}

/// An event occurrence drawn on its lifeline (`SysmlEventMark`): what the scene and the key read.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EventMark {
    #[serde(skip)]
    pub lifeline: String,
    /// The message that starts or ends at it, and which of its ends (`from`, `to`); none for one
    /// only a lifeline's box declares.
    #[serde(skip)]
    pub message: Option<(String, &'static str)>,
    pub name: Value,
    pub x: f64,
    pub y: f64,
}

/// `interactionEventsOf`: SysML's event occurrences the messages of the sequence diagram start and
/// end at, on their lifelines; on a SysML sequence view also those no message meets, as each
/// lifeline's box declares them.
pub fn interaction_events_of(
    ws: &Workspace,
    view: &View,
    laid: Option<&InteractionLayout>,
) -> Applied<Vec<EventMark>> {
    let Some(laid) = laid else {
        return Ok(Vec::new());
    };
    let Some(interaction) = interaction_of_view(ws, view)? else {
        return Ok(Vec::new());
    };
    // Those of the parts nested in a lifeline that are no lifelines of their own too (#103).
    let lifelines: HashSet<&str> = interactions::lifelines_of(interaction)
        .iter()
        .filter_map(interactions::lifeline_object)
        .collect();
    let declared = view.notation.as_deref() == Some("sysmlSequence");
    sysml_event_marks(interaction, laid, |lifeline| {
        if declared {
            sysml_lifeline_events_of(&ws.model.objects, lifeline, &lifelines)
        } else {
            Ok(Vec::new())
        }
    })
}

/// `sysmlEventMarks`: the event occurrences of the messages, where they are drawn: on the
/// lifeline of their end, at the message's row (a message to itself ends lower); then those a
/// lifeline's box declares that no message meets, spread evenly between those before and after
/// them that one meets (the head and the lifeline's end where there is none).
fn sysml_event_marks(
    interaction: &Value,
    layout: &InteractionLayout,
    events_of: impl Fn(&str) -> Applied<Vec<String>>,
) -> Applied<Vec<EventMark>> {
    let mut marks = message_event_marks(interaction, layout)?;
    for lifeline in &layout.lifelines {
        let names: IndexSet<String> = events_of(&lifeline.id)?.into_iter().collect();
        let names: Vec<String> = names.into_iter().collect();
        let met: Vec<Option<f64>> = names
            .iter()
            .map(|name| {
                marks
                    .iter()
                    .find(|mark| {
                        mark.lifeline == lifeline.id && mark.name.as_str() == Some(name.as_str())
                    })
                    .map(|mark| mark.y)
            })
            .collect();
        let mut at = 0;
        while at < names.len() {
            if met[at].is_some() {
                at += 1;
                continue;
            }
            // A run of those no message meets, between the one before and the one after.
            let mut end = at;
            while end < names.len() && met[end].is_none() {
                end += 1;
            }
            let top = if at == 0 {
                lifeline.top
            } else {
                met[at - 1].unwrap_or(f64::NAN)
            };
            let bottom = if end == names.len() {
                lifeline.bottom
            } else {
                met[end].unwrap_or(f64::NAN)
            };
            for (one, name) in names.iter().enumerate().take(end).skip(at) {
                marks.push(EventMark {
                    lifeline: lifeline.id.clone(),
                    message: None,
                    name: Value::String(name.clone()),
                    x: lifeline.x,
                    y: top + ((bottom - top) * (one - at + 1) as f64) / (end - at + 1) as f64,
                });
            }
            at = end;
        }
    }
    Ok(marks)
}

/// `messageEventMarks`: the event occurrences a message starts or ends at, at its row.
fn message_event_marks(interaction: &Value, layout: &InteractionLayout) -> Applied<Vec<EventMark>> {
    let x_of: HashMap<&str, f64> = layout
        .lifelines
        .iter()
        .map(|l| (l.id.as_str(), l.x))
        .collect();
    let laid: HashMap<&str, &LaidMessage> =
        layout.messages.iter().map(|m| (m.id.as_str(), m)).collect();
    let mut marks = Vec::new();
    for message in interactions::messages(interactions::fragments_of(interaction)) {
        let m = said(message);
        let Some(sysml) = message.get("sysml") else {
            continue;
        };
        let Some(at) = laid.get(m.id) else {
            continue;
        };
        // `null.fromEvent` throws; a text or a number has no such part.
        if sysml.is_null() {
            return Err(NotApplied::Odd("a message's sysml is null".into()));
        }
        let ends = [
            ("from", m.from, sysml.get("fromEvent")),
            ("to", m.to, sysml.get("toEvent")),
        ];
        for (end, lifeline, name) in ends {
            let (Some(name), Some(&x)) = (name, x_of.get(lifeline)) else {
                continue;
            };
            let lower = if end == "to" && m.from == m.to {
                SELF_HEIGHT
            } else {
                0.0
            };
            marks.push(EventMark {
                lifeline: lifeline.to_string(),
                message: Some((m.id.to_string(), end)),
                name: name.clone(),
                x,
                y: at.y + lower,
            });
        }
    }
    Ok(marks)
}

/// `sysmlLifelineEventsOf`: the event occurrences drawn on a lifeline of a SysML sequence view
/// (#103): those its box declares, then those of the boxes nested in it that are no lifeline of
/// the view, each named after the way down to it (`controller.sensed`), the boxes in their order.
fn sysml_lifeline_events_of(
    objects: &[Shared<ModelObject>],
    lifeline: &str,
    lifelines: &HashSet<&str>,
) -> Applied<Vec<String>> {
    let Some(own) = objects.iter().find(|o| o.id == lifeline) else {
        return Ok(Vec::new());
    };
    fn nested(
        objects: &[Shared<ModelObject>],
        parent: &str,
        prefix: &str,
        lifelines: &HashSet<&str>,
        depth: usize,
    ) -> Applied<Vec<String>> {
        // Boxes in a circle of parents: the reference never ends.
        if depth > objects.len() {
            return Err(NotApplied::Odd("boxes nested in a circle".into()));
        }
        let mut found = Vec::new();
        for object in objects
            .iter()
            .filter(|o| o.parent.as_deref() == Some(parent) && !lifelines.contains(o.id.as_str()))
        {
            let way = format!("{prefix}{}.", crate::sysml::sysml_name(&object.name));
            for name in sysml_lifeline_events(unmapped_of(object))? {
                found.push(format!("{way}{name}"));
            }
            found.extend(nested(objects, &object.id, &way, lifelines, depth + 1)?);
        }
        Ok(found)
    }
    let mut found = sysml_lifeline_events(unmapped_of(own))?;
    found.extend(nested(objects, &own.id, "", lifelines, 0)?);
    Ok(found)
}

/// `object.sysml?.unmapped`.
fn unmapped_of(object: &ModelObject) -> Option<&Value> {
    object.sysml.as_ref().and_then(|s| s.get("unmapped"))
}

/// `sysmlLifelineEvents`: the event occurrences a box declares, by their names, in order: read
/// off the members it keeps as text.
fn sysml_lifeline_events(kept: Option<&Value>) -> Applied<Vec<String>> {
    match kept {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(texts)) => Ok(texts
            .iter()
            .filter_map(|text| {
                let text = match text {
                    Value::Null => "null".to_string(),
                    other => crate::js::value_string(other),
                };
                event_occurrence(&text)
            })
            .collect()),
        Some(_) => Err(NotApplied::Odd(
            "a box's unmapped members are no list".into(),
        )),
    }
}

/// A line terminator, which `.` of a pattern does not match.
fn is_line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// `\s+` at the start of a text: what follows it, if there is one.
fn spaced(rest: &str) -> Option<&str> {
    let after = rest.trim_start_matches(crate::js::is_space);
    (after.len() < rest.len()).then_some(after)
}

/// `EVENT` of sysml/sequence.ts, written out:
/// `/^(?:then\s+)?event\s+occurrence\s+('(?:[^'\\]|\\.)*'|[A-Za-z_][A-Za-z0-9_]*)(?=\s|;|\{|:(?!:)|\[|=|$)/`,
/// the name it declares, unquoted.
fn event_occurrence(text: &str) -> Option<String> {
    let mut rest = text;
    if let Some(after) = rest.strip_prefix("then").and_then(spaced) {
        rest = after;
    }
    rest = spaced(rest.strip_prefix("event")?)?;
    rest = spaced(rest.strip_prefix("occurrence")?)?;
    let (name, after) = if let Some(quoted) = rest.strip_prefix('\'') {
        let mut name = String::new();
        let mut chars = quoted.char_indices();
        let close = loop {
            match chars.next()? {
                (at, '\'') => break at,
                (_, '\\') => match chars.next()? {
                    (_, c) if is_line_end(c) => return None,
                    (_, c) => name.push(c),
                },
                (_, c) => name.push(c),
            }
        };
        (name, &quoted[close + 1..])
    } else {
        let first = rest.chars().next()?;
        if !(first.is_ascii_alphabetic() || first == '_') {
            return None;
        }
        let end = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(rest.len());
        (rest[..end].to_string(), &rest[end..])
    };
    let mut next = after.chars();
    let fits = match next.next() {
        None => true,
        Some(c) if crate::js::is_space(c) || matches!(c, ';' | '{' | '[' | '=') => true,
        Some(':') => next.next() != Some(':'),
        Some(_) => false,
    };
    fits.then_some(name)
}

#[cfg(test)]
mod tests {
    use super::event_occurrence;

    #[test]
    fn reads_an_event_occurrence_as_the_pattern_does() {
        let read = |text: &str| event_occurrence(text);
        assert_eq!(read("event occurrence turnKey;"), Some("turnKey".into()));
        assert_eq!(
            read("then event occurrence done : Done { }"),
            Some("done".into())
        );
        assert_eq!(read("event occurrence 'a b\\'c';"), Some("a b'c".into()));
        assert_eq!(read("event occurrence x"), Some("x".into()));
        assert_eq!(read("event occurrence x::y"), None);
        assert_eq!(read("event occurrence x:y"), Some("x".into()));
        assert_eq!(read("event occurrence x-y"), None);
        assert_eq!(read("event occurrence x[1]"), Some("x".into()));
        assert_eq!(read("eventoccurrence x"), None);
        assert_eq!(read("then  event\toccurrence\u{a0}x="), Some("x".into()));
        assert_eq!(read("thenevent occurrence x"), None);
        assert_eq!(read(" event occurrence x"), None);
        assert_eq!(read("event occurrence 'a\\\nb'"), None);
        assert_eq!(read("event occurrence 'a\nb'"), Some("a\nb".into()));
        assert_eq!(read("event occurrence 'open"), None);
    }
}
