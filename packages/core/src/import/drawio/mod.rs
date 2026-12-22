//! A draw.io diagram (`diagram/drawioRead.ts`, J182), read as boxes where and as it is drawn: a file
//! `<mxfile>` of pages, each a model written out or packed; a model alone, as draw.io copies one; or
//! a picture that holds its file (`.drawio.svg`; a `.drawio.png`'s is taken out with
//! `drawio_of_png`). What Drillgram has a shape for is one of its own, a container a frame round
//! what it holds; a stencil, an image, an edge that joins no two shapes is kept as drawn (J181).
//! Only the first page that has something is read; the others are named as left out.

mod html;
mod inflate;
mod page;
mod png;
mod stack;
mod style;

use serde_json::Value;

use super::pattern::{give_up, pattern};
use super::report::counted;
use super::xml::{self, Document, Element};
use super::{Read, Stop, drawn};
use crate::js::{is_space, trim};
use inflate::{CANNOT, inflate};
pub(crate) use png::drawio_of_png;

const NO_DIAGRAM: &str = "This is no draw.io diagram. Open a .drawio file, or copy shapes in draw.io and paste them here.";
const NOTHING: &str = "This draw.io page has nothing Drillgram takes: shapes, texts, images and the edges between them.";

/// The most bytes the pages read may unpack to, all together, and the most tags one may hold: a
/// packed page of some kilobytes says as much, and its elements would fill the memory.
const MOST_UNPACKED: usize = 32 << 20;
const MOST_TAGS: usize = 500_000;

/// An XML document, or `words` for one that is refused.
fn document(text: &str, words: &str) -> Result<Document, Stop> {
    xml::parse(text).map_err(|stop| match stop {
        Stop::Refused { .. } => Stop::whole(words),
        unported => unported,
    })
}

/// The document a text holds: its own, or for a picture of draw.io's the one in its `content`.
fn file(text: &str) -> Result<Document, Stop> {
    let file = document(trim(text), NO_DIAGRAM)?;
    let root = file.root();
    let content = root.attr("content").filter(|_| root.local == "svg");
    match content.filter(|content| pattern!(r"^\s*<mxfile[\s>/]").test(content)) {
        Some(content) => document(trim(content), NO_DIAGRAM),
        None => Ok(file),
    }
}

/// `atob` of a text without spaces: none for what is no base64.
fn from_base64(text: &str) -> Option<Vec<u8>> {
    let text = match text.len() % 4 {
        0 => text
            .strip_suffix("==")
            .or_else(|| text.strip_suffix('='))
            .unwrap_or(text),
        _ => text,
    };
    if text.len() % 4 == 1 {
        return None;
    }
    let mut bytes = Vec::with_capacity(text.len() / 4 * 3 + 2);
    let (mut held, mut count) = (0_u32, 0);
    for c in text.bytes() {
        let six = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        held = held << 6 | u32::from(six);
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push((held >> count) as u8);
        }
    }
    Some(bytes)
}

/// The model of a page as draw.io packs it: raw DEFLATE, then base64, of the model's XML escaped as
/// a URI component. None for a page that holds nothing.
fn unpacked(page: &Element, unpacked: &mut usize) -> Result<Option<Document>, Stop> {
    let packed: String = page.text.chars().filter(|c| !is_space(*c)).collect();
    if packed.is_empty() {
        return Ok(None);
    }
    let refused = || Stop::whole(CANNOT);
    let bytes = inflate(&from_base64(&packed).ok_or_else(refused)?)?;
    *unpacked += bytes.len();
    if *unpacked > MOST_UNPACKED {
        give_up("packed pages that unpack to more than 32 MB");
        return Ok(None);
    }
    let text = png::uri_decoded(&png::text_of(&bytes)).ok_or_else(refused)?;
    drop(bytes);
    if text.bytes().filter(|b| *b == b'<').count() > MOST_TAGS {
        give_up("a packed page of more than 500,000 tags");
        return Ok(None);
    }
    let model = document(&text, CANNOT)?;
    if model.root().local == "mxGraphModel" {
        Ok(Some(model))
    } else {
        Err(refused())
    }
}

/// `readDrawio`: a file or a model copied from draw.io read for the import, with what it leaves out.
pub(super) fn read(text: &str) -> Result<Read, Stop> {
    let file = file(text)?;
    let root = file.root();
    let done = |diagram: Value, left: Vec<String>| Read {
        report: drawn::report(&diagram, &left, "diagram"),
        diagram,
        left,
        from: "draw.io",
    };
    let nothing = || Stop::whole(NOTHING);
    if root.local == "mxGraphModel" {
        let (diagram, left) = page::read(&file, root).ok_or_else(nothing)?;
        return Ok(done(diagram, left));
    }
    let pages: Vec<&Element> = file
        .children(root)
        .filter(|one| one.local == "diagram")
        .collect();
    if root.local != "mxfile" || pages.is_empty() {
        return Err(Stop::whole(NO_DIAGRAM));
    }
    let mut size = 0;
    for (at, page) in pages.iter().enumerate() {
        let written = file.children(page).find(|one| one.local == "mxGraphModel");
        let read = match written {
            Some(model) => page::read(&file, model),
            None => unpacked(page, &mut size)?.and_then(|model| page::read(&model, model.root())),
        };
        let Some((diagram, mut left)) = read else {
            continue;
        };
        // The first page that has something; a cover page before it, say, is named with the others.
        let others: Vec<String> = pages
            .iter()
            .enumerate()
            .filter(|(other, _)| *other != at)
            .map(|(other, page)| match page.attr("name") {
                None | Some("") => format!("\"Page-{}\"", other + 1),
                Some(name) => format!("\"{name}\""),
            })
            .collect();
        if !others.is_empty() {
            let count = counted(others.len(), "other page", "other pages");
            left.insert(0, format!("{count} ({})", drawn::listed(&others)));
        }
        return Ok(done(diagram, left));
    }
    Err(nothing())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn page(cells: &str) -> Result<(Value, Vec<String>), String> {
        let text = format!(
            "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>{cells}</root></mxGraphModel>"
        );
        match read(&text) {
            Ok(read) => Ok((read.diagram, read.left)),
            Err(Stop::Refused { words, .. }) => Err(words),
            Err(Stop::Unported(why)) => Err(why),
        }
    }

    fn vertex(id: &str, style: &str, parent: &str, [x, y, w, h]: [i32; 4]) -> String {
        format!(
            r#"<mxCell id="{id}" value="{id}" style="{style}" vertex="1" parent="{parent}"><mxGeometry x="{x}" y="{y}" width="{w}" height="{h}"/></mxCell>"#
        )
    }

    #[test]
    fn decodes_base64_as_a_browser_does() {
        for (text, bytes) in [
            ("", Some(&b""[..])),
            ("YWJj", Some(b"abc")),
            ("YWI=", Some(b"ab")),
            ("YQ==", Some(b"a")),
            // Without its padding, and with bits left over.
            ("YWI", Some(b"ab")),
            ("YR", Some(b"a")),
            ("Y", None),
            ("YWI==", None),
            ("====", None),
            ("Y=Jj", None),
            ("YW-_", None),
            ("\u{e9}aa", None),
        ] {
            assert_eq!(from_base64(text).as_deref(), bytes, "{text}");
        }
    }

    #[test]
    fn puts_a_box_where_its_parents_have_it() {
        let cells = [
            vertex("f", "swimlane", "1", [100, 100, 300, 200]),
            vertex("a", "ellipse;fillColor=#D5E8D4", "f", [10, 40, 60, 60]),
            vertex("b", "", "1", [500, 0, -20, 10]),
            r#"<mxCell id="e" edge="1" parent="1" source="a" target="b"/>"#.to_owned(),
        ];
        let (diagram, left) = page(&cells.concat()).expect("it is read");
        assert_eq!(left, Vec::<String>::new());
        assert_eq!(
            diagram,
            json!({
                "level": "context",
                "elements": [
                    { "id": "d_a", "kind": "box", "name": "a", "shape": "circle", "fill": "green" },
                    { "id": "d_b", "kind": "box", "name": "b" },
                ],
                "relationships": [{ "from": "d_a", "to": "d_b" }],
                "frames": [{ "id": "d_f", "name": "f", "members": ["d_a"] }],
                "layout": {
                    "boxes": {
                        "d_a": { "x": 110.0, "y": 140.0, "width": 60.0, "height": 60.0 },
                        "d_b": { "x": 480.0, "y": 0.0, "width": 20.0, "height": 10.0 },
                        "d_f": { "x": 100.0, "y": 100.0, "width": 300.0, "height": 200.0 },
                    },
                    "lines": [],
                },
            })
        );
    }

    #[test]
    fn takes_a_ring_of_parents_apart() {
        let ring = [
            vertex("a", "", "b", [1, 0, 9, 9]),
            vertex("b", "", "a", [1, 0, 9, 9]),
        ];
        let (diagram, _) = page(&ring.concat()).expect("it is read");
        assert_eq!(diagram["layout"]["boxes"]["d_a"]["x"], 2.0);
        assert_eq!(diagram["layout"]["boxes"]["d_b"]["x"], 1.0);
    }

    #[test]
    fn refuses_what_is_no_diagram_and_what_holds_nothing() {
        assert_eq!(page(""), Err(NOTHING.to_owned()));
        for text in ["", "<a/>", "<mxfile/>", "<mxfile><a/></mxfile>", "x"] {
            let read = read(text).map(|_| ());
            assert!(matches!(read, Err(Stop::Refused { words, .. }) if words == NO_DIAGRAM));
        }
        let packed = read("<mxfile><diagram>AAAA</diagram></mxfile>").map(|_| ());
        assert!(matches!(packed, Err(Stop::Refused { words, .. }) if words == CANNOT));
    }
}
