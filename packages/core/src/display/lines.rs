//! The connectors and frames of a picture, as drawing.ts draws them after
//! canvas/ConnectionEdge.vue: a line with its arrowhead or its UML or SysML ends, its label on the
//! canvas's colour; the boundary of an opened box, the frames of groups, the boundary around the
//! opened one; and the arrowheads the picture's lines may end in.

use serde_json::Value;

use crate::boxes::LINE_COLOURS;
use crate::js::value_string;
use crate::scene::frames::Boundary;
use crate::scene::{Scene, SceneConnector, SceneEnclosing, SceneGroup};
use crate::text::roles::Role;

use super::cards::kind_icon;
use super::signs::{
    LabelBox, assembly_sign, sysml_dashed, sysml_ends, sysml_flow_marks, truthy, uml_dashed,
    uml_ends,
};
use super::{Arrowhead, Bounds, Drawing, Item, MUTED, Paint, kind_token, text, text_cut, token};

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

/// `labelBox`: where a connector's label stands, none for a line without one.
fn label_box(connector: &SceneConnector, drawing: &Drawing) -> Option<LabelBox> {
    let label = connector.label.as_deref().filter(|l| !l.is_empty())?;
    let at = connector.label_at?;
    let width = drawing.width(label, Role::Label) + 2.0 * LABEL_PAD_X;
    Some(LabelBox {
        x: at.x - width / 2.0,
        y: at.y - LABEL_HEIGHT / 2.0,
        width,
        height: LABEL_HEIGHT,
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
    if let Some(b) = label_box(c, drawing) {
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

/// `connector`: a line as the canvas draws it, its ends, an assembly's ball and socket, its label.
pub(crate) fn connector(c: &SceneConnector, drawing: &Drawing) -> Vec<Item> {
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
    let label = label_box(c, drawing);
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
            .r(LABEL_RADIUS)
            .fill(token("canvas")),
    );
    items.push(
        text(
            at.x,
            at.y,
            c.label.clone().unwrap_or_default(),
            12.0,
            500.0,
            token("foreground"),
        )
        .part("label"),
    );
    items
}

/// `boundary`: the boundary of the opened box: dashed, its kind's sign, its name and its kind.
pub(crate) fn boundary(frame: &Boundary, drawing: &Drawing) -> Vec<Item> {
    let colour = kind_token(&frame.kind);
    let name_width = drawing.width(&frame.name, Role::BoundaryName);
    let (x, y) = (frame.x + 20.0, frame.y + 28.0);
    let mut items = vec![
        Item::rect(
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
        .dash("6 4"),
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
        .part("title")
        .anchor("start"),
        text(
            x + 32.0 + name_width + 8.0,
            y,
            frame.tag.clone(),
            12.0,
            400.0,
            MUTED,
        )
        .part("type")
        .anchor("start"),
    ];
    // A deployment node's instance count after its kind (J84).
    if let Some(instances) = frame.instances.as_deref().filter(|i| !i.is_empty()) {
        items.push(
            text(
                x + 32.0 + name_width + 8.0 + drawing.width(&frame.tag, Role::Small) + 8.0,
                y,
                format!("x{instances}"),
                12.0,
                600.0,
                MUTED,
            )
            .part("instances")
            .anchor("start"),
        );
    }
    items
}

/// `groupFrame`: a group's frame as the canvas draws it (.card-group): dashed, its name at the top left.
pub(crate) fn group_frame(frame: &SceneGroup, drawing: &Drawing) -> Item {
    let style = frame.style.as_ref();
    // A cloud's frame has its icon at the top left; the name stands after it.
    let icon = style
        .and_then(|s| s.get("icon"))
        .map(value_string)
        .filter(|icon| drawing.has_icon(icon));
    let indent = if icon.is_some() { 26.0 } else { 0.0 };
    // The name has the frame's width less the room of its × on the canvas, and its own padding.
    let room = frame.width - 48.0 - indent;
    let (x, y) = (frame.x + 12.0 + indent, frame.y + 12.0);
    let style_colour = style
        .and_then(|s| s.get("colour"))
        .filter(|c| truthy(Some(c)))
        .map(value_string);
    let colour = match (&frame.colour, style_colour) {
        (Some(colour), _) if !colour.is_empty() => Some(Paint::Line(colour.clone())),
        (_, Some(colour)) => Some(Paint::Colour(colour)),
        _ => None,
    };
    let fill = frame
        .opacity
        .map(|opacity| (colour.clone().unwrap_or(MUTED), opacity / 100.0));
    let mut outline = Item::rect(
        frame.x + 0.5,
        frame.y + 0.5,
        frame.width - 1.0,
        frame.height - 1.0,
    )
    .r(16.0);
    match &colour {
        Some(colour) => {
            let tinted = style.is_some_and(|s| truthy(s.get("tinted")));
            let (paint, opacity) = fill
                .clone()
                .unwrap_or((colour.clone(), if tinted { 0.07 } else { 0.0 }));
            outline = outline
                .fill(paint)
                .fill_opacity(opacity)
                .stroke(colour.clone())
                .stroke_width(1.5);
            match style {
                None => outline = outline.dash("4 3"),
                Some(s) if truthy(s.get("dashed")) => outline = outline.dash("6 4"),
                Some(_) => {}
            }
        }
        None => {
            let (paint, opacity) = fill.clone().unwrap_or((token("foreground"), 0.025));
            outline = outline
                .fill(paint)
                .fill_opacity(opacity)
                .stroke(MUTED)
                .stroke_opacity(0.55)
                .dash("4 3");
        }
    }
    // From half on the fill the name is in the ink of the page, where it stands on the canvas's colour.
    let ink = match &colour {
        Some(colour) if frame.opacity.unwrap_or(0.0) < 50.0 => colour.clone(),
        _ => token("foreground"),
    };
    let mut items = vec![outline];
    if let Some(icon) = icon {
        let mut image = Item::image(&icon, frame.x + 6.0, frame.y + 6.0, 24.0, 24.0).part("icon");
        image.title = drawing.live.map(|title| title(&icon));
        items.push(image);
    }
    items.push(
        text_cut(
            x,
            y,
            drawing.cut(&frame.name, room, Role::GroupName),
            12.0,
            600.0,
            ink,
        )
        .part("title")
        .anchor("start"),
    );
    if let Some(kind) = frame.group_type.as_deref().filter(|t| !t.is_empty()) {
        items.push(
            text_cut(
                x,
                y + 13.0,
                drawing.cut(&format!("[{kind}]"), room, Role::Inside),
                10.0,
                400.0,
                MUTED,
            )
            .part("type")
            .anchor("start"),
        );
    }
    Item::group(items).data("group", "")
}

/// `enclosingFrame`: the boundary of the box around the opened one (J96): dashed, no fill, its
/// name and kind at its top.
pub(crate) fn enclosing_frame(frame: &SceneEnclosing, drawing: &Drawing) -> Item {
    let (x, y) = (frame.x + 16.0, frame.y + 24.0);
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
