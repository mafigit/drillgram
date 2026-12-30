//! `compare_with_compose` (slice 4d of #119): a Docker Compose file against the containers of a
//! box (J100), as apps/web's `runAgentTool` answers it. It reads both and changes neither.

use serde_json::{Value, json};

use super::edit::{box_of, text};
use super::schema::{Schema, id, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::import::NotRead;
use crate::import::compose_drift::compose_drift;

/// The tools `run` runs.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 1] = ["compare_with_compose"];

/// Runs the tool of slice 4d; `None` for another.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
) -> Option<Answered> {
    (tool == "compare_with_compose").then(|| compare_with_compose(session, args))
}

fn compare_with_compose(session: &mut Session, args: Option<&Value>) -> Answered {
    let file = Schema::Str {
        trim: false,
        min: Some(1.0),
        max: Some(200_000.0),
    };
    let schema = object(vec![("box_id", id()), ("text", file)]);
    let args = parse_args("compare_with_compose", &schema, args)?;
    let id = text(&args, "box_id").unwrap_or("");
    let ws = session.opened()?.workspace;
    box_of(&ws, id)?;
    match compose_drift(&ws, id, text(&args, "text").unwrap_or("")) {
        Ok(differences) => Ok(json!({ "box_id": id, "differences": differences })),
        Err(NotRead::Refused(words)) => refused(words),
        Err(NotRead::Unported(why)) => Err(Fault::Unported(why)),
    }
}
