//! An element of a drawing as the file has it: what says where it is typed, the rest looked up
//! where it is asked for. A field of another type than Excalidraw writes is read as the reference
//! reads it; where JavaScript throws at it, in words of its engine, the reading is given up.

use std::f64::consts::PI;

use serde_json::{Map, Value};

use crate::import::drawn::{Point, Rect, TEXT_COLOUR, bounds, drawn_colour};
use crate::import::drawn::{head_at, num, number, path_through, place};
use crate::import::pattern::give_up;
use crate::import::{Fields, turning};
use crate::js::{collapse_spaces, hypot, is_letter_or_number, trim};
use crate::svg_drawing::is_own_image;

/// How far from the middle anything of a drawing may lie. Past 10^18 the reference looks through
/// its cells without end, and long before that it takes minutes.
const FARTHEST: f64 = 1e15;
/// How many points a line may have: more than some 120,000 are more arguments than JavaScript's
/// engine takes at once, and it throws.
const MOST_POINTS: usize = 100_000;

/// `typeof value === 'number' && Number.isFinite(value)`.
fn finite(value: Option<&Value>) -> Option<f64> {
    let n = value?.as_f64()?;
    if n.abs() > FARTHEST {
        give_up("a drawing wider than the core measures");
    }
    Some(n)
}

/// Gives the reading up: JavaScript throws here, in its engine's words.
fn thrown() {
    give_up(
        "a field of a type Excalidraw never writes, at which JavaScript throws in its own words",
    );
}

/// Whether JavaScript takes a value for true.
fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(yes)) => *yes,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(said)) => !said.is_empty(),
        Some(Value::Array(_) | Value::Object(_)) => true,
    }
}

/// `SAYS`: whether a line says something: a letter or a digit.
pub(super) fn says(line: &str) -> bool {
    line.chars().any(is_letter_or_number)
}

pub(super) struct Element<'v> {
    pub(super) id: &'v str,
    pub(super) kind: &'v str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    fields: &'v Map<String, Value>,
    /// How far it is turned clockwise round its middle, in radians; 0 for one that is not.
    turn: f64,
    /// The points of a line, an arrow or a free drawing, on the plane, turned as it is.
    pub(super) points: Vec<Point>,
}

impl<'v> Element<'v> {
    /// A live element: with an id, a type, a place and a size, and not deleted.
    pub(super) fn read(value: &'v Value) -> Option<Element<'v>> {
        let fields = value.as_object()?;
        let text = |key: &str| fields.get(key).and_then(Value::as_str);
        let id = text("id").filter(|id| !id.is_empty())?;
        let kind = text("type")?;
        if fields.get("isDeleted") == Some(&Value::Bool(true)) {
            return None;
        }
        let [x, y, width, height] =
            ["x", "y", "width", "height"].map(|key| finite(fields.get(key)));
        let mut element = Element {
            id,
            kind,
            x: x?,
            y: y?,
            width: width?,
            height: height?,
            fields,
            turn: 0.0,
            points: Vec::new(),
        };
        element.turn = element.turned_by();
        element.points = element.points_of();
        Some(element)
    }

    fn turned_by(&self) -> f64 {
        let Some(angle) = self.angle() else {
            return 0.0;
        };
        let angle = angle % (2.0 * PI);
        if turning::sin(angle).abs() < 1e-6 && turning::cos(angle) > 0.0 {
            0.0
        } else {
            angle
        }
    }

    fn points_of(&self) -> Vec<Point> {
        let Some(said) = self.fields.get("points").and_then(Value::as_array) else {
            return Vec::new();
        };
        if said.len() > MOST_POINTS {
            give_up("a line of more points than JavaScript takes at once");
            return Vec::new();
        }
        let mut points: Vec<Point> = said
            .iter()
            .filter_map(|p| {
                let p = p.as_array()?;
                Some(Point {
                    x: self.x + finite(p.first())?,
                    y: self.y + finite(p.get(1))?,
                })
            })
            .collect();
        if self.turn != 0.0 && !points.is_empty() {
            let middle = bounds(points.iter().copied()).middle();
            for p in &mut points {
                *p = self.turned(*p, middle);
            }
        }
        points
    }

    /// Whether each of its points is one.
    pub(super) fn points_are_whole(&self) -> bool {
        let said = self.fields.get("points").and_then(Value::as_array);
        said.is_some_and(|said| said.len() == self.points.len())
    }

    /// A point turned as the element is (on a plane whose y runs down) round another.
    fn turned(&self, p: Point, about: Point) -> Point {
        if self.turn == 0.0 {
            return p;
        }
        let (cos, sin) = (turning::cos(self.turn), turning::sin(self.turn));
        let (dx, dy) = (p.x - about.x, p.y - about.y);
        Point {
            x: about.x + dx * cos - dy * sin,
            y: about.y + dx * sin + dy * cos,
        }
    }

    /// A field that is text; none for any other.
    pub(super) fn text(&self, key: &str) -> Option<&'v str> {
        self.fields.get(key).and_then(Value::as_str)
    }

    pub(super) fn is_true(&self, key: &str) -> bool {
        truthy(self.fields.get(key))
    }

    /// `field ?? ''`, where the reference asks something of the text.
    pub(super) fn text_or_empty(&self, key: &str) -> &'v str {
        match self.fields.get(key) {
            None | Some(Value::Null) => "",
            Some(Value::String(said)) => said,
            Some(_) => {
                thrown();
                ""
            }
        }
    }

    /// `originalText ?? text ?? ''`: what a text says, before it was wrapped.
    pub(super) fn said(&self) -> &'v str {
        let field = ["originalText", "text"]
            .into_iter()
            .find(|key| self.fields.get(*key).is_some_and(|said| !said.is_null()));
        field.map_or("", |field| self.text_or_empty(field))
    }

    /// What an end is bound to: the id its binding names.
    pub(super) fn bound_to(&self, end: &str) -> Option<&'v str> {
        self.fields.get(end)?.get("elementId")?.as_str()
    }

    /// The groups it is in, the innermost first.
    pub(super) fn groups(&self) -> Option<impl DoubleEndedIterator<Item = &'v str>> {
        let groups = self.fields.get("groupIds")?.as_array()?;
        Some(groups.iter().filter_map(Value::as_str))
    }

    fn angle(&self) -> Option<f64> {
        finite(self.fields.get("angle"))
    }

    /// Whether it is turned at all, for the count of what is left out.
    pub(super) fn is_turned(&self) -> bool {
        self.angle()
            .is_some_and(|angle| (angle % (2.0 * PI)).abs() > 1e-6)
    }

    pub(super) fn dash(&self) -> Option<&'v str> {
        self.text("strokeStyle")
            .filter(|style| matches!(*style, "dashed" | "dotted"))
    }

    /// Whether a colour is one of its own: not Excalidraw's black, nor none.
    pub(super) fn is_coloured(&self) -> bool {
        let Some(said) = self.fields.get("strokeColor") else {
            return false;
        };
        let Some(said) = said.as_str() else {
            thrown();
            return false;
        };
        !matches!(
            trim(said).to_lowercase().as_str(),
            "" | "#1e1e1e" | "#000000" | "#000" | "black" | "transparent"
        )
    }

    pub(super) fn rect(&self) -> Rect {
        // A shape drawn from right to left or upwards may say a negative size.
        Rect {
            x: self.x.min(self.x + self.width),
            y: self.y.min(self.y + self.height),
            width: self.width.abs(),
            height: self.height.abs(),
        }
    }

    pub(super) fn place(&self) -> Point {
        Point {
            x: self.x,
            y: self.y,
        }
    }

    /// `boundsOf`: where its figure lies, turned as it is.
    pub(super) fn bounds(&self) -> Rect {
        if !self.points.is_empty() {
            return bounds(self.points.iter().copied());
        }
        let r = self.rect();
        if self.turn == 0.0 || self.kind == "text" {
            return r;
        }
        let middle = r.middle();
        if self.kind == "ellipse" {
            let (a, b) = (r.width / 2.0, r.height / 2.0);
            let (cos, sin) = (turning::cos(self.turn), turning::sin(self.turn));
            let (w, h) = (hypot(a * cos, b * sin), hypot(a * sin, b * cos));
            return Rect {
                x: middle.x - w,
                y: middle.y - h,
                width: 2.0 * w,
                height: 2.0 * h,
            };
        }
        bounds(r.corners().map(|p| self.turned(p, middle)))
    }

    /// `paintOf`: how a figure is drawn: its outline, its ground where `filled`, dashes and opacity.
    fn painted(&self, part: Fields, filled: bool, dashed: bool) -> Fields {
        let field = |key: &str| finite(self.fields.get(key)).filter(|n| *n >= 0.0);
        let fill = drawn_colour(self.text("backgroundColor")).filter(|_| filled);
        let opacity = field("opacity").filter(|n| *n < 100.0);
        part.maybe("stroke", drawn_colour(self.text("strokeColor")))
            .maybe("strokeWidth", field("strokeWidth"))
            .maybe("fill", fill)
            .maybe("dash", self.dash().filter(|_| dashed))
            .maybe("opacity", opacity.map(|n| num(n / 100.0)))
    }

    /// The address of an image's own file, where the drawing holds one.
    pub(super) fn image(&self, files: Option<&'v Map<String, Value>>) -> Option<&'v str> {
        if self.kind != "image" {
            return None;
        }
        let file = files?.get(self.text("fileId")?)?;
        let href = file.get("dataURL")?.as_str()?;
        is_own_image(href).then_some(href)
    }

    /// `partsOf`: its figure as SVG, from `origin`; an image without its own file draws nothing.
    pub(super) fn draw(
        &self,
        origin: Point,
        files: Option<&'v Map<String, Value>>,
        into: &mut Vec<Value>,
    ) {
        let r = self.rect();
        let (x, y) = (num(r.x - origin.x), num(r.y - origin.y));
        let middle = r.middle();
        let path = |d: String| Fields::default().set("type", "path").set("d", d);
        // Turned round its middle as Excalidraw turns it (a text is drawn upright).
        let through = |points: [Point; 4]| {
            path_through(&points.map(|p| self.turned(p, middle)), origin, true)
        };
        let at = |x, y| Point { x, y };
        match self.kind {
            "rectangle" | "stickynote" | "embeddable" | "iframe" => {
                let part = path(through(r.corners()));
                into.push(self.painted(part, true, true).done());
            }
            "diamond" => {
                let part = path(through([
                    at(middle.x, r.y),
                    at(r.x + r.width, middle.y),
                    at(middle.x, r.y + r.height),
                    at(r.x, middle.y),
                ]));
                into.push(self.painted(part, true, true).done());
            }
            "ellipse" => {
                let (rx, ry) = (num(r.width / 2.0), num(r.height / 2.0));
                let part = if self.turn == 0.0 {
                    Fields::default()
                        .set("type", "ellipse")
                        .set("cx", number(num(x + r.width / 2.0)))
                        .set("cy", number(num(y + r.height / 2.0)))
                        .set("rx", number(rx))
                        .set("ry", number(ry))
                } else {
                    // Two arcs from one end of its long axis to the other and back.
                    let [from, to] = [at(r.x + r.width, middle.y), at(r.x, middle.y)]
                        .map(|p| place(self.turned(p, middle), origin));
                    let said = crate::js::number_string;
                    let turn = said(num(self.turn * 180.0 / PI));
                    let arc = format!("A{} {} {turn} 1 1", said(rx), said(ry));
                    path(format!("M{from} {arc} {to} {arc} {from} Z"))
                };
                into.push(self.painted(part, true, true).done());
            }
            "line" | "arrow" | "freedraw" => self.draw_line(origin, into),
            "text" => {
                let said = self.said();
                if trim(said).is_empty() {
                    return;
                }
                let align = self
                    .text("textAlign")
                    .filter(|align| matches!(*align, "center" | "right"));
                let size = finite(self.fields.get("fontSize")).filter(|size| *size > 0.0);
                let opacity = self.painted(Fields::default(), false, false).done();
                let part = Fields::default()
                    .set("type", "text")
                    .set("x", number(x))
                    .set("y", number(y))
                    .set("text", said)
                    .set("size", size.unwrap_or(20.0))
                    .set("width", number(num(r.width)))
                    .set("align", align.unwrap_or("left"))
                    .maybe("colour", drawn_colour(self.text("strokeColor")))
                    .maybe("opacity", opacity.get("opacity").cloned());
                into.push(part.done());
            }
            "image" => {
                let Some(href) = self.image(files) else {
                    return;
                };
                let part = Fields::default()
                    .set("type", "image")
                    .set("x", number(x))
                    .set("y", number(y))
                    .set("width", number(num(r.width)))
                    .set("height", number(num(r.height)))
                    .set("href", href);
                into.push(part.done());
            }
            _ => {}
        }
    }

    fn draw_line(&self, origin: Point, into: &mut Vec<Value>) {
        let points = &self.points;
        let (Some(first), Some(last)) = (points.first(), points.last()) else {
            return;
        };
        // A line drawn round back to where it starts is a figure, filled where it is.
        let closed = self.kind != "arrow" && points.len() > 2 && first == last;
        let mut d = path_through(points, origin, false);
        if points.len() == 1 {
            d.push_str(" l0 0");
        }
        let part = Fields::default().set("type", "path").set("d", d);
        let mut part = self.painted(part, closed, true);
        if self.kind == "freedraw" {
            let stroke = drawn_colour(self.text("strokeColor")).unwrap_or(TEXT_COLOUR);
            part = part.set("stroke", stroke);
        }
        into.push(part.done());
        let before_last = points.len().checked_sub(2).map_or(last, |at| &points[at]);
        let second = points.get(1).unwrap_or(first);
        for (key, tip, from) in [
            ("endArrowhead", last, before_last),
            ("startArrowhead", first, second),
        ] {
            if self.is_true(key)
                && let Some(d) = head_at(*tip, *from, origin)
            {
                let head = Fields::default().set("type", "path").set("d", d);
                into.push(self.painted(head, false, false).done());
            }
        }
    }
}

/// `writtenOf`: the lines of a text, trimmed, as it is written: a run of empty lines between two that
/// say something is one empty line, a gap between paragraphs.
pub(super) fn written(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut gap = false;
    for line in text.split('\n') {
        let line = trim(&collapse_spaces(line)).to_owned();
        if line.is_empty() {
            gap = true;
            continue;
        }
        if gap && !lines.is_empty() {
            lines.push(String::new());
        }
        gap = false;
        lines.push(line);
    }
    lines
}

/// `linesOf`: the lines of a text, trimmed, without empty ones.
pub(super) fn lines(text: &str) -> Vec<String> {
    let mut lines = written(text);
    lines.retain(|line| !line.is_empty());
    lines
}
