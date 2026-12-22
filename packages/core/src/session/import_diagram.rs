//! `import_diagram` (apps/web lib/agentEditor.ts): a diagram written as text, or another tool's file,
//! read by the readers of `crate::import` in the order the tool asks them, and brought onto the
//! open view as one change (`bring_diagram.rs`). It answers with the view open after that, which is
//! that of a sequence diagram of its own where the import made one, and with the report of what
//! came and what was left out.

use serde_json::{Value, json};

use super::bring_diagram::{bring_diagram, elements_of, places_inside, places_of, sized_by_file};
use super::edit::text;
use super::schema::{Schema, object, parse_args};
use super::{Answered, Fault, Session};
use crate::import::{NotRead, read_for_tool};
use crate::overview::interaction_notation;
use crate::text::Measure;

/// The formats, in the reference's order.
const FORMATS: &[&str] = &[
    "mermaid",
    "d2",
    "compose",
    "xmi",
    "excalidraw",
    "drawio",
    "plantuml",
];

pub(crate) fn import_diagram(
    session: &mut Session,
    measure: &Measure,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let file = Schema::Str {
        trim: false,
        min: Some(1.0),
        max: Some(2_000_000.0),
    };
    let schema = object(vec![("format", Schema::Enum(FORMATS)), ("text", file)]);
    let args = parse_args("import_diagram", &schema, args)?;
    let said = |key| text(&args, key).unwrap_or_default();
    // An open sequence diagram takes the interaction of a file of XMI.
    let interaction = interaction_notation(session.opened()?.view()) == Some("umlSequence");
    let read = read_for_tool(said("format"), said("text"), interaction);
    let read = read.map_err(|not| match not {
        NotRead::Refused(words) => Fault::Refused(words),
        NotRead::Unported(why) => Fault::Unported(why),
    })?;
    let given = places_of(Some(&Value::Object(read.places)));
    // What stands in a package goes on the view inside it, as large as its text needs at least.
    let inside = if read.inside.is_empty() {
        Default::default()
    } else {
        let elements = elements_of(&read.diagram)?;
        let boxes = places_of(Some(&Value::Object(read.inside)));
        let inside = places_inside(&elements, &boxes);
        sized_by_file(elements.iter(), &inside, measure)?.0
    };
    if !bring_diagram(session, measure, at, read.diagram, given, inside)? {
        // The client is asked for the widths of some texts first.
        return Ok(Value::Null);
    }
    let mut answer = json!({ "view_id": session.opened()?.view_id });
    if let Some(report) = read.report {
        answer["report"] = json!(report);
    }
    Ok(answer)
}
