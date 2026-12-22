//! The lexical structure of SysML v2 (`packages/model/src/sysml/text/lexer.ts`, based on OMG SysML
//! 2.0): every character of a text goes to exactly one token, white space and notes too.

use super::cst::{Kind, Token};
use super::errors::Unread;

/// `SYSML_KEYWORDS`: the reserved words of SysML 2.0's textual notation, sorted.
pub const SYSML_KEYWORDS: &[&str] = &[
    "about",
    "abstract",
    "accept",
    "action",
    "actor",
    "after",
    "alias",
    "all",
    "allocate",
    "allocation",
    "analysis",
    "and",
    "as",
    "assert",
    "assign",
    "assume",
    "at",
    "attribute",
    "bind",
    "binding",
    "by",
    "calc",
    "case",
    "comment",
    "concern",
    "connect",
    "connection",
    "constant",
    "constraint",
    "crosses",
    "decide",
    "def",
    "default",
    "defined",
    "dependency",
    "derived",
    "do",
    "doc",
    "else",
    "end",
    "entry",
    "enum",
    "event",
    "exhibit",
    "exit",
    "expose",
    "false",
    "filter",
    "first",
    "flow",
    "for",
    "fork",
    "frame",
    "from",
    "hastype",
    "if",
    "implies",
    "import",
    "in",
    "include",
    "individual",
    "inout",
    "interface",
    "istype",
    "item",
    "join",
    "language",
    "library",
    "locale",
    "loop",
    "merge",
    "message",
    "meta",
    "metadata",
    "new",
    "nonunique",
    "not",
    "null",
    "objective",
    "occurrence",
    "of",
    "or",
    "ordered",
    "out",
    "package",
    "parallel",
    "part",
    "perform",
    "port",
    "private",
    "protected",
    "public",
    "redefines",
    "ref",
    "references",
    "render",
    "rendering",
    "rep",
    "require",
    "requirement",
    "return",
    "satisfy",
    "send",
    "snapshot",
    "specializes",
    "stakeholder",
    "standard",
    "state",
    "subject",
    "subsets",
    "succession",
    "terminate",
    "then",
    "timeslice",
    "to",
    "transition",
    "true",
    "until",
    "use",
    "variant",
    "variation",
    "verification",
    "verify",
    "via",
    "view",
    "viewpoint",
    "when",
    "while",
    "xor",
];

/// `KERML_KEYWORDS`: the reserved words of KerML 1.0's textual notation, and `new`, sorted.
pub const KERML_KEYWORDS: &[&str] = &[
    "about",
    "abstract",
    "alias",
    "all",
    "and",
    "as",
    "assoc",
    "behavior",
    "binding",
    "bool",
    "by",
    "chains",
    "class",
    "classifier",
    "comment",
    "composite",
    "conjugate",
    "conjugates",
    "conjugation",
    "connector",
    "const",
    "crosses",
    "datatype",
    "default",
    "dependency",
    "derived",
    "differences",
    "disjoining",
    "disjoint",
    "doc",
    "else",
    "end",
    "expr",
    "false",
    "feature",
    "featured",
    "featuring",
    "filter",
    "first",
    "flow",
    "for",
    "from",
    "function",
    "hastype",
    "if",
    "implies",
    "import",
    "in",
    "inout",
    "interaction",
    "intersects",
    "inv",
    "inverse",
    "inverting",
    "istype",
    "language",
    "library",
    "locale",
    "member",
    "meta",
    "metaclass",
    "metadata",
    "multiplicity",
    "namespace",
    "new",
    "nonunique",
    "not",
    "null",
    "of",
    "or",
    "ordered",
    "out",
    "package",
    "portion",
    "predicate",
    "private",
    "protected",
    "public",
    "redefines",
    "redefinition",
    "references",
    "rep",
    "return",
    "specialization",
    "specializes",
    "standard",
    "step",
    "struct",
    "subclassifier",
    "subset",
    "subsets",
    "subtype",
    "succession",
    "then",
    "to",
    "true",
    "type",
    "typed",
    "typing",
    "unions",
    "var",
    "xor",
];

/// The symbols that start with a character, longest first.
fn symbols(first: u8) -> &'static [&'static str] {
    match first {
        b'~' => &["~"],
        b'}' => &["}"],
        b'|' => &["|"],
        b'{' => &["{"],
        b'^' => &["^"],
        b']' => &["]"],
        b'[' => &["["],
        b'@' => &["@@", "@"],
        b'?' => &["??", "?"],
        b'>' => &[">=", ">"],
        b'=' => &["===", "==", "=>", "="],
        b'<' => &["<=", "<"],
        b';' => &[";"],
        b':' => &[":>>", "::>", ":>", "::", ":=", ":"],
        b'/' => &["/"],
        b'.' => &[".?", "..", "."],
        b'-' => &["->", "-"],
        b',' => &[","],
        b'+' => &["+"],
        b'*' => &["**", "*"],
        b')' => &[")"],
        b'(' => &["("],
        b'&' => &["&"],
        b'%' => &["%"],
        b'$' => &["$"],
        b'#' => &["#"],
        b'!' => &["!==", "!="],
        _ => &[],
    }
}

/// `/\p{L}/u`: a letter. Rust knows Alphabetic, which has marks, letterlike numbers and circled
/// letters besides; without them it is the letters (js/__tests__/sysmlText.spec.ts compares every
/// character there is).
fn is_letter(c: char) -> bool {
    c.is_alphabetic()
        && !unicode_normalization::char::is_combining_mark(c)
        && !matches!(u32::from(c),
            0x16EE..=0x16F0 | 0x2160..=0x2182 | 0x2185..=0x2188 | 0x3007 | 0x3021..=0x3029
            | 0x3038..=0x303A | 0xA6E6..=0xA6EF | 0x10140..=0x10174 | 0x10341 | 0x1034A
            | 0x103D1..=0x103D5 | 0x12400..=0x1246E | 0x16FF4..=0x16FF6 | 0x24B6..=0x24E9
            | 0x1F130..=0x1F149 | 0x1F150..=0x1F169 | 0x1F170..=0x1F189)
}

const BYTE_ORDER_MARK: &[u8] = "\u{FEFF}".as_bytes();

/// The bytes of the white space character at `i`, 0 where there is none: space, tab, form feed,
/// vertical tab, the line ends and the byte order mark a file may start with.
fn white(bytes: &[u8], i: usize) -> usize {
    match bytes.get(i) {
        Some(b' ' | b'\t' | 0x0C | b'\n' | b'\r' | 0x0B) => 1,
        Some(0xEF) if bytes[i..].starts_with(BYTE_ORDER_MARK) => 3,
        _ => 0,
    }
}

/// `lexSysml`: the tokens of a text, white space and notes included. An error where a character
/// does not fit.
pub fn lex(text: &str, keywords: &[&str]) -> Result<Vec<Token>, Unread> {
    let bytes = text.as_bytes();
    let at = |i: usize| bytes.get(i).copied().unwrap_or(0);
    let digit = |i: usize| at(i).is_ascii_digit();
    let digits = |mut i: usize| {
        while digit(i) {
            i += 1;
        }
        i
    };
    let unread = |message: &str, offset: usize| Unread {
        message: Some(message.to_string()),
        offset,
    };
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        let c = bytes[i];
        let kind = if white(bytes, i) > 0 {
            while white(bytes, i) > 0 {
                i += white(bytes, i);
            }
            Kind::Whitespace
        } else if c.is_ascii_alphabetic() || c == b'_' {
            while at(i).is_ascii_alphanumeric() || at(i) == b'_' {
                i += 1;
            }
            if keywords.binary_search(&&text[start..i]).is_ok() {
                Kind::Keyword
            } else {
                Kind::Name
            }
        } else if c == b'/' && at(i + 1) == b'/' {
            // `//*` opens a note over several lines; `//` one to the end of the line.
            if at(i + 2) == b'*' {
                let Some(close) = text[i + 3..].find("*/") else {
                    return Err(unread("This note (//*) is not closed with */.", start));
                };
                i += 3 + close + 2;
            } else {
                while i < bytes.len() && !matches!(at(i), b'\n' | b'\r') {
                    i += 1;
                }
            }
            Kind::Note
        } else if c == b'/' && at(i + 1) == b'*' {
            let Some(close) = text[i + 2..].find("*/") else {
                return Err(unread("This comment (/*) is not closed with */.", start));
            };
            i += 2 + close + 2;
            Kind::Comment
        } else if digit(i) || (c == b'.' && digit(i + 1)) {
            let mut real = false;
            i = digits(i);
            if at(i) == b'.' && digit(i + 1) {
                real = true;
                i = digits(i + 1);
            }
            if matches!(at(i), b'e' | b'E') {
                let digit_at = i + if matches!(at(i + 1), b'+' | b'-') {
                    2
                } else {
                    1
                };
                if digit(digit_at) {
                    real = true;
                    i = digits(digit_at);
                }
            }
            if real { Kind::Real } else { Kind::Integer }
        } else if c == b'\'' || c == b'"' {
            // Up to the same quote unescaped, on one line; what a backslash escapes may end one.
            i += 1;
            loop {
                if i >= bytes.len() || matches!(bytes[i], b'\n' | b'\r') {
                    return Err(unread(
                        if c == b'\'' {
                            "This name in single quotes has no closing quote on its line."
                        } else {
                            "This string has no closing quote (\") on its line."
                        },
                        start,
                    ));
                }
                match bytes[i] {
                    b'\\' => i += 1 + text[i + 1..].chars().next().map_or(1, char::len_utf8),
                    d => {
                        i += 1;
                        if d == c {
                            break;
                        }
                    }
                }
            }
            if c == b'\'' { Kind::Name } else { Kind::String }
        } else {
            let Some(symbol) = symbols(c).iter().find(|s| text[i..].starts_with(**s)) else {
                let character = text[i..].chars().next().unwrap_or_default();
                let hint = if is_letter(character) {
                    " A name with letters other than A to Z is written in single quotes, like 'Gerät'."
                } else {
                    ""
                };
                return Err(unread(
                    &format!("Unexpected character '{character}'.{hint}"),
                    start,
                ));
            };
            i += symbol.len();
            Kind::Symbol
        };
        tokens.push(Token {
            kind,
            start,
            end: i,
        });
    }
    Ok(tokens)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_reserved_words_are_sorted() {
        assert!(SYSML_KEYWORDS.is_sorted() && KERML_KEYWORDS.is_sorted());
    }

    #[test]
    fn every_character_is_of_one_token() {
        let text = "part 'Gerät \\' 1' : A::B = 1.5e-3 [kg]; // note\n/* c */ \u{FEFF}..5";
        let tokens = lex(text, SYSML_KEYWORDS).expect("it reads");
        let mut at = 0;
        for token in &tokens {
            assert_eq!(token.start, at);
            at = token.end;
        }
        assert_eq!(at, text.len());
        // `..` before a digit is the range, not the point of a number.
        assert_eq!(tokens.last().map(|t| t.kind), Some(Kind::Integer));
    }

    #[test]
    fn a_letter_beyond_ascii_gets_a_hint_and_a_sign_none() {
        let said = |text: &str| lex(text, SYSML_KEYWORDS).unwrap_err().message.unwrap();
        assert!(said("ä").contains("single quotes"));
        assert_eq!(said("😀"), "Unexpected character '😀'.");
    }
}
