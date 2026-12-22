//! The diagram a `.drawio.png` carries (`diagram/drawioPng.ts`, J182), in a text chunk of the PNG: a
//! `tEXt` with the keyword `mxfile`, its XML a URI component, as draw.io writes it today, or a `zTXt`
//! with the keyword `mxGraphModel`, packed, its XML encoded as Java encodes a URL, as it did before.

use std::borrow::Cow;

use super::inflate::inflate;
use crate::import::Stop;

const NO_PNG: &str = "This is no PNG. Open a .drawio.png that draw.io saved, or the .drawio file.";
const NO_DIAGRAM: &str = "This PNG holds no draw.io diagram. In draw.io, export it as PNG with \"Include a copy of my diagram\" ticked, or open the .drawio file.";
const CUT: &str = "This PNG is cut short: it holds no whole draw.io diagram. Save it from draw.io again, or open the .drawio file.";
const UNREADABLE: &str = "The draw.io diagram in this PNG cannot be read. Save it from draw.io again, or open the .drawio file.";

/// `decodeURIComponent`: none where JavaScript throws.
pub(super) fn uri_decoded(text: &str) -> Option<String> {
    let mut said = Vec::with_capacity(text.len());
    let byte = |at: usize| {
        let digits = text.as_bytes().get(at..at + 3)?;
        let hex = |digit: u8| char::from(digit).to_digit(16);
        let is_one = digits[0] == b'%';
        is_one.then_some((hex(digits[1])? * 16 + hex(digits[2])?) as u8)
    };
    let mut at = 0;
    while let Some(found) = text[at..].find('%') {
        said.extend_from_slice(&text.as_bytes()[at..at + found]);
        at += found;
        let first = byte(at)?;
        // The bytes of one character: all by their code, and none that is no UTF-8.
        let many = match first {
            0..0x80 => 1,
            0xc0..0xe0 => 2,
            0xe0..0xf0 => 3,
            0xf0..0xf8 => 4,
            _ => return None,
        };
        let from = said.len();
        for one in 0..many {
            said.push(byte(at + 3 * one)?);
        }
        std::str::from_utf8(&said[from..]).ok()?;
        at += 3 * many;
    }
    said.extend_from_slice(&text.as_bytes()[at..]);
    String::from_utf8(said).ok()
}

/// `new TextDecoder().decode`: UTF-8 without the mark at its start, what is none as U+FFFD.
pub(super) fn text_of(bytes: &[u8]) -> Cow<'_, str> {
    String::from_utf8_lossy(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
}

/// The text as draw.io takes it: a URI component decoded, once or twice.
fn decoded(mut text: String) -> Result<String, Stop> {
    for _ in 0..2 {
        if text.starts_with('%') {
            text = uri_decoded(&text).ok_or_else(|| Stop::whole(UNREADABLE))?;
        }
    }
    Ok(text)
}

/// A `zTXt`'s packed text: zlib where it has zlib's header, else raw DEFLATE, as draw.io reads it.
fn unpacked(packed: &[u8]) -> Result<Vec<u8>, Stop> {
    if let [method, flags, _, ..] = packed
        && method & 0x0f == 8
        && method >> 4 <= 7
        && u16::from_be_bytes([*method, *flags]) % 31 == 0
        && let Ok(text) = inflate(&packed[2..])
    {
        return Ok(text);
    }
    // Also where its first bytes only look like zlib's.
    inflate(packed)
}

/// `drawioOfPng`: the text of the file a PNG carries, or why there is none.
pub(crate) fn drawio_of_png(bytes: &[u8]) -> Result<String, Stop> {
    let Some(mut rest) = bytes.strip_prefix(b"\x89PNG\r\n\x1a\n") else {
        return Err(Stop::whole(NO_PNG));
    };
    while !rest.is_empty() {
        // A chunk: its length, its type, its data and a check.
        let cut = || Stop::whole(CUT);
        let (length, after) = rest.split_first_chunk::<4>().ok_or_else(cut)?;
        let (kind, after) = after.split_first_chunk::<4>().ok_or_else(cut)?;
        let length = u32::from_be_bytes(*length) as usize;
        let data = after.get(..length).ok_or_else(cut)?;
        let after = after[length..].split_at_checked(4).ok_or_else(cut)?.1;
        match kind {
            b"IEND" => break,
            b"tEXt" | b"zTXt" => {
                let zero = data.iter().position(|b| *b == 0).unwrap_or(0);
                if matches!(&data[..zero], b"mxfile" | b"mxGraphModel") {
                    if kind == b"tEXt" {
                        // Each byte a character, as Latin-1 has them.
                        return decoded(data[zero + 1..].iter().map(|b| char::from(*b)).collect());
                    }
                    // Its keyword, a zero, the method (0, deflate), the text packed.
                    let unpacked = unpacked(data.get(zero + 2..).unwrap_or_default())?;
                    let text = text_of(&unpacked);
                    // Java's URL encoding wrote a space as `+`; a `+` of the text itself as `%2B`.
                    return if text.starts_with('%') {
                        decoded(text.replace('+', " "))
                    } else {
                        Ok(text.into_owned())
                    };
                }
            }
            _ => {}
        }
        rest = after;
    }
    Err(Stop::whole(NO_DIAGRAM))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_as_javascript_does() {
        assert_eq!(
            uri_decoded("a%20b%C3%BC%F0%9F%92%A1+").as_deref(),
            Some("a b\u{fc}\u{1f4a1}+")
        );
        for wrong in [
            "%",
            "%4",
            "%zz",
            "%C3",
            "%C3x",
            "%C3%28",
            "%80",
            "%ED%A0%80",
            "%C0%80",
            "%F8%80%80%80%80",
            "%+1",
        ] {
            assert_eq!(uri_decoded(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn takes_the_chunk_of_the_diagram() {
        let chunk = |kind: &[u8], data: &[u8]| {
            [&(data.len() as u32).to_be_bytes()[..], kind, data, &[0; 4]].concat()
        };
        let png = |chunks: &[Vec<u8>]| [b"\x89PNG\r\n\x1a\n".to_vec(), chunks.concat()].concat();
        let read = |bytes: &[u8]| match drawio_of_png(bytes) {
            Ok(text) => text,
            Err(Stop::Refused { words, .. }) => words,
            Err(Stop::Unported(why)) => why,
        };
        let file = png(&[
            chunk(b"tEXt", b"Title\0x"),
            chunk(b"tEXt", b"mxfile\0%253Ca%253E"),
        ]);
        assert_eq!(read(&file), "<a>");
        assert_eq!(read(&file[..file.len() - 1]), CUT);
        assert_eq!(
            read(&png(&[chunk(b"IEND", b""), chunk(b"tEXt", b"mxfile\0x")])),
            NO_DIAGRAM
        );
        assert_eq!(read(b"GIF89a"), NO_PNG);
        assert_eq!(read(&png(&[chunk(b"tEXt", b"mxfile\0%4")])), UNREADABLE);
        assert_eq!(read(&png(&[[0xff; 8].to_vec()])), CUT);
    }
}
