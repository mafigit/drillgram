//! `svgDrawingProblem` of `packages/model/src/diagram/svgDrawing.ts`: the figures of a box kept as
//! drawn (J181), each checked for its form, so that nothing a drawing says runs in the page or
//! reaches out of it. Only whether a drawing is well formed: the core keeps it as it comes.

use serde_json::{Map, Value};

use crate::js;

/// How much a drawing may hold: the parts of one box, a path, a text, an image.
const MOST_PARTS: usize = 20_000;
const LONGEST_PATH: usize = 1_000_000;
const LONGEST_TEXT: usize = 100_000;
const LARGEST_IMAGE: usize = 8_000_000;

fn is_number(value: Option<&Value>) -> bool {
    value.and_then(Value::as_f64).is_some_and(f64::is_finite)
}

fn is_size(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|n| n.is_finite() && n >= 0.0)
}

/// `isSvgColour`: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or a name of 3 to 20 letters.
pub fn is_svg_colour(value: Option<&Value>) -> bool {
    value.and_then(Value::as_str).is_some_and(is_colour)
}

/// The same of a text.
pub(crate) fn is_colour(text: &str) -> bool {
    match text.strip_prefix('#') {
        Some(hex) => {
            matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit())
        }
        None => (3..=20).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_alphabetic()),
    }
}

/// `PATH_DATA`: moves, lines, curves and arcs, as letters and numbers only.
fn is_path_data(d: &str) -> bool {
    d.chars()
        .all(|c| "MmLlHhVvCcSsQqTtAaZz0123456789eE.,+-".contains(c) || js::is_space(c))
}

/// `IMAGE`: a `data:` address of a PNG, JPEG, GIF, WebP or SVG file, base64.
fn is_image(href: &str) -> bool {
    let Some(rest) = href.strip_prefix("data:image/") else {
        return false;
    };
    let Some(data) = ["png", "jpeg", "gif", "webp", "svg+xml"]
        .iter()
        .find_map(|kind| rest.strip_prefix(kind)?.strip_prefix(";base64,"))
    else {
        return false;
    };
    let body = data.trim_end_matches('=');
    data.len() - body.len() <= 2
        && body
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

/// Whether an image's address is one a drawing may hold: its own, and not too large.
pub(crate) fn is_own_image(href: &str) -> bool {
    js::length(href) <= LARGEST_IMAGE && is_image(href)
}

fn opacity_ok(part: &Map<String, Value>) -> bool {
    part.get("opacity").is_none_or(|o| {
        o.as_f64()
            .is_some_and(|n| n.is_finite() && (0.0..=1.0).contains(&n))
    })
}

fn paint_ok(part: &Map<String, Value>) -> bool {
    ["stroke", "fill"]
        .iter()
        .all(|key| part.get(*key).is_none_or(|c| is_svg_colour(Some(c))))
        && part.get("strokeWidth").is_none_or(|w| is_size(Some(w)))
        && part
            .get("dash")
            .is_none_or(|d| matches!(d.as_str(), Some("dashed" | "dotted")))
        && opacity_ok(part)
}

/// A text no longer than a limit, counted as JavaScript counts it.
fn text_within(value: Option<&Value>, most: usize) -> Option<&str> {
    value
        .and_then(Value::as_str)
        .filter(|t| js::length(t) <= most)
}

fn part_ok(value: &Value) -> bool {
    let Some(part) = value.as_object() else {
        return false;
    };
    match part.get("type").and_then(Value::as_str) {
        Some("path") => {
            text_within(part.get("d"), LONGEST_PATH).is_some_and(is_path_data) && paint_ok(part)
        }
        Some("ellipse") => {
            is_number(part.get("cx"))
                && is_number(part.get("cy"))
                && is_size(part.get("rx"))
                && is_size(part.get("ry"))
                && paint_ok(part)
        }
        Some("text") => {
            text_within(part.get("text"), LONGEST_TEXT).is_some()
                && is_number(part.get("x"))
                && is_number(part.get("y"))
                && part
                    .get("size")
                    .and_then(Value::as_f64)
                    .is_some_and(|n| n.is_finite() && n > 0.0)
                && part.get("width").is_none_or(|w| is_size(Some(w)))
                && part
                    .get("align")
                    .is_none_or(|a| matches!(a.as_str(), Some("left" | "center" | "right")))
                && part.get("colour").is_none_or(|c| is_svg_colour(Some(c)))
                && opacity_ok(part)
        }
        Some("image") => {
            is_number(part.get("x"))
                && is_number(part.get("y"))
                && is_size(part.get("width"))
                && is_size(part.get("height"))
                && part
                    .get("href")
                    .and_then(Value::as_str)
                    .is_some_and(is_own_image)
                && opacity_ok(part)
        }
        _ => false,
    }
}

/// Whether a drawing kept on a box is one (`svgDrawingProblem` finds nothing wrong).
pub fn is_drawing(value: &Value) -> bool {
    let Some(drawing) = value.as_object() else {
        return false;
    };
    is_size(drawing.get("width"))
        && is_size(drawing.get("height"))
        && drawing
            .get("parts")
            .and_then(Value::as_array)
            .is_some_and(|parts| parts.len() <= MOST_PARTS && parts.iter().all(part_ok))
}
