//! What "Export" offers on the open view (J5), for a native editor (#105), as apps/web
//! `session/exportMenu.ts` has it: each format with its words, the name of its file and what is said when
//! that is not made; and what the tool `export_diagram` answers with a text (`src/export`).

use serde_json::{Value, json};

use super::editor::uses;
use super::svg::file_name;
use super::{Answered, Fault, Session, read};
use crate::boxes::{is_placed, is_sticky_note};
use crate::js;
use crate::model::{View, Workspace};
use crate::sysml_layout::view_title;
use crate::text::Measure;

/// `PLANTUML_WRITERS`: the notations PlantUML is written for.
const PLANTUML: [&str; 13] = [
    "umlClass",
    "umlUseCase",
    "umlSequence",
    "umlState",
    "umlActivity",
    "umlCommunication",
    "umlComponent",
    "umlCompositeStructure",
    "umlDeployment",
    "umlPackage",
    "umlObject",
    "umlInteractionOverview",
    "umlTiming",
];

/// A format: its name, its label, the extension of its file, its hint and the one on a flow.
type Format = (
    &'static str,
    &'static str,
    &'static str,
    &'static str,
    Option<&'static str>,
);

const FORMATS: [Format; 9] = [
    ("png", "PNG", "png", "Picture, twice the size", None),
    ("svg", "SVG", "svg", "Drawing, sharp at any size", None),
    (
        "mermaid",
        "Mermaid",
        "mmd",
        "C4 as text, for Markdown",
        Some("Sequence, for Markdown"),
    ),
    (
        "d2",
        "D2",
        "d2",
        "Diagram as code",
        Some("Sequence as code"),
    ),
    ("plantuml", "PlantUML", "puml", "UML as text", None),
    (
        "viewer",
        "Viewer",
        "json",
        "Read-only, in a page of your own",
        None,
    ),
    ("xmi", "XMI", "xmi", "UML model, for UML tools", None),
    ("sysml", "SysML v2", "sysml", "SysML model as text", None),
    ("llm", "LLM", "md", "All of it as Markdown, for AI", None),
];

/// Those that say how the lines run, not only what they join: they wait until the lines are laid.
const DRAWN: [&str; 3] = ["png", "svg", "xmi"];

/// What the workspace is called: as the client said, else as the open view.
pub(super) fn called(session: &Session, ws: &Workspace, view: &View) -> String {
    (session.name.clone()).unwrap_or_else(|| view_title(ws, view))
}

/// `export_diagram` as Markdown (J135): the whole workspace, whatever view is open.
pub(super) fn markdown(session: &mut Session) -> Answered {
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let name = called(session, ws, opened.view());
    Ok(json!({
        "file_name": file_name(&name, "md")?,
        "format": "markdown",
        "text": crate::export::llm::workspace_as_markdown(&name, ws),
    }))
}

/// `export_diagram` as the open view's text in `format`.
pub(super) fn written(
    session: &mut Session,
    format: &str,
    extension: &str,
    write: fn(&Workspace, &View) -> Result<String, Fault>,
) -> Answered {
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    Ok(json!({
        "file_name": file_name(&view_title(ws, view), extension)?,
        "format": format,
        "text": write(ws, view)?,
    }))
}

/// `export_diagram` as XMI, which says where the view draws its boxes and lines too; null while the client is to
/// measure texts for it.
pub(super) fn xmi(session: &mut Session, measure: &Measure) -> Answered {
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let file_name = file_name(&view_title(ws, view), "xmi")?;
    let text = read::with_scene_input(session, &opened, measure, |input| {
        crate::export::as_xmi(ws, view, input)
    });
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    Ok(json!({ "file_name": file_name, "format": "xmi", "text": text? }))
}

/// `writeDiagramFile`: the workspace as it is now, for the viewer (J80), opening on the open view. No agent's, so
/// no format of `export_diagram`. The model checks no time, but a file without one is no file of its.
pub(super) fn viewer_file(
    session: &Session,
    ws: &Workspace,
    view: &View,
    asked: &Value,
) -> Answered {
    let Some(at) = asked["at"].as_str() else {
        return Err(Fault::Refused(
            "A file for the viewer needs its time.".into(),
        ));
    };
    let file = json!({
        "format": "drillgram-diagram",
        "version": 1,
        "name": called(session, ws, view),
        "view": view.id,
        "exported": at,
        "workspace": ws,
    });
    let text = js::stringify(&file);
    Ok(json!({ "name": file_name(&view_title(ws, view), "json")?, "text": text + "\n" }))
}

/// `exportMenu`.
pub(super) fn exports(session: &Session, ws: &Workspace, view: &View) -> Result<Value, Fault> {
    let flow = view.flow.is_some();
    let offered = |format: &str| match format {
        "plantuml" => !flow && (view.notation.as_deref()).is_some_and(|n| PLANTUML.contains(&n)),
        "xmi" => !flow && uses(ws, true),
        "sysml" => !flow && uses(ws, false),
        _ => true,
    };
    let (name, title) = (called(session, ws, view), view_title(ws, view));
    let mut formats = Vec::new();
    for (format, label, extension, hint, on_flow) in FORMATS {
        if !offered(format) {
            continue;
        }
        let of = if format == "llm" { &name } else { &title };
        let mut one = json!({
            "format": format,
            "label": label,
            "hint": on_flow.filter(|_| flow).unwrap_or(hint),
            "file": file_name(of, extension)?,
            "failed": format!("The {label} file could not be made."),
        });
        if DRAWN.contains(&format) {
            one["lost"] = json!(format!(
                "The {label} file was not made: another diagram was opened while the lines of this one were being laid. Export it again."
            ));
        }
        formats.push(one);
    }
    let left_out = read::hidden_of(ws, &session.lens);
    let ready = ws.model.objects.iter().any(|o| {
        is_placed(view, &o.id)
            && !(session.notes_hidden && is_sticky_note(Some(o)))
            && !left_out.contains(&o.id)
    });
    Ok(json!({ "says": "Export", "ready": ready, "formats": formats, "again": "Try again." }))
}
