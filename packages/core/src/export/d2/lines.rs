//! A line of a view as D2 writes it: a UML relationship as a block, what it is in UML in a comment, its marks as
//! arrowheads and an assembly drawn through its ball and socket; a link of a communication diagram as a line each
//! way it carries messages; any other in one line.

use serde_json::{Map, Value};

use super::super::words::{is, list, text, unbroken};
use super::boxes::DRAWN_ONLY;
use super::{DASHED, is_bracketed, quote};
use crate::boxes::LINE_COLOURS;
use crate::display::signs::uml_dashed;
use crate::import::colours::LINE_HEX;
use crate::js::stringify;
use crate::line_labels::uml_line_keyword;
use crate::uml_data::tidy_uml_connection;

const ARROW: &str = "{shape: arrow}";

/// `arrowhead`: what D2 draws at an end of a UML relationship, as the canvas draws it.
fn arrowhead(uml: &Value, side: &str) -> Option<&'static str> {
    let kind = text(uml, "metaclass").unwrap_or_default();
    if side == "target" {
        match kind {
            "Generalization" | "Realization" => {
                return Some("{shape: triangle; style.filled: false}");
            }
            "Extension" => return Some("{shape: triangle; style.filled: true}"),
            // Every line UML writes with a keyword runs into an open arrow.
            "Dependency" | "Transition" | "ControlFlow" | "ObjectFlow" => return Some(ARROW),
            "Include" | "Extend" | "Manifestation" | "Deployment" | "PackageImport"
            | "PackageMerge" | "ProfileApplication" => return Some(ARROW),
            "Connector" if text(uml, "kind") == Some("delegation") => return Some(ARROW),
            _ => {}
        }
    }
    let end = uml.get(side).filter(|_| kind == "Association")?;
    match (text(end, "aggregation"), end.get("navigable")) {
        (Some("composite"), _) => Some("{shape: diamond; style.filled: true}"),
        (Some(_), _) => Some("{shape: diamond; style.filled: false}"),
        (None, Some(Value::Bool(true))) => Some(ARROW),
        (None, Some(Value::Bool(false))) => Some("{shape: cross}"),
        _ => None,
    }
}

/// Whether a relationship has an arrowhead at its source alone: D2's layouts run it both ways.
pub(super) fn runs_back(uml: &Value) -> bool {
    arrowhead(uml, "source").is_some() && arrowhead(uml, "target").is_none()
}

/// What a relationship says: its label, then its technology in brackets, each on a line.
fn label(r: &Value) -> Option<String> {
    let technology = text(r, "technology").map(|technology| format!("[{technology}]"));
    match (text(r, "label"), technology) {
        (Some(label), Some(technology)) => Some(format!("{label}\n{technology}")),
        (label, technology) => label.map(str::to_string).or(technology),
    }
}

fn colour(r: &Value) -> Option<String> {
    let colour = text(r, "colour")?;
    let at = LINE_COLOURS.iter().position(|ours| *ours == colour)?;
    Some(format!("style.stroke: \"{}\"", LINE_HEX[at]))
}

/// The dash of a line's own style, else of what it is in UML.
fn dash(r: &Value) -> Option<String> {
    let dash = match text(r, "line") {
        Some("dotted") => 2,
        Some(_) => DASHED,
        None if uml_dashed(r.get("uml")) => DASHED,
        None => return None,
    };
    Some(format!("style.stroke-dash: {dash}"))
}

fn style(r: &Value) -> Vec<String> {
    let style = [colour(r), dash(r)].into_iter().flatten();
    style.map(|line| format!("  {line}")).collect()
}

/// The comment that names the constraints on a line.
fn constrained_by(r: &Value) -> Option<String> {
    let notes = r.get("constraints")?.as_array()?;
    let notes: Vec<&str> = notes.iter().filter_map(Value::as_str).collect();
    Some(format!("  # UML constrained by {}", notes.join(", ")))
}

/// `drawnOnLine`: what a label draws of UML over the line's own words: an interrupting flow's lightning, its
/// keyword, a flow's guard.
fn drawn(uml: &Value) -> Vec<String> {
    let flow = matches!(text(uml, "metaclass"), Some("ControlFlow" | "ObjectFlow"));
    let lightning = (flow && is(uml, "interrupting")).then(|| "⚡".to_string());
    let guard = text(uml, "guard").filter(|_| flow);
    let guard = guard.map(|guard| format!("[{guard}]"));
    let drawn = [lightning, uml_line_keyword(Some(uml)), guard];
    let drawn = drawn.into_iter().flatten();
    drawn.map(|said| unbroken(&said)).collect()
}

/// Whether the block says a part of a line's UML otherwise than in its JSON comment.
fn is_said(uml: &Value, key: &str) -> bool {
    let kind = text(uml, "metaclass");
    match key {
        "metaclass" | "extensionPoint" => true,
        "trigger" | "guard" | "effect" => kind == Some("Transition"),
        // An association says navigability by an arrow or a cross, aggregation by a diamond: not both.
        "source" | "target" => {
            let (navigable, aggregation) = (&uml[key]["navigable"], &uml[key]["aggregation"]);
            match (navigable.is_null(), aggregation.is_null()) {
                (true, true) => true,
                (navigable, aggregation) => {
                    kind == Some("Association") && (navigable || aggregation)
                }
            }
        }
        _ => false,
    }
}

/// An end's arrowhead under its label: its role over its multiplicity.
fn end(uml: &Value, side: &str) -> Option<String> {
    let of = &uml[side];
    let many = text(of, "multiplicity");
    let said = match text(of, "role") {
        Some(role) => Some(format!("{role}\n{}", many.unwrap_or_default())),
        None => many.map(str::to_string),
    };
    let head = arrowhead(uml, side).map(str::to_string);
    let said: Vec<String> = [said.map(|said| quote(&said)), head]
        .into_iter()
        .flatten()
        .collect();
    (!said.is_empty()).then(|| format!("  {side}-arrowhead: {}", said.join(" ")))
}

/// A line's UML with its ends turned.
fn turned(uml: &Value) -> Value {
    let mut turned = uml.clone();
    if let Some(of) = turned.as_object_mut() {
        let (source, target) = (of.shift_remove("source"), of.shift_remove("target"));
        of.extend(target.map(|end| ("source".to_string(), end)));
        of.extend(source.map(|end| ("target".to_string(), end)));
    }
    turned
}

/// `umlRelationshipBlock`: an assembly as two lines `through` its ball and socket, drawn only, its label on the
/// second, its own line kept but not drawn; `back` written from its target, and saying so.
fn block(
    r: &Value,
    uml: &Value,
    [from, to]: [String; 2],
    through: Option<&str>,
    back: bool,
    lines: &mut Vec<String>,
) {
    let (given, [from, to]) = if back {
        (turned(uml), [to, from])
    } else {
        (uml.clone(), [from, to])
    };
    let uml = tidy_uml_connection(Some(&given)).unwrap_or(given);
    let mut said = drawn(&uml);
    said.extend(label(r));
    let label = if said.is_empty() {
        String::new()
    } else {
        format!("{} ", quote(&said.join("\n")))
    };
    let style = style(r);
    if let Some(through) = through {
        for (from, to, label) in [(from.as_str(), through, ""), (through, &to, &label)] {
            lines.push(format!("{from} -- {to}: {label}{{"));
            lines.push(format!("  {DRAWN_ONLY}"));
            lines.extend(style.iter().cloned());
            lines.push("}".into());
        }
    }
    let heads = ["source", "target"].map(|side| arrowhead(&uml, side).is_some());
    let line = match heads {
        [true, true] => "<->",
        [true, false] => "<-",
        [false, true] => "->",
        [false, false] => "--",
    };
    lines.push(format!("{from} {line} {to}: {label}{{"));
    let point = text(&uml, "extensionPoint").map(|point| format!(", extension point {point}"));
    let kind = text(&uml, "metaclass").unwrap_or_default();
    lines.push(format!("  # UML {kind}{}", point.unwrap_or_default()));
    let parts = uml.as_object().into_iter().flatten();
    let parts = parts.filter(|(key, _)| !is_said(&uml, key));
    let mut parts: Map<_, _> = parts
        .map(|(key, part)| (key.clone(), part.clone()))
        .collect();
    // A label that ends in brackets of its own: `"technology":null` says they are no technology.
    let last = text(r, "label").and_then(|label| label.split('\n').next_back());
    if r.get("technology").is_none() && last.is_some_and(is_bracketed) {
        parts.insert("technology".into(), Value::Null);
    }
    if !parts.is_empty() {
        lines.push(format!("  # UML {}", stringify(&Value::Object(parts))));
    }
    lines.extend(constrained_by(r));
    lines.extend(
        ["source", "target"]
            .iter()
            .filter_map(|side| end(&uml, side)),
    );
    lines.extend(style);
    if through.is_some() {
        lines.push("  style.opacity: 0".into());
    }
    if back {
        lines.push("  # UML drawn back".into());
    }
    lines.push("}".into());
}

/// A relationship between the ways to its ends.
pub(super) fn write(
    r: &Value,
    ends: [String; 2],
    through: Option<&str>,
    back: bool,
    lines: &mut Vec<String>,
) {
    if let Some(uml) = r.get("uml") {
        return block(r, uml, ends, through, back, lines);
    }
    let [from, to] = &ends;
    if r.get("messages").is_some() {
        for (from, to, back) in [(from, to, false), (to, from, true)] {
            let rows: Vec<String> = (list(r, "messages").iter())
                .filter(|m| is(m, "back") == back)
                .map(|m| {
                    let part = |key| text(m, key).unwrap_or_default();
                    format!("{}: {}", part("number"), part("text"))
                })
                .collect();
            if !rows.is_empty() {
                lines.push(format!("{from} -> {to}: {}", quote(&rows.join("\n"))));
            }
        }
        return;
    }
    let said = label(r).map(|label| quote(&label));
    if let Some(constrained) = constrained_by(r) {
        let said = said.map(|said| format!("{said} ")).unwrap_or_default();
        lines.push(format!("{from} -> {to}: {said}{{"));
        lines.push(constrained);
        lines.extend(style(r));
        lines.push("}".into());
        return;
    }
    let style: Vec<String> = [colour(r), dash(r)].into_iter().flatten().collect();
    let style = (!style.is_empty()).then(|| format!("{{{}}}", style.join("; ")));
    let said: Vec<String> = [said, style].into_iter().flatten().collect();
    let said = if said.is_empty() {
        String::new()
    } else {
        format!(": {}", said.join(" "))
    };
    lines.push(format!("{from} -> {to}{said}"));
}
