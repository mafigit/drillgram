//! A SysML v2 text read into boxes and lines for the import (`import.ts`, SysML 2/10 to 8/10):
//! what the views draw becomes boxes with `sysml` data, nested in their owners, and lines between
//! them; everything else is kept as its text on its owner, or at the top of the text on its source.
//!
//! What a name resolves to may depend on what was asked before (`document.rs`), so the names are
//! asked for in the reference's order.

mod allocation;
mod behaviour;
pub(super) mod cases;
mod drawing;
mod files;
pub(super) mod interconnection;
mod left_out;
pub(super) mod requirements;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

use self::behaviour::{Implied, Said};
use self::cases::Message;
pub use self::drawing::Place;
#[cfg(feature = "full")]
pub(super) use self::drawing::is_layout_package;
use self::drawing::{Drawing, NO_SHAPE};
use self::left_out::Lost;
use super::document::{Document, Element, ElementId, Reference, parse};
use super::errors::{Fault, TOO_DEEP};
use super::parser::Language;
use super::views;
use crate::boxes::{
    BOX_SHAPES, ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES, VIEW_NOTATIONS,
};
use crate::js;
use crate::scene::frames::sysml_keyword;
use crate::sysml::is_basic_name;
use crate::sysml_data;
pub use files::{File, Refusal, read_files, read_text};
#[cfg(feature = "full")]
pub(super) mod statements {
    //! What the export asks of an imported text: what each of its statements says.
    pub use super::allocation::read as allocation;
    pub use super::behaviour::{is_bare_entry, state_action};
    pub(in crate::sysml_text) use super::{Line, cases, interconnection, requirements};
}
#[cfg(feature = "full")]
pub(super) use interconnection::{junction_flows, quoted, same_end, steps_of};

type Fields = Map<String, Value>;

/// The id of the box a name of the text points to; none when it is no box.
type BoxOf<'a> = &'a dyn Fn(&Reference) -> Option<String>;

/// `SYSML_SOURCE_ID`: the id of the source until the import gives it one of the workspace's.
const SOURCE: &str = "s1";

/// `\w` of a JavaScript pattern, and what `\b` tells words by.
fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// `/^\s+/`: what follows the white space a text starts with; none where it starts with none.
fn trimmed_start(text: &str) -> Option<&str> {
    let rest = text.trim_start_matches(js::is_space);
    (rest.len() < text.len()).then_some(rest)
}

/// `/^a\s+b\b/`: whether a text starts with these words.
fn has_words(text: &str, words: &[&str]) -> bool {
    let mut rest = text;
    for (at, word) in words.iter().enumerate() {
        let next = if at == 0 {
            Some(rest)
        } else {
            trimmed_start(rest)
        };
        match next.and_then(|next| next.strip_prefix(word)) {
            Some(after) => rest = after,
            None => return false,
        }
    }
    !rest.starts_with(is_word)
}

/// `BOXES`: the metaclass of the box an element of the text is, by its own.
fn box_metaclass(metaclass: &'static str) -> Option<&'static str> {
    let known = matches!(
        metaclass,
        "Package"
            | "PartDefinition"
            | "PortDefinition"
            | "AttributeDefinition"
            | "ItemDefinition"
            | "PartUsage"
            | "PortUsage"
            | "AttributeUsage"
            | "ItemUsage"
            | "ConnectionDefinition"
            | "InterfaceDefinition"
            | "FlowDefinition"
            | "ActionDefinition"
            | "ActionUsage"
            | "PerformActionUsage"
            | "SendActionUsage"
            | "AcceptActionUsage"
            | "StateDefinition"
            | "StateUsage"
            | "ForkNode"
            | "JoinNode"
            | "DecisionNode"
            | "MergeNode"
    ) || requirements::BOXES.contains(&metaclass)
        || cases::BOXES.contains(&metaclass);
    match metaclass {
        "LibraryPackage" => Some("Package"),
        _ => known.then_some(metaclass),
    }
}

/// `isRow`: whether a row of a compartment says all of an element's header but its value.
fn is_row(element: &Element) -> bool {
    let m = &element.modifiers;
    element.name.is_some()
        && element.members.is_empty()
        && element.references.len() <= 1
        && element.references.iter().all(|one| {
            one.role == "typing" && (element.metaclass == "PortUsage" || !one.conjugated)
        })
        && element.visibility.is_none()
        && element.membership.is_none()
        && !element.after_then
        && !(m.is_abstract
            || m.is_variation
            || m.is_individual
            || m.is_derived
            || m.is_constant
            || m.is_reference
            || m.is_end
            || m.is_ordered
            || m.is_nonunique
            || m.portion.is_some())
}

/// A box as read (`DiagramElement`).
#[derive(Clone, Debug, Default)]
struct DiagramBox {
    id: String,
    /// None: a box.
    kind: Option<String>,
    name: String,
    /// The outline its metaclass gives it.
    shape: Option<String>,
    inside: Option<String>,
    sysml: Option<Value>,
    /// What the package at the end of the text says of it besides, in the order it says it.
    more: Fields,
}

impl DiagramBox {
    fn kind(&self) -> &str {
        self.kind.as_deref().unwrap_or("box")
    }

    fn json(self) -> Value {
        let kind = self.kind().to_string();
        let text = |said: Option<String>| said.map(Value::String);
        let mut json = said([
            ("id", Some(json!(self.id))),
            ("kind", Some(json!(kind))),
            ("name", Some(json!(self.name))),
            ("shape", text(self.shape)),
            ("inside", text(self.inside)),
            ("sysml", self.sysml),
        ]);
        if let Value::Object(fields) = &mut json {
            fields.extend(self.more);
        }
        json
    }
}

/// A line as read (`Relationship`).
#[derive(Clone, Debug, Default)]
pub(super) struct Line {
    pub from: String,
    pub to: String,
    pub label: Option<String>,
    /// Whether the label comes after the data it is read from, as it does on a transition.
    label_last: bool,
    technology: Option<String>,
    colour: Option<String>,
    style: Option<String>,
    pub sysml: Option<Value>,
    /// The element of the text that says a line of behaviour, and whether its header does.
    #[cfg(feature = "full")]
    statement: Option<(ElementId, bool)>,
}

impl Line {
    fn of(from: String, to: String, sysml: Value) -> Line {
        Line {
            from,
            to,
            sysml: Some(sysml),
            ..Line::default()
        }
    }

    fn json(self) -> Value {
        let label = self.label.map(Value::String);
        let (first, last) = if self.label_last {
            (None, label)
        } else {
            (label, None)
        };
        said([
            ("from", Some(json!(self.from))),
            ("to", Some(json!(self.to))),
            ("label", first),
            ("sysml", self.sysml),
            ("label", last),
            ("technology", self.technology.map(Value::String)),
            ("colour", self.colour.map(Value::String)),
            ("line", self.style.map(Value::String)),
        ])
    }
}

/// An object of the fields that are said.
fn said<const N: usize>(fields: [(&str, Option<Value>); N]) -> Value {
    let fields = fields.into_iter();
    Value::Object(
        fields
            .filter_map(|(key, value)| Some((key.to_string(), value?)))
            .collect(),
    )
}

fn place_json(place: &Place) -> Value {
    json!({ "x": place.x, "y": place.y, "width": place.width, "height": place.height })
}

/// `SysmlRead`: the boxes and lines, where the text's layout places them, and how many members were
/// kept as text.
pub struct Read {
    pub diagram: Value,
    /// By the ids of the diagram's elements.
    pub places: Fields,
    pub kept: usize,
    /// The lines of headers left out because their name finds nothing, though the text has a box so
    /// named, in words: a line for each of the first few, then how many more.
    pub left_out: Vec<String>,
    /// What the text's export asks besides.
    #[cfg(feature = "full")]
    pub(super) of_text: OfText,
}

/// Where in the text a reading's boxes and lines are from.
#[cfg(feature = "full")]
pub(super) struct OfText {
    /// The boxes by their elements, a frame of the diagram too.
    pub boxes: Vec<(ElementId, String)>,
    /// For each line, the element it was read from, where that says a succession or a transition; and whether it is
    /// that element's header that does, `then fork f;`.
    pub statements: Vec<Option<(ElementId, bool)>>,
    /// The layout's view the top of the text stands on.
    pub title: Option<String>,
}

/// A frame out of the elements (`Diagram.boundary`, `Diagram.enclosing`).
struct FrameOf {
    id: String,
    kind: String,
    name: String,
    members: Vec<String>,
}

impl FrameOf {
    fn json(&self) -> Value {
        json!({ "id": self.id, "kind": self.kind, "name": self.name, "members": self.members })
    }
}

/// `Reading`: one text read.
struct Reading {
    document: Rc<Document>,
    /// What the package at the end of the text says beyond SysML.
    drawing: Drawing,
    /// The boxes among the elements, by their ids, in the order they are found.
    ids: IndexMap<ElementId, String>,
    /// In the order of the text; one whose members are being read is not there yet.
    boxes: Vec<Option<DiagramBox>>,
    lines: Vec<Line>,
    /// The members kept as text at the top of the text, and how many in all.
    kept: Vec<String>,
    kept_count: usize,
    /// The headers' names that found nothing.
    lost: Vec<Lost>,
    /// The names of the boxes read so far, their owners' first.
    called: HashMap<ElementId, Vec<String>>,
    /// The messages of each owner's sequence, in the order of the text; none: the top.
    sequences: IndexMap<Option<ElementId>, Vec<Message>>,
    successions: Vec<(ElementId, ElementId)>,
    /// The junctions of n-ary connections, boxes too.
    junctions: Vec<ElementId>,
    /// SysML v2's views, where each is in the text, and the one each stands in.
    views: Vec<(ElementId, Vec<usize>, Option<usize>)>,
    /// The boxes of no element of the text: each owner's start and done.
    implied: HashMap<(ElementId, Implied), String>,
    made: usize,
}

/// `readSysmlDiagram`: a text read for the import, its views' filters finding names in the texts of
/// `context` too.
pub fn read_diagram(text: &str, context: &[&str]) -> Result<Read, Fault> {
    read_document(&parse(text, Language::Sysml)?, context)
}

/// `readSysmlDocument`: a text that is parsed, read.
pub(super) fn read_document(document: &Rc<Document>, context: &[&str]) -> Result<Read, Fault> {
    let drawing = drawing::read_drawing(document)?;
    let mut reading = Reading {
        document: Rc::clone(document),
        drawing,
        ids: IndexMap::new(),
        boxes: Vec::new(),
        lines: Vec::new(),
        kept: Vec::new(),
        kept_count: 0,
        lost: Vec::new(),
        called: HashMap::new(),
        sequences: IndexMap::new(),
        successions: Vec::new(),
        junctions: Vec::new(),
        views: Vec::new(),
        implied: HashMap::new(),
        made: 0,
    };
    let read = reading.read(context)?;
    if document.too_deep() {
        return Err(TOO_DEEP);
    }
    Ok(read)
}

impl Reading {
    fn id_of(&self, id: ElementId) -> Option<String> {
        self.ids.get(&id).cloned()
    }

    /// `boxOf`: the box a name of the text points to: what it finds, or the box that stands for.
    fn box_of(&self, reference: &Reference) -> Option<String> {
        let is_box = |one: ElementId| self.ids.contains_key(&one);
        self.id_of(self.document.resolve_to(reference, &is_box)?)
    }

    /// `metaclassOf`: what an element is as a box; none for no box.
    fn metaclass_of(&self, id: ElementId, owner: Option<ElementId>) -> Option<&'static str> {
        let element = self.document.element(id);
        if self.junctions.contains(&id) {
            return Some(element.metaclass);
        }
        match self.behaviour_of(id, owner) {
            Said::Box(metaclass) => Some(metaclass),
            Said::Part => None,
            Said::Nothing => cases::metaclass(element).or_else(|| box_metaclass(element.metaclass)),
        }
    }

    fn read(&mut self, context: &[&str]) -> Result<Read, Fault> {
        let document = Rc::clone(&self.document);
        let top: Vec<ElementId> = (document.elements.iter().copied())
            .filter(|id| !drawing::is_layout_package(&document, *id))
            .collect();
        // The boxes first, all of them: a line may run to a box later in the text.
        self.find_boxes(&top, None);
        self.find_junctions(&top);
        self.walk(&top, None, &[]);
        self.kept_count += self.kept.len();
        let mut source = json!({ "id": SOURCE, "text": &*document.tree.text });
        if !self.kept.is_empty() {
            source["unmapped"] = json!(self.kept);
        }
        let ends = self.ends();
        let places = self.places(&ends);
        let mut named: IndexMap<String, String> = IndexMap::new();
        for (element, id) in &self.ids {
            if let Some(name) = &document.element(*element).qualified_name {
                named.entry(name.clone()).or_insert_with(|| id.clone());
            }
        }
        // An action's start and done by their names in the layout, for the rows of their lines.
        for (name, id, _) in &ends {
            named.entry(name.clone()).or_insert_with(|| id.clone());
        }
        let mut drawn = Drawn {
            boxes: self.boxes.drain(..).flatten().collect(),
            lines: std::mem::take(&mut self.lines),
            level: "context".into(),
            notation: Some("sysmlGeneral".into()),
            boundary: None,
            enclosing: None,
            renamed: HashMap::new(),
        };
        drawn.draw(&self.drawing, &named)?;
        let there: HashSet<&str> = drawn.boxes.iter().map(|one| one.id.as_str()).collect();
        let mut views = Vec::new();
        if !self.views.is_empty() {
            let id_of = |id: ElementId| {
                let id = drawn.id(self.ids.get(&id)?);
                there.contains(id).then(|| id.to_string())
            };
            let context = views::with_context(&document, context)?;
            for (element, path, within) in &self.views {
                let layout = self.layout_of(*element);
                let mut view =
                    views::read_view(&document, *element, path, SOURCE, &id_of, layout, &context);
                if let Some(within) = within {
                    view["within"] = json!(within);
                }
                views.push(view);
            }
            if context.too_deep() {
                return Err(TOO_DEEP);
            }
        }
        let referred = self.referred(&drawn)?;
        let mut kept_places = Fields::new();
        for (id, place) in &places {
            let id = drawn.id(id);
            if there.contains(id) {
                kept_places.insert(id.to_string(), place_json(place));
            }
        }
        #[cfg(feature = "full")]
        let of_text = OfText {
            boxes: (self.ids.iter())
                .map(|(element, id)| (*element, drawn.id(id).to_string()))
                .collect(),
            statements: drawn.lines.iter().map(|line| line.statement).collect(),
            title: self.title(),
        };
        let boxes = drawn.boxes.into_iter().map(DiagramBox::json);
        let lines = drawn.lines.into_iter().map(Line::json);
        let diagram = said([
            ("level", Some(json!(drawn.level))),
            ("notation", drawn.notation.map(Value::String)),
            ("elements", Some(boxes.collect())),
            ("relationships", Some(lines.collect())),
            ("sysmlSource", Some(source)),
            ("boundary", drawn.boundary.as_ref().map(FrameOf::json)),
            ("enclosing", drawn.enclosing.as_ref().map(FrameOf::json)),
            (
                "sysmlViews",
                (!views.is_empty()).then_some(Value::Array(views)),
            ),
            ("referred", referred),
        ]);
        Ok(Read {
            diagram,
            places: kept_places,
            kept: self.kept_count,
            left_out: left_out::told(&document, &self.lost, self.ids.keys().copied()),
            #[cfg(feature = "full")]
            of_text,
        })
    }

    /// The first view of the layout whose name is no element's; none where that is empty.
    #[cfg(feature = "full")]
    fn title(&self) -> Option<String> {
        let names = self.document.all.iter();
        let names: HashSet<&str> = names
            .filter_map(|one| one.qualified_name.as_deref())
            .collect();
        let mut views = self.drawing.views.iter().map(|view| view.view.as_str());
        let title = views.find(|view| !names.contains(view))?;
        (!title.is_empty()).then(|| title.to_string())
    }

    /// The rows of the layout's view of an element.
    fn layout_of(&self, id: ElementId) -> &[Place] {
        let name = self.document.element(id).qualified_name.as_ref();
        let view = name.and_then(|name| self.drawing.views.iter().find(|one| one.view == *name));
        view.map_or(&[], |view| &view.boxes)
    }

    /// `findBoxes`: which elements are boxes, and their ids.
    fn find_boxes(&mut self, members: &[ElementId], owner: Option<ElementId>) {
        let document = Rc::clone(&self.document);
        for member in members.iter().copied() {
            if self.is_box(member, owner) {
                self.name_box(member);
                self.find_boxes(&document.element(member).members, Some(member));
            }
        }
    }

    fn name_box(&mut self, id: ElementId) {
        let name = format!("e{}", self.ids.len() + 1);
        self.ids.insert(id, name);
    }

    /// `findJunctions`: the n-ary connections whose ends are all boxes, once every other box is
    /// known, since an end may name a box later in the text.
    fn find_junctions(&mut self, top: &[ElementId]) {
        fn walk(reading: &Reading, members: &[ElementId], found: &mut Vec<ElementId>) {
            let document = &reading.document;
            for member in members.iter().copied() {
                if reading.ids.contains_key(&member) {
                    walk(reading, &document.element(member).members, found);
                } else if interconnection::is_junction(document, member)
                    && reading.junction_lines(member, "").is_some()
                {
                    found.push(member);
                }
            }
        }
        let mut found = Vec::new();
        walk(self, top, &mut found);
        for junction in &found {
            self.name_box(*junction);
        }
        self.junctions = found;
    }

    fn junction_lines(&self, id: ElementId, junction: &str) -> Option<Vec<Line>> {
        interconnection::junction_lines(&self.document, id, junction, &|one| self.id_of(one))
    }

    fn is_box(&self, id: ElementId, owner: Option<ElementId>) -> bool {
        let document = &self.document;
        if self.metaclass_of(id, owner).is_none()
            || !requirements::is_box(document, id)
            || !cases::is_box(document, id)
        {
            return false;
        }
        let Some(owner) = owner else {
            return true;
        };
        !self.is_port_row(id, owner) && !self.is_attribute_row(id, owner)
    }

    /// An attribute that is a row of its owner's compartment.
    fn is_attribute_row(&self, id: ElementId, owner: ElementId) -> bool {
        let element = self.document.element(id);
        // `listsAttributes`
        let lists = || {
            let around = self.document.element(owner).owner;
            let metaclass = self.metaclass_of(owner, around);
            metaclass.is_some_and(|m| sysml_data::element_has(m, "attributes"))
        };
        element.metaclass == "AttributeUsage" && lists() && is_row(element)
    }

    /// `isPortRow`: a port the package at the end lists as a row of its owner's compartment
    /// "ports", and that a row says all of.
    fn is_port_row(&self, id: ElementId, owner: ElementId) -> bool {
        let element = self.document.element(id);
        let name = element.qualified_name.as_ref();
        element.metaclass == "PortUsage"
            && name.is_some_and(|name| self.drawing.ports.contains(name))
            && is_row(element)
            && box_metaclass(self.document.element(owner).metaclass)
                .is_some_and(|m| sysml_data::element_has(m, "ports"))
    }

    /// `walk`: the members of an owner (none: the top of the text), each a box, a row, a doc, a
    /// line or kept text; gives the text kept.
    fn walk(
        &mut self,
        members: &[ElementId],
        owner: Option<ElementId>,
        path: &[usize],
    ) -> Vec<String> {
        let document = Rc::clone(&self.document);
        let all = owner.map_or(&document.elements, |id| &document.element(id).members);
        let mut kept = Vec::new();
        for member in members.iter().copied() {
            let mut at = path.to_vec();
            at.push(
                all.iter()
                    .position(|one| *one == member)
                    .unwrap_or_default(),
            );
            if self.ids.contains_key(&member) {
                self.read_box(member, owner, at);
            } else if views::is_view(document.element(member)) {
                self.read_views(member, at, None);
            } else if !self.reads(member, owner) {
                let text = document.text_of(member).to_string();
                match owner {
                    None => self.kept.push(text),
                    Some(_) => kept.push(text),
                }
            }
        }
        kept
    }

    /// Whether a member that is no box is read as a line or a part of its owner, and is no kept text.
    fn reads(&mut self, id: ElementId, owner: Option<ElementId>) -> bool {
        let document = Rc::clone(&self.document);
        let element = document.element(id);
        if self.requirement_lines(id, owner)
            || owner.is_some_and(|owner| requirements::is_row(&document, id, owner))
            || self.case_member(id, owner)
            || (element.metaclass == "Dependency" && self.dependency(element))
        {
            return true;
        }
        // A connection, an interface, a binding or a flow between boxes.
        let line = interconnection::read(&document, id, &|one| self.id_of(one));
        if let Some(line) = line {
            self.lines.push(line);
            return true;
        }
        if let Some(owner) = owner
            && ((element.metaclass == "Documentation" && first_doc(&document, owner) == Some(id))
                || self.is_attribute_row(id, owner)
                || self.is_port_row(id, owner))
        {
            return true;
        }
        if self.consumes(id, owner) {
            return true;
        }
        let lines = allocation::read(&document, id, &|one| self.id_of(one));
        match lines {
            Some(lines) => {
                self.lines.extend(lines);
                true
            }
            None => false,
        }
    }

    /// `view`: a view, and the views inside it, each noting the one it stands in.
    fn read_views(&mut self, id: ElementId, path: Vec<usize>, within: Option<usize>) {
        let document = Rc::clone(&self.document);
        let at = self.views.len();
        self.views.push((id, path.clone(), within));
        for (index, member) in document.element(id).members.iter().copied().enumerate() {
            let inside = document.element(member);
            if views::is_view(inside) && !views::is_exposing_subview(&document, inside) {
                let mut path = path.clone();
                path.push(index);
                self.read_views(member, path, Some(at));
            }
        }
    }

    /// `box`: an element that is a box, its lines and its members.
    fn read_box(&mut self, id: ElementId, owner: Option<ElementId>, path: Vec<usize>) {
        let document = Rc::clone(&self.document);
        let element = document.element(id);
        let own = self.ids[&id].clone();
        let metaclass = self.metaclass_of(id, owner).unwrap_or(element.metaclass);
        // Its place first, so that the boxes come in the order of the text.
        let at = self.boxes.len();
        self.boxes.push(None);
        let name = (element.name.as_deref())
            .or_else(|| element.effective_name())
            .or(element.short_name.as_deref())
            .or_else(|| sysml_keyword(metaclass))
            .unwrap_or_default();
        let around = owner.and_then(|owner| self.called.get(&owner));
        let mut called = around.cloned().unwrap_or_default();
        called.push(name.to_string());
        self.called.insert(id, called);
        self.general_lines(id, &own);
        let junction = self.junctions.contains(&id);
        if junction {
            let lines = self.junction_lines(id, &own);
            self.lines.extend(lines.into_iter().flatten());
        }
        self.header_line(id, owner);
        // A junction's body is the flows it carries, nothing else.
        let unmapped = if junction {
            Vec::new()
        } else {
            self.walk(&element.members, Some(id), &path)
        };
        self.kept_count += unmapped.len();
        let sysml = self.sysml_of(id, metaclass, &path, unmapped);
        self.boxes[at] = Some(DiagramBox {
            id: own,
            name: name.to_string(),
            shape: sysml_data::shape(sysml.as_ref()).map(str::to_string),
            inside: owner.and_then(|owner| self.id_of(owner)),
            sysml,
            ..DiagramBox::default()
        });
    }

    /// The SysML data of a box.
    fn sysml_of(
        &self,
        id: ElementId,
        metaclass: &str,
        path: &[usize],
        unmapped: Vec<String>,
    ) -> Option<Value> {
        let document = &self.document;
        let element = document.element(id);
        let typing = element.reference("typing");
        let doc = first_doc(document, id).and_then(|doc| document.element(doc).annotation.as_ref());
        let members = element.members.iter().copied();
        let of = |fits: &dyn Fn(ElementId) -> bool| -> Vec<Value> {
            let members = members.clone().filter(|member| fits(*member));
            members.filter_map(|member| self.feature(member)).collect()
        };
        let attributes = of(&|member| {
            document.element(member).metaclass == "AttributeUsage"
                && !self.ids.contains_key(&member)
        });
        let ports = of(&|member| self.is_port_row(member, id));
        let mut origin = json!({ "source": SOURCE, "path": path });
        if let Some(name) = &element.qualified_name {
            origin["qualifiedName"] = json!(name);
        }
        let mut data = Fields::new();
        for (key, value) in [
            ("metaclass", json!(metaclass)),
            ("isAbstract", json!(element.modifiers.is_abstract)),
            ("shortName", json!(element.short_name)),
            ("type", json!(typing.map(|one| &one.text))),
            (
                "isConjugated",
                json!(typing.is_some_and(|one| one.conjugated)),
            ),
            (
                "multiplicity",
                json!(element.multiplicity.as_ref().map(|one| &one.text)),
            ),
            ("direction", json!(element.modifiers.direction)),
            ("doc", json!(doc.map(|doc| &doc.body))),
            ("attributes", Value::Array(attributes)),
            ("ports", Value::Array(ports)),
            ("origin", origin),
            ("unmapped", json!(unmapped)),
        ] {
            data.insert(key.into(), value);
        }
        self.behaviour_parts(id, metaclass, &mut data);
        requirements::data(document, id, &mut data);
        cases::data(document, id, &|reference| self.box_of(reference), &mut data);
        if self.junctions.contains(&id) {
            let flows = interconnection::junction_flows(document, element);
            data.insert("flows".into(), json!(flows));
        }
        sysml_data::tidy_element(Some(&Value::Object(data)))
    }

    /// `feature`: a row of a compartment, as SysML writes it.
    fn feature(&self, id: ElementId) -> Option<Value> {
        let element = self.document.element(id);
        let typing = element.reference("typing");
        let given = json!({
            "name": element.name,
            "shortName": element.short_name,
            "type": typing.map(|one| &one.text),
            "isConjugated": typing.is_some_and(|one| one.conjugated),
            "multiplicity": element.multiplicity.as_ref().map(|one| &one.text),
            "direction": element.modifiers.direction,
        });
        sysml_data::tidy_feature(&given, true).map(Value::Object)
    }

    /// `lines`: what a box's header specializes, subsets and redefines, where that is a box.
    fn general_lines(&mut self, id: ElementId, from: &str) {
        let document = Rc::clone(&self.document);
        let element = document.element(id);
        for (place, reference) in element.references.iter().enumerate() {
            let metaclass = match reference.role {
                "specialization" if element.category == "definition" => "Specialization",
                "specialization" | "subsetting" => "Subsetting",
                "redefinition" => "Redefinition",
                _ => continue,
            };
            if let Some(to) = self.box_of(reference) {
                let sysml = json!({ "metaclass": metaclass });
                self.lines.push(Line::of(from.to_string(), to, sysml));
            } else if document.resolve(reference).is_none() {
                self.lost.push(Lost {
                    reference: (id, place),
                    on: self.called[&id].clone(),
                });
            }
        }
    }

    /// `requirementLines`: a statement of requirements, read as lines where all its ends are boxes.
    fn requirement_lines(&mut self, id: ElementId, owner: Option<ElementId>) -> bool {
        let owner = owner.and_then(|owner| self.id_of(owner));
        let box_of: BoxOf = &|reference| self.box_of(reference);
        let Some(read) = requirements::lines(&self.document, id, owner.as_deref(), box_of) else {
            return false;
        };
        for one in read {
            let mut sysml = json!({ "metaclass": one.metaclass });
            if let Some(many) = one.multiplicity {
                sysml["multiplicity"] = many.into();
            }
            self.lines.push(Line {
                label: one.label,
                ..Line::of(one.from, one.to, sysml)
            });
        }
        true
    }

    /// `caseMember`: a case's subject or objective, an include, a message, a succession of messages.
    fn case_member(&mut self, id: ElementId, owner: Option<ElementId>) -> bool {
        let document = Rc::clone(&self.document);
        let box_of: BoxOf = &|reference| self.box_of(reference);
        let owner_id = owner.and_then(|owner| self.id_of(owner));
        if let (Some(owner), Some(from)) = (owner, &owner_id) {
            if cases::is_subject(&document, id, owner) {
                return true;
            }
            if let Some((_, verifies)) = cases::objective(&document, id, owner, box_of) {
                for to in verifies {
                    let sysml = json!({ "metaclass": "Verify" });
                    self.lines.push(Line::of(from.clone(), to, sysml));
                }
                return true;
            }
            if let Some((to, label)) = cases::include(&document, id, box_of) {
                let sysml = json!({ "metaclass": "Include" });
                self.lines.push(Line {
                    label,
                    ..Line::of(from.clone(), to, sysml)
                });
                return true;
            }
        }
        let is_box = |one: ElementId| self.ids.contains_key(&one);
        if let Some(succession) = cases::succession(&document, id, &is_box) {
            self.successions.push(succession);
            return true;
        }
        let Some(message) = cases::message(&document, id, &is_box) else {
            return false;
        };
        self.sequences.entry(owner).or_default().push(message);
        true
    }

    /// `dependency`: a line from each client to each supplier, where all of them are boxes.
    fn dependency(&mut self, element: &Element) -> bool {
        let box_of: BoxOf = &|reference| self.box_of(reference);
        let Some((clients, suppliers)) = requirements::client_and_supplier(element, box_of) else {
            return false;
        };
        for from in &clients {
            for to in &suppliers {
                let sysml = json!({ "metaclass": "Dependency" });
                self.lines.push(Line {
                    label: element.name.clone(),
                    ..Line::of(from.clone(), to.clone(), sysml)
                });
            }
        }
        true
    }

    /// `referred`: the sequences read, as interactions the diagram names, one for each owner of
    /// messages, its lifelines in the order of the text.
    fn referred(&self, drawn: &Drawn) -> Result<Option<Value>, Fault> {
        let document = &self.document;
        let mut referred = Fields::new();
        for (owner, written) in &self.sequences {
            let messages = cases::in_order(document, written, &self.successions);
            let mut lifelines: Vec<ElementId> = Vec::new();
            for id in messages.iter().flat_map(|one| [one.from, one.to]) {
                if !lifelines.contains(&id) {
                    lifelines.push(id);
                }
            }
            // In the order of the text, a lifeline nested in another after it.
            lifelines.sort_by_key(|id| document.span_of(*id).0);
            let id_of = |id: ElementId| drawn.id(&self.ids[&id]);
            let mut boxes = Vec::new();
            for id in &lifelines {
                let found = drawn.boxes.iter().find(|one| one.id == id_of(*id));
                // The reference reads the id of a box that is not there.
                boxes.push(found.ok_or(Fault::Unported(
                    "a lifeline that is the frame of its diagram, which the reference fails on in its engine's words",
                ))?);
            }
            let element = owner.map(|owner| document.element(owner));
            let name = element.and_then(|e| e.name.as_deref().or_else(|| e.effective_name()));
            let fragments: Vec<Value> = (messages.iter().enumerate())
                .map(|(at, message)| {
                    let kind = self.message_kind(element, at + 1);
                    let mut fragment = json!({
                        "id": format!("m{}", at + 1),
                        "kind": kind,
                        "from": id_of(message.from),
                        "to": id_of(message.to),
                        "text": message.text,
                    });
                    let sysml = self.events_of(message, written);
                    if !sysml.is_empty() {
                        fragment["sysml"] = Value::Object(sysml);
                    }
                    fragment
                })
                .collect();
            let objects: Vec<Value> = boxes
                .iter()
                .map(|one| json!({ "object": one.id }))
                .collect();
            let boxes: Vec<Value> = (boxes.iter())
                .map(|one| json!({ "id": one.id, "kind": one.kind(), "name": one.name }))
                .collect();
            referred.insert(
                format!("i{}", referred.len() + 1),
                said([
                    ("name", Some(json!(name.unwrap_or("Sequence")))),
                    ("notation", Some(json!("sysmlSequence"))),
                    ("owner", owner.map(|owner| json!(id_of(owner)))),
                    ("boxes", Some(Value::Array(boxes))),
                    (
                        "interaction",
                        Some(json!({ "lifelines": objects, "fragments": fragments })),
                    ),
                ]),
            );
        }
        Ok((!referred.is_empty()).then_some(Value::Object(referred)))
    }

    /// What SysML's text says of a message beyond UML's: its event occurrences, what it follows.
    fn events_of(&self, message: &Message, written: &[Message]) -> Fields {
        let mut sysml = Fields::new();
        if message.by_events {
            sysml.insert("byEvents".into(), json!(true));
        }
        for (key, event) in [
            ("fromEvent", &message.from_event),
            ("toEvent", &message.to_event),
        ] {
            if let Some(event) = event {
                sysml.insert(key.into(), json!(event));
            }
        }
        let follows: Vec<&String> = (self.successions.iter())
            .filter(|(first, then)| {
                *then == message.element && written.iter().any(|one| one.element == *first)
            })
            .filter_map(|(first, _)| self.document.element(*first).name.as_ref())
            .collect();
        if !follows.is_empty() {
            sysml.insert("follows".into(), json!(follows));
        }
        sysml
    }

    /// `messageKind`: the kind the package at the end says of a message, else asynchronous.
    fn message_kind(&self, owner: Option<&Element>, at: usize) -> &str {
        let sequence = match owner {
            None => Some(""),
            Some(owner) => owner.qualified_name.as_deref(),
        };
        let mut rows = self.drawing.messages.iter();
        let row =
            rows.find(|row| Some(row.sequence.as_str()) == sequence && row.place == at as f64);
        let kind = row.map(|row| row.kind.as_str());
        kind.filter(|kind| crate::valid::MESSAGE_KINDS.contains(kind))
            .unwrap_or("async")
    }

    /// `places`: where the layout annotation places the boxes, by their ids.
    fn places(&self, ends: &[(String, String, String)]) -> Vec<(String, Place)> {
        let layout = &self.drawing.views;
        if layout.is_empty() {
            return Vec::new();
        }
        let document = &self.document;
        let names = document
            .all
            .iter()
            .filter_map(|one| one.qualified_name.as_deref());
        let named: HashSet<&str> = names.collect();
        let mut places: Vec<(String, Place)> = Vec::new();
        for (id, own) in &self.ids {
            let element = document.element(*id);
            let Some(name) = &element.qualified_name else {
                continue;
            };
            let around = element
                .owner
                .map(|owner| document.element(owner).qualified_name.as_ref());
            let found = layout
                .iter()
                .filter(|one| match around {
                    None => !named.contains(one.view.as_str()),
                    Some(owner) => owner == Some(&one.view),
                })
                .find_map(|one| one.boxes.iter().find(|place| place.element == *name));
            if let Some(place) = found {
                places.push((own.clone(), place.clone()));
            }
        }
        for (name, id, owner) in ends {
            let view = layout.iter().find(|one| one.view == *owner);
            let place = view.and_then(|one| one.boxes.iter().find(|place| place.element == *name));
            if let Some(place) = place {
                // A box with a place already keeps its turn (`places[id] = …`).
                match places.iter_mut().find(|(known, _)| known == id) {
                    Some(known) => known.1 = place.clone(),
                    None => places.push((id.clone(), place.clone())),
                }
            }
        }
        places
    }

    /// `ends`: the boxes of no qualified name in the text, named after their owner
    /// (`Drive::start`, `CheckFuel::decide2`): each its name, its id and its owner's name.
    fn ends(&self) -> Vec<(String, String, String)> {
        let document = &self.document;
        let owners: HashMap<&str, ElementId> = self
            .ids
            .iter()
            .map(|(id, own)| (own.as_str(), *id))
            .collect();
        let qualified: HashSet<&str> = (self.ids.keys())
            .filter_map(|id| document.element(*id).qualified_name.as_deref())
            .collect();
        let mut found: IndexMap<String, (String, String)> = IndexMap::new();
        for one in self.boxes.iter().flatten() {
            let owner = one.inside.as_deref().and_then(|inside| owners.get(inside));
            let Some(owner) = owner.and_then(|id| document.element(*id).qualified_name.as_ref())
            else {
                continue;
            };
            let last = match sysml_data::metaclass(one.sysml.as_ref()) {
                Some("StartNode") => Some("start"),
                Some("DoneNode") => Some("done"),
                _ => None,
            };
            let own = owners.get(one.id.as_str());
            let unnamed = own.is_some_and(|id| document.element(*id).qualified_name.is_none());
            let Some(name) = last.or(unnamed.then_some(one.name.as_str())) else {
                continue;
            };
            let base = format!("{owner}::{name}");
            let free = |name: &str| !found.contains_key(name) && !qualified.contains(name);
            let name = if last.is_some() {
                if !free(&base) {
                    continue;
                }
                base
            } else {
                let mut name = base.clone();
                let mut at = 2;
                while !free(&name) {
                    name = format!("{base}{at}");
                    at += 1;
                }
                name
            };
            found.insert(name, (one.id.clone(), owner.clone()));
        }
        found
            .into_iter()
            .map(|(name, (id, owner))| (name, id, owner))
            .collect()
    }
}

/// The first doc among an owner's members.
fn first_doc(document: &Document, owner: ElementId) -> Option<ElementId> {
    let mut members = document.element(owner).members.iter().copied();
    members.find(|id| document.element(*id).metaclass == "Documentation")
}

/// What was read with what the package at the end of the text says beyond SysML put on it.
struct Drawn {
    boxes: Vec<DiagramBox>,
    lines: Vec<Line>,
    level: String,
    notation: Option<String>,
    boundary: Option<FrameOf>,
    enclosing: Option<FrameOf>,
    /// The ids read boxes have now, where they are others.
    renamed: HashMap<String, String>,
}

impl Drawn {
    /// The id a read box has now.
    fn id<'i>(&'i self, id: &'i str) -> &'i str {
        self.renamed.get(id).map_or(id, String::as_str)
    }

    /// `drawn`: each box of a row its id and what C4 says of it, the frames out of the boxes, a
    /// plain line without SysML data, the diagram's level and notation.
    fn draw(&mut self, drawing: &Drawing, named: &IndexMap<String, String>) -> Result<(), Fault> {
        let rows: Vec<&drawing::BoxRow> = (drawing.boxes.iter())
            .filter(|row| named.contains_key(&row.element) && is_basic_name(&row.id))
            .collect();
        self.rename(&rows, named);
        let mut enclosing = None;
        for row in &rows {
            let id = self.id(&named[&row.element]).to_string();
            if id != row.id {
                continue;
            }
            // The reference writes to a frame it has taken out, and takes the last box out for it.
            let at = self
                .boxes
                .iter()
                .position(|one| one.id == id)
                .ok_or(Fault::Unported(
                    "a frame of a diagram that two rows of its text say something of",
                ))?;
            let element = &mut self.boxes[at];
            put_row(element, row);
            let kind = element.kind().to_string();
            if !matches!(kind.as_str(), "softwareSystem" | "container") {
                continue;
            }
            match row.role.as_deref() {
                Some("enclosing") => enclosing = Some(id),
                // The frame of the diagram: its members stand in it, not inside a box.
                Some("boundary") => self.boundary = Some(self.frame(at)),
                _ => {}
            }
        }
        // The box around the boundary (J96), once the boundary is out of the boxes.
        if let (Some(around), Some(boundary)) = (enclosing, &self.boundary)
            && !boundary.members.contains(&around)
            && let Some(at) = self.boxes.iter().position(|one| one.id == around)
        {
            self.enclosing = Some(self.frame(at));
        }
        self.style_lines(drawing, named);
        // The switch of the box around the view inside a box (J96).
        for view in &drawing.views {
            let Some(id) = view.enclosing.and_then(|_| named.get(&view.view)) else {
                continue;
            };
            let id = self.id(id).to_string();
            if let Some(element) = self.boxes.iter_mut().find(|one| one.id == id) {
                element
                    .more
                    .insert("viewEnclosing".into(), json!(view.enclosing));
            }
        }
        if let Some((level, notation)) = &drawing.view
            && ["context", "container", "component", "code", "deployment"].contains(&level.as_str())
        {
            self.level = level.clone();
            self.notation = notation
                .clone()
                .filter(|one| VIEW_NOTATIONS.contains(&one.as_str()));
        }
        Ok(())
    }

    /// Gives each box of a row the row's id, and another to a read box that has it.
    fn rename(&mut self, rows: &[&drawing::BoxRow], named: &IndexMap<String, String>) {
        let mut given: HashSet<&str> = HashSet::new();
        for row in rows {
            let id = &named[&row.element];
            if !self.renamed.contains_key(id) && !given.contains(row.id.as_str()) {
                self.renamed.insert(id.clone(), row.id.clone());
                given.insert(&row.id);
            }
        }
        let own = self.boxes.iter().map(|one| one.id.clone());
        let mut taken: HashSet<String> = own.collect();
        taken.extend(given.iter().map(ToString::to_string));
        let mut next = self.boxes.len() + 1;
        for one in &self.boxes {
            if self.renamed.contains_key(&one.id) || !given.contains(one.id.as_str()) {
                continue;
            }
            while taken.contains(&format!("e{next}")) {
                next += 1;
            }
            let id = format!("e{next}");
            self.renamed.insert(one.id.clone(), id.clone());
            taken.insert(id);
        }
        let renamed = &self.renamed;
        let rename = |id: &mut String| {
            if let Some(now) = renamed.get(id) {
                *id = now.clone();
            }
        };
        for one in &mut self.boxes {
            rename(&mut one.id);
            one.inside.iter_mut().for_each(rename);
        }
        for line in &mut self.lines {
            rename(&mut line.from);
            rename(&mut line.to);
        }
    }

    /// Takes a box out as a frame, what stands in it no more inside a box.
    fn frame(&mut self, at: usize) -> FrameOf {
        let frame = self.boxes.remove(at);
        let mut members = Vec::new();
        for one in &mut self.boxes {
            if one.inside.as_ref() == Some(&frame.id) {
                one.inside = None;
                members.push(one.id.clone());
            }
        }
        FrameOf {
            kind: frame.kind().to_string(),
            id: frame.id,
            name: frame.name,
            members,
        }
    }

    /// The colour and the line of a line, and which are plain lines written as dependencies.
    fn style_lines(&mut self, drawing: &Drawing, named: &IndexMap<String, String>) {
        let mut matched: HashSet<usize> = HashSet::new();
        for row in &drawing.lines {
            let ends = [&row.source, &row.target].map(|end| named.get(end).map(|id| self.id(id)));
            let [Some(from), Some(to)] = ends else {
                continue;
            };
            let metaclass = row.metaclass.as_deref().unwrap_or("Dependency");
            let found = self.lines.iter().enumerate().position(|(at, one)| {
                !matched.contains(&at)
                    && one.from == from
                    && one.to == to
                    && sysml_data::metaclass(one.sysml.as_ref()) == Some(metaclass)
                    && (metaclass != "Dependency" || one.label == row.label)
            });
            let Some(at) = found else {
                continue;
            };
            matched.insert(at);
            let line = &mut self.lines[at];
            if row.metaclass.is_none() {
                line.sysml = None;
            }
            if row.technology.is_some() {
                line.technology = row.technology.clone();
            }
            let of = |list: &[&str], said: &Option<String>| {
                said.clone().filter(|one| list.contains(&one.as_str()))
            };
            line.colour = of(LINE_COLOURS, &row.colour);
            line.style = of(LINE_STYLES, &row.style);
        }
    }
}

/// What the row of a box says of it.
fn put_row(element: &mut DiagramBox, row: &drawing::BoxRow) {
    fn of<'r>(list: &[&str], said: &'r Option<String>) -> Option<&'r String> {
        said.as_ref().filter(|one| list.contains(&one.as_str()))
    }
    if ELEMENT_KINDS.contains(&row.kind.as_str()) {
        element.kind = Some(row.kind.clone());
    }
    let more = &mut element.more;
    let mut put = |key: &str, said: Option<Value>| {
        if let Some(said) = said {
            more.insert(key.to_string(), said);
        }
    };
    put(
        "description",
        row.description.as_ref().map(|said| json!(said)),
    );
    put(
        "technology",
        row.technology.as_ref().map(|said| json!(said)),
    );
    put("external", row.external.then_some(json!(true)));
    put("instances", row.instances.as_ref().map(|said| json!(said)));
    if row.plain {
        element.sysml = None;
        element.shape = None;
        more.shift_remove("shape");
    }
    if let Some(fill) = of(FILL_COLOURS, &row.fill) {
        more.insert("fill".into(), json!(fill));
    }
    match (of(BOX_SHAPES, &row.shape), &mut element.shape) {
        (Some(shape), Some(own)) => own.clone_from(shape),
        (Some(shape), None) => drop(more.insert("shape".into(), json!(shape))),
        (None, _) => {}
    }
    // A box with no outline of its own where its metaclass gives one: a package without its folder.
    if row.shape.as_deref() == Some(NO_SHAPE) {
        element.shape = None;
        more.shift_remove("shape");
    }
    // `/^[a-z0-9][a-z0-9-]*$/`, each once.
    let is_icon = |icon: &&str| {
        let fits = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
        !icon.is_empty() && !icon.starts_with('-') && icon.chars().all(fits)
    };
    let icons = row
        .icons
        .iter()
        .flat_map(|all| all.split(' ').filter(is_icon));
    let icons: IndexSet<&str> = icons.collect();
    if !icons.is_empty() {
        more.insert("icons".into(), json!(icons.iter().collect::<Vec<_>>()));
    }
}
