//! The lines a view shows (`linesOfView`, apps/web `scene/lines.ts`, #112): the connections drawn
//! on it, those lifted from inside its cards (`lifted.rs`), and a flow's steps or a communication
//! diagram's links (`flow_lines.rs`). The lines of a box the reader leaves out go with it (J12).

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::Value;

use crate::boxes::{card_size, find_view};
use crate::communication::{CommunicationLine, communication_label, is_communication_view};
use crate::flow_lines::{flow_lines, flow_style};
use crate::lifted::{lifted_connections, lifted_label};
use crate::line_labels::{
    JUNCTION_END, allocation_label, interconnection_label, junction_end_flows, sysml_line_keyword,
    uml_line_keyword,
};
use crate::model::{Point, View, Workspace};
use crate::sysml_data::is_junction;

/// A line a view shows (`ViewLine`): a connection drawn on it, one lifted from inside its cards, a flow's step.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewLine {
    pub id: String,
    pub from: String,
    pub to: String,
    /// What it says: what it is for and, where it applies, how.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uml: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
    /// Lifted from inside a card: it stands for connections made there.
    pub lifted: bool,
}

/// `COMMUNICATION_LINK`: a line of a communication diagram is a UML link.
fn communication_link() -> Value {
    serde_json::json!({ "metaclass": "Link" })
}

/// `says`: what a relationship says, its keyword first (UML's or SysML's), then what it is for (an
/// interconnection's or an allocation's words, else its label), then how: "Sends orders to [HTTPS]".
fn says(
    label: Option<&str>,
    technology: Option<&str>,
    uml: Option<&Value>,
    sysml: Option<&Value>,
) -> Option<String> {
    let keyword = match uml {
        Some(_) => uml_line_keyword(uml),
        None => sysml_line_keyword(sysml),
    };
    let named = match uml {
        Some(_) => None,
        None => interconnection_label(label, sysml).or_else(|| allocation_label(label, sysml)),
    };
    let what = named
        .filter(|words| !words.is_empty())
        .or_else(|| label.map(str::to_string));
    let how = technology
        .filter(|t| !t.is_empty())
        .map(|t| format!("[{t}]"));
    let said = [keyword, what, how]
        .into_iter()
        .flatten()
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    (!said.is_empty()).then_some(said)
}

/// The middle of a card on a view, where it stands (`{0, 0}` where it does not).
fn middle(view: &View, id: &str) -> Point {
    let at = view.positions.get(id).copied().unwrap_or_default();
    let size = card_size(view, id);
    Point {
        x: at.x + size.width / 2.0,
        y: at.y + size.height / 2.0,
    }
}

/// `linesOfView`: the lines the view `view_id` of `ws` shows, `ws` with that view opened
/// (`openView`), without those of a box in `hidden`. None for a view that is not there (the
/// reference throws).
pub fn lines_of_view(ws: &Workspace, view_id: &str, hidden: &HashSet<String>) -> Vec<ViewLine> {
    let Some(view) = find_view(ws, view_id) else {
        return Vec::new();
    };
    let shown: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    // A junction's line to an end (SysML 4/10) draws the flows the junction carries from or to that end.
    let mut junctions: HashMap<&str, &Value> = HashMap::new();
    for o in &ws.model.objects {
        let metaclass = o
            .sysml
            .as_ref()
            .and_then(|s| s.get("metaclass"))
            .and_then(Value::as_str);
        if let Some(sysml) = o.sysml.as_ref().filter(|_| is_junction(metaclass)) {
            junctions.insert(o.id.as_str(), sysml);
        }
    }
    let own = ws
        .model
        .connections
        .iter()
        .filter(|c| shown.contains(c.id.as_str()))
        .map(|c| {
            let sysml = c.sysml.as_ref();
            let to_end = sysml
                .and_then(|s| s.get("metaclass"))
                .and_then(Value::as_str)
                == Some(JUNCTION_END);
            let carried = match (sysml, junctions.get(c.from.as_str())) {
                (Some(Value::Object(fields)), Some(junction)) if to_end => {
                    let mut fields = fields.clone();
                    let flows = junction_end_flows(Some(junction), c.label.as_deref());
                    fields.insert("flows".into(), Value::Array(flows));
                    Some(Value::Object(fields))
                }
                _ => c.sysml.clone(),
            };
            ViewLine {
                id: c.id.clone(),
                from: c.from.clone(),
                to: c.to.clone(),
                label: says(
                    c.label.as_deref(),
                    c.technology.as_deref(),
                    c.uml.as_ref(),
                    sysml,
                ),
                colour: c.colour.clone(),
                line: c.line.clone(),
                uml: c.uml.clone(),
                sysml: carried,
                lifted: false,
            }
        });
    let lifted = lifted_connections(ws, view_id).into_iter().map(|line| {
        let (label, technology) = lifted_label(&line);
        ViewLine {
            id: format!("lifted {} {}", line.from, line.to),
            label: says(label.as_deref(), technology.as_deref(), None, None),
            from: line.from,
            to: line.to,
            colour: None,
            line: None,
            uml: None,
            sysml: None,
            lifted: true,
        }
    });
    // A flow (J13): its steps, one line per pair of cards and way round, numbered. A communication
    // diagram (J112): one link per pair of lifelines, each message with an arrow towards its
    // receiver where the two cards stand.
    let communicating = is_communication_view(Some(view));
    let flows = if flow_style(Some(view)) == Some("sequence") {
        Vec::new()
    } else {
        flow_lines(ws, view_id)
    };
    let steps = flows.into_iter().map(|line| {
        let label = if communicating {
            let link = CommunicationLine {
                from: line.from.clone(),
                to: line.to.clone(),
                messages: line.messages.clone().unwrap_or_default(),
            };
            communication_label(&link, middle(view, &line.from), middle(view, &line.to))
        } else {
            line.label.clone()
        };
        ViewLine {
            id: format!("flow {} {}", line.from, line.to),
            from: line.from,
            to: line.to,
            label: Some(label),
            colour: None,
            line: None,
            uml: communicating.then(communication_link),
            sysml: None,
            lifted: false,
        }
    });
    // A box the reader's tags leave out goes with its lines (J12).
    own.chain(lifted)
        .chain(steps)
        .filter(|link| !hidden.contains(&link.from) && !hidden.contains(&link.to))
        .collect()
}
