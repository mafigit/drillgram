//! A cell's style (`key=value;` and named styles), and what of it a box, or a figure kept as drawn,
//! is drawn with.

use serde_json::{Value, json};

use crate::import::Fields;
use crate::import::colours::nearest_fill_colour;
use crate::import::drawn::{Rect, drawn_colour, num, number};
use crate::import::pattern::pattern;
use crate::js::{lower, trim};
use crate::{svg_drawing, svg_icon};

/// `Number(text)`.
fn js_number(text: &str) -> f64 {
    match trim(text) {
        "" => 0.0,
        text => svg_icon::number(text).unwrap_or(f64::NAN),
    }
}

/// `numberOf`: a number of the file; 0 for none.
pub(super) fn number_of(said: Option<&str>) -> f64 {
    said.map(js_number)
        .filter(|n| n.is_finite())
        .unwrap_or_default()
}

/// The shapes of draw.io that Drillgram has: by its `shape=` or its named style, ours; `Some(None)`
/// a plain box.
pub(super) fn shape_of(name: &str) -> Option<Option<&'static str>> {
    let ours = match name.strip_prefix("mxgraph.flowchart.") {
        Some(name) => match name {
            "process" => return Some(None),
            "decision" => "diamond",
            "database" => "cylinder",
            "document" => "document",
            "multi-document" => "documents",
            "terminator" => "stadium",
            "start_1" | "start_2" | "on-page_reference" => "circle",
            "off-page_reference" => "offPage",
            "predefined_process" => "subroutine",
            "manual_input" => "manualInput",
            "delay" => "delay",
            "display" => "display",
            "data" => "parallelogram",
            "preparation" => "hexagon",
            "stored_data" => "storedData",
            "sequential_data" => "magneticTape",
            "paper_tape" => "paperTape",
            "merge_or_storage" => "flippedTriangle",
            "extract_or_measurement" => "triangle",
            "loop_limit" => "loopLimit",
            "internal_storage" => "internalStorage",
            "card" => "card",
            "or" => "circlePlus",
            "summing_function" => "circleCross",
            "collate" => "hourglass",
            "annotation_1" => "bracket",
            _ => return None,
        },
        None => match name {
            "rect" | "rectangle" | "label" => return Some(None),
            "process" => "subroutine",
            "ellipse" => "circle",
            "doubleEllipse" => "doubleCircle",
            "rhombus" => "diamond",
            "triangle" => "triangle",
            "hexagon" => "hexagon",
            "cylinder" | "cylinder2" | "cylinder3" => "cylinder",
            "datastore" => "dataStore",
            "cloud" => "cloud",
            "document" => "document",
            "parallelogram" => "parallelogram",
            "trapezoid" => "trapezoid",
            "step" => "step",
            "card" => "card",
            "callout" => "callout",
            "note" => "page",
            "folder" => "folder",
            "tape" => "paperTape",
            "internalStorage" => "internalStorage",
            "cube" => "cube",
            "cross" => "cross",
            "singleArrow" => "arrowRight",
            "doubleArrow" => "arrowBoth",
            "manualInput" => "manualInput",
            "delay" => "delay",
            "display" => "display",
            "dataStorage" => "storedData",
            "offPageConnector" => "offPage",
            "loopLimit" => "loopLimit",
            "sumEllipse" => "circleCross",
            "orEllipse" => "circlePlus",
            "star" => "star",
            "text" => "text",
            _ => return None,
        },
    };
    Some(Some(ours))
}

/// The shapes that are a person: C4's person, not a box.
pub(super) fn is_person(shape: &str) -> bool {
    matches!(
        shape,
        "umlActor" | "actor" | "mxgraph.c4.person" | "mxgraph.c4.person2"
    )
}

/// `fillOf`: a fill as ours. Those of draw.io's own palette by name: they are pale enough that a
/// green and a purple read as grey by their hue alone.
pub(super) fn fill_of(said: Option<&str>) -> Option<&'static str> {
    let said = said?;
    Some(match lower(said).as_str() {
        "#dae8fc" => "blue",
        "#d5e8d4" => "green",
        "#ffe6cc" => "orange",
        "#fff2cc" => "yellow",
        "#f8cecc" => "red",
        "#e1d5e7" => "purple",
        "#f5f5f5" => "grey",
        _ => return nearest_fill_colour(said),
    })
}

/// A style, its named styles and its pairs in the order they are written: the last of a key counts.
pub(super) struct Style<'d> {
    pub(super) named: Vec<&'d str>,
    values: Vec<(&'d str, &'d str)>,
}

impl<'d> Style<'d> {
    pub(super) fn new(text: &'d str) -> Style<'d> {
        let (mut named, mut values) = (Vec::new(), Vec::new());
        for item in text.split(';') {
            match item.split_once('=') {
                Some((key, value)) => values.push((trim(key), trim(value))),
                None if trim(item).is_empty() => {}
                None => named.push(trim(item)),
            }
        }
        Style { named, values }
    }

    pub(super) fn get(&self, key: &str) -> Option<&'d str> {
        let found = self.values.iter().rev().find(|(one, _)| *one == key);
        found.map(|(_, value)| *value)
    }

    pub(super) fn is(&self, key: &str, value: &str) -> bool {
        self.get(key) == Some(value)
    }

    pub(super) fn has(&self, name: &str) -> bool {
        self.named.contains(&name)
    }

    pub(super) fn is_empty(&self) -> bool {
        self.named.is_empty() && self.values.is_empty()
    }

    pub(super) fn number(&self, key: &str) -> f64 {
        number_of(self.get(key))
    }

    /// `dashOf`: how a line is dashed. draw.io's pattern is in line widths, unless the style fixes
    /// it in pixels; a dash no longer than about one and a half widths is a dot.
    pub(super) fn dash(&self) -> Option<&'static str> {
        if !self.is("dashed", "1") {
            return None;
        }
        let pattern = trim(self.get("dashPattern").unwrap_or_default());
        let first = pattern!(r"^[^\s,]*").exec(pattern).map(|one| one.whole());
        let first = js_number(first.unwrap_or_default());
        if !first.is_finite() || first <= 0.0 {
            return Some("dashed");
        }
        let width = match self.number("strokeWidth") {
            0.0 => 1.0,
            width => width.max(1.0),
        };
        let first = if self.is("fixDash", "1") {
            first
        } else {
            first * width
        };
        Some(if first <= width * 1.5 {
            "dotted"
        } else {
            "dashed"
        })
    }

    /// `colourSaid`: a colour that is not draw.io's own black or none.
    pub(super) fn says_colour(&self, key: &str) -> bool {
        self.get(key).is_some_and(|said| {
            !matches!(
                lower(said).as_str(),
                "" | "none" | "default" | "inherit" | "#000000" | "#000" | "black"
            )
        })
    }

    /// `paintOf`: how a figure kept as drawn is drawn, its outline and its ground, added to what is
    /// said of it.
    pub(super) fn paint(&self, figure: Fields, filled: bool, dashed: bool) -> Value {
        let stroke = match self.get("strokeColor") {
            None => Some("currentColor"),
            Some("none") => None,
            colour => drawn_colour(colour),
        };
        let fill = self
            .get("fillColor")
            .filter(|fill| filled && *fill != "none");
        let said = |key: &str| self.get(key).map(js_number).filter(|n| n.is_finite());
        figure
            .maybe("stroke", stroke)
            .maybe(
                "strokeWidth",
                said("strokeWidth").filter(|n| *n >= 0.0).map(number),
            )
            .maybe("fill", drawn_colour(fill))
            .maybe("dash", self.dash().filter(|_| dashed))
            .maybe(
                "opacity",
                said("opacity")
                    .filter(|n| (0.0..100.0).contains(n))
                    .map(|n| number(num(n / 100.0))),
            )
            .done()
    }

    /// `labelPart`: a label as a text of a figure kept as drawn, `x` and `y` from `rect`'s corner:
    /// under it where draw.io puts it so, else in its middle. `at` moves it on.
    pub(super) fn label(
        &self,
        lines: &[String],
        rect: &Rect,
        under: bool,
        at: impl Fn(f64, f64) -> (f64, f64),
    ) -> Option<Value> {
        if lines.is_empty() {
            return None;
        }
        let size = match self.number("fontSize") {
            0.0 => 12.0,
            size => size.max(1.0),
        };
        let height = size * (1.0 + (lines.len() as f64 - 1.0) * 1.25);
        let width = rect.width.max(80.0);
        let x = num((rect.width - width) / 2.0);
        let y = num(if under {
            rect.height + 4.0
        } else {
            (rect.height - height) / 2.0
        });
        let (x, y) = at(x, y);
        let part = Fields::default()
            .set("type", "text")
            .set("x", number(x))
            .set("y", number(y))
            .set("text", lines.join("\n"))
            .set("size", number(size))
            .set("width", number(num(width)))
            .set("align", "center")
            .maybe("colour", drawn_colour(self.get("fontColor")));
        Some(part.done())
    }

    /// `imageOf`: its image as a `data:` address of its own. draw.io writes one without `;base64`,
    /// since its `;` is the style's.
    pub(super) fn image(&self) -> Option<String> {
        let said = self.get("image")?;
        let data = pattern!(r"^data:image\/(png|jpeg|gif|webp|svg\+xml),").exec(said);
        let is_line_end = |c: char| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}');
        let href = match data {
            Some(kind) if !said.contains(is_line_end) => {
                let data = &said[kind.end()..];
                format!("data:image/{};base64,{data}", kind.or(1))
            }
            _ => said.to_owned(),
        };
        svg_drawing::is_own_image(&href).then_some(href)
    }
}

/// The drawing of a figure kept as drawn (J181).
pub(super) fn drawing(card: &Rect, parts: Vec<Value>) -> Value {
    json!({
        "width": number(num(card.width)),
        "height": number(num(card.height)),
        "parts": parts,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_style() {
        let style = Style::new(" text ;;a=1; a = b=2 ;=x; ");
        assert_eq!(style.named, ["text"]);
        assert_eq!(style.get("a"), Some("b=2"));
        assert_eq!(style.get(""), Some("x"));
        assert!(!style.is_empty() && Style::new(" ; ").is_empty());
    }

    #[test]
    fn knows_a_dot_from_a_dash() {
        for (style, dash) in [
            ("dashed=0", None),
            ("dashed=1", Some("dashed")),
            ("dashed=1;dashPattern=1 4", Some("dotted")),
            ("dashed=1;dashPattern=1.5,4", Some("dotted")),
            ("dashed=1;dashPattern=1.6", Some("dashed")),
            (
                "dashed=1;dashPattern=3 3;strokeWidth=2;fixDash=1",
                Some("dotted"),
            ),
            ("dashed=1;dashPattern=3 3;strokeWidth=2", Some("dashed")),
            ("dashed=1;dashPattern=1 1;strokeWidth=0.5", Some("dotted")),
            ("dashed=1;dashPattern=0 3", Some("dashed")),
            (
                "dashed=1;dashPattern=2;strokeWidth=0;fixDash=1",
                Some("dashed"),
            ),
            (
                "dashed=1;dashPattern=2;strokeWidth=1;fixDash=1",
                Some("dashed"),
            ),
        ] {
            assert_eq!(Style::new(style).dash(), dash, "{style}");
        }
    }

    #[test]
    fn makes_an_image_an_address_of_its_own() {
        let image = |style: &str| Style::new(style).image();
        let own = Some("data:image/png;base64,iVBO".to_owned());
        assert_eq!(image("image=data:image/png,iVBO"), own);
        assert_eq!(image("image=data:image/png;base64,iVBO"), None);
        assert_eq!(image("image=https://example.org/a.png"), None);
        for end in ["\n", "\r", "\u{2028}", "\u{2029}"] {
            // The pattern's dot stops there: the address stays as it is, and is none of ours.
            assert_eq!(image(&format!("image=data:image/png,iV{end}BO")), None);
        }
        assert_eq!(image(""), None);
    }
}
