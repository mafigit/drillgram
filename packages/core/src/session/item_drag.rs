//! A message or a state change of a session's open view dragged by hand (#119): on a sequence diagram
//! a message to another row (J107), on a timing diagram either to another time (J115). The web's
//! `session/itemDrag.ts`, and what its layers of the two diagrams show meanwhile.
//!
//! Where it stands among the others is worked out once and kept (`Dragged`), as what a line of a card
//! can make is (`connect.rs`): a step then costs the same however many there are.

use serde_json::{Value, json};

use super::connect::{Asked, made_anew};
use super::look::{Item, ItemKind, faulted};
use super::{Fault, Opened, Session};
use crate::boxes::object;
use crate::canvas::{Said, said};
use crate::js::{number_string, round};
use crate::model::Point;
use crate::text::Measure;
use crate::text::roles::Role;
use crate::work::did;

/// The steps of `session_look` that are here.
pub(super) const STEPS: [&str; 2] = ["dragItem", "dropItem"];

/// A move of less than this, px of the diagram, is a press.
const STILL: f64 = 4.0;

/// An item of the open view that the hand has.
#[derive(Clone, Debug)]
pub(super) struct Dragged {
    of: Asked,
    view: String,
    item: Item,
    along: Along,
}

/// What it is dragged along.
#[derive(Clone, Debug)]
enum Along {
    /// The rows of a sequence diagram, each lower than the one before, and its own.
    Rows { rows: Vec<f64>, own: usize },
    /// The time axis: where it stands, `unit` px a unit of time, ticks `step` units apart. `taken`: of a
    /// state change, the lifeline by its name and when else that changes its state.
    Time {
        at: f64,
        unit: f64,
        step: f64,
        taken: Option<(String, Vec<f64>)>,
    },
}

/// What letting go comes to.
enum Lands {
    Press,
    Row(usize),
    Time(f64),
    /// Where it is.
    Back,
}

impl Dragged {
    /// None where the open view draws no such message or state change.
    fn of(
        session: &Session,
        opened: &Opened,
        item: &Item,
        measure: &Measure,
    ) -> Result<Option<Dragged>, Fault> {
        let (ws, view) = (&opened.workspace, opened.view());
        let label_size = |text: &str| {
            let width = measure.width(Role::Label, text);
            crate::scene::label_box(if width.is_finite() { width } else { 0.0 })
        };
        let along = if let Some(laid) =
            crate::scene::interaction::interaction_laid_of(ws, view, &label_size)?
        {
            did(laid.messages.len());
            let own = laid.messages.iter().position(|m| m.id == item.id);
            own.filter(|_| item.kind == ItemKind::Message)
                .map(|own| Along::Rows {
                    rows: laid.messages.iter().map(|m| m.y).collect(),
                    own,
                })
        } else if let Some(laid) = crate::scene::timing::timing_laid_of(ws, view, &label_size)? {
            did(laid.messages.len());
            let at = match item.kind {
                ItemKind::Message => {
                    let message = laid.messages.iter().find(|m| m.id == item.id);
                    message.map(|m| (m.at, None))
                }
                ItemKind::StateChange => laid.bands.iter().find_map(|band| {
                    let at = band.changes.iter().find(|c| c.id == item.id)?.at;
                    let others = band.changes.iter().filter(|c| c.id != item.id);
                    let name = object(ws, &band.id).map_or(&band.id, |o| &o.name);
                    Some((at, Some((name.clone(), others.map(|c| c.at).collect()))))
                }),
                _ => None,
            };
            let (unit, step) = (laid.unit, laid.step);
            at.map(|(at, taken)| Along::Time {
                at,
                unit,
                step,
                taken,
            })
        } else {
            None
        };
        Ok(along.map(|along| Dragged {
            of: Asked::now(session),
            view: view.id.clone(),
            item: item.clone(),
            along,
        }))
    }

    /// How far it is drawn from where it stands: up or down over the rows, left or right along the time.
    fn by(&self, o: &mut Said) -> Result<Point, String> {
        let (from, to): (Point, Point) = (o.of("from")?, o.of("to")?);
        Ok(match self.along {
            Along::Rows { .. } => Point {
                x: 0.0,
                y: to.y - from.y,
            },
            Along::Time { .. } => Point {
                x: to.x - from.x,
                y: 0.0,
            },
        })
    }

    /// `messageDropped` and `timeDropped`.
    fn lands(&self, by: Point) -> Lands {
        did(1);
        match &self.along {
            Along::Rows { .. } if by.y.abs() < STILL => Lands::Press,
            Along::Time { .. } if by.x.abs() < STILL => Lands::Press,
            Along::Rows { rows, own } => {
                let at = rows[*own] + by.y;
                // The nearest is the last above or the first below; of two as near the upper.
                let below = rows.partition_point(|y| *y < at);
                let row = if below == rows.len()
                    || below > 0 && (rows[below - 1] - at).abs() <= (rows[below] - at).abs()
                {
                    below - 1
                } else {
                    below
                };
                if row == *own {
                    Lands::Back
                } else {
                    Lands::Row(row)
                }
            }
            Along::Time { at, unit, step, .. } => {
                let time = round((at + by.x / unit) / step) * step;
                let time = if time > 0.0 { time } else { 0.0 };
                if time == *at {
                    Lands::Back
                } else {
                    Lands::Time(time)
                }
            }
        }
    }

    /// `ItemHeld` of js/canvas.ts.
    fn held(&self, by: Point) -> Value {
        let mut answer = json!({ "by": by });
        match self.lands(by) {
            Lands::Press => answer["press"] = json!(true),
            Lands::Row(row) => answer["lands"] = json!(row),
            Lands::Time(at) => answer["lands"] = json!(at),
            Lands::Back => {}
        }
        answer
    }

    /// `itemMoved`: the change, or in words why none is made.
    fn moved(&self, lands: Lands) -> Result<Option<Value>, String> {
        let (view, id) = (&self.view, &self.item.id);
        if let (Lands::Time(at), Along::Time { taken, .. }) = (&lands, &self.along)
            && let Some((name, _)) = taken.as_ref().filter(|(_, times)| times.contains(at))
        {
            let at = number_string(*at);
            return Err(format!("{name} already changes its state at {at}."));
        }
        Ok(match lands {
            Lands::Row(row) => Some(
                json!({ "type": "messageMoved", "view": view, "message": id, "position": row }),
            ),
            Lands::Time(at) => Some(if self.item.kind == ItemKind::StateChange {
                json!({ "type": "stateChangeEdited", "view": view, "change": id, "at": at })
            } else {
                json!({ "type": "messageEdited", "view": view, "message": id, "at": at })
            }),
            Lands::Press | Lands::Back => None,
        })
    }
}

/// `{do: "dragItem", item, from, to}` → `ItemHeld`; `{do: "dropItem", item, from, to, at?}` →
/// `ItemDropped`. `null` where none can be dragged: not on the open view, or the diagram is locked.
/// In the rounds of `text_layout`: how wide a value is says how long a unit of time is drawn.
pub(super) fn step_json(session: &mut Session, what: &str, o: &mut Said) -> Result<String, String> {
    let item: Item = o.of("item")?;
    if session.locked {
        return Ok(said(Value::Null));
    }
    let kept = session.item.take();
    let kept = kept.filter(|held| held.item == item && held.of.is_still(session));
    let dragged = match kept {
        Some(dragged) => dragged,
        None => match made_anew(session, o, |session, opened, measure| {
            Dragged::of(session, opened, &item, measure)
        })? {
            Ok(dragged) => dragged,
            Err(answer) => return Ok(answer),
        },
    };
    let by = dragged.by(o)?;
    if what == "dragItem" {
        let answer = dragged.held(by);
        session.item = Some(dragged);
        return Ok(said(answer));
    }
    let lands = dragged.lands(by);
    if matches!(lands, Lands::Press) {
        return Ok(said(json!({ "press": true })));
    }
    let at: Option<String> = o.maybe("at")?;
    Ok(said(match (dragged.moved(lands), at) {
        (Err(words), _) => json!({ "refused": words }),
        (Ok(None), _) => json!({}),
        (Ok(Some(event)), None) => json!({ "event": event }),
        (Ok(Some(event)), Some(at)) => match session.commit(&event, &at) {
            Ok(moved) => {
                session.settle();
                json!({ "moved": moved })
            }
            Err(Fault::Refused(words)) => json!({ "refused": words }),
            Err(fault) => return Ok(faulted(fault)),
        },
    }))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::session::look::look_json;
    use crate::session::{event_json, free_json, open_json, set_json};
    use crate::work::tests::work_of;

    fn asked(ask: fn(&str) -> String, input: Value) -> Value {
        serde_json::from_str(&ask(&input.to_string())).expect("an answer")
    }

    /// Two lifelines and so many messages between them, on a sequence and a timing diagram.
    fn talk(messages: usize) -> Value {
        let object = |id: &str| json!({ "id": id, "kind": "softwareSystem", "name": id });
        let view = |id: &str, notation: &str| {
            json!({ "id": id, "name": id, "notation": notation, "interaction": "i1", "connections": [],
                "positions": { "a": { "x": 0, "y": 0 }, "b": { "x": 400, "y": 0 } } })
        };
        let message = |n: usize| json!({ "id": format!("m{n}"), "kind": "sync", "from": "a", "to": "b", "text": "Ask" });
        json!({
            "model": { "objects": [object("a"), object("b")], "connections": [] },
            "views": [
                { "id": "root", "connections": [], "positions": {} },
                view("rows", "umlSequence"),
                view("times", "umlTiming"),
            ],
            "interactions": { "i1": {
                "lifelines": [{ "object": "a" }, { "object": "b" }],
                "fragments": (1..=messages).map(message).collect::<Vec<_>>(),
            } },
        })
    }

    /// Where the messages stand is worked out as one is taken, and again only where the workspace is
    /// another; a step of the hand costs the same with many.
    #[test]
    fn a_step_costs_the_same_however_many_messages_there_are() {
        for (view, along) in [("rows", "y"), ("times", "x")] {
            let costs = |messages: usize| {
                let handle = asked(open_json, json!({ "base": talk(messages) }))["handle"].clone();
                asked(set_json, json!({ "handle": handle, "view": view }));
                let item = json!({ "type": "message", "id": "m2" });
                let held = |by: f64| {
                    let mut to = json!({ "x": 100, "y": 100 });
                    to[along] = json!(100.0 + by);
                    asked(
                        look_json,
                        json!({ "handle": handle, "do": "dragItem", "item": item, "from": { "x": 100, "y": 100 }, "to": to }),
                    )
                };
                let start = work_of(|| drop(held(9.0)));
                let steps = work_of(|| {
                    for step in 0..50 {
                        held(f64::from(step) * 7.0);
                    }
                });
                assert_eq!(held(1.0)["press"], true);
                assert_eq!(held(-900.0)["lands"].as_f64(), Some(0.0));
                let edited = json!({ "type": "messageRemoved", "view": view, "message": "m1" });
                asked(
                    event_json,
                    json!({ "handle": handle, "event": edited, "at": "2026-12-23T10:00:00.000Z" }),
                );
                let anew = work_of(|| drop(held(9.0)));
                free_json(&json!({ "handle": handle }).to_string());
                (start, steps, anew)
            };
            let ((start, steps, anew), (more, as_many, _)) = (costs(12), costs(48));
            assert_eq!(
                (more - start, start - anew),
                (36, 1),
                "{view}: once for each"
            );
            assert_eq!((steps, as_many), (50, 50), "{view}");
        }
    }
}
