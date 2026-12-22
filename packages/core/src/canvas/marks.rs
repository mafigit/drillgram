//! Camera marks (apps/web `components/canvas/cameraMarks.ts`, J73): views of a diagram kept under
//! the numbers 1 to 9. What a key does to them, which of what was kept are marks, and where a view
//! looks. Where they are kept is the client's.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::fit::Camera;
use crate::js::{lower, number_string, trim};
use crate::model::Size;

/// `markAt`: where the view of a canvas this large looks: its middle, px of the diagram.
pub fn mark_at(camera: Camera, canvas: Size) -> Camera {
    let zoom = camera.zoom;
    Camera {
        x: (canvas.width / 2.0 - camera.x) / zoom,
        y: (canvas.height / 2.0 - camera.y) / zoom,
        zoom,
    }
}

/// The camera that looks at a mark (`setCenter` of Vue Flow).
pub fn look_at(mark: Camera, canvas: Size) -> Camera {
    let zoom = mark.zoom;
    Camera {
        x: canvas.width / 2.0 - mark.x * zoom,
        y: canvas.height / 2.0 - mark.y * zoom,
        zoom,
    }
}

/// `held`: M is down. `open`: the marks are lit, waiting for a number. `set`: a mark was set while
/// M was held.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Keys {
    held: bool,
    open: bool,
    set: bool,
}

/// A key going down or up, or the window losing the keys.
#[derive(Debug)]
pub enum Press {
    Down {
        key: String,
        code: Option<String>,
        repeat: bool,
        modified: bool,
    },
    Up {
        key: String,
        code: Option<String>,
    },
    Blur,
}

fn is_m(key: &str, code: Option<&str>) -> bool {
    lower(key) == "m" || code == Some("KeyM")
}

/// The number 1 to 9 of a key, by where it is on the keyboard, else by what it writes.
fn digit(key: &str, code: Option<&str>) -> Option<u8> {
    let one = |text: &str| match text.as_bytes() {
        [n @ b'1'..=b'9'] => Some(n - b'0'),
        _ => None,
    };
    code.and_then(|code| {
        let place = code
            .strip_prefix("Digit")
            .or_else(|| code.strip_prefix("Numpad"));
        place.and_then(one)
    })
    .or_else(|| one(key))
}

/// `markKey`: what a key does to the marks: the state after it, and what is to be done.
pub fn mark_key(state: Keys, press: &Press) -> (Keys, Option<Value>) {
    let idle = Keys::default();
    let close = |eaten: bool| Some(json!({ "do": "close", "eaten": eaten }));
    match press {
        Press::Blur => (idle, state.open.then(|| close(false)).flatten()),
        Press::Up { key, code } => {
            if !is_m(key, code.as_deref()) || !state.held {
                return (state, None);
            }
            // Let go after a mark was set: done. Else the marks stay lit for a number.
            if state.set {
                return (idle, close(true));
            }
            let held = false;
            (Keys { held, ..state }, None)
        }
        Press::Down {
            key,
            code,
            repeat,
            modified,
        } => {
            if *modified {
                return if state.open {
                    (idle, close(false))
                } else {
                    (state, None)
                };
            }
            if is_m(key, code.as_deref()) {
                if *repeat || state.held {
                    return (state, None);
                }
                let lit = Keys {
                    held: true,
                    open: true,
                    set: false,
                };
                return (lit, Some(json!({ "do": "open" })));
            }
            if !state.open {
                return (state, None);
            }
            match digit(key, code.as_deref()) {
                Some(mark) if state.held => (
                    Keys { set: true, ..state },
                    Some(json!({ "do": "set", "mark": mark })),
                ),
                Some(mark) => (idle, Some(json!({ "do": "jump", "mark": mark }))),
                None => (idle, close(key == "Escape")),
            }
        }
    }
}

fn mark_of(value: &Value) -> Option<Camera> {
    let number = |field: &str| value.get(field)?.as_f64().filter(|n| n.is_finite());
    Some(Camera {
        x: number("x")?,
        y: number("y")?,
        zoom: number("zoom").filter(|zoom| *zoom > 0.0)?,
    })
}

/// `marksOf`: the marks among what was kept, by their numbers: what is none is passed over.
pub fn marks_of(kept: &Value) -> BTreeMap<u8, Camera> {
    let mut marks = BTreeMap::new();
    match kept {
        Value::Array(all) => {
            for (n, value) in (0..=9).zip(all).skip(1) {
                marks.extend(mark_of(value).map(|mark| (n, mark)));
            }
        }
        Value::Object(all) => {
            // As an object of JavaScript lists its fields: whole numbers first, then the others, in
            // the order they came, some of which say the same number in another way ("1.0", "0x1").
            let plain = |name: &str| matches!(name.as_bytes(), [b'1'..=b'9']);
            let (first, then): (Vec<_>, Vec<_>) = all.iter().partition(|(name, _)| plain(name));
            for (name, value) in first.into_iter().chain(then) {
                let number = crate::svg_icon::number(trim(name));
                let number = (1..=9).find(|n| number == Some(f64::from(*n)));
                marks.extend(number.zip(mark_of(value)));
            }
        }
        _ => {}
    }
    marks
}

/// `MARK_WORDS`: what is said while the marks of these numbers are lit.
pub fn lit_words(numbers: &[f64]) -> String {
    let said: Vec<String> = numbers.iter().copied().map(number_string).collect();
    let choices = match said.split_last() {
        None => return "No marks here yet. Hold M and press 1 to 9 to set one.".to_string(),
        Some((last, [])) => last.clone(),
        Some((last, before)) => format!("{} or {last}", before.join(", ")),
    };
    format!("Jump to a mark: press {choices}")
}

/// What is said as a mark is set.
pub fn set_words(mark: f64) -> String {
    format!("Mark {} set", number_string(mark))
}

/// What is said of a mark that is not set.
pub fn missing_words(mark: f64) -> String {
    let mark = number_string(mark);
    format!("Mark {mark} is not set. Hold M and press {mark} to set it here.")
}
