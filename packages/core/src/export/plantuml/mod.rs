//! `diagram/plantuml.ts` of the model: a view drawn in a UML notation, written in that notation's PlantUML. A
//! box of SysML is written as the notation writes a box that is no UML, its «keyword» before its name.

mod activity;
mod boxes;
mod class;
mod component;
mod interaction;
mod state;

use std::borrow::Cow;

use serde_json::Value;

use super::checked;
use super::words::{list, quotable, text};
use crate::scene::frames::sysml_keyword_of;
use crate::session::Fault;

/// `sysmlNamed`.
fn sysml_named(diagram: &Value) -> Cow<'_, Value> {
    let is_sysml = |e: &Value| e.get("sysml").is_some() && e.get("uml").is_none();
    if !list(diagram, "elements").iter().any(is_sysml) {
        return Cow::Borrowed(diagram);
    }
    let mut named = diagram.clone();
    let elements = named.get_mut("elements").and_then(Value::as_array_mut);
    for e in elements.into_iter().flatten().filter(|e| is_sysml(e)) {
        let name = text(e, "name").unwrap_or_default();
        e["name"] = Value::String(format!("{} {name}", sysml_keyword_of(&e["sysml"])));
    }
    Cow::Owned(named)
}

/// `plantumlFormat.serialize`.
pub(super) fn write(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    let writer = match text(diagram, "notation") {
        None => {
            let words = "PlantUML is written for a view drawn in a UML notation, such as a UML class diagram: this view has none";
            return Err(Fault::Refused(words.into()));
        }
        Some("umlClass") => class::diagram,
        Some("umlUseCase") => boxes::use_cases,
        Some("umlSequence") => interaction::sequence,
        Some("umlState") => state::diagram,
        Some("umlActivity") => activity::diagram,
        Some("umlCommunication") => boxes::communication,
        // One writer for both: a composite structure is drawn in a component diagram.
        Some("umlComponent" | "umlCompositeStructure") => component::diagram,
        Some("umlDeployment") => boxes::deployment,
        Some("umlPackage") => class::packages,
        Some("umlObject") => class::objects,
        Some("umlInteractionOverview") => activity::overview,
        Some("umlTiming") => interaction::timing,
        Some(other) => {
            let label = crate::describe::notation_label(other);
            let words = format!("PlantUML is not written for a {label} yet");
            return Err(Fault::Refused(words));
        }
    };
    let title = quotable(text(diagram, "title").unwrap_or_default());
    let mut lines = vec!["@startuml".to_string()];
    if !title.is_empty() {
        lines.push(format!("title {title}"));
    }
    lines.extend(writer(&sysml_named(diagram)));
    lines.push("@enduml\n".into());
    Ok(lines.join("\n"))
}
