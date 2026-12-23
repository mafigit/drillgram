//! A text in runs: blanks as canvas has them, grapheme clusters, each cluster to the face that
//! draws it or to the client.
//!
//! A browser takes each character from the first face of the family whose `unicode-range` holds it
//! and that draws it (the last face declared is tried first, CSS Fonts 4), and shapes the
//! characters of one face together, nothing across two. The core does the same with a cluster:
//! the first face that draws all of it, or the client when none does; neighbours of one source
//! make a run.

use std::borrow::Cow;
use std::sync::OnceLock;

use unicode_segmentation::UnicodeSegmentation;

use super::fonts::{Face, fonts};
use super::roles::Family;

/// Where a run's width comes from.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Source {
    /// A face of the family (its index in the order of the CSS).
    Face(usize),
    /// The client: no embedded face draws it.
    Client,
}

/// Canvas's ASCII white space (HTML: tab, line feed, form feed, carriage return, space), which
/// `measureText` takes as spaces.
fn ascii_blank(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{c}' | '\r')
}

/// A text's blanks as canvas measures them: tab, line feed, form feed and carriage return a space.
pub fn blanks(text: &str) -> Cow<'_, str> {
    if text.contains(ascii_blank) {
        Cow::Owned(
            text.chars()
                .map(|c| if ascii_blank(c) { ' ' } else { c })
                .collect(),
        )
    } else {
        Cow::Borrowed(text)
    }
}

/// The grapheme clusters of a text (UAX #29, extended).
pub fn clusters(text: &str) -> Vec<&str> {
    text.graphemes(true).collect()
}

/// A blank a font without its glyph still draws: HarfBuzz (in canvas and in `rustybuzz`) makes it
/// from the space with a share of the em, or of the space, of its own (`space_fallback_type`).
/// U+2002 is half an em, U+2003 an em, U+2009 a fifth of one: Geist has none of the three.
fn made_from_the_space(c: char) -> bool {
    matches!(
        c,
        '\u{2000}'..='\u{200A}' | '\u{202F}' | '\u{205F}' | '\u{3000}'
    )
}

/// A character Unicode says is ignored by default (zero width joiners, marks of direction, …):
/// HarfBuzz draws none of them, glyph or not.
fn ignored(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{034F}'
            | '\u{061C}'
            | '\u{115F}'..='\u{1160}'
            | '\u{17B4}'..='\u{17B5}'
            | '\u{180B}'..='\u{180F}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}'
            | '\u{3164}'
            | '\u{FE00}'..='\u{FE0F}'
            | '\u{FEFF}'
            | '\u{FFA0}'
            | '\u{FFF0}'..='\u{FFF8}'
            | '\u{1BCA0}'..='\u{1BCA3}'
            | '\u{1D173}'..='\u{1D17A}'
            | '\u{E0000}'..='\u{E0FFF}'
    )
}

/// Whether a face draws a character: its range holds it and it has the glyph, or makes one up.
fn draws(face: &Face, c: char) -> bool {
    face.in_range(c) && (face.has_glyph(c) || made_from_the_space(c) || ignored(c))
}

/// The face that draws a whole cluster: the last declared first.
fn face_of(faces: &[Face], cluster: &str) -> Source {
    faces
        .iter()
        .rposition(|face| cluster.chars().all(|c| draws(face, c)))
        .map_or(Source::Client, Source::Face)
}

/// The one face that draws every plain letter (ASCII's, from the space to `~`), each a cluster of
/// its own: most texts are of nothing else, and need no search.
fn plain_face(family: Family) -> Option<Source> {
    static PLAIN: [OnceLock<Option<Source>>; 2] = [OnceLock::new(), OnceLock::new()];
    *PLAIN[family as usize].get_or_init(|| {
        let faces = fonts().faces(family);
        let mut plain = (' '..='~').map(|c| face_of(faces, c.encode_utf8(&mut [0; 4])));
        let first = plain.next()?;
        plain.all(|source| source == first).then_some(first)
    })
}

/// A text, its blanks already as canvas has them, in runs of one source each.
pub fn runs(family: Family, text: &str) -> Vec<(Source, &str)> {
    if !text.is_empty()
        && text.bytes().all(|c| matches!(c, b' '..=b'~'))
        && let Some(source) = plain_face(family)
    {
        return vec![(source, text)];
    }
    let faces = fonts().faces(family);
    let mut runs: Vec<(Source, &str)> = Vec::new();
    let mut start = 0;
    let mut current: Option<Source> = None;
    for (at, cluster) in text.grapheme_indices(true) {
        let source = face_of(faces, cluster);
        match current {
            Some(was) if was != source => {
                runs.push((was, &text[start..at]));
                start = at;
            }
            _ => {}
        }
        current = Some(source);
    }
    if let Some(source) = current {
        runs.push((source, &text[start..]));
    }
    runs
}
