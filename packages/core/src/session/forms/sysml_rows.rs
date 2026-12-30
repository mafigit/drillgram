//! A row of a SysML box's form, written and read as `packages/model/src/sysml/features.ts` and
//! `requirements.ts` do: `in <m> mass : Real[1]`, `fuelled : Fuelled { fuel > 0 }`. Their regular
//! expressions step by step, with what each gives up and tries again.

use serde_json::{Value, json};

use crate::display::notation::{feature_name, print_requirement_row, print_sysml_feature};
use crate::js::{is_space, trim};
use crate::sysml_data::{between, tidy_constraint, tidy_feature};

/// `printSysmlFeature`: with a name that is no basic one in quotes, as SysML writes it.
pub(super) fn print_feature(feature: &Value) -> String {
    let mut quoted = feature.clone();
    if let Some(name) = feature["name"].as_str() {
        quoted["name"] = json!(feature_name(name));
    }
    print_sysml_feature(&quoted)
}

/// `formRow`: a stakeholder or a concern, one that says more as its card says it.
pub(super) fn print_stakeholder(row: &Value) -> String {
    if row.get("written").is_some() {
        print_requirement_row(row)
    } else {
        print_feature(row)
    }
}

/// `asRow`: a stakeholder or a concern is a name, a type and a multiplicity.
pub(super) fn stakeholder(mut feature: Value) -> Value {
    if let Some(feature) = feature.as_object_mut() {
        feature.retain(|part, _| matches!(part.as_str(), "name" | "type" | "multiplicity"));
    }
    feature
}

fn past_spaces(text: &str) -> &str {
    text.trim_start_matches(is_space)
}

/// `'(?:[^'\\]|\\.)*'`: a name in quotes, with them, and what follows.
fn quoted(text: &str) -> Option<(&str, &str)> {
    let mut all = text.strip_prefix('\'')?.char_indices();
    while let Some((at, c)) = all.next() {
        match c {
            '\'' => return Some(text.split_at(at + 2)),
            // A dot of a regular expression is no line's end.
            '\\' => {
                all.next()
                    .filter(|(_, c)| !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'))?;
            }
            _ => {}
        }
    }
    None
}

/// `NAME`: a name in quotes or a word, and what follows.
fn name(text: &str) -> Option<(&str, &str)> {
    quoted(text).or_else(|| {
        let ends = |c: char| is_space(c) || ":<>[]~'".contains(c);
        let (word, rest) = text.split_at(text.find(ends).unwrap_or(text.len()));
        (!word.is_empty()).then_some((word, rest))
    })
}

/// `unquoted`: the name in the quotes, what a backslash stood before as it is.
fn unquoted(name: &str) -> String {
    let Some(inner) = between(name, '\'', '\'') else {
        return name.to_string();
    };
    let mut all = inner.chars();
    let mut out = String::new();
    while let Some(c) = all.next() {
        out.push(if c == '\\' {
            all.next().unwrap_or(c)
        } else {
            c
        });
    }
    out
}

/// `[ … ]` and the blanks after it: what is in it, and what follows.
fn bracketed(text: &str) -> Option<(&str, &str)> {
    let (inner, rest) = text.strip_prefix('[')?.split_once(']')?;
    Some((trim(inner), past_spaces(rest)))
}

fn is_end(rest: &str) -> bool {
    rest.is_empty() || rest == ";"
}

/// `:` and a type, up to a bracket or the end: whether a `~` stands before it, the type, what follows.
fn typed(text: &str) -> Option<(bool, &str, &str)> {
    let said = text.strip_prefix(':')?;
    let (said, rest) = said.split_at(said.find(['[', ']']).unwrap_or(said.len()));
    // Blanks alone are a type too, which says nothing.
    if said.is_empty() {
        return None;
    }
    let said = trim(said);
    let (conjugated, of) = match said.strip_prefix('~').map(trim) {
        Some(of) if !of.is_empty() => (true, of),
        _ => (false, said),
    };
    // The end of the row can have a `;`, which is the type's own where there is nothing else.
    let of = match of.strip_suffix(';').map(trim) {
        Some(shorter) if rest.is_empty() && !shorter.is_empty() => shorter,
        _ => of,
    };
    Some((conjugated, of, rest))
}

/// `parseSysmlFeature`: a row read, `wheels[4] : Wheel` or `wheels : Wheel[4]`; none for what is no feature.
pub(super) fn parse_feature(line: &str) -> Option<Value> {
    let line = trim(line);
    let directed = ["in", "out", "inout"].into_iter().find_map(|direction| {
        let rest = line.strip_prefix(direction)?;
        rest.starts_with(is_space)
            .then(|| declared(past_spaces(rest), Some(direction)))
            .flatten()
    });
    // `in : Real` is a feature named "in".
    directed.or_else(|| declared(line, None))
}

fn declared(text: &str, direction: Option<&str>) -> Option<Value> {
    let short = text.strip_prefix('<').and_then(|rest| {
        let (short, rest) = name(past_spaces(rest))?;
        Some((
            unquoted(short),
            past_spaces(past_spaces(rest).strip_prefix('>')?),
        ))
    });
    let (short, text) = short.map_or((None, text), |(short, rest)| (Some(short), rest));
    let (called, rest) = name(text)?;
    let rest = past_spaces(rest);
    let (before, rest) = bracketed(rest).map_or((None, rest), |(of, rest)| (Some(of), rest));
    let (conjugated, of, rest) = if rest.starts_with(':') {
        typed(rest).map(|(conjugated, of, rest)| (conjugated, Some(of), rest))?
    } else {
        (false, None, rest)
    };
    let (after, rest) = bracketed(rest).map_or((None, rest), |(of, rest)| (Some(of), rest));
    if !is_end(rest) {
        return None;
    }
    let feature = json!({
        "name": unquoted(called),
        "shortName": short,
        "type": of,
        "multiplicity": after.or(before),
        "direction": direction,
        "isConjugated": conjugated,
    });
    tidy_feature(&feature, true).map(Value::Object)
}

/// `[A-Za-z_][A-Za-z0-9_]*` or a name in quotes, and what follows.
fn constraint_name(text: &str) -> Option<(&str, &str)> {
    quoted(text).or_else(|| {
        let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
        let (name, rest) = text.split_at(text.find(|c| !word(c)).unwrap_or(text.len()));
        let named = !name.is_empty() && !name.starts_with(|c: char| c.is_ascii_digit());
        named.then_some((name, rest))
    })
}

/// `parseSysmlConstraint`: `name : Type { expression }`, each only where it is said; a row that is no
/// name and type is the expression alone.
pub(super) fn parse_constraint(row: &str) -> Option<Value> {
    let row = trim(row);
    let (head, body) = match row.find('{') {
        Some(at) if row.ends_with('}') => (trim(&row[..at]), Some(&row[at..])),
        _ => (row, None),
    };
    let (called, rest) = match constraint_name(head) {
        Some((called, rest)) => (Some(called), past_spaces(rest)),
        None => (None, head),
    };
    let of = rest
        .strip_prefix(':')
        .map(trim)
        .filter(|of| !of.is_empty() && !of.contains(['{', '}']));
    if of.is_none() && !rest.is_empty() {
        return tidy_constraint(&json!({ "expression": row }));
    }
    tidy_constraint(&json!({ "name": called, "type": of, "expression": body }))
}
