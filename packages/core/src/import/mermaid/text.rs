//! What every kind of Mermaid diagram may say the same way (`diagram/mermaidText.ts`): directives,
//! comments, statements on one line, and the markup of a label. And what its readers have each of
//! their own in the reference, word for word alike: the properties of a style.

use crate::import::pattern::{give_up, pattern};
use crate::js::{inherited, is_space, lower, trim};

/// `withoutDirectives`: the text with `%%{ … }%%` blanked, their lines kept, and how many there were.
pub(super) fn without_directives(text: &str) -> (String, usize) {
    let directives = pattern!(r"%%\{[\s\S]*?\}%%");
    let count = directives.find_all(text).len();
    if count == 0 {
        return (text.to_owned(), 0);
    }
    let body = directives.replace_all(text, |found| {
        "\n".repeat(found.whole().matches('\n').count())
    });
    (body, count)
}

/// `mermaidFirstStatement`: what names the kind of a Mermaid text; empty when there is none.
pub(crate) fn first_statement(text: &str) -> String {
    let unfenced = pattern!(r"^\s*```\s*mermaid[^\n]*\n").replace(text, |_| String::new());
    let (body, _) = without_directives(&super::front_matter::read(&unfenced).body);
    body.split('\n')
        .map(trim)
        .find(|line| !line.is_empty() && !line.starts_with("%%") && !line.starts_with("```"))
        .unwrap_or("")
        .to_owned()
}

/// `mermaidKind`, of the first statement.
pub(crate) fn kind_of(first: &str) -> &str {
    first
        .split(|c| c == ';' || is_space(c))
        .next()
        .unwrap_or("")
}

/// `withoutComment`: a line without the comment at its end, after a space and not in double quotes.
/// With `escapes`, a `\"` in quotes does not end them.
pub(super) fn without_comment(line: &str, escapes: bool) -> &str {
    let bytes = line.as_bytes();
    let mut quoted = false;
    let mut at = 0;
    while at + 1 < bytes.len() {
        if escapes && quoted && bytes[at] == b'\\' && bytes[at + 1] == b'"' {
            at += 1;
        } else if bytes[at] == b'"' {
            quoted = !quoted;
        } else if !quoted
            && bytes[at] == b'%'
            && bytes[at + 1] == b'%'
            && line[..at].chars().next_back().is_none_or(is_space)
        {
            return &line[..at];
        }
        at += 1;
    }
    line
}

/// `/#\w+$/.test(text)`: whether a `;` after it would end a character's code (`#59;`).
pub(super) fn ends_in_code(text: &str) -> bool {
    let named = text.trim_end_matches(|c: char| c.is_ascii_alphanumeric() || c == '_');
    named.len() < text.len() && named.ends_with('#')
}

/// `mermaidStatements`: the statements of one line, split at `;` but not in double quotes or a
/// character's code.
pub(super) fn statements(line: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut quoted = false;
    let mut start = 0;
    for (at, c) in line.char_indices() {
        if c == '"' {
            quoted = !quoted;
        } else if c == ';' && !quoted && !ends_in_code(&line[start..at]) {
            found.push(&line[start..at]);
            start = at + 1;
        }
    }
    found.push(&line[start..]);
    found
}

/// `NAMED`.
fn named(code: &str) -> Option<&'static str> {
    Some(match code {
        "quot" => "\"",
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "apos" => "'",
        "nbsp" => " ",
        "hearts" => "♥",
        "copy" => "©",
        "reg" => "®",
        "trade" => "™",
        "deg" => "°",
        "euro" => "€",
        "hellip" => "…",
        "ndash" => "–",
        "mdash" => "—",
        "laquo" => "«",
        "raquo" => "»",
        "times" => "×",
        "middot" => "·",
        "bull" => "•",
        "rarr" => "→",
        "larr" => "←",
        "harr" => "↔",
        "uarr" => "↑",
        "darr" => "↓",
        _ => return None,
    })
}

/// `character`: a character by its code or its name; what was said when it names none.
fn character(said: &str, code: &str) -> String {
    let number = if code.bytes().all(|b| b.is_ascii_digit()) {
        Some((code, 10))
    } else {
        code.strip_prefix(['x', 'X'])
            .filter(|hex| !hex.is_empty() && hex.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(|hex| (hex, 16))
    };
    if let Some((digits, radix)) = number {
        let digits = digits.trim_start_matches('0');
        let point = if digits.is_empty() {
            Some(0)
        } else {
            u32::from_str_radix(digits, radix).ok()
        };
        return match point {
            Some(point) if (0xD800..0xE000).contains(&point) => {
                give_up("half of a character by its code");
                String::new()
            }
            Some(point) => char::from_u32(point).map_or_else(|| said.to_owned(), String::from),
            None => said.to_owned(),
        };
    }
    let code = lower(code);
    if inherited(&code) {
        give_up("a character by the name of what every object of JavaScript has");
    }
    named(&code).unwrap_or(said).to_owned()
}

/// `withoutMarkdown`: bold and slanted text without its marks; a mark inside a word is text.
fn without_markdown(text: &str) -> String {
    let inner =
        |found: &crate::import::pattern::Found| found.get(1).unwrap_or(found.whole()).to_owned();
    let text = pattern!(r"\*\*(?=\S)([\s\S]*?\S)\*\*").replace_all(text, inner);
    let text = pattern!(
        r"(?<![\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])",
        "u"
    )
    .replace_all(&text, inner);
    let text = pattern!(
        r"(?<![\p{L}\p{N}*])\*(?![\s*])([^*\n]*?[^\s*])?\*(?![\p{L}\p{N}*])",
        "u"
    )
    .replace_all(&text, inner);
    pattern!(
        r"(?<![\p{L}\p{N}_])_(?![\s_])([^_\n]*?[^\s_])?_(?![\p{L}\p{N}_])",
        "u"
    )
    .replace_all(&text, inner)
}

/// `withoutEntities`: characters by code or name (`#quot;`, `#9829;`, `&amp;`) as themselves.
fn without_entities(text: &str) -> String {
    pattern!(r"[#&](#?)(\d+|x[0-9a-f]+|[a-z]+);", "i").replace_all(text, |found| {
        let (said, hash, code) = (found.whole(), found.or(1), found.or(2));
        if said.starts_with('&') && hash.is_empty() && pattern!(r"^\d|^x[0-9a-f]+$", "i").test(code)
        {
            said.to_owned()
        } else {
            character(said, code)
        }
    })
}

fn lines_broken(text: &str) -> String {
    pattern!(r"<br\s*\/?>", "i").replace_all(text, |_| "\n".to_owned())
}

/// `mermaidLabel`: a label as plain text: a `<br>` a new line, other tags and Markdown's marks taken
/// out, characters by code or name as themselves.
pub(super) fn label(text: &str) -> String {
    let tags = pattern!(
        r"<\/?(?:b|i|u|s|em|strong|span|sub|sup|small|big|code|font|p|div|a|mark|del|ins|center|h[1-6])(?:\s[^<>]*)?\/?>",
        "i"
    );
    without_entities(&without_markdown(
        &tags.replace_all(&lines_broken(text), |_| String::new()),
    ))
}

/// `mermaidC4Text`: a text of a C4 diagram, whose other tags and Markdown Mermaid draws as written.
pub(super) fn c4_text(text: &str) -> String {
    without_entities(&lines_broken(text))
}

/// A style's properties by name, `fill:#f9f,stroke:#333`: the readers of a flowchart, a class and a
/// state diagram each have this function of their own.
pub(super) struct Properties(Vec<(String, String)>);

impl Properties {
    /// Split at each `,` and `;` that stands in no brackets, as `/[,;](?![^(]*\))/` finds them:
    /// where the next bracket after it is a closing one, it stands in them.
    pub(super) fn read(said: &str) -> Self {
        let mut found = Properties(Vec::new());
        let mut cuts = Vec::new();
        let mut closing = false;
        for (at, c) in said.char_indices().rev() {
            match c {
                '(' => closing = false,
                ')' => closing = true,
                ',' | ';' if !closing => cuts.push(at),
                _ => {}
            }
        }
        let mut start = 0;
        for end in cuts.into_iter().rev().chain([said.len()]) {
            let part = &said[start..end];
            start = end + 1;
            if let Some(at) = part.find(':').filter(|at| *at > 0) {
                found.set(lower(trim(&part[..at])), trim(&part[at + 1..]).to_owned());
            }
        }
        found
    }

    fn set(&mut self, key: String, value: String) {
        match self.0.iter_mut().find(|(known, _)| *known == key) {
            Some(known) => known.1 = value,
            None => self.0.push((key, value)),
        }
    }

    pub(super) fn get(&self, key: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(known, _)| known == key)
            .map(|(_, value)| value.as_str())
    }

    pub(super) fn remove(&mut self, key: &str) {
        self.0.retain(|(known, _)| known != key);
    }

    /// Whether it says anything but these.
    pub(super) fn says_more(&self, kept: &[&str]) -> bool {
        self.0.iter().any(|(key, _)| !kept.contains(&key.as_str()))
    }
}

/// The fills of a diagram's boxes: those of its classes by their names, the classes each box is
/// given in their order, and each box's own.
#[derive(Default)]
pub(super) struct Fills {
    pub(super) of_class: std::collections::HashMap<String, String>,
    pub(super) classes: std::collections::HashMap<String, Vec<String>>,
    pub(super) own: std::collections::HashMap<String, String>,
}

impl Fills {
    /// `classDef a,b fill:…`: the classes named and what it says of them.
    pub(super) fn define(&mut self, names: &str, said: &Properties) {
        if let Some(fill) = said.get("fill") {
            for name in names.split(',') {
                self.of_class.insert(trim(name).to_owned(), fill.to_owned());
            }
        }
    }

    pub(super) fn give(&mut self, id: &str, class: &str) {
        self.classes
            .entry(id.to_owned())
            .or_default()
            .push(class.to_owned());
    }

    /// Its own, else that of its last class that has one, else the class `default`'s where `usual`.
    pub(super) fn of(&self, id: &str, usual: bool) -> Option<&'static str> {
        let by_class = || {
            self.classes
                .get(id)?
                .iter()
                .rev()
                .find_map(|name| self.of_class.get(name))
        };
        let said = self
            .own
            .get(id)
            .or_else(by_class)
            .or_else(|| self.of_class.get("default").filter(|_| usual))?;
        crate::import::colours::nearest_fill_colour(said)
    }
}
