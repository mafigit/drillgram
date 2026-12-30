//! How the lines of the open view run (`lines_laid.rs`), asked of a session: what the layout engine is
//! asked to lay them for (`linesAsked` of `session_editor`), which a client lays off the thread its
//! canvas is on and gives back as `routes` and `frameRoutes` (`session_set`). And the diagram as an SVG
//! with its lines laid here, for a client that has no engine and nobody who waits at a canvas (J201).

use serde_json::{Value, json};

use super::client::FromClient;
use super::close_up::Part;
use super::read::with_scene_input;
use super::{Answered, Fault, Opened, Session, svg::export_svg};
use crate::lines_laid::{Asked, asked_of, lay};
use crate::scene::{SceneInput, view_parts_of};
use crate::text::{Measure, Role};

/// What the engine is asked for the lines of the open view; none where it has none to lay.
pub(super) fn asked(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
) -> Result<Option<Asked>, Fault> {
    let ws = &opened.workspace;
    with_scene_input(session, opened, measure, |given| {
        // No line laid yet: those the client gave were laid for the view as it was.
        let input = SceneInput {
            reader: given.reader.clone(),
            label_size: given.label_size,
            routes: Default::default(),
            frame_routes: Default::default(),
            icon_title: given.icon_title,
            icon_ratio: given.icon_ratio,
            locked: given.locked,
        };
        let parts = view_parts_of(ws, &opened.view_id, &input)?;
        // A width still lacking is asked for: until then it counts as none.
        let width = |text: &str, role: Role| {
            let width = measure.width(role, text);
            if width.is_finite() { width } else { 0.0 }
        };
        Ok(asked_of(ws, &parts, &input, &width))
    })
}

/// `export_diagram` as SVG in a session that lays the lines itself (`lines` of `session_open`): as the app
/// exports it once its lines are laid. A diagram too large for that (`Asked::rounds`) has its lines as
/// they run without an engine, and the answer a `note` that says so.
pub(super) fn svg(
    session: &mut Session,
    measure: &Measure,
    client: &FromClient,
    part: &Part,
) -> Answered {
    // Without them first: every width the picture takes is asked for before the long work begins.
    let simple = match export_svg(session, measure, client, part) {
        // An area outside of the diagram may be in it once the lines are laid, as some run further out.
        Err(Fault::Refused(why)) if matches!(part, Part::Area(_)) => Err(Fault::Refused(why)),
        other => Ok(other?),
    };
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    let opened = session.opened()?;
    let asked = asked(session, &opened, measure)?;
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    let Some(asked) = asked else {
        return simple;
    };
    // Beyond what the core asks the engine for at all (`layout.rs`), it is too large as well.
    let laid = (asked.rounds()).and_then(|rounds| lay(&asked, rounds).ok());
    let (boxes, lines) = asked.size();
    let here = format!("{boxes} boxes and names of frames, {lines} lines");
    let Some(laid) = laid else {
        let mut simple = simple?;
        simple["note"] = json!(format!(
            "The lines are drawn simply, with one bend at most, so some may run behind boxes and labels may lie on them: this diagram is too large to lay its lines around the boxes here ({here}). An SVG exported in the app has them laid."
        ));
        return Ok(simple);
    };
    let note = if laid.refused {
        Some("Some lines are drawn simply, with one bend at most: boxes on this diagram touch or overlap, and no lines are laid around those.".to_string())
    } else {
        laid.cut_short.then(|| format!(
            "The lines are laid around the boxes, but some labels may lie on the line or the name of the frame: the lines made the frame larger, and this diagram is too large to lay them once more for that here ({here}). An SVG exported in the app has them so."
        ))
    };
    let platform = &mut session.platform;
    let routes = std::mem::replace(&mut platform.routes, laid.routes);
    let frame_routes = std::mem::replace(&mut platform.frame_routes, laid.frame_routes);
    let drawn = export_svg(session, measure, client, part);
    session.platform.routes = routes;
    session.platform.frame_routes = frame_routes;
    let mut drawn = drawn?;
    if let Some(note) = note
        && !drawn.is_null()
    {
        drawn["note"] = json!(note);
    }
    Ok(drawn)
}
