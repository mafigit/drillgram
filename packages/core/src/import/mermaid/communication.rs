//! A communication diagram as the export writes it (`uml/mermaidCommunication.ts`, #44): a
//! flowchart whose comments keep what it cannot draw: `%% UML interaction {…}`, the interaction
//! beyond its lines, and after a box `%% UML <id> {…}`, its kind and its UML data.

use serde_json::{Map, Value};

use super::{Made, checked, flowchart};
use crate::boxes::ELEMENT_KINDS;
use crate::import::outline::{self, Link};
use crate::import::pattern::pattern;
use crate::import::{Stop, js_string, parse_json};
use crate::js::trim;
use crate::quick::{HashMap, HashSet};
use crate::uml_data::tidy_uml_element;

/// The text of a comment of a line, `/^\s*%%(.*)$/`.
fn comment(line: &str) -> Option<&str> {
    let rest = crate::js::trim(line);
    if !rest.starts_with("%%") {
        return None;
    }
    pattern!(r"^\s*%%(.*)$").exec(line).map(|found| found.or(1))
}

/// Whether a line keeps an interaction in a comment.
pub(super) fn has_outline(text: &str) -> bool {
    text.split('\n')
        .any(|line| comment(line).and_then(outline::of_comment).is_some())
}

/// The box as the reference has it with what its comment keeps: `kind` in its place, `uml` where it
/// is or at the end.
fn kept_box(
    element: &mut Map<String, Value>,
    kept: &Map<String, Value>,
    line: usize,
) -> Result<(), Stop> {
    let id = element
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    if let Some(kind) = kept.get("kind") {
        if !kind
            .as_str()
            .is_some_and(|kind| ELEMENT_KINDS.contains(&kind))
        {
            return Err(Stop::at(
                format!("Unknown kind of {id}: {}", js_string(Some(kind))),
                line,
            ));
        }
        element.insert("kind".into(), kind.clone());
    }
    if let Some(uml) = kept.get("uml") {
        let Some(uml) = tidy_uml_element(Some(uml)) else {
            return Err(Stop::at(format!("Not the UML of {id}"), line));
        };
        element.insert("uml".into(), uml);
    }
    Ok(())
}

/// `mermaidCommunicationFormat.parse`; it leaves nothing out that it would say.
pub(super) fn read(text: &str) -> Result<Made, Stop> {
    let (mut diagram, _) = flowchart::read(text)?;
    let mut outline: Option<(&str, usize)> = None;
    let mut title: Option<&str> = None;
    let mut kept: HashMap<&str, (Map<String, Value>, usize)> = HashMap::default();
    let mut links: Vec<Link> = Vec::new();
    for (index, raw) in text.split('\n').enumerate() {
        let line = index + 1;
        if let Some(comment) = comment(raw) {
            if let Some(json) = outline::of_comment(comment) {
                outline = Some((json, line));
            } else if let Some(found) = pattern!(r"^\s*UML\s+(\S+)\s+(\{.*\})\s*$").exec(comment) {
                let Some(Value::Object(said)) = parse_json(found.or(2)) else {
                    return Err(Stop::at(
                        format!("Not what a box keeps: {}", found.or(2)),
                        line,
                    ));
                };
                kept.insert(found.or(1), (said, line));
            }
            continue;
        }
        if let Some(accessible) = pattern!(r"^\s*accTitle\s*:\s*(.*)$").exec(raw) {
            title = Some(trim(accessible.or(1)));
        }
        if let Some(found) = pattern!(
            r#"^\s*([A-Za-z0-9_][\w.-]*)\s*-->\|"([^"]*)"\|\s*([A-Za-z0-9_][\w.-]*)\s*;?\s*$"#
        )
        .exec(raw)
        {
            links.push(Link {
                from: found.or(1).to_owned(),
                to: found.or(3).to_owned(),
                rows: pattern!(r"<br\s*\/?>", "i")
                    .split(found.or(2))
                    .into_iter()
                    .map(str::to_owned)
                    .collect(),
            });
        }
    }
    let Some((json, line)) = outline else {
        return Ok((diagram, Vec::new()));
    };
    let mut ids: HashSet<String> = HashSet::default();
    for element in diagram["elements"]
        .as_array_mut()
        .into_iter()
        .flatten()
        .filter_map(Value::as_object_mut)
    {
        let id = element
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        if let Some((said, line)) = kept.get(id.as_str()) {
            kept_box(element, said, *line)?;
        }
        ids.insert(id);
    }
    let boxes: HashSet<&str> = ids.iter().map(String::as_str).collect();
    let interaction = outline::interaction(json, &links, &boxes, line)?;
    if let Some(title) = title.filter(|title| !title.is_empty()) {
        diagram["title"] = title.into();
    }
    diagram["notation"] = "umlCommunication".into();
    diagram["interaction"] = interaction;
    checked(diagram, Vec::new())
}
