//! SysML v2 as a typed layer on the box model (`packages/model/src/sysml`), beside UML: what a box
//! or a line is in SysML stays its `sysml` data, JSON in the order the model writes it
//! (`sysml_data.rs` tidies it). Here what the model's changes read of it on the views: a card's
//! title, a pin's side, a port's name outside its box, the notation a view is drawn in.

use serde_json::Value;

use crate::boxes::{self, is_placed};
use crate::frames::{Rect, card_box};
use crate::js;
use crate::model::{ModelObject, Point, Size, View, Workspace};
use crate::sysml_data;
use crate::uml::{self, Side};

/// The metaclass of a box's `sysml` data; none for a box that has none.
pub fn metaclass(object: Option<&ModelObject>) -> Option<&str> {
    sysml_data::metaclass(object.and_then(|o| o.sysml.as_ref()))
}

/// A text of a box's `sysml` data.
fn text<'v>(sysml: &'v Value, key: &str) -> Option<&'v str> {
    sysml.get(key).and_then(Value::as_str)
}

/// `pinSide`: the side a SysML parameter's pin stands on by its direction (SysML 6/10): in on the
/// left, out on the right; none for an inout one and for what is no pin.
pub fn pin_side(object: &ModelObject) -> Option<Side> {
    if !sysml_data::is_pin(object.sysml.as_ref()) {
        return None;
    }
    match object.sysml.as_ref().and_then(|s| text(s, "direction")) {
        Some("in") => Some(Side::Left),
        Some("out") => Some(Side::Right),
        _ => None,
    }
}

/// `nextPinPlace`: where the next pin of a box goes on the side its direction gives it, the
/// `index`th of that side, from its middle downwards a step apart, around again from its top.
pub fn next_pin_place(b: Rect, size: Size, side: Side, index: usize) -> Point {
    let along = (b.height / 2.0 + uml::PORT_STEP * index as f64) % b.height.max(1.0);
    let x = if side == Side::Left {
        b.x
    } else {
        b.x + b.width
    };
    uml::port_place(
        b,
        size,
        Point {
            x: x - size.width / 2.0,
            y: b.y + along - size.height / 2.0,
        },
    )
}

/// `portNameOutside`: a SysML port usage's name stands outside its box (J140); a UML port's inside.
pub fn port_name_outside(port: &ModelObject) -> bool {
    metaclass(Some(port)) == Some("PortUsage") && port.uml.is_none()
}

/// About how wide a character of a port's name is, and how high the name is (`component.ts`).
pub(crate) const PORT_NAME_CHARACTER: f64 = 6.6;
const PORT_NAME_HEIGHT: f64 = 16.0;

/// `outsideNameWidth`: about how wide the name of a port outside its box is, 4 px to spare.
pub(crate) fn outside_name_width(title: &str) -> f64 {
    (js::length(title) as f64 * PORT_NAME_CHARACTER).ceil() + 4.0
}

/// `outsideNameBox`: about where the name of a port drawn outside its box stands, beside the port
/// on the side away from the box, as wide as its text with 4 px to spare.
pub fn outside_name_box(owner: Rect, port: Rect, title: &str) -> Rect {
    let width = outside_name_width(title);
    let (x, y) = (port.x + port.width / 2.0, port.y + port.height / 2.0);
    let (x, y) = match uml::port_side(owner, port) {
        Side::Right => (port.x + port.width + 3.0, y - PORT_NAME_HEIGHT / 2.0),
        Side::Left => (port.x - 3.0 - width, y - PORT_NAME_HEIGHT / 2.0),
        Side::Top => (x - width / 2.0, port.y - 2.0 - PORT_NAME_HEIGHT),
        Side::Bottom => (x - width / 2.0, port.y + port.height + 2.0),
    };
    Rect {
        x,
        y,
        width,
        height: PORT_NAME_HEIGHT,
    }
}

/// `portNameBoxes`: the names of the ports on a view that stand outside their boxes, by the
/// ports' ids, in the model's order.
pub fn port_name_boxes(ws: &Workspace, view: &View) -> Vec<(String, Rect)> {
    ws.model
        .in_order(view.positions.keys())
        .into_iter()
        .filter_map(|port| {
            let parent = port.parent.as_deref()?;
            if !port_name_outside(port) || !is_placed(view, parent) {
                return None;
            }
            let title = title(&port.name, port.sysml.as_ref());
            Some((
                port.id.clone(),
                outside_name_box(card_box(view, parent), card_box(view, &port.id), &title),
            ))
        })
        .collect()
}

/// `SYSML_KEYWORDS` (sysml/text/lexer.ts): SysML v2's reserved words, which a name is quoted for.
const SYSML_KEYWORDS: &str = "\
    about abstract accept action actor after alias all allocate allocation analysis and as \
    assert assign assume at attribute bind binding by calc case comment concern connect \
    connection constant constraint crosses decide def default defined dependency derived do \
    doc else end entry enum event exhibit exit expose false filter first flow for fork frame \
    from hastype if implies import in include individual inout interface istype item join \
    language library locale loop merge message meta metadata new nonunique not null \
    objective occurrence of or ordered out package parallel part perform port private \
    protected public redefines ref references render rendering rep require requirement \
    return satisfy send snapshot specializes stakeholder standard state subject subsets \
    succession terminate then timeslice to transition true until use variant variation \
    verification verify via view viewpoint when while xor";

/// `sysmlName` (sysml/text/writer.ts): a name as SysML writes it, plain when it is a basic name
/// and no keyword, else in single quotes, a backslash, a quote and the control characters
/// escaped (`escape`).
pub fn sysml_name(name: &str) -> String {
    if is_basic_name(name) && !SYSML_KEYWORDS.split(' ').any(|word| word == name) {
        return name.to_string();
    }
    let mut out = String::from("'");
    for c in name.chars() {
        match c {
            '\\' | '\'' => {
                out.push('\\');
                out.push(c);
            }
            '\u{8}' => out.push_str("\\b"),
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            '\u{c}' => out.push_str("\\f"),
            '\r' => out.push_str("\\r"),
            '\u{b}' => out.push_str("\\v"),
            _ => out.push(c),
        }
    }
    out.push('\'');
    out
}

/// `/^[A-Za-z_][A-Za-z0-9_]*$/`.
pub fn is_basic_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `isRequirementMetaclass`: a requirement or a constraint, whose card says its id before its name.
fn is_requirement(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "RequirementDefinition"
                | "ConstraintDefinition"
                | "ConcernDefinition"
                | "ViewpointDefinition"
                | "RequirementUsage"
                | "ConstraintUsage"
                | "ConcernUsage"
                | "ViewpointUsage"
        )
    )
}

/// `sysmlTitle`: what a usage's card says as its title, `engine : Engine[2]`; `^` where it is
/// inherited; a definition's and a package's, its name.
pub fn title(name: &str, sysml: Option<&Value>) -> String {
    let Some(sysml) = sysml else {
        return name.to_string();
    };
    // What a usage has from its definition (J152): `^controller : Controller`.
    if sysml.get("inherited").is_some() {
        let mut own = sysml.clone();
        if let Some(map) = own.as_object_mut() {
            map.shift_remove("inherited");
        }
        return format!("^{}", title(name, Some(&own)));
    }
    let metaclass = text(sysml, "metaclass");
    // A send or an accept named by its keyword alone says what it sends or accepts: `Stop() to driver`.
    let keyword = match metaclass {
        Some("SendActionUsage") => Some("send"),
        Some("AcceptActionUsage") => Some("accept"),
        _ => None,
    };
    if keyword == Some(name)
        && let Some(payload) = sysml.get("payload")
    {
        let pieces = [
            payload.as_str().map(str::to_string),
            text(sysml, "via").map(|via| format!("via {via}")),
            text(sysml, "receiver").map(|to| format!("to {to}")),
        ];
        return pieces
            .into_iter()
            .flatten()
            .filter(|piece| !piece.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
    }
    // A perform named by its keyword alone says what it performs.
    if metaclass == Some("PerformActionUsage")
        && name == "perform action"
        && sysml.get("type").is_none()
        && let Some(performs) = text(sysml, "performs")
    {
        return performs.to_string();
    }
    let id = match text(sysml, "shortName") {
        Some(short) if is_requirement(metaclass) => format!("<{short}> "),
        _ => String::new(),
    };
    let conjugated = sysml.get("isConjugated") == Some(&Value::Bool(true));
    let typed = text(sysml, "type")
        .map(|t| format!(" : {}{t}", if conjugated { "~" } else { "" }))
        .unwrap_or_default();
    let multiplicity = text(sysml, "multiplicity")
        .map(|m| format!("[{m}]"))
        .unwrap_or_default();
    format!("{id}{name}{typed}{multiplicity}")
}

/// `nearestNotation`: the notation a view is drawn in, its own, else that of its box's first view,
/// else that of the view its box stands on, up to the Overview.
pub fn nearest_notation<'w>(ws: &'w Workspace, view: &'w View) -> Option<&'w str> {
    let first = |scope: Option<&str>| {
        ws.views
            .iter()
            .map(|v| &**v)
            .find(|v| v.scope.as_deref() == scope && v.name.is_none())
    };
    let mut at = Some(view);
    let mut step = 0;
    while let Some(here) = at
        && step <= ws.views.len()
    {
        if let Some(notation) = here.notation.as_deref() {
            return Some(notation);
        }
        at = if here.name.is_some() {
            first(here.scope.as_deref())
        } else {
            // The Overview, a view of no box, has none above it.
            let scope = here.scope.as_deref()?;
            first(boxes::object(ws, scope).and_then(|o| o.parent.as_deref()))
        };
        step += 1;
    }
    None
}

/// `standsOnInterconnection`: whether a box stands on an interconnection view (SysML 4/10).
pub fn stands_on_interconnection(ws: &Workspace, object: &ModelObject) -> bool {
    ws.views
        .iter()
        .find(|v| v.scope == object.parent && v.name.is_none())
        .is_some_and(|around| nearest_notation(ws, around) == Some("sysmlInterconnection"))
}
