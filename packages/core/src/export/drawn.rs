//! `drawnViewOf` (apps/web scene/scene.ts) and `layoutByIds` (packages/model): where the open view draws its boxes
//! and lines, by the ids its diagram gives them.

use std::collections::HashMap;

use indexmap::IndexMap;

use crate::frames::Rect;
use crate::model::{Point, View, Workspace};
use crate::scene::frames::framed_of;
use crate::scene::interaction::{LaidBox, message_points};
use crate::scene::{SceneInput, view_parts_of};
use crate::session::Fault;

/// A line between the boxes of its ends, as drawn.
pub(crate) struct DrawnLine {
    pub from: String,
    pub to: String,
    pub points: Vec<Point>,
}

#[derive(Default)]
pub(crate) struct Drawn {
    /// The cards, the frames of the opened box and of the one around it, the frames of the view.
    pub boxes: HashMap<String, Rect>,
    pub lines: Vec<DrawnLine>,
    /// A sequence diagram's, its messages and fragments by their ids in the interaction.
    pub lifelines: HashMap<String, Rect>,
    pub messages: HashMap<String, Vec<Point>>,
    pub fragments: IndexMap<String, Rect>,
}

fn rect(of: &LaidBox) -> Rect {
    Rect {
        x: of.x,
        y: of.y,
        width: of.width,
        height: of.height,
    }
}

pub(crate) fn drawn_view_of(
    ws: &Workspace,
    view: &View,
    input: &SceneInput,
    id_of: &dyn Fn(&str) -> String,
) -> Result<Drawn, Fault> {
    let parts = view_parts_of(ws, &view.id, input)?;
    let mut drawn = Drawn::default();
    for (id, at) in &parts.boxes {
        drawn.boxes.insert(id_of(id), *at);
    }
    let about = framed_of(ws, view).filter(|_| parts.frame.is_some());
    if let (Some(about), Some(frame)) = (about, &parts.frame) {
        drawn.boxes.insert(id_of(&about.id), frame.rect());
    }
    if let Some(around) = &parts.enclosure {
        drawn.boxes.insert(id_of(&around.id), around.rect);
    }
    for group in &parts.groups {
        drawn.boxes.insert(id_of(&group.id), group.rect);
    }
    let placed = |id: &String| view.positions.contains_key(id);
    for course in &parts.courses {
        let (from, to) = (&course.line.from, &course.line.to);
        if placed(from) && placed(to) {
            drawn.lines.push(DrawnLine {
                from: id_of(from),
                to: id_of(to),
                points: course.points.clone(),
            });
        }
    }
    if let Some(about) = framed_of(ws, view) {
        for line in &parts.frame_lines {
            let ends = [id_of(&line.other), id_of(&about.id)];
            let [from, to] = if line.inwards {
                ends
            } else {
                let [other, about] = ends;
                [about, other]
            };
            drawn.lines.push(DrawnLine {
                from,
                to,
                points: line.points.clone(),
            });
        }
    }
    let Some(laid) = &parts.interaction else {
        return Ok(drawn);
    };
    for lifeline in &laid.lifelines {
        if let Some(head) = laid.cards.get(&lifeline.id) {
            let mut at = rect(head);
            at.height = head.height.max(lifeline.bottom - head.y);
            drawn.lifelines.insert(id_of(&lifeline.id), at);
        }
    }
    for message in &laid.messages {
        (drawn.messages).insert(message.id.clone(), message_points(message));
    }
    for fragment in &laid.fragments {
        let id = fragment.id.as_str().unwrap_or_default();
        drawn.fragments.insert(id.to_string(), rect(&fragment.at));
    }
    Ok(drawn)
}
