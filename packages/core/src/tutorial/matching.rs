//! Matching what the learner drew against what a step asks for (`tutorial/match.ts`): by role
//! (kind, the box it stands in) and by loose name, never letter for letter; the words of labels
//! and names that tell a reader nothing; and the patterns the courses look for in a text.

use unicode_normalization::UnicodeNormalization;

use crate::js::lower;
use crate::model::{Connection, ModelObject, Workspace};

/// `SYNONYMS`: words taken for the same in a name, each spelling to the one it stands for.
const SYNONYMS: &[(&str, &str)] = &[
    ("app", "application"),
    ("apps", "applications"),
    ("db", "database"),
    ("dbs", "databases"),
    ("admin", "administrator"),
    ("admins", "administrators"),
    ("svc", "service"),
    ("mgmt", "management"),
    ("msg", "message"),
    ("msgs", "messages"),
];

/// `text.split(/[^a-z0-9]+/).filter((word) => word !== '')`.
fn split(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit()))
        .filter(|word| !word.is_empty())
}

/// `looseName`: a name as it is compared: lower case, without blanks, dashes and marks, a few
/// words in one spelling.
pub(crate) fn loose_name(name: &str) -> String {
    let plain: String = name
        .nfkd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    split(&lower(&plain))
        .map(|word| {
            SYNONYMS
                .iter()
                .find(|(from, _)| *from == word)
                .map_or(word, |(_, to)| *to)
        })
        .collect()
}

/// `sameName`: whether a name is one of several that are right, loosely.
pub(crate) fn same_name(name: &str, wanted: &[impl AsRef<str>]) -> bool {
    let loose = loose_name(name);
    wanted.iter().any(|one| loose_name(one.as_ref()) == loose)
}

/// Where a match wants its box to stand.
#[derive(Clone, Debug)]
pub(crate) enum Place {
    /// In no box: on the Overview.
    Top,
    In(Box<ObjectMatch>),
}

/// `ObjectMatch`: a box by its role. Everything said must hold; nothing said, any box.
#[derive(Clone, Debug, Default)]
pub(crate) struct ObjectMatch {
    pub kind: Option<String>,
    /// The names that are right, loosely.
    pub names: Option<Vec<String>>,
    pub parent: Option<Place>,
}

impl ObjectMatch {
    pub(crate) fn kind(kind: &str) -> ObjectMatch {
        ObjectMatch {
            kind: Some(kind.to_string()),
            ..ObjectMatch::default()
        }
    }

    pub(crate) fn named(mut self, names: &[impl AsRef<str>]) -> ObjectMatch {
        self.names = Some(names.iter().map(|n| n.as_ref().to_string()).collect());
        self
    }

    pub(crate) fn top(mut self) -> ObjectMatch {
        self.parent = Some(Place::Top);
        self
    }

    /// The name it is called by: the first that is right.
    pub(crate) fn name(&self) -> Option<&str> {
        self.names.as_ref()?.first().map(String::as_str)
    }

    /// `matchesObject`.
    pub(crate) fn takes(&self, ws: &Workspace, object: &ModelObject) -> bool {
        if self.kind.as_ref().is_some_and(|kind| *kind != object.kind)
            || self
                .names
                .as_ref()
                .is_some_and(|names| !same_name(&object.name, names))
        {
            return false;
        }
        match &self.parent {
            None => true,
            Some(Place::Top) => object.parent.is_none(),
            Some(Place::In(wanted)) => object
                .parent
                .as_deref()
                .and_then(|id| crate::boxes::object(ws, id))
                .is_some_and(|parent| wanted.takes(ws, parent)),
        }
    }
}

/// `findObjects`: the boxes a match describes, in the model's order.
pub(crate) fn find_objects<'w>(ws: &'w Workspace, wanted: &ObjectMatch) -> Vec<&'w ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|object| wanted.takes(ws, object)).collect()
}

/// `findObject`: the first box a match describes.
pub(crate) fn find_object<'w>(ws: &'w Workspace, wanted: &ObjectMatch) -> Option<&'w ModelObject> {
    ws.model
        .objects
        .iter()
        .map(|o| &**o)
        .find(|object| wanted.takes(ws, object))
}

/// `findConnection`: the first connection between the boxes two matches describe.
pub(crate) fn find_connection<'w>(
    ws: &'w Workspace,
    from: &ObjectMatch,
    to: &ObjectMatch,
) -> Option<&'w Connection> {
    // Two boxes of one id: the reference's map has the last.
    let end = |id: &str, wanted: &ObjectMatch| {
        let object = ws.model.objects.iter().map(|o| &**o).rfind(|o| o.id == id);
        object.is_some_and(|object| wanted.takes(ws, object))
    };
    ws.model
        .connections
        .iter()
        .map(|c| &**c)
        .find(|c| end(&c.from, from) && end(&c.to, to))
}

/// `PREPOSITIONS`: words a label of a relationship may end in.
const PREPOSITIONS: &[&str] = &[
    "about", "across", "at", "by", "for", "from", "in", "into", "of", "on", "onto", "over",
    "through", "to", "using", "via", "with",
];

/// `endsInPreposition`: whether a label reads on to the box it points at.
pub(crate) fn ends_in_preposition(label: &str) -> bool {
    split(&lower(label))
        .last()
        .is_some_and(|last| PREPOSITIONS.contains(&last))
}

/// `VAGUE_LABELS`: labels that say a line is there, not what it is for.
const VAGUE_LABELS: &[&str] = &[
    "uses",
    "use",
    "calls",
    "talks to",
    "connects to",
    "connected to",
    "interacts with",
    "communicates with",
    "depends on",
    "sends",
    "gets",
    "reads",
    "writes",
    "data",
    "request",
    "requests",
    "link",
    "relationship",
    "api",
    "http",
    "https",
];

/// `isVagueLabel`: whether a label tells the reader nothing of what the line is for.
pub(crate) fn is_vague_label(label: &str) -> bool {
    let said = split(&lower(label)).collect::<Vec<_>>().join(" ");
    VAGUE_LABELS.contains(&said.as_str())
}

/// `GENERIC_NAMES`: names that say what a box is made of, not what it does.
const GENERIC_NAMES: &[&str] = &[
    "system",
    "service",
    "services",
    "application",
    "app",
    "database",
    "db",
    "server",
    "backend",
    "frontend",
    "front end",
    "back end",
    "api",
    "ui",
    "web",
    "website",
    "component",
    "container",
    "module",
    "box",
    "thing",
    "data",
    "storage",
    "client",
];

/// `isGenericName`: "System", "The App", "Database".
pub(crate) fn is_generic_name(name: &str) -> bool {
    let said = split(&lower(name))
        .enumerate()
        .filter(|(i, word)| *i > 0 || !["the", "a", "an", "our"].contains(word))
        .map(|(_, word)| word)
        .collect::<Vec<_>>()
        .join(" ");
    GENERIC_NAMES.contains(&said.as_str())
}

/// Whether a text holds one of these patterns, whatever its case: what the reference asks of a
/// regular expression, `/load ?balanc|\bk8s\b/i`. A pattern is the letters themselves; a `?` lets
/// the one before it be missing, `<` and `>` stand for a word's edge (`\b`).
pub(crate) fn holds(text: &str, patterns: &[&str]) -> bool {
    let text = text.as_bytes();
    patterns
        .iter()
        .any(|one| (0..=text.len()).any(|at| here(text, at, one.as_bytes())))
}

/// Whether a pattern matches where a text stands.
fn here(text: &[u8], at: usize, pattern: &[u8]) -> bool {
    let word = |i: Option<usize>| {
        i.and_then(|i| text.get(i))
            .is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'_')
    };
    match pattern {
        [] => true,
        [b'<' | b'>', rest @ ..] => {
            word(at.checked_sub(1)) != word(Some(at)) && here(text, at, rest)
        }
        [letter, b'?', rest @ ..] => {
            let there = text.get(at).is_some_and(|c| c.eq_ignore_ascii_case(letter));
            (there && here(text, at + 1, rest)) || here(text, at, rest)
        }
        [letter, rest @ ..] => {
            text.get(at).is_some_and(|c| c.eq_ignore_ascii_case(letter)) && here(text, at + 1, rest)
        }
    }
}

/// Where a text has a version with a minor part (`/\d+\.\d+/`).
pub(crate) fn has_minor_version(text: &str) -> bool {
    text.as_bytes()
        .windows(3)
        .any(|w| w[0].is_ascii_digit() && w[1] == b'.' && w[2].is_ascii_digit())
}

/// `text.replace(/(\d+)(?:\.\d+)+/g, '$1')`: each version cut to its major part.
pub(crate) fn major_versions(text: &str) -> String {
    let bytes = text.as_bytes();
    let digit = |i: usize| bytes.get(i).is_some_and(u8::is_ascii_digit);
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    while at < bytes.len() {
        let start = at;
        if digit(at) {
            while digit(at) {
                at += 1;
            }
            out.push_str(&text[start..at]);
            while bytes.get(at) == Some(&b'.') && digit(at + 1) {
                at += 1;
                while digit(at) {
                    at += 1;
                }
            }
        } else {
            at += 1;
            while !text.is_char_boundary(at) {
                at += 1;
            }
            out.push_str(&text[start..at]);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_compared_loosely() {
        assert!(same_name("ride-platform", &["Ride Platform"]));
        assert!(same_name("The Ops App", &["the ops application"]));
        assert!(same_name("Zürich DB", &["zurich database"]));
        assert!(!same_name("Ride Platforms", &["Ride Platform"]));
        let short = "app apps db dbs admin admins svc mgmt msg msgs";
        let long = "application applications database databases administrator administrators service management message messages";
        assert!(same_name(short, &[long]));
    }

    #[test]
    fn vague_labels_and_generic_names_tell_nothing() {
        assert!(is_vague_label(" Talks  to… "));
        assert!(!is_vague_label("Talks to riders through"));
        assert!(!is_vague_label(""));
        assert!(is_generic_name("Our Backend"));
        assert!(!is_generic_name("Our"));
        assert!(!is_generic_name("Ride API"));
        assert!(ends_in_preposition("Rides with."));
        assert!(!ends_in_preposition("with riders"));
    }

    #[test]
    fn patterns_hold_as_the_regular_expressions_do() {
        assert!(holds("A LoadBalancer", &["load ?balanc"]));
        assert!(holds("load balancing", &["load ?balanc"]));
        assert!(!holds("load  balancer", &["load ?balanc"]));
        assert!(holds("the Pods.", &["<pods?>"]));
        assert!(holds("one pod", &["<pods?>"]));
        assert!(!holds("podsy", &["<pods?>"]));
        assert!(!holds("tripod", &["<pods?>"]));
        assert!(holds("pubsub", &["pub/?sub"]));
        // A letter beyond ASCII is no letter of a word, nor another case of one within it.
        assert!(holds("üpod", &["<pods?>"]));
        assert!(!holds("\u{212a}8s", &["<k8s>"]));
    }

    #[test]
    fn versions_are_cut_to_their_major_part() {
        assert_eq!(
            major_versions("Java 17.0.9, Spring Boot 3.2.1é."),
            "Java 17, Spring Boot 3é."
        );
        assert_eq!(major_versions("v1. 2.x"), "v1. 2.x");
        assert!(has_minor_version("16.2"));
        assert!(!has_minor_version("16. 2"));
    }
}
