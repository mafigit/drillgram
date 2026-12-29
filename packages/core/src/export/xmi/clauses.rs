//! `constraintClauses` (uml/constraint.ts): the clauses of a constraint, read off its words and not parsed. The
//! model's regular expressions, done by hand.

use crate::constraint::{is_line_end, is_word, names, spaces, unescaped};
use crate::js::{collapse_spaces, is_space, trim};

/// A clause: its kind, its name, its expression as written and what its `context` says it is about.
pub(super) struct Clause {
    pub kind: &'static str,
    pub name: Option<String>,
    pub expression: String,
    pub context: Context,
}

/// The classifier and the operation a `context` declaration names, each by its last name.
#[derive(Clone, Default)]
pub(super) struct Context {
    pub classifier: Option<String>,
    pub operation: Option<String>,
}

const KEYWORDS: &[&str] = &[
    "context",
    "endpackage",
    "package",
    "inv",
    "pre",
    "post",
    "body",
    "derive",
    "init",
    "def",
];

/// The text with its comments and what stands in its strings blanked out, place for place.
fn blanked(text: &[char]) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let blank = |c: &char| if matches!(c, '\n' | '\r') { *c } else { ' ' };
    while out.len() < text.len() {
        let at = out.len();
        if let Some(end) = comment_end(text, at) {
            out.extend(text[at..end].iter().map(blank));
        } else if text[at] == '\'' && (at == 0 || text[at - 1] != '_') {
            let end = string_end(text, at);
            let closed = end - at > 1 && text[end - 1] == '\'';
            out.push('\'');
            let inside = if closed { end - 1 } else { end };
            out.extend(text[at + 1..inside].iter().map(blank));
            out.extend(closed.then_some('\''));
        } else {
            out.push(text[at]);
        }
    }
    out
}

/// `/^--[^\n\r]*|^\/\*[\s\S]*?(\*\/|$)/`: where a comment that starts here ends.
fn comment_end(text: &[char], at: usize) -> Option<usize> {
    let rest = &text[at..];
    if rest.starts_with(&['-', '-']) {
        let line = rest.iter().position(|c| matches!(c, '\n' | '\r'));
        return Some(line.map_or(text.len(), |end| at + end));
    }
    if rest.starts_with(&['/', '*']) {
        let end = rest[2..].windows(2).position(|two| two == ['*', '/']);
        return Some(end.map_or(text.len(), |end| at + end + 4));
    }
    None
}

/// `/^'(?:[^'\\\n\r]|\\.|'')*'?/`: where a string that starts here ends, closed or not.
fn string_end(text: &[char], at: usize) -> usize {
    let mut at = at + 1;
    loop {
        match (text.get(at), text.get(at + 1)) {
            (Some('\''), Some('\'')) => at += 2,
            (Some('\''), _) => return at + 1,
            (Some('\\'), Some(next)) if !is_line_end(*next) => at += 2,
            (None | Some('\\' | '\n' | '\r'), _) => return at,
            _ => at += 1,
        }
    }
}

/// The part of the text without what is blank around it, comments among it.
fn span(text: &[char], mask: &[char], mut from: usize, mut to: usize) -> String {
    while from < to && is_space(mask[from]) {
        from += 1;
    }
    while to > from && is_space(mask[to - 1]) {
        to -= 1;
    }
    text[from..to].iter().collect()
}

/// `(?:NAME\s*::\s*)*NAME` of plain names: the names, and where they end.
fn path(text: &[char], at: usize) -> Option<(Vec<String>, usize)> {
    let word = |at: usize| {
        let starts = |c: &&char| c.is_ascii_alphabetic() || **c == '_';
        text.get(at).filter(starts)?;
        let end = text[at..].iter().position(|c| !is_word(*c));
        Some(end.map_or(text.len(), |end| at + end))
    };
    let mut end = word(at)?;
    let mut all = vec![text[at..end].iter().collect()];
    loop {
        let colons = spaces(text, end);
        if !text[colons..].starts_with(&[':', ':']) {
            break;
        }
        let next = spaces(text, colons + 2);
        let Some(past) = word(next) else {
            break;
        };
        all.push(text[next..past].iter().collect());
        end = past;
    }
    Some((all, end))
}

/// `contextOf`: what a `context` declaration says it is about.
fn context_of(declaration: &str) -> Context {
    let text: Vec<char> = declaration.chars().collect();
    let start = spaces(&text, "context".len());
    let said = (start > "context".len()).then(|| path(&text, start));
    let Some((mut names, end)) = said.flatten() else {
        return Context::default();
    };
    let last = names.pop();
    let after = spaces(&text, end);
    let classified = |classifier: Option<String>| Context {
        classifier,
        operation: None,
    };
    match text.get(after) {
        Some('(') => Context {
            classifier: names.pop(),
            operation: last,
        },
        Some(':') if !names.is_empty() => classified(names.pop()),
        // `context p : Person`: what self is called besides, then the classifier.
        Some(':') => match path(&text, spaces(&text, after + 1)) {
            Some((mut of, _)) => classified(of.pop()),
            None => classified(last),
        },
        _ => classified(last),
    }
}

/// The keyword that stands at a place as a word of its own.
fn keyword(mask: &[char], at: usize) -> Option<&'static str> {
    if at > 0 && (is_word(mask[at - 1]) || matches!(mask[at - 1], '@' | '\'')) {
        return None;
    }
    KEYWORDS.iter().copied().find(|word| {
        let end = at + word.len();
        end <= mask.len()
            && word.chars().eq(mask[at..end].iter().copied())
            && !mask.get(end).is_some_and(|c| is_word(*c))
    })
}

/// Where a clause's name stands, if it has one, and where its expression starts: `inv name:`, `def: name … =`.
fn head(mask: &[char], word: &str) -> Option<(Option<(usize, usize)>, usize)> {
    let colon = |from: usize| {
        let at = spaces(mask, from);
        (mask.get(at) == Some(&':')).then_some(at + 1)
    };
    let gap = spaces(mask, word.len());
    let named = names(mask, gap)
        .into_iter()
        .find_map(|end| Some((Some((gap, end)), colon(end)?)));
    let (name, past) = named.or_else(|| Some((None, colon(gap)?)))?;
    if word != "def" {
        return Some((name, past));
    }
    let start = spaces(mask, past);
    names(mask, start).into_iter().find_map(|end| {
        let mut at = spaces(mask, end);
        if mask.get(at) == Some(&'(') {
            at += mask[at..].iter().position(|c| *c == ')')? + 1;
            at = spaces(mask, at);
        }
        let equals = match mask.get(at)? {
            '=' => at,
            ':' => at + mask[at..].iter().position(|c| *c == '=')?,
            _ => return None,
        };
        Some((Some((start, end)), equals + 1))
    })
}

pub(super) fn clauses(specification: &str) -> Vec<Clause> {
    let text: Vec<char> = specification.chars().collect();
    let mask = blanked(&text);
    let mut marks = Vec::new();
    let mut at = 0;
    while at < mask.len() {
        let word = keyword(&mask, at);
        marks.extend(word.map(|word| (word, at)));
        at += word.map_or(1, str::len);
    }
    let mut found = Vec::new();
    let mut context = Context::default();
    for (index, (kind, at)) in marks.iter().copied().enumerate() {
        let end = marks.get(index + 1).map_or(text.len(), |next| next.1);
        match kind {
            "package" | "endpackage" => continue,
            "context" => {
                let declaration = span(&text, &mask, at, end);
                context = context_of(trim(&collapse_spaces(&declaration)));
                continue;
            }
            _ => {}
        }
        let Some((name, past)) = head(&mask[at..end], kind) else {
            continue;
        };
        found.push(Clause {
            kind,
            name: name.map(|(from, to)| unescaped(&text[at + from..at + to])),
            expression: span(&text, &mask, at + past, end),
            context: context.clone(),
        });
    }
    found
}
