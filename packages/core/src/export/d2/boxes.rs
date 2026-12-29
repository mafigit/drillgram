//! A box as D2 writes it, and what it draws beside one of UML: the lollipops and sockets of its interfaces, the
//! ball and socket of an assembly. What a label does not say of UML stands in comments, which D2 keeps.

use serde_json::{Map, Value};

use super::super::members;
use super::super::words::{base64, id, is, list, metaclass, text, unbroken};
use super::{kind_words, quote};
use crate::display::notation::{
    classifier_keyword, constraint_text, guillemets, print_slot, typed_name, uml_keywords,
};
use crate::js::stringify;
use crate::ocl::objects::is_classifier;
use crate::scene::frames::sysml_keyword_of;
use crate::uml_data::{UML_METACLASSES, tidy_uml_element};

/// The comment of what D2 draws only for the eye: its block is not read back.
pub(super) const DRAWN_ONLY: &str = "# UML drawn only";

/// The key of the lollipop of an interface a box provides: no element's id, which has no hyphen.
pub(super) fn lollipop_key(id: &str, at: usize) -> String {
    format!("{id}-provides-{}", at + 1)
}

/// The key of the socket of an interface a box requires.
pub(super) fn socket_key(id: &str, at: usize) -> String {
    format!("{id}-requires-{}", at + 1)
}

/// Fill, border and text of a box, as in C4's own examples; grey for what is not ours.
fn colours(e: &Value) -> [&'static str; 3] {
    let kind = text(e, "kind");
    if is(e, "external") {
        return if kind == Some("person") {
            ["#686868", "#5c5c5c", "#ffffff"]
        } else {
            ["#999999", "#8a8a8a", "#ffffff"]
        };
    }
    match kind.unwrap_or_default() {
        "person" => ["#08427b", "#073b6f", "#ffffff"],
        "softwareSystem" => ["#1168bd", "#0b4884", "#ffffff"],
        "container" => ["#438dd5", "#3c7fc0", "#ffffff"],
        "component" => ["#85bbf0", "#78a8d8", "#000000"],
        "code" => ["#f4f4f5", "#52525b", "#18181b"],
        "infrastructureNode" | "deploymentNode" => ["#ffffff", "#888888", "#000000"],
        _ => ["#ffffff", "#666666", "#222222"],
    }
}

/// `D2_SHAPE`: D2's name for a shape of ours it has; a sticky note is a page, as UML draws a note.
fn shape(e: &Value) -> Option<&'static str> {
    Some(match text(e, "shape")? {
        "cylinder" => "cylinder",
        "queue" => "queue",
        "document" => "document",
        "hexagon" => "hexagon",
        "diamond" => "diamond",
        "circle" => "circle",
        "stadium" => "oval",
        "parallelogram" => "parallelogram",
        "cloud" => "cloud",
        "page" | "stickyNote" => "page",
        "folder" => "package",
        "step" => "step",
        "callout" => "callout",
        "storedData" => "stored_data",
        "text" => "text",
        "table" => "sql_table",
        _ => return None,
    })
}

/// The bracket a C4 element has under its name, `[Container: Go]`, a deployment node's count after it.
fn kind_bracket(e: &Value) -> Option<String> {
    if text(e, "kind") == Some("box") {
        return None;
    }
    let external = if is(e, "external") { "External " } else { "" };
    let technology = text(e, "technology").map_or(String::new(), |t| format!(": {t}"));
    let count = text(e, "instances").map_or(String::new(), |many| format!(" x{many}"));
    Some(format!("[{external}{}{technology}]{count}", kind_words(e)))
}

/// `decorated(elementLabel(element), …)`: the label of a box that is no class, with what it draws of UML (its
/// keyword and stereotypes over the name, a type after it, slots and a constraint under it) or of SysML.
fn label(e: &Value) -> String {
    let name = text(e, "name").unwrap_or_default();
    let mut lines = Vec::new();
    match (e.get("uml"), e.get("sysml")) {
        (Some(uml), _) => {
            let kind = metaclass(e);
            let keywords = match kind {
                Some("Actor" | "UseCase") => {
                    let own = list(uml, "stereotypes").iter().filter_map(Value::as_str);
                    own.map(str::to_string).collect()
                }
                _ => uml_keywords(uml),
            };
            if !keywords.is_empty() {
                lines.push(unbroken(&guillemets(&keywords)));
            }
            let after = match (kind, text(uml, "classifier")) {
                (Some("Port" | "Property"), _) => typed_name("", Some(uml)),
                (Some("InstanceSpecification"), Some(classifier)) => format!(" : {classifier}"),
                _ => String::new(),
            };
            lines.push(format!("{name}{}", unbroken(&after)));
            let slots = list(uml, "slots").iter();
            lines.extend(slots.map(|slot| unbroken(&print_slot(slot))));
            lines.extend(constraint_text(Some(uml)));
        }
        (None, Some(sysml)) => lines.extend([sysml_keyword_of(sysml), name.into()]),
        (None, None) => lines.push(name.into()),
    }
    lines.extend(kind_bracket(e));
    if let Some(description) = text(e, "description") {
        lines.extend([String::new(), description.into()]);
    }
    lines.join("\n")
}

/// Whether a box is written as a D2 class: a classifier with no outline of its own, and not an actor that is a
/// person, drawn as one.
fn is_class(e: &Value) -> bool {
    let kind = metaclass(e);
    is_classifier(kind)
        && e.get("shape").is_none()
        && !(kind == Some("Actor") && text(e, "kind") == Some("person"))
}

fn class_label(e: &Value, uml: &Value) -> String {
    let keywords = uml_keywords(uml);
    let mut lines = Vec::new();
    if !keywords.is_empty() {
        lines.push(guillemets(&keywords));
    }
    lines.push(text(e, "name").unwrap_or_default().into());
    if is(uml, "isAbstract") {
        lines.push("{abstract}".into());
    }
    lines.extend(kind_bracket(e));
    lines.join("\n")
}

/// What stands in braces at the end of a feature, where D2 still sees the sign of its visibility.
fn modifiers(of: &Value, said: [(&str, &str); 3]) -> String {
    let said: Vec<&str> = (said.iter())
        .filter(|(key, _)| is(of, key))
        .map(|(_, word)| *word)
        .collect();
    if said.is_empty() {
        String::new()
    } else {
        format!(" {{{}}}", said.join(", "))
    }
}

/// A class's fields and methods: its literals, attributes and operations.
fn class_fields(uml: &Value, indent: &str, lines: &mut Vec<String>) {
    let literals = list(uml, "literals").iter().filter_map(Value::as_str);
    lines.extend(literals.map(|literal| format!("{indent}{}", quote(literal))));
    for a in list(uml, "attributes") {
        let said = [("isStatic", "static"), ("isReadOnly", "readOnly"), ("", "")];
        let key = quote(&(members::attribute(a) + &modifiers(a, said)));
        let of = quote(text(a, "type").unwrap_or_default());
        lines.push(format!("{indent}{key}: {of}"));
    }
    for o in list(uml, "operations") {
        let said = [
            ("isStatic", "static"),
            ("isAbstract", "abstract"),
            ("isQuery", "query"),
        ];
        let key = quote(&(members::operation(o) + &modifiers(o, said)));
        let returned = text(o, "returnType").map(|of| format!(": {}", quote(of)));
        lines.push(format!("{indent}{key}{}", returned.unwrap_or_default()));
    }
}

/// The metaclass a class's keywords say: the first that is a classifier's, else a class.
fn keywords_say(uml: &Value) -> &'static str {
    let keywords = uml_keywords(uml);
    let said = keywords.first().and_then(|first| {
        let mut all = UML_METACLASSES.iter();
        all.find(|m| classifier_keyword(Some(m)) == Some(first.as_str()))
    });
    said.copied().unwrap_or("Class")
}

/// The comments that keep a box's UML whole (or a frame's), and that it is a note.
pub(super) fn uml_comments(e: &Value, as_class: bool, indent: &str, lines: &mut Vec<String>) {
    let on = text(e, "attachedTo");
    if let Some(given) = e.get("uml") {
        let uml = tidy_uml_element(Some(given)).unwrap_or_else(|| given.clone());
        let kind = text(&uml, "metaclass").unwrap_or_default();
        if !as_class || keywords_say(&uml) != kind {
            lines.push(format!("{indent}# UML {kind}"));
        }
        // What a class's label and fields say of its UML, and what any other box's comment has said.
        let said: &[&str] = if as_class {
            &[
                "metaclass",
                "isAbstract",
                "stereotypes",
                "attributes",
                "operations",
                "literals",
            ]
        } else {
            &["metaclass"]
        };
        let parts = uml.as_object().into_iter().flatten();
        let parts = parts.filter(|(key, _)| !said.contains(&key.as_str()));
        let parts: Map<_, _> = parts
            .map(|(key, part)| (key.clone(), part.clone()))
            .collect();
        if !parts.is_empty() {
            let parts = stringify(&Value::Object(parts));
            lines.push(format!("{indent}# UML {parts}"));
        }
        if let Some(on) = on.filter(|_| kind == "Port") {
            lines.push(format!("{indent}# UML port of {on}"));
        }
    }
    if text(e, "shape") == Some("stickyNote") {
        let on = on.map(|on| format!(" on {on}")).unwrap_or_default();
        lines.push(format!("{indent}# UML note{on}"));
    }
}

/// `elementBlock`: a box's block, and beside it the lollipops and sockets of the interfaces it provides and
/// requires.
pub(super) fn write(e: &Value, indent: &str, lines: &mut Vec<String>) {
    let inner = format!("{indent}  ");
    let [fill, stroke, font] = colours(e);
    let style = format!("fill: \"{fill}\"; stroke: \"{stroke}\"; font-color: \"{font}\"");
    let key = quote(id(e));
    let uml = e.get("uml");
    if let Some(uml) = uml.filter(|_| is_class(e)) {
        lines.push(format!("{indent}{key}: {} {{", quote(&class_label(e, uml))));
        lines.push(format!("{inner}shape: class"));
        let tooltip = text(e, "description").map(quote);
        lines.extend(tooltip.map(|said| format!("{inner}tooltip: {said}")));
        class_fields(uml, &inner, lines);
        uml_comments(e, true, &inner, lines);
        lines.push(format!("{inner}style: {{{style}}}"));
    } else {
        let (shape, person) = (shape(e), text(e, "kind") == Some("person"));
        lines.push(format!("{indent}{key}: {} {{", quote(&label(e))));
        if person {
            lines.push(format!("{inner}shape: c4-person"));
        }
        lines.extend(shape.map(|shape| format!("{inner}shape: {shape}")));
        for column in list(e, "columns") {
            let [name, of] = ["name", "type"].map(|key| text(column, key).unwrap_or_default());
            let key = match text(column, "key") {
                Some("primary") => " {constraint: primary_key}",
                Some("foreign") => " {constraint: foreign_key}",
                Some("unique") => " {constraint: unique}",
                _ => "",
            };
            lines.push(format!("{inner}{}: {}{key}", quote(name), quote(of)));
        }
        uml_comments(e, false, &inner, lines);
        if let Some(sysml) = e.get("sysml").filter(|_| uml.is_none()) {
            let kind = text(sysml, "metaclass").unwrap_or_default();
            lines.push(format!("{inner}# SysML {kind}"));
        }
        // A node is UML's 3D box: D2 draws a rectangle so.
        let node = matches!(metaclass(e), Some("Node" | "ExecutionEnvironment"));
        let solid = if shape.is_none() && !person && node {
            "; 3d: true"
        } else {
            ""
        };
        lines.push(format!("{inner}style: {{{style}{solid}}}"));
    }
    lines.push(format!("{indent}}}"));
    beside(e, indent, lines);
}

fn beside(e: &Value, indent: &str, lines: &mut Vec<String>) {
    let Some(uml) = e.get("uml") else { return };
    let mut block = |key: String, name: &Value, inside: &[&str]| {
        let (key, name) = (quote(&key), quote(name.as_str().unwrap_or_default()));
        lines.push(format!("{indent}{key}: {name} {{"));
        lines.extend(inside.iter().map(|line| format!("{indent}  {line}")));
        lines.push(format!("{indent}}}"));
    };
    let (width, height, near) = (
        "width: 16",
        "height: 16",
        "label.near: outside-bottom-center",
    );
    for (at, name) in list(uml, "provided").iter().enumerate() {
        let style = "style: {fill: \"#ffffff\"; stroke: \"#666666\"}";
        let inside = ["shape: circle", width, height, near, DRAWN_ONLY, style];
        block(lollipop_key(id(e), at), name, &inside);
    }
    for (at, name) in list(uml, "required").iter().enumerate() {
        // A half circle open to the left, its back on the right, where its line comes from its box.
        let icon = icon(16, &arc(1), None);
        let inside = ["shape: image", &icon, width, height, near, DRAWN_ONLY];
        block(socket_key(id(e), at), name, &inside);
    }
}

/// D2 has no half circle, but takes an image as a shape, which may be an SVG in the file itself.
fn icon(width: u8, socket: &str, ball: Option<u8>) -> String {
    let ball = ball.map(|x| format!("<circle cx=\"{x}\" cy=\"8\" r=\"4.5\" fill=\"#ffffff\" stroke=\"#666666\" stroke-width=\"1.5\"/>"));
    let svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"16\" viewBox=\"0 0 {width} 16\">{socket}{}</svg>",
        ball.unwrap_or_default()
    );
    let address = base64(svg.as_bytes());
    format!("icon: \"data:image/svg+xml;base64,{address}\"")
}

/// A socket, open to the right (`sweep` 0) or to the left.
fn arc(sweep: u8) -> String {
    format!(
        "<path d=\"M10 2A6 6 0 0 {sweep} 10 14\" fill=\"none\" stroke=\"#666666\" stroke-width=\"1.5\"/>"
    )
}

/// The ball and socket of an assembly, beside its source; turned when it is written from its target.
pub(super) fn joint(key: &str, back: bool, indent: &str, lines: &mut Vec<String>) {
    let icon = if back {
        icon(20, &arc(1), Some(6))
    } else {
        icon(20, &arc(0), Some(14))
    };
    lines.push(format!("{indent}{}: \"\" {{", quote(key)));
    let inside = ["shape: image", &icon, "width: 20", "height: 16", DRAWN_ONLY];
    lines.extend(inside.iter().map(|line| format!("{indent}  {line}")));
    lines.push(format!("{indent}}}"));
}
