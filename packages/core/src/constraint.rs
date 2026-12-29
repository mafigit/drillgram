//! OCL constraints on the box model (UML 10/15, `uml/constraint.ts`, `uml/constraints.ts`): a
//! constraint is a sticky note with the metaclass `Constraint` and its OCL, inside the box it
//! constrains and stuck on its card, or naming the connection it constrains (#42). Here what the
//! model's one event of them does, `constraintAdded`, and the name it gives a constraint by its
//! text, read off the words as the model reads them: its regular expressions, done by hand.

use std::borrow::Cow;

use serde_json::{Value, json};

use crate::boxes::{self, CARD_GAP, PointArg, STICKY_NOTE, card_size, is_sticky_note};
use crate::event::{Applied, NotApplied};
use crate::js;
use crate::model::{Point, Workspace};
use crate::uml_data;

pub(crate) fn is_line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

pub(crate) fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// What a text says with its comments and strings blanked, each a space:
/// `/--[^\n\r]*|\/\*[\s\S]*?\*\/|(?<!_)'(?:[^'\\\n\r]|\\.|'')*'/g`.
fn words(text: &[char]) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let mut at = 0;
    while at < text.len() {
        match comment_or_string(text, at) {
            Some(end) => {
                out.push(' ');
                at = end;
            }
            None => {
                out.push(text[at]);
                at += 1;
            }
        }
    }
    out
}

/// Where a comment or a string that starts here ends, the alternatives in the model's order.
fn comment_or_string(text: &[char], at: usize) -> Option<usize> {
    let starts = |s: &str| {
        s.chars()
            .enumerate()
            .all(|(i, c)| text.get(at + i) == Some(&c))
    };
    if starts("--") {
        let mut end = at + 2;
        while end < text.len() && text[end] != '\n' && text[end] != '\r' {
            end += 1;
        }
        return Some(end);
    }
    if starts("/*") {
        // Lazily to the first `*/` after it; without one, no comment.
        let mut end = at + 2;
        while end + 1 < text.len() {
            if text[end] == '*' && text[end + 1] == '/' {
                return Some(end + 2);
            }
            end += 1;
        }
    }
    if text[at] == '\'' && (at == 0 || text[at - 1] != '_') {
        return string_end(text, at + 1);
    }
    None
}

/// The end of a string whose content starts at `at`: `(?:[^'\\\n\r]|\\.|'')*'`, greedy, so a
/// doubled quote goes on in it; where that comes to nothing, it ends at the last doubled quote.
fn string_end(text: &[char], mut at: usize) -> Option<usize> {
    let mut last_pair: Option<usize> = None;
    while let Some(&c) = text.get(at) {
        match c {
            '\'' if text.get(at + 1) == Some(&'\'') => {
                last_pair = Some(at);
                at += 2;
            }
            '\'' => return Some(at + 1),
            '\\' => match text.get(at + 1) {
                Some(&next) if !is_line_end(next) => at += 2,
                _ => break,
            },
            '\n' | '\r' => break,
            _ => at += 1,
        }
    }
    last_pair.map(|pair| pair + 1)
}

/// `NAME`: OCL's name, `[A-Za-z_][A-Za-z0-9_]*` or `_'…'`, as the alternatives come; each way it
/// can match from `at`, the regular expression's first choice first.
pub(crate) fn names(text: &[char], at: usize) -> Vec<usize> {
    let mut ends = Vec::new();
    if text
        .get(at)
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == '_')
    {
        let mut end = at + 1;
        while text.get(end).is_some_and(|c| is_word(*c)) {
            end += 1;
        }
        // Greedy: the longest first, then each shorter one.
        for e in (at + 1..=end).rev() {
            ends.push(e);
        }
    }
    if text.get(at) == Some(&'_') && text.get(at + 1) == Some(&'\'') {
        let mut end = at + 2;
        loop {
            match text.get(end) {
                None => break,
                Some('\'') => {
                    ends.push(end + 1);
                    break;
                }
                Some('\\') => match text.get(end + 1) {
                    Some(next) if !is_line_end(*next) => end += 2,
                    _ => break,
                },
                Some(_) => end += 1,
            }
        }
    }
    ends
}

pub(crate) fn spaces(text: &[char], mut at: usize) -> usize {
    while text.get(at).is_some_and(|c| js::is_space(*c)) {
        at += 1;
    }
    at
}

pub(crate) fn unescaped(name: &[char]) -> String {
    let said: String = name.iter().collect();
    if !said.starts_with("_'") {
        return said;
    }
    // `name.slice(2, -1).replace(/\\(.)/g, '$1')`.
    let inner = &name[2..name.len() - 1];
    let mut out = String::new();
    let mut at = 0;
    while at < inner.len() {
        if inner[at] == '\\' && inner.get(at + 1).is_some_and(|c| !is_line_end(*c)) {
            out.push(inner[at + 1]);
            at += 2;
        } else {
            out.push(inner[at]);
            at += 1;
        }
    }
    out
}

const CLAUSES: &[&str] = &["inv", "pre", "post", "body", "derive", "init", "def"];

type Clause = (&'static str, Option<String>, Option<String>, usize);

/// One clause found at `at`: its kind, its name, what a definition defines, where the match ends.
fn clause_at(text: &[char], at: usize) -> Option<Clause> {
    if at > 0 && (is_word(text[at - 1]) || matches!(text[at - 1], '@' | '\'')) {
        return None;
    }
    let kind = CLAUSES.iter().find(|k| {
        k.chars()
            .enumerate()
            .all(|(i, c)| text.get(at + i) == Some(&c))
    })?;
    let after = at + kind.len();
    if text.get(after).is_some_and(|c| is_word(*c)) {
        return None;
    }
    // `\s*(NAME)?\s*:\s*(NAME)?`: the name tried first, each way it matches, then none.
    let gap = spaces(text, after);
    let colon = |from: usize| {
        let at = spaces(text, from);
        (text.get(at) == Some(&':')).then_some(at + 1)
    };
    let mut found: Option<(Option<String>, usize)> = None;
    for end in names(text, gap) {
        if let Some(past) = colon(end) {
            found = Some((Some(unescaped(&text[gap..end])), past));
            break;
        }
    }
    // Without a name: `\s*` gave back nothing that helps, the colon must follow the spaces.
    let (name, past) = match found {
        Some(found) => found,
        None => (None, colon(gap)?),
    };
    let start = spaces(text, past);
    let end = names(text, start).first().copied();
    let defined = end.map(|end| unescaped(&text[start..end]));
    Some((kind, name, defined, end.unwrap_or(start)))
}

/// `clauseName`: the name of the first clause that has one, as written.
fn clause_name(specification: &str) -> Option<String> {
    let chars: Vec<char> = specification.chars().collect();
    let text = words(&chars);
    let mut at = 0;
    while at < text.len() {
        if let Some((kind, name, defined, end)) = clause_at(&text, at) {
            if kind == "def" {
                if defined.is_some() {
                    return defined;
                }
            } else if name.is_some() {
                return name;
            }
            // `matchAll` goes on where the match ended.
            at = end;
            continue;
        }
        at += 1;
    }
    None
}

/// `constraintName`: a constraint's name by its text, the name of its first clause that has one,
/// else its text on one line, its first 80 UTF-16 units.
pub fn constraint_name(specification: &str) -> Applied<String> {
    if let Some(name) = clause_name(specification) {
        return Ok(name);
    }
    let mut line = String::new();
    let mut space = false;
    for c in specification.chars() {
        if js::is_space(c) {
            space = true;
        } else {
            if space {
                line.push(' ');
                space = false;
            }
            line.push(c);
        }
    }
    if space {
        line.push(' ');
    }
    let line = js::trim(&line);
    if line.is_empty() {
        return Ok("Constraint".into());
    }
    js::slice_utf16(line, 80)
        .ok_or_else(|| NotApplied::Unported("a name cut in two halves of a character".into()))
}

/// `at ?? beside`: the place asked for, or the one given when none is.
fn at_or(at: Option<&Value>, beside: Point) -> PointArg {
    match at {
        None | Some(Value::Null) => PointArg::At(beside),
        given => boxes::point_arg(given),
    }
}

/// `name?.trim()`, then `given || constraintName(said)`.
fn named(name: Option<&Value>, said: &str) -> Applied<String> {
    let given = match name {
        None | Some(Value::Null) => None,
        Some(Value::String(n)) => Some(js::trim(n).to_string()),
        Some(_) => return Err(NotApplied::Odd("a constraint's name is no text".into())),
    };
    match given.filter(|g| !g.is_empty()) {
        Some(given) => Ok(given),
        None => constraint_name(said),
    }
}

/// `addConstraint`: a constraint on a box that is on a view, a sticky note inside the box, stuck on
/// its card, at `at` or beside its top right corner. Refused for a box not on the view, a sticky
/// note, and a text that says nothing.
pub fn add_constraint<'a>(
    ws: &'a Workspace,
    view_id: &str,
    owner_id: Option<&Value>,
    specification: Option<&Value>,
    name: Option<&Value>,
    at: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let view = boxes::find_view(ws, view_id);
    let owner_id = owner_id.and_then(Value::as_str);
    let owner = owner_id.and_then(|id| boxes::object(ws, id));
    let said = uml_data::tidy_specification(specification);
    let (Some(view), Some(owner), Some(said)) = (view, owner, said) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !boxes::is_placed(view, &owner.id) || is_sticky_note(Some(owner)) {
        return Ok(Cow::Borrowed(ws));
    }
    let name = named(name, &said)?;
    let corner = view.positions[&owner.id];
    let beside = Point {
        x: corner.x + card_size(view, &owner.id).width + CARD_GAP,
        y: corner.y,
    };
    let details = json!({ "shape": "stickyNote", "uml": { "metaclass": "Constraint", "specification": said } });
    let added = boxes::add_object(
        ws,
        view_id,
        Some(&json!("box")),
        Some(&json!(name)),
        Some(&details),
        at_or(at, beside),
        None,
    )?;
    let Cow::Owned(mut placed) = added else {
        return Ok(Cow::Borrowed(ws));
    };
    let made = placed
        .model
        .objects
        .last_mut()
        .expect("the constraint made");
    made.parent = Some(owner.id.clone());
    let made = made.id.clone();
    Ok(Cow::Owned(
        match boxes::attach_note(&placed, view_id, &made, &owner.id, PointArg::None)? {
            Cow::Owned(stuck) => stuck,
            Cow::Borrowed(_) => placed,
        },
    ))
}

/// `addConnectionConstraint`: a constraint on a connection a view shows (#42), a sticky note that
/// names the connection, at `at` or under the middle between the cards it joins. Refused for a
/// connection the view does not show, and a text that says nothing.
pub fn add_connection_constraint<'a>(
    ws: &'a Workspace,
    view_id: &str,
    connection_id: &Value,
    specification: Option<&Value>,
    name: Option<&Value>,
    at: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let view = boxes::find_view(ws, view_id);
    let connection = connection_id
        .as_str()
        .and_then(|id| ws.model.connections.iter().find(|c| c.id == id));
    let said = uml_data::tidy_specification(specification);
    let (Some(view), Some(connection), Some(said)) = (view, connection, said) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !view.connections.contains(&connection.id) {
        return Ok(Cow::Borrowed(ws));
    }
    let centre = |id: &str| -> Applied<Point> {
        let corner = view
            .positions
            .get(id)
            .ok_or_else(|| NotApplied::Odd("a line shown whose end is not".into()))?;
        let size = card_size(view, id);
        Ok(Point {
            x: corner.x + size.width / 2.0,
            y: corner.y + size.height / 2.0,
        })
    };
    let (from, to) = (centre(&connection.from)?, centre(&connection.to)?);
    let middle = Point {
        x: js::round((from.x + to.x) / 2.0 - STICKY_NOTE.width / 2.0),
        y: js::round(from.y.max(to.y) + CARD_GAP * 3.0),
    };
    let name = named(name, &said)?;
    let details = json!({
        "shape": "stickyNote",
        "uml": { "metaclass": "Constraint", "specification": said, "connection": connection.id },
    });
    boxes::add_object(
        ws,
        view_id,
        Some(&json!("box")),
        Some(&json!(name)),
        Some(&details),
        at_or(at, middle),
        None,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_a_constraint_as_the_model_does() {
        let name = |s: &str| constraint_name(s).unwrap();
        assert_eq!(name("inv adult: self.age >= 18"), "adult");
        assert_eq!(
            name("context Person inv: self.age >= 0"),
            "context Person inv: self.age >= 0"
        );
        assert_eq!(name("def: total : Integer = 1"), "total");
        assert_eq!(name("-- inv hidden: x\ninv shown: y"), "shown");
        assert_eq!(name("inv _'my name': true"), "my name");
        assert_eq!(name("'inv no: x' inv yes: y"), "yes");
        assert_eq!(name("pre@inv x: 1"), "pre@inv x: 1");
        assert_eq!(name("   "), "Constraint");
        assert_eq!(name("a  \n b"), "a b");
        assert_eq!(name("inv: def: x"), "inv: def: x");
    }
}
