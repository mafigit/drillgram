//! The features of a classifier, read from one line of text each (`uml/members.ts`), as UML and as
//! Mermaid writes them: `+items: Item [1..*] = none {ordered}`, `+place(item : Item) Order$`. Each
//! as the model keeps it (`tidyAttribute`, `tidyOperation`). Writing them stays the reference's.

use serde_json::{Map, Value};

use super::pattern::pattern;
use crate::js::{is_letter_or_number, is_space, trim};
use crate::uml_data::{tidy_attribute, tidy_operation};

/// `outside`: where a character first stands in a text outside brackets and quotes.
fn outside(text: &str, wanted: u8, from: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut depth = 0_usize;
    let mut quoted = false;
    let mut at = from;
    while at < bytes.len() {
        let c = bytes[at];
        if quoted && c == b'\\' {
            // What it escapes is passed over; of a longer character the rest is no sign either.
            at += 2;
            continue;
        }
        if c == b'"' {
            quoted = !quoted;
        }
        if !quoted {
            if c == wanted && depth == 0 {
                return Some(at);
            }
            if b"<([{".contains(&c) {
                depth += 1;
            } else if b">)]}".contains(&c) {
                depth = depth.saturating_sub(1);
            }
        }
        at += 1;
    }
    None
}

/// `splitOutside`: a text cut at each such character outside brackets.
fn split_outside(text: &str, at: u8) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut rest = text;
    while let Some(found) = outside(rest, at, 0) {
        parts.push(&rest[..found]);
        rest = &rest[found + 1..];
    }
    parts.push(rest);
    parts
}

/// `readQuoted`: a name in double quotes at the start, and what follows it.
fn read_quoted(text: &str) -> Option<(String, &str)> {
    let inner = text.strip_prefix('"')?;
    let mut name = String::new();
    let mut chars = inner.char_indices();
    while let Some((at, c)) = chars.next() {
        match c {
            '"' => return Some((name, &inner[at + 1..])),
            '\\' => name.push(chars.next().map_or('\\', |(_, escaped)| escaped)),
            c => name.push(c),
        }
    }
    None
}

/// `generics`: Mermaid's `List~Item~` as `List<Item>`. The reference looks at the UTF-16 unit on
/// either side of a `~`: half of an astral letter is no letter to it.
pub(crate) fn generics(text: &str) -> String {
    let named = |c: Option<char>| {
        c.is_some_and(|c| c.len_utf16() == 1 && (c == '_' || is_letter_or_number(c)))
    };
    let mut depth = 0;
    let mut said = String::with_capacity(text.len());
    let mut before = None;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '~' {
            said.push(c);
        } else if depth > 0 && !named(chars.peek().copied()) {
            said.push('>');
            depth -= 1;
        } else if named(before) {
            said.push('<');
            depth += 1;
        } else {
            said.push(c);
        }
        before = Some(c);
    }
    said
}

/// The marks around a feature's text: `{static}` and `{abstract}` before it, `{…}` after it,
/// Mermaid's `$` and `*` at its end.
#[derive(Default)]
struct Marks {
    is_static: bool,
    is_abstract: bool,
    modifiers: Vec<String>,
}

impl Marks {
    /// `$` static, `*` abstract.
    fn sign(&mut self, sign: &str) {
        if sign == "$" {
            self.is_static = true;
        } else {
            self.is_abstract = true;
        }
    }

    fn has(&self, modifier: &str) -> bool {
        self.modifiers
            .iter()
            .any(|one| one.eq_ignore_ascii_case(modifier))
    }
}

/// `marksOf`.
fn marks_of(line: &str, mermaid: bool) -> (&str, Marks) {
    let mut marks = Marks::default();
    let mut rest = trim(line);
    while let Some(lead) = pattern!(r"^\{\s*(static|abstract|classifier)\s*\}\s*", "i").exec(rest) {
        if lead.or(1).eq_ignore_ascii_case("abstract") {
            marks.is_abstract = true;
        } else {
            marks.is_static = true;
        }
        rest = &rest[lead.end()..];
    }
    if mermaid {
        loop {
            let ended = rest.trim_end_matches(is_space);
            let Some(sign) = ended
                .get(ended.len().saturating_sub(1)..)
                .filter(|sign| matches!(*sign, "$" | "*"))
            else {
                break;
            };
            marks.sign(sign);
            rest = ended[..ended.len() - 1].trim_end_matches(is_space);
        }
    }
    if let Some(trailing) = pattern!(r"\{([^{}]*)\}\s*$").exec(rest) {
        for modifier in trailing
            .or(1)
            .split(',')
            .map(trim)
            .filter(|part| !part.is_empty())
        {
            if modifier.eq_ignore_ascii_case("static") {
                marks.is_static = true;
            } else if modifier.eq_ignore_ascii_case("abstract") {
                marks.is_abstract = true;
            } else {
                marks.modifiers.push(modifier.to_owned());
            }
        }
        rest = rest[..trailing.start()].trim_end_matches(is_space);
    }
    (rest, marks)
}

/// `visibilityOf`: a visibility's sign at the start, and what follows it.
fn visibility_of(text: &str) -> (Option<&'static str>, &str) {
    let visibility = match text.as_bytes().first() {
        Some(b'+') => "public",
        Some(b'-') => "private",
        Some(b'#') => "protected",
        Some(b'~') => "package",
        _ => return (None, text),
    };
    (Some(visibility), text[1..].trim_start_matches(is_space))
}

/// A name with its type, multiplicity and default, as attributes and parameters have them.
struct Typed {
    name: String,
    kind: Option<String>,
    multiplicity: Option<String>,
    default: Option<String>,
}

impl Typed {
    fn fields(self) -> Map<String, Value> {
        let mut fields = Map::new();
        fields.insert("name".into(), self.name.into());
        for (key, value) in [
            ("type", self.kind),
            ("multiplicity", self.multiplicity),
            ("defaultValue", self.default),
        ] {
            if let Some(value) = value {
                fields.insert(key.into(), value.into());
            }
        }
        fields
    }
}

/// `typed`.
fn typed(text: &str, mermaid: bool) -> Option<Typed> {
    let said = if mermaid {
        generics(trim(text))
    } else {
        trim(text).to_owned()
    };
    let some = |text: &str| (!trim(text).is_empty()).then(|| trim(text).to_owned());
    // A name in quotes stands first, its type after it: what follows is read as after any name.
    if let Some((name, rest)) = read_quoted(&said) {
        return typed(&format!("_{rest}"), mermaid)
            .filter(|after| after.name == "_")
            .map(|after| Typed { name, ..after });
    }
    let mut rest = said.as_str();
    let mut default = None;
    if let Some(equals) = outside(rest, b'=', 0) {
        default = some(&rest[equals + 1..]);
        rest = trim(&rest[..equals]);
    }
    let mut multiplicity = None;
    // Brackets at the end with something in them; `String[]` is a type.
    if let Some(bounds) = pattern!(r"\[([^\][]*[^\][\s][^\][]*)\]\s*$").exec(rest) {
        multiplicity = Some(trim(bounds.or(1)).to_owned());
        rest = trim(&rest[..bounds.start()]);
    }
    let mut name = rest;
    let mut kind = None;
    if let Some(colon) = outside(rest, b':', 0) {
        name = trim(&rest[..colon]);
        kind = some(&rest[colon + 1..]);
    } else if mermaid {
        // The type first, the name after the last space outside its brackets: `Map<string, int> counts`.
        let space = pattern!(r"\s\S+$")
            .exec(rest)
            .map_or(0, |found| found.start());
        let type_first = trim(&rest[..space]);
        if !type_first.is_empty() && split_outside(type_first, b' ').len() == 1 {
            kind = Some(type_first.to_owned());
            name = trim(&rest[space..]);
        }
    }
    if name.is_empty() || name.contains(|c| matches!(c, '(' | ')' | ':') || is_space(c)) {
        return None;
    }
    Some(Typed {
        name: name.to_owned(),
        kind,
        multiplicity,
        default,
    })
}

/// `modifiersLeftOut`: how many modifiers in braces after a feature UML data has no place for: all
/// but `kept` (`readOnly` of an attribute, `query` of an operation).
pub(crate) fn modifiers_left_out(line: &str, kept: &str) -> usize {
    let modifiers = marks_of(line, false).1.modifiers;
    modifiers
        .iter()
        .filter(|one| !one.eq_ignore_ascii_case(kept))
        .count()
}

fn flagged(fields: &mut Map<String, Value>, flags: &[(&str, bool)]) {
    for (key, _) in flags.iter().filter(|(_, set)| *set) {
        fields.insert((*key).into(), true.into());
    }
}

/// `parseAttribute`: none for what is no attribute (no name, or an operation).
pub(crate) fn parse_attribute(line: &str, mermaid: bool) -> Option<Value> {
    let (rest, marks) = marks_of(line, mermaid);
    let (visibility, after_sign) = visibility_of(rest);
    let derived = after_sign.strip_prefix('/');
    let mut fields = typed(derived.unwrap_or(after_sign), mermaid)?.fields();
    if let Some(visibility) = visibility {
        fields.insert("visibility".into(), visibility.into());
    }
    flagged(
        &mut fields,
        &[
            ("isStatic", marks.is_static),
            ("isDerived", derived.is_some()),
            ("isReadOnly", marks.has("readOnly")),
        ],
    );
    tidy_attribute(&Value::Object(fields))
}

fn parse_parameter(text: &str, mermaid: bool) -> Option<Value> {
    let text = trim(text);
    // A direction stands before a name: `in : T` and `in = 3` are a parameter called `in`.
    let direction = pattern!(r"^(in|out|inout)\s+(?=[^\s:=[])").exec(text);
    let mut fields = typed(
        &text[direction.as_ref().map_or(0, |found| found.end())..],
        mermaid,
    )?
    .fields();
    if let Some(direction) = direction {
        fields.insert("direction".into(), direction.or(1).into());
    }
    Some(Value::Object(fields))
}

/// `parseOperation`: none for what is no operation (no brackets, no name).
pub(crate) fn parse_operation(line: &str, mermaid: bool) -> Option<Value> {
    let (rest, mut marks) = marks_of(line, mermaid);
    let (visibility, signed) = visibility_of(rest);
    // A name in quotes: what follows it is read as after a plain name.
    let quoted = read_quoted(signed);
    let after_sign = quoted
        .as_ref()
        .map_or_else(|| signed.to_owned(), |(_, rest)| format!("_{rest}"));
    let open = after_sign.find('(').filter(|open| *open > 0)?;
    // Its closing bracket, past the brackets and names in quotes of its parameters.
    let close = outside(&after_sign, b')', open + 1)?;
    let before = &after_sign[..open];
    let plain = quoted.is_none();
    let name = match quoted {
        Some((name, _)) => (before == "_").then_some(name)?,
        None => trim(before).to_owned(),
    };
    if name.is_empty() || (plain && name.contains(|c| c == ':' || is_space(c))) {
        return None;
    }
    let inside = trim(&after_sign[open + 1..close]);
    let inside = if mermaid {
        generics(inside)
    } else {
        inside.to_owned()
    };
    let parameters: Vec<Value> = if inside.is_empty() {
        Vec::new()
    } else {
        split_outside(&inside, b',')
            .into_iter()
            .map(|part| parse_parameter(part, mermaid))
            .collect::<Option<_>>()?
    };
    let mut after = trim(&after_sign[close + 1..]);
    // Mermaid writes static and abstract right after the bracket too: `deposit()$ int`.
    while mermaid && after.starts_with(['$', '*']) {
        marks.sign(&after[..1]);
        after = trim(&after[1..]);
    }
    if let Some(typed) = after.strip_prefix(':') {
        after = trim(typed);
    } else if !after.is_empty() && !mermaid {
        return None;
    }
    let mut fields = Map::new();
    fields.insert("name".into(), name.into());
    fields.insert("parameters".into(), parameters.into());
    if !after.is_empty() {
        fields.insert(
            "returnType".into(),
            if mermaid {
                generics(after)
            } else {
                after.to_owned()
            }
            .into(),
        );
    }
    if let Some(visibility) = visibility {
        fields.insert("visibility".into(), visibility.into());
    }
    flagged(
        &mut fields,
        &[
            ("isStatic", marks.is_static),
            ("isAbstract", marks.is_abstract),
            ("isQuery", marks.has("query")),
        ],
    );
    tidy_operation(&Value::Object(fields))
}

/// `isOperationText`: whether a line has brackets before any colon or `=`, outside a name in quotes.
pub(crate) fn is_operation_text(line: &str) -> bool {
    let Some(open) = outside(line, b'(', 0) else {
        return false;
    };
    b":="
        .iter()
        .all(|sign| outside(line, *sign, 0).is_none_or(|at| at > open))
}
