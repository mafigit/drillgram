//! What a hand does to the open view of a session beside looking at it (#119): a card pulled at a
//! corner or a side and let go (J68), where a card asked for nowhere in particular goes so that it is
//! seen (J124), and what the button that deletes says. The rules are the canvas's
//! (`crate::canvas::resize`, `place`, `deletion`; apps/web `components/canvas/` cardResize.ts,
//! cardPlace.ts), here with what the session knows.

use std::collections::HashSet;

use serde_json::{Value, json};

use super::look::{Selection, card_boxes, faulted, shown_of};
use super::places::{SNAP_GRID, attached, frame_stays_clear, on_the_grid};
use super::{Fault, Opened, Session, read};
use crate::boxes::{CARD_GAP, card_size, find_view, object};
use crate::canvas::deletion::deletion_title;
use crate::canvas::fit::Camera;
use crate::canvas::place::{InSight, Round, place_in_sight};
use crate::canvas::resize::{Grip, landed_box, pulled_box, takes_size};
use crate::canvas::{Said, said};
use crate::frames::{Rect, card_box, group_frames_stay_clear, sticky_notes};
use crate::model::{ModelObject, Point, Size};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds, in_the_enclosings_way};
use crate::scene::frames::{frame_ports, framed_of, group_frames_of};
use crate::text::Measure;
use crate::text::ask::{GivenWidths, measured, needs_json};
use crate::text::card::{CardText, card_fits};

/// What a card says of its object, to measure it by.
fn text_of(object: &ModelObject) -> CardText {
    CardText {
        name: object.name.clone(),
        kind: object.kind.clone(),
        description: object.description.clone(),
        technology: object.technology.clone(),
        external: object.external,
        icons: object.icons.as_ref().map_or(0, |icons| icons.len() as u32),
        shape: object.shape.clone(),
        columns: object.columns.as_ref().map(|columns| json!(columns)),
        uml: object.uml.clone(),
        sysml: object.sysml.clone(),
    }
}

/// Whether all of a card's text shows at a size (`cardFits`); where the core does not lay the text
/// out at a size, whether the room it needs fits in it, as an import asks it then.
fn fits(measure: &Measure, text: &CardText, size: Size) -> Result<bool, Fault> {
    card_fits(measure, text, size).or_else(|_| {
        let room = super::edit::room_of(measure, text)?;
        Ok(room.width <= size.width && room.height <= size.height)
    })
}

/// The card that is asked for, where it can be resized: not a port, nor a card that is not shown,
/// nor any on a diagram that is locked.
fn resizable<'o>(session: &Session, opened: &'o Opened, card: &String) -> Option<&'o ModelObject> {
    let (ws, view) = (&opened.workspace, opened.view());
    if session.locked {
        return None;
    }
    let hidden = read::hidden_of(ws, &session.lens);
    let there = shown_of(
        ws,
        view,
        &hidden,
        session.notes_hidden,
        std::slice::from_ref(card),
    );
    if there.is_empty() {
        return None;
    }
    object(ws, card).filter(|object| !crate::uml::is_port(Some(object)))
}

/// A card pulled: the box it is shown with, `last` where its text would not show whole.
fn pulled(
    session: &Session,
    opened: &Opened,
    o: &mut Said,
    measure: &Measure,
) -> Result<Result<Value, Fault>, String> {
    let card: String = o.of("card")?;
    let (grip, from, to): (Grip, Point, Point) = (o.of("grip")?, o.of("from")?, o.of("to")?);
    let last: Option<Rect> = o.maybe("last")?;
    let Some(object) = resizable(session, opened, &card) else {
        return Ok(Ok(Value::Null));
    };
    let was = match card_boxes(session, opened, measure) {
        Ok(boxes) => boxes.get(&card).copied(),
        Err(fault) => return Ok(Err(fault)),
    };
    let Some(was) = was else {
        return Ok(Ok(Value::Null));
    };
    let last = last.unwrap_or(was);
    let next = pulled_box(was, grip, from, to);
    let size = |b: Rect| Size {
        width: b.width,
        height: b.height,
    };
    let text = text_of(object);
    let taken = takes_size(size(last), size(next), |size| fits(measure, &text, size));
    Ok(taken.map(|taken| json!(if taken { next } else { last })))
}

/// Where a card let go lies, and what that changes (`resizedCard`).
struct Landed {
    lies: Rect,
    event: Option<Value>,
    refused: Option<String>,
}

fn landed(
    opened: &Opened,
    object: &ModelObject,
    to: Rect,
    measure: &Measure,
) -> Result<Landed, Fault> {
    let (ws, view, id) = (&opened.workspace, opened.view(), object.id.as_str());
    let text = text_of(object);
    let was = card_box(view, id);
    let lies = landed_box(was, to, |size| fits(measure, &text, size))?;
    let stays = Landed {
        lies: was,
        event: None,
        refused: None,
    };
    let sized = lies.width != was.width || lies.height != was.height;
    let placed = lies.x != was.x || lies.y != was.y;
    if !sized && !placed {
        return Ok(stays);
    }
    let place = Point {
        x: lies.x,
        y: lies.y,
    };
    let size = Size {
        width: lies.width,
        height: lies.height,
    };
    let mut changed = view.clone();
    changed.positions.insert(id.to_string(), place);
    changed
        .sizes
        .get_or_insert_with(Default::default)
        .insert(id.to_string(), size);
    let clear = || {
        let before = in_the_enclosings_way(ws, view);
        frame_stays_clear(opened, id, place, Some(size))
            && group_frames_stay_clear(view, &changed, &sticky_notes(ws))
            && in_the_enclosings_way(ws, &changed)
                .iter()
                .all(|card| before.contains(card))
    };
    let mut event = json!({ "type": "cardResized", "view": view.id, "object": id, "size": size });
    if placed {
        event["to"] = json!(place);
    }
    let applies = clear()
        && matches!(
            crate::events::apply_event(ws, &event)?,
            std::borrow::Cow::Owned(_)
        );
    if applies {
        return Ok(Landed {
            lies,
            event: Some(event),
            ..stays
        });
    }
    let refused = sized.then(|| {
        let name = &object.name;
        format!("\"{name}\" would reach into another card at that size, so it keeps its size.")
    });
    Ok(Landed { refused, ..stays })
}

/// `do: "pull"`, in the rounds of `text_layout`.
pub(super) fn pull_json(
    session: &Session,
    opened: &Opened,
    o: &mut Said,
    widths: &GivenWidths,
    forget: bool,
) -> Result<String, String> {
    let (answer, needs) = measured(widths, forget, |measure| {
        pulled(session, opened, o, measure)
    })?;
    if !needs.is_empty() {
        return Ok(needs_json(needs));
    }
    Ok(answer?.map_or_else(faulted, said))
}

/// `do: "resize"`, in the rounds of `text_layout`: a card let go is changed where the client's clock
/// is given (`at`), after the last round.
pub(super) fn resize_json(
    session: &mut Session,
    opened: &Opened,
    o: &mut Said,
    widths: &GivenWidths,
    forget: bool,
) -> Result<String, String> {
    let (card, to): (String, Rect) = (o.of("card")?, o.of("box")?);
    let at: Option<String> = o.maybe("at")?;
    let Some(object) = resizable(session, opened, &card) else {
        return Ok(said(Value::Null));
    };
    let (landed, needs) = measured(widths, forget, |measure| {
        landed(opened, object, to, measure)
    })?;
    if !needs.is_empty() {
        return Ok(needs_json(needs));
    }
    let landed = match landed {
        Ok(landed) => landed,
        Err(fault) => return Ok(faulted(fault)),
    };
    if let (Some(event), Some(at)) = (&landed.event, &at) {
        if let Err(fault) = session.commit(event, at) {
            return Ok(faulted(fault));
        }
        session.settle();
    }
    let mut answer = json!({ "box": landed.lies, "resized": landed.event.is_some() });
    if let Some(words) = landed.refused {
        answer["refused"] = json!(words);
    }
    Ok(said(answer))
}

/// What the button that deletes says it deletes (`deletionTitle`).
pub(super) fn title_of_deletion(session: &Session, opened: &Opened) -> String {
    let (ws, selection) = (&opened.workspace, &session.look.selection);
    let line = match selection {
        Selection::Line(line) => ws.model.connections.iter().find(|c| c.id == *line),
        _ => None,
    };
    deletion_title(
        ws,
        selection.cards(),
        line.map(|c| (c.from.as_str(), c.to.as_str())),
    )
}

/// The canvas a new card is to be seen on, and the card itself as the `objectAdded` that adds it.
struct PlaceAsked {
    event: Value,
    canvas: Size,
    panels: Vec<Rect>,
    added: Option<String>,
}

impl PlaceAsked {
    fn read(o: &mut Said) -> Result<PlaceAsked, String> {
        Ok(PlaceAsked {
            event: o.of("event")?,
            canvas: o.of("canvas")?,
            panels: o.list("panels")?,
            added: o.maybe("added")?,
        })
    }
}

/// `do: "placeNew"`, in the rounds of `text_layout`.
pub(super) fn place_new_json(
    session: &Session,
    opened: &Opened,
    o: &mut Said,
    widths: &GivenWidths,
    forget: bool,
) -> Result<String, String> {
    let asked = PlaceAsked::read(o)?;
    let (answer, needs) = measured(widths, forget, |measure| {
        place_new(session, opened, &asked, measure)
    })?;
    if !needs.is_empty() {
        return Ok(needs_json(needs));
    }
    Ok(answer.map_or_else(faulted, said))
}

/// `newCardPlace`: beside the card that is selected, else the one added last, else the last there is,
/// or in the middle of the canvas, in sight and clear of what is there. Nothing where the diagram places
/// its cards itself, nor while the view has no camera.
fn place_new(
    session: &Session,
    opened: &Opened,
    asked: &PlaceAsked,
    measure: &Measure,
) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let nothing = Ok(json!({}));
    let Some(camera) = session.look.camera() else {
        return nothing;
    };
    if asked.event.get("type").and_then(Value::as_str) != Some("objectAdded")
        || view.flow.is_some()
        || view.interaction.is_some()
        || view.context.is_some()
    {
        return nothing;
    }
    let trial = crate::events::apply_event(ws, &asked.event)?;
    let Some(after) = find_view(&trial, &view.id) else {
        return nothing;
    };
    let new = after
        .positions
        .keys()
        .find(|id| !view.positions.contains_key(*id));
    let Some(id) = new else { return nothing };
    let size = card_size(after, id);
    let inside = framed_of(ws, view).is_some();
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    let own = |card: &str| {
        view.positions.contains_key(card)
            && !attached(opened, &on_frame, card)
            && (!inside || holds(ws, view, card))
    };
    let selected = match session.look.selection.cards() {
        [one] => Some(one.as_str()),
        _ => None,
    };
    let last = view
        .positions
        .keys()
        .rev()
        .map(String::as_str)
        .find(|card| own(card));
    let beside = [selected, asked.added.as_deref(), last]
        .into_iter()
        .flatten()
        .find(|card| own(card));
    let (canvas, Camera { x, y, zoom }) = (asked.canvas, camera);
    let wanted = match beside {
        // As far right of it as the diagram's own places are apart: room for a line's label.
        Some(card) => {
            let b = card_box(view, card);
            Point {
                x: b.x + b.width + 5.0 * SNAP_GRID,
                y: b.y,
            }
        }
        // The first part of an opened box goes where its empty frame stands.
        None if inside => return nothing,
        None => Point {
            x: (canvas.width / 2.0 - x) / zoom - size.width / 2.0,
            y: (canvas.height / 2.0 - y) / zoom - size.height / 2.0,
        },
    };
    let usual = on_the_grid(wanted);
    let boxes = card_boxes(session, opened, measure)?;
    let frames = group_frames_of(view, &boxes, &sticky_notes(ws));
    let around = if inside {
        Round {
            top: FRAME_TOP,
            side: FRAME_SIDE,
            bottom: FRAME_BOTTOM,
        }
    } else {
        Round::default()
    };
    let sight = InSight {
        usual,
        size,
        cards: view
            .positions
            .keys()
            .filter(|card| !attached(opened, &on_frame, card))
            .map(|card| card_box(view, card))
            .chain(frames.iter().map(|frame| frame.rect))
            .collect(),
        gap: CARD_GAP,
        camera,
        room: canvas,
        panels: asked.panels.clone(),
        grid: SNAP_GRID,
        around,
        // Beside a card a row stays a row: past the edge of the canvas the view goes to it.
        beyond: beside.is_some(),
    };
    let allowed = |p: Point| !inside || frame_stays_clear(opened, id, p, Some(size));
    let Some(at) = place_in_sight(&sight, allowed) else {
        return Ok(json!({ "at": usual, "unseen": true }));
    };
    let (left, top) = (at.x * zoom + x, at.y * zoom + y);
    let on_canvas = left >= 0.0
        && top >= 0.0
        && left + size.width * zoom <= canvas.width
        && top + size.height * zoom <= canvas.height;
    let mut answer = json!({ "at": at });
    if !on_canvas {
        answer["unseen"] = json!(true);
    }
    Ok(answer)
}
