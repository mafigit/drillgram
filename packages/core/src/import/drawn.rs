//! What the readers of drawings (Excalidraw, draw.io) share: the figures they keep as drawn
//! (`diagram/drawnParts.ts`, J181), a drawing's text as Markdown that shows as that very text
//! (`plainText.ts`), an id of ours for one of a file's, and the words of their reports.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::pattern::{give_up, pattern};
use super::report::{counted, kept_as_drawn};
use super::{Fields, turning};
use crate::js::{hypot, lower, number_string, round};
use crate::svg_drawing::is_colour;

/// `SVG_TEXT_COLOUR`: the colour of the theme's text, for what a drawing draws black.
pub(crate) const TEXT_COLOUR: &str = "currentColor";

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Point {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Rect {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Rect {
    pub(crate) fn corner(&self) -> Point {
        Point {
            x: self.x,
            y: self.y,
        }
    }

    pub(crate) fn middle(&self) -> Point {
        Point {
            x: self.x + self.width / 2.0,
            y: self.y + self.height / 2.0,
        }
    }

    /// The corners, clockwise from the top left.
    pub(crate) fn corners(&self) -> [Point; 4] {
        let at = |x, y| Point { x, y };
        let (right, bottom) = (self.x + self.width, self.y + self.height);
        [
            at(self.x, self.y),
            at(right, self.y),
            at(right, bottom),
            at(self.x, bottom),
        ]
    }

    pub(crate) fn area(&self) -> f64 {
        self.width * self.height
    }

    /// The rectangle grown by as much on each side.
    pub(crate) fn grown(&self, by: f64) -> Rect {
        Rect {
            x: self.x - by,
            y: self.y - by,
            width: self.width + 2.0 * by,
            height: self.height + 2.0 * by,
        }
    }

    pub(crate) fn json(&self) -> Value {
        Fields::default()
            .set("x", number(self.x))
            .set("y", number(self.y))
            .set("width", number(self.width))
            .set("height", number(self.height))
            .done()
    }
}

/// Whether `outer` holds `inner` whole, give or take a pixel, and is larger.
pub(crate) fn holds(outer: &Rect, inner: &Rect) -> bool {
    outer.x - 1.0 <= inner.x
        && outer.y - 1.0 <= inner.y
        && outer.x + outer.width + 1.0 >= inner.x + inner.width
        && outer.y + outer.height + 1.0 >= inner.y + inner.height
        && outer.area() > inner.area()
}

/// A number of the answer. JSON has none beyond a double, which the reference's own answer holds.
pub(crate) fn number(n: f64) -> Value {
    if !n.is_finite() {
        give_up("a place beyond the numbers there are");
    }
    Value::from(n)
}

/// `num`: a number of a drawing, as SVG writes it, two places at most.
pub(crate) fn num(n: f64) -> f64 {
    round(n * 100.0) / 100.0
}

/// `drawnColour`: a colour of a drawing, black as the theme's text; none for one that is none.
pub(crate) fn drawn_colour(colour: Option<&str>) -> Option<&str> {
    let colour = colour.filter(|said| *said != "transparent" && is_colour(said))?;
    let black = matches!(
        lower(colour).as_str(),
        "#000" | "#000000" | "#1e1e1e" | "#1e1e1eff" | "black"
    );
    Some(if black { TEXT_COLOUR } else { colour })
}

/// `around`: several rectangles as one round them all.
pub(crate) fn around(rects: impl IntoIterator<Item = Rect>) -> Rect {
    bounds(rects.into_iter().flat_map(|r| {
        let far = Point {
            x: r.x + r.width,
            y: r.y + r.height,
        };
        [r.corner(), far]
    }))
}

/// `boundsOfPoints`: the least rectangle round points.
pub(crate) fn bounds(points: impl IntoIterator<Item = Point>) -> Rect {
    let mut least = (f64::INFINITY, f64::INFINITY);
    let mut most = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for p in points {
        least = (least.0.min(p.x), least.1.min(p.y));
        most = (most.0.max(p.x), most.1.max(p.y));
    }
    Rect {
        x: least.0,
        y: least.1,
        width: most.0 - least.0,
        height: most.1 - least.1,
    }
}

/// `leastRect`: a rectangle grown to the least that can be seen and pressed, round its middle.
pub(crate) fn least_rect(r: &Rect) -> Rect {
    const LEAST: f64 = 8.0;
    let (wider, taller) = ((LEAST - r.width).max(0.0), (LEAST - r.height).max(0.0));
    Rect {
        x: r.x - wider / 2.0,
        y: r.y - taller / 2.0,
        width: r.width + wider,
        height: r.height + taller,
    }
}

/// `drawnRect`: where figures kept as drawn lie, with room for their lines.
pub(crate) fn drawn_rect(figures: &Rect) -> Rect {
    least_rect(&figures.grown(4.0))
}

/// Two numbers of a path, from `origin`.
pub(crate) fn place(p: Point, origin: Point) -> String {
    let said = |n: f64| number_string(num(n));
    format!("{} {}", said(p.x - origin.x), said(p.y - origin.y))
}

/// `pathThrough`: the path through points, from `origin`.
pub(crate) fn path_through(points: &[Point], origin: Point, closed: bool) -> String {
    let mut path = String::with_capacity(points.len() * 12);
    for (at, p) in points.iter().enumerate() {
        path.push_str(if at == 0 { "M" } else { " L" });
        path.push_str(&place(*p, origin));
    }
    if closed {
        path.push_str(" Z");
    }
    path
}

/// `headAt`: an arrow's head at `tip`, come from `from`: two strokes back from its tip.
pub(crate) fn head_at(tip: Point, from: Point, origin: Point) -> Option<String> {
    let (dx, dy) = (tip.x - from.x, tip.y - from.y);
    let length = hypot(dx, dy);
    if length == 0.0 {
        return None;
    }
    let (ux, uy) = (dx / length, dy / length);
    let size = (length / 2.0).min(16.0);
    let side = |turn: f64| {
        let (cos, sin) = (turning::cos(turn), turning::sin(turn));
        Point {
            x: tip.x - size * (ux * cos - uy * sin),
            y: tip.y - size * (uy * cos + ux * sin),
        }
    };
    const TURN: f64 = std::f64::consts::PI / 7.0;
    Some(path_through(&[side(TURN), tip, side(-TURN)], origin, false))
}

/// `markdownOfPlainText`: a plain text as Markdown that shows as that very text, line for line.
pub(crate) fn markdown(text: &str) -> String {
    let escaped = |line: &str| {
        let mut said = String::with_capacity(line.len());
        for c in line.chars() {
            if r"\`*_[]<>~|".contains(c) {
                said.push('\\');
            }
            said.push(c);
        }
        let said = if said.contains('&') {
            pattern!(r"&(?=#?[A-Za-z0-9]+;)").replace_all(&said, |_| r"\&".into())
        } else {
            said
        };
        let said = pattern!(r"^(#|>|[-+](?=\s|$)|[-+](?=[-+\s]*$))")
            .replace(&said, |sign| format!(r"\{}", sign.whole()));
        pattern!(r"^(\d{1,9})([.)])(?=\s|$)")
            .replace(&said, |found| format!(r"{}\{}", found.or(1), found.or(2)))
    };
    text.split('\n').map(escaped).collect::<Vec<_>>().join("\n")
}

/// The ids given to what a drawing holds: a letter, then the file's id with `_` for each UTF-16
/// unit an id cannot have, then as many `_` as tell it apart from those before.
#[derive(Default)]
pub(crate) struct Ids {
    taken: HashSet<String>,
    /// How many `_` a base has got so far: fewer are taken for good.
    more: HashMap<String, usize>,
    /// The characters of all ids made: a thousand that differ in no letter take half a million.
    made: usize,
}

impl Ids {
    pub(crate) fn give(&mut self, letter: char, id: &str) -> String {
        let mut base = format!("{letter}_");
        for c in id.chars() {
            if c.is_ascii_alphanumeric() || c == '_' {
                base.push(c);
            } else {
                base.extend(std::iter::repeat_n('_', c.len_utf16()));
            }
        }
        let more = self.more.entry(base.clone()).or_insert(0);
        let mut made = base;
        made.extend(std::iter::repeat_n('_', *more));
        while self.taken.contains(&made) {
            made.push('_');
            *more += 1;
        }
        self.made += made.len();
        if self.made > 100_000_000 {
            give_up("ids alike but for letters an id cannot have, too many to tell apart");
            // No more of them: the answer is given up, whatever they are.
            return "_".into();
        }
        self.taken.insert(made.clone());
        made
    }
}

/// `listed` of the drawings' reports: "a, b and c", whatever the parts hold.
pub(crate) fn listed(parts: &[String]) -> String {
    match parts.split_last() {
        None => String::new(),
        Some((last, [])) => last.clone(),
        Some((last, others)) => format!("{} and {last}", others.join(", ")),
    }
}

/// The words of the whole report of a drawing (`excalidrawReportText`, `drawioReportText`): what
/// came in where the `source` ("drawing", "diagram") has it, what is kept as drawn, what was left out.
pub(crate) fn report(diagram: &Value, left: &[String], source: &str) -> String {
    let all = |key: &str| diagram.get(key).and_then(Value::as_array);
    let count = |key: &str| all(key).map_or(0, Vec::len);
    let mut came = vec![counted(count("elements"), "box", "boxes")];
    for (key, one, many) in [
        ("relationships", "connection", "connections"),
        ("frames", "frame", "frames"),
    ] {
        if count(key) > 0 {
            came.push(counted(count(key), one, many));
        }
    }
    let drawn = all("elements").map_or(0, |all| {
        all.iter().filter(|one| one.get("svg").is_some()).count()
    });
    format!(
        "{} came in, each where the {source} has it. {}{}",
        listed(&came),
        kept_as_drawn(drawn),
        if left.is_empty() {
            "Nothing was left out.".to_owned()
        } else {
            format!("Left out: {}.", listed(left))
        }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_plain_text_so_that_markdown_shows_it() {
        for (text, said) in [
            ("# of Reads\n#", "\\# of Reads\n\\#"),
            ("- a\n-a\n---\n- - -\n+", "\\- a\n-a\n\\---\n\\- - -\n\\+"),
            (
                "1. a\n12) b\n1.5\n1234567890. c",
                "1\\. a\n12\\) b\n1.5\n1234567890. c",
            ),
            (
                "a*b_c`d`[e]<f>~|\\",
                "a\\*b\\_c\\`d\\`\\[e\\]\\<f\\>\\~\\|\\\\",
            ),
            ("a & b &amp; &#38; &;", "a & b \\&amp; \\&#38; &;"),
        ] {
            assert_eq!(markdown(text), said);
        }
    }

    #[test]
    fn tells_ids_apart_that_are_alike() {
        let mut ids = Ids::default();
        let made = ["a-b", "a_b", "a.b", "a_b_", "\u{1f4a1}"].map(|id| ids.give('d', id));
        assert_eq!(made, ["d_a_b", "d_a_b_", "d_a_b__", "d_a_b___", "d___"]);
    }

    #[test]
    fn draws_a_head_at_a_lines_end() {
        let at = |x, y| Point { x, y };
        let head = head_at(at(100.0, 0.0), at(0.0, 0.0), at(0.0, 0.0));
        assert_eq!(head.as_deref(), Some("M85.58 -6.94 L100 0 L85.58 6.94"));
        assert_eq!(head_at(at(1.0, 1.0), at(1.0, 1.0), at(0.0, 0.0)), None);
    }

    #[test]
    fn grows_what_is_too_small_to_press_round_its_middle() {
        let r = |x, y, width, height| Rect {
            x,
            y,
            width,
            height,
        };
        assert_eq!(
            least_rect(&r(10.0, 10.0, 2.0, 20.0)),
            r(7.0, 10.0, 8.0, 20.0)
        );
        assert_eq!(
            drawn_rect(&r(0.0, 0.0, 10.0, 0.0)),
            r(-4.0, -4.0, 18.0, 8.0)
        );
    }
}
