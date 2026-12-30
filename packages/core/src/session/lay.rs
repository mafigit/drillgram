//! How the lines of the open view run (`lines_laid.rs`), asked of a session: what the layout engine is
//! asked to lay them for (`linesAsked` of `session_editor`), which a client lays off the thread its
//! canvas is on and gives back as `routes` and `frameRoutes` (`session_set`).

use super::read::with_scene_input;
use super::{Fault, Opened, Session};
use crate::lines_laid::{Asked, asked_of};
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
