//! The outlines a box can have instead of a plain rectangle, as paths for a box of any size:
//! `boxShape` of apps/web `components/canvas/shapes.ts` (#116). The paths are the reference's
//! character for character, its numbers rounded to hundredths and printed as JavaScript prints
//! them, so that a line's end lands on the same outline and the display list draws the same.
//!
//! Sines and cosines come from `libm`, so native code, WebAssembly and iOS compute them alike,
//! and as V8 does (both are fdlibm's).

use std::f64::consts::{FRAC_1_SQRT_2, PI};

use serde::Serialize;

use crate::js::{hypot, number_string, round};

/// The room the outline takes from the box at each side, in px: the text keeps clear of it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Inset {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

const NONE: Inset = Inset {
    top: 0.0,
    right: 0.0,
    bottom: 0.0,
    left: 0.0,
};

/// How the outline shows, when not as a line around a ground.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    /// The ground alone (a data store has a line above and below, none at its sides).
    Ground,
    /// Nothing (a text, a comment beside a brace).
    None,
    /// Filled with the colour of the line (a junction).
    Solid,
    /// A sticky note.
    Note,
}

/// How a box of a shape is drawn (`ShapeDrawing`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ShapeDrawing {
    /// The outline: one closed path, filled and stroked.
    pub outline: String,
    /// Lines on it, stroked only: the rim of a cylinder, the bars of a subroutine.
    pub lines: Vec<String>,
    pub inset: Inset,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub look: Option<Look>,
    /// Shapes on it filled with the colour of the line, as the dot of a final state (J105).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filled: Option<Vec<String>>,
    /// Drawn in the colour of the text, not of a card's border (a device of a network).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub strong: bool,
}

impl ShapeDrawing {
    fn new(outline: String, lines: Vec<String>, inset: Inset) -> Self {
        ShapeDrawing {
            outline,
            lines,
            inset,
            look: None,
            filled: None,
            strong: false,
        }
    }

    fn look(mut self, look: Look) -> Self {
        self.look = Some(look);
        self
    }
}

/// The shapes of the Network library (`NETWORK_SHAPES`).
pub const NETWORK_SHAPES: [&str; 13] = [
    "router",
    "switch",
    "layer3Switch",
    "firewall",
    "server",
    "loadBalancer",
    "networkStorage",
    "accessPoint",
    "antenna",
    "workstation",
    "laptop",
    "mobile",
    "printer",
];

/// The shapes only a state machine has (`STATE_SHAPES`, J105).
pub const STATE_SHAPES: [&str; 7] = [
    "finalState",
    "bar",
    "shallowHistory",
    "deepHistory",
    "entryPoint",
    "exitPoint",
    "terminate",
];

/// The room above an icon node's icon, in px (`ICON_NODE_TOP`).
pub const ICON_NODE_TOP: f64 = 6.0;

/// The room a curly brace takes (`BRACE`).
const BRACE: f64 = 12.0;

/// A number rounded to hundredths and printed as JavaScript prints it (`n`).
fn n(value: f64) -> String {
    number_string(round(value * 100.0) / 100.0)
}

/// `Math.min` of positive, finite numbers.
fn min(a: f64, b: f64) -> f64 {
    a.min(b)
}

fn min3(a: f64, b: f64, c: f64) -> f64 {
    a.min(b).min(c)
}

/// A line from one point to another with an open head at its end, `head` long.
fn arrow(x1: f64, y1: f64, x2: f64, y2: f64, head: f64) -> String {
    let length = match hypot(x2 - x1, y2 - y1) {
        // `|| 1`: 0 and NaN are false.
        l if l == 0.0 || l.is_nan() => 1.0,
        l => l,
    };
    let (dx, dy) = ((x2 - x1) / length, (y2 - y1) / length);
    let (bx, by) = (x2 - dx * head, y2 - dy * head);
    let (px, py) = (-dy * head * 0.6, dx * head * 0.6);
    format!(
        "M{} {}L{} {}M{} {}L{} {}L{} {}",
        n(x1),
        n(y1),
        n(x2),
        n(y2),
        n(bx + px),
        n(by + py),
        n(x2),
        n(y2),
        n(bx - px),
        n(by - py)
    )
}

/// A small round dot, a light of a device, around x, y; its radius printed as it is.
fn dot(x: f64, y: f64, r: f64) -> String {
    let rs = number_string(r);
    format!(
        "M{} {}A{rs} {rs} 0 1 1 {} {}A{rs} {rs} 0 1 1 {} {}",
        n(x - r),
        n(y),
        n(x + r),
        n(y),
        n(x - r),
        n(y)
    )
}

/// How large the icon of a box with the shape `icon` is drawn (`iconNodeSize`).
pub fn icon_node_size(w: f64, h: f64) -> f64 {
    round(min3(56.0, h * 0.34, w * 0.5))
}

/// How high the band on top of a network shape is, where its sign stands.
fn sign_band(h: f64) -> f64 {
    min(36.0, h * 0.3)
}

/// A box with round corners.
fn rounded(w: f64, h: f64, r: f64) -> String {
    let (nr, nw, nh) = (n(r), n(w), n(h));
    format!(
        "M{nr} 0H{}A{nr} {nr} 0 0 1 {nw} {nr}V{}A{nr} {nr} 0 0 1 {} {nh}H{nr}A{nr} {nr} 0 0 1 0 {}V{nr}A{nr} {nr} 0 0 1 {nr} 0Z",
        n(w - r),
        n(h - r),
        n(w - r),
        n(h - r)
    )
}

/// Arcs of a wave around x, y, going up (`side` 0), to the left (-1) or to the right (1), at each radius.
fn waves(x: f64, y: f64, radii: &[f64], side: i8) -> Vec<String> {
    let spread = PI / 4.0;
    let middle = match side {
        0 => -PI / 2.0,
        1 => 0.0,
        _ => PI,
    };
    radii
        .iter()
        .map(|&r| {
            let (a, b) = (middle - spread, middle + spread);
            format!(
                "M{} {}A{} {} 0 0 1 {} {}",
                n(x + r * libm::cos(a)),
                n(y + r * libm::sin(a)),
                n(r),
                n(r),
                n(x + r * libm::cos(b)),
                n(y + r * libm::sin(b))
            )
        })
        .collect()
}

/// A flat box seen from above and the front: its top `t` deep, leaning `s` to the right.
struct Slab {
    outline: String,
    edges: String,
    w: f64,
    t: f64,
    s: f64,
}

impl Slab {
    fn new(w: f64, h: f64, t: f64, s: f64) -> Self {
        Slab {
            outline: format!(
                "M0 {}L{} 0H{}V{}L{} {}H0Z",
                n(t),
                n(s),
                n(w),
                n(h - t),
                n(w - s),
                n(h)
            ),
            edges: format!(
                "M0 {}H{}L{} 0M{} {}V{}",
                n(t),
                n(w - s),
                n(w),
                n(w - s),
                n(t),
                n(h)
            ),
            w,
            t,
            s,
        }
    }

    /// The middle of the top at height y: the top leans, and what is drawn on it with it.
    fn middle(&self, y: f64) -> f64 {
        self.w / 2.0 + self.s / 2.0 - (self.s * y) / self.t
    }
}

/// The cloud, in a box one wide and one high: where it starts, then its curves.
const CLOUD_START: [f64; 2] = [0.25, 0.92];
const CLOUD: [[f64; 6]; 6] = [
    [0.04, 0.94, -0.02, 0.6, 0.13, 0.5],
    [0.03, 0.22, 0.3, 0.08, 0.42, 0.24],
    [0.5, 0.0, 0.84, 0.02, 0.83, 0.32],
    [1.0, 0.3, 1.04, 0.64, 0.88, 0.7],
    [0.95, 0.94, 0.7, 0.98, 0.62, 0.9],
    [0.52, 1.0, 0.34, 1.0, 0.25, 0.92],
];

/// An ellipse that keeps `gap` from the sides of the box.
fn ellipse(gap: f64, w: f64, h: f64) -> String {
    let (rx, ry) = (n(w / 2.0 - gap), n(h / 2.0 - gap));
    format!(
        "M{} {}A{rx} {ry} 0 1 1 {} {}A{rx} {ry} 0 1 1 {} {}Z",
        n(gap),
        n(h / 2.0),
        n(w - gap),
        n(h / 2.0),
        n(gap),
        n(h / 2.0)
    )
}

/// A sheet with a wavy lower edge, the wave `a` high.
fn sheet(w: f64, h: f64, a: f64) -> String {
    format!(
        "M0 0H{}V{}Q{} {} {} {}T0 {}Z",
        n(w),
        n(h - a),
        n(w * 0.75),
        n(h - 3.0 * a),
        n(w / 2.0),
        n(h - a),
        n(h - a)
    )
}

/// A curly brace over the height of the box: its point at `x`, opening towards `way` (1: right).
fn brace(x: f64, way: f64, h: f64) -> String {
    let r = min(10.0, h / 8.0);
    let (far, mid) = (x + way * BRACE, x + (way * BRACE) / 2.0);
    let nm = n(mid);
    format!(
        "M{} 0Q{nm} 0 {nm} {}V{}Q{nm} {} {} {}Q{nm} {} {nm} {}V{}Q{nm} {} {} {}",
        n(far),
        n(r),
        n(h / 2.0 - r),
        n(h / 2.0),
        n(x),
        n(h / 2.0),
        n(h / 2.0),
        n(h / 2.0 + r),
        n(h - r),
        n(h),
        n(far),
        n(h)
    )
}

/// A closed path through points given in a box one wide and one high.
fn polygon(w: f64, h: f64, points: &[[f64; 2]]) -> String {
    let at: Vec<String> = points
        .iter()
        .map(|[x, y]| format!("{} {}", n(x * w), n(y * h)))
        .collect();
    format!("M{}Z", at.join("L"))
}

/// A five-pointed star filling the box: its points and the corners between them.
fn star() -> [[f64; 2]; 10] {
    let mut points = [[0.0; 2]; 10];
    for (at, point) in points.iter_mut().enumerate() {
        let angle = -PI / 2.0 + (at as f64 * PI) / 5.0;
        let reach = if at % 2 == 0 { 1.0 } else { 0.42 };
        // The star is 2 cos 18° wide and 1 + cos 36° high: scaled to fill the box.
        *point = [
            0.5 + (libm::cos(angle) * reach) / (2.0 * libm::cos(PI / 10.0)),
            (1.0 + libm::sin(angle) * reach) / (1.0 + libm::cos(PI / 5.0)),
        ];
    }
    points
}

/// The rim of a cylinder at height `y`, `ry` deep.
fn rim(w: f64, ry: f64, y: f64) -> String {
    format!(
        "M0 {}A{} {} 0 0 0 {} {}",
        n(y),
        n(w / 2.0),
        n(ry),
        n(w),
        n(y)
    )
}

/// A cylinder standing, its ends `ry` deep.
fn cylinder(w: f64, h: f64, ry: f64) -> String {
    format!(
        "M0 {}A{} {} 0 0 1 {} {}V{}A{} {} 0 0 1 0 {}Z",
        n(ry),
        n(w / 2.0),
        n(ry),
        n(w),
        n(ry),
        n(h - ry),
        n(w / 2.0),
        n(ry),
        n(h - ry)
    )
}

/// The inset of a round shape: an eighth of the box at each side.
fn eighth(w: f64, h: f64) -> Inset {
    Inset {
        top: h / 8.0,
        bottom: h / 8.0,
        left: w / 8.0,
        right: w / 8.0,
    }
}

/// Two crossed lines from (l, t) to (r, b) and from (r, t) to (l, b).
fn crossed(l: f64, r: f64, t: f64, b: f64) -> Vec<String> {
    vec![
        format!("M{} {}L{} {}", n(l), n(t), n(r), n(b)),
        format!("M{} {}L{} {}", n(r), n(t), n(l), n(b)),
    ]
}

/// The drawing of a shape for a box `w` wide and `h` high, its top left corner at 0, 0; `None`
/// for a shape the reference does not know (it gives `undefined`).
pub fn box_shape(shape: &str, w: f64, h: f64) -> Option<ShapeDrawing> {
    let mut drawing = outline_of(shape, w, h)?;
    // A pseudostate's sign is what it is (J105), as a device's is: in the colour of the text. So is
    // the chip of a device of our own (#51).
    if NETWORK_SHAPES.contains(&shape) || STATE_SHAPES.contains(&shape) || shape == "device" {
        drawing.strong = true;
    }
    Some(drawing)
}

fn outline_of(shape: &str, w: f64, h: f64) -> Option<ShapeDrawing> {
    let bx = || format!("M0 0H{}V{}H0Z", n(w), n(h));
    let drawing = match shape {
        "cylinder" => {
            let ry = min(12.0, h / 6.0);
            ShapeDrawing::new(
                cylinder(w, h, ry),
                vec![rim(w, ry, ry)],
                Inset {
                    top: 2.0 * ry,
                    bottom: ry,
                    ..NONE
                },
            )
        }
        "queue" => {
            let rx = min(12.0, w / 10.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}A{} {} 0 0 1 {} {}H{}A{} {} 0 0 1 {} 0Z",
                    n(rx),
                    n(w - rx),
                    n(rx),
                    n(h / 2.0),
                    n(w - rx),
                    n(h),
                    n(rx),
                    n(rx),
                    n(h / 2.0),
                    n(rx)
                ),
                vec![format!(
                    "M{} 0A{} {} 0 0 0 {} {}",
                    n(w - rx),
                    n(rx),
                    n(h / 2.0),
                    n(w - rx),
                    n(h)
                )],
                Inset {
                    left: rx,
                    right: 2.0 * rx,
                    ..NONE
                },
            )
        }
        "document" => {
            let a = min(10.0, h / 8.0);
            ShapeDrawing::new(
                sheet(w, h, a),
                vec![],
                Inset {
                    bottom: 2.0 * a,
                    ..NONE
                },
            )
        }
        "hexagon" => {
            let d = min(24.0, w / 6.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}L{} {}L{} {}H{}L0 {}Z",
                    n(d),
                    n(w - d),
                    n(w),
                    n(h / 2.0),
                    n(w - d),
                    n(h),
                    n(d),
                    n(h / 2.0)
                ),
                vec![],
                Inset {
                    left: d,
                    right: d,
                    ..NONE
                },
            )
        }
        "diamond" => ShapeDrawing::new(
            format!(
                "M{} 0L{} {}L{} {}L0 {}Z",
                n(w / 2.0),
                n(w),
                n(h / 2.0),
                n(w / 2.0),
                n(h),
                n(h / 2.0)
            ),
            vec![],
            Inset {
                top: h / 5.0,
                bottom: h / 5.0,
                left: w / 5.0,
                right: w / 5.0,
            },
        ),
        "circle" => ShapeDrawing::new(
            format!(
                "M0 {}A{} {} 0 1 1 {} {}A{} {} 0 1 1 0 {}Z",
                n(h / 2.0),
                n(w / 2.0),
                n(h / 2.0),
                n(w),
                n(h / 2.0),
                n(w / 2.0),
                n(h / 2.0),
                n(h / 2.0)
            ),
            vec![],
            eighth(w, h),
        ),
        "stadium" => {
            // Round ends as far as the box allows: on a box higher than wide they meet in the middle.
            let r = min(h, w) / 2.0;
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}A{} {} 0 0 1 {} {}H{}A{} {} 0 0 1 {} 0Z",
                    n(r),
                    n(w - r),
                    n(r),
                    n(h / 2.0),
                    n(w - r),
                    n(h),
                    n(r),
                    n(r),
                    n(h / 2.0),
                    n(r)
                ),
                vec![],
                Inset {
                    left: r / 3.0,
                    right: r / 3.0,
                    ..NONE
                },
            )
        }
        "parallelogram" => {
            let s = min(20.0, w / 8.0);
            ShapeDrawing::new(
                format!("M{} 0H{}L{} {}H0Z", n(s), n(w), n(w - s), n(h)),
                vec![],
                Inset {
                    left: s,
                    right: s,
                    ..NONE
                },
            )
        }
        "cloud" => {
            let at = |x: f64, y: f64| format!("{} {}", n(x * w), n(y * h));
            let path: String = CLOUD
                .iter()
                .map(|[x1, y1, x2, y2, x, y]| {
                    format!("C{} {} {}", at(*x1, *y1), at(*x2, *y2), at(*x, *y))
                })
                .collect();
            ShapeDrawing::new(
                format!("M{}{path}Z", at(CLOUD_START[0], CLOUD_START[1])),
                vec![],
                Inset {
                    top: h / 6.0,
                    bottom: h / 8.0,
                    left: w / 8.0,
                    right: w / 8.0,
                },
            )
        }
        "subroutine" => {
            let bar = 10.0;
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M10 0V{}", n(h)),
                    format!("M{} 0V{}", n(w - bar), n(h)),
                ],
                Inset {
                    left: bar,
                    right: bar,
                    ..NONE
                },
            )
        }
        "page" => {
            let f = min3(18.0, w / 8.0, h / 4.0);
            ShapeDrawing::new(
                format!("M0 0H{}L{} {}V{}H0Z", n(w - f), n(w), n(f), n(h)),
                vec![format!("M{} 0V{}H{}", n(w - f), n(f), n(w))],
                NONE,
            )
        }
        "folder" => {
            let t = min(14.0, h / 7.0);
            let tab = min(80.0, w * 0.4);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}L{} {}H{}V{}H0Z",
                    n(tab),
                    n(tab + t / 2.0),
                    n(t),
                    n(w),
                    n(h)
                ),
                vec![format!("M0 {}H{}", n(t), n(tab + t / 2.0))],
                Inset { top: t, ..NONE },
            )
        }
        "step" => {
            let d = min(22.0, w / 7.0);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}L{} {}L{} {}H0L{} {}Z",
                    n(w - d),
                    n(w),
                    n(h / 2.0),
                    n(w - d),
                    n(h),
                    n(d),
                    n(h / 2.0)
                ),
                vec![],
                Inset {
                    left: d,
                    right: d,
                    ..NONE
                },
            )
        }
        "callout" => {
            let t = min(16.0, h / 6.0);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}V{}H{}L{} {}V{}H0Z",
                    n(w),
                    n(h - t),
                    n(w * 0.34),
                    n(w * 0.2),
                    n(h),
                    n(h - t)
                ),
                vec![],
                Inset { bottom: t, ..NONE },
            )
        }
        "storedData" => {
            let c = min(14.0, w / 10.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}A{} {} 0 0 0 {} {}H{}A{} {} 0 0 1 {} 0Z",
                    n(c),
                    n(w),
                    n(c),
                    n(h / 2.0),
                    n(w),
                    n(h),
                    n(c),
                    n(c),
                    n(h / 2.0),
                    n(c)
                ),
                vec![],
                Inset {
                    left: c,
                    right: 2.0 * c,
                    ..NONE
                },
            )
        }
        "text" => ShapeDrawing::new(bx(), vec![], NONE).look(Look::None),
        "leanLeft" => {
            let s = min(20.0, w / 8.0);
            ShapeDrawing::new(
                format!("M0 0H{}L{} {}H{}Z", n(w - s), n(w), n(h), n(s)),
                vec![],
                Inset {
                    left: s,
                    right: s,
                    ..NONE
                },
            )
        }
        "trapezoid" => {
            let s = min(24.0, w / 7.0);
            ShapeDrawing::new(
                format!("M{} 0H{}L{} {}H0Z", n(s), n(w - s), n(w), n(h)),
                vec![],
                Inset {
                    left: s,
                    right: s,
                    ..NONE
                },
            )
        }
        "invTrapezoid" => {
            let s = min(24.0, w / 7.0);
            ShapeDrawing::new(
                format!("M0 0H{}L{} {}H{}Z", n(w), n(w - s), n(h), n(s)),
                vec![],
                Inset {
                    left: s,
                    right: s,
                    ..NONE
                },
            )
        }
        "odd" => {
            let d = min(20.0, w / 8.0);
            ShapeDrawing::new(
                format!("M0 0H{}V{}H0L{} {}Z", n(w), n(h), n(d), n(h / 2.0)),
                vec![],
                Inset { left: d, ..NONE },
            )
        }
        "doubleCircle" => {
            let g = 5.0;
            let mut inner = ellipse(g, w, h);
            inner.pop();
            ShapeDrawing::new(
                ellipse(0.0, w, h),
                vec![inner],
                Inset {
                    top: h / 8.0 + g,
                    bottom: h / 8.0 + g,
                    left: w / 8.0 + g,
                    right: w / 8.0 + g,
                },
            )
        }
        "card" => {
            let d = min3(16.0, w / 8.0, h / 4.0);
            ShapeDrawing::new(
                format!("M{} 0H{}V{}H0V{}Z", n(d), n(w), n(h), n(d)),
                vec![],
                NONE,
            )
        }
        "delay" => {
            let r = min(h, w) / 2.0;
            ShapeDrawing::new(
                format!(
                    "M0 0H{}A{} {} 0 0 1 {} {}H0Z",
                    n(w - r),
                    n(r),
                    n(h / 2.0),
                    n(w - r),
                    n(h)
                ),
                vec![],
                Inset {
                    right: r / 3.0,
                    ..NONE
                },
            )
        }
        "disk" => {
            // Flatter than the database on a low box: the second rim takes room from the text too.
            let ry = min(12.0, h / 7.0);
            let gap = min(6.0, h / 16.0);
            ShapeDrawing::new(
                cylinder(w, h, ry),
                vec![rim(w, ry, ry), rim(w, ry, ry + gap)],
                Inset {
                    top: 2.0 * ry + gap,
                    bottom: ry,
                    ..NONE
                },
            )
        }
        "display" => {
            let d = min(20.0, w / 8.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}A{} {} 0 0 1 {} {}H{}L0 {}Z",
                    n(d),
                    n(w - d),
                    n(d),
                    n(h / 2.0),
                    n(w - d),
                    n(h),
                    n(d),
                    n(h / 2.0)
                ),
                vec![],
                Inset {
                    left: d,
                    right: d,
                    ..NONE
                },
            )
        }
        "divided" => {
            let t = min(12.0, h / 7.0);
            ShapeDrawing::new(
                bx(),
                vec![format!("M0 {}H{}", n(t), n(w))],
                Inset { top: t, ..NONE },
            )
        }
        "triangle" => ShapeDrawing::new(
            format!("M{} 0L{} {}H0Z", n(w / 2.0), n(w), n(h)),
            vec![],
            Inset {
                top: h * 0.35,
                bottom: 0.0,
                left: w * 0.2,
                right: w * 0.2,
            },
        ),
        "flippedTriangle" => ShapeDrawing::new(
            format!("M0 0H{}L{} {}Z", n(w), n(w / 2.0), n(h)),
            vec![],
            Inset {
                top: 0.0,
                bottom: h * 0.35,
                left: w * 0.2,
                right: w * 0.2,
            },
        ),
        "internalStorage" => {
            let g = 10.0;
            ShapeDrawing::new(
                bx(),
                vec![format!("M10 0V{}", n(h)), format!("M0 10H{}", n(w))],
                Inset {
                    left: g,
                    top: g,
                    ..NONE
                },
            )
        }
        "linedDocument" => {
            let a = min(10.0, h / 8.0);
            let g = 10.0;
            ShapeDrawing::new(
                sheet(w, h, a),
                vec![format!("M10 0V{}", n(h - a))],
                Inset {
                    left: g,
                    bottom: 2.0 * a,
                    ..NONE
                },
            )
        }
        "linedProcess" => {
            let g = 10.0;
            ShapeDrawing::new(
                bx(),
                vec![format!("M10 0V{}", n(h))],
                Inset { left: g, ..NONE },
            )
        }
        "loopLimit" => {
            let d = min3(16.0, w / 8.0, h / 4.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}L{} {}V{}H0V{}Z",
                    n(d),
                    n(w - d),
                    n(w),
                    n(d),
                    n(h),
                    n(d)
                ),
                vec![],
                NONE,
            )
        }
        "manualInput" => {
            let s = min(18.0, h / 5.0);
            ShapeDrawing::new(
                format!("M0 {}L{} 0V{}H0Z", n(s), n(w), n(h)),
                vec![],
                Inset { top: s, ..NONE },
            )
        }
        "documents" => {
            // Three sheets, each a little up and to the right of the one before it; the front one is
            // where the text stands.
            let a = min(10.0, h / 8.0);
            let g = 5.0;
            let front = w - 2.0 * g;
            ShapeDrawing::new(
                format!(
                    "M0 10H5V5H10V0H{}V{}H{}V{}H{}V{}Q{} {} {} {}T0 {}Z",
                    n(w),
                    n(h - a - 2.0 * g),
                    n(w - g),
                    n(h - a - g),
                    n(front),
                    n(h - a),
                    n(front * 0.75),
                    n(h - 3.0 * a),
                    n(front / 2.0),
                    n(h - a),
                    n(h - a)
                ),
                vec![
                    format!("M10 5H{}V{}", n(w - g), n(h - a - 2.0 * g)),
                    format!("M5 10H{}V{}", n(front), n(h - a - g)),
                ],
                Inset {
                    top: 2.0 * g,
                    right: 2.0 * g,
                    bottom: 2.0 * a,
                    ..NONE
                },
            )
        }
        "processes" => {
            let g = 5.0;
            ShapeDrawing::new(
                format!(
                    "M0 10H5V5H10V0H{}V{}H{}V{}H{}V{}H0Z",
                    n(w),
                    n(h - 2.0 * g),
                    n(w - g),
                    n(h - g),
                    n(w - 2.0 * g),
                    n(h)
                ),
                vec![
                    format!("M10 5H{}V{}", n(w - g), n(h - 2.0 * g)),
                    format!("M5 10H{}V{}", n(w - 2.0 * g), n(h - g)),
                ],
                Inset {
                    top: 2.0 * g,
                    right: 2.0 * g,
                    ..NONE
                },
            )
        }
        "paperTape" => {
            let a = min(6.0, h / 12.0);
            ShapeDrawing::new(
                format!(
                    "M0 {}Q{} 0 {} {}T{} {}V{}Q{} {} {} {}T0 {}Z",
                    n(2.0 * a),
                    n(w / 4.0),
                    n(w / 2.0),
                    n(2.0 * a),
                    n(w),
                    n(2.0 * a),
                    n(h - 2.0 * a),
                    n(w * 0.75),
                    n(h - 4.0 * a),
                    n(w / 2.0),
                    n(h - 2.0 * a),
                    n(h - 2.0 * a)
                ),
                vec![],
                Inset {
                    top: 3.0 * a,
                    bottom: 3.0 * a,
                    ..NONE
                },
            )
        }
        "taggedDocument" => {
            let a = min(10.0, h / 8.0);
            let t = min(16.0, w / 8.0);
            ShapeDrawing::new(
                sheet(w, h, a),
                vec![format!(
                    "M{} {}L{} {}",
                    n(w - t),
                    n(h - a - 2.0),
                    n(w),
                    n(h - a - t)
                )],
                Inset {
                    bottom: 2.0 * a,
                    ..NONE
                },
            )
        }
        "taggedProcess" => {
            let t = min3(16.0, w / 8.0, h / 4.0);
            ShapeDrawing::new(
                bx(),
                vec![format!("M{} {}L{} {}", n(w - t), n(h), n(w), n(h - t))],
                NONE,
            )
        }
        "brace" => ShapeDrawing::new(
            bx(),
            vec![brace(0.0, 1.0, h)],
            Inset {
                left: BRACE,
                ..NONE
            },
        )
        .look(Look::None),
        "braceRight" => ShapeDrawing::new(
            bx(),
            vec![brace(w, -1.0, h)],
            Inset {
                right: BRACE,
                ..NONE
            },
        )
        .look(Look::None),
        "braces" => ShapeDrawing::new(
            bx(),
            vec![brace(0.0, 1.0, h), brace(w, -1.0, h)],
            Inset {
                left: BRACE,
                right: BRACE,
                ..NONE
            },
        )
        .look(Look::None),
        "bang" => {
            // A burst: points on an ellipse, every other one drawn in.
            let points: Vec<String> = (0..24)
                .map(|at| {
                    let reach = if at % 2 == 0 { 1.0 } else { 0.82 };
                    let angle = (at as f64 / 24.0) * 2.0 * PI;
                    format!(
                        "{} {}",
                        n(w / 2.0 + (libm::cos(angle) * reach * w) / 2.0),
                        n(h / 2.0 + (libm::sin(angle) * reach * h) / 2.0)
                    )
                })
                .collect();
            ShapeDrawing::new(
                format!("M{}Z", points.join("L")),
                vec![],
                Inset {
                    top: h / 5.0,
                    bottom: h / 5.0,
                    left: w / 6.0,
                    right: w / 6.0,
                },
            )
        }
        "browser" => {
            let t = min(16.0, h / 6.0);
            let dot = |x: f64| {
                format!(
                    "M{} {}A2 2 0 1 1 {} {}A2 2 0 1 1 {} {}",
                    n(x - 2.0),
                    n(t / 2.0),
                    n(x + 2.0),
                    n(t / 2.0),
                    n(x - 2.0),
                    n(t / 2.0)
                )
            };
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}", n(t), n(w)),
                    dot(9.0),
                    dot(17.0),
                    dot(25.0),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "console" => {
            let t = min(16.0, h / 6.0);
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}", n(t), n(w)),
                    format!(
                        "M7 {}L10 {}L7 {}",
                        n(t / 2.0 - 3.0),
                        n(t / 2.0),
                        n(t / 2.0 + 3.0)
                    ),
                    format!("M13 {}H19", n(t / 2.0 + 3.0)),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "bucket" => {
            let s = min(16.0, w / 8.0);
            let ry = min(8.0, h / 8.0);
            ShapeDrawing::new(
                format!(
                    "M0 {}A{} {} 0 0 1 {} {}L{} {}A{} {} 0 0 1 {} {}Z",
                    n(ry),
                    n(w / 2.0),
                    n(ry),
                    n(w),
                    n(ry),
                    n(w - s),
                    n(h - ry),
                    n(w / 2.0 - s),
                    n(ry),
                    n(s),
                    n(h - ry)
                ),
                vec![rim(w, ry, ry)],
                Inset {
                    top: 2.0 * ry,
                    bottom: ry,
                    left: s,
                    right: s,
                },
            )
        }
        "dataStore" => ShapeDrawing::new(
            bx(),
            vec![format!("M0 0H{}", n(w)), format!("M0 {}H{}", n(h), n(w))],
            NONE,
        )
        .look(Look::Ground),
        "star" => ShapeDrawing::new(
            polygon(w, h, &star()),
            vec![],
            Inset {
                top: h * 0.3,
                bottom: h * 0.16,
                left: w * 0.24,
                right: w * 0.24,
            },
        ),
        "pentagon" => ShapeDrawing::new(
            polygon(
                w,
                h,
                &[
                    [0.5, 0.0],
                    [1.0, 0.38],
                    [0.81, 1.0],
                    [0.19, 1.0],
                    [0.0, 0.38],
                ],
            ),
            vec![],
            Inset {
                top: h * 0.2,
                bottom: 0.0,
                left: w * 0.12,
                right: w * 0.12,
            },
        ),
        "octagon" => {
            let c = min(w, h) * 0.29;
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}L{} {}V{}L{} {}H{}L0 {}V{}Z",
                    n(c),
                    n(w - c),
                    n(w),
                    n(c),
                    n(h - c),
                    n(w - c),
                    n(h),
                    n(c),
                    n(h - c),
                    n(c)
                ),
                vec![],
                Inset {
                    top: 0.0,
                    bottom: 0.0,
                    left: c / 2.0,
                    right: c / 2.0,
                },
            )
        }
        "cross" => {
            let (x1, x2, y1, y2) = (w / 3.0, (2.0 * w) / 3.0, h / 3.0, (2.0 * h) / 3.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}V{}H{}V{}H{}V{}H{}V{}H0V{}H{}Z",
                    n(x1),
                    n(x2),
                    n(y1),
                    n(w),
                    n(y2),
                    n(x2),
                    n(h),
                    n(x1),
                    n(y2),
                    n(y1),
                    n(x1)
                ),
                vec![],
                Inset {
                    top: h * 0.24,
                    bottom: h * 0.24,
                    left: w * 0.24,
                    right: w * 0.24,
                },
            )
        }
        "arrowRight" => {
            let d = min(h * 0.6, w * 0.4);
            ShapeDrawing::new(
                format!(
                    "M0 {}H{}V0L{} {}L{} {}V{}H0Z",
                    n(h / 4.0),
                    n(w - d),
                    n(w),
                    n(h / 2.0),
                    n(w - d),
                    n(h),
                    n((3.0 * h) / 4.0)
                ),
                vec![],
                Inset {
                    top: h / 5.0,
                    bottom: h / 5.0,
                    left: 0.0,
                    right: d / 2.0,
                },
            )
        }
        "arrowLeft" => {
            let d = min(h * 0.6, w * 0.4);
            ShapeDrawing::new(
                format!(
                    "M{} {}H{}V0L0 {}L{} {}V{}H{}Z",
                    n(w),
                    n(h / 4.0),
                    n(d),
                    n(h / 2.0),
                    n(d),
                    n(h),
                    n((3.0 * h) / 4.0),
                    n(w)
                ),
                vec![],
                Inset {
                    top: h / 5.0,
                    bottom: h / 5.0,
                    left: d / 2.0,
                    right: 0.0,
                },
            )
        }
        "arrowBoth" => {
            let d = min(h * 0.5, w * 0.3);
            ShapeDrawing::new(
                format!(
                    "M0 {}L{} 0V{}H{}V0L{} {}L{} {}V{}H{}V{}Z",
                    n(h / 2.0),
                    n(d),
                    n(h / 4.0),
                    n(w - d),
                    n(w),
                    n(h / 2.0),
                    n(w - d),
                    n(h),
                    n((3.0 * h) / 4.0),
                    n(d),
                    n(h)
                ),
                vec![],
                Inset {
                    top: h / 5.0,
                    bottom: h / 5.0,
                    left: d / 2.0,
                    right: d / 2.0,
                },
            )
        }
        "tag" => {
            let d = min(22.0, w / 7.0);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}L{} {}L{} {}H0Z",
                    n(w - d),
                    n(w),
                    n(h / 2.0),
                    n(w - d),
                    n(h)
                ),
                vec![],
                Inset { right: d, ..NONE },
            )
        }
        "circlePlus" => ShapeDrawing::new(
            ellipse(0.0, w, h),
            vec![
                format!("M{} 0V{}", n(w / 2.0), n(h)),
                format!("M0 {}H{}", n(h / 2.0), n(w)),
            ],
            eighth(w, h),
        ),
        "circleCross" => {
            let (dx, dy) = ((w / 2.0) * FRAC_1_SQRT_2, (h / 2.0) * FRAC_1_SQRT_2);
            let (l, r, t, b) = (w / 2.0 - dx, w / 2.0 + dx, h / 2.0 - dy, h / 2.0 + dy);
            ShapeDrawing::new(ellipse(0.0, w, h), crossed(l, r, t, b), eighth(w, h))
        }
        "filledCircle" => {
            ShapeDrawing::new(ellipse(0.0, w, h), vec![], eighth(w, h)).look(Look::Solid)
        }
        "offPage" => ShapeDrawing::new(
            format!(
                "M0 0H{}V{}L{} {}L0 {}Z",
                n(w),
                n(h * 0.65),
                n(w / 2.0),
                n(h),
                n(h * 0.65)
            ),
            vec![],
            Inset {
                bottom: h * 0.3,
                ..NONE
            },
        ),
        "hourglass" => {
            ShapeDrawing::new(format!("M0 0H{}L0 {}H{}Z", n(w), n(h), n(w)), vec![], NONE)
        }
        "bolt" => ShapeDrawing::new(
            polygon(
                w,
                h,
                &[
                    [0.62, 0.0],
                    [0.12, 0.56],
                    [0.46, 0.56],
                    [0.34, 1.0],
                    [0.88, 0.4],
                    [0.54, 0.4],
                    [0.72, 0.0],
                ],
            ),
            vec![],
            NONE,
        ),
        "magneticTape" => ShapeDrawing::new(
            ellipse(0.0, w, h),
            vec![format!("M{} {}H{}", n(w / 2.0), n(h), n(w))],
            eighth(w, h),
        ),
        "bracket" => ShapeDrawing::new(
            bx(),
            vec![format!("M12 0H0V{}H12", n(h))],
            Inset {
                left: BRACE,
                ..NONE
            },
        )
        .look(Look::None),
        "speechBubble" => {
            let e = h * 0.85;
            let (rx, ry) = (w / 2.0, e / 2.0);
            // `** 2`: fdlibm's pow gives x * x for a power of 2.
            let at = |x: f64| {
                let u = (x - rx) / rx;
                ry + ry * (1.0 - u * u).sqrt()
            };
            let (x1, x2) = (w * 0.28, w * 0.42);
            ShapeDrawing::new(
                format!(
                    "M{} {}A{} {} 0 1 0 {} {}L{} {}Z",
                    n(x2),
                    n(at(x2)),
                    n(rx),
                    n(ry),
                    n(x1),
                    n(at(x1)),
                    n(w * 0.2),
                    n(h)
                ),
                vec![],
                Inset {
                    top: e / 8.0,
                    bottom: h - e + e / 8.0,
                    left: w / 8.0,
                    right: w / 8.0,
                },
            )
        }
        "stickyNote" => {
            // A square of paper, its lower right corner a little lifted.
            let c = min3(18.0, w / 6.0, h / 6.0);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}V{}Q{} {} {} {}H0Z",
                    n(w),
                    n(h - c),
                    n(w - c / 3.0),
                    n(h - c / 3.0),
                    n(w - c),
                    n(h)
                ),
                vec![],
                NONE,
            )
            .look(Look::Note)
        }
        "router" => {
            // A flat cylinder; on its top four arrows, two going out and two coming in.
            let ry = min(18.0, h * 0.15);
            let (cx, cy) = (w / 2.0, ry);
            let (a, b) = (ry * 0.62, min(ry * 0.62 * 3.0, w * 0.22));
            let head = min(5.0, ry * 0.4);
            ShapeDrawing::new(
                cylinder(w, h, ry),
                vec![
                    rim(w, ry, ry),
                    arrow(cx + b * 0.2, cy - a * 0.2, cx + b, cy - a, head),
                    arrow(cx - b * 0.2, cy + a * 0.2, cx - b, cy + a, head),
                    arrow(cx - b, cy - a, cx - b * 0.2, cy - a * 0.2, head),
                    arrow(cx + b, cy + a, cx + b * 0.2, cy + a * 0.2, head),
                ],
                Inset {
                    top: 2.0 * ry,
                    bottom: ry,
                    ..NONE
                },
            )
        }
        "switch" | "layer3Switch" => {
            // A flat box with arrows on its top: to and fro; a layer 3 switch also up and down.
            let t = sign_band(h);
            let s = min(t, w * 0.12);
            let slab = Slab::new(w, h, t, s);
            let middle = |y: f64| slab.middle(y);
            let head = min(5.0, t * 0.16);
            let reach = min(w * 0.2, 44.0);
            let (y1, y2) = (t * 0.33, t * 0.67);
            let signs = if shape == "switch" {
                vec![
                    arrow(middle(y1) - reach, y1, middle(y1) + reach, y1, head),
                    arrow(middle(y2) + reach, y2, middle(y2) - reach, y2, head),
                ]
            } else {
                vec![
                    arrow(middle(y1) - reach, y1, middle(y1) - 4.0, y1, head),
                    arrow(middle(y2) - 4.0, y2, middle(y2) - reach, y2, head),
                    arrow(
                        middle(t / 2.0) + reach * 0.35,
                        t * 0.85,
                        middle(t / 2.0) + reach * 0.35,
                        t * 0.15,
                        head,
                    ),
                    arrow(
                        middle(t / 2.0) + reach * 0.75,
                        t * 0.15,
                        middle(t / 2.0) + reach * 0.75,
                        t * 0.85,
                        head,
                    ),
                ]
            };
            let mut lines = vec![slab.edges.clone()];
            lines.extend(signs);
            ShapeDrawing::new(
                slab.outline.clone(),
                lines,
                Inset {
                    top: t,
                    right: s,
                    ..NONE
                },
            )
        }
        "firewall" => {
            // Three courses of bricks on top, each half a brick on from the one above.
            let t = sign_band(h);
            let course = t / 3.0;
            let brick = min(28.0, w / 6.0);
            let mut joints = String::new();
            for row in 0..3 {
                let row = f64::from(row);
                let mut x = if row % 2.0 == 0.0 { brick } else { brick / 2.0 };
                while x < w - 2.0 {
                    joints.push_str(&format!(
                        "M{} {}V{}",
                        n(x),
                        n(row * course),
                        n((row + 1.0) * course)
                    ));
                    x += brick;
                }
            }
            ShapeDrawing::new(
                bx(),
                vec![
                    format!(
                        "M0 {}H{}M0 {}H{}M0 {}H{}",
                        n(course),
                        n(w),
                        n(2.0 * course),
                        n(w),
                        n(t),
                        n(w)
                    ),
                    joints,
                ],
                Inset { top: t, ..NONE },
            )
        }
        "server" => {
            // Two units of a rack, each with its light at the left and a slot at the right. Both keep
            // clear of the button that opens the card, in its top left corner.
            let t = sign_band(h);
            let unit = t / 2.0;
            let slot = |y: f64| format!("M{} {}H{}", n(w * 0.55), n(y), n(w - 12.0));
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}M0 {}H{}", n(unit), n(w), n(t), n(w)),
                    dot(34.0, unit / 2.0, 2.0) + &dot(34.0, unit * 1.5, 2.0),
                    slot(unit / 2.0) + &slot(unit * 1.5),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "loadBalancer" => {
            // One line comes in and is spread over three going out.
            let t = sign_band(h);
            let (cx, cy) = (w / 2.0, t / 2.0);
            let reach = min(40.0, w * 0.2);
            let spread = t * 0.3;
            let head = min(5.0, t * 0.16);
            let from = cx - reach * 0.2;
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}", n(t), n(w)),
                    format!("M{} {}H{}", n(cx - reach), n(cy), n(from)),
                    arrow(from, cy, cx + reach, cy - spread, head),
                    arrow(from, cy, cx + reach, cy, head),
                    arrow(from, cy, cx + reach, cy + spread, head),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "networkStorage" => {
            // A row of drives standing side by side, and a light at the right; clear of the open button.
            let t = sign_band(h);
            let drives: String = (0..6)
                .map(|at| {
                    format!(
                        "M{} {}V{}",
                        n(34.0 + f64::from(at) * 9.0),
                        n(t * 0.22),
                        n(t * 0.78)
                    )
                })
                .collect();
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}", n(t), n(w)),
                    drives,
                    dot(w - 14.0, t / 2.0, 2.0),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "accessPoint" => {
            // A flat device with round corners, waves going up from a point on its top.
            let t = sign_band(h);
            let r = min(14.0, h / 5.0);
            let mut lines = vec![dot(w / 2.0, t * 0.85, 2.5)];
            lines.extend(waves(w / 2.0, t * 0.85, &[t * 0.28, t * 0.5, t * 0.72], 0));
            ShapeDrawing::new(rounded(w, h, r), lines, Inset { top: t, ..NONE })
        }
        "antenna" => {
            // A mast on a line, waves at both sides of its top.
            let t = sign_band(h);
            let (cx, top) = (w / 2.0, t * 0.12);
            let foot = t * 0.3;
            let mut lines = vec![
                format!("M0 {}H{}", n(t), n(w)),
                format!(
                    "M{} {}L{} {}L{} {}M{} {}H{}",
                    n(cx - foot),
                    n(t),
                    n(cx),
                    n(top),
                    n(cx + foot),
                    n(t),
                    n(cx - foot / 2.0),
                    n((t + top) / 2.0),
                    n(cx + foot / 2.0)
                ),
            ];
            lines.extend(waves(cx, t * 0.4, &[t * 0.42, t * 0.62], -1));
            lines.extend(waves(cx, t * 0.4, &[t * 0.42, t * 0.62], 1));
            ShapeDrawing::new(bx(), lines, Inset { top: t, ..NONE })
        }
        "workstation" => {
            // A screen on a stand: the name on the screen.
            let s = min(22.0, h * 0.2);
            let (cx, neck, base) = (w / 2.0, min(16.0, w * 0.08), min(70.0, w * 0.4));
            let b = min(5.0, s * 0.3);
            let g = min(6.0, h / 16.0);
            ShapeDrawing::new(
                format!(
                    "M0 0H{}V{}H{}V{}H{}V{}H{}V{}H{}V{}H0Z",
                    n(w),
                    n(h - s),
                    n(cx + neck / 2.0),
                    n(h - b),
                    n(cx + base / 2.0),
                    n(h),
                    n(cx - base / 2.0),
                    n(h - b),
                    n(cx - neck / 2.0),
                    n(h - s)
                ),
                vec![format!(
                    "M{} {}H{}V{}H{}Z",
                    n(g),
                    n(g),
                    n(w - g),
                    n(h - s - g),
                    n(g)
                )],
                Inset {
                    top: g,
                    right: g,
                    bottom: s + g,
                    left: g,
                },
            )
        }
        "laptop" => {
            // A screen over the keyboard, which is a little wider.
            let k = min(16.0, w * 0.08);
            let bh = min(12.0, h * 0.12);
            let g = min(6.0, h / 16.0);
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}V{}H{}L{} {}H0L{} {}H{}Z",
                    n(k),
                    n(w - k),
                    n(h - bh),
                    n(w - k / 2.0),
                    n(w),
                    n(h),
                    n(k / 2.0),
                    n(h - bh),
                    n(k)
                ),
                vec![
                    format!(
                        "M{} {}H{}V{}H{}Z",
                        n(k + g),
                        n(g),
                        n(w - k - g),
                        n(h - bh - g),
                        n(k + g)
                    ),
                    format!(
                        "M{} {}H{}",
                        n(w / 2.0 - 10.0),
                        n(h - bh / 2.0),
                        n(w / 2.0 + 10.0)
                    ),
                ],
                Inset {
                    top: g,
                    right: k + g,
                    bottom: bh + g,
                    left: k + g,
                },
            )
        }
        "mobile" => {
            // Round corners, a speaker on top, a bar under the screen.
            let r = min3(14.0, w / 8.0, h / 6.0);
            let e = min(12.0, h / 8.0);
            ShapeDrawing::new(
                rounded(w, h, r),
                vec![
                    format!("M{} {}H{}", n(w / 2.0 - 8.0), n(e / 2.0), n(w / 2.0 + 8.0)),
                    format!(
                        "M{} {}H{}",
                        n(w / 2.0 - 12.0),
                        n(h - e / 2.0),
                        n(w / 2.0 + 12.0)
                    ),
                ],
                Inset {
                    top: e,
                    bottom: e,
                    ..NONE
                },
            )
        }
        "printer" => {
            // A sheet stands out of the top; a slot near the bottom.
            let p = min(18.0, h * 0.18);
            let q = min(14.0, h * 0.14);
            let a = w * 0.25;
            ShapeDrawing::new(
                format!(
                    "M{} 0H{}V{}H{}V{}H0V{}H{}Z",
                    n(a),
                    n(w - a),
                    n(p),
                    n(w),
                    n(h),
                    n(p),
                    n(a)
                ),
                vec![
                    format!("M{} {}H{}", n(a), n(p), n(w - a)),
                    format!("M{} {}H{}", n(w * 0.2), n(h - q), n(w * 0.8)),
                ],
                Inset {
                    top: p,
                    bottom: q + 2.0,
                    ..NONE
                },
            )
        }
        // The icon is drawn by whoever draws the card: the outline is only where it is selected.
        "icon" => ShapeDrawing::new(
            rounded(w, h, min3(12.0, w / 8.0, h / 8.0)),
            vec![],
            Inset {
                top: ICON_NODE_TOP + icon_node_size(w, h) + 4.0,
                ..NONE
            },
        )
        .look(Look::None),
        // The pseudostates of a state machine (J105), drawn on small cards; the name is not shown.
        "finalState" => {
            let g = min(w, h) / 4.0;
            let mut drawing = ShapeDrawing::new(ellipse(0.0, w, h), vec![], NONE);
            drawing.filled = Some(vec![ellipse(g, w, h)]);
            drawing
        }
        "bar" => {
            // As thick as UML draws it, across the longer side of the card.
            let t = min3(8.0, w, h);
            let outline = if w >= h {
                format!(
                    "M0 {}H{}V{}H0Z",
                    n(h / 2.0 - t / 2.0),
                    n(w),
                    n(h / 2.0 + t / 2.0)
                )
            } else {
                format!(
                    "M{} 0H{}V{}H{}Z",
                    n(w / 2.0 - t / 2.0),
                    n(w / 2.0 + t / 2.0),
                    n(h),
                    n(w / 2.0 - t / 2.0)
                )
            };
            ShapeDrawing::new(outline, vec![], NONE).look(Look::Solid)
        }
        "shallowHistory" | "deepHistory" => {
            let deep = shape == "deepHistory";
            let (l, r) = if deep {
                (w * 0.28, w * 0.54)
            } else {
                (w * 0.36, w * 0.64)
            };
            let (t, b) = (h * 0.3, h * 0.7);
            let mut lines = vec![
                format!("M{} {}V{}", n(l), n(t), n(b)),
                format!("M{} {}V{}", n(r), n(t), n(b)),
                format!("M{} {}H{}", n(l), n(h / 2.0), n(r)),
            ];
            if deep {
                let (sx, sy, s) = (w * 0.7, h * 0.36, min(w, h) * 0.08);
                lines.extend([
                    format!("M{} {}V{}", n(sx), n(sy - s), n(sy + s)),
                    format!(
                        "M{} {}L{} {}",
                        n(sx - s),
                        n(sy - s / 2.0),
                        n(sx + s),
                        n(sy + s / 2.0)
                    ),
                    format!(
                        "M{} {}L{} {}",
                        n(sx - s),
                        n(sy + s / 2.0),
                        n(sx + s),
                        n(sy - s / 2.0)
                    ),
                ]);
            }
            ShapeDrawing::new(ellipse(0.0, w, h), lines, NONE)
        }
        // A point on the border of a state: smaller than its card, as UML draws it smaller than a state's initial circle.
        "entryPoint" => ShapeDrawing::new(ellipse(min(w, h) / 5.0, w, h), vec![], NONE),
        "exitPoint" => {
            let g = min(w, h) / 5.0;
            let (dx, dy) = ((w / 2.0 - g) * FRAC_1_SQRT_2, (h / 2.0 - g) * FRAC_1_SQRT_2);
            let (l, r, t, b) = (w / 2.0 - dx, w / 2.0 + dx, h / 2.0 - dy, h / 2.0 + dy);
            ShapeDrawing::new(ellipse(g, w, h), crossed(l, r, t, b), NONE)
        }
        // A cross alone: the card is where it is selected and where lines end.
        "terminate" => ShapeDrawing::new(
            bx(),
            vec![
                format!("M0 0L{} {}", n(w), n(h)),
                format!("M{} 0L0 {}", n(w), n(h)),
            ],
            NONE,
        )
        .look(Look::None),
        "cube" => {
            // UML's node (J110): a box seen from above and the right, its top and its side as deep.
            let d = min3(14.0, w / 8.0, h / 5.0);
            ShapeDrawing::new(
                format!(
                    "M0 {}L{} 0H{}V{}L{} {}H0Z",
                    n(d),
                    n(d),
                    n(w),
                    n(h - d),
                    n(w - d),
                    n(h)
                ),
                vec![
                    format!("M0 {}H{}V{}", n(d), n(w - d), n(h)),
                    format!("M{} {}L{} 0", n(w - d), n(d), n(w)),
                ],
                Inset {
                    top: d,
                    right: d,
                    ..NONE
                },
            )
        }
        "device" => {
            // Hardware with software of its own (#51: a smart lock, a sensor): a casing with round
            // corners, and on a band at its top a chip, a square with three pins at each side and a dot
            // at its first pin.
            let t = sign_band(h);
            let r = min3(10.0, w / 10.0, h / 6.0);
            let side = t * 0.5;
            let (cx, cy) = (w / 2.0, t / 2.0);
            let (left, top) = (cx - side / 2.0, cy - side / 2.0);
            let pin = min(5.0, side * 0.3);
            let pins: String = [0.2, 0.5, 0.8]
                .iter()
                .map(|at| top + side * at)
                .map(|y| {
                    format!(
                        "M{} {}H{}M{} {}H{}",
                        n(left - pin),
                        n(y),
                        n(left),
                        n(left + side),
                        n(y),
                        n(left + side + pin)
                    )
                })
                .collect();
            ShapeDrawing::new(
                rounded(w, h, r),
                vec![
                    format!("M0 {}H{}", n(t), n(w)),
                    format!(
                        "M{} {}H{}V{}H{}Z",
                        n(left),
                        n(top),
                        n(left + side),
                        n(top + side),
                        n(left)
                    ),
                    pins,
                    dot(
                        left + side * 0.25,
                        top + side * 0.25,
                        f64::max(1.0, side * 0.08),
                    ),
                ],
                Inset { top: t, ..NONE },
            )
        }
        "table" => {
            // For a list of shapes only: on the canvas a table is a card of its own make.
            let head = min(34.0, h * 0.3);
            let row = (h - head) / 3.0;
            ShapeDrawing::new(
                bx(),
                vec![
                    format!("M0 {}H{}", n(head), n(w)),
                    format!("M0 {}H{}", n(head + row), n(w)),
                    format!("M0 {}H{}", n(head + 2.0 * row), n(w)),
                ],
                NONE,
            )
        }
        _ => return None,
    };
    Some(drawing)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_database_on_a_card() {
        let drawing = box_shape("cylinder", 220.0, 120.0).unwrap();
        assert_eq!(
            drawing.outline,
            "M0 12A110 12 0 0 1 220 12V108A110 12 0 0 1 0 108Z"
        );
        assert_eq!(drawing.lines, vec!["M0 12A110 12 0 0 0 220 12"]);
        assert_eq!(
            drawing.inset,
            Inset {
                top: 24.0,
                right: 0.0,
                bottom: 12.0,
                left: 0.0
            }
        );
        assert!(!drawing.strong);
    }

    #[test]
    fn a_device_of_a_network_is_strong_and_an_unknown_shape_is_none() {
        assert!(box_shape("router", 220.0, 120.0).unwrap().strong);
        assert!(box_shape("finalState", 24.0, 24.0).unwrap().strong);
        assert!(box_shape("device", 220.0, 120.0).unwrap().strong);
        assert!(box_shape("nonsense", 220.0, 120.0).is_none());
    }
}
