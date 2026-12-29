//! `diagram/d2.ts` of the model: a view as D2, every box with its kind and technology in brackets, coloured as
//! C4's own examples are; a UML class as D2's class (`boxes.rs`), what D2 does not draw of UML in comments.
//! `sequence.rs` writes what D2 has a sequence diagram for.

mod boxes;
mod frames;
mod lines;
pub(super) mod sequence;

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::words::{id, is, list, metaclass, text};
use super::{checked, no_timing};
use crate::js::{lower, stringify};
use crate::session::Fault;
use boxes::DRAWN_ONLY;
use frames::Frames;

/// The key of the title: not an element id, which has no hyphen.
const TITLE_KEY: &str = "diagram-title";
/// The dash of a line dashed for what it is in UML, and of a dashed one.
const DASHED: u8 = 5;

/// A D2 double-quoted string.
fn quote(text: &str) -> String {
    let said = text.replace('\\', "\\\\").replace('"', "\\\"");
    let said = said.replace("\r\n", "\\n").replace('\n', "\\n");
    format!("\"{}\"", said.replace('\t', "\\t"))
}

/// `KIND_WORDS`.
fn kind_words(of: &Value) -> &'static str {
    match text(of, "kind").unwrap_or_default() {
        "person" => "Person",
        "softwareSystem" => "Software System",
        "container" => "Container",
        "component" => "Component",
        "code" => "Code",
        "infrastructureNode" => "Infrastructure Node",
        "deploymentNode" => "Deployment Node",
        _ => "Box",
    }
}

/// `BRACKETED`: a label its reader would take for a technology.
fn is_bracketed(label: &str) -> bool {
    label.len() > 1 && label.starts_with('[') && label.ends_with(']')
}

fn refused<T>(words: String) -> Result<T, Fault> {
    Err(Fault::Refused(words))
}

/// What D2 cannot write of a diagram.
fn writable(diagram: &Value) -> Result<(), Fault> {
    checked(diagram)?;
    no_timing(diagram, "D2")?;
    if text(diagram, "level") == Some("deployment") {
        let words = "D2 writes the cards of a deployment view, not C4's nested deployment diagram";
        return refused(words.into());
    }
    let frames = ["boundary", "enclosing"].map(|key| diagram.get(key));
    let elements = list(diagram, "elements");
    // D2 keys are the same in upper and lower case.
    let mut keys = HashSet::new();
    for id in elements.iter().chain(frames.into_iter().flatten()).map(id) {
        if !keys.insert(lower(id)) {
            return refused(format!("D2 cannot tell {id} from another id in other case"));
        }
    }
    let unbroken = |of: &Value, key: &str, what: &dyn Fn() -> String| match text(of, key) {
        Some(said) if said.contains(['\r', '\n']) => {
            refused(format!("D2 cannot write a line break in {}", what()))
        }
        _ => Ok(()),
    };
    for e in elements {
        unbroken(e, "name", &|| format!("the name of {}", id(e)))?;
        unbroken(e, "technology", &|| format!("the technology of {}", id(e)))?;
    }
    let called = ["the boundary", "the boundary around"];
    for (frame, called) in frames.into_iter().zip(called) {
        if let Some(frame) = frame {
            unbroken(frame, "name", &|| format!("the name of {called}"))?;
        }
    }
    for r in list(diagram, "relationships") {
        let [from, to] = ["from", "to"].map(|end| text(r, end).unwrap_or_default());
        let what = || format!("the relationship {from} -> {to}");
        unbroken(r, "label", &what)?;
        unbroken(r, "technology", &what)?;
        let plain = r.get("uml").is_none() && r.get("technology").is_none();
        if plain && text(r, "label").is_some_and(is_bracketed) {
            return refused(format!(
                "D2 cannot write a label in brackets without a technology: {}",
                what()
            ));
        }
    }
    Ok(())
}

/// Whether a line is an assembly connector, drawn through its ball and socket.
fn is_assembly(relationship: &Value) -> bool {
    metaclass(relationship) == Some("Connector")
        && text(&relationship["uml"], "kind") == Some("assembly")
}

/// `drawnBack`: by each line's place, whether it is an assembly to write from its target to its source, as the
/// target already leads to the source along the lines as D2's layouts take them.
fn drawn_back(diagram: &Value) -> Vec<bool> {
    fn leads<'v>(next: &HashMap<&'v str, Vec<&'v str>>, from: &'v str, to: &str) -> bool {
        let mut seen = HashSet::new();
        let mut ahead = vec![from];
        while let Some(at) = ahead.pop() {
            if at == to {
                return true;
            }
            if seen.insert(at) {
                ahead.extend(next.get(at).into_iter().flatten());
            }
        }
        false
    }
    let mut next: HashMap<&str, Vec<&str>> = HashMap::new();
    let relationships = list(diagram, "relationships");
    let ends = |r| ["from", "to"].map(|end| text(r, end).unwrap_or_default());
    for r in relationships.iter().filter(|r| !is_assembly(r)) {
        let [from, to] = ends(r);
        let (ahead, behind) = match r.get("messages").and_then(Value::as_array) {
            Some(messages) => (
                messages.iter().any(|m| !is(m, "back")),
                messages.iter().any(|m| is(m, "back")),
            ),
            None => (true, r.get("uml").is_some_and(lines::runs_back)),
        };
        if ahead {
            next.entry(from).or_default().push(to);
        }
        if behind {
            next.entry(to).or_default().push(from);
        }
    }
    for (note, on) in stuck(diagram) {
        next.entry(id(note)).or_default().push(on);
    }
    let turned = relationships.iter().map(|r| {
        let [from, to] = ends(r);
        let round = is_assembly(r) && leads(&next, to, from) && !leads(&next, from, to);
        if is_assembly(r) {
            let (from, to) = if round { (to, from) } else { (from, to) };
            next.entry(from).or_default().push(to);
        }
        round
    });
    turned.collect()
}

/// The sticky notes stuck on a box, and that box.
fn stuck(diagram: &Value) -> impl Iterator<Item = (&Value, &str)> {
    let notes = list(diagram, "elements").iter();
    let notes = notes.filter(|e| text(e, "shape") == Some("stickyNote"));
    notes.filter_map(|note| Some((note, text(note, "attachedTo")?)))
}

/// `d2Format.serialize`.
pub(super) fn write(diagram: &Value) -> Result<String, Fault> {
    writable(diagram)?;
    let (elements, relationships) = (list(diagram, "elements"), list(diagram, "relationships"));
    let turned = drawn_back(diagram);
    // An assembly's ball and socket stands beside its source.
    let mut joints: HashMap<&str, Vec<(String, bool)>> = HashMap::new();
    let through: Vec<Option<String>> = (relationships.iter().zip(&turned))
        .map(|(r, back)| {
            let from = text(r, "from").filter(|_| is_assembly(r))?;
            let own = joints.entry(from).or_default();
            let key = format!("{from}-assembly-{}", own.len() + 1);
            own.push((key.clone(), *back));
            Some(key)
        })
        .collect();
    let level = text(diagram, "level").unwrap_or_default();
    let notation = text(diagram, "notation");
    let mut lines = vec![
        match notation.filter(|notation| *notation != "c4") {
            Some(notation) => format!("# {}", crate::describe::notation_label(notation)),
            None => format!("# C4 {level} diagram"),
        },
        "vars: {".into(),
        format!("  c4-level: {level}"),
    ];
    lines.extend(notation.map(|notation| format!("  notation: {notation}")));
    lines.extend(["}".into(), "direction: right".into()]);
    if let Some(outline) = diagram.get("communication") {
        lines.push(format!("# UML interaction {}", stringify(outline)));
    }
    if let Some(title) = text(diagram, "title") {
        lines.push(format!("{TITLE_KEY}: {} {{", quote(title)));
        lines.push("  shape: text".into());
        lines.push("  near: top-center".into());
        lines.push("  style: {font-size: 24; bold: true}".into());
        lines.push("}".into());
    }
    let frames = Frames::of(diagram);
    frames.write(&joints, &mut lines);
    // A note stuck on a box: a dashed line to it, as UML ties a note.
    for (note, on) in stuck(diagram) {
        let (note, on) = (frames.path(id(note)), frames.path(on));
        lines.push(format!("{note} -- {on}: {{"));
        lines.push(format!("  {DRAWN_ONLY}"));
        lines.push(format!("  style.stroke-dash: {DASHED}"));
        lines.push("}".into());
    }
    for e in elements {
        let Some(uml) = e.get("uml") else { continue };
        let own = frames.path(id(e));
        let mut line = |from: &str, to: &str| {
            lines.push(format!("{from} -- {to}: {{"));
            lines.push(format!("  {DRAWN_ONLY}"));
            lines.push("}".into());
        };
        for at in 0..list(uml, "provided").len() {
            let key = boxes::lollipop_key(id(e), at);
            line(&own, &frames.beside(id(e), &key));
        }
        // A socket's line runs to the box, so that it stands left of it.
        for at in 0..list(uml, "required").len() {
            let key = boxes::socket_key(id(e), at);
            line(&frames.beside(id(e), &key), &own);
        }
    }
    for (at, r) in relationships.iter().enumerate() {
        let [from, to] = ["from", "to"].map(|end| text(r, end).unwrap_or_default());
        let through = through[at].as_ref().map(|key| frames.beside(from, key));
        let ends = [frames.path(from), frames.path(to)];
        lines::write(r, ends, through.as_deref(), turned[at], &mut lines);
    }
    Ok(lines.join("\n") + "\n")
}
