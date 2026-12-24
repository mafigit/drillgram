//! The cards of a picture, as drawing.ts draws them after canvas/ObjectNode.vue: a card with its
//! name, text and type; a code element's class box; a UML classifier and a SysML element with
//! their compartments; a table; the signs of control nodes and junctions; a node of an
//! interaction overview; a port; the lollipops and sockets of interfaces; a badge of a perspective.

use std::iter;

use serde_json::Value;

use crate::js::{is_space, value_string};
use crate::model::{Point, TableColumn};
use crate::scene::SceneCard;
use crate::scene::cards::CardData;
use crate::scene::frames::sysml_keyword_of;
use crate::scene::geometry::{js_max, js_min};
use crate::scene::key::{drawn_as_classifier, drawn_as_sysml, drawn_in_sysml_outline};
use crate::scene::shapes::{ICON_NODE_TOP, Look, box_shape, icon_node_size};
use crate::sysml::outside_name_width;
use crate::sysml_data;
use crate::text::blocks::{
    CARD_TEXT, CODE_TEXT, CardText, Full, NOTE_TEXT, PART_TEXT, TextLook, card_text,
};
use crate::text::name::port_name_lines;
use crate::text::roles::Role;
use crate::uml::{Side, control_node_size, vertex_size};

use super::far_card::{badge_room, far_edge, far_signs, read_text, under_edge};
use super::live_signs::{
    KindChip, empty_table, ink_on_paper, kept_as_drawn, kind_chip, missing_icon, open_box,
    open_sign, source_line,
};
use super::names::{CardName, NAME_LINE, Name, NameLook, NameRoom};
use super::notation::{
    card_type, code_badge, constraint_text, guillemets, instance_title, is_abstract_code,
    is_instance, is_junction, junction_title, print_attribute, print_operation, print_slot,
    sysml_compartments_of, sysml_corners, sysml_subject_frame, tagged_value_rows, typed_name,
    uml_keywords,
};
use super::picture::Area;
use super::signs::{activity_sign, interface_signs, port_arrow_path, port_arrows, truthy};
use super::text::Cut;
use super::{
    Bounds, Drawing, Item, Live, MUTED, Paint, Tile, kind_token, n, plain_lines, text, text_cut,
    token,
};

/// Card layout: canvas/ObjectNode.vue in pixels (`CARD`).
const RADIUS: f64 = 14.0;
const PAD_X: f64 = 12.0;
const PAD_TOP: f64 = 16.0;
const PAD_BOTTOM: f64 = 8.0;
const DESCRIPTION_GAP: f64 = 4.0;
const DESCRIPTION_LINE: f64 = 15.125;
const TYPE_LINE: f64 = 12.5;
/// The last line with the sign of its kind in it: the canvas's.
const KIND_LINE: f64 = 14.0;
const ICON: f64 = 26.0;
const ICON_STEP: f64 = 18.0;
const FIGURE: f64 = 28.0;

/// What a card keeps clear beside its name far out, where the name takes the width (`FAR_PAD`).
const FAR_PAD: f64 = 4.0;

/// The border of a card, around its room: the canvas counts it, the export does not.
const EDGE: f64 = 1.0;
/// What an icon stands on in the dark; the icon of an icon node and a cloud's have their own.
const TILE: Tile = Tile { pad: 2.0, r: 6.0 };

fn edge_of(drawing: &Drawing) -> f64 {
    if drawing.live.is_some() { EDGE } else { 0.0 }
}

/// How many names of what runs inside a node its card shows (`INSIDE_SHOWN`).
const INSIDE_SHOWN: usize = 4;

pub(super) fn uml_metaclass(card: &CardData) -> Option<&str> {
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

/// `plainGround`: the ground of a card that has no colour: another one for what is not ours, which
/// the canvas has a colour of its own for (`--external`), but on a container.
fn plain_ground(card: &CardData, drawing: &Drawing) -> Paint {
    token(match (card.external, &drawing.live) {
        (false, _) => "card",
        (true, Some(_)) if card.holds == Some(true) => "card",
        (true, Some(_)) => "external",
        (true, None) => "muted",
    })
}

/// The box of a code element or a table: only the canvas shows that one is not ours, and what a
/// container of them holds.
fn own_box(card: &SceneCard, r: f64, drawing: &Drawing) -> Vec<Item> {
    let plain = match drawing.live {
        Some(_) => plain_ground(&card.data, drawing),
        None => token("card"),
    };
    let ground = card_fill(&card.data, plain);
    seen_through(
        bordered(room_of(card), r, ground, drawing),
        &card.data,
        drawing,
    )
}

/// `bordered`: a box of the page with its border: its ground and the line half a pixel in. On the
/// canvas a ground lies under all of its border, which in the dark is seen through, so a live
/// picture has the two apart, each with its own corners.
fn bordered(at: [f64; 4], r: f64, fill: Paint, drawing: &Drawing) -> Vec<Item> {
    let [x, y, width, height] = at;
    let line = Item::rect(x + EDGE / 2.0, y + EDGE / 2.0, width - EDGE, height - EDGE)
        .stroke(token("border"));
    if drawing.live.is_none() {
        return vec![line.r(r).fill(fill)];
    }
    vec![
        Item::rect(x, y, width, height).r(r).fill(fill),
        line.r(js_max(r - EDGE / 2.0, 0.0)).fill(Paint::None),
    ]
}

/// The room of a card, for `bordered`.
fn room_of(card: &SceneCard) -> [f64; 4] {
    [card.x, card.y, card.width, card.height]
}

/// `withinBorder`: a group of the outline of a card with a shape, where the canvas has it: the page
/// draws it for all of the card and fits it into what the card's border leaves, a pixel less at
/// each side.
fn within_border(card: &SceneCard, parts: Vec<Item>) -> Item {
    let (width, height) = (card.width - 2.0 * EDGE, card.height - 2.0 * EDGE);
    let scale = js_min(width / card.width, height / card.height);
    let mut item = Item::group(parts).at(
        card.x + EDGE + (width - card.width * scale) / 2.0 + 0.5 * scale,
        card.y + EDGE + (height - card.height * scale) / 2.0 + 0.5 * scale,
    );
    item.scale = Some(scale);
    item
}

/// `seenThrough`: what stands in a container's card, on the canvas, shows through it, unless it has
/// a colour of its own.
fn seen_through(mut ground: Vec<Item>, card: &CardData, drawing: &Drawing) -> Vec<Item> {
    if drawing.live.is_some() && card.holds == Some(true) && card.fill.is_none() {
        ground[0].fill_opacity = Some(0.4);
    }
    ground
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

/// `cornered`: the first rectangle with corners of `from` in drawing order, with corners of `to`; a
/// live picture's line, which is apart, with it, in `ink` where it has its own.
fn cornered(items: &mut [Item], from: f64, to: f64, ink: Option<Paint>) {
    type Corners = (f64, f64, Option<Paint>);
    fn walk(items: &mut [Item], left: &mut &[Corners]) {
        for item in items {
            if let Some(((from, to, ink), rest)) = left.split_first()
                && item.kind == "rect"
                && item.r == Some(*from)
            {
                item.r = Some(*to);
                if ink.is_some() {
                    item.stroke = ink.clone();
                }
                *left = rest;
            } else if let Some(inner) = item.items.as_mut() {
                walk(inner, left);
            }
        }
    }
    let line = (from - EDGE / 2.0, js_max(to - EDGE / 2.0, 0.0), ink);
    walk(items, &mut [(from, to, None), line].as_slice());
}

/// `isPort`: a UML port, a SysML port usage or a SysML parameter's pin.
pub(crate) fn is_port(card: &CardData) -> bool {
    uml_metaclass(card) == Some("Port")
        || sysml_metaclass(card) == Some("PortUsage")
        || sysml_data::is_pin(card.sysml.as_ref())
}

/// A SysML element that is no UML one.
pub(super) fn sysml_only(card: &CardData) -> Option<&Value> {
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

/// `cardItems`: everything of a card, with the badge of a perspective; a faded one pale. A live
/// picture's with the canvas's signs.
pub(crate) fn card_items(shown: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let mut items = card(shown, drawing);
    if drawing.live.is_some() {
        let signs = match drawing.far() {
            Some(far) => {
                let radius = box_in(shown, &items).and_then(|ground| ground.r);
                far_signs(shown, &items, radius.unwrap_or(0.0), far)
            }
            None => Vec::from_iter(open_sign(shown, open_box(shown), None)),
        };
        if let Some(shadow) = shadow_under(shown, &items) {
            items.insert(0, shadow);
        }
        items.extend(signs);
    }
    if shown.faded.unwrap_or(false) {
        // Stepped back, on the canvas still to be read (`.is-faded` in assets/main.css).
        let pale = if drawing.live.is_some() { 0.55 } else { 0.25 };
        return vec![Item::group(items).data("faded", "").opacity(pale)];
    }
    items.extend(perspective_badge(shown, drawing));
    items
}

/// `boxIn`: the box a card is, as it is drawn; none where it has another outline.
fn box_in<'i>(card: &SceneCard, items: &'i [Item]) -> Option<&'i Item> {
    items.iter().find_map(|item| match &item.items {
        Some(inner) => box_in(card, inner),
        None => (item.kind == "rect" && item.x == Some(card.x) && item.width == Some(card.width))
            .then_some(item),
    })
}

/// `shadowUnder`: the shadow of a card that is a box (`shadow-xs`: 1 px down, blurred over 2, a
/// twentieth of black), as a rectangle under it that is to be seen as far as the shadow is, and as
/// strong on each row of pixels but for a hundredth. A box seen through has none: it would lie in
/// it.
fn shadow_under(card: &SceneCard, drawn: &[Item]) -> Option<Item> {
    let ground = box_in(card, drawn).filter(|_| !is_port(&card.data))?;
    if ground.fill == Some(Paint::None) || ground.fill_opacity.is_some() {
        return None;
    }
    let shadow = Item::rect(card.x - 0.5, card.y, card.width + 1.0, card.height + 1.5);
    let shadow = shadow.r(ground.r.unwrap_or(0.0) + 1.0);
    Some(
        shadow
            .fill(Paint::Colour("#000000".into()))
            .fill_opacity(0.035),
    )
}

/// `NOTE_SHADOW`: how far out of a note each sheet of its shadow reaches: where the page's
/// (`drop-shadow(0 2px 3px rgb(0 0 0 / 0.18))`) has got one sheet stronger.
const NOTE_SHADOW: [f64; 7] = [4.78, 2.92, 1.81, 0.92, 0.13, -0.64, -1.43];

/// `noteShadow`: the shadow of a note, as large as its outline (`stickyNote` in canvas/shapes.ts):
/// sheets of 2 % of black one on the other, 2 px down, as strong together as the page's but for a
/// hundredth. A blur rounds a corner the more the further out; at the lifted one it goes along the
/// paper's curve.
fn note_shadow(width: f64, height: f64) -> Item {
    let lifted = 1.42 * js_min(js_min(18.0, width / 6.0), height / 6.0);
    let sheets = NOTE_SHADOW.map(|out| {
        let round = 5.6 + 0.7 * out;
        let low = js_max(round, lifted + out);
        let (right, bottom) = (width + out, height + out);
        let (r, l, start) = (n(round), n(low), n(round - out));
        Item::path(format!(
            "M{start} {}H{}A{r} {r} 0 0 1 {} {start}V{}A{l} {l} 0 0 1 {} {}H{start}A{r} {r} 0 0 1 {} {}V{start}A{r} {r} 0 0 1 {start} {}Z",
            n(-out),
            n(right - round),
            n(right),
            n(bottom - low),
            n(right - low),
            n(bottom),
            n(-out),
            n(bottom - round),
            n(-out),
        ))
    });
    Item::group(sheets.into())
        .at(0.0, 2.0)
        .fill(Paint::Colour("#000000".into()))
        .fill_opacity(0.02)
        .stroke(Paint::None)
}

/// `card`: a card as it is drawn. A port is its small square; a part says its type and
/// multiplicity; a component has its icon; each with the lollipops and sockets of its interfaces.
pub(crate) fn card(shown: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    if is_port(&shown.data) {
        let mut items = vec![port_card(shown, drawing)];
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
    if drawing.live.is_some() {
        ink_on_paper(shown, &mut items);
    }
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
pub(super) fn sysml_sign(metaclass: Option<&str>) -> Option<&'static str> {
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

/// `drawnAsObject`: an object (J110), without an outline of its own.
pub(crate) fn drawn_as_object(card: &CardData) -> bool {
    !shaped(card) && is_instance(uml_metaclass(card))
}

fn card_itself(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    if drawing.live.is_some()
        && let Some(svg) = data.svg.as_ref().filter(|svg| truthy(Some(svg)))
    {
        return vec![kept_as_drawn(card, svg, drawing)];
    }
    // A classifier (issue #41): unless it has an outline of its own or is a person that is an actor.
    if drawn_as_classifier(data) || drawn_as_object(data) {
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
        let middle = card.x + card.width / 2.0;
        if !title.is_empty() && drawing.live.is_some() {
            let y = card.y + card.height + 9.0;
            items.extend(beside_sign(
                &title,
                (middle, y, "middle"),
                true,
                f64::INFINITY,
                drawing,
            ));
        } else if !title.is_empty() {
            items.push(
                Item::raw_text(
                    middle,
                    card.y + card.height + 13.0,
                    title,
                    super::Font {
                        family: None,
                        size: 11.0,
                        weight: None,
                    },
                )
                .part("title")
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

/// `iconsOf`: the icons of a card a picture draws: those its reader has pictures of; a live one
/// all, a missing one as a placeholder.
fn icons_of<'c>(card: &'c CardData, drawing: &Drawing) -> Vec<&'c String> {
    card.icons
        .iter()
        .filter(|icon| drawing.live.is_some() || drawing.has_icon(icon))
        .collect()
}

/// `iconPicture`: an icon, `size` px square, its top-left corner at x, y; in a live picture with
/// its title.
fn icon_picture(icon: &str, x: f64, y: f64, size: f64, drawing: &Drawing) -> Item {
    if drawing.live.is_some() && !drawing.has_icon(icon) {
        let why = format!("{icon}: not in this workspace any more");
        return missing_icon(x, y, size, why);
    }
    let mut image = Item::image(icon, x, y, size, size).part("icon");
    image.title = drawing.live.map(|live| (live.icon_title)(icon));
    image.tile = drawing.live.map(|_| TILE);
    image
}

/// The room icons take beside a name on either side of it, so that it stays in the middle.
fn icons_room(icons: &[&String]) -> f64 {
    if icons.is_empty() {
        0.0
    } else {
        icons.len() as f64 * ICON_STEP + 14.0
    }
}

/// `typeOf`: what a card is, in the line that says so: far out its chip alone says it (`far_card.rs`).
fn type_of(data: &CardData, drawing: &Drawing) -> String {
    match drawing.far() {
        Some(_) => String::new(),
        None => card_type(data),
    }
}

/// `typeHeightOf`: how tall the line is that says what a card is: the canvas makes room for the
/// kind's sign in it.
fn type_height_of(data: &CardData, drawing: &Drawing) -> f64 {
    if chip_of(data, drawing).is_some() {
        KIND_LINE
    } else {
        TYPE_LINE
    }
}

/// `chipOf`: the sign of a card's kind before its type.
fn chip_of<'c>(data: &'c CardData, drawing: &Drawing) -> Option<KindChip<'c>> {
    drawing.live.filter(|live| !live.kindless)?;
    kind_chip(data)
}

/// `typeLine`: the line that says what a card is, its middle at x, y; a live picture has the
/// kind's sign before it, in the guillemets of a code element's.
fn type_line(
    data: &CardData,
    said: &str,
    (x, y): (f64, f64),
    room: f64,
    drawing: &Drawing,
) -> Vec<Item> {
    // On the canvas its letters stand in a line at the top of the sign's, which is taller.
    let letters = match drawing.live {
        Some(_) => y - type_height_of(data, drawing) / 2.0 + TYPE_LINE / 2.0,
        None => y,
    };
    let line = |x: f64, cut: Cut| {
        text_cut(x, letters, cut, 10.0, 400.0, MUTED)
            .in_line(drawing.line(TYPE_LINE))
            .part("type")
            .mono()
    };
    let chip = chip_of(data, drawing);
    let Some(chip) = chip else {
        return vec![line(x, drawing.cut(said, room, Role::Type))];
    };
    let cut = drawing.cut(said, room - chip.room, Role::Type);
    let width = cut
        .room
        .unwrap_or_else(|| drawing.width(&cut.text, Role::Type));
    let left = x - (chip.room + width) / 2.0;
    let Some(rest) = cut.text.strip_prefix('«') else {
        return vec![chip.at(left, y), line(x + chip.room / 2.0, cut)];
    };
    let open = drawing.width("«", Role::Type);
    let rest = Cut {
        text: rest.to_string(),
        ..cut
    };
    vec![
        line(left, Cut::from("«".to_string())).anchor("start"),
        chip.at(left + open, y),
        line(left + open + chip.room, rest).anchor("start"),
    ]
}

/// `textLines`: a card's text as the export has it: its plain lines, wrapped to a width.
fn text_lines(said: &str, width: f64, drawing: &Drawing) -> Vec<String> {
    plain_lines(said)
        .iter()
        .flat_map(|line| drawing.wrap(line, width, None, Role::Description))
        .collect()
}

/// `textLine`: a line of it, its middle at `y`.
fn text_line(x: f64, y: f64, said: String) -> Item {
    text(x, y, said, 11.0, 400.0, MUTED)
}

/// What a card says in Markdown: none where that is nothing.
pub(super) fn written(data: &CardData) -> Option<&str> {
    data.description.as_deref().filter(|said| !said.is_empty())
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
        } else {
            plain_ground(data, drawing)
        },
    );
    // A device of a network is drawn darker: its sign says what it is.
    let strong = outline.as_ref().is_some_and(|o| o.strong);
    let stroked = |line: Item| match strong {
        true if drawing.live.is_some() => line.stroke(MUTED).stroke_opacity(0.75),
        true => line.stroke(MUTED),
        false => line.stroke(token("border")),
    };
    // What is all of one colour is the canvas's muted one, unless the card has a ground of its own.
    let solid = match drawing.live {
        None => token("border"),
        Some(_) if data.fill.is_some() || data.external => fill.clone(),
        Some(_) => MUTED,
    };
    let inset = outline.as_ref().map(|o| &o.inset);
    let far = drawing.far();
    let pad_x = if far.is_some() { FAR_PAD } else { PAD_X };
    let pad_left = js_max(pad_x, inset.map_or(0.0, |i| i.left + 8.0));
    let pad_right = js_max(pad_x, inset.map_or(0.0, |i| i.right + 8.0));
    let pad_top = js_max(PAD_TOP, inset.map_or(0.0, |i| i.top + 6.0));
    let pad_bottom = js_max(PAD_BOTTOM, inset.map_or(0.0, |i| i.bottom + 4.0));
    // On the canvas its border is around that room.
    let edge = edge_of(drawing);
    let inner = card.width - pad_left - pad_right - 2.0 * edge;
    let middle = card.x + edge + pad_left + inner / 2.0;
    let icons = icons_of(data, drawing);
    // An icon node (J76) has its icon large over the name, in the room its outline keeps.
    let icon_node = data.shape.as_deref() == Some("icon");
    let icons_room = if icon_node { 0.0 } else { icons_room(&icons) };
    let mut items = match &outline {
        Some(outline) => {
            let mut parts = Vec::new();
            if drawing.live.is_some() && is_note {
                parts.push(note_shadow(card.width - 1.0, card.height - 1.0));
            }
            if outline.look != Some(Look::None) {
                let ground = Item::path(outline.outline.clone()).fill(
                    match outline.look == Some(Look::Solid) {
                        true => solid,
                        false => fill.clone(),
                    },
                );
                parts.push(if outline.look == Some(Look::Ground) || is_note {
                    ground.stroke(Paint::None)
                } else {
                    stroked(ground)
                });
            }
            for line in &outline.lines {
                parts.push(stroked(Item::path(line.clone()).fill(Paint::None)));
            }
            for dot in outline.filled.iter().flatten() {
                parts.push(Item::path(dot.clone()).fill(MUTED).stroke(Paint::None));
            }
            vec![match drawing.live {
                Some(_) => within_border(card, parts),
                None => Item::group(parts).at(card.x + 0.5, card.y + 0.5),
            }]
        }
        None => {
            let ground = bordered(room_of(card), RADIUS, fill.clone(), drawing);
            seen_through(ground, data, drawing)
        }
    };
    if data.stuck_on.is_some() {
        items.push(
            Item::circle(card.x + card.width / 2.0, card.y + 2.0, 8.0)
                .part("pin")
                .data("pin", "")
                .fill(token("note-pin")),
        );
    }
    if data.kind == "person" {
        let x = middle - FIGURE / 2.0;
        let y = card.y - FIGURE / 2.0 - 2.0;
        if let Some(far) = drawing.far() {
            let radius = box_in(card, &items).and_then(|ground| ground.r);
            items.extend(far_edge(card, radius.unwrap_or(0.0), far));
        }
        // On the canvas it keeps the ground of a card that has no colour.
        let ground = match drawing.live {
            Some(_) => plain_ground(data, drawing),
            None => fill.clone(),
        };
        let figure = bordered([x, y, FIGURE, FIGURE], 10.0, ground, drawing);
        items.extend(figure.into_iter().map(|item| item.part("figure")));
        let ink = token("card-foreground");
        items.push(kind_icon("person", x + 6.0, y + 6.0, 16.0, ink).part("figure"));
    }

    // A pseudostate or a final state (J105) is its sign alone.
    if vertex_size(data.uml.as_ref()).is_some() {
        return vec![Item::group(items)];
    }
    // An OCL constraint (UML 10/15, #42) says its OCL in braces, from the top left; no name.
    if let Some(constraint) = constraint_text(data.uml.as_ref()) {
        if drawing.live.is_some() {
            let at = (middle - inner / 2.0, inner, pad_top, pad_bottom);
            items.push(constraint_on_note(card, &constraint, at, drawing));
            return vec![Item::group(items).data("constraint", "")];
        }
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
    // On the canvas a note is its text alone, larger, from the top.
    if drawing.live.is_some() && is_note {
        let at = (middle - inner / 2.0, inner, pad_top, pad_bottom);
        items.extend(note_text(card, at, drawing));
        return vec![Item::group(items)];
    }
    // A container's name stands on the canvas at its top, over what it holds.
    let holds = drawing.live.is_some() && data.holds.unwrap_or(false);
    // A send or an accept in its own outline (SysML 6/10) says its title, `Stop() to driver`.
    let in_outline = drawn_in_sysml_outline(data);
    let title = if in_outline {
        crate::sysml::title(&data.name, data.sysml.as_ref())
    } else {
        data.name.clone()
    };
    // A box in the outline its metaclass gives it says its keywords over its name (J110); so does
    // a send or an accept in SysML's (SysML 6/10). On the canvas they take room of their own there.
    let keywords = match (&data.uml, &data.shape) {
        (Some(uml), Some(shape))
            if !shape.is_empty()
                && metaclass_shape(uml_metaclass(data)) == Some(shape.as_str()) =>
        {
            uml_keywords(uml)
        }
        _ => Vec::new(),
    };
    let keywords = if in_outline {
        let sysml = data.sysml.as_ref().expect("in SysML's outline");
        Some(sysml_keyword_of(sysml))
    } else {
        (!keywords.is_empty()).then(|| guillemets(&keywords))
    };
    let (keywords_size, keywords_line) = keywords_set(drawing);
    let over_height = match (drawing.live, &keywords) {
        (Some(_), Some(said)) if !said.is_empty() => {
            UML_KEYWORDS_TOP + keywords_line + DESCRIPTION_GAP
        }
        _ => 0.0,
    };
    let source = drawing.live.and_then(|_| source_of(data));
    let source_height = if source.is_some() {
        DESCRIPTION_GAP + TYPE_LINE
    } else {
        0.0
    };
    // Far out a name of three lines may take the room over it and under it too, within the outline.
    let lower = under_edge(data, drawing);
    let (over_it, under_it) = match outline {
        Some(_) => (pad_top, pad_bottom),
        None => (0.0, 0.0),
    };
    let from = card.y + edge + lower + over_it + over_height;
    let to = card.y + card.height - edge - under_it - source_height;
    let mut name_room = NameRoom::on(data, js_max(inner - 2.0 * icons_room, 20.0));
    if holds && keywords.is_none() && !icon_node {
        name_room = name_room.beside_open(data, drawing);
    }
    let name = Name::of(&title, name_room, to - from, drawing);
    let name_height = name.height();
    let badge = badge_room(data, drawing);
    let free = card.height
        - pad_top
        - pad_bottom
        - 2.0 * edge
        - lower
        - over_height
        - name_height
        - source_height
        - DESCRIPTION_GAP
        - badge;
    // What runs inside a deployment node, under its name (J83, #63).
    let runs = data.inside.as_deref().unwrap_or_default();
    let (inside, inside_scale) = match far {
        _ if runs.is_empty() => (Vec::new(), 1.0),
        Some(far) => far_inside(runs, inner, free, far.small, drawing),
        None => (inside_near(runs, inner, drawing), 1.0),
    };
    let inside_height = match inside.len() {
        0 => 0.0,
        rows => DESCRIPTION_GAP + inside_tall(rows) * inside_scale,
    };
    // The description as plain lines, as many as the card has room for, at least two.
    let kind = type_of(data, drawing);
    let type_height = if drawing.live.is_some() && kind.is_empty() {
        0.0
    } else {
        type_height_of(data, drawing)
    };
    let room = card.height
        - pad_top
        - pad_bottom
        - 2.0 * edge
        - type_height
        - over_height
        - name_height
        - source_height
        - inside_height
        - DESCRIPTION_GAP;
    let most = js_max(
        if runs.is_empty() { 2.0 } else { 0.0 },
        (room / DESCRIPTION_LINE).floor(),
    );
    // On the canvas it is as it is written, and cut off where the card ends; far out whole or not
    // there.
    let live = drawing.live;
    let live = live.and_then(|_| read_text(data, inner, &CARD_TEXT, drawing));
    let live = live.filter(|text| !text.whole || text.height <= free - inside_height);
    let mut description = match written(data) {
        Some(said) if drawing.live.is_none() => text_lines(said, inner, drawing),
        _ => Vec::new(),
    };
    if description.len() as f64 > most {
        // The last line takes what is left, as far as it goes.
        let kept = slice_at(js_max(most - 1.0, 0.0), description.len());
        let rest = description.split_off(kept).join(" ");
        if most > 0.0 {
            description.push(drawing.truncate(&rest, inner, Role::Description));
        }
    }
    let content = over_height
        + name_height
        + source_height
        + inside_height
        + if description.is_empty() {
            0.0
        } else {
            DESCRIPTION_GAP + description.len() as f64 * DESCRIPTION_LINE
        }
        + live.as_ref().map_or(0.0, |text| {
            DESCRIPTION_GAP + js_min(text.height, js_max(room, 0.0))
        });
    let top = card.y + edge + lower + pad_top;
    let clear = match live.is_some() || inside_height > 0.0 {
        true => badge,
        false => 0.0,
    };
    let bottom = card.y + card.height - edge - pad_bottom - type_height - clear;
    // An icon node's name stands right under its icon; other text in the middle of the card.
    let middling = if icon_node || holds {
        top
    } else {
        top + (bottom - top - content) / 2.0
    } + over_height;
    let start = match far {
        Some(_) => js_max(from, js_min(middling, to - name_height)),
        None => middling,
    };
    items.extend(name.at(middle, start, NameLook::default()));
    if let Some(said) = keywords {
        let (y, room) = match drawing.live {
            Some(_) => (
                start - DESCRIPTION_GAP - keywords_line + keywords_line / 2.0,
                inner - if far.is_some() { 0.0 } else { 2.0 * UML_PAD_X },
            ),
            None => (start - 7.0, inner),
        };
        items.push(keywords_item(
            &said,
            (middle, y),
            room,
            keywords_size,
            drawing,
        ));
    }
    if icon_node {
        let size = icon_node_size(card.width - 1.0, card.height - 1.0);
        let (x, y) = (
            card.x + card.width / 2.0 - size / 2.0,
            card.y + ICON_NODE_TOP,
        );
        items.push(match icons.first() {
            Some(first) => {
                let mut icon = icon_picture(first, x, y, size, drawing);
                // Larger, with more room on its white in the dark.
                icon.tile = icon.tile.map(|_| Tile { pad: 4.0, r: 10.0 });
                icon
            }
            None if drawing.live.is_some() => {
                missing_icon(x, y, size, "No icon yet: press Icons to give it one".into())
            }
            None => Item::rect(x + 1.0, y + 1.0, size - 2.0, size - 2.0)
                .r(10.0)
                .fill(Paint::None)
                .stroke(MUTED)
                .stroke_width(2.0)
                .dash("6 4"),
        });
    } else {
        for (i, icon) in icons.iter().enumerate() {
            items.push(icon_picture(
                icon,
                card.x + edge + pad_left + name_room.clear + i as f64 * ICON_STEP,
                start + name_height / 2.0 - ICON / 2.0,
                ICON,
                drawing,
            ));
        }
    }
    if let Some(source) = source {
        let top = start + name_height + DESCRIPTION_GAP;
        items.push(source_line(source, middle, top, inner, drawing));
    }
    if !inside.is_empty() {
        items.push(inside_list(
            &inside,
            middle,
            start + name_height + source_height + DESCRIPTION_GAP,
            inside_scale,
            drawing,
        ));
    }
    let below = start + name_height + source_height + inside_height + DESCRIPTION_GAP;
    for (i, line) in description.into_iter().enumerate() {
        let y = below + DESCRIPTION_LINE * (i as f64 + 0.5);
        items.push(text_line(middle, y, line));
    }
    if let Some(text) = live {
        items.push(text.at(middle - inner / 2.0, below, room));
    }
    // With an instance count the type keeps clear of it on both sides, still in the middle (J84).
    let count = data
        .instances
        .as_deref()
        .filter(|i| !i.is_empty())
        .map(|i| format!("x{i}"));
    let count_room = count.as_ref().map_or(0.0, |count| match drawing.live {
        Some(_) => COUNT_ROOM,
        None => 2.0 * (drawing.width(count, Role::Type) + 8.0),
    });
    if !kind.is_empty() {
        let at = (middle, bottom + type_height / 2.0);
        items.extend(type_line(data, &kind, at, inner - count_room, drawing));
    }
    // A deployment node's instance count, bottom right (J84).
    if let Some(count) = count {
        let (x, y) = match drawing.live {
            Some(_) => (card.x + card.width - 9.0, card.y + card.height - 12.5),
            None => (card.x + card.width - 8.0, bottom + TYPE_LINE / 2.0),
        };
        items.push(
            text(x, y, count, 10.0, 600.0, MUTED)
                .in_line(drawing.line(15.0))
                .part("instances")
                .mono()
                .anchor("end"),
        );
    }
    vec![Item::group(items)]
}

/// Where a note's text stands: its left edge, its width, the padding over and under it.
type NoteRoom = (f64, f64, f64, f64);

/// `noteText`: a note's text as the canvas sets it: what it says, else its name.
fn note_text(
    card: &SceneCard,
    (left, width, top, bottom): NoteRoom,
    drawing: &Drawing,
) -> Vec<Item> {
    let data = &card.data;
    let mut items = Vec::new();
    let mut y = card.y + EDGE + top;
    if let Some(source) = source_of(data) {
        items.push(source_line(source, left + width / 2.0, y, width, drawing));
        y += TYPE_LINE + DESCRIPTION_GAP;
    }
    let said = data.description.as_deref().unwrap_or(&data.name);
    let text = card_text(said, width, &NOTE_TEXT, drawing.measure);
    let text = text.at(left, y, card.y + card.height - EDGE - bottom - y);
    items.push(text.data("note-text", ""));
    items
}

/// The instance count's room on the canvas, on both sides together (`px-12`).
const COUNT_ROOM: f64 = 96.0;

/// A constraint's text on the canvas (`CONSTRAINT`).
const CONSTRAINT_SIZE: f64 = 13.0;
const CONSTRAINT_LINE: f64 = 17.875;

/// `constraintOnNote`: a constraint's lines on the canvas, where they are as large as any note's
/// text, and cut off where the note ends.
fn constraint_on_note(
    card: &SceneCard,
    said: &str,
    (left, width, top, bottom): NoteRoom,
    drawing: &Drawing,
) -> Item {
    // The font is measured at 11 px and as much wider: a width grows with its font.
    let scale = CONSTRAINT_SIZE / 11.0;
    let lines = written_lines(said, width / scale, drawing);
    let line = |(at, line): (usize, String)| {
        let wide = drawing.width(&line, Role::Constraint) * scale;
        let y = CONSTRAINT_LINE * (at as f64 + 0.5);
        let mut item = text(0.0, y, line, CONSTRAINT_SIZE, 400.0, token("foreground"))
            .in_line(Some(CONSTRAINT_LINE))
            .mono()
            .anchor("start");
        item.keep_spaces = Some(true);
        item.width = Some(wide);
        item
    };
    let items: Vec<Item> = lines.into_iter().enumerate().map(line).collect();
    let y = card.y + EDGE + top;
    CardText {
        height: items.len() as f64 * CONSTRAINT_LINE,
        items,
        width,
        pad: Point::default(),
        wide: false,
        pictures: false,
        said: Full::Plain(said),
    }
    .at(left, y, card.y + card.height - EDGE - bottom - y)
}

/// Where a card was gathered from, where it was.
fn source_of(data: &CardData) -> Option<&str> {
    data.linked_from.as_deref().filter(|from| !from.is_empty())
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

/// `writtenLines`: lines as written, wrapped to a width in a constraint's font, their indents kept.
fn written_lines(said: &str, width: f64, drawing: &Drawing) -> Vec<String> {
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
    lines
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
    let lines = written_lines(said, width, drawing);
    let shown: Vec<Cut> = if lines.len() as f64 <= room {
        lines.into_iter().map(Cut::from).collect()
    } else {
        let kept = slice_at(room - 1.0, lines.len());
        let rest = drawing.cut(&lines[kept..].join(" "), width, Role::Constraint);
        let whole = lines.into_iter().take(kept).map(Cut::from);
        whole.chain([rest]).collect()
    };
    shown
        .into_iter()
        .enumerate()
        .map(|(at, written)| {
            let mut item = text_cut(
                card.x + left,
                card.y + top + LINE * (at as f64 + 0.5),
                written,
                11.0,
                400.0,
                token("foreground"),
            )
            .part("text")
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

/// A name of an Inside list as it is drawn: its text, its width, whether in a box; or how many
/// more there are, and which.
struct InsideItem {
    text: Cut,
    width: f64,
    boxed: bool,
}

/// `insideRows`: the first few names, each in a box, and how many more there are, wrapped to a width.
fn inside_rows(
    inside: &[String],
    width: f64,
    shown: usize,
    drawing: &Drawing,
) -> Vec<Vec<InsideItem>> {
    let mut items: Vec<InsideItem> = inside
        .iter()
        .take(shown)
        .map(|name| {
            let text = drawing.cut(name, width - 2.0 * INSIDE_PAD_X - 2.0, Role::Inside);
            // On the canvas a box whose name is cut is as wide as it may be.
            let said = match text.room.filter(|_| drawing.live.is_some()) {
                Some(room) => room,
                None => drawing.width(&text.text, Role::Inside),
            };
            let width = said + 2.0 * INSIDE_PAD_X + 2.0;
            InsideItem {
                text,
                width,
                boxed: true,
            }
        })
        .collect();
    if inside.len() > shown {
        let more = format!("+{} more", inside.len() - shown);
        let width = drawing.width(&more, Role::Inside) + 2.0 * INSIDE_MORE;
        items.push(InsideItem {
            text: Cut {
                text: more,
                full: Some(inside[shown..].join("\n")),
                room: None,
            },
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
    rows
}

/// `insideNear`: the first rows of an Inside list near; the names there is no room for are said on
/// the last one there is.
fn inside_near(inside: &[String], width: f64, drawing: &Drawing) -> Vec<Vec<InsideItem>> {
    let mut rows = inside_rows(inside, width, INSIDE_SHOWN, drawing);
    let left = rows.split_off(rows.len().min(INSIDE_ROWS));
    if !left.is_empty()
        && let Some(last) = rows.last_mut().and_then(|row| row.last_mut())
    {
        let said = |item: &InsideItem| {
            let whole = item.text.full.as_ref().unwrap_or(&item.text.text);
            whole.clone()
        };
        let all: Vec<String> = std::iter::once(said(last))
            .chain(left.iter().flatten().map(said))
            .collect();
        last.text.full = Some(all.join("\n"));
    }
    rows
}

/// `insideTall`: how tall so many rows are.
fn inside_tall(rows: usize) -> f64 {
    rows as f64 * INSIDE_ROW + (rows - 1) as f64 * INSIDE_GAP
}

/// `farInside`: an Inside list far out, as large as a text is there (`small`), and how much larger that
/// is: as many of the first names as there is room for whole, and how many more there are; with room
/// for none how many there are; else nothing.
fn far_inside(
    inside: &[String],
    width: f64,
    height: f64,
    small: Option<f64>,
    drawing: &Drawing,
) -> (Vec<Vec<InsideItem>>, f64) {
    let Some(small) = small else {
        return (Vec::new(), 1.0);
    };
    let scale = small / 10.0;
    let room = width / scale;
    let fits = |rows: &Vec<Vec<InsideItem>>| {
        let whole = |item: &InsideItem| item.width <= room && item.text.room.is_none();
        inside_tall(rows.len()) * scale <= height && rows.iter().flatten().all(whole)
    };
    let shown = (1..=inside.len().min(INSIDE_SHOWN)).rev();
    let found = shown
        .map(|shown| inside_rows(inside, room, shown, drawing))
        .find(fits);
    let count = || {
        let text = format!("{} inside", inside.len());
        let width = drawing.width(&text, Role::Inside) + 2.0 * INSIDE_PAD_X + 2.0;
        let text = Cut {
            text,
            full: Some(inside.join("\n")),
            room: None,
        };
        vec![vec![InsideItem {
            text,
            width,
            boxed: true,
        }]]
    };
    let rows = found.or_else(|| Some(count()).filter(fits));
    (rows.unwrap_or_default(), scale)
}

/// `insideList`: the rows of an Inside list drawn, from `top`, each centred on `middle`, `scale` times
/// as large.
fn inside_list(
    rows: &[Vec<InsideItem>],
    middle: f64,
    top: f64,
    scale: f64,
    drawing: &Drawing,
) -> Item {
    if scale != 1.0 {
        let mut list = inside_list(rows, 0.0, 0.0, 1.0, drawing).at(middle, top);
        list.scale = Some(scale);
        return list;
    }
    let mut items = Vec::new();
    for (at, row) in rows.iter().enumerate() {
        let y = top + at as f64 * (INSIDE_ROW + INSIDE_GAP);
        let widths = row.iter().fold(0.0, |sum, one| sum + one.width);
        let mut x = middle - (widths + INSIDE_GAP * (row.len() as f64 - 1.0)) / 2.0;
        for item in row {
            if item.boxed {
                let at = [x, y, item.width, INSIDE_ROW];
                items.extend(bordered(at, INSIDE_RADIUS, token("card"), drawing));
            }
            items.push(
                text_cut(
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
                )
                .in_line(drawing.line(INSIDE_LINE)),
            );
            x += item.width + INSIDE_GAP;
        }
    }
    Item::group(items).part("inside").data("inside", "")
}

/// Class-box layout of a code element: `.object-card.is-code` in assets/main.css (`CODE`).
const CODE_RADIUS: f64 = 4.0;
const CODE_TYPE_TOP: f64 = 8.0;
const CODE_NAME_TOP: f64 = 3.0;
const CODE_NAME_BOTTOM: f64 = 8.0;
const CODE_SIGN: f64 = 18.0;
const CODE_GAP: f64 = 6.0;
/// How far an icon lies over the one before it.
const CODE_LAP: f64 = 8.0;
/// How wide a logo may be.
const CODE_LOGO: f64 = 44.0;
/// Beside a slanted name.
const CODE_LEAN: f64 = 2.0;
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

/// A line across a card from border to border; on the canvas it lies under `y`, not on it.
fn rule_across(card: &SceneCard, y: f64, drawing: &Drawing) -> Item {
    let edge = edge_of(drawing);
    let y = y + edge / 2.0;
    Item::line(card.x + edge, y, card.x + card.width - edge, y).stroke(token("border"))
}

/// `badgeAt`: a code element's badge, its letter in a ring, its left end at x, in the middle of a row.
fn badge_at(data: &CardData, x: f64, middle: f64, drawing: &Drawing) -> [Item; 2] {
    let colour = token("kind-code");
    let letter = code_badge(data.technology.as_deref());
    let ink = token("card-foreground");
    [
        Item::circle(x + CODE_SIGN / 2.0, middle, CODE_SIGN / 2.0 - 0.5)
            .part("icon")
            .fill(colour.clone())
            .fill_opacity(0.14)
            .stroke(colour)
            .stroke_opacity(0.55),
        text(x + CODE_SIGN / 2.0, middle, letter, 10.0, 600.0, ink)
            .in_line(drawing.line(10.0))
            .part("icon")
            .mono(),
    ]
}

/// The row of a code element's name on the canvas (`codeRow`), in the middle of its room: the
/// badge, the icons, one over the other's edge, and the name over the lines it takes beside them,
/// `pad` around it, a slanted one with room for its last letter's lean.
struct CodeRow {
    left: f64,
    top: f64,
    width: f64,
    /// The room its name has far out.
    height: f64,
    pad: f64,
}

impl CodeRow {
    /// Draws it, and says how tall it is.
    fn of(
        self,
        said: &str,
        data: &CardData,
        look: NameLook,
        drawing: &Drawing,
        items: &mut Vec<Item>,
    ) -> f64 {
        // Far out its badge and its logos would take the name's room.
        if drawing.far().is_some() {
            let room = self.width + 2.0 * (PAD_X - FAR_PAD);
            let name = Name::of(said, NameRoom::on(data, room), self.height, drawing);
            let height = name.height();
            items.extend(name.at(self.left + self.width / 2.0, self.top, look));
            return height;
        }
        // A logo is as wide as it is, up to a word's width; one there is no picture of a square.
        let mut wide = 0.0;
        let mut icons = Vec::new();
        for icon in icons_of(data, drawing) {
            let ratio = match drawing.live {
                Some(live) if drawing.has_icon(icon) => (live.icon_ratio)(icon),
                _ => 1.0,
            };
            let from = if icons.is_empty() {
                0.0
            } else {
                wide - CODE_LAP
            };
            let width = js_min(CODE_SIGN * ratio, CODE_LOGO);
            wide = from + width;
            icons.push((icon, from, width));
        }
        // The place of the icons has a gap on both sides, also with none in it.
        let signs = CODE_SIGN + CODE_GAP + wide + CODE_GAP;
        let beside = if look.italic { CODE_LEAN } else { self.pad };
        let room = self.width - signs - 2.0 * beside;
        let place = NameRoom {
            pad: beside,
            anywhere: true,
            ..NameRoom::on(data, room)
        };
        let name = CardName::of(said, place, drawing);
        let from = self.left + (self.width - signs - 2.0 * beside - name.width) / 2.0;
        let height = name.height;
        let middle = self.top + height / 2.0;
        items.extend(badge_at(data, from, middle, drawing));
        for (icon, x, width) in icons {
            let x = from + CODE_SIGN + CODE_GAP + x;
            let top = middle - CODE_SIGN / 2.0;
            let mut picture = icon_picture(icon, x, top, CODE_SIGN, drawing);
            if picture.kind == "image" {
                picture.width = Some(width);
            }
            items.push(picture);
        }
        items.extend(name.at(from + signs + beside, self.top, look));
        height
    }
}

/// `codeCard`: a code element as a class box: what it is in guillemets, its badge, the language's
/// icon and its name, a line, and its members from the left; a rule in the text a line across.
fn code_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let edge = edge_of(drawing);
    let left = card.x + edge + PAD_X;
    let inner = card.width - 2.0 * (edge + PAD_X);
    let bottom = card.y + card.height - edge;
    let mut items = own_box(card, CODE_RADIUS, drawing);
    let kind = type_of(data, drawing);
    let type_height = match drawing.far() {
        Some(_) => under_edge(data, drawing),
        None => type_height_of(data, drawing),
    };
    if !kind.is_empty() {
        let at = (
            card.x + card.width / 2.0,
            card.y + edge + CODE_TYPE_TOP + type_height / 2.0,
        );
        items.extend(type_line(data, &format!("«{kind}»"), at, inner, drawing));
    }
    let name_top = card.y + edge + CODE_TYPE_TOP + type_height + CODE_NAME_TOP;
    let is_abstract = is_abstract_code(data.technology.as_deref());
    let name_height = if drawing.live.is_some() {
        let look = NameLook {
            italic: is_abstract,
            underline: false,
        };
        let row = CodeRow {
            left,
            top: name_top,
            width: inner,
            height: bottom - name_top,
            pad: 0.0,
        };
        row.of(&data.name, data, look, drawing, &mut items)
    } else {
        // The badge, the icons and the name stand together in the middle.
        let icons = icons_of(data, drawing);
        let signs = (1.0 + icons.len() as f64) * (CODE_SIGN + CODE_GAP);
        let name = drawing.cut(&data.name, inner - signs, Role::Name);
        let row = name_top + NAME_LINE / 2.0;
        let mut x = card.x + (card.width - signs - drawing.width(&name.text, Role::Name)) / 2.0;
        items.extend(badge_at(data, x, row, drawing));
        x += CODE_SIGN + CODE_GAP;
        for icon in icons {
            let top = row - CODE_SIGN / 2.0;
            items.push(icon_picture(icon, x, top, CODE_SIGN, drawing));
            x += CODE_SIGN + CODE_GAP;
        }
        items.push(
            text_cut(x, row, name, 15.0, 600.0, token("card-foreground"))
                .part("title")
                .anchor("start")
                .italic(is_abstract),
        );
        NAME_LINE
    };
    let mut y = name_top + name_height + CODE_NAME_BOTTOM;
    if let Some(source) = drawing.live.and_then(|_| source_of(data)) {
        let middle = card.x + card.width / 2.0;
        items.push(source_line(source, middle, y, inner, drawing));
        y += TYPE_LINE;
    }
    items.push(rule_across(card, y, drawing));
    if drawing.live.is_some() {
        items.extend(text_under(card, y + EDGE, bottom, &CODE_TEXT, drawing));
        return vec![Item::group(items)];
    }

    // The members, top to bottom, a rule of the text as a line between them; what the box has no
    // room for is left out, and an ellipsis in the last line says so.
    let mut said: Vec<Option<String>> = Vec::new();
    let mut part: Vec<&str> = Vec::new();
    let description = data.description.as_deref().unwrap_or("");
    for line in description.split('\n') {
        if !is_rule(line) {
            part.push(line);
        } else {
            said.extend(plain_lines(&part.join("\n")).into_iter().map(Some));
            said.push(None);
            part.clear();
        }
    }
    said.extend(plain_lines(&part.join("\n")).into_iter().map(Some));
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
            None => items.push(rule_across(card, y + CODE_RULE / 2.0, drawing)),
            Some(line) => members.push((line, y + CODE_MEMBER_LINE / 2.0)),
        }
        y += height;
    }
    let shown = members.len();
    for (index, (line, y)) in members.into_iter().enumerate() {
        let line = if cut && index + 1 == shown {
            "…".to_string()
        } else {
            drawing.truncate(&line, inner, Role::Member)
        };
        items.push(
            text(left, y, line, 10.5, 400.0, MUTED)
                .mono()
                .anchor("start"),
        );
    }
    vec![Item::group(items)]
}

/// `textUnder`: a card's text under its rows, from `top` to `bottom`: cut off there; far out whole,
/// clear of the card's badge, or none.
fn text_under(
    card: &SceneCard,
    top: f64,
    bottom: f64,
    look: &TextLook,
    drawing: &Drawing,
) -> Option<Item> {
    let text = read_text(&card.data, card.width - 2.0 * EDGE, look, drawing)?;
    let clear = badge_room(&card.data, drawing);
    let fits = !text.whole || text.height <= bottom - top - clear;
    fits.then(|| text.at(card.x + EDGE, top, bottom - top))
}

/// How large the keywords over a name are and the line they stand in: far out as large as they are
/// read there.
fn keywords_set(drawing: &Drawing) -> (f64, f64) {
    let size = drawing.far().map_or(UML_KEYWORDS, |far| far.keywords);
    (size, UML_KEYWORDS_LINE * (size / UML_KEYWORDS))
}

/// The keywords over a name in a room so wide, their middle at x, y.
fn keywords_item(said: &str, (x, y): (f64, f64), room: f64, size: f64, drawing: &Drawing) -> Item {
    let scale = size / UML_KEYWORDS;
    let mut said = drawing.cut(said, room / scale, Role::Keywords);
    said.room = said.room.map(|_| room);
    let wide = drawing.width(&said.text, Role::Keywords) * scale;
    let mut item = text_cut(x, y, said, size, 400.0, MUTED)
        .in_line(drawing.line(UML_KEYWORDS_LINE * scale))
        .part("keywords");
    if scale != 1.0 {
        item.width = Some(wide);
    }
    item
}

/// A UML classifier's layout: `.object-card.is-uml` and `.card-compartment` (`UML`).
const UML_RADIUS: f64 = 4.0;
const UML_PAD_X: f64 = 12.0;
const UML_KEYWORDS_TOP: f64 = 7.0;
const UML_KEYWORDS_LINE: f64 = 12.6;
/// How large they are near.
const UML_KEYWORDS: f64 = 10.5;
const UML_NAME_TOP: f64 = 8.0;
const UML_NAME_AFTER_KEYWORDS: f64 = 1.0;
const UML_NAME_BOTTOM: f64 = 6.0;
const UML_ROW_X: f64 = 10.0;
const UML_ROW_PAD: f64 = 3.0;
const UML_ROW: f64 = 16.0;
const UML_LEAST: f64 = 9.0;
const UML_TEXT_PAD: f64 = 6.0;
const UML_TEXT_LINE: f64 = 15.125;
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

/// `unseen`: what a card says and has no room to show, a line each, where it would stand: a room
/// of no height. Only in a live picture. Where a last row is shown, that says what follows it.
fn unseen(lines: &[&str], [x, y, width]: [f64; 3], drawing: &Drawing) -> Option<Item> {
    if drawing.live.is_none() || lines.is_empty() {
        return None;
    }
    let mut room = Item::group(Vec::new()).at(x, y);
    room.clip = Some(Area {
        x: 0.0,
        y: 0.0,
        width,
        height: 0.0,
    });
    Some(room.full(Some(lines.join("\n"))))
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
    set: NameLook,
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
    let edge = edge_of(drawing);
    let inner = card.width - 2.0 * (edge + UML_PAD_X);
    let middle = card.x + card.width / 2.0;
    let kind = type_of(data, drawing);
    let type_height = type_height_of(data, drawing);
    let type_room = if kind.is_empty() {
        0.0
    } else {
        type_height + UML_TYPE_BOTTOM + 2.0
    };
    // On the canvas a code element says what it is on top, and has its badge beside its name.
    let is_code = drawing.live.is_some() && data.kind == "code";
    let bottom = card.y + card.height - edge - if is_code { 0.0 } else { type_room };
    let ground = card_fill(data, plain_ground(data, drawing));
    let ground = bordered(room_of(card), look.radius, ground, drawing);
    let mut items = seen_through(ground, data, drawing);
    let mut y = card.y + edge + under_edge(data, drawing);
    if is_code && !kind.is_empty() {
        let at = (middle, y + 2.0 + type_height / 2.0);
        items.extend(type_line(data, &format!("«{kind}»"), at, inner, drawing));
        y += type_room;
    }
    // A SysML actor's stick figure over its keyword (SysML 7/10).
    if look.figure {
        if drawing.live.is_none() {
            y += 4.0;
        }
        items.push(
            Item::group(vec![Item::circle(12.0, 6.0, 5.0), Item::path(FIGURE_PATH)])
                .part("figure")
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
            let (size, line) = keywords_set(drawing);
            let at = (middle, y + line / 2.0);
            items.push(keywords_item(keywords, at, inner, size, drawing));
            y += line + UML_NAME_AFTER_KEYWORDS;
        }
        None => y += UML_NAME_TOP,
    }
    // The canvas shows a classifier's icons left of its name, as any card's; the export has none.
    if is_code {
        let row = CodeRow {
            left: card.x + edge + UML_PAD_X,
            top: y,
            width: inner,
            height: bottom - y,
            pad: UML_PAD_X,
        };
        y += row.of(&look.name, data, look.set, drawing, &mut items) + UML_NAME_BOTTOM;
    } else {
        let icons = match drawing.live {
            Some(_) => icons_of(data, drawing),
            None => Vec::new(),
        };
        let wider = match drawing.far() {
            Some(_) => 2.0 * (UML_PAD_X - FAR_PAD),
            None => 0.0,
        };
        let beside = icons_room(&icons);
        let mut room = NameRoom {
            pad: UML_PAD_X,
            spare: beside,
            ..NameRoom::on(data, inner + wider - 2.0 * beside)
        };
        if look.keywords.is_none() {
            room = room.beside_open(data, drawing);
        }
        let name = Name::of(&look.name, room, bottom - y, drawing);
        let name_height = name.height();
        items.extend(name.at(middle, y, look.set));
        for (i, icon) in icons.into_iter().enumerate() {
            let x = card.x + edge + UML_PAD_X + room.clear + i as f64 * ICON_STEP;
            let top = y + name_height / 2.0 - ICON / 2.0;
            items.push(icon_picture(icon, x, top, ICON, drawing));
        }
        y += name_height + UML_NAME_BOTTOM;
    }
    if let Some(source) = drawing.live.and_then(|_| source_of(data)) {
        items.push(source_line(source, middle, y, inner, drawing));
        y += TYPE_LINE;
    }

    for compartment in &look.compartments {
        let mut drawn = Vec::new();
        if y < bottom {
            drawn.push(rule_across(card, y, drawing));
        } else if drawing.live.is_none() {
            break;
        }
        let top = y;
        let mut at = y + 1.0 + UML_ROW_PAD;
        let rows = &compartment.rows;
        let mut left: Vec<&str> = rows.iter().map(|row| row.text.as_str()).collect();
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
                .in_line(drawing.line(COMPARTMENT_NAME_LINE))
                .italic(true)
                .data("compartment-name", ""),
            );
            at += COMPARTMENT_NAME_LINE;
        }
        let row_x = edge
            + if compartment.titled {
                SYSML_ROW_X
            } else {
                UML_ROW_X
            };
        for (index, row) in rows.iter().enumerate() {
            if at + UML_ROW > bottom {
                break;
            }
            left.clear();
            let mut line = drawing.cut(&row.text, card.width - 2.0 * row_x, Role::Description);
            if index + 1 < rows.len() && at + 2.0 * UML_ROW > bottom {
                let rest: Vec<&str> = rows[index..].iter().map(|one| one.text.as_str()).collect();
                line.full = Some(rest.join("\n"));
            }
            drawn.push(
                text_cut(
                    card.x + row_x,
                    at + UML_ROW / 2.0,
                    line,
                    11.0,
                    400.0,
                    token("card-foreground"),
                )
                .in_line(drawing.line(UML_ROW))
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
        let room = [card.x + row_x, js_min(y, bottom), card.width - 2.0 * row_x];
        drawn.extend(unseen(&left, room, drawing));
        if !drawn.is_empty() {
            items.push(
                Item::group(drawn)
                    .part("compartment")
                    .data("compartment", compartment.what.clone()),
            );
        }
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
    // Its text under the compartments, in the export as plain lines, as many as there is room for.
    if let Some(said) = written(data).filter(|_| y < bottom || drawing.live.is_some()) {
        if drawing.live.is_some() {
            let look = if is_code { &CODE_TEXT } else { &PART_TEXT };
            let top = js_min(y + EDGE, bottom);
            if let Some(text) = text_under(card, top, bottom, look, drawing) {
                if y < bottom {
                    items.push(rule_across(card, y, drawing));
                }
                items.push(text);
            }
        } else {
            items.push(rule_across(card, y, drawing));
            y += 1.0 + UML_TEXT_PAD;
            for line in text_lines(said, inner, drawing) {
                if y + UML_TEXT_LINE > bottom {
                    break;
                }
                let at = y + UML_TEXT_LINE / 2.0;
                items.push(text_line(card.x + UML_PAD_X, at, line).anchor("start"));
                y += UML_TEXT_LINE;
            }
        }
    }
    if !kind.is_empty() && !is_code {
        let at = (
            middle,
            card.y + card.height - edge - UML_TYPE_BOTTOM - type_height / 2.0,
        );
        items.extend(type_line(data, &kind, at, inner, drawing));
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
        set: NameLook {
            italic,
            underline: object,
        },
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
    let edge = edge_of(drawing);
    let mut inner = card.clone();
    if subject.is_some() {
        inner.x = card.x + edge + SUBJECT_PAD;
        inner.y = card.y + edge + SUBJECT_HEAD;
        inner.width = card.width - 2.0 * (edge + SUBJECT_PAD);
        inner.height = card.height - 2.0 * edge - SUBJECT_HEAD - SUBJECT_PAD;
    }
    let classifier = ClassifierLook {
        radius,
        keywords: Some(sysml_keyword_of(sysml)),
        name: if data.uml.is_some() {
            data.name.clone()
        } else {
            crate::sysml::title(&data.name, Some(sysml))
        },
        set: NameLook {
            italic: truthy(sysml.get("isAbstract")),
            underline: false,
        },
        compartments,
        figure: sysml_metaclass(data) == Some("ActorUsage"),
    };
    let drawn = Item::group(classifier_parts(&inner, classifier, drawing))
        .data("sysml-card", data.name.clone())
        .data("sysml", look);
    let Some(subject) = subject else {
        return vec![drawn];
    };
    let name = drawing.cut(
        &subject,
        card.width - 2.0 * SUBJECT_NAME_X,
        Role::Description,
    );
    vec![
        Item::group(vec![
            outline_rect(card)
                .fill(Paint::None)
                .stroke(token("card-foreground")),
            text_cut(
                card.x + edge + SUBJECT_NAME_X,
                card.y + edge + SUBJECT_NAME_Y,
                name,
                11.0,
                400.0,
                token("card-foreground"),
            )
            .in_line(drawing.line(16.0))
            .part("subject")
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
/// On the canvas (`LIVE_TABLE`): its name's room under the card's border, from `NAME` on, a line
/// under it, wider keys.
const LIVE_TABLE_HEAD: f64 = 36.75;
const LIVE_TABLE_NAME: f64 = 9.0;
const LIVE_TABLE_KEY: f64 = 20.0;

/// `tableCard`: its name over a line on a tinted ground, then a row per column with its key, its
/// name and, at the right, its type, as many as there is room for.
fn table_card(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let data = &card.data;
    let edge = edge_of(drawing);
    let (table_head, table_key) = match drawing.live {
        Some(_) => (LIVE_TABLE_HEAD, LIVE_TABLE_KEY),
        None => (TABLE_HEAD, TABLE_KEY),
    };
    let icons = match drawing.live {
        Some(_) => icons_of(data, drawing),
        None => Vec::new(),
    };
    let far = drawing.far().is_some();
    let pad = if far { FAR_PAD } else { PAD_X };
    let beside = icons_room(&icons);
    let name_room = card.width - 2.0 * (edge + pad) - 2.0 * beside;
    let room = NameRoom {
        pad: PAD_X,
        spare: beside,
        ..NameRoom::on(data, name_room)
    };
    let room = room.beside_open(data, drawing);
    let middle = card.x + card.width / 2.0;
    let lower = under_edge(data, drawing);
    let (name_height, name) = match drawing.live {
        Some(_) => {
            let height = card.height - LIVE_TABLE_NAME - lower - 2.0 * EDGE;
            let name = Name::of(&data.name, room, height, drawing);
            let top = card.y + EDGE + LIVE_TABLE_NAME + lower;
            (name.height(), name.at(middle, top, NameLook::default()))
        }
        None => {
            let name = drawing.cut(&data.name, name_room, Role::Name);
            let (y, ink) = (card.y + TABLE_HEAD / 2.0, token("card-foreground"));
            let name = text_cut(middle, y, name, 15.0, 600.0, ink).part("title");
            (NAME_LINE, vec![name])
        }
    };
    // Where its name ends, and where its columns start, under the line.
    let mut table_head = table_head + lower + name_height - NAME_LINE;
    if far {
        table_head = js_min(table_head, card.height - TABLE_RADIUS);
    }
    let head = card.y + table_head;
    let first_row = head + edge;
    // On the canvas the grey of what is not ours.
    let colour = match drawing.live {
        Some(_) if data.external => MUTED,
        _ => kind_token(&data.kind),
    };
    let (left, right) = (card.x, card.x + card.width);
    // The tint of its head: on the canvas within the border, else to the middle of its line.
    let tint = if drawing.live.is_some() {
        EDGE
    } else {
        EDGE / 2.0
    };
    let mut items = own_box(card, TABLE_RADIUS, drawing);
    items.extend([
        Item::path(format!(
            "M{} {}V{}Q{} {} {} {}H{}Q{} {} {} {}V{}Z",
            n(left + tint),
            n(head),
            n(card.y + TABLE_RADIUS),
            n(left + tint),
            n(card.y + tint),
            n(left + TABLE_RADIUS),
            n(card.y + tint),
            n(right - TABLE_RADIUS),
            n(right - tint),
            n(card.y + tint),
            n(right - tint),
            n(card.y + TABLE_RADIUS),
            n(head)
        ))
        .fill(colour)
        .fill_opacity(0.09),
        rule_across(card, head, drawing),
    ]);
    items.extend(name);
    for (i, icon) in icons.into_iter().enumerate() {
        let x = card.x + edge + 8.0 + room.clear + i as f64 * ICON_STEP;
        let top = (card.y + edge + head) / 2.0 - ICON / 2.0;
        items.push(icon_picture(icon, x, top, ICON, drawing));
    }
    let (over, room) = match drawing.live {
        Some(_) => {
            let (over, foot) = table_under(card, table_head, &mut items, drawing);
            (over, foot - first_row - over)
        }
        None => (0.0, card.height - TABLE_HEAD - 2.0),
    };
    let room = js_max(0.0, (room / TABLE_ROW).floor());
    let columns = data.columns.as_deref().unwrap_or(&[]);
    if room == 0.0 {
        let y = js_min(first_row + over, card.y + card.height - EDGE);
        let said: Vec<String> = columns.iter().map(|one| column_said(one, true)).collect();
        let said: Vec<&str> = said.iter().map(String::as_str).collect();
        let none = unseen(&said, [left + EDGE, y, card.width - 2.0 * EDGE], drawing);
        items.extend(none.map(|none| none.part("compartment")));
    }
    let shown = slice_at(room, columns.len());
    for (at, column) in columns[..shown].iter().enumerate() {
        let top = first_row + over + at as f64 * TABLE_ROW;
        // On the canvas a row's line is in its height.
        let line = if at + 1 < columns.len() { edge } else { 0.0 };
        let y = top + (TABLE_ROW - line) / 2.0;
        if drawing.live.is_some() && at > 0 {
            items.push(
                Item::line(
                    left + EDGE,
                    top - EDGE / 2.0,
                    right - EDGE,
                    top - EDGE / 2.0,
                )
                .part("compartment")
                .stroke(token("border"))
                .stroke_opacity(0.55),
            );
        }
        let name_left = left + edge + TABLE_PAD_LEFT + table_key + TABLE_GAP;
        let kind = match column.column_type.as_deref() {
            Some(kind) if !kind.is_empty() => Some(drawing.cut(kind, TABLE_TYPE, Role::Type)),
            _ => None,
        };
        let kind_room = kind.as_ref().map_or(edge * TABLE_GAP, |kind| {
            drawing.width(&kind.text, Role::Type) + TABLE_GAP
        });
        let key = column.key.as_deref().filter(|k| !k.is_empty());
        if let Some(key) = key {
            let colour = match key {
                "primary" => Paint::Line("yellow".into()),
                "foreign" => Paint::Line("blue".into()),
                _ => MUTED,
            };
            let mut sign = text(
                left + edge + TABLE_PAD_LEFT + table_key / 2.0,
                y,
                "",
                8.5,
                600.0,
                colour,
            )
            .in_line(drawing.line(12.75))
            .part("compartment")
            .mono();
            sign.text = key_sign(key).map(Into::into);
            items.push(sign);
        }
        let mut name = drawing.cut(
            &column.name,
            right - edge - TABLE_PAD_RIGHT - kind_room - name_left,
            Role::Description,
        );
        if at as f64 == room - 1.0 && columns.len() as f64 > room {
            let rest = columns[at..].iter().enumerate();
            let rest: Vec<String> = rest.map(|(i, one)| column_said(one, i > 0)).collect();
            name.full = Some(rest.join("\n"));
        }
        items.push(
            text_cut(
                name_left,
                y,
                name,
                11.0,
                if key == Some("primary") { 600.0 } else { 400.0 },
                token("card-foreground"),
            )
            .in_line(drawing.line(16.5))
            .part("compartment")
            .anchor("start"),
        );
        if let Some(kind) = kind {
            items.push(
                text_cut(right - edge - TABLE_PAD_RIGHT, y, kind, 10.0, 400.0, MUTED)
                    .in_line(drawing.line(15.0))
                    .part("compartment")
                    .mono()
                    .anchor("end"),
            );
        }
    }
    items
}

/// What a column's key says before its name (`KEY_SIGN`).
fn key_sign(key: &str) -> Option<&'static str> {
    match key {
        "primary" => Some("PK"),
        "foreign" => Some("FK"),
        "unique" => Some("UQ"),
        _ => None,
    }
}

/// `columnSaid`: a column in words: its key, its name, its type. The last one shown has its key
/// beside it.
fn column_said(column: &TableColumn, keyed: bool) -> String {
    let key = column.key.as_deref().filter(|_| keyed);
    let words = [
        key.and_then(key_sign),
        Some(column.name.as_str()),
        column.column_type.as_deref(),
    ];
    let said = words.into_iter().flatten().filter(|said| !said.is_empty());
    said.collect::<Vec<_>>().join(" ")
}

/// `tableUnder`: what a table's card says besides its name and columns, which only the canvas
/// shows: where it was gathered from under its name, that it has no columns yet, its text under
/// its columns and what it is at its bottom. Gives how much of its height it takes over the
/// columns, and where they end.
fn table_under(
    card: &SceneCard,
    table_head: f64,
    items: &mut Vec<Item>,
    drawing: &Drawing,
) -> (f64, f64) {
    let data = &card.data;
    let middle = card.x + card.width / 2.0;
    let inner = card.width - 2.0 * (EDGE + UML_PAD_X);
    let kind = type_of(data, drawing);
    let type_height = type_height_of(data, drawing);
    let mut bottom = card.y + card.height - EDGE;
    if !kind.is_empty() {
        let at = (middle, bottom - UML_TYPE_BOTTOM - type_height / 2.0);
        items.extend(type_line(data, &kind, at, inner, drawing));
        bottom -= type_height + UML_TYPE_BOTTOM + 2.0;
    }
    let mut y = card.y + table_head + EDGE;
    let mut over = 0.0;
    if let Some(source) = source_of(data) {
        items.push(source_line(source, middle, y, inner, drawing));
        over = TYPE_LINE;
        y += over;
    }
    let columns = data.columns.as_ref().map_or(0, Vec::len);
    let mut none = 0.0;
    if columns == 0 {
        let (lines, height) = empty_table(middle, y, inner, drawing);
        items.extend(lines);
        none = height;
    }
    let width = card.width - 2.0 * EDGE;
    let text = read_text(data, width, &PART_TEXT, drawing);
    // The text keeps its room, the columns take what is left; both stand from the top.
    let Some(text) = text else {
        return (over, bottom);
    };
    let top = if columns == 0 {
        y + none
    } else {
        let ends = y + columns as f64 * TABLE_ROW;
        js_max(y, js_min(ends, bottom - EDGE - text.height))
    };
    let clear = badge_room(data, drawing);
    if text.whole && top + EDGE + text.height > bottom - clear {
        return (over, bottom);
    }
    if top < bottom {
        items.push(rule_across(card, top, drawing));
    }
    let from = js_min(top + EDGE, bottom);
    items.push(text.at(card.x + EDGE, from, bottom - top - EDGE));
    (over, js_min(top, bottom))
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

/// `kindless`: for a UML node drawn as a card: its look says what it is, so the kind's sign is not
/// before its type.
fn kindless<'a>(drawing: &Drawing<'a>) -> Drawing<'a> {
    Drawing {
        live: drawing.live.map(|live| Live {
            kindless: true,
            ..live
        }),
        ..Drawing::new(drawing.measure, drawing.icons)
    }
}

/// `activityCard`: an object node (square corners) or a call behavior action (UML's rake in its corner), J106.
fn activity_card(shown: &SceneCard, node: &str, drawing: &Drawing) -> Vec<Item> {
    let mut drawn = card(&without_uml(shown), &kindless(drawing));
    if node == "ObjectNode" {
        cornered(&mut drawn, RADIUS, 2.0, None);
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
    let mut items = card(&plain, &kindless(drawing));
    let ink = token("foreground");
    cornered(&mut items, RADIUS, 0.0, Some(ink.clone()));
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
    items.push(
        text(shown.x + 6.0, shown.y + 8.0, tag, 11.0, 600.0, ink)
            .part("keywords")
            .anchor("start"),
    );
    if let Some(lines) = lines {
        // On the canvas all of it stands within the card's border, the name in the middle of its room.
        let edge = edge_of(drawing);
        let inner = shown.width - 2.0 * (edge + INLINE_SIDE);
        let pad = match drawing.far() {
            Some(_) => FAR_PAD,
            None => PAD_X,
        };
        let beside = match drawing.live {
            Some(_) => 2.0 * (edge + pad),
            None => PAD_X,
        };
        let name_room = shown.width - INLINE_NAME_LEFT - beside;
        let middle = shown.x + edge + pad + INLINE_NAME_LEFT + name_room / 2.0;
        // Far out its name is larger, and its messages start as much lower.
        let mut lower = 0.0;
        if drawing.far().is_some() {
            let height = shown.height - 2.0 * edge - PAD_TOP - INLINE_BOTTOM;
            let room = NameRoom {
                width: name_room,
                ..NameRoom::default()
            };
            let name = Name::of(&shown.data.name, room, height, drawing);
            lower = js_max(0.0, name.height() - NAME_LINE);
            items.extend(name.at(middle, shown.y + edge + PAD_TOP, NameLook::default()));
        } else {
            let name = drawing.cut(&shown.data.name, name_room, Role::Name);
            let (x, y, anchor) = match drawing.live {
                Some(_) => (middle, shown.y + edge + PAD_TOP + NAME_LINE / 2.0, "middle"),
                None => (
                    shown.x + INLINE_NAME_LEFT,
                    shown.y + INLINE_NAME_TOP,
                    "start",
                ),
            };
            items.push(
                text_cut(x, y, name, 15.0, 600.0, token("card-foreground"))
                    .anchor(anchor)
                    .in_line(drawing.line(NAME_LINE))
                    .part("title"),
            );
        }
        let top = shown.y + edge + INLINE_TOP + lower;
        let rows = shown.height - 2.0 * edge - INLINE_TOP - lower - INLINE_BOTTOM;
        let room = js_max(0.0, (rows / INLINE_LINE).floor());
        if room == 0.0 {
            let y = js_min(top, shown.y + shown.height);
            let said: Vec<&str> = lines.iter().map(String::as_str).collect();
            let none = unseen(&said, [shown.x + edge + INLINE_SIDE, y, inner], drawing);
            items.extend(none.map(|none| none.part("compartment")));
        }
        for (i, line) in lines[..slice_at(room, lines.len())].iter().enumerate() {
            let mut said = drawing.cut(line, inner, Role::Inside);
            if i as f64 == room - 1.0 && lines.len() as f64 > room {
                said.full = Some(lines[i..].join("\n"));
            }
            items.push(
                text_cut(
                    shown.x + edge + INLINE_SIDE,
                    top + INLINE_LINE * (i as f64 + 0.5),
                    said,
                    INLINE_SIZE,
                    400.0,
                    token("card-foreground"),
                )
                .in_line(drawing.line(INLINE_LINE))
                .part("compartment")
                .anchor("start")
                .data("inline-message", ""),
            );
        }
    }
    let metaclass = uml_metaclass(&shown.data).unwrap_or_default().to_string();
    vec![Item::group(items).data("interaction-node", metaclass)]
}

/// `NAME_GROUND`: the ground of a name beside a sign on the canvas: as high as its lines, that much
/// wider on either side.
const NAME_GROUND_PAD: f64 = 2.0;
const NAME_GROUND_LINE: f64 = 13.97;
const NAME_GROUND_SIZE: f64 = 11.0;

/// `besideSign`: the name of a port or a junction as the canvas has it, on a light ground over what
/// is there; `x` is where the ground begins, ends or has its middle, `y` its middle near. Far out it
/// is larger, from the same place on: beside its sign around that middle, `under` it down, else up;
/// no wider than `room` then, it wraps at its spaces (J179).
fn beside_sign(
    name: &str,
    (x, y, anchor): (f64, f64, &'static str),
    under: bool,
    room: f64,
    drawing: &Drawing,
) -> Vec<Item> {
    let far = drawing.far();
    let size = far.map_or(NAME_GROUND_SIZE, |far| far.port);
    let larger = size / NAME_GROUND_SIZE;
    let own = far.map_or(f64::INFINITY, |_| room / larger);
    let lines = port_name_lines(name, own, drawing.measure);
    let line = NAME_GROUND_LINE * larger;
    let wide = |most: f64, line: &(String, f64)| most.max(line.1);
    let width = lines.iter().fold(0.0, wide) * larger + 2.0 * NAME_GROUND_PAD;
    let (left, pad) = match anchor {
        "start" => (x, NAME_GROUND_PAD),
        "end" => (x - width, -NAME_GROUND_PAD),
        _ => (x - width / 2.0, 0.0),
    };
    let more = (lines.len() - 1) as f64 * line;
    let grown = (line - NAME_GROUND_LINE) / 2.0;
    let first = match (anchor, under) {
        ("middle", true) => y + grown,
        ("middle", false) => y - grown - more,
        _ => y - more / 2.0,
    };
    let ground = Item::rect(left, first - line / 2.0, width, lines.len() as f64 * line)
        .part("title")
        .r(2.0)
        .fill(token("card"))
        .fill_opacity(0.85);
    let said = |(i, (said, wide)): (usize, (String, f64))| {
        let y = first + i as f64 * line;
        let mut item = text(x + pad, y, said, size, 400.0, token("foreground"))
            .in_line(Some(line))
            .part("title")
            .anchor(anchor);
        item.width = far.map(|_| wide * larger);
        item
    };
    let said = lines.into_iter().enumerate().map(said);
    iter::once(ground).chain(said).collect()
}

/// `portCard`: a UML port (J109) or a SysML port usage (J140): a small square on its box's border,
/// its name beside it away from the box.
fn port_card(card: &SceneCard, drawing: &Drawing) -> Item {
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
    // On the canvas a pixel nearer: the page counts from within the border of the square.
    let (beside, above) = if drawing.live.is_some() {
        (2.0, 8.0)
    } else {
        (3.0, 9.0)
    };
    let (x, y, anchor) = match side {
        Some(Side::Right) => (card.x - beside, middle_y, "end"),
        Some(Side::Left) => (card.x + card.width + beside, middle_y, "start"),
        Some(Side::Top) => (middle_x, card.y + card.height + above, "middle"),
        _ => (middle_x, card.y - above, "middle"),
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
    if drawing.live.is_some() {
        let room = match outside {
            true => outside_name_width(&name) - 2.0 * NAME_GROUND_PAD,
            false => f64::INFINITY,
        };
        let under = side == Some(Side::Top);
        items.extend(beside_sign(&name, (x, y, anchor), under, room, drawing));
    } else {
        items.push(
            text(x, y, name, 11.0, 400.0, ink)
                .part("title")
                .anchor(anchor),
        );
    }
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
            .part("interfaces")
            .data("uml-interfaces", "")
            .at(card.x, card.y)
            .fill(Paint::None)
            .stroke(token("foreground"))
            .stroke_width(1.3),
    ]
}

/// `perspectiveBadge`: a card's badge under a perspective (J12): its tag in a pill in the tag's
/// colour, across the middle of its bottom edge, with what it means as its tooltip.
fn perspective_badge(card: &SceneCard, drawing: &Drawing) -> Vec<Item> {
    let Some(badge) = card.data.perspective.as_ref() else {
        return Vec::new();
    };
    let colour = Paint::Line(badge.colour.clone());
    let words = drawing.cut(&badge.tag, card.width * 0.8 - 16.0, Role::Badge);
    let width = drawing.width(&words.text, Role::Badge) + 16.0;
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
            text_cut(
                x + width / 2.0,
                y + 8.0,
                words,
                10.0,
                600.0,
                token("card-foreground"),
            ),
        ])
        .part("badge")
        .data("perspective", "")
        .title(format!("Perspective: {} - {}", badge.group, badge.tag)),
    ]
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::collections::HashSet;

    use super::*;

    /// Near, the keywords over a name are measured once, to see whether they fit: how wide they are is
    /// said only where they are another size (#119).
    #[test]
    fn keywords_are_measured_once_near() {
        let measured = Cell::new(0);
        let measure = |text: &str, _: Role| {
            measured.set(measured.get() + 1);
            text.len() as f64
        };
        let icons = HashSet::new();
        let drawing = Drawing::new(&measure, &icons);
        for (size, wide) in [(UML_KEYWORDS, None), (2.0 * UML_KEYWORDS, Some(26.0))] {
            measured.set(0);
            let item = keywords_item("«interface»", (0.0, 0.0), 100.0, size, &drawing);
            assert_eq!(item.width, wide);
            assert_eq!(measured.get(), if wide.is_some() { 2 } else { 1 });
        }
    }
}
