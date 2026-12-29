//! What the SysML v2 export would write at the end of an imported text now (SysML 3/10), each box
//! named by what stays the same through a rename: `sysmlDrawingOf(sysmlDiagramOfView(ws, view),
//! true)` of `packages/model/src/sysml` (`view.ts`, `views.ts`, `tree.ts`, `sequence.ts`,
//! `viewLayout.ts`, `text/layout.ts`). An import keeps it as the text's `layout`
//! (`SysmlSource.layout`), and so does every change after an import (`withSysmlLayoutsCaptured`):
//! while the export would write the same, the text comes back as it was read.
//!
//! Only what that package says is built here: the view's boxes nested as the text nests them, where
//! each view draws them, what C4 says of them, the lines drawn their own way, the rows written as
//! members and the messages that are no transfer. Named by identity, no name is looked up.

use std::cmp::Ordering;

use serde_json::Value;

use crate::boxes::{self, card_size, find_view};
use crate::js;
use crate::model::{ModelObject, View, Workspace};
use crate::opened::find_view_inside;
use crate::quick::{HashMap, HashSet};

type Fields = serde_json::Map<String, Value>;

/// Where a view draws a box: its place and size.
#[derive(Clone, Copy)]
pub(crate) struct Place {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// An element of the view's diagram, as `sysmlDiagramOfView` writes it.
pub(crate) struct Element<'w> {
    pub object: &'w ModelObject,
    /// The box it stands in, where that is written too.
    pub inside: Option<&'w str>,
    view_enclosing: Option<bool>,
}

/// A SysML view the export writes (`SysmlDiagramView`): what its row of the layout needs.
pub(crate) struct DiagramView<'w> {
    pub view: &'w View,
    pub name: &'w str,
    pub owner: Option<&'w str>,
    pub exposes: Vec<&'w str>,
    pub within: Option<usize>,
    origin: Option<&'w Value>,
    places: HashMap<&'w str, Place>,
}

/// A SysML sequence view's interaction whose lifelines are all written (`sysmlSequencesOf`).
pub(crate) struct Sequence<'w> {
    owner: Option<&'w str>,
    lifelines: Vec<&'w str>,
    /// Its messages, top to bottom.
    messages: Vec<&'w Fields>,
}

/// `sysmlDiagramOfView`, as far as the package at the end of the text reads it.
pub(crate) struct Diagram<'w> {
    title: String,
    notation: Option<&'w str>,
    pub elements: Vec<Element<'w>>,
    pub lines: Vec<(&'w str, &'w str, &'w crate::model::Connection)>,
    places: HashMap<&'w str, Place>,
    pub views: Vec<DiagramView<'w>>,
    referred: Vec<Sequence<'w>>,
}

const OVERVIEW: &str = "Overview";
const DEPLOYMENT_VIEW_NAME: &str = "Deployment";

/// `viewTitle`: what a view is called, after the box it is of.
pub(crate) fn view_title(ws: &Workspace, view: &View) -> String {
    let name_of = |id: &str| boxes::object(ws, id).map_or("", |o| o.name.as_str());
    if let Some(context) = &view.context {
        return format!("{}: {}", name_of(context), crate::opened::CONTEXT_VIEW_NAME);
    }
    let about = view.scope.as_deref().map_or(OVERVIEW, name_of);
    match &view.name {
        None if boxes::is_deployment_node(
            view.scope.as_deref().and_then(|s| boxes::object(ws, s)),
        ) =>
        {
            format!("{DEPLOYMENT_VIEW_NAME}: {about}")
        }
        None => about.to_string(),
        Some(name) => format!("{about}: {name}"),
    }
}

fn inherited(sysml: Option<&Value>) -> bool {
    crate::inherited::is_inherited(sysml)
}

/// The text a box was read from and its place there, as JavaScript writes `origin.path.join('.')`.
fn path_of(origin: &Value) -> String {
    origin
        .get("path")
        .and_then(Value::as_array)
        .map(|path| {
            path.iter()
                .map(js::value_string)
                .collect::<Vec<_>>()
                .join(".")
        })
        .unwrap_or_default()
}

/// `${value}` of a template literal.
fn template(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(value) => js::value_string(value),
    }
}

/// What names a box through a rename (`sysmlIdentity`): the element of its text, else its id.
fn identity(origin: Option<&Value>, id: &str) -> String {
    match origin {
        None => format!("#{id}"),
        Some(origin) => format!("{}@{}", template(origin.get("source")), path_of(origin)),
    }
}

pub(crate) fn origin_of(sysml: Option<&Value>) -> Option<&Value> {
    sysml.and_then(|s| s.get("origin"))
}

/// The place of a card with its size: its own, else the view's (`cardSize`).
fn place_on(view: &View, object: Option<&ModelObject>, id: &str) -> Option<Place> {
    let at = view.positions.get(id)?;
    let size = crate::uml::own_size_of(object).unwrap_or_else(|| card_size(view, id));
    Some(Place {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    })
}

/// `ownEnd`: the box a line ends on as the text has it, the nearest of its own up from an inherited one.
pub(crate) fn own_end<'a>(objects: &HashMap<&str, &'a ModelObject>, id: &'a str) -> &'a str {
    let mut at = objects.get(id).copied();
    let mut steps = 0;
    while let Some(here) = at {
        if !(inherited(here.sysml.as_ref()) && here.parent.is_some() && steps <= objects.len()) {
            break;
        }
        at = here.parent.as_deref().and_then(|p| objects.get(p).copied());
        steps += 1;
    }
    at.map_or(id, |o| o.id.as_str())
}

/// `isWrittenView`: a view written as a SysML `view`.
fn is_written_view(view: &View) -> bool {
    if view.flow.is_some() || view.interaction.is_some() || view.context.is_some() {
        return false;
    }
    view.sysml.is_some()
        || (view.name.is_some()
            && view
                .notation
                .as_deref()
                .is_some_and(|n| n.starts_with("sysml")))
}

/// `sysmlViewsOf`: the SysML views the export of a view writes.
fn views_of<'w>(
    ws: &'w Workspace,
    of: &View,
    wanted: &HashSet<&str>,
    source: Option<&'w Value>,
) -> Vec<DiagramView<'w>> {
    let source_id = source.and_then(|s| s.get("id"));
    let from_source = |view: &View| {
        source_id.is_some()
            && origin_of(view.sysml.as_ref()).and_then(|o| o.get("source")) == source_id
    };
    let owner_in_text = |view: &'w View| -> Option<&'w str> {
        let path = origin_of(view.sysml.as_ref())
            .and_then(|o| o.get("path"))
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        for length in (1..path.len()).rev() {
            let at = path[..length]
                .iter()
                .map(js::value_string)
                .collect::<Vec<_>>()
                .join(".");
            let found = ws.model.objects.iter().find(|o| {
                let origin = origin_of(o.sysml.as_ref());
                origin.and_then(|o| o.get("source")) == source_id
                    && origin.is_some_and(|origin| path_of(origin) == at)
            });
            if let Some(found) = found {
                return wanted
                    .contains(found.id.as_str())
                    .then_some(found.id.as_str());
            }
        }
        None
    };
    let of_scope = |view: &'w View| view.scope.as_deref().filter(|s| wanted.contains(s));
    let mut written: Vec<(&'w View, DiagramView<'w>)> = Vec::new();
    for view in &ws.views {
        if view.id == of.id || !is_written_view(view) {
            continue;
        }
        let in_scope =
            view.scope == of.scope || view.scope.as_deref().is_some_and(|s| wanted.contains(s));
        let origin = origin_of(view.sysml.as_ref());
        if !from_source(view) && (!in_scope || (origin.is_some() && source.is_none())) {
            continue;
        }
        let moved = view.sysml.as_ref().and_then(|s| s.get("moved")) == Some(&Value::Bool(true));
        let owner = if from_source(view) && !moved {
            owner_in_text(view)
        } else {
            of_scope(view)
        };
        let keys = in_key_order(view.positions.keys().map(|k| (k.as_str(), ())).collect());
        let exposes: Vec<&str> = keys
            .into_iter()
            .map(|(k, ())| k)
            .filter(|id| wanted.contains(id))
            .collect();
        let places = exposes
            .iter()
            .filter_map(|id| Some((*id, place_on(view, boxes::object(ws, id), id)?)))
            .collect();
        written.push((
            view,
            DiagramView {
                view,
                name: view.name.as_deref().unwrap_or("view"),
                owner,
                exposes,
                within: None,
                origin,
                places,
            },
        ));
    }
    // A view inside another, by its index in the list: while that one is written too, and it was not moved out of it.
    let ids: Vec<&str> = written.iter().map(|(view, _)| view.id.as_str()).collect();
    written
        .into_iter()
        .enumerate()
        .map(|(index, (view, mut one))| {
            let sysml = view.sysml.as_ref();
            let moved = sysml.and_then(|s| s.get("moved")) == Some(&Value::Bool(true));
            let within = match sysml.and_then(|s| s.get("within")) {
                Some(within) if !moved => ids.iter().position(|id| within.as_str() == Some(id)),
                _ => None,
            };
            one.within = within.filter(|at| *at < index);
            one
        })
        .collect()
}

/// `holds`: whether a box stands inside another, at any depth.
fn holds(ws: &Workspace, outer: &str, inner: &str) -> bool {
    let mut seen = HashSet::default();
    let mut at = boxes::object(ws, inner).and_then(|o| o.parent.as_deref());
    while let Some(here) = at {
        if here == outer {
            return true;
        }
        if !seen.insert(here) {
            return false;
        }
        at = boxes::object(ws, here).and_then(|o| o.parent.as_deref());
    }
    false
}

/// The keys of a record in the order JavaScript walks them: array indexes first, rising.
pub(crate) fn in_key_order<T>(mut entries: Vec<(&str, T)>) -> Vec<(&str, T)> {
    let index = |key: &str| crate::uml_data::array_index(key);
    js::sort_by(&mut entries, |(a, _), (b, _)| match (index(a), index(b)) {
        (Some(a), Some(b)) => a.cmp(&b),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    });
    entries
}

/// `sysmlSequencesOf`: the SysML sequence views' interactions whose lifelines all are boxes written.
fn sequences_of<'w>(ws: &'w Workspace, wanted: &HashSet<&str>) -> Vec<Sequence<'w>> {
    let mut found: Vec<(&'w str, Sequence<'w>)> = Vec::new();
    for view in &ws.views {
        let Some(id) = view.interaction.as_deref() else {
            continue;
        };
        if view.notation.as_deref() != Some("sysmlSequence")
            || found.iter().any(|(one, _)| *one == id)
        {
            continue;
        }
        let Some(interaction) = ws.interactions.as_ref().and_then(|all| all.get(id)) else {
            continue;
        };
        let lifelines: Vec<Option<&str>> = interaction
            .get("lifelines")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .map(|l| l.get("object").and_then(Value::as_str))
            .collect();
        if lifelines.is_empty()
            || !lifelines
                .iter()
                .all(|l| l.is_some_and(|l| wanted.contains(l)))
        {
            continue;
        }
        let lifelines: Vec<&str> = lifelines.into_iter().flatten().collect();
        let fragments = interaction
            .get("fragments")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        let messages = crate::interactions::messages(fragments);
        let owner = view.scope.as_deref().filter(|scope| {
            wanted.contains(scope) && lifelines.iter().all(|l| holds(ws, scope, l))
        });
        found.push((
            id,
            Sequence {
                owner,
                lifelines,
                messages,
            },
        ));
    }
    in_key_order(found)
        .into_iter()
        .map(|(_, one)| one)
        .collect()
}

/// `sysmlDiagramOfView`: the boxes placed on the view and every box of the text imported onto it,
/// with all that stands in them, an owner before its members; the lines between them; where each
/// view draws them; the SysML views and sequences written with them.
pub(crate) fn diagram_of_view<'w>(ws: &'w Workspace, view: &'w View) -> Diagram<'w> {
    let source = ws
        .sysml_sources
        .as_deref()
        .unwrap_or_default()
        .iter()
        .find(|s| s.get("view").and_then(Value::as_str) == Some(view.id.as_str()));
    let source_id = source.and_then(|s| s.get("id"));
    let objects: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(|o| !inherited(o.sysml.as_ref()))
        .collect();
    let mut wanted: HashSet<&str> = objects
        .iter()
        .filter(|o| {
            view.positions.contains_key(&o.id)
                || (source_id.is_some()
                    && origin_of(o.sysml.as_ref()).and_then(|o| o.get("source")) == source_id)
        })
        .map(|o| o.id.as_str())
        .collect();
    let mut by_parent: HashMap<&str, Vec<&ModelObject>> = HashMap::default();
    for object in &objects {
        if let Some(parent) = &object.parent {
            by_parent.entry(parent.as_str()).or_default().push(object);
        }
    }
    let mut todo: Vec<&str> = wanted.iter().copied().collect();
    while let Some(id) = todo.pop() {
        for child in by_parent.get(id).map_or(&[][..], Vec::as_slice) {
            if wanted.insert(child.id.as_str()) {
                todo.push(child.id.as_str());
            }
        }
    }
    let in_set = |o: &ModelObject| o.parent.as_deref().is_some_and(|p| wanted.contains(p));
    let mut elements = Vec::new();
    let mut places = HashMap::default();
    let mut stack: Vec<&ModelObject> = objects
        .iter()
        .rev()
        .filter(|o| wanted.contains(o.id.as_str()) && !in_set(o))
        .copied()
        .collect();
    while let Some(object) = stack.pop() {
        let on = if in_set(object) {
            find_view_inside(ws, object.parent.as_deref().unwrap_or_default())
        } else {
            Some(view)
        };
        elements.push(Element {
            object,
            inside: object.parent.as_deref().filter(|_| in_set(object)),
            view_enclosing: find_view_inside(ws, &object.id).and_then(|v| v.enclosing),
        });
        if let Some(place) = on.and_then(|on| place_on(on, Some(object), &object.id)) {
            places.insert(object.id.as_str(), place);
        }
        let children = by_parent
            .get(object.id.as_str())
            .map_or(&[][..], Vec::as_slice);
        stack.extend(
            children
                .iter()
                .rev()
                .filter(|c| wanted.contains(c.id.as_str())),
        );
    }
    let by_id: HashMap<&str, &ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let lines = ws
        .model
        .connections
        .iter()
        .map(|c| &**c)
        .filter(|c| !inherited(c.sysml.as_ref()))
        .filter_map(|c| {
            let (from, to) = (own_end(&by_id, &c.from), own_end(&by_id, &c.to));
            (wanted.contains(from) && wanted.contains(to)).then_some((from, to, c))
        })
        .collect();
    Diagram {
        title: view_title(ws, view),
        notation: view.notation.as_deref(),
        elements,
        lines,
        places,
        views: views_of(ws, view, &wanted, source),
        referred: sequences_of(ws, &wanted),
    }
}

/// `sysmlTree`: each box a member of the box it stands in, a part a line of feature membership
/// owns a member of its owner; every node, an owner before its members.
pub(crate) struct Tree {
    pub parent: Vec<Option<usize>>,
    pub children: Vec<Vec<usize>>,
    pub roots: Vec<usize>,
    pub order: Vec<usize>,
    pub nodes: HashMap<String, usize>,
}

pub(crate) fn tree(diagram: &Diagram) -> Tree {
    let count = diagram.elements.len();
    let mut nodes = HashMap::default();
    for (at, element) in diagram.elements.iter().enumerate() {
        nodes.entry(element.object.id.clone()).or_insert(at);
    }
    let mut parent: Vec<Option<usize>> = diagram
        .elements
        .iter()
        .map(|e| e.inside.and_then(|p| nodes.get(p).copied()))
        .collect();
    let mut owners: Vec<(&str, &str)> = Vec::new();
    for (from, to, line) in &diagram.lines {
        let metaclass = line
            .sysml
            .as_ref()
            .and_then(|s| s.get("metaclass"))
            .and_then(Value::as_str);
        if metaclass == Some("FeatureMembership") && !owners.iter().any(|(part, _)| part == to) {
            owners.push((to, from));
        }
    }
    let above = |parent: &[Option<usize>], node: usize, id: &str| {
        let mut at = parent[node];
        let mut steps = 0;
        while let Some(here) = at {
            if diagram.elements[here].object.id == id || steps > count {
                return true;
            }
            at = parent[here];
            steps += 1;
        }
        false
    };
    for (part, owner) in owners {
        let (Some(&node), Some(&by)) = (nodes.get(part), nodes.get(owner)) else {
            continue;
        };
        if parent[node].is_some() || by == node || above(&parent, by, part) {
            continue;
        }
        parent[node] = Some(by);
    }
    let mut children = vec![Vec::new(); count];
    let mut roots = Vec::new();
    for (at, owner) in parent.iter().enumerate() {
        match owner {
            None => roots.push(at),
            Some(p) => children[*p].push(at),
        }
    }
    let mut order = Vec::new();
    let mut stack: Vec<usize> = roots.iter().rev().copied().collect();
    while let Some(at) = stack.pop() {
        order.push(at);
        stack.extend(children[at].iter().rev());
    }
    Tree {
        parent,
        children,
        roots,
        order,
        nodes,
    }
}

/// A row of the layout: a box by its name, where a view draws it.
struct Row {
    element: String,
    place: Place,
}

struct ViewLayout {
    view: String,
    boxes: Vec<Row>,
    enclosing: Option<bool>,
}

/// The usages of one definition of ours, each its features by name.
type Usages = Vec<Vec<(&'static str, Said)>>;

/// What a value of a usage of ours says: a text, a truth or a number.
enum Said {
    Text(String),
    Truth(bool),
    Number(f64),
}

/// `sysmlDrawing`: the views' rows, and the usages of `DiagramView`, `DiagramBox`,
/// `DiagramLine`, `DiagramRow` and `DiagramMessage`, each its features by name.
struct Drawing {
    views: Vec<ViewLayout>,
    usages: [(&'static str, Usages); 5],
}

const SYSML_NO_SHAPE: &str = "none";

/// What a box is called in the package: none for one its text gives no name, which is in no row.
type NameOf<'n> = &'n dyn Fn(usize) -> Option<String>;

fn drawing(diagram: &Diagram, tree: &Tree, name_of: NameOf, by_identity: bool) -> Drawing {
    let rows_of = |nodes: &[usize]| -> Vec<Row> {
        nodes
            .iter()
            .filter_map(|&at| {
                let place = *diagram
                    .places
                    .get(diagram.elements[at].object.id.as_str())?;
                Some(Row {
                    element: name_of(at)?,
                    place,
                })
            })
            .collect()
    };
    let mut views = vec![ViewLayout {
        view: diagram.title.clone(),
        boxes: rows_of(&tree.roots),
        enclosing: None,
    }];
    for &at in &tree.order {
        let Some(name) = name_of(at) else {
            continue;
        };
        let rows = rows_of(&tree.children[at]);
        let enclosing = diagram.elements[at].view_enclosing;
        if !rows.is_empty() || enclosing.is_some() {
            views.push(ViewLayout {
                view: name,
                boxes: rows,
                enclosing,
            });
        }
    }
    // SysML v2's views (SysML 8/10), each by its element in the text, else its qualified name.
    fn qualified(
        all: &[DiagramView],
        at: usize,
        tree: &Tree,
        name_of: NameOf,
        depth: usize,
    ) -> Option<String> {
        let view = &all[at];
        if let Some(around) = view.within.filter(|_| depth <= all.len()) {
            return qualified(all, around, tree, name_of, depth + 1)
                .map(|name| format!("{name}::{}", view.name));
        }
        match view.owner {
            None => Some(view.name.to_string()),
            Some(owner) => tree
                .nodes
                .get(owner)
                .and_then(|&node| Some(format!("{}::{}", name_of(node)?, view.name))),
        }
    }
    for (at, view) in diagram.views.iter().enumerate() {
        let name = match view.origin.filter(|_| by_identity) {
            Some(origin) => Some(format!(
                "{}@{}",
                template(origin.get("source")),
                path_of(origin)
            )),
            None => qualified(&diagram.views, at, tree, name_of, 0),
        };
        let Some(name) = name else {
            continue;
        };
        let boxes: Vec<Row> = view
            .exposes
            .iter()
            .filter_map(|id| {
                let node = *tree.nodes.get(*id)?;
                let place = *view.places.get(id)?;
                Some(Row {
                    element: name_of(node)?,
                    place,
                })
            })
            .collect();
        if !boxes.is_empty() {
            views.push(ViewLayout {
                view: name,
                boxes,
                enclosing: None,
            });
        }
    }
    let view_data: Vec<Vec<(&str, Said)>> = if diagram.notation == Some("sysmlGeneral") {
        Vec::new()
    } else {
        let mut said = vec![("level", Said::Text("context".into()))];
        if let Some(notation) = diagram.notation {
            said.push(("notation", Said::Text(notation.into())));
        }
        vec![said]
    };
    let box_data: Vec<Vec<(&str, Said)>> = tree
        .order
        .iter()
        .filter_map(|&at| {
            let name = name_of(at)?;
            let object = diagram.elements[at].object;
            let given = crate::sysml_data::shape(object.sysml.as_ref());
            let shape = match object.shape.as_deref() {
                None => (given.is_some() && boxes::can_have_shape(&object.kind))
                    .then_some(SYSML_NO_SHAPE),
                Some(shape) => (Some(shape) != given).then_some(shape),
            };
            let icons = object
                .icons
                .as_ref()
                .filter(|i| !i.is_empty())
                .map(|i| i.join(" "));
            let plain = object.kind == "box"
                && object.sysml.is_some()
                && object.description.is_none()
                && object.technology.is_none()
                && object.external != Some(true)
                && object.instances.is_none()
                && object.fill.is_none()
                && shape.is_none()
                && icons.is_none();
            if plain {
                return None;
            }
            let text = |s: &str| Said::Text(s.to_string());
            let mut said = vec![
                ("element", Said::Text(name)),
                ("id", text(&object.id)),
                ("kind", text(&object.kind)),
            ];
            if object.sysml.is_none() {
                said.push(("sysml", Said::Truth(false)));
            }
            if let Some(d) = &object.description {
                said.push(("description", text(d)));
            }
            if let Some(t) = &object.technology {
                said.push(("technology", text(t)));
            }
            if object.external == Some(true) {
                said.push(("external", Said::Truth(true)));
            }
            if let Some(i) = &object.instances {
                said.push(("instances", text(i)));
            }
            if let Some(f) = &object.fill {
                said.push(("fill", text(f)));
            }
            if let Some(s) = shape {
                said.push(("shape", text(s)));
            }
            if let Some(i) = icons {
                said.push(("icons", Said::Text(i)));
            }
            Some(said)
        })
        .collect();
    // A line of SysML is written by the text itself: a row only where it is drawn its own way.
    struct Line {
        source: String,
        target: String,
        label: Option<String>,
        technology: Option<String>,
        metaclass: Option<String>,
        colour: Option<String>,
        style: Option<String>,
    }
    let lines: Vec<Line> = diagram
        .lines
        .iter()
        .filter_map(|(from, to, line)| {
            if line.sysml.is_some() && line.colour.is_none() && line.line.is_none() {
                return None;
            }
            let (source, target) = (*tree.nodes.get(*from)?, *tree.nodes.get(*to)?);
            Some(Line {
                source: name_of(source)?,
                target: name_of(target)?,
                label: line.label.clone(),
                technology: line.technology.clone(),
                metaclass: line
                    .sysml
                    .as_ref()
                    .and_then(|s| s.get("metaclass"))
                    .map(js::value_string),
                colour: line.colour.clone(),
                style: line.line.clone(),
            })
        })
        .collect();
    let key = |line: &Line| {
        serde_json::to_string(&serde_json::json!([
            line.source,
            line.target,
            line.metaclass,
            line.label.as_deref().unwrap_or(""),
            line.colour.as_deref().unwrap_or(""),
            line.style.as_deref().unwrap_or(""),
        ]))
        .unwrap_or_default()
    };
    let (plain, own_way): (Vec<Line>, Vec<Line>) =
        lines.into_iter().partition(|l| l.metaclass.is_none());
    let mut own_way: Vec<(String, Line)> = own_way.into_iter().map(|l| (key(&l), l)).collect();
    js::sort_by(&mut own_way, |(a, _), (b, _)| js::utf16_cmp(a, b));
    let line_data = plain
        .into_iter()
        .chain(own_way.into_iter().map(|(_, line)| line))
        .map(|line| {
            let mut said = vec![
                ("source", Said::Text(line.source)),
                ("target", Said::Text(line.target)),
            ];
            for (name, value) in [
                ("label", line.label),
                ("technology", line.technology),
                ("metaclass", line.metaclass),
                ("colour", line.colour),
                ("style", line.style),
            ] {
                if let Some(value) = value {
                    said.push((name, Said::Text(value)));
                }
            }
            said
        })
        .collect();
    // A port of the compartment "ports" is written as a port, a parameter of "parameters" as one too.
    let mut row_data = Vec::new();
    for &at in &tree.order {
        let Some(name) = name_of(at) else {
            continue;
        };
        let sysml = diagram.elements[at].object.sysml.as_ref();
        for compartment in ["ports", "parameters"] {
            for row in sysml
                .and_then(|s| s.get(compartment))
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice)
            {
                row_data.push(vec![
                    (
                        "element",
                        Said::Text(format!("{name}::{}", template(row.get("name")))),
                    ),
                    ("compartment", Said::Text(compartment.into())),
                ]);
            }
        }
    }
    let message_data = messages(diagram, tree, name_of);
    Drawing {
        views,
        usages: [
            ("view", view_data),
            ("box", box_data),
            ("line", line_data),
            ("row", row_data),
            ("message", message_data),
        ],
    }
}

/// `isAround`: whether a node stands around another, at any depth.
pub(crate) fn is_around(tree: &Tree, outer: usize, inner: usize) -> bool {
    let mut at = tree.parent[inner];
    let mut steps = 0;
    while let Some(here) = at {
        if here == outer {
            return true;
        }
        steps += 1;
        if steps > tree.parent.len() {
            return false;
        }
        at = tree.parent[here];
    }
    false
}

/// The owners of a node from the top down.
fn chain(tree: &Tree, node: usize) -> Vec<usize> {
    let mut chain = Vec::new();
    let mut at = tree.parent[node];
    while let Some(here) = at {
        if chain.len() > tree.parent.len() {
            break;
        }
        chain.insert(0, here);
        at = tree.parent[here];
    }
    chain
}

/// `sysmlSequences`, `sysmlMessagesByOwner`: the messages of the sequences between boxes of the text, by the
/// box they stand in (none: the top), the sequences of one box one after the other.
pub(crate) fn messages_by_owner<'w>(
    diagram: &Diagram<'w>,
    tree: &Tree,
) -> Vec<(Option<usize>, Vec<&'w Fields>)> {
    let mut by_owner: Vec<(Option<usize>, Vec<&Fields>)> = Vec::new();
    for one in &diagram.referred {
        let nodes: Option<Vec<usize>> = one
            .lifelines
            .iter()
            .map(|id| tree.nodes.get(*id).copied())
            .collect();
        let Some(nodes) = nodes.filter(|n| !n.is_empty()) else {
            continue;
        };
        let named = one.owner.and_then(|owner| tree.nodes.get(owner).copied());
        let owner = match named {
            Some(named) if nodes.iter().all(|&n| is_around(tree, named, n)) => Some(named),
            _ => {
                let chains: Vec<Vec<usize>> = nodes.iter().map(|&n| chain(tree, n)).collect();
                let mut owner = None;
                for depth in 0.. {
                    let first = chains[0].get(depth);
                    if first.is_none() || !chains.iter().all(|c| c.get(depth) == first) {
                        break;
                    }
                    owner = first.copied();
                }
                owner
            }
        };
        let is_end = |message: &Fields, end: &str| {
            let id = message.get(end).and_then(Value::as_str);
            id.is_some_and(|id| tree.nodes.contains_key(id))
        };
        let messages = one.messages.iter().copied();
        let between: Vec<&Fields> = messages
            .filter(|m| is_end(m, "from") && is_end(m, "to"))
            .collect();
        if between.is_empty() {
            continue;
        }
        match by_owner.iter_mut().find(|(o, _)| *o == owner) {
            Some((_, all)) => all.extend(between),
            None => by_owner.push((owner, between)),
        }
    }
    by_owner
}

/// The messages that are no transfer (SysML 7/10), by the sequence they stand in and their place there.
fn messages(diagram: &Diagram, tree: &Tree, name_of: NameOf) -> Usages {
    let mut out = Vec::new();
    for (owner, messages) in messages_by_owner(diagram, tree) {
        let sequence = match owner {
            None => String::new(),
            Some(owner) => match name_of(owner) {
                Some(name) => name,
                None => continue,
            },
        };
        for (at, message) in messages.into_iter().enumerate() {
            let kind = message.get("kind").and_then(Value::as_str).unwrap_or("");
            if kind != "async" {
                out.push(vec![
                    ("sequence", Said::Text(sequence.clone())),
                    ("place", Said::Number((at + 1) as f64)),
                    ("kind", Said::Text(kind.to_string())),
                ]);
            }
        }
    }
    out
}

/// `sysmlString`: a text in double quotes, escaped.
fn sysml_string(value: &str) -> String {
    let mut out = String::from('"');
    for c in value.chars() {
        match c {
            '\\' | '"' => {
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
    out.push('"');
    out
}

/// A place or size kept to a hundredth.
fn number(value: f64) -> String {
    let rounded = js::round(value * 100.0) / 100.0;
    if rounded == 0.0 {
        "0".into()
    } else {
        js::number_string(rounded)
    }
}

const STRING: &str = "ScalarValues::String";
const BOOLEAN: &str = "ScalarValues::Boolean";
const INTEGER: &str = "ScalarValues::Integer";
const DOC: &str = "Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout.";
const MORE: &str = "Its other metadata says what the diagram draws beyond SysML: the kind of a box, a line that is no relationship of SysML.";

/// The features of each definition of ours: name, type, said always, came later.
fn features(kind: &str) -> &'static [(&'static str, &'static str, bool, bool)] {
    match kind {
        "view" => &[
            ("level", STRING, true, false),
            ("notation", STRING, false, false),
        ],
        "box" => &[
            ("element", STRING, true, false),
            ("id", STRING, true, false),
            ("kind", STRING, true, false),
            ("sysml", BOOLEAN, false, false),
            ("description", STRING, false, false),
            ("technology", STRING, false, false),
            ("external", BOOLEAN, false, false),
            ("instances", STRING, false, false),
            ("role", STRING, false, false),
            ("fill", STRING, false, true),
            ("shape", STRING, false, true),
            ("icons", STRING, false, true),
        ],
        "line" => &[
            ("source", STRING, true, false),
            ("target", STRING, true, false),
            ("label", STRING, false, false),
            ("technology", STRING, false, false),
            ("metaclass", STRING, false, true),
            ("colour", STRING, false, true),
            ("style", STRING, false, true),
        ],
        "row" => &[
            ("element", STRING, true, false),
            ("compartment", STRING, true, false),
        ],
        _ => &[
            ("sequence", STRING, true, false),
            ("place", INTEGER, true, false),
            ("kind", STRING, true, false),
        ],
    }
}

fn definition(kind: &str) -> &'static str {
    match kind {
        "view" => "DiagramView",
        "box" => "DiagramBox",
        "line" => "DiagramLine",
        "row" => "DiagramRow",
        _ => "DiagramMessage",
    }
}

/// `sysmlDrawingText`: the package `DiagramLayouts` at the end of the text.
fn drawing_text(drawing: &Drawing) -> String {
    let more = drawing.usages.iter().any(|(_, usages)| !usages.is_empty());
    let doc = if more {
        format!("{DOC} {MORE}")
    } else {
        DOC.to_string()
    };
    let mut out = vec![
        "package DiagramLayouts {".to_string(),
        format!("    doc /* {doc} */"),
        "    metadata def DiagramLayout {".to_string(),
        "        attribute viewName : ScalarValues::String;".to_string(),
        "        attribute boxes : Base::Anything[0..*] ordered nonunique;".to_string(),
    ];
    if drawing.views.iter().any(|v| v.enclosing.is_some()) {
        out.push(format!("        attribute enclosing : {BOOLEAN}[0..1];"));
    }
    out.push("    }".into());
    for (kind, usages) in &drawing.usages {
        if usages.is_empty() {
            continue;
        }
        out.push(format!("    metadata def {} {{", definition(kind)));
        for (name, kind_of, always, later) in features(kind) {
            if *later
                && !usages
                    .iter()
                    .any(|said| said.iter().any(|(n, _)| n == name))
            {
                continue;
            }
            out.push(format!(
                "        attribute {name} : {kind_of}{};",
                if *always { "" } else { "[0..1]" }
            ));
        }
        out.push("    }".into());
    }
    for view in &drawing.views {
        out.push("    metadata DiagramLayout {".into());
        out.push(format!("        viewName = {};", sysml_string(&view.view)));
        if view.boxes.is_empty() {
            out.push("        boxes = ();".into());
        } else {
            out.push("        boxes = (".into());
            for (index, row) in view.boxes.iter().enumerate() {
                let p = row.place;
                let said = [
                    sysml_string(&row.element),
                    number(p.x),
                    number(p.y),
                    number(p.width),
                    number(p.height),
                ]
                .join(", ");
                out.push(format!(
                    "            ({said}){}",
                    if index + 1 < view.boxes.len() {
                        ","
                    } else {
                        ""
                    }
                ));
            }
            out.push("        );".into());
        }
        if let Some(enclosing) = view.enclosing {
            out.push(format!("        enclosing = {enclosing};"));
        }
        out.push("    }".into());
    }
    for (kind, usages) in &drawing.usages {
        for said in usages {
            out.push(format!("    metadata {} {{", definition(kind)));
            for (name, ..) in features(kind) {
                let Some((_, value)) = said.iter().find(|(n, _)| n == name) else {
                    continue;
                };
                let value = match value {
                    Said::Text(text) => sysml_string(text),
                    Said::Truth(truth) => truth.to_string(),
                    Said::Number(n) => js::number_string(*n),
                };
                out.push(format!("        {name} = {value};"));
            }
            out.push("    }".into());
        }
    }
    out.push("}".into());
    out.join("\n")
}

/// `sysmlDrawingOf(sysmlDiagramOfView(ws, view), true)`: what the export would write at the end of
/// the text of a view, each box by its element in the text, else its id. The title of the view
/// always has a row, so there is always a package to write.
pub fn layout_of(ws: &Workspace, view: &View) -> String {
    let diagram = diagram_of_view(ws, view);
    by_identity(&diagram, &tree(&diagram))
}

/// `sysmlDrawingOf(diagram, true)`: the package with each box by its element in the text, else its id.
pub(crate) fn by_identity(diagram: &Diagram, tree: &Tree) -> String {
    drawing_text(&drawing_by_identity(diagram, tree))
}

fn drawing_by_identity(diagram: &Diagram, tree: &Tree) -> Drawing {
    let identity = |at: usize| {
        let object = diagram.elements[at].object;
        Some(identity(origin_of(object.sysml.as_ref()), &object.id))
    };
    drawing(diagram, tree, &identity, true)
}

/// `layout_of` a text as it reads, for one whose layout was not kept when it was imported; nothing where its
/// package would say nothing. None for a text of a C4 diagram: its package says a level or a frame, which no view's
/// does.
#[cfg(feature = "full")]
pub(crate) fn layout_read(
    diagram: &Value,
    places: &Fields,
    title: Option<&str>,
) -> Result<Option<String>, crate::session::Fault> {
    let unported = |why: &str| crate::session::Fault::Unported(why.to_string());
    let of = |value: &'_ Value, key: &str| -> Vec<Value> {
        value
            .get(key)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    if diagram.get("boundary").is_some()
        || diagram.get("level").and_then(Value::as_str) != Some("context")
    {
        return Ok(None);
    }
    let strange = |_| unported("a SysML text that reads as no diagram");
    let elements = of(diagram, "elements").into_iter();
    let objects: Result<Vec<ModelObject>, _> = elements.map(serde_json::from_value).collect();
    let objects = objects.map_err(strange)?;
    let lines = of(diagram, "relationships").into_iter().map(|mut line| {
        line["id"] = "".into();
        serde_json::from_value(line)
    });
    let lines: Result<Vec<crate::model::Connection>, _> = lines.collect();
    let lines = lines.map_err(strange)?;
    let place = |place: &Value| {
        let at = |key: &str| place.get(key)?.as_f64();
        Some(Place {
            x: at("x")?,
            y: at("y")?,
            width: at("width")?,
            height: at("height")?,
        })
    };
    let all = |of: Option<&'_ Fields>| -> Vec<(String, Place)> {
        let of = of.into_iter().flatten();
        of.filter_map(|(id, at)| Some((id.clone(), place(at)?)))
            .collect()
    };
    let texts = |of: Option<&'_ Value>| -> Vec<String> {
        let list = of.and_then(Value::as_array).into_iter().flatten();
        let texts = list.filter_map(Value::as_str);
        texts.map(str::to_string).collect()
    };
    let placed = all(Some(places));
    let views = of(diagram, "sysmlViews");
    let of_views: Vec<_> = (views.iter())
        .map(|view| {
            let places = view.get("places").and_then(Value::as_object);
            (view, texts(view.get("exposes")), all(places))
        })
        .collect();
    let referred = diagram.get("referred").and_then(Value::as_object);
    let referred = referred.into_iter().flatten().map(|(_, one)| {
        let interaction = one.get("interaction");
        let list = |key: &str| {
            let list = interaction.and_then(|all| all.get(key));
            list.and_then(Value::as_array).into_iter().flatten()
        };
        Sequence {
            owner: one.get("owner").and_then(Value::as_str),
            lifelines: list("lifelines")
                .filter_map(|one| one.get("object")?.as_str())
                .collect(),
            messages: list("fragments").filter_map(Value::as_object).collect(),
        }
    });
    let none = View::default();
    let read = Diagram {
        title: title.unwrap_or_default().to_string(),
        notation: diagram.get("notation").and_then(Value::as_str),
        elements: (objects.iter())
            .map(|object| Element {
                object,
                inside: object.inside.as_deref(),
                view_enclosing: object.view_enclosing,
            })
            .collect(),
        lines: (lines.iter())
            .map(|line| (line.from.as_str(), line.to.as_str(), line))
            .collect(),
        places: placed.iter().map(|(id, at)| (id.as_str(), *at)).collect(),
        views: (of_views.iter())
            .map(|(view, exposes, places)| DiagramView {
                view: &none,
                name: view.get("name").and_then(Value::as_str).unwrap_or_default(),
                owner: view.get("owner").and_then(Value::as_str),
                exposes: exposes.iter().map(String::as_str).collect(),
                within: view
                    .get("within")
                    .and_then(Value::as_u64)
                    .map(|at| at as usize),
                origin: origin_of(view.get("sysml")),
                places: places.iter().map(|(id, at)| (id.as_str(), *at)).collect(),
            })
            .collect(),
        referred: referred.collect(),
    };
    let tree = tree(&read);
    let mut drawing = drawing_by_identity(&read, &tree);
    if title.is_none() && drawing.views[0].boxes.is_empty() {
        drawing.views.remove(0);
    }
    let is_empty = drawing.views.is_empty() && drawing.usages.iter().all(|(_, all)| all.is_empty());
    Ok(Some(if is_empty {
        String::new()
    } else {
        drawing_text(&drawing)
    }))
}

/// `sysmlDrawingOf(diagram)`: the package at the end of the text, each box by its name there.
#[cfg(feature = "full")]
pub(crate) fn package(diagram: &Diagram, tree: &Tree, name_of: NameOf) -> String {
    drawing_text(&drawing(diagram, tree, name_of, false))
}

/// `withSysmlLayoutsCaptured`: the texts new since `before` with what the export would write at
/// their end now, after all that follows a change has run.
pub fn with_layouts_captured(before: &Workspace, mut after: Workspace) -> Workspace {
    let had: Vec<&Value> = before
        .sysml_sources
        .as_deref()
        .unwrap_or_default()
        .iter()
        .filter_map(|s| s.get("id"))
        .collect();
    let fresh = |source: &Value| {
        source.get("id").is_none_or(|id| !had.contains(&id)) && source.get("view").is_some()
    };
    let Some(sources) = &after.sysml_sources else {
        return after;
    };
    if !sources.iter().any(fresh) {
        return after;
    }
    let layouts: Vec<Option<String>> = sources
        .iter()
        .map(|source| {
            if !fresh(source) {
                return None;
            }
            let view = find_view(&after, source.get("view").and_then(Value::as_str)?)?;
            let layout = layout_of(&after, view);
            (source.get("layout").and_then(Value::as_str) != Some(layout.as_str()))
                .then_some(layout)
        })
        .collect();
    if let Some(sources) = after.sysml_sources.as_mut() {
        for (source, layout) in sources.iter_mut().zip(layouts) {
            if let (Some(layout), Some(source)) = (layout, source.as_object_mut()) {
                source.insert("layout".into(), Value::String(layout));
            }
        }
    }
    after
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_are_quoted_and_escaped_as_sysml_writes_them() {
        assert_eq!(
            sysml_string("a \"b\"\\\n\u{b}"),
            "\"a \\\"b\\\"\\\\\\n\\v\""
        );
    }

    #[test]
    fn places_are_kept_to_a_hundredth() {
        assert_eq!(number(40.0), "40");
        assert_eq!(number(12.345), "12.35");
        assert_eq!(number(-0.004), "0");
        assert_eq!(number(-12.345), "-12.34");
    }
}
