//! Cards dragged by hand (#119; apps/web `session/drag.ts`, and what `DiagramEditor.vue` leaves to Vue
//! Flow): where the hand has them, where the one alone would land (`landing.rs` says), what is in line with them, the
//! frames around them meanwhile, and the one change that letting them go makes.
//!
//! A step of a drag is worked out from where the drag began and where the pointer is, never from the
//! step before: the cards are held as Vue Flow's `XYDrag` holds them with the props the editor gives
//! it (`snap-to-grid`, a grid of 20).

use std::borrow::Cow;
use std::collections::HashSet;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::arrange::Arranging;
use super::by_hand::resizable;
use super::landing::{landed, landing_place};
use super::look::{card_boxes, faulted, placed_by_sequence, shown_of};
use super::places::{on_the_grid, unsigned_zero};
use super::{Fault, Opened, Session, read};
use crate::boxes::{card_size, is_sticky_note, notes_on, object};
use crate::canvas::alignment::{Guide, gaps_for, guides_for, sizes_for};
use crate::canvas::{Said, said};
use crate::frames::{Rect, card_box, sticky_notes};
use crate::js::round;
use crate::model::{Point, View};
use crate::overview::interaction_notation;
use crate::scene::frame_lines::frame_lines_of;
use crate::scene::frames::{
    CardBoxes, GroupFrame, boundary_of, enclosure_of, frame_ports, group_frames_of,
};
use crate::scene::geometry::centre_of;
use crate::scene::lines::lines_of_view;
use crate::text::Measure;
use crate::text::ask::{GivenWidths, measured, needs_json};

/// What moves the cards.
enum Way {
    /// The pointer, from where it was as the drag began to where it is.
    Pointer { from: Point, to: Point },
    /// Shift and an arrow key: so far, from where the cards are (`moveByKey`).
    Step(Point),
}

impl Way {
    fn read(o: &mut Said) -> Result<Way, String> {
        Ok(match o.maybe("by")? {
            Some(by) => Way::Step(by),
            None => Way::Pointer {
                from: o.of("from")?,
                to: o.of("to")?,
            },
        })
    }

    /// Where cards that stood there are held.
    fn held(&self, were: &[Point]) -> Vec<Point> {
        let at = |x: f64, y: f64| unsigned_zero(Point { x, y });
        let (from, to) = match self {
            Way::Step(by) => return were.iter().map(|p| at(p.x + by.x, p.y + by.y)).collect(),
            Way::Pointer { from, to } => (from, to),
        };
        // `distance` of `getDragItems`: from the card's corner to the pointer.
        let next = |p: &Point| Point {
            x: to.x - (from.x - p.x),
            y: to.y - (from.y - p.y),
        };
        let first = match were {
            [one] => return vec![on_the_grid(next(one))],
            [first, ..] => next(first),
            [] => return Vec::new(),
        };
        // Several go by the step of the grid that brings the first of them onto it (`calculateSnapOffset`).
        let on_grid = on_the_grid(first);
        let (x, y) = (on_grid.x - first.x, on_grid.y - first.y);
        let steps = were.iter().map(next);
        steps.map(|p| at(round(p.x + x), round(p.y + y))).collect()
    }
}

fn is_note(opened: &Opened, id: &str) -> bool {
    is_sticky_note(object(&opened.workspace, id))
}

/// Whether the view puts its lifelines in columns (J107) or bands (J115).
fn is_lifelines(view: &View) -> bool {
    matches!(
        interaction_notation(view),
        Some("umlSequence" | "umlTiming")
    )
}

/// The cards a hand on this one moves, in the order they are drawn (`movingWith`): it alone, or with
/// it all that are selected; none where it stays put, nor on a diagram that is locked.
fn moving(session: &Session, opened: &Opened, card: &String) -> Vec<String> {
    let (ws, view) = (&opened.workspace, opened.view());
    if session.locked {
        return Vec::new();
    }
    let selected = session.look.selection.cards();
    let among = if selected.contains(card) {
        selected
    } else {
        std::slice::from_ref(card)
    };
    let hidden = read::hidden_of(ws, &session.lens);
    let mut there = shown_of(ws, view, &hidden, session.notes_hidden, among);
    // A card of a flow drawn as a sequence stands where the sequence puts it.
    let stay = placed_by_sequence(ws, view);
    there.retain(|id| !stay.contains(id));
    if there.contains(card) {
        there
    } else {
        Vec::new()
    }
}

/// `notesAlong`: what is stuck on cards held, moved the same way; not what is held itself.
fn stuck_along(view: &View, held: &[(String, Point)]) -> IndexMap<String, Point> {
    let mut along = IndexMap::new();
    if view.attached.is_none() {
        return along;
    }
    let dragged: HashSet<&str> = held.iter().map(|(id, _)| id.as_str()).collect();
    for (id, at) in held {
        let Some(from) = view.positions.get(id) else {
            continue;
        };
        for note in notes_on(view, id) {
            if let Some(was) = view.positions.get(&note)
                && !dragged.contains(note.as_str())
            {
                let to = Point {
                    x: was.x + at.x - from.x,
                    y: was.y + at.y - from.y,
                };
                along.insert(note, to);
            }
        }
    }
    along
}

/// `cardUnderNote`: the card a sticky note at a place would be stuck on, the smallest under its middle.
fn card_under_note(opened: &Opened, note: &str, at: Point) -> Option<String> {
    let view = opened.view();
    let size = card_size(view, note);
    let middle = centre_of(&Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    });
    let mut found: Option<(&String, f64)> = None;
    for id in view.positions.keys().filter(|id| *id != note) {
        let b = card_box(view, id);
        let under = middle.x >= b.x
            && middle.x <= b.x + b.width
            && middle.y >= b.y
            && middle.y <= b.y + b.height;
        let area = b.width * b.height;
        if under && found.is_none_or(|(_, least)| area < least) && !is_note(opened, id) {
            found = Some((id, area));
        }
    }
    found.map(|(id, _)| id.clone())
}

/// Cards held by a hand: what a drag shows and a drop is worked out from (`LandingContext`, with
/// the cards where they are held).
struct Held<'a> {
    opened: &'a Opened,
    lead: &'a str,
    cards: Vec<(String, Point)>,
    along: IndexMap<String, Point>,
    /// Where the view draws its cards, and where they are shown now.
    drawn: CardBoxes,
    shown: CardBoxes,
    notes: HashSet<String>,
    ctx: Arranging<'a>,
}

/// The cards by this one taken where a hand has them; none where the card stays put.
fn with_held<T>(
    session: &Session,
    opened: &Opened,
    (lead, way): (&String, &Way),
    measure: &Measure,
    made: impl FnOnce(&Held) -> Result<T, Fault>,
) -> Result<Option<T>, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let ids = moving(session, opened, lead);
    if ids.is_empty() {
        return Ok(None);
    }
    let drawn = card_boxes(session, opened, measure)?;
    let were: Vec<Point> = ids.iter().map(|id| drawn[id].at()).collect();
    let cards: Vec<(String, Point)> = ids.into_iter().zip(way.held(&were)).collect();
    // A lifeline goes to its column or band when it is let go: nothing goes along until then.
    let lifeline = is_lifelines(view) && !is_note(opened, lead);
    let along = if lifeline && matches!(way, Way::Pointer { .. }) {
        IndexMap::new()
    } else {
        stuck_along(view, &cards)
    };
    let mut shown = drawn.clone();
    let mut show = |id: &str, at: Point| {
        if let Some(b) = shown.get_mut(id) {
            (b.x, b.y) = (at.x, at.y);
        }
    };
    for (id, at) in &cards {
        show(id, *at);
    }
    for (id, at) in &along {
        show(id, *at);
    }
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    read::with_scene_input(session, opened, measure, |input| {
        let lines = lines_of_view(ws, &view.id, &input.reader.hidden);
        let sequence = crate::scene::sequence::sequence_of_view(ws, view, input.label_size);
        let laid = sequence.as_ref().map(|s| s.boundary);
        let frame = boundary_of(
            ws,
            view,
            &shown,
            &lines,
            &input.routes,
            input.label_size,
            laid,
        );
        let boundary = frame.map(|frame| frame.rect());
        // The ports of the opened box go with its frame, but for those held (`framePortPlaces`).
        if let Some(frame) = boundary
            && sequence.is_none()
        {
            for id in &on_frame {
                let held = cards.iter().any(|(card, _)| card == id) || along.contains_key(*id);
                if !held && let Some(b) = shown.get_mut(*id) {
                    let at =
                        crate::uml::port_place(frame, card_size(view, id), view.positions[*id]);
                    (b.x, b.y) = (at.x, at.y);
                }
            }
        }
        let enclosure = enclosure_of(ws, view, boundary, &shown);
        let named: Vec<(&str, &str)> = shown.keys().map(|id| (id.as_str(), "")).collect();
        let ctx = Arranging {
            ws,
            view,
            frame_lines: frame_lines_of(ws, view, &named, &lines),
            lines,
            boundary,
            enclosure_rect: enclosure.as_ref().map(|one| one.rect),
            enclosure: enclosure.map(|one| one.members.into_iter().collect()),
            label_size: input.label_size,
            short: false,
        };
        let held = Held {
            opened,
            lead,
            cards,
            along,
            drawn,
            shown,
            notes: sticky_notes(ws),
            ctx,
        };
        made(&held).map(Some)
    })
}

impl Held<'_> {
    fn view(&self) -> &View {
        self.opened.view()
    }

    /// The one card dragged by itself.
    fn only(&self) -> Option<(&str, Point)> {
        match &self.cards[..] {
            [(id, at)] => Some((id, *at)),
            _ => None,
        }
    }

    /// What is in line with cards where a drag shows them (`linedUp`): each against those that stay.
    fn lined_up(&self, moving: &[(&str, Point)]) -> (Vec<Guide>, Vec<Guide>) {
        let view = self.view();
        let dragged: HashSet<&str> = moving.iter().map(|(id, _)| *id).collect();
        let others: Vec<Rect> = (view.positions.keys())
            .filter(|id| !dragged.contains(id.as_str()))
            .map(|id| card_box(view, id))
            .collect();
        let of = |lines: fn(&Rect, &[Rect]) -> Vec<Guide>| {
            let mut once: Vec<Guide> = Vec::new();
            for (id, at) in moving {
                let size = card_size(view, id);
                let card = Rect {
                    x: at.x,
                    y: at.y,
                    width: size.width,
                    height: size.height,
                };
                for line in lines(&card, &others) {
                    // The same line found for two cards is drawn once.
                    if !once.contains(&line) {
                        once.push(line);
                    }
                }
            }
            once
        };
        (of(guides_for), of(gaps_for))
    }

    /// What is shown while the cards are held (`draggedCards`): `CardsHeld` of js/canvas.ts.
    fn dragged(&self) -> Result<Value, Fault> {
        let view = self.view();
        let each = self.cards.iter().map(|(id, at)| (id, at));
        let cards = each.chain(&self.along);
        let cards: Vec<Value> = cards
            .map(|(id, at)| json!({ "card": id, "at": at }))
            .collect();
        let mut answer = json!({ "cards": cards });
        let lifeline = is_lifelines(view) && !is_note(self.opened, self.lead);
        let mut shown: Vec<(&str, Point)> = Vec::new();
        if let Some((id, at)) = self.only().filter(|_| !lifeline) {
            let over = is_note(self.opened, id)
                .then(|| card_under_note(self.opened, id, at))
                .flatten();
            // A note let go on a card stays right where it is let go: on anything.
            let lands = if over.is_some() {
                on_the_grid(at)
            } else {
                landing_place(&self.ctx, self.opened, id, at, true)?
            };
            answer["lands"] = json!(lands);
            if let Some(over) = over {
                answer["over"] = json!(over);
            }
            shown.push((id, lands));
        } else if !lifeline {
            shown.extend(self.cards.iter().map(|(id, at)| (id.as_str(), *at)));
        }
        let (guides, gaps) = self.lined_up(&shown);
        answer["guides"] = json!(guides);
        answer["gaps"] = json!(gaps);
        let mut frames = json!({});
        if let Some(frame) = self.ctx.boundary {
            frames["frame"] = json!(frame);
        }
        if let Some(around) = &self.ctx.enclosure_rect {
            frames["enclosing"] = json!(around);
        }
        let groups = group_frames_of(view, &self.shown, &self.notes);
        let framed = |group: GroupFrame| json!({ "group": group.id, "box": group.rect });
        frames["groups"] = groups.into_iter().map(framed).collect();
        answer["frames"] = frames;
        Ok(answer)
    }

    /// `lifelineDropped`: a lifeline let go takes the column (J107) or the band (J115) nearest to
    /// where it was let go; none where that is its own.
    fn lifeline_dropped(&self, id: &str, at: Point) -> Result<Option<Value>, Fault> {
        let (ws, view, sizes) = (self.ctx.ws, self.view(), self.ctx.label_size);
        let size = card_size(view, id);
        // Where each stands along the way they are in line, in the order of the interaction.
        let (order, middle): (Vec<(String, f64)>, f64) =
            if let Some(laid) = crate::scene::interaction::interaction_laid_of(ws, view, sizes)? {
                let lines = laid.lifelines.into_iter();
                let order = lines.map(|line| (line.id, line.x)).collect();
                (order, at.x + size.width / 2.0)
            } else if let Some(laid) = crate::scene::timing::timing_laid_of(ws, view, sizes)? {
                let bands = laid.bands.into_iter();
                let order = bands
                    .map(|band| (band.id, band.at.y + band.at.height / 2.0))
                    .collect();
                (order, at.y + size.height / 2.0)
            } else {
                return Ok(None);
            };
        let before = order
            .iter()
            .filter(|(line, along)| line != id && *along < middle)
            .count();
        let own = order.iter().position(|(line, _)| line == id);
        Ok((own != Some(before)).then(|| {
            json!({ "type": "lifelineMoved", "view": view.id, "object": id, "position": before })
        }))
    }

    /// `droppedCards`: the change letting go makes, one however many went along, or why none is made.
    fn dropped(&self) -> Result<Result<Option<Value>, &'static str>, Fault> {
        let view = self.view();
        let only = self.only();
        if is_lifelines(view) && !is_note(self.opened, &self.cards[0].0) {
            return Ok(Ok(match only {
                Some((id, at)) => self.lifeline_dropped(id, at)?,
                None => None,
            }));
        }
        // A sticky note let go over a card sticks on it, right there (J69). One that is stuck stays
        // stuck wherever it is moved.
        if let Some((id, at)) = only.filter(|(id, _)| is_note(self.opened, id))
            && let Some(on) = card_under_note(self.opened, id, at)
            && view.attached.as_ref().and_then(|a| a.get(id)) != Some(&on)
        {
            return Ok(Ok(Some(json!({
                "type": "noteAttached", "view": view.id, "note": id, "object": on, "to": on_the_grid(at),
            }))));
        }
        let moves = match landed(&self.ctx, self.opened, &self.cards)? {
            Ok(moves) => moves,
            Err(why) => return Ok(Err(why)),
        };
        let moves: Vec<Value> = moves
            .into_iter()
            .map(|(id, to)| json!({ "object": id, "to": to }))
            .collect();
        Ok(Ok(Some(
            json!({ "type": "objectsMoved", "view": view.id, "moves": moves }),
        )))
    }
}

/// `do: "drag"`, in the rounds of `text_layout`.
pub(super) fn drag_json(
    session: &Session,
    opened: &Opened,
    o: &mut Said,
    widths: &GivenWidths,
    forget: bool,
) -> Result<String, String> {
    let (card, way): (String, Way) = (o.of("card")?, Way::read(o)?);
    let (answer, needs) = measured(widths, forget, |measure| {
        with_held(session, opened, (&card, &way), measure, |held| {
            held.dragged()
        })
    })?;
    if !needs.is_empty() {
        return Ok(needs_json(needs));
    }
    Ok(answer.map_or_else(faulted, said))
}

/// What a drop comes to: the change, whether the workspace changes by it, why there is none, and
/// the cards that are shown elsewhere than they lie then.
struct Dropped {
    event: Option<Value>,
    refused: Option<&'static str>,
    moved: bool,
    glides: Vec<Value>,
}

fn dropped(
    session: &mut Session,
    opened: &Opened,
    (card, way): (&String, &Way),
    measure: &Measure,
) -> Result<Option<Dropped>, Fault> {
    let made = with_held(session, opened, (card, way), measure, |held| {
        // By the keyboard the cards are shown where they were until the change is made.
        let shown = match way {
            Way::Pointer { .. } => &held.shown,
            Way::Step(_) => &held.drawn,
        };
        Ok((held.dropped()?, shown.clone(), held.drawn.clone()))
    })?;
    let Some((event, shown, drawn)) = made else {
        return Ok(None);
    };
    let (event, refused) = match event {
        Ok(event) => (event, None),
        Err(why) => (None, Some(why)),
    };
    let after = match &event {
        None => None,
        Some(event) => match crate::events::apply_event(session.history.now(), event)? {
            Cow::Owned(after) => Some(after),
            Cow::Borrowed(_) => None,
        },
    };
    let lie = match &after {
        None => drawn,
        Some(after) => {
            let now = Opened {
                workspace: crate::boxes::open_view(after, &opened.view_id)?.into_owned(),
                view_id: opened.view_id.clone(),
            };
            card_boxes(session, &now, measure)?
        }
    };
    let glides = lie.iter().filter_map(|(id, to)| {
        let from = shown.get(id)?;
        let elsewhere = from.x != to.x || from.y != to.y;
        elsewhere.then(|| json!({ "card": id, "from": from.at(), "to": to.at() }))
    });
    Ok(Some(Dropped {
        glides: glides.collect(),
        moved: after.is_some(),
        event,
        refused,
    }))
}

/// `do: "drop"`, in the rounds of `text_layout`: the change is made where the client's clock is given
/// (`at`), after the last round.
pub(super) fn drop_json(
    session: &mut Session,
    opened: &Opened,
    o: &mut Said,
    widths: &GivenWidths,
    forget: bool,
) -> Result<String, String> {
    let (card, way): (String, Way) = (o.of("card")?, Way::read(o)?);
    let at: Option<String> = o.maybe("at")?;
    let (made, needs) = measured(widths, forget, |measure| {
        dropped(session, opened, (&card, &way), measure)
    })?;
    if !needs.is_empty() {
        return Ok(needs_json(needs));
    }
    let made = match made {
        Ok(Some(made)) => made,
        Ok(None) => return Ok(said(Value::Null)),
        Err(fault) => return Ok(faulted(fault)),
    };
    if let (Some(event), Some(at)) = (made.event.filter(|_| made.moved), &at) {
        if let Err(fault) = session.commit(&event, at) {
            return Ok(faulted(fault));
        }
        session.settle();
    }
    let mut answer = json!({ "moved": made.moved });
    if let Some(words) = made.refused {
        answer["refused"] = json!(words);
    }
    answer["glides"] = json!(made.glides);
    Ok(said(answer))
}

/// The sizes of a card being resized that were another than the card's at a step yet.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
struct Changed {
    width: bool,
    height: bool,
}

/// `do: "sameSizes"` (`resizing` and `sameSizes` of drag.ts): the marks of a card shown at `box` while
/// it is resized, for each size that was changed and is that of a card nearby. A sticky note is
/// compared with nothing.
pub(super) fn same_sizes(
    session: &Session,
    opened: &Opened,
    o: &mut Said,
) -> Result<Value, String> {
    let (card, now): (String, Rect) = (o.of("card")?, o.of("box")?);
    let before: Changed = o.maybe("changed")?.unwrap_or_default();
    if resizable(session, opened, &card).is_none() {
        return Ok(Value::Null);
    }
    let view = opened.view();
    let was = card_size(view, &card);
    let changed = Changed {
        width: before.width || now.width != was.width,
        height: before.height || now.height != was.height,
    };
    let notes = sticky_notes(&opened.workspace);
    let sizes = if notes.contains(&card) {
        Vec::new()
    } else {
        let others = view.positions.keys();
        let others = others.filter(|id| **id != card && !notes.contains(*id));
        let others: Vec<Rect> = others.map(|id| card_box(view, id)).collect();
        sizes_for(&now, &others, (changed.width, changed.height))
    };
    Ok(json!({ "changed": changed, "sizes": sizes }))
}
