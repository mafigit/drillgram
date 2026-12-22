//! What the package at the end of a SysML v2 text says of the drawing
//! (`packages/model/src/sysml/text/layout.ts`, the half that reads): where each view draws its
//! boxes (`DiagramLayout`), and what the diagram draws beyond SysML.

use crate::sysml_text::cst::{Kind, NodeId, string_value};
use crate::sysml_text::document::{Document, ElementId};
use crate::sysml_text::errors::Fault;

/// `SYSML_NO_SHAPE`: a box with no outline of its own where its metaclass gives one.
pub const NO_SHAPE: &str = "none";

/// `SysmlBoxPlace`: where a view draws one element, named by its qualified name.
#[derive(Clone, Debug)]
pub struct Place {
    pub element: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// `SysmlViewLayout`.
#[derive(Debug)]
pub struct ViewLayout {
    pub view: String,
    pub boxes: Vec<Place>,
    pub enclosing: Option<bool>,
}

/// `SysmlBoxData`: what a diagram draws of a box that SysML has no word for.
#[derive(Debug)]
pub struct BoxRow {
    pub element: String,
    pub id: String,
    pub kind: String,
    /// `sysml = false`: the box has no SysML data.
    pub plain: bool,
    pub description: Option<String>,
    pub technology: Option<String>,
    pub external: bool,
    pub instances: Option<String>,
    pub role: Option<String>,
    pub fill: Option<String>,
    pub shape: Option<String>,
    pub icons: Option<String>,
}

/// `SysmlLineData`.
#[derive(Debug)]
pub struct LineRow {
    pub source: String,
    pub target: String,
    pub label: Option<String>,
    pub technology: Option<String>,
    pub metaclass: Option<String>,
    pub colour: Option<String>,
    pub style: Option<String>,
}

/// `SysmlMessageData`: the kind of a message by its sequence and its place there, from 1.
#[derive(Debug)]
pub struct MessageRow {
    pub sequence: String,
    pub place: f64,
    pub kind: String,
}

/// `SysmlDrawing`.
#[derive(Debug, Default)]
pub struct Drawing {
    pub views: Vec<ViewLayout>,
    /// The diagram's level and its notation.
    pub view: Option<(String, Option<String>)>,
    pub boxes: Vec<BoxRow>,
    pub lines: Vec<LineRow>,
    /// The members the compartments "ports" and "parameters" list, by their qualified names.
    pub ports: Vec<String>,
    pub parameters: Vec<String>,
    pub messages: Vec<MessageRow>,
}

/// `isSysmlLayoutPackage`: `package DiagramLayouts` with `metadata def DiagramLayout` in it.
pub fn is_layout_package(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    element.owner.is_none()
        && element.metaclass == "Package"
        && element.name.as_deref() == Some("DiagramLayouts")
        && element.members.iter().any(|member| {
            let member = document.element(*member);
            member.metaclass == "MetadataDefinition"
                && member.name.as_deref() == Some("DiagramLayout")
        })
}

/// A value of a feature as the layout reads it; anything else is no value.
#[derive(Clone, Debug)]
enum Literal {
    Text(String),
    Number(f64),
    Bool(bool),
    Other,
}

/// The features set in the body of a metadata usage, the first of each name.
struct Features(Vec<(String, Vec<Literal>)>);

impl Features {
    fn get(&self, name: &str) -> &[Literal] {
        let found = self.0.iter().find(|(key, _)| key == name);
        found.map_or(&[], |(_, values)| values)
    }

    /// The one value of a feature.
    fn one(&self, name: &str) -> Option<&Literal> {
        match self.get(name) {
            [one] => Some(one),
            _ => None,
        }
    }

    fn text(&self, name: &str) -> Option<String> {
        match self.one(name) {
            Some(Literal::Text(text)) => Some(text.clone()),
            _ => None,
        }
    }

    fn is(&self, name: &str, wanted: bool) -> bool {
        matches!(self.one(name), Some(Literal::Bool(said)) if *said == wanted)
    }
}

/// `metadataOf`: the metadata usages of a definition of ours, in the order of the text.
fn metadata_of(document: &Document, definition: &str) -> Vec<Features> {
    let is_of = |id: &ElementId| {
        let element = document.element(*id);
        element.metaclass == "MetadataUsage"
            && element
                .reference("typing")
                .and_then(|typing| typing.path.last()?.last())
                .is_some_and(|last| last == definition)
    };
    let features = |id: ElementId| {
        let mut features: Vec<(String, Vec<Literal>)> = Vec::new();
        for member in &document.element(id).members {
            let member = document.element(*member);
            let (Some(name), Some(value)) = (member.effective_name(), &member.value) else {
                continue;
            };
            if features.iter().all(|(known, _)| known != name) {
                features.push((name.to_string(), literals(document, value.expression)));
            }
        }
        Features(features)
    };
    (0..document.all.len())
        .filter(is_of)
        .map(features)
        .collect()
}

/// `literals`: the literals of an expression, sequences flattened.
fn literals(document: &Document, id: NodeId) -> Vec<Literal> {
    let tree = &document.tree;
    let parts: Vec<NodeId> = tree.child_nodes(id).collect();
    let first = tree.child_tokens(id).next();
    let one = match tree.node(id).kind {
        "SequenceExpression" => {
            return parts
                .iter()
                .flat_map(|part| literals(document, *part))
                .collect();
        }
        "LiteralExpression" => first.map_or(Literal::Other, |at| {
            let text = tree.token_text(at);
            match tree.token(at).kind {
                Kind::String => Literal::Text(string_value(text)),
                Kind::Integer | Kind::Real => Literal::Number(text.parse().unwrap_or(f64::NAN)),
                _ if text == "true" => Literal::Bool(true),
                _ if text == "false" => Literal::Bool(false),
                _ => Literal::Other,
            }
        }),
        "OperatorExpression" => {
            let sign = first.map(|at| tree.token_text(at));
            let value = match (&parts[..], sign) {
                ([part], Some("-" | "+")) => literals(document, *part).into_iter().next(),
                _ => None,
            };
            match value {
                Some(Literal::Number(n)) => Literal::Number(if sign == Some("-") { -n } else { n }),
                _ => Literal::Other,
            }
        }
        _ => Literal::Other,
    };
    vec![one]
}

/// `rows`: a name and four numbers each; what is none is skipped, value by value.
fn places(values: &[Literal]) -> Vec<Place> {
    let mut found = Vec::new();
    let mut at = 0;
    while at < values.len() {
        if let Some(
            [
                Literal::Text(element),
                Literal::Number(x),
                Literal::Number(y),
                Literal::Number(width),
                Literal::Number(height),
            ],
        ) = values.get(at..at + 5)
        {
            found.push(Place {
                element: element.clone(),
                x: *x,
                y: *y,
                width: *width,
                height: *height,
            });
            at += 4;
        }
        at += 1;
    }
    found
}

/// `readSysmlLayout`: the layout kept in a text, view by view.
fn read_layout(document: &Document) -> Vec<ViewLayout> {
    metadata_of(document, "DiagramLayout")
        .iter()
        .map(|features| ViewLayout {
            view: match features.get("viewName").first() {
                Some(Literal::Text(name)) => name.clone(),
                _ => String::new(),
            },
            boxes: places(features.get("boxes")),
            enclosing: match features.one("enclosing") {
                Some(Literal::Bool(said)) => Some(*said),
                _ => None,
            },
        })
        .collect()
}

/// `readSysmlDrawing`: all the package at the end of a text keeps. What does not read as ours is
/// skipped.
pub fn read_drawing(document: &Document) -> Result<Drawing, Fault> {
    let mut drawing = Drawing {
        views: read_layout(document),
        ..Drawing::default()
    };
    let endless = (drawing.views.iter().flat_map(|view| &view.boxes)).any(|place| {
        ![place.x, place.y, place.width, place.height]
            .iter()
            .all(|n| n.is_finite())
    });
    if endless {
        return Err(Fault::Unported(
            "a layout with a number past the greatest there is",
        ));
    }
    if let Some(view) = metadata_of(document, "DiagramView").first()
        && let Some(level) = view.text("level")
    {
        drawing.view = Some((level, view.text("notation")));
    }
    for one in metadata_of(document, "DiagramBox") {
        let (Some(element), Some(id), Some(kind)) =
            (one.text("element"), one.text("id"), one.text("kind"))
        else {
            continue;
        };
        drawing.boxes.push(BoxRow {
            element,
            id,
            kind,
            plain: one.is("sysml", false),
            description: one.text("description"),
            technology: one.text("technology"),
            external: one.is("external", true),
            instances: one.text("instances"),
            role: one.text("role"),
            fill: one.text("fill"),
            shape: one.text("shape"),
            icons: one.text("icons"),
        });
    }
    for one in metadata_of(document, "DiagramLine") {
        let (Some(source), Some(target)) = (one.text("source"), one.text("target")) else {
            continue;
        };
        drawing.lines.push(LineRow {
            source,
            target,
            label: one.text("label"),
            technology: one.text("technology"),
            metaclass: one.text("metaclass"),
            colour: one.text("colour"),
            style: one.text("style"),
        });
    }
    for one in metadata_of(document, "DiagramRow") {
        let Some(element) = one.text("element") else {
            continue;
        };
        match one.text("compartment").as_deref() {
            Some("ports") => drawing.ports.push(element),
            Some("parameters") => drawing.parameters.push(element),
            _ => {}
        }
    }
    for one in metadata_of(document, "DiagramMessage") {
        let (Some(sequence), Some(Literal::Number(place)), Some(kind)) =
            (one.text("sequence"), one.one("place"), one.text("kind"))
        else {
            continue;
        };
        if place.fract() == 0.0 && *place >= 1.0 {
            drawing.messages.push(MessageRow {
                sequence,
                place: *place,
                kind,
            });
        }
    }
    Ok(drawing)
}
