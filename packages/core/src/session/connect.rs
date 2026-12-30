//! Drawing a line from a card of a session's open view (J2; #119): which card the hand is over with it,
//! what letting go there makes, and what "Connect to…" lists. The web's `session/connect.ts`; where
//! the hand is, is `crate::canvas::connect`'s.
//!
//! What a line of one card can make is worked out once and kept (`Lines`), so a step of the hand
//! costs what is near it. It is of one state of the workspace, by which it is known again.

use std::sync::{Arc, Weak};

use serde_json::{Value, json};

use super::edit::connectable_within;
use super::look::{card_boxes, faulted};
use super::{Fault, Opened, Session};
use crate::canvas::connect::{CardsNear, End, Place, end_at, handle_of};
use crate::canvas::{Said, said};
use crate::frames::Rect;
use crate::model::{ModelObject, Point, Workspace};
use crate::quick::{HashMap, HashSet};
use crate::text::Measure;
use crate::text::ask::{measured, needs_json};
use crate::work::did;

/// The steps of `session_look` that are here. A page lists the cards of "Connect to…" by itself: the last
/// is the full build's alone.
pub(super) const STEPS: &[&str] = if cfg!(feature = "full") {
    &["connect", "connected", "connectTargets"]
} else {
    &["connect", "connected"]
};

const OUTSIDE: &str = "Cards outside the frame are connected on a diagram they are on, not here.";

/// A card of the open view: where it is, and what it is called.
#[derive(Clone, Debug)]
struct Card {
    id: String,
    name: String,
    kind: String,
    note: bool,
    rect: Rect,
}

/// What is worked out for a drag and kept from step to step is of one state of the workspace, by its
/// address (it is not kept alive), and of the view the session is asked for.
#[derive(Clone, Debug)]
pub(super) struct Asked {
    of: Weak<Workspace>,
    view: String,
}

impl Asked {
    pub(super) fn now(session: &Session) -> Asked {
        Asked {
            of: Arc::downgrade(&session.history.shared(session.history.cursor())),
            view: session.view.clone(),
        }
    }

    /// Whether the session is as it was then.
    pub(super) fn is_still(&self, session: &Session) -> bool {
        let now = session.history.shared(session.history.cursor());
        std::ptr::eq(self.of.as_ptr(), Arc::as_ptr(&now)) && self.view == session.view
    }
}

/// What a drag needs of the open view, worked out anew; `Err`: the answer where that is none, or
/// where the client is to measure text first.
pub(super) fn made_anew<T>(
    session: &mut Session,
    o: &mut Said,
    make: impl FnOnce(&Session, &Opened, &Measure) -> Result<Option<T>, Fault>,
) -> Result<Result<T, String>, String> {
    session.settle();
    let opened = match session.opened() {
        Ok(opened) => opened,
        Err(fault) => return Ok(Err(faulted(fault))),
    };
    let (widths, forget) = (o.list("widths")?, o.yes("forget")?);
    let (made, needs) = measured(&widths, forget, |measure| make(session, &opened, measure))?;
    if !needs.is_empty() {
        return Ok(Err(needs_json(needs)));
    }
    Ok(match made {
        Ok(Some(made)) => Ok(made),
        Ok(None) => Err(said(Value::Null)),
        Err(fault) => Err(faulted(fault)),
    })
}

/// The lines that can be drawn from one card of the open view.
#[derive(Clone, Debug)]
pub(super) struct Lines {
    of: Asked,
    view: String,
    from: usize,
    cards: Vec<Card>,
    near: CardsNear,
    make: Make,
}

/// What a line of the view makes.
#[derive(Clone, Debug)]
enum Make {
    /// A connection of the model, with these cards; with every card where none are said.
    Line(Option<HashSet<String>>),
    /// On a flow: the connection the next step goes along, by the card at its other end; `true`: back.
    Step(HashMap<String, (String, bool)>),
    /// On a diagram of an interaction: the ends of the next message.
    Message,
}

/// What a line that ends on a card makes (`lineDrawn`).
enum Made<'l> {
    Line,
    Step(&'l str, bool),
    Message,
    Refused(String),
    Nothing,
}

impl Lines {
    /// None where the view shows no such card.
    fn of(
        session: &Session,
        opened: &Opened,
        card: &str,
        measure: &Measure,
    ) -> Result<Option<Lines>, Fault> {
        let (ws, view) = (&opened.workspace, opened.view());
        let boxes = card_boxes(session, opened, measure)?;
        let Some(from) = boxes.get_index_of(card) else {
            return Ok(None);
        };
        did(ws.model.objects.len());
        let mut objects: HashMap<&str, &ModelObject> = HashMap::default();
        for object in &ws.model.objects {
            objects.entry(object.id.as_str()).or_insert(object);
        }
        let (mut cards, mut places) = (Vec::new(), Vec::new());
        for (id, rect) in boxes {
            let object = objects.get(id.as_str()).copied();
            let note = crate::boxes::is_sticky_note(object);
            places.push(Place {
                rect,
                over: note || crate::uml::is_port(object),
            });
            cards.push(Card {
                name: object.map_or_else(|| id.clone(), |o| o.name.clone()),
                kind: object.map_or_else(String::new, |o| o.kind.clone()),
                id,
                note,
                rect,
            });
        }
        let ids = cards.iter().map(|card| card.id.as_str());
        let make = if view.flow.is_some() {
            Make::Step(steps_of(ws, view, card))
        } else if crate::communication::is_communication_view(Some(view))
            || matches!(
                crate::overview::interaction_notation(view),
                Some("umlSequence" | "umlTiming")
            )
        {
            Make::Message
        } else {
            Make::Line(connectable_within(ws, view, card, ids))
        };
        Ok(Some(Lines {
            of: Asked::now(session),
            view: view.id.clone(),
            from,
            near: CardsNear::new(places),
            cards,
            make,
        }))
    }

    /// Whether they are those of this card as the session is now.
    fn are_still(&self, session: &Session, card: &str) -> bool {
        self.cards[self.from].id == card && self.of.is_still(session)
    }

    fn made(&self, to: usize) -> Made<'_> {
        let (from, to) = (&self.cards[self.from], &self.cards[to]);
        let itself = from.id == to.id;
        match &self.make {
            Make::Message => Made::Message,
            Make::Line(with) => {
                if with.as_ref().is_none_or(|with| with.contains(&to.id)) {
                    Made::Line
                } else if !itself {
                    Made::Refused(OUTSIDE.into())
                } else {
                    Made::Nothing
                }
            }
            Make::Step(_) if itself => Made::Nothing,
            Make::Step(along) => match along.get(&to.id) {
                Some((connection, back)) => Made::Step(connection, *back),
                None => Made::Refused(format!(
                    "\"{}\" and \"{}\" are not connected. A step goes along a connection: connect them on a diagram of the model first.",
                    from.name, to.name
                )),
            },
        }
    }

    fn end(&self, o: &mut Said) -> Result<End, String> {
        let (to, left): (Point, bool) = (o.of("to")?, o.yes("left")?);
        Ok(end_at(&self.near, self.from, to, left))
    }

    /// `LineHeld` of js/canvas.ts.
    fn held(&self, end: End) -> Value {
        let from = handle_of(&self.cards[self.from].rect);
        let mut answer = json!({ "from": from, "to": end.to, "left": end.left });
        let Some(over) = end.over else { return answer };
        answer["over"] = json!(self.cards[over].id);
        match self.made(over) {
            Made::Line => answer["makes"] = json!("line"),
            Made::Step(..) => answer["makes"] = json!("step"),
            Made::Message => answer["makes"] = json!("message"),
            Made::Refused(words) => answer["refused"] = json!(words),
            Made::Nothing => {}
        }
        answer
    }

    /// `connectTargets`: every other card but the notes; from a note there is no "Connect to…".
    fn targets(&self) -> Value {
        if self.cards[self.from].note {
            return Value::Null;
        }
        let others = self.cards.iter().enumerate();
        let others = others.filter(|(at, card)| *at != self.from && !card.note);
        others
            .map(|(_, card)| json!({ "id": card.id, "name": card.name, "kind": card.kind }))
            .collect()
    }
}

/// `flowSteppable`, those of one card by the card at the other end: the first that runs that way,
/// else the first that runs back.
fn steps_of(
    ws: &Workspace,
    view: &crate::model::View,
    card: &str,
) -> HashMap<String, (String, bool)> {
    let shows =
        |id: &str| crate::boxes::object(ws, id).is_some() && crate::opened::can_show(ws, view, id);
    let mut along: HashMap<String, (String, bool)> = HashMap::default();
    for back in [false, true] {
        for c in &ws.model.connections {
            let (near, far) = if back {
                (&c.to, &c.from)
            } else {
                (&c.from, &c.to)
            };
            if near == card && !along.contains_key(far) && shows(near) && shows(far) {
                along.insert(far.clone(), (c.id.clone(), back));
            }
        }
    }
    along
}

/// `{do: "connect", card, to, left?}` → `LineHeld`; `{do: "connected", card, to, left?, at?}`, or with
/// `onto` the card picked from "Connect to…" → `LineDropped`; `{do: "connectTargets", card}` → the
/// cards it lists. `null` where no line starts at the card: it is not shown, or the diagram is locked. In
/// the rounds of `text_layout` where the cards stand as a sequence has them.
pub(super) fn step_json(session: &mut Session, what: &str, o: &mut Said) -> Result<String, String> {
    let card: String = o.of("card")?;
    if session.locked {
        return Ok(said(Value::Null));
    }
    let kept = session.lines.take();
    let kept = kept.filter(|lines| lines.are_still(session, &card));
    let lines = match kept {
        Some(lines) => lines,
        None => match made_anew(session, o, |session, opened, measure| {
            Lines::of(session, opened, &card, measure)
        })? {
            Ok(lines) => lines,
            Err(answer) => return Ok(answer),
        },
    };
    let answer = match what {
        "connect" => lines.held(lines.end(o)?),
        "connectTargets" if cfg!(feature = "full") => lines.targets(),
        _ => return dropped(session, &lines, o),
    };
    session.lines = Some(lines);
    Ok(said(answer))
}

/// A line let go: the connection is made where the client's clock is given (`at`), as a card's drop is.
fn dropped(session: &mut Session, lines: &Lines, o: &mut Said) -> Result<String, String> {
    let picked: Option<String> = o.maybe("onto")?;
    let over = match &picked {
        Some(onto) => lines.cards.iter().position(|card| card.id == *onto),
        None => lines.end(o)?.over,
    };
    let at: Option<String> = o.maybe("at")?;
    let Some(over) = over else {
        return Ok(said(json!({})));
    };
    let (from, to) = (&lines.cards[lines.from].id, &lines.cards[over].id);
    Ok(said(match lines.made(over) {
        Made::Step(connection, back) => {
            json!({ "step": { "connection": connection, "back": back } })
        }
        Made::Message => json!({ "message": { "from": from, "to": to } }),
        Made::Refused(words) => json!({ "refused": words }),
        Made::Nothing => json!({}),
        Made::Line => {
            let event = json!({ "type": "connected", "view": lines.view, "from": from, "to": to });
            match at {
                None => json!({ "event": event }),
                Some(at) => match connected(session, &event, &at) {
                    Ok(answer) => answer,
                    Err(Fault::Refused(words)) => json!({ "refused": words }),
                    Err(fault) => return Ok(faulted(fault)),
                },
            }
        }
    }))
}

/// The change made: the line it brought onto the view, by its id.
fn connected(session: &mut Session, event: &Value, at: &str) -> Result<Value, Fault> {
    session.commit(event, at)?;
    session.settle();
    let opened = session.opened()?;
    Ok(json!({ "line": opened.view().connections.last() }))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::session::look::look_json;
    use crate::session::{event_json, free_json, open_json, set_json};
    use crate::work::tests::{large, work_of};

    fn asked(ask: fn(&str) -> String, input: Value) -> Value {
        serde_json::from_str(&ask(&input.to_string())).expect("an answer")
    }

    /// A line is drawn at the cost of what is near the hand; what the view has is gone through as it
    /// starts, and again only where the workspace or the view is another.
    #[test]
    fn a_step_of_a_line_costs_what_is_near_the_hand() {
        let costs = |systems: usize| {
            let handle = asked(open_json, json!({ "base": large(systems) }))["handle"].clone();
            asked(set_json, json!({ "handle": handle, "view": "root" }));
            let line = |x: f64, y: f64| {
                let step = json!({ "handle": handle, "do": "connect", "card": "system1", "to": { "x": x, "y": y }, "left": true });
                asked(look_json, step)
            };
            let start = work_of(|| drop(line(700.0, 60.0)));
            let steps = work_of(|| {
                for step in 0..50 {
                    line(700.0 + 10.0 * step as f64, 60.0);
                }
            });
            assert_eq!(line(700.0, 60.0)["over"], "system2");
            let renamed = json!({ "type": "objectRenamed", "object": "system2", "name": "Other" });
            asked(
                event_json,
                json!({ "handle": handle, "event": renamed, "at": "2026-12-23T10:00:00.000Z" }),
            );
            let anew = work_of(|| drop(line(700.0, 60.0)));
            asked(set_json, json!({ "handle": handle, "locked": true }));
            assert_eq!(line(700.0, 60.0), Value::Null);
            free_json(&json!({ "handle": handle }).to_string());
            (start, steps, anew)
        };
        let ((start, steps, anew), (more, as_many, _)) = (costs(24), costs(96));
        assert!(more > 3 * start && anew >= start, "{start}, {more}, {anew}");
        assert_eq!(steps, as_many);
        assert!(steps < 50 * 8, "{steps} cards looked at in 50 steps");
    }
}
