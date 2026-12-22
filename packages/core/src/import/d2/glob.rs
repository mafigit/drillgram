//! Globs of D2's (`*`, `**`, `***`) held against the keys down from a container (`matchesKeys`,
//! `matchGlob` and `matchesEnd` of `diagram/d2Read.ts`).

use super::board::Obj;
use super::read::Segment;
use crate::js;

pub(super) fn is_glob(segment: &Segment) -> bool {
    !segment.quoted && segment.text.contains('*')
}

/// `**`, any depth, and `***`, any depth of any board: of boards only the root is read.
pub(super) fn is_deep(segment: &Segment) -> bool {
    !segment.quoted && matches!(segment.text.as_str(), "**" | "***")
}

/// `Canonicalize` of a regular expression with the flag `i` and without `u`: a unit as its capital,
/// where that is one unit and does not lead from outside ASCII into it.
fn folded(text: &str) -> Vec<u16> {
    let mut units = Vec::with_capacity(text.len());
    let mut buffer = [0; 2];
    for c in text.chars() {
        let mut upper = c.to_uppercase();
        let c = match (upper.next(), upper.next()) {
            (Some(capital), None)
                if c.len_utf16() == 1
                    && capital.len_utf16() == 1
                    && (c.is_ascii() || !capital.is_ascii()) =>
            {
                capital
            }
            _ => c,
        };
        units.extend_from_slice(c.encode_utf16(&mut buffer));
    }
    units
}

/// What `.` does not take.
fn ends_line(unit: u16) -> bool {
    matches!(unit, 0x0a | 0x0d | 0x2028 | 0x2029)
}

enum Part {
    /// One key or more.
    Deep,
    /// One key: the texts between its `*`, letters of either case alike.
    Glob(Vec<Vec<u16>>),
    /// One key, in lower case.
    Key(String),
}

impl Part {
    fn takes(&self, obj: &Obj) -> bool {
        match self {
            Part::Deep => true,
            Part::Key(lower) => *lower == obj.lower,
            Part::Glob(texts) => matches_texts(texts, &folded(&obj.key)),
        }
    }
}

/// `^a.*b$` of the texts around each `*`: every place reached is kept, as a `*` ends at a line's end.
fn matches_texts(texts: &[Vec<u16>], key: &[u16]) -> bool {
    let mut reached = vec![false; key.len() + 1];
    reached[0] = true;
    for (i, text) in texts.iter().enumerate() {
        if i > 0 {
            for at in 0..key.len() {
                if reached[at] && !ends_line(key[at]) {
                    reached[at + 1] = true;
                }
            }
        }
        let mut after = vec![false; key.len() + 1];
        for at in 0..=key.len() {
            if reached[at] && key[at..].starts_with(text) {
                after[at + text.len()] = true;
            }
        }
        reached = after;
    }
    reached[key.len()]
}

/// A path as what it matches.
pub(super) struct Way(Vec<Part>);

impl Way {
    pub(super) fn new(path: &[Segment]) -> Way {
        let part = |segment: &Segment| {
            if is_deep(segment) {
                Part::Deep
            } else if is_glob(segment) {
                Part::Glob(segment.text.split('*').map(folded).collect())
            } else {
                Part::Key(js::lower(&segment.text))
            }
        };
        Way(path.iter().map(part).collect())
    }

    /// Whether keys, the way down from a container, match: the places reached after each part.
    pub(super) fn matches(&self, objs: &[Obj], keys: &[usize]) -> bool {
        if self.0.len() > keys.len() {
            return false;
        }
        let mut reached = vec![false; keys.len() + 1];
        reached[0] = true;
        for part in &self.0 {
            let mut after = vec![false; keys.len() + 1];
            let mut any = false;
            for at in 0..keys.len() {
                if matches!(part, Part::Deep) {
                    after[at + 1] = after[at] || reached[at];
                } else {
                    after[at + 1] = reached[at] && part.takes(&objs[keys[at]]);
                }
                any |= after[at + 1];
            }
            if !any {
                return false;
            }
            reached = after;
        }
        reached[keys.len()]
    }

    /// Whether the box at an end of a connection is one the path names from a container.
    pub(super) fn matches_end(&self, objs: &[Obj], scope: usize, end: usize) -> bool {
        let mut keys = Vec::new();
        let mut at = end;
        while at != scope {
            keys.push(at);
            match objs[at].parent {
                Some(parent) => at = parent,
                None => return false,
            }
        }
        keys.reverse();
        self.matches(objs, &keys)
    }

    /// The boxes under a container that the path matches, in the order they were made; and how many
    /// were looked at.
    pub(super) fn found(&self, objs: &[Obj], scope: usize) -> (Vec<usize>, usize) {
        fn walk(
            way: &Way,
            objs: &[Obj],
            at: usize,
            keys: &mut Vec<usize>,
            found: &mut Vec<usize>,
            seen: &mut usize,
        ) {
            for child in objs[at].children.values() {
                *seen += 1;
                keys.push(*child);
                if way.matches(objs, keys) {
                    found.push(*child);
                }
                walk(way, objs, *child, keys, found, seen);
                keys.pop();
            }
        }
        let (mut found, mut seen) = (Vec::new(), 0);
        walk(self, objs, scope, &mut Vec::new(), &mut found, &mut seen);
        found.sort_by_key(|obj| objs[*obj].seq);
        (found, seen)
    }
}
