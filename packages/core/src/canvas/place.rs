//! Where what opens on the canvas goes (apps/web `components/canvas/` floating.ts, formPlace.ts,
//! cardPlace.ts, clearOfForm.ts): the panels and the quick menu by the point they were asked for at,
//! a form beside a line or a card, a card's tools over or under it, a new card where it is seen.

use serde::{Deserialize, Serialize};

use super::bar::overlaps;
use super::fit::Camera;
use crate::frames::Rect;
use crate::js::{hypot, round};
use crate::model::{Point, Size};
use crate::scene::geometry::{js_max, js_min, step_through};

/// Between a form, or a new card, and the edge of the canvas, in px of the screen.
const EDGE: f64 = 8.0;
/// Between the form and the line, in px of the screen.
const BESIDE: f64 = 12.0;
/// The steps in which a place is looked for (px).
const STEP: f64 = 16.0;
/// The most places looked at, in steps of 16 px those of a canvas of 51 million px.
const MOST_PLACES: f64 = 200_000.0;
/// The room a card's tools take over its top edge, px of the screen.
const TOOLS_ROOM: f64 = 40.0;
/// The least height of a card's form, from its title to Save: lower, it lies over the toolbar.
const FORM_ROOM: f64 = 240.0;

/// The panels that float over the page by the point they were asked for at.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Floating {
    Tags,
    Icons,
    Adding,
    Group,
    Comment,
}

impl Floating {
    /// `FLOATS`: the room it takes, where its corner goes from the point, what it keeps to the
    /// window's edges.
    fn sizes(self) -> (Size, Point, f64) {
        let of = |width, height, right, down, edge| {
            (Size { width, height }, Point { x: right, y: down }, edge)
        };
        match self {
            Floating::Tags => of(300.0, 260.0, 8.0, -40.0, 8.0),
            Floating::Icons => of(360.0, 430.0, 8.0, -40.0, 8.0),
            Floating::Adding => of(340.0, 300.0, -170.0, -28.0, 8.0),
            Floating::Group => of(290.0, 370.0, 0.0, 12.0, 8.0),
            Floating::Comment => of(336.0, 344.0, 12.0, -8.0, 16.0),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Corner {
    left: f64,
    top: f64,
}

/// `placeFloating`: the top left corner of a panel asked for at `at`, moved in from the window's
/// edges where it must be.
pub fn place_floating(what: Floating, at: Point, window: Size) -> Corner {
    let (size, off, edge) = what.sizes();
    let within = |value: f64, room: f64| js_max(edge, js_min(value, room - edge));
    Corner {
        left: within(at.x + off.x, window.width - size.width),
        top: within(at.y + off.y, window.height - size.height),
    }
}

#[derive(Debug, Serialize)]
pub struct Ring {
    centre: Point,
    buttons: Vec<Point>,
}

/// `placeRing`: the quick menu's ring of `count` buttons about the pointer: its middle, moved in from
/// the window's edges, and each button's middle from there, evenly around, the first at the top.
pub fn place_ring(count: u32, at: Point, window: Size) -> Ring {
    use std::f64::consts::PI;
    let count = f64::from(count);
    let radius = js_max(76.0, count * 17.0);
    let reach = radius + 56.0;
    let within = |value: f64, size: f64| js_min(js_max(value, reach), js_max(size - reach, reach));
    Ring {
        centre: Point {
            x: within(at.x, window.width),
            y: within(at.y, window.height),
        },
        buttons: (0..count as u32)
            .map(|i| {
                let angle = -PI / 2.0 + (2.0 * PI * f64::from(i)) / count;
                Point {
                    x: round(radius * angle.cos()),
                    y: round(radius * angle.sin()),
                }
            })
            .collect(),
    }
}

/// What a form beside a line or a card is placed by, px of the canvas.
#[derive(Clone, Copy, Debug)]
pub struct Form<'a> {
    pub at: Point,
    pub across: bool,
    /// Above the line (or the card) first, then below: a bar over a card.
    pub above: bool,
    pub size: Size,
    pub ends: &'a [Rect],
    pub cards: &'a [Rect],
    pub room: Size,
    pub panels: &'a [Rect],
}

/// `placeForm`: the middle of a form beside a line, not on it, past the cards at its ends, on the
/// canvas; where that is under a panel or on a card, on another side; failing all four, the free
/// place nearest to the first.
pub fn place_form(o: &Form) -> Point {
    let (at, size, room) = (o.at, o.size, o.room);
    let (half_w, half_h) = (size.width / 2.0, size.height / 2.0);
    let within = |want: f64, half: f64, length: f64| {
        if length < 2.0 * (half + EDGE) {
            length / 2.0
        } else {
            js_min(js_max(want, half + EDGE), length - half - EDGE)
        }
    };
    let on_canvas = |p: Point| Point {
        x: within(p.x, half_w, room.width),
        y: within(p.y, half_h, room.height),
    };
    let box_at = |p: Point| Rect {
        x: p.x - half_w,
        y: p.y - half_h,
        width: size.width,
        height: size.height,
    };
    // The cards at its ends that the form would cover there: across the form's width, or its height.
    let column = || {
        let there = |end: &&Rect| end.x < at.x + half_w && end.x + end.width > at.x - half_w;
        o.ends.iter().filter(there)
    };
    let row = || {
        let there = |end: &&Rect| end.y < at.y + half_h && end.y + end.height > at.y - half_h;
        o.ends.iter().filter(there)
    };
    let below = Point {
        x: at.x,
        y: column().fold(at.y, |y, end| js_max(y, end.y + end.height)) + BESIDE + half_h,
    };
    let above = Point {
        x: at.x,
        y: column().fold(at.y, |y, end| js_min(y, end.y)) - BESIDE - half_h,
    };
    let right = Point {
        x: row().fold(at.x, |x, end| js_max(x, end.x + end.width)) + BESIDE + half_w,
        y: at.y,
    };
    let left = Point {
        x: row().fold(at.x, |x, end| js_min(x, end.x)) - BESIDE - half_w,
        y: at.y,
    };
    let sides = if o.above {
        [above, below, right, left]
    } else if o.across {
        [below, above, right, left]
    } else {
        [right, left, below, above]
    }
    .map(on_canvas);

    let free = |p: Point| !o.panels.iter().any(|panel| overlaps(&box_at(p), panel));
    let clear = |p: Point| {
        let form = box_at(p);
        let mut cards = o.ends.iter().chain(o.cards);
        !cards.any(|card| overlaps(&form, card))
            && !(at.x > form.x
                && at.x < form.x + form.width
                && at.y > form.y
                && at.y < form.y + form.height)
    };
    if let Some(beside) = sides.into_iter().find(|p| free(*p) && clear(*p)) {
        return beside;
    }
    // Nowhere beside the line: the free place nearest to where it wanted to be, clear of the cards;
    // else the first free side, or the free place nearest.
    let wanted = sides[0];
    let step = step_through(
        room.width - 2.0 * (half_w + EDGE),
        room.height - 2.0 * (half_h + EDGE),
        STEP,
        MOST_PLACES,
    );
    let mut places: Vec<(f64, Point)> = Vec::new();
    let mut y = half_h + EDGE;
    while y <= room.height - half_h - EDGE {
        let mut x = half_w + EDGE;
        while x <= room.width - half_w - EDGE {
            let p = Point { x, y };
            if free(p) {
                places.push((hypot(x - wanted.x, y - wanted.y), p));
            }
            x += step;
        }
        y += step;
    }
    crate::js::sort_by(&mut places, |a, b| a.0.total_cmp(&b.0));
    let nearest = places.iter().map(|(_, p)| *p);
    nearest
        .clone()
        .find(|p| clear(*p))
        .or_else(|| sides.into_iter().find(|p| free(*p)))
        .or_else(|| nearest.clone().next())
        .unwrap_or(wanted)
}

/// `runsAcross`: whether a line runs more across than down where its label goes: the piece of its
/// route nearest the label.
fn runs_across(route: &[Point], label: Point) -> bool {
    let (mut dx, mut dy, mut nearest) = (1.0, 0.0, f64::INFINITY);
    for piece in route.windows(2) {
        let (a, b) = (piece[0], piece[1]);
        let far = hypot((a.x + b.x) / 2.0 - label.x, (a.y + b.y) / 2.0 - label.y);
        if far < nearest && (a.x != b.x || a.y != b.y) {
            (dx, dy, nearest) = (b.x - a.x, b.y - a.y, far);
        }
    }
    f64::abs(dx) >= f64::abs(dy)
}

/// What the form of a line's label is placed by: `label`, `route` and `ends` in px of the diagram,
/// what is in the way in px of the canvas.
#[derive(Debug)]
pub struct LineForm {
    pub label: Point,
    pub route: Vec<Point>,
    pub form: Size,
    pub ends: Vec<Rect>,
    pub camera: Camera,
    pub room: Size,
    pub panels: Vec<Rect>,
    pub cards: Vec<Rect>,
}

#[derive(Debug, Serialize)]
pub struct Drawn {
    at: Point,
    scale: f64,
}

/// `placeLineForm`: the point of the diagram the middle of that form goes to, and how much larger
/// than the diagram it is drawn: its own size where the diagram is shown small.
pub fn place_line_form(o: &LineForm) -> Drawn {
    let Camera { x, y, zoom } = o.camera;
    let scale = js_max(1.0, 1.0 / zoom);
    let ends: Vec<Rect> = o
        .ends
        .iter()
        .map(|end| super::camera::on_canvas(end, o.camera))
        .collect();
    let middle = place_form(&Form {
        at: Point {
            x: o.label.x * zoom + x,
            y: o.label.y * zoom + y,
        },
        across: runs_across(&o.route, o.label),
        above: false,
        size: Size {
            width: o.form.width * scale * zoom,
            height: o.form.height * scale * zoom,
        },
        ends: &ends,
        cards: &o.cards,
        room: o.room,
        panels: &o.panels,
    });
    Drawn {
        at: Point {
            x: (middle.x - x) / zoom,
            y: (middle.y - y) / zoom,
        },
        scale,
    }
}

/// `toolsBelow`: whether a card's tools float under it rather than over its top edge: where they
/// would leave the canvas there, or lie under a panel.
pub fn tools_below(card: &Rect, panels: &[Rect]) -> bool {
    let above = Rect {
        x: card.x,
        y: card.y - TOOLS_ROOM,
        width: card.width,
        height: TOOLS_ROOM,
    };
    above.y < 0.0 || panels.iter().any(|panel| overlaps(&above, panel))
}

#[derive(Debug, Serialize)]
pub struct FormRoom {
    left: f64,
    top: f64,
    height: f64,
    offset: f64,
}

/// `cardFormRoom`: the room a card's form may take by the card's top right corner `at` (#80), px of
/// the screen; it starts `offset` down in it.
pub fn card_form_room(at: Point, width: f64, canvas: Rect, toolbar: Option<Rect>) -> FormRoom {
    let left = js_max(
        canvas.x + EDGE,
        js_min(at.x + 8.0, canvas.x + canvas.width - width - EDGE),
    );
    let top = canvas.y + EDGE;
    let mut floor = canvas.y + canvas.height - EDGE;
    if let Some(toolbar) = toolbar {
        let under = toolbar.x < left + width && left < toolbar.x + toolbar.width;
        if under && toolbar.y - EDGE - top >= FORM_ROOM {
            floor = js_min(floor, toolbar.y - EDGE);
        }
    }
    let height = js_max(0.0, floor - top);
    FormRoom {
        left,
        top,
        height,
        offset: js_max(0.0, js_min(at.y - 60.0 - top, height)),
    }
}

/// `liftClearOf`: how far the view moves up (0 or less) so that the cards a form covers stand `gap`
/// above it, no further than leaves the highest of them at `top`.
pub fn lift_clear_of(cards: &[Rect], cover: &Rect, top: f64, gap: f64) -> f64 {
    let mut covered = cards.iter().filter(|card| overlaps(card, cover)).peekable();
    if covered.peek().is_none() {
        return 0.0;
    }
    let (needed, highest) =
        covered.fold((f64::INFINITY, f64::INFINITY), |(needed, highest), card| {
            (
                js_min(needed, cover.y - gap - (card.y + card.height)),
                js_min(highest, card.y),
            )
        });
    js_min(0.0, js_max(needed, top - highest))
}

/// Room round a new card that must be seen too, px of the diagram.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
pub struct Round {
    pub top: f64,
    pub side: f64,
    pub bottom: f64,
}

/// What a new card is placed by.
#[derive(Debug)]
pub struct InSight {
    pub usual: Point,
    pub size: Size,
    pub cards: Vec<Rect>,
    pub gap: f64,
    pub camera: Camera,
    pub room: Size,
    pub panels: Vec<Rect>,
    pub grid: f64,
    pub around: Round,
    pub beyond: bool,
}

/// `placeInSight`: where a new card goes so that it is seen, px of the diagram: where it is wanted
/// if that is on the canvas, under no panel and clear of every card; else the place on the grid that
/// is so, nearest to it. With `beyond`, a free wanted place past the canvas's edge is kept; `allowed`
/// turns down a place for reasons of the caller's own.
pub fn place_in_sight(o: &InSight, allowed: impl Fn(Point) -> bool) -> Option<Point> {
    let (usual, size, room, grid) = (o.usual, o.size, o.room, o.grid);
    let (around, camera) = (o.around, o.camera);
    let zoom = camera.zoom;
    let on_screen = |p: Point| Rect {
        x: (p.x - around.side) * zoom + camera.x,
        y: (p.y - around.top) * zoom + camera.y,
        width: (size.width + 2.0 * around.side) * zoom,
        height: (size.height + around.top + around.bottom) * zoom,
    };
    let on_canvas = |p: Point| {
        let b = on_screen(p);
        b.x >= 0.0 && b.y >= 0.0 && b.x + b.width <= room.width && b.y + b.height <= room.height
    };
    let seen = |p: Point| {
        let b = on_screen(p);
        if b.x < EDGE
            || b.y < EDGE
            || b.x + b.width > room.width - EDGE
            || b.y + b.height > room.height - EDGE
        {
            return false;
        }
        !o.panels.iter().any(|panel| {
            let wider = Rect {
                x: panel.x - EDGE,
                y: panel.y - EDGE,
                width: panel.width + 2.0 * EDGE,
                height: panel.height + 2.0 * EDGE,
            };
            overlaps(&b, &wider)
        })
    };
    let free = |p: Point| {
        let wider = Rect {
            x: p.x - o.gap,
            y: p.y - o.gap,
            width: size.width + 2.0 * o.gap,
            height: size.height + 2.0 * o.gap,
        };
        !o.cards.iter().any(|card| overlaps(&wider, card)) && allowed(p)
    };
    if free(usual) && (seen(usual) || (o.beyond && !on_canvas(usual))) {
        return Some(usual);
    }

    let left = (EDGE - camera.x) / zoom + around.side;
    let top = (EDGE - camera.y) / zoom + around.top;
    let right = (room.width - EDGE - camera.x) / zoom - size.width - around.side;
    let bottom = (room.height - EDGE - camera.y) / zoom - size.height - around.bottom;
    let least = step_through(right - left, bottom - top, STEP / zoom, MOST_PLACES);
    let step = js_max(grid, (least / grid).ceil() * grid);
    // Where a number no longer tells a step from the next, no place on the grid is one of the canvas's.
    if left + step == left || top + step == top {
        return None;
    }
    let mut best = None;
    let mut nearest = f64::INFINITY;
    let mut y = (top / grid).ceil() * grid;
    while y <= bottom {
        let mut x = (left / grid).ceil() * grid;
        while x <= right {
            let far = hypot(x - usual.x, y - usual.y);
            let p = Point { x, y };
            if far < nearest && seen(p) && free(p) {
                (best, nearest) = (Some(p), far);
            }
            x += step;
        }
        y += step;
    }
    best
}
