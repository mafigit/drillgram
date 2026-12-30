//! "Model views" (J98) for a native editor (#105), as apps/web `session/modelViews.ts` has them: what the
//! menu offers, what the tree of the model, the dependency matrix (J88) and the grid of SysML's
//! requirements say, and where a box pressed in one of them opens. The graph is `graph_view.rs`'s.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::about::{matrix_of, requirements_of};
use super::edit::first_as_card;
use super::editor::{offer, uses};
use super::{Fault, Opened, Session};
use crate::boxes::{is_deployment_node, is_sticky_note, object};
use crate::display::notation::type_said;
use crate::js;
use crate::model::{ModelObject, ROOT_VIEW_ID, Workspace};
use crate::opened::deployed_in;
use crate::scene::frames::kind_label;

/// `modelViewsMenu`; `asked`: whether the panels of the `tags` and of the `decisions` are open.
pub(super) fn menu(session: &Session, ws: &Workspace, asked: &Value) -> Value {
    let (tags, decisions) = (asked["tags"] == true, asked["decisions"] == true);
    let lens = &session.lens;
    let perspective = || {
        let mut groups = ws.tags.iter().flatten();
        groups.any(|group| Some(&group.id) == lens.perspective.as_ref())
    };
    let tagged = tags || !lens.focus.is_empty() || !lens.hidden.is_empty() || perspective();
    let sequence = !session.locked && uses(ws, true);
    let dialog = |key: &str, says: &str| json!({ "key": key, "says": says, "opens": "dialog" });
    let panel = |key: &str, says: &str, open: bool, marked: bool| json!({ "key": key, "says": says, "opens": "panel", "open": open, "marked": marked });
    let mut entries = vec![
        dialog("matrix", "Dependency matrix"),
        dialog("graph", "Model graph"),
        dialog("tree", "Model tree"),
    ];
    if uses(ws, false) {
        entries.push(dialog("requirements", "Requirements"));
    }
    entries.push(panel("tags", "Tags and perspectives", tags, tagged));
    entries.push(panel("decisions", "Decisions", decisions, decisions));
    let mut about =
        "Model views: the matrix, the graph and the tree of the model, tags, decisions".to_string();
    if sequence {
        about.push_str(", a new sequence diagram");
        entries.push(json!({ "key": "sequence", "says": "New sequence diagram", "opens": "form", "apart": true }));
    }
    json!({ "title": "Model views", "about": about, "on": tagged || decisions, "entries": entries })
}

/// The boxes of the model by the box each is in, in the model's order, no sticky note among them.
struct Tree<'w> {
    ws: &'w Workspace,
    boxes: HashMap<Option<&'w str>, Vec<&'w ModelObject>>,
    /// The word the filter asks for, in lower case; empty: any.
    word: String,
}

impl Tree<'_> {
    /// `modelTree` and what `treeShown` keeps of it: the lines under a box, or those in no other.
    fn lines(&self, scope: Option<&ModelObject>, path: &str) -> Vec<Value> {
        let own = self.boxes.get(&scope.map(|o| o.id.as_str()));
        let own = own.map(Vec::as_slice).unwrap_or_default();
        match scope.filter(|o| is_deployment_node(Some(o))) {
            None => (own.iter())
                .filter_map(|o| self.line(o, false, path))
                .collect(),
            // What is deployed in a node stands among its parts, as the model has them.
            Some(node) => (self.ws.model.objects.iter())
                .filter(|o| !is_sticky_note(Some(o)))
                .filter_map(|o| match o.parent.as_deref() == Some(&node.id) {
                    true => self.line(o, false, path),
                    false if deployed_in(self.ws, &node.id, &o.id) => self.line(o, true, path),
                    false => None,
                })
                .collect(),
        }
    }

    /// A box's line, where it or one under it says the word. One that is deployed has none under it.
    fn line(&self, o: &ModelObject, deployed: bool, path: &str) -> Option<Value> {
        let (name, key) = (
            &o.name,
            format!("{path}/{}{}", o.id, if deployed { "@" } else { "" }),
        );
        let children = match deployed {
            true => Vec::new(),
            false => self.lines(Some(o), &key),
        };
        let mut kind = type_said(&o.kind, o.external == Some(true), o.technology.as_deref());
        if kind.is_empty() {
            kind = kind_label(&o.kind).unwrap_or_default().into();
        }
        if children.is_empty() && !js::lower(&format!("{name} {kind}")).contains(&self.word) {
            return None;
        }
        let says = format!(
            "{name} [{kind}]{}",
            if deployed { ", deployed" } else { "" }
        );
        let about = o.description.as_ref().filter(|said| !said.is_empty());
        Some(json!({
            "key": key, "id": o.id, "name": name, "type": kind, "deployed": deployed,
            "says": says, "about": about.unwrap_or(&says), "children": children,
        }))
    }
}

/// `treeShown` of the whole model; `asked`: what its `filter` says.
pub(super) fn tree(ws: &Workspace, asked: &Value) -> Value {
    let mut boxes: HashMap<Option<&str>, Vec<&ModelObject>> = HashMap::new();
    for o in ws.model.objects.iter().map(|o| &**o) {
        if !is_sticky_note(Some(o)) {
            boxes.entry(o.parent.as_deref()).or_default().push(o);
        }
    }
    let none = if boxes.contains_key(&None) {
        "Nothing says that."
    } else {
        "No boxes in the model yet."
    };
    let word = js::lower(js::trim(asked["filter"].as_str().unwrap_or_default()));
    let lines = Tree { ws, boxes, word }.lines(None, "");
    let mut shown = json!({
        "title": "Model tree",
        "about": "Every box as it stands in the others, and what is deployed in each node. Press one to open it on its diagram. Read-only.",
        "filter": { "says": "Filter", "placeholder": "Filter by name, kind or technology" },
        "lines": lines,
    });
    if lines.is_empty() {
        shown["none"] = json!(none);
    }
    shown
}

/// `matrixShown` of the box the open view is of, or of the Overview; `asked`: whether to `hideEmpty`.
pub(super) fn matrix(opened: &Opened, asked: &Value) -> Value {
    let (ws, scope) = (&opened.workspace, opened.view().scope.as_deref());
    let of = matrix_of(ws, scope);
    let hide = asked["hideEmpty"] == true;
    let from: HashSet<&str> = of.cells.keys().map(|(from, _)| *from).collect();
    let to: HashSet<&str> = of.cells.keys().map(|(_, to)| *to).collect();
    let shown = |by: &HashSet<&str>| -> Vec<&ModelObject> {
        let boxes = of.boxes.iter().copied();
        boxes
            .filter(|o| !hide || by.contains(o.id.as_str()))
            .collect()
    };
    let columns = shown(&to);
    let at: HashMap<&str, (usize, &str)> = (columns.iter().enumerate())
        .map(|(at, o)| (o.id.as_str(), (at, o.name.as_str())))
        .collect();
    let mut under: HashMap<&str, Vec<(usize, Value)>> = HashMap::new();
    let names: HashMap<&str, &str> = (of.boxes.iter())
        .map(|o| (o.id.as_str(), o.name.as_str()))
        .collect();
    for ((from, to), connections) in &of.cells {
        let (column, name) = at[to];
        let (count, ends) = (connections.len(), format!("from {} to {name}", names[from]));
        let counted = if count == 1 {
            "connection"
        } else {
            "connections"
        };
        let lines: Vec<Value> = (connections.iter())
            .map(|c| offer(ws, c)["says"].take())
            .collect();
        under.entry(from).or_default().push((
            column,
            json!({
                "column": column, "to": to, "count": count, "says": format!("{count} {counted} {ends}"),
                "title": format!("Connections {ends}"), "lines": lines,
            }),
        ));
    }
    let rows: Vec<Value> = (shown(&from).iter())
        .map(|o| {
            let mut cells = under.remove(o.id.as_str()).unwrap_or_default();
            cells.sort_by_key(|(column, _)| *column);
            let cells: Vec<Value> = cells.into_iter().map(|(_, cell)| cell).collect();
            let mut row = json!({ "id": o.id, "name": o.name });
            if let Some((own, _)) = at.get(o.id.as_str()) {
                row["own"] = json!(own);
            }
            row["cells"] = json!(cells);
            row
        })
        .collect();
    let columns: Vec<Value> = (columns.iter())
        .map(|o| json!({ "id": o.id, "name": o.name }))
        .collect();
    let of_box = scope.map_or("Overview", |id| object(ws, id).map_or(id, |o| &o.name));
    let mut shown = json!({
        "title": format!("Dependency matrix: {of_box}"),
        "about": "How many connections go from each box in a row to each box in a column, its parts' included. Read-only.",
        "hides": "Hide empty rows and columns",
        "columns": columns,
        "rows": rows,
    });
    if of.boxes.is_empty() {
        shown["none"] = json!("No boxes here yet.");
    }
    shown
}

/// `requirementsShown`: the grid of every requirement of the workspace.
pub(super) fn requirements(ws: &Workspace) -> Result<Value, Fault> {
    let names = |of: &[&ModelObject]| -> String {
        let names: Vec<&str> = of.iter().map(|o| o.name.as_str()).collect();
        names.join(", ")
    };
    let rows: Vec<Value> = (requirements_of(ws)?.iter())
        .map(|row| {
            let o = row.object;
            let said = |key: &str| o.sysml.as_ref().and_then(|s| s.get(key)).cloned();
            json!({
                "id": o.id,
                "depth": row.depth,
                "shortName": said("shortName").unwrap_or_else(|| json!("")),
                "name": o.name,
                "text": said("doc").unwrap_or_else(|| json!("")),
                "satisfiedBy": names(&row.satisfied_by),
                "verifiedBy": names(&row.verified_by),
                "about": format!("Show {} on its diagram", o.name),
            })
        })
        .collect();
    let none = rows.is_empty();
    let mut shown = json!({
        "title": "Requirements",
        "about": "Every SysML requirement of the workspace with its id and text, and what satisfies and verifies it. Read-only.",
        "columns": ["Id", "Name", "Text", "Satisfied by", "Verified by"],
        "rows": rows,
    });
    if none {
        shown["none"] = json!("No requirements yet.");
    }
    Ok(shown)
}

/// `boxShownAt`: the view a `box` pressed in one of them opens on, its card selected; `null` for no box.
pub(super) fn shown_at(ws: &Workspace, asked: &Value) -> Result<Value, Fault> {
    let Some(id) = asked["box"].as_str() else {
        return Err(Fault::Refused("This is asked with box, its id.".into()));
    };
    let Some(o) = object(ws, id) else {
        return Ok(Value::Null);
    };
    let view = match (first_as_card(ws, id), &o.parent) {
        (Some(view), _) => view.id.clone(),
        (None, None) => ROOT_VIEW_ID.into(),
        (None, Some(parent)) => format!("inside-{parent}"),
    };
    Ok(json!({ "view": view, "card": id }))
}
