//! The camera of the canvas (apps/web `components/canvas/camera.ts`, and what `CanvasControls.vue`
//! has of Vue Flow): what of the diagram is in sight, zooming and panning, a card in the middle,
//! cards brought near, the sizes that go with the zoom, and whether the minimap shows (J45).
//! Nothing glides here: a client animates to the view it is given.

use serde::{Deserialize, Serialize};

use super::fit::{
    Camera, FAR_NAME_MOST, Fit, FitRoom, bounds_of, place_fit, place_whole, toolbar_room,
};
use super::labels::{LABEL_FONT, far_label_font, lit_label_font};
use crate::frames::Rect;
use crate::js::round;
use crate::model::{Point, Size};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP};
use crate::scene::geometry::{js_max, js_min};

/// Zoomed out below it a card says its name larger (`.is-far`).
const FAR: f64 = 0.9;
/// Below it a line's label waits, or is drawn larger (`.is-far-labels`).
const FAR_LABELS: f64 = 0.7;
/// The largest zoom (`max-zoom` of the canvas).
pub const MAX_ZOOM: f64 = 2.0;
/// What a press on the zoom buttons zooms by (Vue Flow's `zoomIn`), or one over it.
pub const ZOOM_STEP: f64 = 1.2;
/// What the status that not all fits takes over the zoom buttons, from the canvas's right edge
/// (`SAID`).
pub const SAID: Size = Size {
    width: 239.0,
    height: 48.0,
};
/// The least a name is on the screen, px (frameNames.ts `LEGIBLE_NAME`), and the own size of the
/// name of the opened box and of a frame around cards.
const LEGIBLE_NAME: f64 = 12.0;
const BOUNDARY_FONT: f64 = 14.0;
const GROUP_FONT: f64 = 12.0;

/// `onCanvas`: where a box of the diagram is on the canvas.
pub fn on_canvas(b: &Rect, camera: Camera) -> Rect {
    let Camera { x, y, zoom } = camera;
    Rect {
        x: b.x * zoom + x,
        y: b.y * zoom + y,
        width: b.width * zoom,
        height: b.height * zoom,
    }
}

/// `apart`: whether two boxes lie clear of each other, side by side at the least.
pub fn apart(a: &Rect, b: &Rect) -> bool {
    a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height
}

/// `inSight`: whether a card is on the canvas, clear of the toolbar and of what stands in the
/// corner; `framed`: with the room its frame takes around it.
pub fn in_sight(
    b: &Rect,
    camera: Camera,
    canvas: Size,
    corner: Option<Size>,
    framed: bool,
) -> bool {
    let Rect {
        x: left,
        y: top,
        width,
        height,
    } = on_canvas(b, camera);
    let (right, bottom) = (left + width, top + height);
    let zoom = camera.zoom;
    let (side, above, under) = if framed {
        (FRAME_SIDE * zoom, FRAME_TOP * zoom, FRAME_BOTTOM * zoom)
    } else {
        (0.0, 0.0, 0.0)
    };
    if left - side < 0.0
        || top - above < 0.0
        || right + side > canvas.width
        || bottom + under > canvas.height - toolbar_room(canvas.width)
    {
        return false;
    }
    corner.is_none_or(|corner| right <= canvas.width - corner.width || top >= corner.height)
}

/// `underKey`: whether a card stands under the key as it takes this room, bottom left.
pub fn under_key(b: &Rect, camera: Camera, canvas: Size, key: Size) -> bool {
    let left = b.x * camera.zoom + camera.x;
    let bottom = (b.y + b.height) * camera.zoom + camera.y;
    left < key.width && bottom > canvas.height - key.height
}

/// `partShown`: what of the diagram is on the canvas, clear of the title and the toolbar, in steps
/// of 40 px of the screen.
pub fn part_shown(camera: Camera, canvas: Size) -> Rect {
    let step = |value: f64| round(value / 40.0) * 40.0;
    let Camera { x, y, zoom } = camera;
    Rect {
        x: (24.0 - step(x)) / zoom,
        y: (56.0 - step(y)) / zoom,
        width: (canvas.width - 48.0) / zoom,
        height: (canvas.height - toolbar_room(canvas.width) - 56.0) / zoom,
    }
}

/// `panelsOver`: a panel floating over the canvas, px of the diagram, 4 px of the screen round it.
pub fn panel_over(panel: &Rect, camera: Camera) -> Rect {
    let Camera { x, y, zoom } = camera;
    Rect {
        x: (panel.x - 4.0 - x) / zoom,
        y: (panel.y - 4.0 - y) / zoom,
        width: (panel.width + 8.0) / zoom,
        height: (panel.height + 8.0) / zoom,
    }
}

/// `sameView`: whether two views are the same to the eye.
pub fn same_view(a: Camera, b: Camera) -> bool {
    (a.x - b.x).abs() < 1.0 && (a.y - b.y).abs() < 1.0 && (a.zoom - b.zoom).abs() < 1e-3
}

/// The sizes texts are drawn at, px of the diagram, each changing only in steps of the zoom.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sizes {
    far: bool,
    far_labels: bool,
    label: f64,
    lit: f64,
    card_name: f64,
    boundary_name: f64,
    group_name: f64,
}

pub fn sizes(zoom: f64) -> Sizes {
    let legible = legible(zoom);
    Sizes {
        far: zoom < FAR,
        far_labels: zoom < FAR_LABELS,
        label: far_label_font(zoom),
        lit: if zoom < FAR_LABELS {
            lit_label_font(zoom)
        } else {
            LABEL_FONT
        },
        card_name: js_min(FAR_NAME_MOST, js_max(22.0, legible)),
        boundary_name: js_max(BOUNDARY_FONT, legible),
        group_name: group_font(zoom),
    }
}

/// How large the names on frames are at a zoom (`farGroupFont`).
pub(super) fn group_font(zoom: f64) -> f64 {
    if zoom >= FAR {
        return GROUP_FONT;
    }
    js_min(FAR_NAME_MOST, js_max(GROUP_FONT + 2.0, legible(zoom)))
}

/// 12 px of the screen at the least, in steps of 2.
fn legible(zoom: f64) -> f64 {
    (LEGIBLE_NAME / zoom / 2.0).ceil() * 2.0
}

/// `viewShowing`: the view that shows the cards, the frames and the lines' labels, the labels left
/// out where they wait at that zoom. `drawn`: whether the labels are drawn at their own size however
/// far out (a flow's, a communication's, a sequence's); none: they never wait.
pub fn view_showing(
    cards: &[Rect],
    canvas: Size,
    room: &FitRoom,
    frames: &[Rect],
    labels: &[Rect],
    drawn: Option<bool>,
) -> Fit {
    let up_to = |most: f64| FitRoom {
        max_zoom: Some(most),
        ..room.clone()
    };
    let wait = |zoom: f64| drawn == Some(false) && zoom < FAR_LABELS;
    let beyond: Vec<Rect> = frames.iter().chain(labels).copied().collect();
    let view = place_fit(cards, canvas, &up_to(1.0), &beyond);
    // Where the labels wait at that zoom, they are not drawn: what is, the cards and the frames, as
    // large as it fits while they still wait (#66).
    if !labels.is_empty() && wait(view.zoom) {
        let far = up_to(js_min(1.0, FAR_LABELS - 0.005));
        // Where not all of it is shown, the part that reads has no say of the labels: without them
        // it is the one just found, which takes the longest to look for on a large diagram (#105).
        let bare = if view.whole {
            Some(place_fit(cards, canvas, &far, frames))
        } else {
            place_whole(cards, canvas, &far, frames)
        };
        if let Some(bare) = bare
            && bare.zoom > view.zoom
            && wait(bare.zoom)
        {
            return bare;
        }
    }
    view
}

/// How far the view may be zoomed.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub min: f64,
    pub max: f64,
}

/// Zoomed about a point of the canvas, within the limits, as Vue Flow's d3-zoom does (`scaleTo`):
/// what stands under the point stays there.
pub fn zoomed(camera: Camera, zoom: f64, at: Point, limits: Limits) -> Camera {
    let under = Point {
        x: (at.x - camera.x) / camera.zoom,
        y: (at.y - camera.y) / camera.zoom,
    };
    let zoom = js_max(limits.min, js_min(limits.max, zoom));
    Camera {
        x: at.x - under.x * zoom,
        y: at.y - under.y * zoom,
        zoom,
    }
}

/// The view moved by so many px of the canvas.
pub fn panned(camera: Camera, by: Point) -> Camera {
    Camera {
        x: camera.x + by.x,
        y: camera.y + by.y,
        zoom: camera.zoom,
    }
}

/// `centreOn`: a box in the middle of the canvas, at the zoom there is.
pub fn centred(camera: Camera, b: &Rect, canvas: Size) -> Camera {
    let zoom = camera.zoom;
    Camera {
        x: canvas.width / 2.0 - (b.x + b.width / 2.0) * zoom,
        y: canvas.height / 2.0 - (b.y + b.height / 2.0) * zoom,
        zoom,
    }
}

/// The room left at each edge of the canvas, px.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Padding {
    pub top: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
}

/// `getViewportForBounds` of Vue Flow, as `fitView` brings cards near: these boxes in the middle of
/// the canvas, as large as the room left inside the padding, within the limits, then moved so that
/// the padding is kept where it can be.
pub fn near(boxes: &[Rect], canvas: Size, padding: Padding, limits: Limits) -> Camera {
    let bounds = if boxes.is_empty() {
        Rect {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
        }
    } else {
        bounds_of(boxes)
    };
    let kept = Padding {
        top: padding.top.floor(),
        bottom: padding.bottom.floor(),
        left: padding.left.floor(),
        right: padding.right.floor(),
    };
    let zoom = js_min(
        (canvas.width - (kept.left + kept.right)) / bounds.width,
        (canvas.height - (kept.top + kept.bottom)) / bounds.height,
    );
    let zoom = js_min(js_max(zoom, limits.min), limits.max);
    let middle = centred(
        Camera {
            x: 0.0,
            y: 0.0,
            zoom,
        },
        &bounds,
        canvas,
    );
    // What the padding is there, and how much of what is asked it lacks.
    let left = bounds.x * zoom + middle.x;
    let top = bounds.y * zoom + middle.y;
    let right = canvas.width - ((bounds.x + bounds.width) * zoom + middle.x);
    let bottom = canvas.height - ((bounds.y + bounds.height) * zoom + middle.y);
    let lacks = |is: f64, asked: f64| js_min(is.floor() - asked, 0.0);
    Camera {
        x: middle.x - lacks(left, kept.left) + lacks(right, kept.right),
        y: middle.y - lacks(top, kept.top) + lacks(bottom, kept.bottom),
        zoom,
    }
}

/// How many px of the diagram a px of the minimap is, as Vue Flow's MiniMap has it: it shows the
/// cards and the part of the diagram on the canvas.
pub fn minimap_scale(cards: &[Rect], camera: Camera, canvas: Size, map: Size) -> f64 {
    let Camera { x, y, zoom } = camera;
    let seen = Rect {
        x: -x / zoom,
        y: -y / zoom,
        width: canvas.width / zoom,
        height: canvas.height / zoom,
    };
    let shown = if cards.is_empty() {
        seen
    } else {
        bounds_of(&[bounds_of(cards), seen])
    };
    js_max(shown.width / map.width, shown.height / map.height)
}

/// The camera after a drag on the minimap, `by` px of it (XYMinimap): the part on the canvas goes
/// with the pointer.
pub fn minimap_dragged(camera: Camera, by: Point, scale: f64) -> Camera {
    let far = scale * camera.zoom;
    Camera {
        x: camera.x - by.x * far,
        y: camera.y - by.y * far,
        zoom: camera.zoom,
    }
}

/// How near to the edge of the canvas the pointer is while the view moves by itself, and how far it
/// moves in a frame at the most (Vue Flow's `calcAutoPan`, its `autoPanSpeed`).
const EDGE: f64 = 40.0;
const EDGE_STEP: f64 = 15.0;

/// How far the view moves in a frame while cards are held with the pointer at a point of the canvas:
/// the more, the nearer it is to the edge, and past it.
pub fn edge_pan(at: Point, canvas: Size) -> Point {
    let along = |at: f64, length: f64| {
        let far = length - EDGE;
        if at < EDGE {
            (at - EDGE).abs().clamp(1.0, EDGE) / EDGE * EDGE_STEP
        } else if at > far {
            -((at - far).abs().clamp(1.0, EDGE)) / EDGE * EDGE_STEP
        } else {
            0.0
        }
    };
    Point {
        x: along(at.x, canvas.width),
        y: along(at.y, canvas.height),
    }
}

/// What the minimap is asked by.
#[derive(Clone, Copy, Debug)]
pub struct MinimapAsked {
    pub cards: usize,
    /// A panel holds the top right corner.
    pub corner_taken: bool,
    /// A flow or an interaction, whose list takes that corner.
    pub own_list: bool,
    /// How many camera marks the view has (J73).
    pub marks: usize,
    /// Whether all of the diagram is in sight.
    pub fits: bool,
}

/// Whether the view has room for the minimap, whether it stays whatever is in sight, whether it shows.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Minimap {
    pub room: bool,
    pub kept: bool,
    pub shown: bool,
}

/// `minimapOf` (J45).
pub fn minimap_of(asked: MinimapAsked) -> Minimap {
    let room = asked.cards > 0 && !asked.corner_taken && !asked.own_list;
    let kept = room && asked.marks > 0;
    Minimap {
        room,
        kept,
        shown: room && (kept || !asked.fits),
    }
}
