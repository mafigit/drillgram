//! Custom icon sets (#104): `packages/model/src/diagram/customIcons.ts` and the checker of the
//! narrow form of `svgIcon.ts`, which the server's `internal/icons` checks alike. All three play
//! `apps/server/internal/icons/testdata/svg.json`.

use std::borrow::Cow;

use serde_json::Value;

use crate::js;
use crate::model::{CustomIconSet, Record, Workspace};

pub const MAX_ICON_SVG: usize = 32 * 1024;
pub const MAX_ICONS_EVENT: usize = 256 * 1024;
pub const MAX_WORKSPACE_ICONS: usize = 2 * 1024 * 1024;
pub const BUILT_IN_ICON_SETS: [&str; 7] = [
    "brands",
    "community",
    "aws",
    "azure",
    "gcp",
    "k8s",
    "cloudflare",
];
const MAX_PREFIX: usize = 40;
pub(crate) const MAX_NAME: usize = 80;
const MAX_WORDS: usize = 120;
pub(crate) const NS: &str = "http://www.w3.org/2000/svg";
const ROOT: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\"";

const ELEMENTS: [&str; 17] = [
    "svg",
    "g",
    "defs",
    "symbol",
    "use",
    "path",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "rect",
    "linearGradient",
    "radialGradient",
    "stop",
    "clipPath",
    "mask",
];
/// The attributes an icon may have, SVG's presentation attributes first.
const ATTRIBUTES: &[&str] = &[
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-opacity",
    "opacity",
    "clip-path",
    "clip-rule",
    "mask",
    "color",
    "display",
    "visibility",
    "stop-color",
    "stop-opacity",
    "vector-effect",
    "shape-rendering",
    "paint-order",
    "overflow",
    "viewBox",
    "preserveAspectRatio",
    "width",
    "height",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "fx",
    "fy",
    "fr",
    "d",
    "points",
    "pathLength",
    "transform",
    "id",
    "href",
    "offset",
    "gradientUnits",
    "gradientTransform",
    "spreadMethod",
    "clipPathUnits",
    "maskUnits",
    "maskContentUnits",
];

/// How many of `ATTRIBUTES` are presentation attributes: what a style may say, as one of its own.
const PRESENTATION: usize = 24;

pub(crate) fn is_element(name: &str) -> bool {
    ELEMENTS.contains(&name)
}

pub(crate) fn is_icon_attribute(name: &str) -> bool {
    ATTRIBUTES.contains(&name)
}

pub(crate) fn is_presentation(name: &str) -> bool {
    ATTRIBUTES[..PRESENTATION].contains(&name)
}

/// A part of an icon's name, and a set's prefix: /^[a-z0-9][a-z0-9-]*$/.
pub fn is_icon_part(text: &str) -> bool {
    let mut chars = text.chars();
    matches!(chars.next(), Some('a'..='z' | '0'..='9'))
        && chars.all(|c| matches!(c, 'a'..='z' | '0'..='9' | '-'))
}

/// Printable ASCII without `"`, `&`, `<`, `>` and `\`.
fn is_plain(value: &str) -> bool {
    value.bytes().all(
        |b| matches!(b, 0x20 | 0x21 | 0x23..=0x25 | 0x27..=0x3B | 0x3D | 0x3F..=0x5B | 0x5D..=0x7E),
    )
}

/// An id of the icon after `#`: /^[A-Za-z_][\w.-]*$/ for what follows the `#`.
fn local_id_body(text: &str) -> usize {
    let b = text.as_bytes();
    if b.is_empty() || !(b[0].is_ascii_alphabetic() || b[0] == b'_') {
        return 0;
    }
    1 + b[1..]
        .iter()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'-'))
        .count()
}

/// Whether a value of an attribute may stand in an icon: plain, and pointing at nothing outside it.
pub(crate) fn fine_value(name: &str, value: &str) -> bool {
    if !is_plain(value) {
        return false;
    }
    if name == "href" {
        return value
            .strip_prefix('#')
            .is_some_and(|rest| local_id_body(rest) == rest.len() && !rest.is_empty());
    }
    // value.replace(/url\(#[A-Za-z_][\w.-]*\)/g, '') holds no /url\(/i.
    let mut left = String::new();
    let mut rest = value;
    while let Some(at) = rest.find("url(#") {
        let after = &rest[at + 5..];
        let n = local_id_body(after);
        if n > 0 && after.as_bytes().get(n) == Some(&b')') {
            left.push_str(&rest[..at]);
            rest = &after[n + 1..];
        } else {
            left.push_str(&rest[..at + 5]);
            rest = after;
        }
    }
    left.push_str(rest);
    !left.to_ascii_lowercase().contains("url(")
}

/// A tag as `tag` reads it: (length, end, name, attributes, closed).
type Tag<'a> = (usize, bool, &'a str, Vec<(&'a str, &'a str)>, bool);

/// One tag at the start of `text`: /^<(\/?)([A-Za-z]+)((?: [A-Za-z][A-Za-z0-9-]*="[^"]*")*)(\/?)>/.
fn tag(text: &str) -> Option<Tag<'_>> {
    let b = text.as_bytes();
    let mut at = 1;
    if b.first() != Some(&b'<') {
        return None;
    }
    let end = b.get(at) == Some(&b'/');
    if end {
        at += 1;
    }
    let name_start = at;
    while b.get(at).is_some_and(u8::is_ascii_alphabetic) {
        at += 1;
    }
    if at == name_start {
        return None;
    }
    let name = &text[name_start..at];
    let mut attributes = Vec::new();
    // Each attribute: ` key="value"`; the regular expression backtracks only on what follows.
    loop {
        if b.get(at) != Some(&b' ') {
            break;
        }
        let key_start = at + 1;
        let mut k = key_start;
        if !b.get(k).is_some_and(u8::is_ascii_alphabetic) {
            break;
        }
        k += 1;
        while b
            .get(k)
            .is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'-')
        {
            k += 1;
        }
        if b.get(k) != Some(&b'=') || b.get(k + 1) != Some(&b'"') {
            break;
        }
        let value_start = k + 2;
        let Some(close) = text[value_start..].find('"') else {
            break;
        };
        attributes.push((&text[key_start..k], &text[value_start..value_start + close]));
        at = value_start + close + 1;
    }
    let closed = b.get(at) == Some(&b'/');
    if closed {
        at += 1;
    }
    if b.get(at) != Some(&b'>') {
        return None;
    }
    Some((at + 1, end, name, attributes, closed))
}

/// Whether a text is an icon in the narrow form, at most `MAX_ICON_SVG`.
pub fn is_sanitised_svg(text: &str) -> bool {
    if js::length(text) > MAX_ICON_SVG || !text.starts_with(ROOT) {
        return false;
    }
    let mut open: Vec<&str> = Vec::new();
    let mut at = 0;
    while at < text.len() {
        let Some((length, end, name, attributes, closed)) = tag(&text[at..]) else {
            return false;
        };
        let first = at == 0;
        at += length;
        if end {
            if !attributes.is_empty() || closed || open.pop() != Some(name) {
                return false;
            }
            if open.is_empty() {
                return at == text.len();
            }
            continue;
        }
        if if first {
            name != "svg"
        } else {
            name == "svg" || !ELEMENTS.contains(&name)
        } {
            return false;
        }
        let mut seen: Vec<&str> = Vec::new();
        for (key, value) in attributes {
            if seen.contains(&key) {
                return false;
            }
            seen.push(key);
            let fine = if key == "xmlns" {
                first && value == NS
            } else {
                ATTRIBUTES.contains(&key) && fine_value(key, value)
            };
            if !fine {
                return false;
            }
        }
        if first && (closed || !seen.contains(&"viewBox")) {
            return false;
        }
        if !closed {
            open.push(name);
        }
    }
    false
}

/// What a set is, without its icons, as an event brings it.
struct Details {
    prefix: String,
    name: String,
    licence: String,
    author: Option<String>,
}

/// Why a set's details cannot stand, in a sentence; none when they can (`iconSetDetailsProblem`).
pub(crate) fn details_problem(details: &Value) -> Option<String> {
    let unsaid = || Some("The icon set is not said in full.".to_string());
    let (Some(Value::String(prefix)), Some(Value::String(name)), Some(Value::String(licence))) = (
        details.get("prefix"),
        details.get("name"),
        details.get("licence"),
    ) else {
        return unsaid();
    };
    let author = match details.get("author") {
        None => "",
        Some(Value::String(a)) => a.as_str(),
        Some(_) => return unsaid(),
    };
    if !is_icon_part(prefix) || js::length(prefix) > MAX_PREFIX {
        return Some(format!(
            "\"{prefix}\" is no prefix of an icon set: lower-case letters, digits and hyphens."
        ));
    }
    if BUILT_IN_ICON_SETS.contains(&prefix.as_str()) {
        return Some(format!(
            "The prefix \"{prefix}\" is that of one of the app's own sets."
        ));
    }
    let called = js::trim(name);
    if called.is_empty() {
        return Some("An icon set needs a name.".into());
    }
    let words = [name.as_str(), licence, author];
    if words.iter().any(|said| js::length(said) > MAX_WORDS) {
        return Some(format!(
            "What the set \"{called}\" says of itself is too long."
        ));
    }
    None
}

/// The details as the workspace keeps them: trimmed, the author only where there is one.
fn tidy_details(details: &Value) -> Details {
    let text = |field: &str| details.get(field).and_then(Value::as_str).unwrap_or("");
    let author = js::trim(text("author"));
    Details {
        prefix: text("prefix").to_string(),
        name: js::trim(text("name")).to_string(),
        licence: js::trim(text("licence")).to_string(),
        author: (!author.is_empty()).then(|| author.to_string()),
    }
}

fn size_of<'a>(icons: impl Iterator<Item = &'a String>) -> usize {
    icons.map(|svg| js::length(svg)).sum()
}

fn held_size(ws: &Workspace) -> usize {
    ws.icon_sets
        .iter()
        .flatten()
        .map(|set| size_of(set.icons.values()))
        .sum()
}

/// A set in words, for a refusal: "Acme symbols, Own work, by Acme Ltd".
fn set_in_words(set: &CustomIconSet) -> String {
    let licence = if set.licence.is_empty() {
        "no licence said"
    } else {
        &set.licence
    };
    match set.author.as_deref().filter(|author| !author.is_empty()) {
        Some(author) => format!("{}, {licence}, by {author}", set.name),
        None => format!("{}, {licence}", set.name),
    }
}

/// Why these icons cannot come into the workspace, in a sentence (`iconsImportProblem`): the
/// reducer refuses what an error card would say.
pub(crate) fn import_problem(ws: &Workspace, details: &Value, icons: &Value) -> Option<String> {
    if let Some(problem) = details_problem(details) {
        return Some(problem);
    }
    let Value::Object(icons) = icons else {
        return Some("The icons are not said in full.".into());
    };
    let set = tidy_details(details);
    let prefix = &set.prefix;
    let mut pictures = Vec::new();
    for (name, svg) in icons {
        if !is_icon_part(name) || js::length(name) > MAX_NAME {
            return Some(format!(
                "\"{name}\" is no name of an icon: lower-case letters, digits and hyphens."
            ));
        }
        let Some(svg) = svg.as_str().filter(|svg| is_sanitised_svg(svg)) else {
            return Some(format!("The icon {prefix}:{name} is no cleaned SVG."));
        };
        pictures.push((name, svg));
    }
    let sets = ws.icon_sets.iter().flatten();
    let held = sets.clone().find(|s| s.prefix == *prefix);
    if let Some(held) = held {
        if held.name != set.name || held.licence != set.licence || held.author != set.author {
            return Some(format!(
                "The workspace holds another set with the prefix \"{prefix}\": {}.",
                set_in_words(held)
            ));
        }
        let other = |(name, svg): &&(&String, &str)| {
            held.icons
                .get(*name)
                .is_some_and(|had| had.as_str() != *svg)
        };
        if let Some((name, _)) = pictures.iter().find(other) {
            return Some(format!(
                "The workspace holds another picture under the name {prefix}:{name}."
            ));
        }
    }
    let size = |pictures: &mut dyn Iterator<Item = &(&String, &str)>| -> usize {
        pictures.map(|(_, svg)| js::length(svg)).sum()
    };
    if size(&mut pictures.iter()) > MAX_ICONS_EVENT {
        return Some("These icons are larger than 256 KB together: bring fewer at a time.".into());
    }
    let new = |(name, _): &&(&String, &str)| held.is_none_or(|h| !h.icons.contains_key(*name));
    if held_size(ws) + size(&mut pictures.iter().filter(new)) > MAX_WORKSPACE_ICONS {
        return Some("The icons of the workspace would be larger than 2 MB together.".into());
    }
    None
}

/// The workspace with these icons of a set in it (`iconsImported`).
pub fn import_icons<'a>(ws: &'a Workspace, details: &Value, icons: &Value) -> Cow<'a, Workspace> {
    if import_problem(ws, details, icons).is_some() {
        return Cow::Borrowed(ws);
    }
    let set = tidy_details(details);
    let icons = icons.as_object().expect("checked above");
    let held = ws
        .icon_sets
        .iter()
        .flatten()
        .position(|s| s.prefix == set.prefix);
    let had: Option<&Record<String>> = held.map(|h| &ws.icon_sets.as_ref().unwrap()[h].icons);
    let brought: Vec<(String, String)> = icons
        .iter()
        .filter(|(name, _)| had.is_none_or(|h| !h.contains_key(*name)))
        .map(|(name, svg)| (name.clone(), svg.as_str().unwrap().to_string()))
        .collect();
    if brought.is_empty() {
        return Cow::Borrowed(ws);
    }
    let mut all: Record<String> = had.cloned().unwrap_or_default();
    all.extend(brought);
    let changed = CustomIconSet {
        prefix: set.prefix,
        name: set.name,
        licence: set.licence,
        author: set.author,
        icons: all,
    };
    let mut out = ws.clone();
    let sets = out.icon_sets.get_or_insert_with(Vec::new);
    match held {
        Some(h) => sets[h] = changed,
        None => sets.push(changed),
    }
    Cow::Owned(out)
}

/// The workspace without a set and its icons (`iconSetRemoved`).
pub fn remove_icon_set<'a>(ws: &'a Workspace, prefix: &str) -> Cow<'a, Workspace> {
    let Some(sets) = ws.icon_sets.as_ref() else {
        return Cow::Borrowed(ws);
    };
    let left: Vec<CustomIconSet> = sets
        .iter()
        .filter(|s| s.prefix != prefix)
        .cloned()
        .collect();
    if left.len() == sets.len() {
        return Cow::Borrowed(ws);
    }
    let mut out = ws.clone();
    out.icon_sets = (!left.is_empty()).then_some(left);
    Cow::Owned(out)
}

/// The custom icons go along with every change that does not bring its own.
pub fn kept_icon_sets<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    if after.icon_sets.is_some() || before.icon_sets.is_none() {
        return after;
    }
    let mut out = after.into_owned();
    out.icon_sets = before.icon_sets.clone();
    Cow::Owned(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The cases the server's checker and the model's play too.
    #[test]
    fn answers_the_shared_cases_alike() {
        let text = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../apps/server/internal/icons/testdata/svg.json"
        ))
        .unwrap();
        let cases: Value = serde_json::from_str(&text).unwrap();
        let mut played = 0;
        for case in cases["cases"].as_array().unwrap() {
            let svg = case["svg"].as_str().unwrap();
            assert_eq!(
                is_sanitised_svg(svg),
                case["ok"].as_bool().unwrap(),
                "{}",
                case["name"]
            );
            played += 1;
        }
        assert!(played > 10);
    }
}
