//! The cards of a picture, as drawing.ts draws them after canvas/ObjectNode.vue: a card with its
//! name, text and type; a code element's class box; a UML classifier and a SysML element with
//! their compartments; a table; the signs of control nodes and junctions; a node of an
//! interaction overview; a port; the lollipops and sockets of interfaces; a badge of a perspective.

use serde_json::Value;

use crate::js::{is_space, value_string};
use crate::scene::SceneCard;
use crate::scene::cards::CardData;
use crate::scene::frames::sysml_keyword_of;
use crate::scene::geometry::js_max;
use crate::scene::key::{drawn_as_classifier, drawn_as_sysml, drawn_in_sysml_outline};
use crate::scene::shapes::{ICON_NODE_TOP, Look, box_shape, icon_node_size};
use crate::sysml_data;
use crate::text::roles::Role;
use crate::uml::{Side, control_node_size, vertex_size};

use super::notation::{
    card_type, code_badge, constraint_text, guillemets, instance_title, is_abstract_code,
    is_instance, is_junction, junction_title, print_attribute, print_operation, print_slot,
    sysml_compartments_of, sysml_corners, sysml_subject_frame, tagged_value_rows, typed_name,
    uml_keywords,
};
use super::signs::{activity_sign, interface_signs, port_arrow_path, port_arrows, truthy};
use super::{Bounds, Drawing, Item, MUTED, Paint, kind_token, n, text, token};

/// Card layout: canvas/ObjectNode.vue in pixels (`CARD`).
const RADIUS: f64 = 14.0;
const PAD_X: f64 = 12.0;
const PAD_TOP: f64 = 16.0;
const PAD_BOTTOM: f64 = 8.0;
const NAME_LINE: f64 = 18.75;
const DESCRIPTION_GAP: f64 = 4.0;
const DESCRIPTION_LINE: f64 = 15.125;
const TYPE_LINE: f64 = 12.5;
const ICON: f64 = 26.0;
const ICON_STEP: f64 = 18.0;
const FIGURE: f64 = 28.0;

/// How many names of what runs inside a node its card shows (`INSIDE_SHOWN`).
const INSIDE_SHOWN: usize = 4;

fn uml_metaclass(card: &CardData) -> Option<&str> {
    card.uml.as_ref()?.get("metaclass")?.as_str()
}

fn sysml_metaclass(card: &CardData) -> Option<&str> {
    sysml_data::metaclass(card.sysml.as_ref())
}

/// A field's list of the model, as many as it has.
fn list<'v>(value: &'v Value, key: &str) -> &'v [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// `x?.length` as JavaScript tests it: a list or a text with something in it.
fn has_length(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Array(items)) => !items.is_empty(),
        Some(Value::String(said)) => !said.is_empty(),
        _ => false,
    }
}

/// `kindIcon`: a kind's icon, `size` px wide, its top-left corner at x, y.
pub(crate) fn kind_icon(kind: &str, x: f64, y: f64, size: f64, colour: Paint) -> Item {
    Item::shape(format!("kind:{kind}"), x, y, size / 24.0)
        .fill(Paint::None)
        .stroke(colour)
        .stroke_width(2.0)
        .cap_round()
        .join_round()
}

/// `cardFill`: a card's own colour, or the one given.
fn card_fill(card: &CardData, otherwise: Paint) -> Paint {
    match &card.fill {
        Some(fill) => Paint::Fill(fill.clone()),
        None => otherwise,
    }
}

/// A rectangle of a card's outline, half a pixel in, as the canvas strokes it.
fn outline_rect(card: &SceneCard) -> Item {
    Item::rect(
        card.x + 0.5,
        card.y + 0.5,
        card.width - 1.0,
        card.height - 1.0,
    )
}

/// `cornered`: the first rectangle with corners of `from` in drawing order, with corners of `to`.
fn cornered(items: &mut [Item], from: f64, to: f64) {
    fn walk(items: &mut [Item], from: f64, to: f64) -> bool {
        for item in items {
            if item.kind == "rect" && item.r == Some(from) {
                item.r = Some(to);
                return true;
            }
            if let Some(inner) = item.items.as_mut()
                && walk(inner, from, to)
            {
                return true;
            }
        }
        false
    }
    walk(items, from, to);
}

/// `isPort`: a UML port, a SysML port usage or a SysML parameter's pin.
fn is_port(card: &CardData) -> bool {
    uml_metaclass(card) == Some("Port")
        || sysml_metaclass(card) == Some("PortUsage")
        || sysml_data::is_pin(card.sysml.as_ref())
}

/// A SysML element that is no UML one.
fn sysml_only(card: &CardData) -> Option<&Value> {
    if card.uml.is_some() {
        return None;
    }
    card.sysml.as_ref()
}

/// `portName`: a UML port says its type (J109), a SysML port usage its type and multiplicity (J140).
fn port_name(card: &CardData) -> String {
    match sysml_only(card) {
        Some(sysml) => crate::sysml::title(&card.name, Some(sysml)),
        None => typed_name(&card.name, card.uml.as_ref()),
    }
}

/// The side of the border a port's interfaces come out of.
fn interface_side(card: &CardData) -> Option<Side> {
    is_port(card).then(|| card.port_side.unwrap_or(Side::Right))
}

/// How far a card reaches: its box, a person's figure over it, a port's name, its interfaces' names.
pub(crate) fn grow_by_card(bounds: &mut Bounds, c: &SceneCard, drawing: &Drawing) {
    bounds.grow(c.x, c.y, c.width, c.height);
    let card = &c.data;
    if card.kind == "person" {
        bounds.grow(c.x, c.y - FIGURE / 2.0 - 2.0, 0.0, 0.0);
    }
    // A port's name and the lollipops and sockets of a card (J109) reach out of it.
    if is_port(card) {
        let name = drawing.width(&port_name(card), Role::Description);
        bounds.grow(
            c.x - name - 3.0,
            c.y - 16.0,
            c.width + 2.0 * (name + 3.0),
            c.height + 32.0,
        );
    }
    let Some(uml) = card.uml.as_ref() else {
        return;
    };
    if !has_length(uml.get("provided")) && !has_length(uml.get("required")) {
        return;
    }
    for sign in interface_signs(c.width, c.height, uml, interface_side(card)) {
        let said = drawing.width(&sign.name, Role::Description);
        let left = match sign.label.anchor {
            "start" => sign.label.x,
            "end" => sign.label.x - said,
            _ => sign.label.x - said / 2.0,
        };
        bounds.grow(c.x + left, c.y + sign.label.y - 10.0, said, 20.0);
    }
}

/// `card`: a card as it is drawn. A port is its small square; a part says its type and
/// multiplicity; a component has its icon; each with the lollipops and sockets of its interfaces.
pub(crate) fn card(shown: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    if is_port(&shown.data) {
        let mut items = vec![port_card(shown)];
        items.extend(interfaces_of(shown));
        return items;
    }
    let mut items = if uml_metaclass(&shown.data) == Some("Property") {
        let mut typed = shown.clone();
        typed.data.name = typed_name(&shown.data.name, shown.data.uml.as_ref());
        card_itself(&typed, drawing)
    } else {
        card_itself(shown, drawing)
    };
    if uml_metaclass(&shown.data) == Some("Component") && drawn_as_classifier(&shown.data) {
        items.push(
            Item::path(COMPONENT_ICON)
                .data("component-icon", "")
                .at(shown.x + shown.width - 22.0, shown.y + 8.0)
                .fill(Paint::None)
                .stroke(MUTED)
                .stroke_width(1.2),
        );
    }
    items.extend(interfaces_of(shown));
    items
}

/// UML's sign of a component (`COMPONENT_ICON`).
const COMPONENT_ICON: &str = "M4 1.5H13V12.5H4ZM1.5 3.5H6.5V6H1.5ZM1.5 8H6.5V10.5H1.5Z";
/// UML's sign of an artifact (`ARTIFACT_SIGN`).
const ARTIFACT_SIGN: &str = "M1.5 0.5h6l4 4v9h-10zM7.5 0.5v4h4";
/// UML's rake of a call behavior action (`RAKE`).
const RAKE: &str = "M6 1V11M1 11V6H11V11";

/// `METACLASS_SHAPE`: the outline a box has by its UML metaclass.
fn metaclass_shape(metaclass: Option<&str>) -> Option<&'static str> {
    match metaclass? {
        "Node" | "ExecutionEnvironment" => Some("cube"),
        "Package" | "Profile" => Some("folder"),
        _ => None,
    }
}

/// `sysmlSign`: the sign a SysML box is drawn as, alone: a control node UML's sign for it, a
/// junction a diamond.
fn sysml_sign(metaclass: Option<&str>) -> Option<&'static str> {
    if is_junction(metaclass) {
        return Some("DecisionNode");
    }
    Some(match metaclass? {
        "StartNode" => "InitialNode",
        "DoneNode" => "ActivityFinalNode",
        "ForkNode" => "ForkNode",
        "JoinNode" => "JoinNode",
        "DecisionNode" => "DecisionNode",
        "MergeNode" => "MergeNode",
        _ => return None,
    })
}

fn shaped(card: &CardData) -> bool {
    card.shape.as_deref().is_some_and(|s| !s.is_empty())
}

fn card_itself(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    // A classifier (issue #41): unless it has an outline of its own or is a person that is an actor.
    if drawn_as_classifier(data) || (!shaped(data) && is_instance(uml_metaclass(data))) {
        return uml_card(card, drawing);
    }
    // A SysML element (J140): unless it has an outline of its own (a package's folder).
    if drawn_as_sysml(data) {
        return sysml_card(card, drawing);
    }
    // A control node of a UML activity (J106) is its sign alone.
    if data.uml.is_some() && !shaped(data) && control_node_size(data.uml.as_ref()).is_some() {
        return vec![control_node(card, uml_metaclass(data).unwrap_or_default())];
    }
    // So is a control node of SysML (SysML 6/10), by UML's sign for it; and the junction of an
    // n-ary connection (SysML 4/10), a diamond with its name and type below it.
    let sign = match sysml_only(data) {
        Some(_) if !shaped(data) => sysml_sign(sysml_metaclass(data)),
        _ => None,
    };
    if let Some(sign) = sign {
        let sysml = data.sysml.as_ref().expect("a SysML element");
        let title = if is_junction(sysml_metaclass(data)) {
            junction_title(&data.name, sysml)
        } else {
            String::new()
        };
        let mut items = vec![control_node(card, sign)];
        if !title.is_empty() {
            items.push(
                Item::raw_text(
                    card.x + card.width / 2.0,
                    card.y + card.height + 13.0,
                    title,
                    super::Font {
                        family: None,
                        size: 11.0,
                        weight: None,
                    },
                )
                .anchor("middle")
                .fill(token("foreground")),
            );
        }
        return vec![
            Item::group(items).data(
                "sysml-node",
                sysml_metaclass(data)
                    .map(str::to_string)
                    .unwrap_or_default(),
            ),
        ];
    }
    if let Some(node @ ("ObjectNode" | "CallBehaviorAction")) = uml_metaclass(data) {
        return activity_card(card, node, drawing);
    }
    if !shaped(data)
        && let Some(tag) = super::notation::frame_tag(uml_metaclass(data))
    {
        return interaction_card(card, tag, drawing);
    }
    if data.kind == "code" {
        return code_card(card, drawing);
    }
    if data.shape.as_deref() == Some("table") {
        return table_card(card, drawing);
    }
    plain_card(card, drawing)
}

/// The icons of a card its reader has pictures of.
fn icons_of<'c>(card: &'c CardData, drawing: &Drawing) -> Vec<&'c String> {
    card.icons
        .iter()
        .filter(|icon| drawing.has_icon(icon))
        .collect()
}

/// A card as any: its outline, its name, icons and keywords, what runs inside it, its text and its type.
fn plain_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let outline = data
        .shape
        .as_deref()
        .filter(|s| !s.is_empty())
        .and_then(|shape| box_shape(shape, card.width - 1.0, card.height - 1.0));
    let is_note = outline.as_ref().is_some_and(|o| o.look == Some(Look::Note));
    let fill = card_fill(
        data,
        if is_note {
            token("note")
        } else if data.external {
            token("muted")
        } else {
            token("card")
        },
    );
    // A device of a network is drawn darker: its sign says what it is.
    let stroke = if outline.as_ref().is_some_and(|o| o.strong) {
        MUTED
    } else {
        token("border")
    };
    let inset = outline.as_ref().map(|o| &o.inset);
    let pad_left = js_max(PAD_X, inset.map_or(0.0, |i| i.left + 8.0));
    let pad_right = js_max(PAD_X, inset.map_or(0.0, |i| i.right + 8.0));
    let pad_top = js_max(PAD_TOP, inset.map_or(0.0, |i| i.top + 6.0));
    let pad_bottom = js_max(PAD_BOTTOM, inset.map_or(0.0, |i| i.bottom + 4.0));
    let inner = card.width - pad_left - pad_right;
    let middle = card.x + pad_left + inner / 2.0;
    let icons = icons_of(data, drawing);
    // An icon node (J76) has its icon large over the name, in the room its outline keeps.
    let icon_node = data.shape.as_deref() == Some("icon");
    let icons_room = if !icons.is_empty() && !icon_node {
        icons.len() as f64 * ICON_STEP + 14.0
    } else {
        0.0
    };
    let mut items = vec![match &outline {
        Some(outline) => {
            let mut parts = Vec::new();
            if outline.look != Some(Look::None) {
                parts.push(
                    Item::path(outline.outline.clone())
                        .fill(if outline.look == Some(Look::Solid) {
                            token("border")
                        } else {
                            fill.clone()
                        })
                        .stroke(if outline.look == Some(Look::Ground) || is_note {
                            Paint::None
                        } else {
                            stroke.clone()
                        }),
                );
            }
            for line in &outline.lines {
                parts.push(
                    Item::path(line.clone())
                        .fill(Paint::None)
                        .stroke(stroke.clone()),
                );
            }
            for dot in outline.filled.iter().flatten() {
                parts.push(Item::path(dot.clone()).fill(MUTED).stroke(Paint::None));
            }
            Item::group(parts).at(card.x + 0.5, card.y + 0.5)
        }
        None => outline_rect(card)
            .r(RADIUS)
            .fill(fill.clone())
            .stroke(token("border")),
    }];
    if data.stuck_on.is_some() {
        items.push(
            Item::circle(card.x + card.width / 2.0, card.y + 2.0, 8.0)
                .data("pin", "")
                .fill(token("note-pin")),
        );
    }
    if data.kind == "person" {
        let x = middle - FIGURE / 2.0;
        let y = card.y - FIGURE / 2.0 - 2.0;
        items.push(
            Item::rect(x + 0.5, y + 0.5, FIGURE - 1.0, FIGURE - 1.0)
                .r(10.0)
                .fill(fill.clone())
                .stroke(token("border")),
        );
        items.push(kind_icon(
            "person",
            x + 6.0,
            y + 6.0,
            16.0,
            token("card-foreground"),
        ));
    }

    // A pseudostate or a final state (J105) is its sign alone.
    if vertex_size(data.uml.as_ref()).is_some() {
        return vec![Item::group(items)];
    }
    // An OCL constraint (UML 10/15, #42) says its OCL in braces, from the top left; no name.
    if let Some(constraint) = constraint_text(data.uml.as_ref()) {
        items.extend(constraint_lines(
            card,
            &constraint,
            inner,
            pad_left,
            pad_top,
            pad_bottom,
            drawing,
        ));
        return vec![Item::group(items).data("constraint", "")];
    }
    // A send or an accept in its own outline (SysML 6/10) says its title, `Stop() to driver`.
    let in_outline = drawn_in_sysml_outline(data);
    let title = if in_outline {
        crate::sysml::title(&data.name, data.sysml.as_ref())
    } else {
        data.name.clone()
    };
    let name = drawing.wrap(
        &title,
        js_max(inner - 2.0 * icons_room, 20.0),
        Some(2),
        Role::Name,
    );
    let name_height = name.len().max(1) as f64 * NAME_LINE;
    // What runs inside a deployment node, under its name (J83, #63).
    let inside = match data.inside.as_deref() {
        Some(inside) if !inside.is_empty() => inside_rows(inside, inner, drawing),
        _ => Vec::new(),
    };
    let inside_height = if inside.is_empty() {
        0.0
    } else {
        DESCRIPTION_GAP + inside.len() as f64 * INSIDE_ROW + (inside.len() - 1) as f64 * INSIDE_GAP
    };
    // The description as plain lines, as many as the card has room for, at least two.
    let room = card.height
        - pad_top
        - pad_bottom
        - TYPE_LINE
        - name_height
        - inside_height
        - DESCRIPTION_GAP;
    let most = js_max(
        if inside.is_empty() { 2.0 } else { 0.0 },
        (room / DESCRIPTION_LINE).floor(),
    );
    let lines: Vec<String> = match data.description.as_deref() {
        Some(said) if !said.is_empty() => drawing
            .plain_lines(said)
            .iter()
            .flat_map(|line| drawing.wrap(line, inner, None, Role::Description))
            .collect(),
        _ => Vec::new(),
    };
    let description: Vec<String> = if lines.len() as f64 <= most {
        lines
    } else if most == 0.0 {
        Vec::new()
    } else {
        // The last line takes what is left, as far as it goes.
        let kept = slice_at(most - 1.0, lines.len());
        let mut shown = lines[..kept].to_vec();
        shown.push(drawing.truncate(&lines[kept..].join(" "), inner, Role::Description));
        shown
    };
    let content = name_height
        + inside_height
        + if description.is_empty() {
            0.0
        } else {
            DESCRIPTION_GAP + description.len() as f64 * DESCRIPTION_LINE
        };
    let top = card.y + pad_top;
    let bottom = card.y + card.height - pad_bottom - TYPE_LINE;
    // An icon node's name stands right under its icon; other text in the middle of the card.
    let start = if icon_node {
        top
    } else {
        top + (bottom - top - content) / 2.0
    };
    for (i, line) in name.iter().enumerate() {
        items.push(text(
            middle,
            start + NAME_LINE * (i as f64 + 0.5),
            line.clone(),
            15.0,
            600.0,
            token("card-foreground"),
        ));
    }
    // A box in the outline its metaclass gives it says its keywords over its name (J110); so does
    // a send or an accept in SysML's (SysML 6/10).
    let keywords = match (&data.uml, &data.shape) {
        (Some(uml), Some(shape))
            if !shape.is_empty()
                && metaclass_shape(uml_metaclass(data)) == Some(shape.as_str()) =>
        {
            uml_keywords(uml)
        }
        _ => Vec::new(),
    };
    let sysml_said =
        in_outline.then(|| sysml_keyword_of(data.sysml.as_ref().expect("in SysML's outline")));
    if !keywords.is_empty() || sysml_said.is_some() {
        let said = drawing.truncate(
            &sysml_said.unwrap_or_else(|| guillemets(&keywords)),
            inner,
            Role::Keywords,
        );
        items.push(text(middle, start - 7.0, said, 10.5, 400.0, MUTED));
    }
    if icon_node {
        let size = icon_node_size(card.width - 1.0, card.height - 1.0);
        let (x, y) = (
            card.x + card.width / 2.0 - size / 2.0,
            card.y + ICON_NODE_TOP,
        );
        items.push(match icons.first() {
            Some(first) => Item::image(first, x, y, size, size),
            None => Item::rect(x + 1.0, y + 1.0, size - 2.0, size - 2.0)
                .r(10.0)
                .fill(Paint::None)
                .stroke(MUTED)
                .stroke_width(2.0)
                .dash("6 4"),
        });
    } else {
        for (i, icon) in icons.iter().enumerate() {
            items.push(Item::image(
                icon,
                card.x + pad_left + i as f64 * ICON_STEP,
                start + name_height / 2.0 - ICON / 2.0,
                ICON,
                ICON,
            ));
        }
    }
    if !inside.is_empty() {
        items.push(inside_list(
            &inside,
            middle,
            start + name_height + DESCRIPTION_GAP,
        ));
    }
    let below = start + name_height + inside_height + DESCRIPTION_GAP;
    for (i, line) in description.into_iter().enumerate() {
        items.push(text(
            middle,
            below + DESCRIPTION_LINE * (i as f64 + 0.5),
            line,
            11.0,
            400.0,
            MUTED,
        ));
    }
    let kind = card_type(data);
    // With an instance count the type keeps clear of it on both sides, still in the middle (J84).
    let count = data
        .instances
        .as_deref()
        .filter(|i| !i.is_empty())
        .map(|i| format!("x{i}"));
    let count_room = count
        .as_ref()
        .map_or(0.0, |count| 2.0 * (drawing.width(count, Role::Type) + 8.0));
    if !kind.is_empty() {
        items.push(
            text(
                middle,
                bottom + TYPE_LINE / 2.0,
                drawing.truncate(&kind, inner - count_room, Role::Type),
                10.0,
                400.0,
                MUTED,
            )
            .mono(),
        );
    }
    // A deployment node's instance count, bottom right (J84).
    if let Some(count) = count {
        items.push(
            text(
                card.x + card.width - 8.0,
                bottom + TYPE_LINE / 2.0,
                count,
                10.0,
                600.0,
                MUTED,
            )
            .mono()
            .anchor("end"),
        );
    }
    vec![Item::group(items)]
}

/// Where `slice(0, at)` of a list `len` long ends, for a whole `at` as JavaScript takes it.
fn slice_at(at: f64, len: usize) -> usize {
    if at.is_nan() {
        return 0;
    }
    if at < 0.0 {
        return len.saturating_sub((-at) as usize);
    }
    (at as usize).min(len)
}

/// `constraintLines`: the lines of a constraint's note, wrapped to its width, their indents kept,
/// as many as it has room for.
fn constraint_lines(
    card: &SceneCard,
    said: &str,
    width: f64,
    left: f64,
    top: f64,
    bottom: f64,
    drawing: &Drawing,
) -> Vec<Item> {
    const LINE: f64 = 15.0;
    let room = js_max(1.0, ((card.height - top - bottom) / LINE).floor());
    let mut lines: Vec<String> = Vec::new();
    for written in said.split('\n') {
        let indent = &written[..written.len() - written.trim_start_matches(is_space).len()];
        let pieces = drawing.wrap(
            crate::js::trim(written),
            js_max(width - drawing.width(indent, Role::Constraint), 20.0),
            None,
            Role::Constraint,
        );
        if pieces.is_empty() {
            lines.push(String::new());
        }
        for (at, piece) in pieces.into_iter().enumerate() {
            lines.push(if at == 0 {
                format!("{indent}{piece}")
            } else {
                piece
            });
        }
    }
    let shown = if lines.len() as f64 <= room {
        lines
    } else {
        let kept = slice_at(room - 1.0, lines.len());
        let mut shown = lines[..kept].to_vec();
        shown.push(drawing.truncate(&lines[kept..].join(" "), width, Role::Constraint));
        shown
    };
    shown
        .into_iter()
        .enumerate()
        .map(|(at, written)| {
            let mut item = text(
                card.x + left,
                card.y + top + LINE * (at as f64 + 0.5),
                written,
                11.0,
                400.0,
                token("foreground"),
            )
            .mono()
            .anchor("start");
            item.keep_spaces = Some(true);
            item
        })
        .collect()
}

/// A deployment node's Inside list (J83, `.card-inside` in assets/main.css).
const INSIDE_LINE: f64 = 12.0;
const INSIDE_PAD_X: f64 = 5.0;
const INSIDE_PAD_Y: f64 = 1.0;
const INSIDE_MORE: f64 = 2.0;
const INSIDE_GAP: f64 = 3.0;
const INSIDE_RADIUS: f64 = 6.0;
const INSIDE_ROWS: usize = 2;
const INSIDE_ROW: f64 = INSIDE_LINE + 2.0 * INSIDE_PAD_Y + 2.0;

/// A name of an Inside list as it is drawn: its text, its width, whether in a box.
struct InsideItem {
    text: String,
    width: f64,
    boxed: bool,
}

/// `insideRows`: the first few names, each in a box, and how many more there are, wrapped to a width.
fn inside_rows(inside: &[String], width: f64, drawing: &Drawing) -> Vec<Vec<InsideItem>> {
    let mut items: Vec<InsideItem> = inside
        .iter()
        .take(INSIDE_SHOWN)
        .map(|name| {
            let text = drawing.truncate(name, width - 2.0 * INSIDE_PAD_X - 2.0, Role::Inside);
            let width = drawing.width(&text, Role::Inside) + 2.0 * INSIDE_PAD_X + 2.0;
            InsideItem {
                text,
                width,
                boxed: true,
            }
        })
        .collect();
    if inside.len() > INSIDE_SHOWN {
        let more = format!("+{} more", inside.len() - INSIDE_SHOWN);
        let width = drawing.width(&more, Role::Inside) + 2.0 * INSIDE_MORE;
        items.push(InsideItem {
            text: more,
            width,
            boxed: false,
        });
    }
    let mut rows: Vec<Vec<InsideItem>> = Vec::new();
    for item in items {
        match rows.last_mut() {
            Some(row)
                if row
                    .iter()
                    .fold(0.0, |sum, one| sum + one.width + INSIDE_GAP)
                    + item.width
                    <= width =>
            {
                row.push(item);
            }
            _ => rows.push(vec![item]),
        }
    }
    rows.truncate(INSIDE_ROWS);
    rows
}

/// `insideList`: the rows of an Inside list drawn, from `top`, each centred on `middle`.
fn inside_list(rows: &[Vec<InsideItem>], middle: f64, top: f64) -> Item {
    let mut items = Vec::new();
    for (at, row) in rows.iter().enumerate() {
        let y = top + at as f64 * (INSIDE_ROW + INSIDE_GAP);
        let widths = row.iter().fold(0.0, |sum, one| sum + one.width);
        let mut x = middle - (widths + INSIDE_GAP * (row.len() as f64 - 1.0)) / 2.0;
        for item in row {
            if item.boxed {
                items.push(
                    Item::rect(x + 0.5, y + 0.5, item.width - 1.0, INSIDE_ROW - 1.0)
                        .r(INSIDE_RADIUS)
                        .fill(token("card"))
                        .stroke(token("border")),
                );
            }
            items.push(text(
                x + item.width / 2.0,
                y + INSIDE_ROW / 2.0,
                item.text.clone(),
                10.0,
                400.0,
                if item.boxed {
                    token("foreground")
                } else {
                    MUTED
                },
            ));
            x += item.width + INSIDE_GAP;
        }
    }
    Item::group(items).data("inside", "")
}

/// Class-box layout of a code element: `.object-card.is-code` in assets/main.css (`CODE`).
const CODE_RADIUS: f64 = 4.0;
const CODE_TYPE_TOP: f64 = 8.0;
const CODE_TYPE_LINE: f64 = 12.5;
const CODE_NAME_TOP: f64 = 3.0;
const CODE_NAME_LINE: f64 = 18.75;
const CODE_NAME_BOTTOM: f64 = 8.0;
const CODE_SIGN: f64 = 18.0;
const CODE_GAP: f64 = 6.0;
const CODE_PAD_Y: f64 = 6.0;
const CODE_MEMBER_LINE: f64 = 14.4375;
const CODE_RULE: f64 = 8.0;

/// `RULE`, `/^ {0,3}([-*_])(?: *\1){2,} *$/`: a line of Markdown that is a rule.
fn is_rule(line: &str) -> bool {
    let rest = line.trim_start_matches(' ');
    if line.len() - rest.len() > 3 {
        return false;
    }
    let mut chars = rest.chars();
    let Some(mark @ ('-' | '*' | '_')) = chars.next() else {
        return false;
    };
    let rest = chars.as_str();
    rest.chars().all(|c| c == ' ' || c == mark) && rest.chars().filter(|&c| c == mark).count() >= 2
}

/// A line across a card from border to border.
fn rule_across(card: &SceneCard, y: f64) -> Item {
    Item::line(card.x, y, card.x + card.width, y).stroke(token("border"))
}

/// `codeCard`: a code element as a class box: what it is in guillemets, its badge, the language's
/// icon and its name, a line, and its members from the left; a rule in the text a line across.
fn code_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let left = card.x + PAD_X;
    let inner = card.width - 2.0 * PAD_X;
    let bottom = card.y + card.height;
    let mut items = vec![
        outline_rect(card)
            .r(CODE_RADIUS)
            .fill(card_fill(data, token("card")))
            .stroke(token("border")),
    ];
    let kind = card_type(data);
    if !kind.is_empty() {
        items.push(
            text(
                card.x + card.width / 2.0,
                card.y + CODE_TYPE_TOP + CODE_TYPE_LINE / 2.0,
                drawing.truncate(&format!("«{kind}»"), inner, Role::Type),
                10.0,
                400.0,
                MUTED,
            )
            .mono(),
        );
    }
    // The badge, the icons and the name stand together in the middle.
    let icons = icons_of(data, drawing);
    let signs = (1.0 + icons.len() as f64) * (CODE_SIGN + CODE_GAP);
    let name = drawing.truncate(&data.name, inner - signs, Role::Name);
    let row = card.y + CODE_TYPE_TOP + CODE_TYPE_LINE + CODE_NAME_TOP + CODE_NAME_LINE / 2.0;
    let mut x = card.x + (card.width - signs - drawing.width(&name, Role::Name)) / 2.0;
    let colour = token("kind-code");
    items.push(
        Item::circle(x + CODE_SIGN / 2.0, row, CODE_SIGN / 2.0 - 0.5)
            .fill(colour.clone())
            .fill_opacity(0.14)
            .stroke(colour)
            .stroke_opacity(0.55),
    );
    items.push(
        text(
            x + CODE_SIGN / 2.0,
            row,
            code_badge(data.technology.as_deref()),
            10.0,
            600.0,
            token("card-foreground"),
        )
        .mono(),
    );
    x += CODE_SIGN + CODE_GAP;
    for icon in icons {
        items.push(Item::image(
            icon,
            x,
            row - CODE_SIGN / 2.0,
            CODE_SIGN,
            CODE_SIGN,
        ));
        x += CODE_SIGN + CODE_GAP;
    }
    items.push(
        text(x, row, name, 15.0, 600.0, token("card-foreground"))
            .anchor("start")
            .italic(is_abstract_code(data.technology.as_deref())),
    );
    let mut y = row + CODE_NAME_LINE / 2.0 + CODE_NAME_BOTTOM;
    items.push(rule_across(card, y));

    // The members, top to bottom, a rule of the text as a line between them; what the box has no
    // room for is left out, and an ellipsis in the last line says so.
    let mut said: Vec<Option<String>> = Vec::new();
    let mut part: Vec<&str> = Vec::new();
    let description = data.description.as_deref().unwrap_or("");
    for line in description.split('\n') {
        if !is_rule(line) {
            part.push(line);
        } else {
            said.extend(drawing.plain_lines(&part.join("\n")).into_iter().map(Some));
            said.push(None);
            part.clear();
        }
    }
    said.extend(drawing.plain_lines(&part.join("\n")).into_iter().map(Some));
    y += CODE_PAD_Y;
    let mut members: Vec<(String, f64)> = Vec::new();
    let mut cut = false;
    for item in said {
        let height = if item.is_none() {
            CODE_RULE
        } else {
            CODE_MEMBER_LINE
        };
        if y + height > bottom - 2.0 {
            cut = true;
            break;
        }
        match item {
            None => items.push(rule_across(card, y + CODE_RULE / 2.0)),
            Some(line) => members.push((line, y + CODE_MEMBER_LINE / 2.0)),
        }
        y += height;
    }
    if cut && let Some(last) = members.last_mut() {
        last.0 = "…".into();
    }
    for (line, y) in members {
        items.push(
            text(
                left,
                y,
                drawing.truncate(&line, inner, Role::Member),
                10.5,
                400.0,
                MUTED,
            )
            .mono()
            .anchor("start"),
        );
    }
    vec![Item::group(items)]
}

/// A UML classifier's layout: `.object-card.is-uml` and `.card-compartment` (`UML`).
const UML_RADIUS: f64 = 4.0;
const UML_PAD_X: f64 = 12.0;
const UML_KEYWORDS_TOP: f64 = 7.0;
const UML_KEYWORDS_LINE: f64 = 12.6;
const UML_NAME_TOP: f64 = 8.0;
const UML_NAME_AFTER_KEYWORDS: f64 = 1.0;
const UML_NAME_LINE: f64 = 18.75;
const UML_NAME_BOTTOM: f64 = 6.0;
const UML_ROW_X: f64 = 10.0;
const UML_ROW_PAD: f64 = 3.0;
const UML_ROW: f64 = 16.0;
const UML_LEAST: f64 = 9.0;
const UML_TEXT_PAD: f64 = 6.0;
const UML_TEXT_LINE: f64 = 15.125;
const UML_TYPE_LINE: f64 = 12.5;
const UML_TYPE_BOTTOM: f64 = 4.0;
/// Where a SysML compartment's rows start, clear of the ports on the card's sides.
const SYSML_ROW_X: f64 = 16.0;
/// The name line of a SysML compartment.
const COMPARTMENT_NAME_LINE: f64 = 14.0;

/// A row of a compartment: a feature as it is written, underlined when static, slanted when
/// abstract, with its pin.
#[derive(Default)]
struct Row {
    text: String,
    is_static: bool,
    is_abstract: bool,
    pin: Option<String>,
}

/// A compartment: what it holds, its rows, whether it says its name in its first line (SysML's).
struct Compartment {
    what: String,
    rows: Vec<Row>,
    titled: bool,
}

/// How a classifier is drawn: its corners, its keywords, its name and how it is set, its
/// compartments, an actor's figure.
struct ClassifierLook {
    radius: f64,
    keywords: Option<String>,
    name: String,
    italic: bool,
    underline: bool,
    compartments: Vec<Compartment>,
    figure: bool,
}

/// The stick figure of an actor (`STICK_FIGURE`).
const FIGURE_WIDTH: f64 = 24.0;
const FIGURE_HEIGHT: f64 = 32.0;
const FIGURE_PATH: &str = "M12 11V22M3 15H21M12 22L5 31M12 22L19 31";

/// `classifierParts`: a box drawn as a classifier is, UML's or SysML's (issue #41, J140).
fn classifier_parts(card: &SceneCard, look: ClassifierLook, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let inner = card.width - 2.0 * UML_PAD_X;
    let middle = card.x + card.width / 2.0;
    let kind = card_type(data);
    let bottom = card.y + card.height
        - if kind.is_empty() {
            0.0
        } else {
            UML_TYPE_LINE + UML_TYPE_BOTTOM + 2.0
        };
    let mut items = vec![
        outline_rect(card)
            .r(look.radius)
            .fill(card_fill(
                data,
                if data.external {
                    token("muted")
                } else {
                    token("card")
                },
            ))
            .stroke(token("border")),
    ];
    let mut y = card.y;
    // A SysML actor's stick figure over its keyword (SysML 7/10).
    if look.figure {
        y += 4.0;
        items.push(
            Item::group(vec![Item::circle(12.0, 6.0, 5.0), Item::path(FIGURE_PATH)])
                .data("stick-figure", "")
                .at(middle - FIGURE_WIDTH / 2.0, y)
                .fill(Paint::None)
                .stroke(token("card-foreground"))
                .stroke_width(1.5)
                .cap_round(),
        );
        y += FIGURE_HEIGHT;
    }
    match &look.keywords {
        Some(keywords) => {
            y += UML_KEYWORDS_TOP;
            let said = drawing.truncate(keywords, inner, Role::Keywords);
            items.push(text(
                middle,
                y + UML_KEYWORDS_LINE / 2.0,
                said,
                10.5,
                400.0,
                MUTED,
            ));
            y += UML_KEYWORDS_LINE + UML_NAME_AFTER_KEYWORDS;
        }
        None => y += UML_NAME_TOP,
    }
    let name = drawing.wrap(&look.name, inner, Some(2), Role::Name);
    for (i, line) in name.iter().enumerate() {
        items.push(
            text(
                middle,
                y + UML_NAME_LINE * (i as f64 + 0.5),
                line.clone(),
                15.0,
                600.0,
                token("card-foreground"),
            )
            .italic(look.italic)
            .underline(look.underline),
        );
    }
    y += name.len().max(1) as f64 * UML_NAME_LINE + UML_NAME_BOTTOM;

    for compartment in &look.compartments {
        if y >= bottom {
            break;
        }
        let mut drawn = vec![rule_across(card, y)];
        let top = y;
        let mut at = y + 1.0 + UML_ROW_PAD;
        // A SysML compartment says its name in its first line, slanted and muted.
        if compartment.titled && at + COMPARTMENT_NAME_LINE <= bottom {
            drawn.push(
                text(
                    middle,
                    at + COMPARTMENT_NAME_LINE / 2.0,
                    compartment.what.clone(),
                    10.0,
                    400.0,
                    MUTED,
                )
                .italic(true)
                .data("compartment-name", ""),
            );
            at += COMPARTMENT_NAME_LINE;
        }
        let row_x = if compartment.titled {
            SYSML_ROW_X
        } else {
            UML_ROW_X
        };
        for row in &compartment.rows {
            if at + UML_ROW > bottom {
                break;
            }
            drawn.push(
                text(
                    card.x + row_x,
                    at + UML_ROW / 2.0,
                    drawing.truncate(&row.text, card.width - 2.0 * row_x, Role::Description),
                    11.0,
                    400.0,
                    token("card-foreground"),
                )
                .anchor("start")
                .underline(row.is_static)
                .italic(row.is_abstract)
                .data("feature", ""),
            );
            // A parameter (SysML 6/10): a pin on the border at its row, `in` left, `out` right.
            if let Some(pin) = &row.pin {
                let xs: Vec<f64> = match pin.as_str() {
                    "inout" => vec![card.x, card.x + card.width],
                    "in" => vec![card.x],
                    _ => vec![card.x + card.width],
                };
                for x in xs {
                    drawn.push(
                        Item::rect(x - 5.5, at + 2.5, 11.0, 11.0)
                            .data("pin", pin.clone())
                            .fill(token("card"))
                            .stroke(token("card-foreground"))
                            .stroke_width(1.5),
                    );
                }
            }
            at += UML_ROW;
        }
        items.push(Item::group(drawn).data("compartment", compartment.what.clone()));
        let titled = if compartment.titled {
            COMPARTMENT_NAME_LINE
        } else {
            0.0
        };
        y = top
            + js_max(
                UML_LEAST,
                1.0 + 2.0 * UML_ROW_PAD + titled + compartment.rows.len() as f64 * UML_ROW,
            );
    }
    // Its text under the compartments, as plain lines, as many as there is room for.
    if let Some(description) = data.description.as_deref().filter(|d| !d.is_empty())
        && y < bottom
    {
        items.push(rule_across(card, y));
        y += 1.0 + UML_TEXT_PAD;
        let lines: Vec<String> = drawing
            .plain_lines(description)
            .iter()
            .flat_map(|said| drawing.wrap(said, inner, None, Role::Description))
            .collect();
        for line in lines {
            if y + UML_TEXT_LINE > bottom {
                break;
            }
            items.push(
                text(
                    card.x + UML_PAD_X,
                    y + UML_TEXT_LINE / 2.0,
                    line,
                    11.0,
                    400.0,
                    MUTED,
                )
                .anchor("start"),
            );
            y += UML_TEXT_LINE;
        }
    }
    if !kind.is_empty() {
        items.push(
            text(
                middle,
                card.y + card.height - UML_TYPE_BOTTOM - UML_TYPE_LINE / 2.0,
                drawing.truncate(&kind, inner, Role::Type),
                10.0,
                400.0,
                MUTED,
            )
            .mono(),
        );
    }
    items
}

fn rows(values: &[Value], print: impl Fn(&Value) -> Row) -> Vec<Row> {
    values.iter().map(print).collect()
}

/// `umlCard`: a UML classifier (issue #41): square corners, its keywords in guillemets over its
/// name, then its literals, attributes, operations and tagged values each under a line.
fn uml_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let uml = data.uml.as_ref().expect("a UML element");
    let keywords = uml_keywords(uml);
    // An object (J110): titled `name : Class`, underlined, its slots its one compartment.
    let object = is_instance(uml_metaclass(data));
    let italic = truthy(uml.get("isAbstract"))
        || (data.kind == "code" && is_abstract_code(data.technology.as_deref()));
    let compartment = |what: &str, rows: Vec<Row>| Compartment {
        what: what.to_string(),
        rows,
        titled: false,
    };
    let mut compartments = Vec::new();
    if object {
        compartments.push(compartment(
            "slots",
            rows(list(uml, "slots"), |slot| Row {
                text: print_slot(slot),
                ..Row::default()
            }),
        ));
    } else {
        if uml_metaclass(data) == Some("Enumeration") || has_length(uml.get("literals")) {
            compartments.push(compartment(
                "literals",
                rows(list(uml, "literals"), |literal| Row {
                    text: value_string(literal),
                    ..Row::default()
                }),
            ));
        }
        compartments.push(compartment(
            "attributes",
            rows(list(uml, "attributes"), |a| Row {
                text: print_attribute(a),
                is_static: truthy(a.get("isStatic")),
                ..Row::default()
            }),
        ));
        compartments.push(compartment(
            "operations",
            rows(list(uml, "operations"), |o| Row {
                text: print_operation(o),
                is_static: truthy(o.get("isStatic")),
                is_abstract: truthy(o.get("isAbstract")),
                ..Row::default()
            }),
        ));
    }
    // The tagged values of its stereotypes (UML 15/15), when it has any: of an object too.
    let tagged = tagged_value_rows(uml);
    if !tagged.is_empty() {
        compartments.push(compartment(
            "tagged-values",
            tagged
                .into_iter()
                .map(|text| Row {
                    text,
                    ..Row::default()
                })
                .collect(),
        ));
    }
    let look = ClassifierLook {
        radius: UML_RADIUS,
        keywords: (!keywords.is_empty()).then(|| guillemets(&keywords)),
        name: if object {
            instance_title(&data.name, data.uml.as_ref())
        } else {
            data.name.clone()
        },
        italic,
        underline: object,
        compartments,
        figure: false,
    };
    let mut items = classifier_parts(card, look, drawing);
    // An artifact (J110): UML's sign in its top right corner.
    if uml_metaclass(data) == Some("Artifact") {
        items.push(
            Item::path(ARTIFACT_SIGN)
                .at(card.x + card.width - 22.0, card.y + 8.0)
                .fill(Paint::None)
                .stroke(MUTED)
                .stroke_width(1.2)
                .join_round(),
        );
    }
    vec![Item::group(items).data("uml-card", data.name.clone())]
}

/// The frame of a case with a subject (`SUBJECT_FRAME`).
const SUBJECT_HEAD: f64 = 22.0;
const SUBJECT_PAD: f64 = 8.0;
const SUBJECT_NAME_X: f64 = 8.0;
const SUBJECT_NAME_Y: f64 = 11.0;

/// `sysmlCard`: a SysML v2 element (J140), laid out as a UML classifier is: a definition with
/// square corners, a usage with rounded ones, its keyword over its name, its compartments each
/// saying its name; a case with a subject in its frame.
fn sysml_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let sysml = data.sysml.as_ref().expect("a SysML element");
    let look = sysml_corners(sysml);
    let radius = match look {
        "definition" => 0.0,
        "usage" => 14.0,
        _ => UML_RADIUS,
    };
    let compartments = sysml_compartments_of(sysml)
        .into_iter()
        .map(|c| Compartment {
            what: c.name.to_string(),
            titled: true,
            rows: c
                .rows
                .into_iter()
                .enumerate()
                .map(|(at, text)| Row {
                    text,
                    pin: c.pins.as_ref().and_then(|pins| pins.get(at).cloned()),
                    ..Row::default()
                })
                .collect(),
        })
        .collect();
    // A case's subject (SysML 7/10): the card is its frame, the case inside.
    let subject = sysml_subject_frame(sysml);
    let mut inner = card.clone();
    if subject.is_some() {
        inner.x = card.x + SUBJECT_PAD;
        inner.y = card.y + SUBJECT_HEAD;
        inner.width = card.width - 2.0 * SUBJECT_PAD;
        inner.height = card.height - SUBJECT_HEAD - SUBJECT_PAD;
    }
    let classifier = ClassifierLook {
        radius,
        keywords: Some(sysml_keyword_of(sysml)),
        name: if data.uml.is_some() {
            data.name.clone()
        } else {
            crate::sysml::title(&data.name, Some(sysml))
        },
        italic: truthy(sysml.get("isAbstract")),
        underline: false,
        compartments,
        figure: sysml_metaclass(data) == Some("ActorUsage"),
    };
    let drawn = Item::group(classifier_parts(&inner, classifier, drawing))
        .data("sysml-card", data.name.clone())
        .data("sysml", look);
    let Some(subject) = subject else {
        return vec![drawn];
    };
    let name = drawing.truncate(
        &subject,
        card.width - 2.0 * SUBJECT_NAME_X,
        Role::Description,
    );
    vec![
        Item::group(vec![
            outline_rect(card)
                .fill(Paint::None)
                .stroke(token("card-foreground")),
            text(
                card.x + SUBJECT_NAME_X,
                card.y + SUBJECT_NAME_Y,
                name,
                11.0,
                400.0,
                token("card-foreground"),
            )
            .anchor("start"),
            drawn,
        ])
        .data("sysml-subject", subject),
    ]
}

/// A table's layout (`TABLE`).
const TABLE_RADIUS: f64 = 6.0;
const TABLE_HEAD: f64 = 36.0;
const TABLE_ROW: f64 = 20.0;
const TABLE_KEY: f64 = 16.0;
const TABLE_PAD_LEFT: f64 = 6.0;
const TABLE_PAD_RIGHT: f64 = 10.0;
const TABLE_GAP: f64 = 5.0;
const TABLE_TYPE: f64 = 96.0;

/// `tableCard`: its name over a line on a tinted ground, then a row per column with its key, its
/// name and, at the right, its type, as many as there is room for.
fn table_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let colour = kind_token(&data.kind);
    let (left, right) = (card.x, card.x + card.width);
    let mut items = vec![
        outline_rect(card)
            .r(TABLE_RADIUS)
            .fill(card_fill(data, token("card")))
            .stroke(token("border")),
        Item::path(format!(
            "M{} {}V{}Q{} {} {} {}H{}Q{} {} {} {}V{}Z",
            n(left + 0.5),
            n(card.y + TABLE_HEAD),
            n(card.y + TABLE_RADIUS),
            n(left + 0.5),
            n(card.y + 0.5),
            n(left + TABLE_RADIUS),
            n(card.y + 0.5),
            n(right - TABLE_RADIUS),
            n(right - 0.5),
            n(card.y + 0.5),
            n(right - 0.5),
            n(card.y + TABLE_RADIUS),
            n(card.y + TABLE_HEAD)
        ))
        .fill(colour)
        .fill_opacity(0.09),
        Item::line(left, card.y + TABLE_HEAD, right, card.y + TABLE_HEAD).stroke(token("border")),
        text(
            card.x + card.width / 2.0,
            card.y + TABLE_HEAD / 2.0,
            drawing.truncate(&data.name, card.width - 2.0 * PAD_X, Role::Name),
            15.0,
            600.0,
            token("card-foreground"),
        ),
    ];
    let room = js_max(0.0, ((card.height - TABLE_HEAD - 2.0) / TABLE_ROW).floor());
    let columns = data.columns.as_deref().unwrap_or(&[]);
    let shown = slice_at(room, columns.len());
    for (at, column) in columns[..shown].iter().enumerate() {
        let y = card.y + TABLE_HEAD + at as f64 * TABLE_ROW + TABLE_ROW / 2.0;
        let name_left = left + TABLE_PAD_LEFT + TABLE_KEY + TABLE_GAP;
        let kind = match column.column_type.as_deref() {
            Some(kind) if !kind.is_empty() => drawing.truncate(kind, TABLE_TYPE, Role::Type),
            _ => String::new(),
        };
        let kind_room = if kind.is_empty() {
            0.0
        } else {
            drawing.width(&kind, Role::Type) + TABLE_GAP
        };
        let key = column.key.as_deref().filter(|k| !k.is_empty());
        if let Some(key) = key {
            let colour = match key {
                "primary" => Paint::Line("yellow".into()),
                "foreign" => Paint::Line("blue".into()),
                _ => MUTED,
            };
            let mut sign = text(
                left + TABLE_PAD_LEFT + TABLE_KEY / 2.0,
                y,
                "",
                8.5,
                600.0,
                colour,
            )
            .mono();
            sign.text = match key {
                "primary" => Some("PK".into()),
                "foreign" => Some("FK".into()),
                "unique" => Some("UQ".into()),
                _ => None,
            };
            items.push(sign);
        }
        items.push(
            text(
                name_left,
                y,
                drawing.truncate(
                    &column.name,
                    right - TABLE_PAD_RIGHT - kind_room - name_left,
                    Role::Description,
                ),
                11.0,
                if key == Some("primary") { 600.0 } else { 400.0 },
                token("card-foreground"),
            )
            .anchor("start"),
        );
        if !kind.is_empty() {
            items.push(
                text(right - TABLE_PAD_RIGHT, y, kind, 10.0, 400.0, MUTED)
                    .mono()
                    .anchor("end"),
            );
        }
    }
    items
}

/// `controlNode`: a control node of an activity (J106), its sign alone.
fn control_node(card: &SceneCard, node: &str) -> Item {
    let ink = token("card-foreground");
    let items = activity_sign(node, card.width, card.height)
        .into_iter()
        .map(|(d, fill)| {
            Item::path(d)
                .fill(match fill {
                    "line" => ink.clone(),
                    "canvas" => token("canvas"),
                    _ => Paint::None,
                })
                .stroke(ink.clone())
                .stroke_width(1.5)
        })
        .collect();
    Item::group(items)
        .data("activity-node", node)
        .at(card.x, card.y)
}

/// The card as any, without its UML data.
fn without_uml(shown: &SceneCard) -> SceneCard {
    let mut plain = shown.clone();
    plain.data.uml = None;
    plain
}

/// `activityCard`: an object node (square corners) or a call behavior action (UML's rake in its corner), J106.
fn activity_card(shown: &SceneCard, node: &str, drawing: &Drawing) -> Vec<Item> {
    let mut drawn = card(&without_uml(shown), drawing);
    if node == "ObjectNode" {
        cornered(&mut drawn, RADIUS, 2.0);
    } else {
        drawn.push(
            Item::path(RAKE)
                .at(shown.x + shown.width - 20.0, shown.y + shown.height - 18.0)
                .fill(Paint::None)
                .stroke(MUTED)
                .stroke_width(1.5),
        );
    }
    vec![Item::group(drawn).data("activity-node", node)]
}

/// Where an inline interaction's lines stand in its frame (`INLINE`).
const INLINE_TOP: f64 = 38.4;
const INLINE_SIDE: f64 = 9.6;
const INLINE_BOTTOM: f64 = 6.4;
const INLINE_SIZE: f64 = 10.0;
const INLINE_LINE: f64 = 13.5;
const INLINE_NAME_LEFT: f64 = 36.0;
const INLINE_NAME_TOP: f64 = 25.0;

/// `interactionCard`: a node of an interaction overview (J116): a frame of square corners with
/// UML's pentagon in its top left corner, "ref" or "sd" in it; an inline interaction its name and
/// a line per message.
fn interaction_card(shown: &SceneCard, tag: &str, drawing: &Drawing) -> Vec<Item> {
    let lines = shown.data.inline_messages.as_ref();
    let mut plain = without_uml(shown);
    if lines.is_some() {
        plain.data.name = String::new();
        plain.data.description = None;
    }
    let mut items = card(&plain, drawing);
    cornered(&mut items, RADIUS, 0.0);
    let ink = token("foreground");
    let width = drawing.width(tag, Role::Description) + 18.0;
    items.push(
        Item::path(format!(
            "M{} {}H{}L{} {}V{}",
            n(shown.x),
            n(shown.y + 16.0),
            n(shown.x + width - 6.0),
            n(shown.x + width),
            n(shown.y + 10.0),
            n(shown.y)
        ))
        .fill(Paint::None)
        .stroke(ink.clone()),
    );
    items.push(text(shown.x + 6.0, shown.y + 8.0, tag, 11.0, 600.0, ink).anchor("start"));
    if let Some(lines) = lines {
        let inner = shown.width - 2.0 * INLINE_SIDE;
        let name = drawing.truncate(
            &shown.data.name,
            shown.width - INLINE_NAME_LEFT - PAD_X,
            Role::Name,
        );
        items.push(
            text(
                shown.x + INLINE_NAME_LEFT,
                shown.y + INLINE_NAME_TOP,
                name,
                15.0,
                600.0,
                token("card-foreground"),
            )
            .anchor("start"),
        );
        let room = js_max(
            0.0,
            ((shown.height - INLINE_TOP - INLINE_BOTTOM) / INLINE_LINE).floor(),
        );
        for (i, line) in lines[..slice_at(room, lines.len())].iter().enumerate() {
            items.push(
                text(
                    shown.x + INLINE_SIDE,
                    shown.y + INLINE_TOP + INLINE_LINE * (i as f64 + 0.5),
                    drawing.truncate(line, inner, Role::Inside),
                    INLINE_SIZE,
                    400.0,
                    token("card-foreground"),
                )
                .anchor("start")
                .data("inline-message", ""),
            );
        }
    }
    let metaclass = uml_metaclass(&shown.data).unwrap_or_default().to_string();
    vec![Item::group(items).data("interaction-node", metaclass)]
}

/// `portCard`: a UML port (J109) or a SysML port usage (J140): a small square on its box's border,
/// its name beside it away from the box.
fn port_card(card: &SceneCard) -> Item {
    let data = &card.data;
    let ink = token("foreground");
    let name = port_name(data);
    let (middle_x, middle_y) = (card.x + card.width / 2.0, card.y + card.height / 2.0);
    // On the inner side, over its box; a SysML port usage's on the outer side; above a loose one.
    let outside = sysml_metaclass(data) == Some("PortUsage") && data.uml.is_none();
    let side = data.port_side.map(|side| {
        if !outside {
            return side;
        }
        match side {
            Side::Right => Side::Left,
            Side::Left => Side::Right,
            Side::Top => Side::Bottom,
            Side::Bottom => Side::Top,
        }
    });
    let (x, y, anchor) = match side {
        Some(Side::Right) => (card.x - 3.0, middle_y, "end"),
        Some(Side::Left) => (card.x + card.width + 3.0, middle_y, "start"),
        Some(Side::Top) => (middle_x, card.y + card.height + 9.0, "middle"),
        _ => (middle_x, card.y - 9.0, "middle"),
    };
    let sysml = sysml_only(data);
    let mut items = vec![
        outline_rect(card)
            .r(2.0)
            .fill(card_fill(data, token("card")))
            .stroke(ink.clone()),
    ];
    // A SysML port's direction (SysML 4/10): the arrow in its square, into its owner or out of it.
    if let Some(sysml) = sysml {
        let direction = sysml.get("direction").and_then(Value::as_str);
        for heading in port_arrows(direction, data.port_side) {
            items.push(
                Item::path(port_arrow_path(heading, card.width))
                    .data("port-direction", heading)
                    .at(card.x, card.y)
                    .fill(ink.clone()),
            );
        }
    }
    items.push(text(x, y, name, 11.0, 400.0, ink).anchor(anchor));
    let what = if sysml.is_some() {
        "sysml-port"
    } else {
        "uml-port"
    };
    Item::group(items).data(what, data.name.clone())
}

/// `interfacesOf`: the lollipops and sockets of the interfaces a card provides and requires (J109).
fn interfaces_of(card: &SceneCard) -> Vec<Item> {
    let data = &card.data;
    let Some(uml) = data.uml.as_ref() else {
        return Vec::new();
    };
    if !has_length(uml.get("provided")) && !has_length(uml.get("required")) {
        return Vec::new();
    }
    let mut items = Vec::new();
    for sign in interface_signs(card.width, card.height, uml, interface_side(data)) {
        let way = if sign.provided {
            "uml-provided"
        } else {
            "uml-required"
        };
        items.push(Item::path(sign.stalk).data(way, sign.name.clone()));
        if let Some((cx, cy, r)) = sign.ball {
            items.push(Item::circle(cx, cy, r).fill(token("canvas")));
        }
        if let Some(socket) = sign.socket {
            items.push(Item::path(socket));
        }
        items.push(
            text(sign.label.x, sign.label.y, sign.name, 11.0, 400.0, MUTED)
                .anchor(sign.label.anchor)
                .stroke(Paint::None),
        );
    }
    vec![
        Item::group(items)
            .data("uml-interfaces", "")
            .at(card.x, card.y)
            .fill(Paint::None)
            .stroke(token("foreground"))
            .stroke_width(1.3),
    ]
}

/// `perspectiveBadge`: a card's badge under a perspective (J12): its tag in a pill in the tag's
/// colour, across the middle of its bottom edge, with what it means as its tooltip.
pub(crate) fn perspective_badge(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let Some(badge) = card.data.perspective.as_ref() else {
        return Vec::new();
    };
    let colour = Paint::Line(badge.colour.clone());
    let words = drawing.truncate(&badge.tag, card.width * 0.8 - 16.0, Role::Badge);
    let width = drawing.width(&words, Role::Badge) + 16.0;
    // 16 px high, 12 of them under the card, clear of its type on the last line.
    let (x, y) = (
        card.x + (card.width - width) / 2.0,
        card.y + card.height - 4.0,
    );
    vec![
        Item::group(vec![
            Item::rect(x, y, width, 16.0).r(8.0).fill(token("card")),
            Item::rect(x + 0.5, y + 0.5, width - 1.0, 15.0)
                .r(7.5)
                .fill(colour.clone())
                .fill_opacity(0.22)
                .stroke(colour),
            text(
                x + width / 2.0,
                y + 8.0,
                words,
                10.0,
                600.0,
                token("card-foreground"),
            ),
        ])
        .data("perspective", "")
        .title(format!("Perspective: {} - {}", badge.group, badge.tag)),
    ]
}
