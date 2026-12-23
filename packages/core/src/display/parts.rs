//! What a UML sequence diagram (J107) and a timing diagram (J115) add to the picture, as
//! interactionDrawing.ts and timingDrawing.ts draw them after canvas/InteractionLayer.vue and
//! canvas/TimingLayer.vue: the combined fragments, activations, crosses and event occurrences; the
//! bands with their state lines or values, the constraints and the time axis.

use crate::js::value_string;
use crate::scene::geometry::js_min;
use crate::scene::interaction::LaidBox;
use crate::scene::timing::{Axis, BandValue, LaidConstraint, TimingBand};
use crate::scene::{SceneInteraction, SceneTiming};
use crate::text::roles::Role;

use super::{Drawing, Font, Item, MUTED, Paint, n, token};

/// The line of a sequence diagram's parts (`LINE`).
fn lined(item: Item) -> Item {
    item.stroke(MUTED).stroke_width(1.5)
}

/// A text of these parts: its family and size, no weight but where it is given; its middle at `y`.
fn label(
    x: f64,
    y: f64,
    said: impl Into<String>,
    size: f64,
    weight: Option<f64>,
    fill: Paint,
) -> Item {
    Item::raw_text(
        x,
        y,
        said,
        Font {
            family: Some("sans"),
            size,
            weight,
        },
    )
    .fill(fill)
    .middle()
}

/// `interactionItems`: the fragments under the lifelines, the activations and crosses over them.
pub(crate) fn interaction_items(
    drawing_of: &SceneInteraction,
    drawing: &Drawing,
) -> (Vec<Item>, Vec<Item>) {
    let under = drawing_of
        .fragments
        .iter()
        .map(|fragment| {
            let LaidBox {
                x,
                y,
                width,
                height,
            } = fragment.at;
            let operator = value_string(&fragment.operator);
            let label_width = drawing.width(&operator, Role::Operator) + 18.0;
            let mut items = vec![
                lined(Item::rect(x, y, width, height).fill(Paint::None)),
                // The operator in a pentagon in the top left corner.
                lined(
                    Item::path(format!(
                        "M{} {}H{}L{} {}V{}",
                        n(x),
                        n(y + 20.0),
                        n(x + label_width - 8.0),
                        n(x + label_width),
                        n(y + 12.0),
                        n(y)
                    ))
                    .part("operator")
                    .fill(token("canvas")),
                ),
                Item::raw_text(
                    x + 6.0,
                    y + 10.0,
                    operator.clone(),
                    Font {
                        family: Some("mono"),
                        size: 12.0,
                        weight: Some(600.0),
                    },
                )
                .part("operator")
                .fill(token("foreground"))
                .middle(),
            ];
            if let Some(said) = fragment.text.as_deref().filter(|t| !t.is_empty()) {
                items.push(
                    label(
                        x + width / 2.0,
                        y + height / 2.0,
                        said,
                        14.0,
                        Some(500.0),
                        token("foreground"),
                    )
                    .part("text")
                    .anchor("middle"),
                );
            }
            for (i, operand) in fragment.operands.iter().enumerate() {
                if i > 0 {
                    items.push(
                        lined(Item::path(format!(
                            "M{} {}H{}",
                            n(x),
                            n(operand.top),
                            n(x + width)
                        )))
                        .dash("6 4"),
                    );
                }
                if let (Some(guard), Some(at)) = (
                    operand.guard.as_deref().filter(|g| !g.is_empty()),
                    &operand.guard_box,
                ) {
                    items.push(
                        label(
                            at.x,
                            at.y + at.height / 2.0,
                            format!("[{guard}]"),
                            12.0,
                            None,
                            token("foreground"),
                        )
                        .part("guard"),
                    );
                }
            }
            Item::group(items).data("fragment", operator)
        })
        .collect();
    let mut over: Vec<Item> = drawing_of
        .activations
        .iter()
        .map(|a| {
            lined(
                Item::rect(a.at.x, a.at.y, a.at.width, a.at.height)
                    .data("activation", "")
                    .fill(token("card")),
            )
        })
        .collect();
    for p in &drawing_of.destroyed {
        let (x, y) = (p.x, p.y);
        over.push(
            Item::path(format!(
                "M{} {}L{} {}M{} {}L{} {}",
                n(x - 7.0),
                n(y - 7.0),
                n(x + 7.0),
                n(y + 7.0),
                n(x + 7.0),
                n(y - 7.0),
                n(x - 7.0),
                n(y + 7.0)
            ))
            .data("destroyed", "")
            .stroke(token("foreground"))
            .stroke_width(2.0),
        );
    }
    for event in &drawing_of.events {
        let name = value_string(&event.name);
        over.push(
            Item::group(vec![
                Item::circle(event.x, event.y, 4.0).fill(token("foreground")),
                label(
                    event.x + 6.0,
                    event.y + 10.0,
                    name.clone(),
                    12.0,
                    None,
                    MUTED,
                )
                .part("title"),
            ])
            .data("event-occurrence", name),
        );
    }
    (under, over)
}

/// `interactionBoxes`: what a sequence diagram's parts take of the picture, for its bounds.
pub(crate) fn interaction_boxes(drawing_of: &SceneInteraction) -> Vec<LaidBox> {
    drawing_of
        .fragments
        .iter()
        .map(|f| f.at)
        .chain(drawing_of.activations.iter().map(|a| a.at))
        .collect()
}

/// How far a value lifeline's crossing reaches in from each change (`CROSSING`).
pub(crate) const CROSSING: f64 = 5.0;

/// `valuePath`: a value lifeline's value, a long hexagon from its change to the next.
fn value_path(value: &BandValue) -> String {
    let (x1, x2, y, height) = (value.x1, value.x2, value.y, value.height);
    let mid = y + height / 2.0;
    let reach = js_min(CROSSING, (x2 - x1) / 2.0);
    format!(
        "M{} {}L{} {}H{}L{} {}L{} {}H{}Z",
        n(x1),
        n(mid),
        n(x1 + reach),
        n(y),
        n(x2 - reach),
        n(x2),
        n(mid),
        n(x2 - reach),
        n(y + height),
        n(x1 + reach)
    )
}

/// `timingItems`: the bands under the messages, the constraints and the axis.
pub(crate) fn timing_items(drawing_of: &SceneTiming) -> Vec<Item> {
    let axis = &drawing_of.axis;
    let mut items: Vec<Item> = drawing_of
        .bands
        .iter()
        .map(|band| {
            let LaidBox {
                x,
                y,
                width,
                height,
            } = band.at;
            let mut items = vec![
                Item::rect(x, y, width, height)
                    .fill(Paint::None)
                    .stroke(token("border")),
            ];
            for level in &band.levels {
                items.push(
                    Item::path(format!("M{} {}H{}", n(axis.x1), n(level.y), n(axis.x2)))
                        .part("level")
                        .stroke(token("border"))
                        .dash("2 4"),
                );
                items.push(
                    label(
                        level.label_box.x + level.label_box.width,
                        level.y,
                        level.state.clone(),
                        12.0,
                        None,
                        MUTED,
                    )
                    .part("level")
                    .anchor("end"),
                );
            }
            if band.points.len() > 1 {
                let points: Vec<String> = band
                    .points
                    .iter()
                    .map(|p| format!("{} {}", n(p.x), n(p.y)))
                    .collect();
                items.push(
                    Item::path(format!("M{}", points.join("L")))
                        .fill(Paint::None)
                        .stroke(token("foreground"))
                        .stroke_width(2.0),
                );
            }
            for value in &band.values {
                items.push(
                    Item::path(value_path(value))
                        .part("value")
                        .fill(token("card"))
                        .stroke(token("foreground"))
                        .stroke_width(1.5),
                );
                items.push(
                    label(
                        (value.x1 + value.x2) / 2.0,
                        value.y + value.height / 2.0,
                        value.state.clone(),
                        12.0,
                        None,
                        token("foreground"),
                    )
                    .part("value")
                    .anchor("middle"),
                );
            }
            Item::group(items).data("timeline", value_string(&band.style))
        })
        .collect();
    for constraint in &drawing_of.constraints {
        let (x1, x2, y) = (constraint.x1, constraint.x2, constraint.y);
        let line = if x2 > x1 {
            Item::path(format!(
                "M{} {}H{}M{} {}V{}M{} {}V{}",
                n(x1),
                n(y),
                n(x2),
                n(x1),
                n(y - 4.0),
                n(y + 4.0),
                n(x2),
                n(y - 4.0),
                n(y + 4.0)
            ))
        } else {
            Item::path(format!(
                "M{} {}L{} {}L{} {}",
                n(x1 - 4.0),
                n(y - 4.0),
                n(x1),
                n(y),
                n(x1 + 4.0),
                n(y - 4.0)
            ))
            .fill(Paint::None)
        };
        items.push(
            Item::group(vec![
                line.stroke(MUTED).stroke_width(1.2),
                label(
                    (x1 + x2) / 2.0,
                    constraint.label_box.y + constraint.label_box.height / 2.0,
                    constraint.text.clone(),
                    12.0,
                    None,
                    MUTED,
                )
                .part("text")
                .anchor("middle"),
            ])
            .data("time-constraint", ""),
        );
    }
    let mut axis_items = vec![
        Item::path(format!("M{} {}H{}", n(axis.x1), n(axis.y), n(axis.x2)))
            .stroke(MUTED)
            .stroke_width(1.2),
    ];
    for tick in &axis.ticks {
        axis_items.push(
            Item::path(format!("M{} {}V{}", n(tick.x), n(axis.y), n(axis.y + 5.0))).stroke(MUTED),
        );
        axis_items.push(
            label(tick.x, axis.y + 14.0, tick.label.clone(), 11.0, None, MUTED)
                .part("label")
                .anchor("middle"),
        );
    }
    items.push(Item::group(axis_items).data("time-axis", ""));
    items
}

/// `timingBoxes`: what a timing diagram's parts take of the picture, for its bounds.
pub(crate) fn timing_boxes(
    bands: &[TimingBand],
    constraints: &[LaidConstraint],
    axis: &Axis,
) -> Vec<LaidBox> {
    let mut boxes = Vec::new();
    for band in bands {
        boxes.push(band.at);
        boxes.extend(band.levels.iter().map(|level| level.label_box));
    }
    boxes.extend(constraints.iter().map(|c| c.label_box));
    boxes.push(LaidBox {
        x: axis.x1 - 10.0,
        y: axis.y,
        width: axis.x2 - axis.x1 + 20.0,
        height: 24.0,
    });
    boxes
}
