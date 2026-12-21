//! The tokens of OCL, as the reference's lexer (Chevrotain) takes them: at each place the first
//! pattern of its list that fits, a word by the longest name; what fits none up to where one does
//! again is no part of OCL.

use crate::js;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Tok {
    Context,
    Inv,
    Pre,
    Post,
    Body,
    Derive,
    Init,
    Def,
    Package,
    EndPackage,
    Let,
    In,
    If,
    Then,
    Else,
    EndIf,
    And,
    Or,
    Xor,
    Not,
    Implies,
    Div,
    Mod,
    True,
    False,
    Null,
    Invalid,
    /// `Set`, `Bag`, `Sequence`, `OrderedSet` or `Collection`: which, its text says.
    Kind,
    Tuple,
    Arrow,
    DoubleColon,
    Range,
    LessEq,
    GreaterEq,
    NotEq,
    Less,
    Greater,
    Equals,
    Colon,
    Dot,
    Comma,
    Semicolon,
    Pipe,
    LParen,
    RParen,
    LCurly,
    RCurly,
    Plus,
    Minus,
    Star,
    Slash,
    At,
    Real,
    Integer,
    Text,
    Identifier,
    End,
}

impl Tok {
    /// What a message calls it (`label`).
    pub fn label(self) -> &'static str {
        match self {
            Tok::Context => "'context'",
            Tok::Inv => "'inv'",
            Tok::Pre => "'pre'",
            Tok::Post => "'post'",
            Tok::Body => "'body'",
            Tok::Derive => "'derive'",
            Tok::Init => "'init'",
            Tok::Def => "'def'",
            Tok::Package => "'package'",
            Tok::EndPackage => "'endpackage'",
            Tok::Let => "'let'",
            Tok::In => "'in'",
            Tok::If => "'if'",
            Tok::Then => "'then'",
            Tok::Else => "'else'",
            Tok::EndIf => "'endif'",
            Tok::And => "'and'",
            Tok::Or => "'or'",
            Tok::Xor => "'xor'",
            Tok::Not => "'not'",
            Tok::Implies => "'implies'",
            Tok::Div => "'div'",
            Tok::Mod => "'mod'",
            Tok::True => "'true'",
            Tok::False => "'false'",
            Tok::Null => "'null'",
            Tok::Invalid => "'invalid'",
            Tok::Kind => "CollectionKind",
            Tok::Tuple => "'Tuple'",
            Tok::Arrow => "'->'",
            Tok::DoubleColon => "'::'",
            Tok::Range => "'..'",
            Tok::LessEq => "'<='",
            Tok::GreaterEq => "'>='",
            Tok::NotEq => "'<>'",
            Tok::Less => "'<'",
            Tok::Greater => "'>'",
            Tok::Equals => "'='",
            Tok::Colon => "':'",
            Tok::Dot => "'.'",
            Tok::Comma => "','",
            Tok::Semicolon => "';'",
            Tok::Pipe => "'|'",
            Tok::LParen => "'('",
            Tok::RParen => "')'",
            Tok::LCurly => "'{'",
            Tok::RCurly => "'}'",
            Tok::Plus => "'+'",
            Tok::Minus => "'-'",
            Tok::Star => "'*'",
            Tok::Slash => "'/'",
            Tok::At => "'@'",
            Tok::Real | Tok::Integer => "a number",
            Tok::Text => "a string",
            Tok::Identifier => "Identifier",
            Tok::End => "the end",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Token {
    pub tok: Tok,
    /// Where it stands, in bytes.
    pub start: usize,
    pub end: usize,
}

/// A text that no token fits, by its bytes.
#[derive(Debug)]
pub(crate) struct Stray {
    pub start: usize,
    pub end: usize,
}

fn word(said: &str) -> Tok {
    match said {
        "context" => Tok::Context,
        "inv" => Tok::Inv,
        "pre" => Tok::Pre,
        "post" => Tok::Post,
        "body" => Tok::Body,
        "derive" => Tok::Derive,
        "init" => Tok::Init,
        "def" => Tok::Def,
        "package" => Tok::Package,
        "endpackage" => Tok::EndPackage,
        "let" => Tok::Let,
        "in" => Tok::In,
        "if" => Tok::If,
        "then" => Tok::Then,
        "else" => Tok::Else,
        "endif" => Tok::EndIf,
        "and" => Tok::And,
        "or" => Tok::Or,
        "xor" => Tok::Xor,
        "not" => Tok::Not,
        "implies" => Tok::Implies,
        "div" => Tok::Div,
        "mod" => Tok::Mod,
        "true" => Tok::True,
        "false" => Tok::False,
        "null" => Tok::Null,
        "invalid" => Tok::Invalid,
        "Set" | "Bag" | "Sequence" | "OrderedSet" | "Collection" => Tok::Kind,
        "Tuple" => Tok::Tuple,
        _ => Tok::Identifier,
    }
}

fn digits(bytes: &[u8], from: usize) -> usize {
    bytes[from..]
        .iter()
        .take_while(|b| b.is_ascii_digit())
        .count()
}

/// `[eE][+-]?\d+` at a place: its length.
fn exponent(bytes: &[u8], at: usize) -> Option<usize> {
    if !matches!(bytes.get(at), Some(b'e' | b'E')) {
        return None;
    }
    let sign = usize::from(matches!(bytes.get(at + 1), Some(b'+' | b'-')));
    match digits(bytes, (at + 1 + sign).min(bytes.len())) {
        0 => None,
        n => Some(1 + sign + n),
    }
}

/// `\d+\.\d+(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+`, else `\d+`.
fn number(bytes: &[u8], at: usize) -> (Tok, usize) {
    let whole = at + digits(bytes, at);
    if bytes.get(whole) == Some(&b'.') {
        let part = digits(bytes, whole + 1);
        if part > 0 {
            let end = whole + 1 + part;
            return (Tok::Real, end + exponent(bytes, end).unwrap_or(0));
        }
    }
    match exponent(bytes, whole) {
        Some(n) => (Tok::Real, whole + n),
        None => (Tok::Integer, whole),
    }
}

/// `'(?:[^'\\\n\r]|\\.|'')*'`: where it ends. Two quotes are one of its text while a quote follows
/// that closes it, else the first of them is that quote.
fn string_end(text: &str, at: usize) -> Option<usize> {
    let mut chars = text[at + 1..].char_indices().peekable();
    // After the first quote of the last pair: where the text ends when no later quote does.
    let mut paired = None;
    while let Some((i, c)) = chars.next() {
        let here = at + 1 + i;
        match c {
            '\'' => {
                if chars.peek().is_some_and(|(_, next)| *next == '\'') {
                    chars.next();
                    paired = Some(here + 1);
                } else {
                    return Some(here + 1);
                }
            }
            '\\' => match chars.next() {
                None | Some((_, '\n' | '\r' | '\u{2028}' | '\u{2029}')) => return paired,
                Some(_) => {}
            },
            '\n' | '\r' => return paired,
            _ => {}
        }
    }
    paired
}

/// What stands at a place: a token, or white space or a comment (none), and where it ends.
fn next(text: &str, at: usize) -> Option<(Option<Tok>, usize)> {
    let bytes = text.as_bytes();
    let rest = &text[at..];
    let first = rest.chars().next()?;
    if js::is_space(first) {
        let end = rest.find(|c| !js::is_space(c)).unwrap_or(rest.len());
        return Some((None, at + end));
    }
    if rest.starts_with("--") {
        return Some((None, at + rest.find(['\n', '\r']).unwrap_or(rest.len())));
    }
    if rest.starts_with("/*")
        && let Some(end) = rest[2..].find("*/")
    {
        return Some((None, at + 2 + end + 2));
    }
    for (said, tok) in [
        ("->", Tok::Arrow),
        ("::", Tok::DoubleColon),
        ("..", Tok::Range),
        ("<=", Tok::LessEq),
        (">=", Tok::GreaterEq),
        ("<>", Tok::NotEq),
    ] {
        if rest.starts_with(said) {
            return Some((Some(tok), at + 2));
        }
    }
    let one = match first {
        '<' => Some(Tok::Less),
        '>' => Some(Tok::Greater),
        '=' => Some(Tok::Equals),
        ':' => Some(Tok::Colon),
        '.' => Some(Tok::Dot),
        ',' => Some(Tok::Comma),
        ';' => Some(Tok::Semicolon),
        '|' => Some(Tok::Pipe),
        '(' => Some(Tok::LParen),
        ')' => Some(Tok::RParen),
        '{' => Some(Tok::LCurly),
        '}' => Some(Tok::RCurly),
        '+' => Some(Tok::Plus),
        '-' => Some(Tok::Minus),
        '*' => Some(Tok::Star),
        '/' => Some(Tok::Slash),
        '@' => Some(Tok::At),
        _ => None,
    };
    if one.is_some() {
        return Some((one, at + 1));
    }
    if first.is_ascii_digit() {
        let (tok, end) = number(bytes, at);
        return Some((Some(tok), end));
    }
    if first == '\'' {
        return string_end(text, at).map(|end| (Some(Tok::Text), end));
    }
    if first.is_ascii_alphabetic() || first == '_' {
        // A quoted name (`_'and'`) is the reference's too, but its pattern takes the `_` for a name
        // before it looks for the quote, so that none is ever read.
        let end = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(rest.len());
        return Some((Some(word(&rest[..end])), at + end));
    }
    None
}

/// The tokens of a text, white space and comments left out.
pub(crate) fn tokens(text: &str) -> Result<Vec<Token>, Stray> {
    let mut found = Vec::new();
    let mut at = 0;
    while at < text.len() {
        let Some((tok, end)) = next(text, at) else {
            let start = at;
            while at < text.len() && next(text, at).is_none() {
                at += text[at..].chars().next().map_or(1, char::len_utf8);
            }
            return Err(Stray { start, end: at });
        };
        if let Some(tok) = tok {
            found.push(Token {
                tok,
                start: at,
                end,
            });
        }
        at = end;
    }
    Ok(found)
}
