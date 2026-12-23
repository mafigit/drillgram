//! The connectors and frames of a picture, as drawing.ts draws them after
//! canvas/ConnectionEdge.vue: a line with its arrowhead or its UML or SysML ends, its label on the
//! canvas's colour; the boundary of an opened box, the frames of groups, the boundary around the
//! opened one; and the arrowheads the picture's lines may end in.

use serde_json::Value;

use crate::boxes::LINE_COLOURS;
use crate::js::value_string;
use crate::model::{Point, Size};
use crate::scene::frames::Boundary;
use crate::scene::geometry::js_max;
use crate::scene::{Scene, SceneConnector, SceneEnclosing, SceneGroup};
use crate::text::roles::Role;

use super::cards::kind_icon;
use super::frame_names::BoundaryName;
use super::signs::{
    LabelBox, assembly_sign, sysml_dashed, sysml_ends, sysml_flow_marks, truthy, uml_dashed,
    uml_ends,
};
use super::text::Cut;
use super::{
    Arrowhead, Bounds, Drawing, Item, MUTED, Measure, Paint, Tile, kind_token, text, text_cut,
    token,
};

/// How each line style is dashed (`LINE_DASHES`, J85).
pub(crate) fn line_dashes(style: &str) -> Option<&'static str> {
    match style {
        "dashed" => Some("6 4"),
        "dotted" => Some("1.5 3"),
        _ => None,
    }
}

/// How a line of their parts, one level down, is drawn (`LIFTED_DASHES`, J18).
pub(crate) const LIFTED_DASHES: &str = "12 3 2 3";

/// The label of a connector: on the canvas colour, as Vue Flow draws it (`LABEL`).
const LABEL_PAD_X: f64 = 6.0;
const LABEL_HEIGHT: f64 = 22.0;
const LABEL_RADIUS: f64 = 4.0;

/// `labelDrawn`: how large a label is drawn at its own size.
pub(super) fn label_drawn(said: &str, measure: Measure) -> Size {
    Size {
        width: measure(said, Role::Label) + 2.0 * LABEL_PAD_X,
        height: LABEL_HEIGHT,
    }
}

/// `labelBox`: where a connector's label stands, drawn so much larger; none for a line without one.
fn label_box(connector: &SceneConnector, drawing: &Drawing, scale: f64) -> Option<LabelBox> {
    let label = connector.label.as_deref().filter(|l| !l.is_empty())?;
    let at = connector.label_at?;
    let own = label_drawn(label, drawing.measure);
    let (width, height) = (own.width * scale, own.height * scale);
    Some(LabelBox {
        x: at.x - width / 2.0,
        y: at.y - height / 2.0,
        width,
        height,
    })
}

/// How far a connector reaches: its points, the texts at a UML relationship's ends, its label.
pub(crate) fn grow_by_connector(bounds: &mut Bounds, c: &SceneConnector, drawing: &Drawing) {
    for point in &c.points {
        bounds.grow(point.x, point.y, 0.0, 0.0);
    }
    // The multiplicities and roles beside the ends of a UML relationship.
    if let Some(uml) = c.uml.as_ref() {
        for end in uml_ends(uml, &c.points) {
            for said in end.texts {
                let width = drawing.width(&said.text, Role::Description);
                let left = match said.anchor {
                    "start" => said.x,
                    "end" => said.x - width,
                    _ => said.x - width / 2.0,
                };
                bounds.grow(left, said.y - 8.0, width, 16.0);
            }
        }
    }
    if let Some(b) = label_box(c, drawing, 1.0) {
        bounds.grow(b.x, b.y, b.width, b.height);
    }
}

/// `endFill`: how an end's sign is filled: with the line's colour, the canvas's, or not.
fn end_fill(fill: Option<&str>, colour: &Paint) -> Paint {
    match fill {
        Some("filled") => colour.clone(),
        Some("hollow") => token("canvas"),
        _ => Paint::None,
    }
}

/// The parts the two ends of a line are, in the order its ends come.
const SIDES: [&str; 2] = ["source", "target"];

/// `umlEndMarks`: the ends of a UML relationship (issue #41) and its multiplicity and role
/// beside each end, edged with the canvas.
fn uml_end_marks(uml: &Value, c: &SceneConnector, colour: &Paint) -> Vec<Item> {
    let mut items = Vec::new();
    // The source's end first, then the target's.
    for (end, side) in uml_ends(uml, &c.points).into_iter().zip(SIDES) {
        if let Some(path) = end.path {
            items.push(
                Item::path(path)
                    .part(side)
                    .data("uml-end", end.mark)
                    .fill(end_fill(end.fill, colour))
                    .stroke(colour.clone())
                    .stroke_width(1.5)
                    .join_round(),
            );
        }
        for said in end.texts {
            let mut item = text(said.x, said.y, said.text, 11.0, 400.0, token("foreground"))
                .anchor(said.anchor)
                .part(side)
                .data("uml-end-text", "")
                .stroke(token("canvas"))
                .stroke_width(3.0)
                .join_round();
            item.stroke_under = Some(true);
            items.push(item);
        }
    }
    items
}

/// `sysmlEndMarks`: the flows a SysML connection carries, a small arrow each, and the ends of a
/// SysML relationship (J140).
fn sysml_end_marks(sysml: &Value, c: &SceneConnector, colour: &Paint) -> Vec<Item> {
    let mut items: Vec<Item> = sysml_flow_marks(sysml, &c.points)
        .into_iter()
        .map(|mark| {
            Item::path(mark.path)
                .part("flow")
                .data("sysml-flow", mark.kind)
                .data("direction", mark.direction)
                .fill(colour.clone())
                .stroke(colour.clone())
                .stroke_width(1.5)
                .join_round()
        })
        .collect();
    for (end, side) in sysml_ends(sysml, &c.points).into_iter().zip(SIDES) {
        let Some(path) = end.path else {
            continue;
        };
        let mut parts = vec![
            Item::path(path)
                .fill(end_fill(end.fill, colour))
                .stroke(colour.clone())
                .stroke_width(1.5)
                .join_round(),
        ];
        if let Some(extra) = end.extra {
            parts.push(
                Item::path(extra)
                    .fill(colour.clone())
                    .stroke(colour.clone())
                    .stroke_width(1.5)
                    .join_round(),
            );
        }
        items.push(Item::group(parts).part(side).data("sysml-end", end.mark));
    }
    items
}

/// `connector`: a line as the canvas draws it, its ends, an assembly's ball and socket, its label,
/// `scale` times its size.
pub(crate) fn connector(c: &SceneConnector, drawing: &Drawing, scale: f64) -> Vec<Item> {
    let to_frame = c.to_frame.unwrap_or(false);
    // To the frame (J40): not done yet, nothing wrong; in ink, dashed, with an open arrowhead.
    let colour = if to_frame {
        token("foreground")
    } else {
        match &c.colour {
            Some(colour) if !colour.is_empty() => Paint::Line(colour.clone()),
            _ => MUTED,
        }
    };
    let uml = c.uml.as_ref();
    // A line that is UML too is drawn with UML's ends (J140).
    let sysml = if uml.is_some() {
        None
    } else {
        c.sysml.as_ref()
    };
    let style: Option<String> = match &c.line {
        Some(line) => Some(line.clone()),
        None => (uml_dashed(uml) || sysml_dashed(sysml) || to_frame).then(|| "dashed".to_string()),
    };
    let dash = if c.lifted.unwrap_or(false) {
        Some(LIFTED_DASHES)
    } else {
        style
            .as_deref()
            .filter(|s| !s.is_empty())
            .and_then(line_dashes)
    };
    let mut line = Item::path(c.path.clone())
        .fill(Paint::None)
        .stroke(colour.clone())
        .stroke_width(1.5);
    if let Some(dash) = dash {
        line = line.dash(dash);
    }
    if uml.is_none() && sysml.is_none() {
        line = line.end(if to_frame { "open" } else { "closed" }, colour.clone());
    }
    let mut items = vec![line];
    match (uml, sysml) {
        (Some(uml), _) => items.extend(uml_end_marks(uml, c, &colour)),
        (None, Some(sysml)) => items.extend(sysml_end_marks(sysml, c, &colour)),
        _ => {}
    }
    // An assembly connector (J109): a ball and a socket in the middle of its line, clear of its label.
    let label = label_box(c, drawing, scale);
    let assembly = uml.is_some_and(|uml| {
        uml.get("metaclass").and_then(Value::as_str) == Some("Connector")
            && uml.get("kind").and_then(Value::as_str) == Some("assembly")
    });
    if assembly && let Some(((cx, cy, r), socket)) = assembly_sign(&c.points, label) {
        items.push(
            Item::group(vec![
                Item::path(socket)
                    .fill(Paint::None)
                    .stroke(colour.clone())
                    .stroke_width(1.5),
                Item::circle(cx, cy, r)
                    .fill(token("canvas"))
                    .stroke(colour.clone())
                    .stroke_width(1.5),
            ])
            .part("joint")
            .data("uml-assembly", ""),
        );
    }
    let Some(b) = label else {
        return items;
    };
    let at = c.label_at.expect("a label has its place");
    items.push(
        Item::rect(b.x, b.y, b.width, b.height)
            .part("label")
            .r(LABEL_RADIUS * scale)
            .fill(token("canvas")),
    );
    let said = c.label.clone().unwrap_or_default();
    let wide = (scale != 1.0).then(|| drawing.width(&said, Role::Label) * scale);
    let mut said = text(at.x, at.y, said, 12.0 * scale, 500.0, token("foreground"));
    said.width = wide;
    items.push(said.part("label"));
    items
}

/// `FRAME_LINE`: the line of a frame, which the canvas has around the frame's room: a live
/// picture's names stand so much further in.
const FRAME_LINE: f64 = 2.0;

/// The lines of the page a frame's name and its kind stand in (`linesOfFrame`).
const FRAME_NAME: f64 = 20.0;
const FRAME_SMALL: f64 = 16.0;

fn frame_line(drawing: &Drawing) -> f64 {
    drawing.live.map_or(0.0, |_| FRAME_LINE)
}

/// `grown`: what stands on a frame drawn `scale` times as large, as if what is at `from` had gone to
/// `to`.
fn grown(items: Vec<Item>, scale: f64, from: Point, to: Point) -> Item {
    let mut group = Item::group(items).at(to.x - scale * from.x, to.y - scale * from.y);
    group.scale = Some(scale);
    group
}

/// `boundary`: the boundary of the opened box: dashed, its kind's sign, its name and its kind.
/// `name`: how large its name is far out and whether its kind has room beside it, or nothing where
/// neither has.
pub(crate) fn boundary(
    frame: &Boundary,
    drawing: &Drawing,
    name: Option<BoundaryName>,
) -> Vec<Item> {
    let line = frame_line(drawing);
    let colour = kind_token(&frame.kind);
    let name_width = drawing.width(&frame.name, Role::BoundaryName);
    let (x, y) = (frame.x + line + 20.0, frame.y + line + 28.0);
    let around = Item::rect(
        frame.x + 1.0,
        frame.y + 1.0,
        frame.width - 2.0,
        frame.height - 2.0,
    )
    .r(22.0)
    .fill(token("foreground"))
    .fill_opacity(0.02)
    .stroke(MUTED)
    .stroke_opacity(0.45)
    .stroke_width(2.0)
    .dash("6 4");
    let Some(shown) = name else {
        return vec![around];
    };
    let mut items = vec![
        Item::rect(x, y - 12.0, 24.0, 24.0)
            .part("kind")
            .r(8.0)
            .fill(colour.clone())
            .fill_opacity(0.14),
        kind_icon(&frame.kind, x + 5.0, y - 7.0, 14.0, colour).part("kind"),
        text(
            x + 32.0,
            y,
            frame.name.clone(),
            14.0,
            600.0,
            token("foreground"),
        )
        .in_line(drawing.line(FRAME_NAME))
        .part("title")
        .anchor("start"),
    ];
    if shown.kind {
        items.push(
            text(
                x + 32.0 + name_width + 8.0,
                y,
                frame.tag.clone(),
                12.0,
                400.0,
                MUTED,
            )
            .in_line(drawing.line(FRAME_SMALL))
            .part("type")
            .anchor("start"),
        );
    }
    // A deployment node's instance count after its kind (J84).
    let instances = frame.instances.as_deref().filter(|i| !i.is_empty());
    if let Some(instances) = instances.filter(|_| shown.kind) {
        let count = text(
            x + 32.0 + name_width + 8.0 + drawing.width(&frame.tag, Role::Small) + 8.0,
            y,
            format!("x{instances}"),
            12.0,
            600.0,
            MUTED,
        )
        .in_line(drawing.line(FRAME_SMALL))
        .part("instances")
        .anchor("start");
        items.push(match drawing.live {
            Some(_) => count.mono(),
            None => count,
        });
    }
    if shown.scale != 1.0 {
        let from = Point { x, y: y - 12.0 };
        items = vec![grown(items, shown.scale, from, from)];
    }
    items.insert(0, around);
    items
}

/// The colour of a group's frame: its own, or its style's.
fn group_colour(frame: &SceneGroup) -> Option<Paint> {
    let own = frame.colour.as_ref().filter(|colour| !colour.is_empty());
    let its = |style: &Value| style.get("colour").filter(|c| truthy(Some(c))).cloned();
    match own {
        Some(colour) => Some(Paint::Line(colour.clone())),
        None => {
            let colour = frame.style.as_ref().and_then(its)?;
            Some(Paint::Colour(value_string(&colour)))
        }
    }
}

/// A group's name on the canvas (`.card-group` in assets/main.css): how far under the frame's line
/// it starts, its lines and the room around them (`GROUP`).
const GROUP_RADIUS: f64 = 18.0;
const GROUP_LEFT: f64 = 6.0;
const GROUP_TOP: f64 = 6.0;
const GROUP_NAME: f64 = 15.0;
const GROUP_TYPE: f64 = 12.5;
const GROUP_PAD_X: f64 = 6.0;
const GROUP_PAD_Y: f64 = 2.0;

/// `groupFill`: the fill of a group's frame, which lies under the lines and the cards on the
/// canvas; none where it has none of its own.
pub(crate) fn group_fill(frame: &SceneGroup) -> Option<Item> {
    let opacity = frame.opacity?;
    let ground = Item::rect(frame.x, frame.y, frame.width, frame.height);
    let colour = group_colour(frame).unwrap_or(MUTED);
    let ground = ground.r(GROUP_RADIUS).fill(colour);
    Some(ground.fill_opacity(opacity / 100.0))
}

/// `groupFrame`: a group's frame as the canvas draws it (.card-group): dashed, its name at the top left;
/// `far`: so many times as large, its button so far under the frame's line (`frame_names.rs`).
pub(crate) fn group_frame(frame: &SceneGroup, drawing: &Drawing, far: Option<(f64, f64)>) -> Item {
    let live = drawing.live.is_some();
    let style = frame.style.as_ref();
    // A cloud's frame has its icon at the top left; the name stands after it.
    let icon = style
        .and_then(|s| s.get("icon"))
        .map(value_string)
        .filter(|icon| drawing.has_icon(icon));
    let indent = if icon.is_some() { 26.0 } else { 0.0 };
    let colour = group_colour(frame);
    // The canvas's border, 1.5 px thick in a colour, is around the frame's room.
    let edge = match (live, &colour) {
        (false, _) => 0.0,
        (true, Some(_)) => 1.5,
        (true, None) => 1.0,
    };
    let (inset, radius) = if live {
        (edge / 2.0, GROUP_RADIUS - edge / 2.0)
    } else {
        (0.5, 16.0)
    };
    // The name has the frame's width less the room of its × on the canvas, and its own padding.
    let room = frame.width - 2.0 * edge - 48.0 - indent;
    let x = frame.x + edge + 12.0 + indent;
    let y = if live {
        frame.y + edge + GROUP_TOP + GROUP_NAME / 2.0
    } else {
        frame.y + 12.0
    };
    let mut outline = Item::rect(
        frame.x + inset,
        frame.y + inset,
        frame.width - 2.0 * inset,
        frame.height - 2.0 * inset,
    )
    .r(radius);
    // A fill of its own lies under the lines and the cards on the canvas (`group_fill`), its frame
    // over them.
    outline = match (frame.opacity, &colour) {
        (Some(_), _) if live => outline.fill(Paint::None),
        (Some(opacity), _) => outline
            .fill(colour.clone().unwrap_or(MUTED))
            .fill_opacity(opacity / 100.0),
        (None, Some(colour)) => {
            let tinted = style.is_some_and(|s| truthy(s.get("tinted")));
            outline
                .fill(colour.clone())
                .fill_opacity(if tinted { 0.07 } else { 0.0 })
        }
        (None, None) => outline.fill(token("foreground")).fill_opacity(0.025),
    };
    match &colour {
        Some(colour) => {
            outline = outline.stroke(colour.clone()).stroke_width(1.5);
            match style {
                None => outline = outline.dash("4 3"),
                Some(s) if truthy(s.get("dashed")) => outline = outline.dash("6 4"),
                Some(_) => {}
            }
        }
        None => outline = outline.stroke(MUTED).stroke_opacity(0.55).dash("4 3"),
    }
    // From half on the fill the name is in the ink of the page; the canvas has it on its own
    // colour there.
    let strong = frame.opacity.unwrap_or(0.0) >= 50.0;
    let ink = match &colour {
        Some(colour) if live || !strong => colour.clone(),
        _ => token("foreground"),
    };
    let name = drawing.cut(&frame.name, room, Role::GroupName);
    let kind = frame.group_type.as_deref().filter(|t| !t.is_empty());
    let kind = kind.map(|kind| drawing.cut(&format!("[{kind}]"), room, Role::Inside));
    let mut items = Vec::new();
    if let Some(icon) = icon {
        let (x, y) = (frame.x + edge + 6.0, frame.y + edge + 6.0);
        let mut image = Item::image(&icon, x, y, 24.0, 24.0).part("icon");
        image.title = drawing.live.map(|live| (live.icon_title)(&icon));
        image.tile = drawing.live.map(|_| Tile { pad: 1.0, r: 6.0 });
        items.push(image);
    }
    if live && strong {
        let typed = |kind: &Cut| drawing.width(&kind.text, Role::Inside);
        let wide = js_max(
            drawing.width(&name.text, Role::GroupName),
            kind.as_ref().map_or(0.0, typed),
        );
        let tall = GROUP_NAME + if kind.is_some() { GROUP_TYPE } else { 0.0 };
        items.push(
            Item::rect(
                x - GROUP_PAD_X,
                y - GROUP_NAME / 2.0 - GROUP_PAD_Y,
                wide + 2.0 * GROUP_PAD_X,
                tall + 2.0 * GROUP_PAD_Y,
            )
            .part("title")
            .r(8.0)
            .fill(token("canvas"))
            .fill_opacity(0.88),
        );
    }
    items.push(
        text_cut(x, y, name, 12.0, 600.0, ink)
            .in_line(drawing.line(GROUP_NAME))
            .part("title")
            .anchor("start"),
    );
    if let Some(kind) = kind {
        let down = if live {
            (GROUP_NAME + GROUP_TYPE) / 2.0
        } else {
            13.0
        };
        items.push(
            text_cut(x, y + down, kind, 10.0, 400.0, MUTED)
                .in_line(drawing.line(GROUP_TYPE))
                .part("type")
                .anchor("start"),
        );
    }
    if let Some((scale, top)) = far {
        let at = |down: f64| Point {
            x: frame.x + edge + GROUP_LEFT,
            y: frame.y + edge + down,
        };
        items = vec![grown(items, scale, at(GROUP_TOP - GROUP_PAD_Y), at(top))];
    }
    items.insert(0, outline);
    Item::group(items).data("group", "")
}

/// `enclosingFrame`: the boundary of the box around the opened one (J96): dashed, no fill, its
/// name and kind at its top.
pub(crate) fn enclosing_frame(frame: &SceneEnclosing, drawing: &Drawing) -> Item {
    let (x, y) = (frame.x + frame_line(drawing) + 16.0, frame.y + 24.0);
    Item::group(vec![
        Item::rect(
            frame.x + 1.0,
            frame.y + 1.0,
            frame.width - 2.0,
            frame.height - 2.0,
        )
        .r(28.0)
        .fill(Paint::None)
        .stroke(MUTED)
        .stroke_opacity(0.55)
        .stroke_width(2.0)
        .dash("6 4"),
        kind_icon(&frame.kind, x, y - 7.0, 14.0, MUTED).part("kind"),
        text(
            x + 22.0,
            y,
            frame.name.clone(),
            14.0,
            600.0,
            token("foreground"),
        )
        .in_line(drawing.line(FRAME_NAME))
        .part("title")
        .anchor("start"),
        text(
            x + 22.0 + drawing.width(&frame.name, Role::BoundaryName) + 8.0,
            y,
            frame.tag.clone(),
            12.0,
            400.0,
            MUTED,
        )
        .in_line(drawing.line(FRAME_SMALL))
        .part("type")
        .anchor("start"),
    ])
    .data("enclosing", frame.name.clone())
}

/// `arrowheadsOf`: the arrowheads the lines of a scene may end in: the plain line's always, the
/// frame's, and one of each colour a line has.
pub(crate) fn arrowheads_of(scene: &Scene) -> Vec<Arrowhead> {
    let to_frame = |c: &SceneConnector| c.to_frame.unwrap_or(false);
    let mut heads = vec![Arrowhead {
        head: "closed",
        paint: MUTED,
    }];
    if scene.connectors.iter().any(to_frame) {
        heads.push(Arrowhead {
            head: "open",
            paint: token("foreground"),
        });
    }
    for colour in LINE_COLOURS {
        if scene
            .connectors
            .iter()
            .any(|c| !to_frame(c) && c.colour.as_deref() == Some(*colour))
        {
            heads.push(Arrowhead {
                head: "closed",
                paint: Paint::Line((*colour).to_string()),
            });
        }
    }
    heads
}
