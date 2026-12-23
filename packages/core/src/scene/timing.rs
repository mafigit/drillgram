//! A UML timing diagram (J115) laid out as apps/web's scene lays it out: `timingLaidOf` of
//! `scene/layouts.ts`, the model's `timingLayout` (`uml/interactionLayout.ts`), with
//! `messageTimes` and `timelineStyle` of `uml/timing.ts`. The lifelines are bands stacked top to
//! bottom, each card at the left of its band; then, on a state line, the name of each state at
//! its level, and the axis. Times run left to right: a state change at its time, on its level (a
//! state line, the first state lowest) or as a crossing (a value lifeline, its value written
//! between two); a message at its time, from the line of its sender to the line of its receiver;
//! a constraint over its band. The axis reaches one tick past the last time.

use std::collections::{HashMap, HashSet};

use indexmap::{IndexMap, IndexSet};
use serde::Serialize;
use serde_json::Value;

use crate::event::Applied;
use crate::interactions;
use crate::model::{Point, View, Workspace};

use super::frames::LabelSize;
use super::geometry::js_max;
use super::interaction::{LaidBox, LifelinesOn, OVER, SELF_HEIGHT, SELF_WIDTH, lifelines_on};

/// A state line's level: the state, its height, its name's box.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Level {
    pub state: String,
    pub y: f64,
    pub label_box: LaidBox,
}

/// A value lifeline's value, from its change to the next, its text inside.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BandValue {
    pub state: String,
    pub x1: f64,
    pub x2: f64,
    pub y: f64,
    pub height: f64,
    pub label_box: LaidBox,
}

/// A state change where it is drawn.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Change {
    pub id: String,
    pub at: f64,
    pub state: String,
    pub x: f64,
    pub y: f64,
}

/// `TimingBand`: its box (right of its card), how it is drawn, its levels or its values, its
/// state changes.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TimingBand {
    pub id: String,
    pub style: Value,
    #[serde(rename = "box")]
    pub at: LaidBox,
    pub levels: Vec<Level>,
    pub points: Vec<Point>,
    pub values: Vec<BandValue>,
    pub changes: Vec<Change>,
}

/// `TimedMessage`, as the scene reads it: its id, its kind, its text, the points of its line, its label.
#[derive(Clone, Debug)]
pub struct TimedMessage {
    pub id: String,
    pub kind: String,
    /// The lifelines it runs between.
    pub from: String,
    pub to: String,
    pub text: String,
    /// When it is sent.
    pub at: f64,
    pub points: Vec<Point>,
    pub label_box: LaidBox,
}

/// `LaidConstraint`: its line over its band, from its first time to its last.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaidConstraint {
    pub id: String,
    pub lifeline: String,
    pub text: String,
    pub from: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<f64>,
    pub x1: f64,
    pub x2: f64,
    pub y: f64,
    pub label_box: LaidBox,
}

/// A tick of the axis.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Tick {
    pub x: f64,
    pub label: String,
}

/// The time axis under the bands.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Axis {
    pub y: f64,
    pub x1: f64,
    pub x2: f64,
    pub ticks: Vec<Tick>,
}

/// `TimingLayout`, as the scene reads it.
#[derive(Clone, Debug)]
pub struct TimingLayout {
    pub cards: IndexMap<String, LaidBox>,
    pub bands: Vec<TimingBand>,
    pub messages: Vec<TimedMessage>,
    pub constraints: Vec<LaidConstraint>,
    pub axis: Axis,
    /// `scale`: so many px a unit of time, ticks so many units apart.
    pub unit: f64,
    pub step: f64,
}

/// `TIMING`: between the cards and the bands, between the names of the states and the axis
/// (`gap`), between two bands, inside a band, a level, a value, a tick, a constraint's row, under
/// the bands to the axis, beside a value's text.
const GAP: f64 = 16.0;
const BETWEEN: f64 = 12.0;
const PAD: f64 = 12.0;
const LEVEL: f64 = 26.0;
const VALUE: f64 = 28.0;
const TICK: f64 = 56.0;
const ROW: f64 = 10.0;
const AXIS: f64 = 14.0;
const TEXT_ROOM: f64 = 16.0;

/// `timingLaidOf`: the timing diagram the view is laid out; none unless it is drawn as one.
pub fn timing_laid_of(
    ws: &Workspace,
    view: &View,
    measure: LabelSize<'_>,
) -> Applied<Option<TimingLayout>> {
    Ok(lifelines_on(ws, view, "umlTiming")?.map(|input| timing_layout(&input, measure)))
}

/// `tickStep`: ticks this many units apart, 1, 2, 5, 10, 20, …: the first that gives at most 16.
fn tick_step(last: f64) -> f64 {
    let mut power = 1.0_f64;
    loop {
        for step in [1.0, 2.0, 5.0] {
            if (last / (step * power)).floor() + 1.0 <= 16.0 {
                return step * power;
            }
        }
        // `last` is finite, so a power large enough comes; NaN never would.
        if power.is_infinite() {
            return f64::NAN;
        }
        power *= 10.0;
    }
}

fn text<'v>(item: &'v Value, key: &str) -> &'v str {
    item.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn number(item: &Value, key: &str) -> f64 {
    item.get(key).and_then(Value::as_f64).unwrap_or(f64::NAN)
}

/// The items of a list of the interaction: none where it has none (after `shaped`).
fn list<'v>(interaction: &'v Value, key: &str) -> &'v [Value] {
    interaction
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// `timingLayout`: the bands, state lines, values, messages, constraints and axis of a timing
/// diagram, for cards and labels of these sizes.
pub fn timing_layout(input: &LifelinesOn<'_>, measure: LabelSize<'_>) -> TimingLayout {
    let interaction = input.interaction;
    // `timelineStyle`: `lifeline.timeline ?? 'state'`, by the box (of one met twice, the last).
    let state = Value::String("state".into());
    let style_of: HashMap<&str, Value> = interactions::lifelines_of(interaction)
        .iter()
        .filter_map(|l| {
            let style = l
                .get("timeline")
                .filter(|t| !t.is_null())
                .cloned()
                .unwrap_or_else(|| state.clone());
            interactions::lifeline_object(l).map(|object| (object, style))
        })
        .collect();
    let is_value = |id: &str| style_of.get(id).and_then(Value::as_str) == Some("value");
    let on: HashSet<&str> = input.lifelines.iter().map(|(id, _)| id.as_str()).collect();
    let changes: Vec<&Value> = list(interaction, "stateChanges")
        .iter()
        .filter(|c| on.contains(text(c, "lifeline")))
        .collect();
    let constraints: Vec<&Value> = list(interaction, "timeConstraints")
        .iter()
        .filter(|c| on.contains(text(c, "lifeline")))
        .collect();
    // `messageTimes`: its time, else its row (1 the first); of an id met twice, the last.
    let all = interactions::messages(interactions::fragments_of(interaction));
    let times: HashMap<&str, f64> = all
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let at = m
                .get("at")
                .and_then(Value::as_f64)
                .unwrap_or((i + 1) as f64);
            (m.get("id").and_then(Value::as_str).unwrap_or_default(), at)
        })
        .collect();
    let messages: Vec<&interactions::Fields> = all
        .iter()
        .filter(|m| {
            let end = |key: &str| m.get(key).and_then(Value::as_str).unwrap_or_default();
            on.contains(end("from")) && on.contains(end("to"))
        })
        .copied()
        .collect();
    let time_of =
        |m: &interactions::Fields| times[m.get("id").and_then(Value::as_str).unwrap_or_default()];
    let changes_of = |id: &str| -> Vec<&Value> {
        changes
            .iter()
            .copied()
            .filter(|c| text(c, "lifeline") == id)
            .collect()
    };

    // The axis: one tick past the last time, `unit` pixels a unit, wide enough for each value.
    let last = changes
        .iter()
        .map(|c| number(c, "at"))
        .chain(constraints.iter().map(|c| {
            c.get("to")
                .and_then(Value::as_f64)
                .unwrap_or_else(|| number(c, "from"))
        }))
        .chain(messages.iter().map(|m| time_of(m)))
        .fold(0.0, js_max);
    let step = tick_step(last);
    let end = ((last / step).floor() + 1.0) * step;
    let mut unit = TICK / step;
    for (id, _) in &input.lifelines {
        if !is_value(id) {
            continue;
        }
        let own = changes_of(id);
        for (i, change) in own.iter().enumerate() {
            let next = own.get(i + 1).map_or(end, |n| number(n, "at"));
            let span = next - number(change, "at");
            if span > 0.0 {
                unit = js_max(
                    unit,
                    (measure(text(change, "state")).width + 2.0 * TEXT_ROOM) / span,
                );
            }
        }
    }

    // The left: the cards, then the names of the states.
    let cards_right = input
        .lifelines
        .iter()
        .fold(0.0, |most, (_, size)| js_max(most, size.width));
    let levels_of = |id: &str| -> Vec<String> {
        if is_value(id) {
            return Vec::new();
        }
        let states: IndexSet<&str> = changes_of(id)
            .into_iter()
            .map(|c| text(c, "state"))
            .collect();
        states.into_iter().map(str::to_string).collect()
    };
    let names_x = cards_right + GAP;
    let names_width = input
        .lifelines
        .iter()
        .flat_map(|(id, _)| levels_of(id))
        .map(|state| measure(&state).width)
        .fold(0.0, js_max);
    let x0 = if names_width > 0.0 {
        names_x + names_width + GAP
    } else {
        names_x + GAP
    };
    let x = |t: f64| x0 + t * unit;
    let axis_end = x(end);
    let text_height = measure("{}").height;
    let row = text_height + ROW;

    let mut cards = IndexMap::new();
    let mut bands: Vec<TimingBand> = Vec::new();
    let mut laid_constraints = Vec::new();
    let mut y = 0.0;
    for (id, size) in &input.lifelines {
        let style = style_of.get(id.as_str()).cloned().unwrap_or(state.clone());
        let value_line = style.as_str() == Some("value");
        let state_line = style.as_str() == Some("state");
        let levels = levels_of(id);
        let own: Vec<&Value> = constraints
            .iter()
            .copied()
            .filter(|c| text(c, "lifeline") == id)
            .collect();
        let over = if own.is_empty() {
            0.0
        } else {
            own.len() as f64 * row + PAD / 2.0
        };
        let body = if value_line {
            VALUE
        } else {
            js_max(0.0, levels.len() as f64 - 1.0) * LEVEL
        };
        let height = js_max(size.height, over + body + 2.0 * PAD);
        let body_top = y + over + (height - over - body) / 2.0;
        cards.insert(
            id.clone(),
            LaidBox {
                x: 0.0,
                y: y + (height - size.height) / 2.0,
                width: size.width,
                height: size.height,
            },
        );

        // A state line: the first state lowest; a value lifeline: one row in the middle.
        let level_y: HashMap<&str, f64> = levels
            .iter()
            .enumerate()
            .map(|(i, state)| {
                (
                    state.as_str(),
                    body_top + (levels.len() as f64 - 1.0 - i as f64) * LEVEL,
                )
            })
            .collect();
        let middle = body_top + body / 2.0;
        let laid_changes: Vec<Change> = changes_of(id)
            .into_iter()
            .map(|change| {
                let at = number(change, "at");
                let state = text(change, "state");
                Change {
                    id: text(change, "id").to_string(),
                    at,
                    state: state.to_string(),
                    x: x(at),
                    y: if value_line {
                        middle
                    } else {
                        level_y.get(state).copied().unwrap_or(f64::NAN)
                    },
                }
            })
            .collect();
        let mut points = Vec::new();
        if state_line {
            for (i, change) in laid_changes.iter().enumerate() {
                let before = i.checked_sub(1).map(|b| &laid_changes[b]);
                if let Some(before) = before
                    && before.y != change.y
                {
                    points.push(Point {
                        x: change.x,
                        y: before.y,
                    });
                }
                if before.is_none_or(|b| b.y != change.y) {
                    points.push(Point {
                        x: change.x,
                        y: change.y,
                    });
                }
            }
            if let Some(last) = laid_changes.last() {
                points.push(Point {
                    x: axis_end,
                    y: last.y,
                });
            }
        }
        let values = if !value_line {
            Vec::new()
        } else {
            laid_changes
                .iter()
                .enumerate()
                .map(|(i, change)| {
                    let x2 = laid_changes.get(i + 1).map_or(axis_end, |n| n.x);
                    let size = measure(&change.state);
                    BandValue {
                        state: change.state.clone(),
                        x1: change.x,
                        x2,
                        y: body_top,
                        height: VALUE,
                        label_box: LaidBox {
                            x: (change.x + x2) / 2.0 - size.width / 2.0,
                            y: middle - size.height / 2.0,
                            width: size.width,
                            height: size.height,
                        },
                    }
                })
                .collect()
        };
        let levels = levels
            .iter()
            .map(|state| {
                let size = measure(state);
                let at = level_y[state.as_str()];
                Level {
                    state: state.clone(),
                    y: at,
                    label_box: LaidBox {
                        x: x0 - GAP - size.width,
                        y: at - size.height / 2.0,
                        width: size.width,
                        height: size.height,
                    },
                }
            })
            .collect();
        bands.push(TimingBand {
            id: id.clone(),
            style,
            at: LaidBox {
                x: cards_right + GAP / 2.0,
                y,
                width: axis_end - cards_right - GAP / 2.0,
                height,
            },
            levels,
            points,
            values,
            changes: laid_changes,
        });
        for (i, constraint) in own.iter().enumerate() {
            let said = text(constraint, "text");
            let size = measure(said);
            let from = number(constraint, "from");
            let to = constraint.get("to").and_then(Value::as_f64);
            let x1 = x(from);
            let x2 = x(to.unwrap_or(from));
            let label_y = y + PAD / 2.0 + i as f64 * row;
            laid_constraints.push(LaidConstraint {
                id: text(constraint, "id").to_string(),
                lifeline: id.clone(),
                text: said.to_string(),
                from,
                to,
                x1,
                x2,
                y: label_y + size.height + ROW / 2.0,
                label_box: LaidBox {
                    x: (x1 + x2) / 2.0 - size.width / 2.0,
                    y: label_y,
                    width: size.width,
                    height: size.height,
                },
            });
        }
        y += height + BETWEEN;
    }

    // Where a lifeline's line is at a time: the level of the state it is in, else the middle of its band.
    let line_at = |id: &str, t: f64| -> f64 {
        let Some(band) = bands.iter().find(|b| b.id == id) else {
            return f64::NAN;
        };
        let now = band.changes.iter().rfind(|c| c.at <= t);
        if band.style.as_str() == Some("state")
            && let Some(now) = now
        {
            return now.y;
        }
        if band.style.as_str() == Some("value") && !band.values.is_empty() {
            return band.values[0].y + VALUE / 2.0;
        }
        if band.levels.is_empty() {
            band.at.y + band.at.height / 2.0
        } else {
            band.levels.iter().fold(0.0, |sum, level| sum + level.y) / band.levels.len() as f64
        }
    };
    let laid_messages = messages
        .iter()
        .map(|m| {
            let end = |key: &str| m.get(key).and_then(Value::as_str).unwrap_or_default();
            let (from, to) = (end("from"), end("to"));
            let said = end("text");
            let at = time_of(m);
            let mx = x(at);
            let y1 = line_at(from, at);
            let size = measure(said);
            let (id, kind) = (end("id").to_string(), end("kind").to_string());
            if from == to {
                let points = vec![
                    Point { x: mx, y: y1 },
                    Point {
                        x: mx + SELF_WIDTH,
                        y: y1,
                    },
                    Point {
                        x: mx + SELF_WIDTH,
                        y: y1 + SELF_HEIGHT,
                    },
                    Point {
                        x: mx,
                        y: y1 + SELF_HEIGHT,
                    },
                ];
                return TimedMessage {
                    id,
                    kind,
                    from: from.to_string(),
                    to: to.to_string(),
                    text: said.to_string(),
                    at,
                    points,
                    label_box: LaidBox {
                        x: mx + SELF_WIDTH + OVER,
                        y: y1 + SELF_HEIGHT / 2.0 - size.height / 2.0,
                        width: size.width,
                        height: size.height,
                    },
                };
            }
            let y2 = line_at(to, at);
            TimedMessage {
                id,
                kind,
                from: from.to_string(),
                to: to.to_string(),
                text: said.to_string(),
                at,
                points: vec![Point { x: mx, y: y1 }, Point { x: mx, y: y2 }],
                label_box: LaidBox {
                    x: mx + OVER + 2.0,
                    y: (y1 + y2) / 2.0 - size.height / 2.0,
                    width: size.width,
                    height: size.height,
                },
            }
        })
        .collect();

    let axis_y = if bands.is_empty() { 0.0 } else { y - BETWEEN } + AXIS;
    let count = crate::js::round(end / step) + 1.0;
    let ticks = (0..count.max(0.0) as usize)
        .map(|k| {
            let t = k as f64 * step;
            Tick {
                x: x(t),
                label: crate::js::number_string(t),
            }
        })
        .collect();
    TimingLayout {
        cards,
        bands,
        messages: laid_messages,
        constraints: laid_constraints,
        axis: Axis {
            y: axis_y,
            x1: x0,
            x2: axis_end,
            ticks,
        },
        unit,
        step,
    }
}
