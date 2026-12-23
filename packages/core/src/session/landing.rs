//! Where a card a person drags lands, and what a pull on its handles makes of it (apps/web
//! session/landing.ts, #105), as the editor drags and resizes (J68, J174): the tools `drag_boxes`,
//! `where_box_lands` and `pull_box`, which a native editor asks. The open view, what it draws (the
//! context of "Arrange", `Arranging`) and the layout engine linked into the core.

use crate::quick::HashSet;

use serde_json::{Value, json};
use tidy_layout::api::Card;

use super::arrange::{Arranging, ENCLOSURE_CARD, FRAME_CARD};
use super::blocks::{Link, nearest_clear};
use super::edit::{changed, visible};
use super::places::{attached, engine_card, frame_kept_clear, on_the_grid, snapped};
use super::schema::{Schema, id, moves, object, parse_args};
use super::{Answered, Fault, Opened, Session, by_hand, refused};
use crate::boxes::{card_size, is_attached};
use crate::clearance::{KeptClear, all_clear};
use crate::frames::{Rect, card_box, group_frames_stay_clear, groups_kept_clear, sticky_notes};
use crate::model::{Point, Size, View, Workspace};
use crate::nesting::nested_with;
use crate::opened::enclosing_kept_clear;
use crate::scene::frames::{frame_ports, framed_of};
use crate::text::Measure;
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
/// The words when a card is let go where none is free, or one of several is.
const NO_PLACE: &str = "There is no free place near there, so the card stays where it was.";
const NO_PLACES: &str =
    "There is no free place near there for each of the cards, so they stay where they were.";
/// How many rings of the grid a free place is looked for in: as many as the engine looks at.
const REACH: i64 = 100;

/// The view with some cards at other places and sizes.
pub(super) fn changed_view(view: &View, changes: &[(&str, Point, Option<Size>)]) -> View {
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
pub(super) fn enclosing_stays_clear(ws: &Workspace, view: &View, changed: &View) -> bool {
    let before: HashSet<String> = crate::opened::in_the_enclosings_way(ws, view)
        .into_iter()
        .collect();
    crate::opened::in_the_enclosings_way(ws, changed)
        .iter()
        .all(|id| before.contains(id))
}

/// What `fitsOnView` asks of one card at many places (`cardsKeptClear`).
fn cards_kept_clear<'a>(ws: &Workspace, view: &View, id: &str) -> Vec<KeptClear<'a>> {
    if is_attached(view, id) {
        return Vec::new();
    }
    let nested = nested_with(ws, view, id);
    let others = (view.positions.keys())
        .filter(|other| *other != id && !nested.contains(other) && !is_attached(view, other))
        .map(|other| card_box(view, other).into());
    vec![KeptClear::card(card_size(view, id), others.collect())]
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
/// the opened box where it stands outside it, and around the box around that (J96); none where it
/// finds none.
fn best_place(
    ctx: &Arranging,
    opened: &Opened,
    id: &str,
    wanted: Point,
) -> Result<Option<Point>, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let cards = cards_around(opened, id);
    let among = |others: Vec<Card>, links: Vec<Link>| -> Result<Option<Point>, Fault> {
        let ids: HashSet<String> = others.iter().map(|card| card.id.clone()).collect();
        let links = lines_among(opened, links, &|card: &str| ids.contains(card));
        snapped(others, &links, id, wanted)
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

/// `freeLanding`: where a dragged card lands: what the engine finds best, unless that is on a card,
/// or a frame would then run over a card outside it: then the nearest place where neither is in the
/// way; none with none near. `alone`: it is dragged by itself.
fn free_landing(
    ctx: &Arranging,
    opened: &Opened,
    id: &str,
    wanted: Point,
    alone: bool,
) -> Result<Option<Point>, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    if attached(opened, &on_frame, id) {
        return Ok(Some(on_the_grid(wanted)));
    }
    let inside = framed_of(ws, view).is_some() && ctx.is_inside(id);
    let kept = kept_clear(opened, id, inside, alone);
    // Where there is none the engine is not asked: it would hold every place in its reach against
    // all cards, at each step of the hand, a sixth of a second with 1,600 of them (#105).
    let Some(nearest) = nearest_clear(wanted, REACH, &kept) else {
        return Ok(None);
    };
    let best = best_place(ctx, opened, id, wanted)?;
    Ok(Some(
        best.filter(|at| all_clear(&kept, *at)).unwrap_or(nearest),
    ))
}

/// What a card that is dragged keeps clear of others: itself and the frames that go with it, worked
/// out once, however many places are looked at.
fn kept_clear<'a>(
    opened: &'a Opened,
    id: &'a str,
    inside: bool,
    alone: bool,
) -> Vec<KeptClear<'a>> {
    let (ws, view) = (&opened.workspace, opened.view());
    let mut kept = cards_kept_clear(ws, view, id);
    if inside {
        kept.extend(frame_kept_clear(opened, id, None));
    }
    if alone {
        kept.extend(groups_kept_clear(view, id, &sticky_notes(ws)));
        kept.extend(enclosing_kept_clear(ws, view, id));
    }
    kept
}

/// `landingPlace`: where a dragged card would land; with no free place near it is where it stands.
pub(super) fn landing_place(
    ctx: &Arranging,
    opened: &Opened,
    id: &str,
    wanted: Point,
) -> Result<Point, Fault> {
    let lands = free_landing(ctx, opened, id, wanted, true)?;
    Ok(lands.unwrap_or(opened.view().positions[id]))
}

/// Where each card lands, or the words why none moves.
pub(super) type Landed<'a> = Result<Vec<(&'a str, Point)>, &'static str>;

/// `landed`: where cards let go together land, each where it was dropped, or the words why none moves.
pub(super) fn landed<'a>(
    ctx: &Arranging,
    opened: &Opened,
    dropped: &'a [(String, Point)],
) -> Result<Landed<'a>, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let alone = dropped.len() == 1;
    let mut moves = Vec::with_capacity(dropped.len());
    for (id, at) in dropped {
        match free_landing(ctx, opened, id, *at, alone)? {
            Some(to) => moves.push((id.as_str(), to)),
            None => return Ok(Err(if alone { NO_PLACE } else { NO_PLACES })),
        }
    }
    if !alone {
        let all: Vec<_> = moves.iter().map(|(id, to)| (*id, *to, None)).collect();
        let moved = changed_view(view, &all);
        if !(group_frames_stay_clear(view, &moved, &sticky_notes(ws))
            && enclosing_stays_clear(ws, view, &moved))
        {
            return Ok(Err(FRAME_IN_THE_WAY));
        }
    }
    Ok(Ok(moves))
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
    let view = opened.view();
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
    let moves = with_landing(session, &opened, measure, |ctx| {
        landed(ctx, &opened, &dropped)
    })?;
    let moves = match moves {
        None => return Ok(Value::Null),
        Some(Err(why)) => return refused(why),
        Some(Ok(moves)) => moves,
    };
    let said: Vec<Value> = (moves.iter())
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
        landing_place(ctx, &opened, box_id, point_in(&args))
    })?;
    Ok(lands.map_or(Value::Null, |to| json!({ "x": to.x, "y": to.y })))
}

/// `pull_box`: a card's corners or sides pulled to a box, as a hand on them does it (`resizedCard`).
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
    let Some(object) = crate::boxes::object(ws, &box_id) else {
        return Ok(changed(false));
    };
    let Point { x, y } = point_in(&args);
    let to = Rect {
        x,
        y,
        width: args["width"].as_f64().unwrap_or_default(),
        height: args["height"].as_f64().unwrap_or_default(),
    };
    let landed = by_hand::landed(session, &opened, object, to, measure)?;
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    if let Some(words) = landed.refused {
        return refused(words);
    }
    let Some(event) = landed.event else {
        return Ok(changed(false));
    };
    Ok(changed(session.commit(&event, at)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frames::tests::blocks;
    use crate::work::tests::work_of;

    /// The places of the grid around a wanted one, `REACH` to each side.
    const PLACES: usize = 201 * 201;
    const BLOCKS: usize = 64;

    /// A card dragged where it may not land is tried on every place of the grid around, at each step
    /// of the pointer: every frame of the view was gone through again for each of them, and a drag
    /// on a diagram with many took the core half a second a step (#119). The web's twin:
    /// `session/__tests__/landing.spec.ts`.
    #[test]
    fn a_place_a_dragged_card_is_tried_at_costs_little_on_a_view_with_many_frames() {
        let mut slow = vec![];
        for (on, id) in [
            ("landscape", "b0x3"),
            ("a box", "b0x3"),
            ("a box in a boundary", "b0x3"),
            ("a box in a boundary", "Rider"),
        ] {
            let workspace = blocks(BLOCKS, on);
            let view_id = workspace.views.last().expect("a view").id.clone();
            let opened = Opened { workspace, view_id };
            // In the middle of the view.
            let wanted = Point {
                x: 4800.0,
                y: 2800.0,
            };
            let inside = on != "landscape" && id != "Rider";
            let mut lands = None;
            let work = work_of(|| {
                lands = nearest_clear(wanted, REACH, &kept_clear(&opened, id, inside, true));
            });
            assert_eq!(lands, None, "{id} on {on}: a place is near");
            // Five cards and three frames a block, 64 blocks: a place costs less than eight looks.
            if work >= PLACES * 8 {
                slow.push(format!("{id} on {on}: {} a place", work / PLACES));
            }
        }
        assert!(slow.is_empty(), "{slow:#?}");
    }

    /// The engine holds every place it looks at against all cards, a sixth of a second with 1,600 of
    /// them: a hand that moves over cards with no place near does not have it do so at every step
    /// (#105). The web's twin: `session/__tests__/landing.spec.ts`.
    #[test]
    fn the_engine_is_not_asked_where_no_place_is_near() {
        let workspace: Workspace = serde_json::from_value(json!({
            "model": { "connections": [], "objects": [
                { "id": "Wall", "kind": "box", "name": "Wall" },
                { "id": "Shop", "kind": "box", "name": "Shop" },
            ] },
            "views": [{
                "id": "root", "connections": [],
                "positions": { "Wall": { "x": 0, "y": 0 }, "Shop": { "x": -600, "y": 0 } },
                "sizes": { "Wall": { "width": 5000, "height": 5000 } },
            }],
        }))
        .expect("a workspace");
        let opened = Opened {
            workspace,
            view_id: "root".to_string(),
        };
        let ctx = Arranging {
            ws: &opened.workspace,
            view: opened.view(),
            frame_lines: vec![],
            lines: vec![],
            boundary: None,
            enclosure_rect: None,
            enclosure: None,
            label_size: &|_| Size {
                width: 0.0,
                height: 0.0,
            },
            short: false,
        };
        let lands = |x: f64, y: f64| {
            let asked = super::super::places::ASKED.get();
            let dropped = [("Shop".to_string(), Point { x, y })];
            let Ok(landed) = landed(&ctx, &opened, &dropped) else {
                panic!("nothing is said");
            };
            let at = landed.map(|moves| moves[0].1);
            (at, super::super::places::ASKED.get() - asked)
        };
        let stays = "There is no free place near there, so the card stays where it was.";
        for step in 0..10 {
            let said = lands(2300.0 + 20.0 * f64::from(step), 2400.0);
            assert_eq!(said, (Err(stays), 0));
        }
        // As far off as the engine looks there is one: it is asked, and finds it.
        let right = Point {
            x: 5020.0,
            y: 2400.0,
        };
        assert_eq!(lands(3040.0, 2400.0), (Ok(right), 1));
    }
}
