//! Where a card a person drags lands, and what a pull on its handles makes of it (apps/web
//! session/landing.ts, #105), as the editor drags and resizes (J68, J174): the tools `drag_boxes`,
//! `where_box_lands` and `pull_box`, which a native editor asks. The open view, what it draws (the
//! context of "Arrange", `Arranging`) and the layout engine linked into the core.

use std::collections::HashSet;

use serde_json::{Value, json};
use tidy_layout::api::{Card, Position, SnapRequest};

use super::arrange::{Arranging, ENCLOSURE_CARD, FRAME_CARD, connection};
use super::blocks::{Link, nearest_place};
use super::edit::{changed, visible};
use super::places::{SNAP_GRID, attached, engine_card, frame_stays_clear, on_the_grid};
use super::schema::{Schema, id, moves, object, parse_args};
use super::{Answered, Fault, Opened, Session, refused};
use crate::boxes::{card_size, is_free_of};
use crate::frames::{Rect, group_frames_stay_clear, sticky_notes};
use crate::layout::{self, Failed};
use crate::model::{Point, Size, View, Workspace};
use crate::scene::frames::{frame_ports, framed_of};
use crate::text::Measure;
use crate::text::card::CardText;
use crate::text::roles::Role;

/// The tools of this module.
pub(super) const TOOLS: [&str; 3] = ["drag_boxes", "where_box_lands", "pull_box"];

/// Runs a tool of this module.
pub(super) fn run(
    session: &mut Session,
    tool: &str,
    args: Option<&Value>,
    at: &str,
    measure: &Measure,
) -> Answered {
    match tool {
        "drag_boxes" => drag_boxes(session, args, at, measure),
        "where_box_lands" => where_box_lands(session, args, measure),
        _ => pull_box(session, args, at, measure),
    }
}

/// The words when cards dragged together would take a frame over a card not in it.
const FRAME_IN_THE_WAY: &str =
    "A frame would run over a card that is not in it there, so the cards stay where they were.";
/// How many rings of the grid a dragged card looks for a free place in (`nearestPlace`'s reach).
const REACH: i64 = 60;

/// The view with some cards at other places and sizes.
fn changed_view(view: &View, changes: &[(&str, Point, Option<Size>)]) -> View {
    let mut out = view.clone();
    for (id, at, size) in changes {
        out.positions.insert(id.to_string(), *at);
        if let Some(size) = size {
            out.sizes
                .get_or_insert_with(Default::default)
                .insert(id.to_string(), *size);
        }
    }
    out
}

/// `enclosingStaysClear`: whether the boundary of the box around (J96) runs over no card it did not before.
fn enclosing_stays_clear(ws: &Workspace, view: &View, changed: &View) -> bool {
    let before: HashSet<String> = crate::opened::in_the_enclosings_way(ws, view)
        .into_iter()
        .collect();
    crate::opened::in_the_enclosings_way(ws, changed)
        .iter()
        .all(|id| before.contains(id))
}

/// `fitsOnView`: whether a card at a place keeps its gap to every other card.
fn fits_on_view(ws: &Workspace, view: &View, id: &str, at: Point) -> bool {
    if view.attached.as_ref().is_some_and(|a| a.contains_key(id)) {
        return true;
    }
    let nested = crate::nesting::nested_with(ws, view, id);
    let mut except: Vec<&str> = vec![id];
    except.extend(nested.iter().map(String::as_str));
    is_free_of(view, at, card_size(view, id), &except)
}

fn snapped(
    cards: Vec<Card>,
    links: &[Link],
    moving: &str,
    wanted: Point,
) -> Result<Option<Point>, Fault> {
    let asked = SnapRequest {
        cards,
        connections: links.iter().map(connection).collect(),
        moving: moving.to_string(),
        wanted: Position {
            x: wanted.x,
            y: wanted.y,
        },
        cell_size: Some(SNAP_GRID),
    };
    match layout::snap(asked) {
        Ok(place) => Ok(Some(Point {
            x: place.x,
            y: place.y,
        })),
        // The reference says it on the console and takes the place as it is.
        Err(Failed::Said(_)) => Ok(None),
        Err(Failed::Beyond(why)) => Err(Fault::Unported(why)),
    }
}

/// `cardsAround`: the cards in the way of one that is dropped, and that one: not what is stuck on
/// another card, nor the cards nested with it (SysML 4/10), which come along with it.
fn cards_around(opened: &Opened, id: &str) -> Vec<Card> {
    let (ws, view) = (&opened.workspace, opened.view());
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    let nested: HashSet<String> = crate::nesting::nested_with(ws, view, id)
        .into_iter()
        .collect();
    (view.positions.iter())
        .filter(|(card, _)| {
            *card == id || !(attached(opened, &on_frame, card) || nested.contains(*card))
        })
        .map(|(card, at)| {
            let size = card_size(view, card);
            engine_card(
                card,
                &Rect {
                    x: at.x,
                    y: at.y,
                    width: size.width,
                    height: size.height,
                },
            )
        })
        .collect()
}

/// `linesAmong`: lines as they run between the cards the engine is given: one to a port runs to the
/// card the port is stuck on, one to a part left out to the container it stands in; a line with an
/// end at none of the cards has no say.
fn lines_among(opened: &Opened, links: Vec<Link>, among: &dyn Fn(&str) -> bool) -> Vec<Link> {
    let (ws, view) = (&opened.workspace, opened.view());
    let nested = crate::nesting::nested_cards(ws, view);
    let stands_for = |id: &str| -> Option<String> {
        let mut at: Option<String> = Some(if among(id) {
            id.to_string()
        } else {
            view.attached
                .as_ref()
                .and_then(|a| a.get(id).cloned())
                .unwrap_or_else(|| id.to_string())
        });
        let mut steps = 0;
        while let Some(here) = at.as_deref() {
            if among(here) {
                break;
            }
            at = if steps < nested.len() {
                nested.get(here).cloned()
            } else {
                None
            };
            steps += 1;
        }
        at
    };
    (links.into_iter())
        .filter_map(|link| {
            let (from, to) = (stands_for(&link.from)?, stands_for(&link.to)?);
            (from != to).then_some(Link {
                from,
                to,
                label: link.label,
            })
        })
        .collect()
}

/// `bestPlace`: the free place the engine finds for a card wanted at a place, around the frame of
/// the opened box where it stands outside it, and around the box around that (J96).
fn best_place(ctx: &Arranging, opened: &Opened, id: &str, wanted: Point) -> Result<Point, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let fallback = Point {
        x: crate::js::round(wanted.x),
        y: crate::js::round(wanted.y),
    };
    let cards = cards_around(opened, id);
    let among = |others: Vec<Card>, links: Vec<Link>| -> Result<Point, Fault> {
        let ids: HashSet<String> = others.iter().map(|card| card.id.clone()).collect();
        let links = lines_among(opened, links, &|card: &str| ids.contains(card));
        Ok(snapped(others, &links, id, wanted)?.unwrap_or(fallback))
    };
    let framed = framed_of(ws, view).is_some();
    let frame = ctx.boundary.filter(|_| framed && !ctx.is_inside(id));
    if let (Some(_), Some(around), Some(members)) =
        (frame, ctx.enclosure_rect, ctx.enclosure.as_ref())
        && !members.contains(id)
    {
        let held = |card: &str| ctx.is_inside(card) || members.contains(card);
        let mut others: Vec<Card> = cards.into_iter().filter(|card| !held(&card.id)).collect();
        others.push(engine_card(ENCLOSURE_CARD, &around));
        let end = |card: String| {
            if card == FRAME_CARD || held(&card) {
                ENCLOSURE_CARD.to_string()
            } else {
                card
            }
        };
        let links = (ctx.around_the_frame().into_iter())
            .map(|link| Link {
                from: end(link.from),
                to: end(link.to),
                label: link.label,
            })
            .collect();
        return among(others, links);
    }
    if let Some(frame) = frame {
        let mut outside: Vec<Card> = cards
            .into_iter()
            .filter(|card| !ctx.is_inside(&card.id))
            .collect();
        outside.push(engine_card(FRAME_CARD, &frame));
        return among(outside, ctx.around_the_frame());
    }
    // A label gets room between its two cards.
    let links = ctx.lines.iter().map(|line| Link {
        from: line.from.clone(),
        to: line.to.clone(),
        label: ctx.label(line.label.as_deref()),
    });
    among(cards, links.collect())
}

/// `landingPlace`: where a dragged card lands. `alone`: it is dragged by itself.
pub(super) fn landing_place(
    ctx: &Arranging,
    opened: &Opened,
    id: &str,
    wanted: Point,
    alone: bool,
) -> Result<Point, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    if attached(opened, &on_frame, id) {
        return Ok(on_the_grid(wanted));
    }
    let place = best_place(ctx, opened, id, wanted)?;
    let inside = framed_of(ws, view).is_some() && ctx.is_inside(id);
    let notes = sticky_notes(ws);
    let clear = |at: &Point| {
        let moved = changed_view(view, &[(id, *at, None)]);
        (!inside || frame_stays_clear(opened, id, *at, None))
            && (!alone || group_frames_stay_clear(view, &moved, &notes))
            && (!alone || enclosing_stays_clear(ws, view, &moved))
    };
    if clear(&place) {
        return Ok(place);
    }
    let fits = |at: &Point| fits_on_view(ws, view, id, *at) && clear(at);
    Ok(nearest_place(wanted, REACH, fits).unwrap_or(view.positions[id]))
}

/// Every label measured first: the tools that ask the engine then ask the client once.
fn labels_measured(ctx: &Arranging, measure: &Measure) -> bool {
    let framed = ctx.frame_lines.iter().map(|line| line.label.as_str());
    let labels = ctx.lines.iter().filter_map(|line| line.label.as_deref());
    for label in labels.chain(framed).filter(|label| !label.is_empty()) {
        measure.width(Role::Label, label);
    }
    measure.needs().is_empty()
}

/// The context of landing (`editor.landing()`), made as "Arrange" makes it, and what to do with it.
fn with_landing<T>(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
    then: impl FnOnce(&Arranging) -> Result<T, Fault>,
) -> Result<Option<T>, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let label_size = |text: &str| crate::scene::label_box(measure.width(Role::Label, text));
    super::read::with_scene_input(session, opened, measure, |input| {
        let parts = crate::scene::view_parts_of(ws, &opened.view_id, input)?;
        let named: Vec<(&str, &str)> = (parts.cards.iter())
            .map(|card| (card.id.as_str(), card.data.name.as_str()))
            .collect();
        let ctx = Arranging {
            ws,
            view,
            frame_lines: crate::scene::frame_lines::frame_lines_of(ws, view, &named, &parts.lines),
            lines: parts.lines,
            boundary: parts.frame.map(|frame| frame.rect()),
            enclosure_rect: parts.enclosure.as_ref().map(|one| one.rect),
            enclosure: parts.enclosure.map(|one| one.members.into_iter().collect()),
            label_size: &label_size,
            short: false,
        };
        if !labels_measured(&ctx, measure) {
            return Ok(None);
        }
        then(&ctx).map(Some)
    })
}

fn coordinate() -> Schema {
    Schema::Num {
        int: false,
        min: Some(-1_000_000.0),
        max: Some(1_000_000.0),
    }
}

fn point_of(value: &Value) -> Point {
    Point {
        x: value["x"].as_f64().unwrap_or_default(),
        y: value["y"].as_f64().unwrap_or_default(),
    }
}

fn point_in(args: &serde_json::Map<String, Value>) -> Point {
    Point {
        x: args.get("x").and_then(Value::as_f64).unwrap_or_default(),
        y: args.get("y").and_then(Value::as_f64).unwrap_or_default(),
    }
}

/// `drag_boxes`: boxes let go together, each where it was dropped; one change.
fn drag_boxes(
    session: &mut Session,
    args: Option<&Value>,
    at: &str,
    measure: &Measure,
) -> Answered {
    let args = parse_args("drag_boxes", &object(vec![("moves", moves())]), args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let dropped: Vec<(String, Point)> = (args["moves"].as_array().into_iter().flatten())
        .map(|one| {
            (
                one["box_id"].as_str().unwrap_or_default().to_string(),
                point_of(one),
            )
        })
        .collect();
    for (id, _) in &dropped {
        visible(view, id)?;
    }
    let alone = dropped.len() == 1;
    let landed = with_landing(session, &opened, measure, |ctx| {
        (dropped.iter())
            .map(|(id, to)| Ok((id.as_str(), landing_place(ctx, &opened, id, *to, alone)?)))
            .collect::<Result<Vec<_>, Fault>>()
    })?;
    let Some(landed) = landed else {
        return Ok(Value::Null);
    };
    if !alone {
        let all: Vec<(&str, Point, Option<Size>)> =
            landed.iter().map(|(id, to)| (*id, *to, None)).collect();
        let moved = changed_view(view, &all);
        let notes = sticky_notes(ws);
        if !(group_frames_stay_clear(view, &moved, &notes)
            && enclosing_stays_clear(ws, view, &moved))
        {
            return refused(FRAME_IN_THE_WAY);
        }
    }
    let said: Vec<Value> = (landed.iter())
        .map(|(id, to)| json!({ "object": id, "to": { "x": to.x, "y": to.y } }))
        .collect();
    let event = json!({ "type": "objectsMoved", "view": view.id, "moves": said });
    if !session.commit(&event, at)? {
        return Ok(changed(false));
    }
    let now = session.opened()?;
    let moved: Vec<Value> = (dropped.iter())
        .map(|(id, _)| {
            let to = now.view().positions[id.as_str()];
            json!({ "box_id": id, "x": to.x, "y": to.y })
        })
        .collect();
    Ok(json!({ "changed": true, "moved": moved }))
}

/// `where_box_lands`: where a box dragged alone would land; nothing changes.
fn where_box_lands(session: &mut Session, args: Option<&Value>, measure: &Measure) -> Answered {
    let schema = object(vec![
        ("box_id", id()),
        ("x", coordinate()),
        ("y", coordinate()),
    ]);
    let args = parse_args("where_box_lands", &schema, args)?;
    let opened = session.opened()?;
    let box_id = args["box_id"].as_str().unwrap_or_default();
    visible(opened.view(), box_id)?;
    let lands = with_landing(session, &opened, measure, |ctx| {
        landing_place(ctx, &opened, box_id, point_in(&args), true)
    })?;
    Ok(lands.map_or(Value::Null, |to| json!({ "x": to.x, "y": to.y })))
}

/// The text a card says, as the editor measures it (`textOf`): its icons, no SysML.
fn text_of(ws: &Workspace, id: &str) -> Option<CardText> {
    let object = crate::boxes::object(ws, id)?;
    Some(CardText {
        name: object.name.clone(),
        kind: object.kind.clone(),
        description: object.description.clone(),
        technology: object.technology.clone(),
        external: object.external,
        icons: object.icons.as_ref().map_or(0, |icons| icons.len() as u32),
        shape: object.shape.clone(),
        columns: (object.columns.as_ref())
            .map(|columns| serde_json::to_value(columns).expect("columns are JSON")),
        uml: object.uml.clone(),
        sysml: None,
    })
}

/// `pull_box`: a card's corners or sides pulled to a box (`pulledTo`).
fn pull_box(session: &mut Session, args: Option<&Value>, at: &str, measure: &Measure) -> Answered {
    let length = || Schema::Num {
        int: false,
        min: Some(1.0),
        max: Some(5_000.0),
    };
    let schema = object(vec![
        ("box_id", id()),
        ("x", coordinate()),
        ("y", coordinate()),
        ("width", length()),
        ("height", length()),
    ]);
    let args = parse_args("pull_box", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let box_id = args["box_id"].as_str().unwrap_or_default().to_string();
    visible(view, &box_id)?;
    let pulled = point_in(&args);
    let wanted = Size {
        width: args["width"].as_f64().unwrap_or_default(),
        height: args["height"].as_f64().unwrap_or_default(),
    };
    let here = view.positions[box_id.as_str()];
    let size = card_size(view, &box_id);
    let on_grid = |value: f64| crate::js::round(value / SNAP_GRID) * SNAP_GRID;
    let moved = |a: f64, b: f64| (a - b).abs() > 0.5;
    let side = |now: f64, was: f64| if moved(now, was) { on_grid(now) } else { was };
    let (mut left, mut top) = (side(pulled.x, here.x), side(pulled.y, here.y));
    let mut right = side(pulled.x + wanted.width, here.x + size.width);
    let mut bottom = side(pulled.y + wanted.height, here.y + size.height);
    // Never smaller than its text: a side pulled in goes back out a step at a time, the height first.
    if let Some(text) = text_of(ws, &box_id) {
        for _ in 0..100 {
            let lower = bottom - top < size.height;
            let narrower = right - left < size.width;
            if !(lower || narrower) {
                break;
            }
            let room = super::edit::room_of(measure, &text)?;
            if !measure.needs().is_empty() {
                return Ok(Value::Null);
            }
            if room.width <= right - left && room.height <= bottom - top {
                break;
            }
            if lower && moved(pulled.y, here.y) {
                top -= SNAP_GRID;
            } else if lower {
                bottom += SNAP_GRID;
            } else if moved(pulled.x, here.x) {
                left -= SNAP_GRID;
            } else {
                right += SNAP_GRID;
            }
        }
    }
    let new_size = Size {
        width: right - left,
        height: bottom - top,
    };
    let to = Point { x: left, y: top };
    if to == here && new_size == size {
        return Ok(changed(false));
    }
    let name = crate::boxes::object(ws, &box_id).map_or(box_id.clone(), |o| o.name.clone());
    let keeps =
        format!("\"{name}\" would reach into another card at that size, so it keeps its size.");
    let resized = changed_view(view, &[(box_id.as_str(), to, Some(new_size))]);
    let clear = frame_stays_clear(&opened, &box_id, to, Some(new_size))
        && group_frames_stay_clear(view, &resized, &sticky_notes(ws))
        && enclosing_stays_clear(ws, view, &resized);
    if !clear {
        return refused(keeps);
    }
    let mut event = json!({
        "type": "cardResized",
        "view": view.id,
        "object": box_id,
        "size": { "width": new_size.width, "height": new_size.height },
    });
    if to != here {
        event["to"] = json!({ "x": to.x, "y": to.y });
    }
    if !session.commit(&event, at)? {
        return refused(keeps);
    }
    Ok(changed(true))
}
