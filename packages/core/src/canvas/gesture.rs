//! What the wheel, a trackpad and fingers do to the camera, as Vue Flow's zoom does it in the web
//! (d3-zoom, with the props DiagramEditor.vue gives it): the wheel moves the view and zooms with
//! Ctrl or a pinch; what a finger took hold of stays under it, with two the diagram grows and
//! shrinks between them; a finger that moved no more than a px is a tap and moves nothing.
//!
//! Two fingers in one point have no stretch between them to grow by: the zoom stays, and they move
//! the view. d3's own zoom was no number then, and the diagram was gone: the web runs it mended
//! (`patches/d3-zoom@3.0.1.patch`). One thing is not as there: while the key that makes the wheel
//! zoom is held, d3 keeps the point of the diagram it first zoomed about for 150 ms; here each turn
//! takes it anew, the same to the last bits of a number.

use serde::{Deserialize, Serialize};

use super::camera::{Limits, zoomed};
use super::fit::Camera;
use crate::model::{Point, Size};
use crate::scene::geometry::{js_max, js_min};

/// How far the view moves for a px of the wheel (`pan-on-scroll-speed`).
const PAN_SPEED: f64 = 0.5;
/// The px a finger may move and still tap (`pane-drag-threshold`).
const TAP: f64 = 1.0;

/// A turn of the wheel as the browser says it.
#[derive(Clone, Copy, Debug)]
pub struct Turn {
    pub at: Point,
    pub x: f64,
    pub y: f64,
    /// `deltaMode`: px, lines or pages.
    pub mode: u32,
    pub ctrl: bool,
    pub shift: bool,
    /// The key that makes the wheel zoom is down.
    pub zoom_key: bool,
    pub mac: bool,
    /// Over the minimap: it always zooms, about the middle of the canvas.
    pub minimap: bool,
}

/// The camera after a turn of the wheel.
pub fn wheeled(camera: Camera, turn: &Turn, canvas: Size, limits: Limits) -> Camera {
    if turn.minimap || turn.ctrl || turn.zoom_key {
        let each = match turn.mode {
            0 => 0.002,
            1 => 0.05,
            _ => 1.0,
        };
        // A pinch on a Mac's trackpad comes in steps a tenth as large.
        let factor = if turn.ctrl && turn.mac { 10.0 } else { 1.0 };
        let zoom = camera.zoom * f64::powf(2.0, -turn.y * each * factor);
        let at = if turn.minimap {
            Point {
                x: canvas.width / 2.0,
                y: canvas.height / 2.0,
            }
        } else {
            turn.at
        };
        // A turn that zooms no further leaves the view to the last bit.
        let stays = js_max(limits.min, js_min(limits.max, zoom)) == camera.zoom;
        let still = if turn.minimap {
            turn.y == 0.0
        } else {
            turn.zoom_key && stays
        };
        return if still {
            camera
        } else {
            zoomed(camera, zoom, at, limits)
        };
    }
    let lines = if turn.mode == 1 { 20.0 } else { 1.0 };
    // With Shift a wheel moves the view aside; on a Mac the browser itself turns it so.
    let (x, y) = if turn.shift && !turn.mac {
        (turn.y * lines, 0.0)
    } else {
        (turn.x * lines, turn.y * lines)
    };
    let zoom = camera.zoom;
    Camera {
        x: camera.x + zoom * (-(x / zoom) * PAN_SPEED),
        y: camera.y + zoom * (-(y / zoom) * PAN_SPEED),
        zoom,
    }
}

/// A finger on the canvas, px of the canvas.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Finger {
    id: f64,
    x: f64,
    y: f64,
}

impl Finger {
    fn at(self) -> Point {
        Point {
            x: self.x,
            y: self.y,
        }
    }
}

/// What a finger holds: the point of the diagram that was under it.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
struct Hold {
    id: f64,
    at: Point,
    on: Point,
}

/// The first finger of a hand, where it went down.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
struct Down {
    id: f64,
    at: Point,
}

/// The fingers that move the view: the first two on the canvas.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Hand {
    fingers: Vec<Hold>,
    /// Where they left the view: moved by anything else since, they take hold anew.
    camera: Camera,
    /// While the first moved no further than a tap does.
    #[serde(skip_serializing_if = "Option::is_none")]
    from: Option<Down>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Touch {
    Down,
    Move,
    Up,
}

fn under(camera: Camera, at: Point) -> Point {
    Point {
        x: (at.x - camera.x) / camera.zoom,
        y: (at.y - camera.y) / camera.zoom,
    }
}

/// The camera, and what is held, as fingers go down, move and lift: `fingers` are all that are on
/// the canvas now.
pub fn touched(
    camera: Camera,
    hand: Option<Hand>,
    what: Touch,
    fingers: &[Finger],
    limits: Limits,
) -> (Camera, Option<Hand>) {
    let mut hand = hand;
    if let Some(hand) = hand.as_mut().filter(|hand| hand.camera != camera) {
        hand.camera = camera;
        for hold in &mut hand.fingers {
            hold.on = under(camera, hold.at);
        }
    }
    let there = |id: f64| fingers.iter().find(|finger| finger.id == id);
    match what {
        Touch::Down => {
            let mut hand = hand
                .filter(|hand| hand.fingers.iter().any(|hold| there(hold.id).is_some()))
                .unwrap_or_else(|| Hand {
                    fingers: Vec::new(),
                    camera,
                    from: fingers.first().map(|first| Down {
                        id: first.id,
                        at: first.at(),
                    }),
                });
            for finger in fingers {
                let held = hand.fingers.iter().any(|hold| hold.id == finger.id);
                if hand.fingers.len() < 2 && !held {
                    hand.fingers.push(Hold {
                        id: finger.id,
                        at: finger.at(),
                        on: under(camera, finger.at()),
                    });
                }
            }
            (camera, Some(hand).filter(|hand| !hand.fingers.is_empty()))
        }
        Touch::Move => {
            let Some(mut hand) = hand else {
                return (camera, None);
            };
            for hold in &mut hand.fingers {
                if let Some(finger) = there(hold.id) {
                    hold.at = finger.at();
                }
            }
            if let Some(from) = hand.from {
                let still = there(from.id)
                    .filter(|_| fingers.len() == 1)
                    .is_some_and(|now| {
                        let (dx, dy) = (now.x - from.at.x, now.y - from.at.y);
                        dx * dx + dy * dy <= TAP * TAP
                    });
                if still {
                    return (camera, Some(hand));
                }
                hand.from = None;
            }
            hand.camera = moved(camera, &hand.fingers, limits);
            (hand.camera, Some(hand))
        }
        Touch::Up => {
            let Some(mut hand) = hand else {
                return (camera, None);
            };
            hand.fingers.retain(|hold| there(hold.id).is_some());
            if let Some(first) = hand.fingers.first_mut() {
                first.on = under(camera, first.at);
            }
            (camera, Some(hand).filter(|hand| !hand.fingers.is_empty()))
        }
    }
}

/// The camera that has what the fingers hold under them.
fn moved(camera: Camera, holds: &[Hold], limits: Limits) -> Camera {
    let (at, on, zoom) = match holds {
        [a, b, ..] => {
            let square = |p: Point, q: Point| {
                let (dx, dy) = (q.x - p.x, q.y - p.y);
                dx * dx + dy * dy
            };
            let grown = (square(a.at, b.at) / square(a.on, b.on)).sqrt();
            let zoom = if grown.is_nan() {
                camera.zoom
            } else {
                js_max(limits.min, js_min(limits.max, grown))
            };
            let middle = |p: Point, q: Point| Point {
                x: (p.x + q.x) / 2.0,
                y: (p.y + q.y) / 2.0,
            };
            (middle(a.at, b.at), middle(a.on, b.on), zoom)
        }
        [one] => (one.at, one.on, camera.zoom),
        [] => return camera,
    };
    Camera {
        x: at.x - on.x * zoom,
        y: at.y - on.y * zoom,
        zoom,
    }
}

/// A tap (`Tap` of doubleTap.ts): when and where, which click of the page it was, and when the page
/// was free again after it.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Tapped {
    at: f64,
    x: f64,
    y: f64,
    click: f64,
    answered: Option<f64>,
}

/// So long after the first tap the second makes it a double tap, in ms, and so near it, in px.
const DOUBLE_TAP: (f64, f64) = (500.0, 24.0);

/// `isDoubleTap`: whether `now` is the second tap of a double tap: the half second counts from when
/// the page answered the first.
pub fn is_double_tap(before: Option<Tapped>, now: Tapped) -> bool {
    let Some(before) = before.filter(|before| now.click == before.click + 1.0) else {
        return false;
    };
    let (within, near) = DOUBLE_TAP;
    let since = now.at - before.answered.map_or(before.at, |at| at.max(before.at));
    since <= within && (now.x - before.x).hypot(now.y - before.y) <= near
}
