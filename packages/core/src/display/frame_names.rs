//! The names on frames as the canvas draws them, near and far out (apps/web
//! `components/canvas/frameNames.ts`): a label far out stands on none of them, and a frame's own name
//! grows where nothing lies.

use serde::Deserialize;

use super::Measure;
use crate::frames::{GROUP_FRAME_TOP, Rect};
use crate::model::Point;
use crate::opened::FRAME_TOP;
use crate::scene::SceneGroup;
use crate::scene::frames::Boundary;
use crate::scene::geometry::{js_max, js_min};
use crate::text::roles::Role;

/// Beyond the name as measured: the browser lays text out a little differently from the canvas.
const SLACK: f64 = 2.0;
/// A name's own size, px of the diagram: a group's, and the opened box's.
pub(super) const GROUP_FONT: f64 = 12.0;
const BOUNDARY_FONT: f64 = 14.0;
/// Where a group's grown name ends, px under the frame's line: 2 px above its cards.
const GROUP_NAME_FLOOR: f64 = GROUP_FRAME_TOP - 1.0 - 2.0;

/// What of a group's name takes room: how far in its button starts, how wide its words are, how high it
/// is with a cloud's icon.
struct GroupName {
    left: f64,
    button: f64,
    high: f64,
    /// Beside it, to the end of the frame.
    beside: f64,
}

fn group_name(group: &SceneGroup, measure: Measure) -> GroupName {
    let kind = group.group_type.as_deref().filter(|kind| !kind.is_empty());
    let icon = (group.style.as_ref()).is_some_and(|style| style.get("icon").is_some());
    let text = js_max(
        measure(&group.name, Role::GroupName),
        kind.map_or(0.0, |kind| measure(&format!("[{kind}]"), Role::Inside)),
    );
    GroupName {
        left: if icon { 32.0 } else { 6.0 },
        button: text + 12.0,
        high: js_max(
            4.0 + 15.0 + kind.map_or(0.0, |_| 12.5),
            if icon { 26.0 } else { 0.0 },
        ),
        beside: if icon { 62.0 } else { 36.0 },
    }
}

/// `groupNameBox`: the room a group's name takes at its own size.
pub(crate) fn group_name_box(group: &SceneGroup, measure: Measure) -> Rect {
    let name = group_name(group, measure);
    let (left, top) = (group.x + 1.0, group.y + 1.0);
    let width = js_min(name.button, group.width - 2.0 - name.beside);
    let (x, y) = (left + 6.0 - SLACK, top + 4.0 - SLACK);
    let right = left + name.left + width + SLACK;
    // Clear of the cards under it.
    let bottom = js_min(
        top + 4.0 + name.high + SLACK,
        group.y + GROUP_FRAME_TOP - SLACK,
    );
    Rect {
        x,
        y,
        width: right - x,
        height: bottom - y,
    }
}

/// `GrownGroupName`: a group's name grown far out: its size, where its top stands under the frame's
/// line, and the room it takes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct GrownName {
    pub font: f64,
    pub top: f64,
    pub room: Rect,
}

/// `NamedFrame`: a frame and how wide and high its name is at its own size, with what it is under it and a
/// cloud's icon before it.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct NamedFrame {
    frame: Rect,
    wide: f64,
    high: f64,
}

/// `namedFrame`.
pub(crate) fn named_frame(group: &SceneGroup, measure: Measure) -> NamedFrame {
    let name = group_name(group, measure);
    NamedFrame {
        frame: Rect {
            x: group.x,
            y: group.y,
            width: group.width,
            height: group.height,
        },
        wide: name.left - 6.0 + name.button,
        high: name.high,
    }
}

/// `groupNameAt`: the largest step down from `font` that stays inside the frame's width and that `clear`
/// takes: about the frame's top left while it fits above the cards, else up from 2 px above them, past
/// the frame's line; none where no step larger than its own size does.
pub(super) fn group_name_at(
    group: &SceneGroup,
    font: f64,
    clear: &dyn Fn(&Rect) -> bool,
    measure: Measure,
) -> Option<GrownName> {
    grown(&named_frame(group, measure), font, clear)
}

/// `grownIn`: the most room the name of a frame takes where the names are so large (`Sizes`) and nothing
/// is in its way; none where it is at its own size.
pub(crate) fn grown_in(named: &NamedFrame, font: f64) -> Option<Rect> {
    grown(named, font, &|_| true).map(|name| name.room)
}

fn grown(named: &NamedFrame, font: f64, clear: &dyn Fn(&Rect) -> bool) -> Option<GrownName> {
    let NamedFrame { frame, wide, high } = named;
    let (left, line) = (frame.x + 1.0, frame.y + 1.0);
    let mut font = font;
    while font > GROUP_FONT {
        let scale = font / GROUP_FONT;
        let width = wide * scale;
        // Inside the frame less 30 px, as at its own size: clear of the × at its top right.
        if 6.0 + width <= frame.width - 2.0 - 30.0 {
            let height = high * scale;
            let top = js_min(4.0, GROUP_NAME_FLOOR - height);
            let y = line + top - SLACK;
            let bottom = js_min(line + top + height + SLACK, frame.y + GROUP_FRAME_TOP);
            let room = Rect {
                x: left + 6.0 - SLACK,
                y,
                width: width + 2.0 * SLACK,
                height: bottom - y,
            };
            if clear(&room) {
                return Some(GrownName { font, top, room });
            }
        }
        font -= 2.0;
    }
    None
}

/// How the opened box's name is drawn: so many times as large, with its kind beside it or alone.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct BoundaryName {
    pub scale: f64,
    pub kind: bool,
}

pub(crate) const AS_NEAR: BoundaryName = BoundaryName {
    scale: 1.0,
    kind: true,
};

/// `rowWidth`: the chip, the name, and its kind with a deployment node's instance count, px at their own
/// size.
fn row_width(frame: &Boundary, kind: bool, measure: Measure) -> f64 {
    let named = 24.0 + 8.0 + measure(&frame.name, Role::BoundaryName);
    if !kind {
        return named;
    }
    let instances = frame.instances.as_deref().filter(|said| !said.is_empty());
    let count = instances.map_or(0.0, |said| {
        // As large as a group's name.
        8.0 + measure(&format!("x{said}"), Role::GroupName)
    });
    named + 8.0 + measure(&frame.tag, Role::Small) + count
}

/// `boundaryNameAt`: the opened box's name at `font` px of the diagram, with its kind where the frame is
/// wide enough, else alone; none where even that is wider than the frame, or higher than the room above
/// its cards.
pub(super) fn boundary_name_at(
    frame: &Boundary,
    font: f64,
    measure: Measure,
) -> Option<BoundaryName> {
    let scale = font / BOUNDARY_FONT;
    if scale <= 1.0 {
        return Some(AS_NEAR);
    }
    if 16.0 + 24.0 * scale + SLACK > FRAME_TOP - 2.0 * SLACK - 2.0 {
        return None;
    }
    let room = frame.width - 4.0 - 20.0 - 20.0 - SLACK;
    let fits = |kind: &bool| row_width(frame, *kind, measure) * scale <= room;
    let kind = [true, false].into_iter().find(fits)?;
    Some(BoundaryName { scale, kind })
}

/// `boundaryNameBox`: the room it takes on its frame.
pub(super) fn boundary_name_box(frame: &Boundary, name: BoundaryName, measure: Measure) -> Rect {
    let BoundaryName { scale, kind } = name;
    let row = row_width(frame, kind, measure);
    let width = js_min(20.0 + row * scale + 20.0 + SLACK, frame.width - 4.0);
    let height = js_min(16.0 + 24.0 * scale + SLACK, FRAME_TOP - 2.0 * SLACK);
    Rect {
        x: frame.x + 2.0 - SLACK,
        y: frame.y + 2.0 - SLACK,
        width: width + SLACK,
        height: height + SLACK,
    }
}

/// How wide the opened box's name is at its own size, its kind beside it, for `boundary_box`.
#[cfg(feature = "full")]
pub(crate) fn boundary_row(frame: &Boundary, measure: Measure) -> f64 {
    row_width(frame, true, measure)
}

/// `boundary_name_box` at the name's own size for a name so wide (`boundary_row`), where nobody measures. Not
/// one function with it: the web's canvas build, which has no use for this one, would be larger by it.
#[cfg(feature = "full")]
pub(crate) fn boundary_box(frame: &Rect, row: f64) -> Rect {
    let width = js_min(20.0 + row + 20.0 + SLACK, frame.width - 4.0);
    let height = js_min(16.0 + 24.0 + SLACK, FRAME_TOP - 2.0 * SLACK);
    Rect {
        x: frame.x + 2.0 - SLACK,
        y: frame.y + 2.0 - SLACK,
        width: width + SLACK,
        height: height + SLACK,
    }
}

/// Whether two boxes lie on each other; what only touches lies beside (`clearOf`).
pub(super) fn lie_on(a: &Rect, b: &Rect) -> bool {
    b.x < a.x + a.width && a.x < b.x + b.width && b.y < a.y + a.height && a.y < b.y + b.height
}

/// Whether a piece of a line crosses a box; one along its edge only touches it (`clearOf`).
pub(super) fn across(room: &Rect, [a, b]: [Point; 2]) -> bool {
    // The piece cut to the box's columns, then whether what is left of it reaches its rows.
    let (from, to) = if a.x <= b.x { (a, b) } else { (b, a) };
    let (left, right) = (js_max(from.x, room.x), js_min(to.x, room.x + room.width));
    if left > right {
        return false;
    }
    let at = |x: f64| from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x);
    let (one, other) = match to.x == from.x {
        true => (from.y, to.y),
        false => (at(left), at(right)),
    };
    if js_min(one, other) >= room.y + room.height || js_max(one, other) <= room.y {
        return false;
    }
    !(left == right && (left == room.x || left == room.x + room.width))
}
