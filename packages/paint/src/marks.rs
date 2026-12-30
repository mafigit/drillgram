//! Takes the texts and the pictures out of the core's SVG and leaves a mark where each stood. In its place: a
//! mark is shorter than what it stands for, so the file is in memory once. What it reads is what the core
//! writes (packages/core/src/session/svg.rs), not any SVG there can be.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::str::FromStr;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use memchr::memmem::find;
use resvg::tiny_skia::Rect;

use crate::text::{Look, Text, Texts};

/// What a mark stands for.
pub enum Marked {
    Text(Text),
    /// Which of the pictures, and the box it is fitted into.
    Picture(usize, Rect),
    Nothing,
}

#[derive(Default)]
pub struct Taken {
    pub marked: Vec<Marked>,
    pub texts: Texts,
    /// Each picture once, as its `data:` address held it.
    pub pictures: Vec<Vec<u8>>,
}

/// Before the number of a mark, in its id: the core writes no other ids but `arrow…`.
pub const MARK: &str = "mark";

pub fn take(svg: &mut [u8]) -> Taken {
    let mut taken = Taken::default();
    let mut known = HashMap::new();
    let mut at = 0;
    while let Some(next) = find(&svg[at..], b"<") {
        let from = at + next;
        let is_text = svg[from..].starts_with(b"<text ");
        if !is_text && !svg[from..].starts_with(b"<image ") {
            at = from + 1;
            continue;
        }
        let Some(tag) = find(&svg[from..], b">").map(|n| from + n + 1) else {
            break;
        };
        let (within, to) = if !is_text || svg[tag - 2] == b'/' {
            (tag, tag)
        } else {
            match find(&svg[tag..], b"</text>") {
                Some(n) => (tag + n, tag + n + b"</text>".len()),
                None => break,
            }
        };
        let said = |part: std::ops::Range<usize>| str::from_utf8(&svg[part]).unwrap_or_default();
        let written = said(from..tag);
        let (marked, bounds) = if is_text {
            let keep = written.contains(r#" xml:space="preserve""#);
            let text = taken
                .texts
                .read(look(written), &words(said(tag..within), keep));
            let bounds = taken.texts.bounds(&text);
            (Marked::Text(text), Some(bounds))
        } else {
            match picture(written, &mut known, &mut taken.pictures) {
                Some((which, place)) => (Marked::Picture(which, place), Some(place)),
                None => (Marked::Nothing, None),
            }
        };
        let mark = bounds.map_or(String::new(), |b| {
            format!(
                r#"<path id="{MARK}{}" d="M{:.1} {:.1}h{:.1}v{:.1}z"/>"#,
                taken.marked.len(),
                b.left(),
                b.top(),
                b.width(),
                b.height()
            )
        });
        let place = &mut svg[from..to];
        place.fill(b' ');
        if let Some(start) = place.get_mut(..mark.len()) {
            start.copy_from_slice(mark.as_bytes());
        }
        taken.marked.push(marked);
        at = to;
    }
    taken
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut from = 0;
    loop {
        let at = from + tag[from..].find(name)?;
        let rest = &tag[at + name.len()..];
        if let Some(value) = rest.strip_prefix("=\"")
            && tag[..at].ends_with(' ')
        {
            return value.split('"').next();
        }
        from = at + name.len();
    }
}

fn number(tag: &str, name: &str) -> Option<f32> {
    attribute(tag, name)?.parse().ok()
}

fn colour(tag: &str, name: &str) -> Option<[u8; 4]> {
    let c = svgtypes::Color::from_str(attribute(tag, name)?).ok()?;
    let share = number(tag, &format!("{name}-opacity")).unwrap_or(1.0);
    let alpha = (f32::from(c.alpha) * share).round() as u8;
    Some([c.red, c.green, c.blue, alpha])
}

fn look(tag: &str) -> Look {
    let is = |name, value| attribute(tag, name) == Some(value);
    let fill = match attribute(tag, "fill") {
        // Black where nothing is said, as SVG has it.
        None => Some([0, 0, 0, 255]),
        Some(_) => colour(tag, "fill"),
    };
    Look {
        x: number(tag, "x").unwrap_or(0.0),
        y: number(tag, "y").unwrap_or(0.0),
        size: number(tag, "font-size").unwrap_or(16.0),
        mono: attribute(tag, "font-family").is_some_and(|family| family.contains("Mono")),
        weight: number(tag, "font-weight").unwrap_or(400.0) as u16,
        anchor: match attribute(tag, "text-anchor") {
            Some("middle") => 0.5,
            Some("end") => 1.0,
            _ => 0.0,
        },
        central: is("dominant-baseline", "central"),
        italic: is("font-style", "italic"),
        underline: is("text-decoration", "underline"),
        spacing: number(tag, "letter-spacing").unwrap_or(0.0),
        fill,
        stroke: colour(tag, "stroke").map(|c| (c, number(tag, "stroke-width").unwrap_or(1.0))),
        opacity: number(tag, "opacity").unwrap_or(1.0),
    }
}

/// The signs `escape_xml` of the core writes in words.
const NAMED: [(&str, char); 5] = [
    ("&amp;", '&'),
    ("&lt;", '<'),
    ("&gt;", '>'),
    ("&quot;", '"'),
    ("&apos;", '\''),
];

/// What a text says, its white space as SVG has it.
fn words(within: &str, keep: bool) -> String {
    let mut out = String::with_capacity(within.len());
    let mut rest = within;
    while let Some(first) = rest.chars().next() {
        let (c, long) = NAMED
            .iter()
            .find(|(name, _)| rest.starts_with(name))
            .map_or((first, first.len_utf8()), |(name, c)| (*c, name.len()));
        rest = &rest[long..];
        match c {
            '\n' | '\r' if !keep => {}
            '\n' | '\r' | '\t' | ' ' => {
                if keep || !(out.is_empty() || out.ends_with(' ')) {
                    out.push(' ');
                }
            }
            c => out.push(c),
        }
    }
    if !keep && out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Two hashes of an address and its length: enough to know it by.
type Key = (u64, u64, usize);

fn picture(
    tag: &str,
    known: &mut HashMap<Key, usize>,
    pictures: &mut Vec<Vec<u8>>,
) -> Option<(usize, Rect)> {
    let side = |name| number(tag, name);
    let place = Rect::from_xywh(side("x")?, side("y")?, side("width")?, side("height")?)?;
    let data = attribute(tag, "href")?.strip_prefix("data:image/svg+xml;base64,")?;
    let hashed = |seed: u8| {
        let mut hasher = DefaultHasher::new();
        (seed, data).hash(&mut hasher);
        hasher.finish()
    };
    let key = (hashed(0), hashed(1), data.len());
    if let Some(which) = known.get(&key) {
        return Some((*which, place));
    }
    pictures.push(STANDARD.decode(data).ok()?);
    known.insert(key, pictures.len() - 1);
    Some((pictures.len() - 1, place))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_says_what_the_core_escaped_and_no_more_white_space_than_it_shows() {
        assert_eq!(
            words("  A &amp;lt; &lt;b&gt;\n &quot;c&apos;  ", false),
            "A &lt; <b> \"c'"
        );
        assert_eq!(words(" a\tb  ", true), " a b  ");
    }

    #[test]
    fn an_attribute_is_found_by_its_whole_name() {
        let tag = r##"<text data-x="7" x="1.5" font-size="12" fill="#0a0a0a" fill-opacity="0.5">"##;
        assert_eq!(number(tag, "x"), Some(1.5));
        assert_eq!(attribute(tag, "size"), None);
        assert_eq!(colour(tag, "fill"), Some([10, 10, 10, 128]));
        assert_eq!(colour(tag, "stroke"), None);
    }

    #[test]
    fn a_picture_is_kept_once_however_often_it_is_shown() {
        let image = r#"<image x="0" y="0" width="9" height="9" href="data:image/svg+xml;base64,PHN2Zy8+"/>"#;
        let mut svg = format!("<svg>{image}{image}</svg>").into_bytes();
        let long = svg.len();
        let taken = take(&mut svg);
        assert_eq!((taken.pictures.len(), taken.marked.len()), (1, 2));
        assert_eq!(svg.len(), long);
        assert!(!String::from_utf8(svg).unwrap().contains("image"));
    }
}
