//! The geometry of lines on a view (apps/web `components/canvas/geometry.ts`, `outlineEnds.ts`,
//! `routePath.ts`, `notes.ts`): a line with one bend from card to card, its ends moved onto the
//! cards' outlines, its SVG path with round bends and the middle for its label, and the lines that
//! tie a sticky note to its card. Every number as the reference computes it, in the same order.

use crate::frames::Rect;
use crate::js::{hypot, number_string};
use crate::model::Point;

/// `centreOf`.
pub fn centre_of(b: &Rect) -> Point {
    Point {
        x: b.x + b.width / 2.0,
        y: b.y + b.height / 2.0,
    }
}

/// `stepThrough`: the steps in which a room of this size is looked through for a place: `least`,
/// larger only where that would be more than `most` places, which no canvas on a screen has.
pub(crate) fn step_through(width: f64, height: f64, least: f64, most: f64) -> f64 {
    let (across, down) = (js_max(0.0, width), js_max(0.0, height));
    let places = js_max(least, ((across * down) / most).sqrt());
    js_max(js_max(places, across / most), down / most)
}

/// `Math.max` and `Math.min` of two numbers: NaN wins, as in JavaScript.
pub(crate) fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else if b > a {
        b
    } else if a == 0.0 && b == 0.0 && (a.is_sign_negative() && b.is_sign_negative()) {
        a
    } else if a == 0.0 {
        0.0
    } else {
        a
    }
}

pub(crate) fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else if b < a {
        b
    } else if a == 0.0 && (a.is_sign_negative() || b.is_sign_negative()) {
        -0.0
    } else {
        a
    }
}

/// The middle of the stretch two ranges share, if they share one (`sharedMiddle`).
fn shared_middle(a: f64, a_length: f64, b: f64, b_length: f64) -> Option<f64> {
    let (start, end) = (js_max(a, b), js_min(a + a_length, b + b_length));
    (end > start).then(|| (start + end) / 2.0)
}

/// `elbow`: a line from the border of one box to the border of another, of upright and level
/// pieces only, one piece where the boxes face each other, two with a bend otherwise.
pub fn elbow(from: &Rect, to: &Rect) -> Vec<Point> {
    let (a, b) = (centre_of(from), centre_of(to));
    let below = b.y > a.y;
    let end = if below { to.y } else { to.y + to.height };
    if let Some(x) = shared_middle(from.x, from.width, to.x, to.width) {
        return vec![
            Point {
                x,
                y: if below { from.y + from.height } else { from.y },
            },
            Point { x, y: end },
        ];
    }
    let right = b.x > a.x;
    let start = if right { from.x + from.width } else { from.x };
    if let Some(y) = shared_middle(from.y, from.height, to.y, to.height) {
        return vec![
            Point { x: start, y },
            Point {
                x: if right { to.x } else { to.x + to.width },
                y,
            },
        ];
    }
    vec![
        Point { x: start, y: a.y },
        Point { x: b.x, y: a.y },
        Point { x: b.x, y: end },
    ]
}

/// `loopOf`: a line from a card to itself, out of its bottom right corner and back.
pub fn loop_of(card: &Rect) -> Vec<Point> {
    let (right, bottom) = (card.x + card.width, card.y + card.height);
    let at = |x, y| Point { x, y };
    vec![
        at(right, bottom - 20.0),
        at(right + 24.0, bottom - 20.0),
        at(right + 24.0, bottom + 24.0),
        at(right - 20.0, bottom + 24.0),
        at(right - 20.0, bottom),
    ]
}

/// How long a piece of a curve may be when it is drawn as straight pieces, in px.
const STEP: f64 = 2.0;

/// The numbers of a path command's arguments, as `/-?(\d+\.?\d*|\.\d+)(e-?\d+)?/gi` finds them.
fn numbers(text: &str) -> Vec<f64> {
    let bytes = text.as_bytes();
    let mut found = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        let mut j = i;
        if bytes[j] == b'-' {
            j += 1;
        }
        let digits = |k: usize| {
            let mut k = k;
            while k < bytes.len() && bytes[k].is_ascii_digit() {
                k += 1;
            }
            k
        };
        let mut end = None;
        if j < bytes.len() && bytes[j].is_ascii_digit() {
            let mut k = digits(j);
            if k < bytes.len() && bytes[k] == b'.' {
                k = digits(k + 1);
            }
            end = Some(k);
        } else if j + 1 < bytes.len() && bytes[j] == b'.' && bytes[j + 1].is_ascii_digit() {
            end = Some(digits(j + 1));
        }
        let Some(mut k) = end else {
            i += 1;
            continue;
        };
        if k < bytes.len() && (bytes[k] == b'e' || bytes[k] == b'E') {
            let mut e = k + 1;
            if e < bytes.len() && bytes[e] == b'-' {
                e += 1;
            }
            if e < bytes.len() && bytes[e].is_ascii_digit() {
                k = digits(e);
            }
        }
        found.push(text[start..k].parse::<f64>().unwrap_or(f64::NAN));
        i = k;
    }
    found
}

/// `flatten`: the points of an outline path (absolute commands), its curves as short straight pieces.
pub fn flatten(path: &str) -> Vec<Point> {
    let mut points: Vec<Point> = Vec::new();
    let mut at = Point { x: 0.0, y: 0.0 };
    let mut start = at;
    let mut control: Option<Point> = None;
    // The commands and what follows each, as `/([MLHVQTCAZ])([^MLHVQTCAZ]*)/g` splits them.
    let is_command = |c: char| "MLHVQTCAZ".contains(c);
    let mut commands: Vec<(char, &str)> = Vec::new();
    let mut indices = path.char_indices().peekable();
    while let Some((i, c)) = indices.next() {
        if !is_command(c) {
            continue;
        }
        let from = i + c.len_utf8();
        let mut to = path.len();
        while let Some(&(j, d)) = indices.peek() {
            if is_command(d) {
                to = j;
                break;
            }
            indices.next();
        }
        commands.push((c, &path[from..to]));
    }
    fn curve(points: &mut Vec<Point>, at: &mut Point, length: f64, point: &dyn Fn(f64) -> Point) {
        let pieces = 2.0 * js_max(1.0, (length / STEP / 2.0).ceil());
        let mut i = 1.0;
        while i <= pieces {
            let p = point(i / pieces);
            points.push(p);
            *at = p;
            i += 1.0;
        }
    }
    for (command, rest) in commands {
        let v = numbers(rest);
        let get = |i: usize| v.get(i).copied().unwrap_or(f64::NAN);
        let from = at;
        match command {
            'M' => {
                at = Point {
                    x: get(0),
                    y: get(1),
                };
                points.push(at);
                start = at;
                let mut i = 2;
                while i + 1 < v.len() {
                    at = Point {
                        x: v[i],
                        y: v[i + 1],
                    };
                    points.push(at);
                    i += 2;
                }
            }
            'L' => {
                let mut i = 0;
                while i + 1 < v.len() {
                    at = Point {
                        x: v[i],
                        y: v[i + 1],
                    };
                    points.push(at);
                    i += 2;
                }
            }
            'H' => {
                at = Point { x: get(0), y: at.y };
                points.push(at);
            }
            'V' => {
                at = Point { x: at.x, y: get(0) };
                points.push(at);
            }
            'Q' | 'T' => {
                let c = if command == 'Q' {
                    Point {
                        x: get(0),
                        y: get(1),
                    }
                } else if let Some(control) = control {
                    Point {
                        x: 2.0 * from.x - control.x,
                        y: 2.0 * from.y - control.y,
                    }
                } else {
                    from
                };
                let end = if command == 'Q' {
                    Point {
                        x: get(2),
                        y: get(3),
                    }
                } else {
                    Point {
                        x: get(0),
                        y: get(1),
                    }
                };
                let length = hypot(c.x - from.x, c.y - from.y) + hypot(end.x - c.x, end.y - c.y);
                let point = |t: f64| Point {
                    x: (1.0 - t).powi(2) * from.x + 2.0 * (1.0 - t) * t * c.x + t.powi(2) * end.x,
                    y: (1.0 - t).powi(2) * from.y + 2.0 * (1.0 - t) * t * c.y + t.powi(2) * end.y,
                };
                curve(&mut points, &mut at, length, &point);
                control = Some(c);
                continue;
            }
            'C' => {
                let (c1, c2, end) = (
                    Point {
                        x: get(0),
                        y: get(1),
                    },
                    Point {
                        x: get(2),
                        y: get(3),
                    },
                    Point {
                        x: get(4),
                        y: get(5),
                    },
                );
                let length = hypot(c1.x - from.x, c1.y - from.y)
                    + hypot(c2.x - c1.x, c2.y - c1.y)
                    + hypot(end.x - c2.x, end.y - c2.y);
                let bezier = |a: f64, b: f64, c: f64, d: f64, t: f64| {
                    (1.0 - t).powi(3) * a
                        + 3.0 * (1.0 - t).powi(2) * t * b
                        + 3.0 * (1.0 - t) * t.powi(2) * c
                        + t.powi(3) * d
                };
                let point = |t: f64| Point {
                    x: bezier(from.x, c1.x, c2.x, end.x, t),
                    y: bezier(from.y, c1.y, c2.y, end.y, t),
                };
                curve(&mut points, &mut at, length, &point);
            }
            'A' => arc(&mut points, &mut at, from, &v),
            'Z' => {
                at = start;
                points.push(at);
            }
            _ => {}
        }
        control = None;
    }
    points
}

/// An elliptical arc from `from`, as SVG gives it (rx ry rotation large sweep x y) (`arc`).
fn arc(points: &mut Vec<Point>, at: &mut Point, from: Point, v: &[f64]) {
    let get = |i: usize| v.get(i).copied().unwrap_or(f64::NAN);
    let (rx0, ry0, rotation, large, sweep) = (get(0), get(1), get(2), get(3), get(4));
    let end = Point {
        x: get(5),
        y: get(6),
    };
    let (mut rx, mut ry) = (rx0.abs(), ry0.abs());
    if rx == 0.0 || ry == 0.0 || (from.x == end.x && from.y == end.y) {
        points.push(end);
        *at = end;
        return;
    }
    // From the ends to the centre (SVG 1.1, appendix F.6.5).
    let phi = (rotation * std::f64::consts::PI) / 180.0;
    let (cos, sin) = (libm::cos(phi), libm::sin(phi));
    let (dx, dy) = ((from.x - end.x) / 2.0, (from.y - end.y) / 2.0);
    let (x1, y1) = (cos * dx + sin * dy, -sin * dx + cos * dy);
    let grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
    if grow > 1.0 {
        let s = grow.sqrt();
        (rx, ry) = (rx * s, ry * s);
    }
    let sign = if large == sweep { -1.0 } else { 1.0 };
    let square = (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1)
        / (rx * rx * y1 * y1 + ry * ry * x1 * x1);
    let k = sign * js_max(0.0, square).sqrt();
    let (cx1, cy1) = ((k * rx * y1) / ry, (-k * ry * x1) / rx);
    let (cx, cy) = (
        cos * cx1 - sin * cy1 + (from.x + end.x) / 2.0,
        sin * cx1 + cos * cy1 + (from.y + end.y) / 2.0,
    );
    let theta = libm::atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
    let mut delta = libm::atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - theta;
    // `if (sweep && …)`: a number is true unless 0 or NaN.
    let truthy = |n: f64| n != 0.0 && !n.is_nan();
    if truthy(sweep) && delta < 0.0 {
        delta += 2.0 * std::f64::consts::PI;
    }
    if !truthy(sweep) && delta > 0.0 {
        delta -= 2.0 * std::f64::consts::PI;
    }
    let length = delta.abs() * js_max(rx, ry);
    let pieces = 2.0 * js_max(1.0, (length / STEP / 2.0).ceil());
    let mut i = 1.0;
    while i <= pieces {
        let t = i / pieces;
        let p = if t == 1.0 {
            end
        } else {
            let a = theta + t * delta;
            let (ex, ey) = (rx * libm::cos(a), ry * libm::sin(a));
            Point {
                x: cx + cos * ex - sin * ey,
                y: cy + sin * ex + cos * ey,
            }
        };
        points.push(p);
        *at = p;
        i += 1.0;
    }
}

/// `meets`: where a ray from `from` the way of `way` first meets a line through points, as a distance along the ray.
fn meets(from: Point, way: Point, line: &[Point]) -> Option<f64> {
    let mut nearest: Option<f64> = None;
    for i in 1..line.len() {
        let (a, b) = (line[i - 1], line[i]);
        let (ex, ey) = (b.x - a.x, b.y - a.y);
        let cross = way.x * ey - way.y * ex;
        if cross.abs() < 1e-12 {
            continue;
        }
        let (fx, fy) = (a.x - from.x, a.y - from.y);
        let along = (fx * ey - fy * ex) / cross;
        let on = (fx * way.y - fy * way.x) / cross;
        if along >= -1e-9 && (-1e-9..=1.0 + 1e-9).contains(&on) && nearest.is_none_or(|n| along < n)
        {
            nearest = Some(js_max(0.0, along));
        }
    }
    nearest
}

/// A card where a line ends, with the outline it is drawn as (`Shaped`).
#[derive(Clone, Debug)]
pub struct Shaped<'s> {
    pub rect: Rect,
    pub shape: Option<&'s str>,
}

/// `onOutline`: an end of a route moved on along its last piece to the outline of its card.
fn on_outline(end: Point, before: Point, card: &Shaped) -> Point {
    let Some(shape) = card.shape.filter(|s| *s != "table") else {
        return end;
    };
    let length = hypot(end.x - before.x, end.y - before.y);
    if length == 0.0 {
        return end;
    }
    let way = Point {
        x: (end.x - before.x) / length,
        y: (end.y - before.y) / length,
    };
    // As the canvas draws it: half a pixel inside the card, for a box one pixel smaller (ObjectNode.vue).
    // A shape the reference does not know has no outline to stop at (it would throw there).
    let Some(drawing) = super::shapes::box_shape(
        shape,
        js_max(card.rect.width - 1.0, 1.0),
        js_max(card.rect.height - 1.0, 1.0),
    ) else {
        return end;
    };
    let outline: Vec<Point> = flatten(&drawing.outline)
        .into_iter()
        .map(|p| Point {
            x: p.x + card.rect.x + 0.5,
            y: p.y + card.rect.y + 0.5,
        })
        .collect();
    match meets(end, way, &outline) {
        Some(along) => Point {
            x: end.x + way.x * along,
            y: end.y + way.y * along,
        },
        None => end,
    }
}

/// `toOutlines`: a line's route from card `from` to card `to`, its two ends on the cards' outlines.
pub fn to_outlines(points: &[Point], from: &Shaped, to: &Shaped) -> Vec<Point> {
    if points.len() < 2 {
        return points.to_vec();
    }
    let mut ends = points.to_vec();
    let last = points.len() - 1;
    ends[0] = on_outline(points[0], points[1], from);
    ends[last] = on_outline(points[last], points[last - 1], to);
    ends
}

/// How round a line's bends are, in pixels.
const BEND_RADIUS: f64 = 8.0;

fn distance(a: Point, b: Point) -> f64 {
    hypot(b.x - a.x, b.y - a.y)
}

/// The point `length` along the way from `from` to `to`.
fn towards(from: Point, to: Point, length: f64) -> Point {
    let whole = distance(from, to);
    if whole == 0.0 {
        return from;
    }
    Point {
        x: from.x + ((to.x - from.x) * length) / whole,
        y: from.y + ((to.y - from.y) * length) / whole,
    }
}

/// What `routePath` gives: the SVG path of a line with round bends, and the middle of its route.
pub struct RoutePath {
    pub path: String,
    pub label_x: f64,
    pub label_y: f64,
}

/// `routePath`: the SVG path through the points, with rounded bends, and its label's place,
/// halfway along the route.
pub fn route_path(points: &[Point]) -> RoutePath {
    let n = number_string;
    let first = points[0];
    let mut path = format!("M {} {}", n(first.x), n(first.y));
    for i in 1..points.len().saturating_sub(1) {
        let (before, corner, after) = (points[i - 1], points[i], points[i + 1]);
        // A curve takes at most half of each piece, so two curves on one piece never overlap.
        let r = js_min(
            js_min(BEND_RADIUS, distance(before, corner) / 2.0),
            distance(corner, after) / 2.0,
        );
        let start = towards(corner, before, r);
        let end = towards(corner, after, r);
        path += &format!(
            " L {} {} Q {} {} {} {}",
            n(start.x),
            n(start.y),
            n(corner.x),
            n(corner.y),
            n(end.x),
            n(end.y)
        );
    }
    let last = points[points.len() - 1];
    path += &format!(" L {} {}", n(last.x), n(last.y));
    let lengths: Vec<f64> = (1..points.len())
        .map(|i| distance(points[i - 1], points[i]))
        .collect();
    let mut left = lengths.iter().fold(0.0, |sum, l| sum + l) / 2.0;
    let mut piece = 0;
    while piece + 1 < lengths.len() && left > lengths[piece] {
        left -= lengths[piece];
        piece += 1;
    }
    let label = if points.len() < 2 {
        // `points[piece + 1]` is undefined: `towards` reads NaN from it.
        Point {
            x: f64::NAN,
            y: f64::NAN,
        }
    } else {
        towards(points[piece], points[piece + 1], left)
    };
    RoutePath {
        path,
        label_x: label.x,
        label_y: label.y,
    }
}

/// Whether a point lies on the border of a box (`onBorder`).
fn on_border(point: Point, b: &Rect) -> bool {
    let (dx, dy) = (point.x - b.x, point.y - b.y);
    let level = (dy == 0.0 || dy == b.height) && dx >= 0.0 && dx <= b.width;
    let upright = (dx == 0.0 || dx == b.width) && dy >= 0.0 && dy <= b.height;
    level || upright
}

/// `joins`: whether a route still joins the two cards where they are now.
pub fn joins(route: &[Point], from: &Rect, to: &Rect) -> bool {
    route.len() >= 2 && on_border(route[0], from) && on_border(route[route.len() - 1], to)
}

/// `leaving`: where the line from `from` (inside `b`) towards `to` leaves the box.
fn leaving(b: &Rect, from: Point, to: Point) -> Point {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let tx = if dx > 0.0 {
        (b.x + b.width - from.x) / dx
    } else if dx < 0.0 {
        (b.x - from.x) / dx
    } else {
        f64::INFINITY
    };
    let ty = if dy > 0.0 {
        (b.y + b.height - from.y) / dy
    } else if dy < 0.0 {
        (b.y - from.y) / dy
    } else {
        f64::INFINITY
    };
    let t = js_min(tx, ty);
    Point {
        x: from.x + dx * t,
        y: from.y + dy * t,
    }
}

/// `tether`: from the border of a sticky note to the border of its card, along the line between
/// their middles; none for boxes that overlap.
pub fn tether(note: &Rect, card: &Rect) -> Option<(Point, Point)> {
    let apart = note.x >= card.x + card.width
        || card.x >= note.x + note.width
        || note.y >= card.y + card.height
        || card.y >= note.y + note.height;
    if !apart {
        return None;
    }
    let (a, b) = (centre_of(note), centre_of(card));
    Some((leaving(note, a, b), leaving(card, b, a)))
}

/// `tetherToLine`: from the border of a constraint's note to the middle of its line (#42); none
/// while the middle is under the note.
pub fn tether_to_line(note: &Rect, middle: Point) -> Option<(Point, Point)> {
    let inside = middle.x >= note.x
        && middle.x <= note.x + note.width
        && middle.y >= note.y
        && middle.y <= note.y + note.height;
    if inside {
        return None;
    }
    Some((leaving(note, centre_of(note), middle), middle))
}
