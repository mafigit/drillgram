//! A view read from a SysML v2 text, written from that text (`edited` of `packages/model/src/sysml/text/export.ts`,
//! J142): changed only where the diagram says something else than the text. What changed is found by comparing, not
//! by history: each box that names an element of the text against that element as the import reads it, and the lines
//! between such boxes against those the import reads. A name in the text follows what it names; a box gone is taken
//! out, a new one goes in its owner's text; the package at the end is written anew only when it says something else.
//! Unedited, the text comes back byte for byte.

mod behaviour;
mod interconnection;
mod names;
mod rows;
mod statements;
mod views;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::IndexMap;
use serde_json::Value;

use super::editor::{Edit, Editor, Place, Role, Stop};
use super::words::{is, list, text};
use super::{Owner, Writer};
use crate::session::Fault;
use crate::sysml::sysml_name;
use crate::sysml_data::is_junction;
use crate::sysml_layout::{self, origin_of};
use crate::sysml_text::cst::NodeId;
use crate::sysml_text::document::{Document, ElementId, Reference, parse};
use crate::sysml_text::errors;
use crate::sysml_text::parser::Language;
use crate::sysml_text::reading::{Read, read_document};

/// `guarded`: an edit of something, refused in words where the text has no place for it.
fn within<T>(what: &str, edit: Edit<T>) -> Result<T, Fault> {
    edit.map_err(|stop| match stop {
        Stop::Edit(why) => Fault::Refused(format!(
            "{what} could not be written into its SysML v2 text: {why}"
        )),
        Stop::Unported(why) => Fault::Unported(why.into()),
    })
}

/// An edit the reference makes without words for its error, which stops its writer.
fn sure<T>(edit: Edit<T>) -> Result<T, Fault> {
    edit.map_err(|stop| match stop {
        Stop::Edit(why) => Fault::Unported(format!("an edit the reference fails on: {why}")),
        Stop::Unported(why) => Fault::Unported(why.into()),
    })
}

/// An edit of what may be gone already: then there is nothing to do.
fn unless_gone(edit: Edit) -> Result<(), Fault> {
    match edit {
        Err(Stop::Unported(why)) => Err(Fault::Unported(why.into())),
        _ => Ok(()),
    }
}

fn unread(fault: errors::Fault) -> Fault {
    Fault::Unported(match fault {
        errors::Fault::Unported(why) => why.into(),
        errors::Fault::Unread(_) => "a SysML text of the workspace that does not read".into(),
    })
}

/// What a box of the diagram names in the text.
#[derive(Clone, Copy)]
struct Claim {
    node: usize,
    text: ElementId,
    /// Its place among the elements the import reads.
    base: usize,
}

/// What a name written into a header is to find.
#[derive(Clone, Copy)]
enum Wanted {
    Box(usize),
    /// An element of the text; none for a name that found nothing (the standard library's).
    Text(Option<ElementId>),
}

/// An edit of rows or a header, made once every rename is known.
enum Later {
    Rows(Claim, &'static str, &'static str),
    Requirement(Claim),
    Header {
        claim: Claim,
        role: Role,
        names: Vec<String>,
        targets: Vec<Wanted>,
    },
}

const SPECIALIZING: &[&str] = &["Specialization", "Subsetting"];
const HEADERS: [(Role, &[&str], &[&str]); 2] = [
    (
        Role::Specialization,
        SPECIALIZING,
        &["specialization", "subsetting"],
    ),
    (Role::Redefinition, &["Redefinition"], &["redefinition"]),
];

/// A diagram on its way into its text.
struct IntoText<'d> {
    writer: Writer<'d>,
    document: Rc<Document>,
    editor: Editor,
    /// The id of the text.
    source: &'d str,
    /// What the import reads of the text.
    base: Read,
    /// The boxes of the text by their elements: the ids the import gave them.
    box_ids: HashMap<ElementId, String>,
    /// Those among the diagram's elements the import reads, each with its place there, in that order.
    base_at: Vec<(usize, ElementId)>,
    claims: Vec<Claim>,
    /// The box of the diagram that is a box the import read, by its id.
    claim_of: HashMap<String, usize>,
    /// The element of the text a box of the diagram names.
    text_of: HashMap<usize, ElementId>,
    /// Where each box is in the editor's text, once it is in place.
    handles: HashMap<usize, NodeId>,
    /// Renamed elements, and rows of a compartment, whose names in the text follow them.
    renamed: IndexMap<ElementId, String>,
    /// The references written anew already.
    handled: HashSet<NodeId>,
    /// The names written into a header, each read again in the text once all is edited.
    written: Vec<(NodeId, Wanted)>,
    layout: Option<NodeId>,
}

/// `edited`: the text of a diagram, with what changed.
pub(super) fn edited(writer: Writer, source: &Value, context: &[&str]) -> Result<String, Fault> {
    let said = Some(source);
    let written = text(said, "text").unwrap_or_default();
    let document = parse(written, Language::Sysml).map_err(unread)?;
    let base = read_document(&document, context).map_err(unread)?;
    let id = text(said, "id").unwrap_or_default();
    // Named before a name is given to a box of the text for a line: the diagram's boxes are drawn as they are named.
    let drawing = {
        let names = writer.names.in_package();
        let named = |at: usize| names[at].clone();
        sysml_layout::package(writer.diagram, writer.names.tree, &named)
    };
    let mut into = IntoText::of(writer, document, base, id);
    into.claim();
    into.boxes_say()?;
    into.boxes_stand()?;
    into.dependencies()?;
    into.requirement_statements()?;
    into.case_statements()?;
    into.allocations()?;
    into.views(context)?;
    into.behaviour_lines()?;
    into.interconnections()?;
    into.gone_boxes()?;
    into.follow_renames()?;
    if !into.written.is_empty() || into.editor.print() != written {
        into.keep_names_found()?;
    }
    into.drawing(&drawing, text(said, "layout"))?;
    if into.document.too_deep() {
        return Err(unread(errors::TOO_DEEP));
    }
    Ok(into.editor.print())
}

impl<'d> IntoText<'d> {
    fn of(writer: Writer<'d>, document: Rc<Document>, base: Read, source: &'d str) -> Self {
        let box_ids: HashMap<ElementId, String> = base.of_text.boxes.iter().cloned().collect();
        let elements: HashMap<&str, ElementId> = (base.of_text.boxes.iter())
            .map(|(element, id)| (id.as_str(), *element))
            .collect();
        let base_at = list(Some(&base.diagram), "elements").iter().enumerate();
        let base_at = base_at
            .filter_map(|(at, element)| Some((at, *elements.get(text(Some(element), "id")?)?)))
            .collect();
        let editor = Editor::of(&document);
        IntoText {
            writer,
            editor,
            source,
            box_ids,
            base_at,
            base,
            document,
            claims: Vec::new(),
            claim_of: HashMap::new(),
            text_of: HashMap::new(),
            handles: HashMap::new(),
            renamed: IndexMap::new(),
            handled: HashSet::new(),
            written: Vec::new(),
            layout: None,
        }
    }

    fn base_element(&self, at: usize) -> &Value {
        &list(Some(&self.base.diagram), "elements")[at]
    }

    fn base_sysml(&self, claim: Claim) -> Option<&Value> {
        self.base_element(claim.base).get("sysml")
    }

    fn base_text(&self, at: usize, key: &str) -> Option<&str> {
        text(Some(self.base_element(at)), key)
    }

    fn is_box(&self, element: ElementId) -> bool {
        self.box_ids.contains_key(&element)
    }

    /// Whether what stands in an owner of the text was read: at the top, or in a box, not inside kept text.
    fn is_read(&self, element: ElementId) -> bool {
        let owner = self.document.element(element).owner;
        owner.is_none_or(|owner| self.is_box(owner))
    }

    /// `boxNow`: the box of the diagram an element of the text is now: none for an element that is no box, none in
    /// it for a box gone.
    fn box_now(&self, element: ElementId) -> Option<Option<usize>> {
        let id = self.box_ids.get(&element)?;
        Some(self.claim_of.get(id).copied())
    }

    /// The box a name of the text finds now, as `box_now` says it.
    fn box_named(&self, reference: &Reference) -> Option<Option<usize>> {
        let found = self.document.resolve_to(reference, &|one| self.is_box(one));
        self.box_now(found?)
    }

    /// A box as the import's rules name one: by its number here; one gone by a name that no box has.
    fn mark(found: Option<usize>) -> String {
        found.map_or("gone".into(), |at| at.to_string())
    }

    fn marked(&self, reference: &Reference) -> Option<String> {
        self.box_named(reference).map(Self::mark)
    }

    /// Where a member goes at the top of the text: before the layout's package.
    fn at_top(&self) -> Place {
        Place {
            before: self.layout,
            indent_as: None,
        }
    }

    fn place_in(&self, owner: Owner) -> Place {
        match owner {
            None => self.at_top(),
            Some(_) => Place::default(),
        }
    }

    fn handle(&self, owner: Owner) -> Option<NodeId> {
        self.handles.get(&owner?).copied()
    }

    /// Adds a statement to a box, or at the top of the text where that has none in it.
    fn add_statement(&mut self, what: &str, owner: Owner, said: &str) -> Result<(), Fault> {
        let target = self.handle(owner);
        let place = match target {
            None => self.at_top(),
            Some(_) => Place::default(),
        };
        within(what, self.editor.add_member(target, said, place)).map(|_| ())
    }

    fn node_of(&self, element: ElementId) -> NodeId {
        self.document.element(element).node
    }

    fn remove(&mut self, what: &str, element: ElementId) -> Result<(), Fault> {
        within(what, self.editor.remove_member(self.node_of(element)))
    }

    fn label(&self, at: usize) -> String {
        format!("\"{}\"", self.writer.names.name(at))
    }

    /// The boxes the lines from a box of these metaclasses run to.
    fn header_to(&self, at: usize, metaclasses: &[&str]) -> Vec<usize> {
        let lines = self.writer.lines_from(at);
        lines
            .filter(|line| line.metaclass().is_some_and(|m| metaclasses.contains(&m)))
            .map(|line| line.to)
            .collect()
    }

    fn is_declared(&self, at: usize) -> bool {
        self.writer.names.metaclass(at) != Some("Package")
    }

    /// `follow`: the element of the text at a path of member indexes.
    fn follow(&self, path: Option<&Value>) -> Option<ElementId> {
        let mut members = &self.document.elements;
        let mut found = None;
        for index in path?.as_array()? {
            let id = *members.get(usize::try_from(index.as_u64()?).ok()?)?;
            found = Some(id);
            members = &self.document.element(id).members;
        }
        found
    }

    /// Which box names which element: by its origin, else a box of no origin by the element's qualified name.
    fn claim(&mut self) {
        let by_element: HashMap<ElementId, usize> =
            self.base_at.iter().map(|(at, text)| (*text, *at)).collect();
        let mut taken: HashSet<ElementId> = HashSet::new();
        let order = &self.writer.names.tree.order;
        let mut claims = Vec::new();
        let fits = |into: &Self, node: usize, base: usize| {
            let read = into.base_element(base).get("sysml");
            into.writer.names.metaclass(node) == text(read, "metaclass")
        };
        for &node in order {
            let Some(origin) = origin_of(self.writer.names.sysml(node)) else {
                continue;
            };
            if text(Some(origin), "source") != Some(self.source) {
                continue;
            }
            let Some(element) = self.follow(origin.get("path")) else {
                continue;
            };
            let base = by_element.get(&element).copied();
            if let Some(base) = base
                && fits(self, node, base)
                && taken.insert(element)
            {
                claims.push(Claim {
                    node,
                    text: element,
                    base,
                });
            }
        }
        let mut by_name: HashMap<&str, (usize, ElementId)> = HashMap::new();
        for &(base, element) in &self.base_at {
            if let Some(name) = &self.document.element(element).qualified_name
                && !taken.contains(&element)
            {
                by_name.entry(name).or_insert((base, element));
            }
        }
        let by_origin: HashSet<usize> = claims.iter().map(|claim| claim.node).collect();
        for &node in order {
            if by_origin.contains(&node) || origin_of(self.writer.names.sysml(node)).is_some() {
                continue;
            }
            let found = by_name.get(self.path_name(node).as_str());
            if let Some(&(base, element)) = found
                && !taken.contains(&element)
                && fits(self, node, base)
            {
                taken.insert(element);
                claims.push(Claim {
                    node,
                    text: element,
                    base,
                });
            }
        }
        for claim in &claims {
            self.text_of.insert(claim.node, claim.text);
            let id = self.base_text(claim.base, "id").unwrap_or_default();
            self.claim_of.insert(id.to_string(), claim.node);
        }
        self.claims = claims;
    }

    /// `sysmlTreeName`: the names from the top of the text down to a box.
    fn path_name(&self, node: usize) -> String {
        let names = &self.writer.names;
        let mut path: Vec<&str> = names.outward(Some(node)).map(|at| names.name(at)).collect();
        path.reverse();
        path.join("::")
    }

    // ---- Names that follow what they name.

    /// `renamesIn`: which names of a reference, counted over all of its steps, say an element renamed.
    fn renames_in(&self, reference: &Reference) -> Vec<(usize, String)> {
        let mut found = Vec::new();
        let mut index = 0;
        for (at, step) in reference.path.iter().enumerate() {
            for (depth, name) in step.iter().enumerate() {
                let here = index;
                index += 1;
                let mut renamed = self.renamed.keys();
                if !renamed.any(|one| self.document.element(*one).name.as_ref() == Some(name)) {
                    continue;
                }
                let mut prefix = reference.clone();
                prefix.path.truncate(at);
                prefix.path.push(step[..=depth].to_vec());
                let target = self.document.resolve(&prefix);
                if let Some(now) = target.and_then(|target| self.renamed.get(&target)) {
                    found.push((here, now.clone()));
                }
            }
        }
        found
    }

    /// `renamedText`: a reference as written once the renames are made. The reference counts a name on for each
    /// change it looks at, so where two of a reference's names changed it may write them as they were: held to that
    /// here, and put right by `keep_names_found` but in a ring of headers.
    fn renamed_text(&self, reference: &Reference) -> String {
        let changes = self.renames_in(reference);
        if changes.is_empty() {
            return reference.text.clone();
        }
        let mut index = 0;
        let steps = reference.path.iter().map(|step| {
            let names = step.iter().map(|name| {
                let change = changes.iter().find(|(at, _)| {
                    index += 1;
                    *at + 1 == index
                });
                sysml_name(change.map_or(name, |(_, now)| now))
            });
            names.collect::<Vec<_>>().join("::")
        });
        let steps = steps.collect::<Vec<_>>().join(".");
        let conjugated = if reference.conjugated { "~" } else { "" };
        let global = if reference.global { "$::" } else { "" };
        format!("{conjugated}{global}{steps}")
    }

    /// The references of a role on an element, written anew already.
    fn handle_references(&mut self, element: ElementId, role: &str) {
        let references = self.document.element(element).references.iter();
        let nodes = references
            .filter(|one| one.role == role)
            .map(|one| one.node);
        self.handled.extend(nodes);
    }

    // ---- 1. What each box says of itself, and 2. the lines of its header.

    fn boxes_say(&mut self) -> Result<(), Fault> {
        let mut later = Vec::new();
        for claim in self.claims.clone() {
            self.box_says(claim, &mut later)?;
        }
        for claim in self.claims.clone() {
            if self.is_declared(claim.node) {
                self.header_says(claim, &mut later);
            }
        }
        // The renames first known, the header's names are written with them.
        for edit in later {
            match edit {
                Later::Rows(claim, key, metaclass) => self.edit_rows(claim, key, metaclass)?,
                Later::Requirement(claim) => self.edit_requirement_parts(claim)?,
                Later::Header {
                    claim,
                    role,
                    names,
                    targets,
                } => {
                    let label = self.label(claim.node);
                    let node = self.node_of(claim.text);
                    within(&label, self.editor.set_references(node, role, &names))?;
                    let nodes = within(&label, self.editor.reference_nodes(node, role))?;
                    self.written.extend(nodes.into_iter().zip(targets));
                }
            }
        }
        Ok(())
    }

    /// Name, type, multiplicity, abstract, direction, doc, rows.
    fn box_says(&mut self, claim: Claim, later: &mut Vec<Later>) -> Result<(), Fault> {
        let label = self.label(claim.node);
        let label = label.as_str();
        let node = self.node_of(claim.text);
        let name = self.writer.names.name(claim.node);
        if Some(name) != self.base_text(claim.base, "name") {
            self.renamed.insert(claim.text, name.to_string());
        }
        let now = self.writer.names.sysml(claim.node);
        let was = self.base_sysml(claim).cloned();
        let was = was.as_ref();
        let changed = |key: &str| text(now, key) != text(was, key);
        if now.is_some() && was.is_some() && changed("shortName") {
            let short = text(now, "shortName");
            within(label, self.editor.set_short_name(node, short))?;
        }
        let is_package = text(now, "metaclass") == Some("Package");
        if now.is_none() || was.is_none() || is_package {
            if changed("doc") {
                within(label, self.editor.set_doc(node, text(now, "doc")))?;
            }
            return Ok(());
        }
        let type_now = self.writer.type_of(claim.node);
        let type_was = text(was, "type").map(|typed| {
            let conjugated = if is(was, "isConjugated") { "~" } else { "" };
            format!("{conjugated}{typed}")
        });
        // A junction's type is written with its statement.
        if type_now != type_was && !is_junction(text(now, "metaclass")) {
            let names: Vec<String> = type_now.into_iter().collect();
            within(
                label,
                self.editor.set_references(node, Role::Typing, &names),
            )?;
            self.handle_references(claim.text, "typing");
            // A type a line of feature typing gives is a box: its name is read again in the text.
            let typing = self.header_to(claim.node, &["FeatureTyping"]);
            let typing = typing.first().filter(|_| text(now, "type").is_none());
            if let Some(&to) = typing {
                let names = sure(self.editor.reference_nodes(node, Role::Typing))?;
                self.written
                    .extend(names.into_iter().map(|name| (name, Wanted::Box(to))));
            }
        }
        if changed("multiplicity") {
            let many = text(now, "multiplicity");
            within(label, self.editor.set_multiplicity(node, many))?;
        }
        if is(now, "isAbstract") != is(was, "isAbstract") {
            let is_abstract = is(now, "isAbstract");
            within(label, self.editor.set_abstract(node, is_abstract))?;
        }
        if changed("direction") {
            let direction = text(now, "direction");
            within(label, self.editor.set_direction(node, direction))?;
        }
        if changed("doc") {
            within(label, self.editor.set_doc(node, text(now, "doc")))?;
        }
        self.edit_behaviour_parts(claim, now, was)?;
        later.push(Later::Rows(claim, "attributes", "AttributeUsage"));
        later.push(Later::Rows(claim, "ports", "PortUsage"));
        later.push(Later::Requirement(claim));
        Ok(())
    }

    /// What a definition specializes, a usage subsets or redefines.
    fn header_says(&mut self, claim: Claim, later: &mut Vec<Later>) {
        let document = Rc::clone(&self.document);
        for (role, metaclasses, roles) in HEADERS {
            let mut was: Vec<String> = Vec::new();
            for line in list(Some(&self.base.diagram), "relationships") {
                let metaclass = text(line.get("sysml"), "metaclass");
                if text(Some(line), "from") == self.base_text(claim.base, "id")
                    && metaclass.is_some_and(|m| metaclasses.contains(&m))
                {
                    let to = text(Some(line), "to").unwrap_or_default();
                    let now = self.claim_of.get(to);
                    was.push(now.map_or_else(|| format!("gone:{to}"), usize::to_string));
                }
            }
            let mut wanted = self.header_to(claim.node, metaclasses);
            let mut now: Vec<String> = wanted.iter().map(usize::to_string).collect();
            was.sort();
            now.sort();
            if was == now {
                continue;
            }
            // What each name is written for: an element of the text, a box, or nothing the text has.
            let (mut names, mut targets) = (Vec::new(), Vec::new());
            for reference in &document.element(claim.text).references {
                if !roles.contains(&reference.role) {
                    continue;
                }
                self.handled.insert(reference.node);
                let resolved = document.resolve_to(reference, &|one| self.is_box(one));
                let resolved = resolved.or_else(|| document.resolve(reference));
                if let Some(to) = resolved.and_then(|one| self.box_now(one)) {
                    let at = wanted.iter().position(|one| Some(*one) == to);
                    let Some(at) = at else {
                        continue;
                    };
                    wanted.remove(at);
                }
                names.push(self.renamed_text(reference));
                targets.push(Wanted::Text(resolved));
            }
            let scope = self.writer.names.parent(claim.node);
            for to in wanted {
                let name = self.writer.names.reference(scope, Some(claim.node), to);
                names.push(name);
                targets.push(Wanted::Box(to));
            }
            later.push(Later::Header {
                claim,
                role,
                names,
                targets,
            });
        }
    }

    // ---- 3. Boxes moved and new, in the order of the tree: each in its owner, at its end.

    fn boxes_stand(&mut self) -> Result<(), Fault> {
        let top = self.document.elements.iter().copied();
        self.layout = top
            .filter(|id| crate::sysml_text::reading::is_layout_package(&self.document, *id))
            .map(|id| self.node_of(id))
            .next();
        let bases: HashMap<usize, Claim> = self.claims.iter().map(|one| (one.node, *one)).collect();
        for &node in &self.writer.names.tree.order {
            let parent = self.writer.names.parent(node);
            let owner = self.handle(parent);
            if let Some(claim) = bases.get(&node) {
                let target = self.node_of(claim.text);
                self.handles.insert(node, target);
                let around = self.base_text(claim.base, "inside");
                let around = around.and_then(|id| self.claim_of.get(id).copied());
                if around != parent {
                    let place = self.place_in(parent);
                    let label = self.label(node);
                    within(&label, self.editor.move_member(target, owner, place))?;
                }
                continue;
            }
            if self.is_implied(node) {
                continue;
            }
            let said = self.writer.describe(node, None);
            let said = self.writer.as_end(parent, node, said).join("\n");
            // A new pin goes after the parameters of its action's text.
            let place = match self.pin_place(node, owner)? {
                Some(place) => place,
                None => self.place_in(parent),
            };
            let label = self.label(node);
            let added = within(&label, self.editor.add_member(owner, &said, place))?;
            self.handles.insert(node, added);
            self.note_header(node, added)?;
        }
        Ok(())
    }

    /// `noteHeader`: the names a new box's header gives to boxes: each read again in the text.
    fn note_header(&mut self, node: usize, added: NodeId) -> Result<(), Fault> {
        if !self.is_declared(node) {
            return Ok(());
        }
        let mut typing = self.header_to(node, &["FeatureTyping"]);
        typing.truncate(1);
        if text(self.writer.names.sysml(node), "type").is_some() {
            typing.clear();
        }
        let headers = HEADERS.map(|(role, metaclasses, _)| (role, metaclasses));
        let headers = headers.map(|(role, all)| (role, self.header_to(node, all)));
        for (role, to) in [(Role::Typing, typing)].into_iter().chain(headers) {
            if to.is_empty() {
                continue;
            }
            match self.editor.reference_nodes(added, role) {
                Ok(names) => {
                    let to = to.into_iter().map(Wanted::Box);
                    self.written.extend(names.into_iter().zip(to));
                }
                // Written as something with no header of names (an end, a step of behaviour).
                Err(Stop::Edit(_)) => {}
                Err(Stop::Unported(why)) => return Err(Fault::Unported(why.into())),
            }
        }
        Ok(())
    }

    // ---- 5. Boxes of the text that are gone, with what is in them (what moved out of them has moved).

    fn gone_boxes(&mut self) -> Result<(), Fault> {
        let taken: HashSet<ElementId> = self.claims.iter().map(|claim| claim.text).collect();
        let document = Rc::clone(&self.document);
        for (_, element) in self.base_at.clone() {
            let around = |id: &ElementId| document.element(*id).owner;
            let mut owners = std::iter::successors(around(&element), around);
            let in_gone = owners.any(|owner| self.is_box(owner) && !taken.contains(&owner));
            if !taken.contains(&element) && !in_gone {
                self.remove("A deleted box", element)?;
            }
        }
        Ok(())
    }

    // ---- 6. The names that point to a renamed element.

    fn follow_renames(&mut self) -> Result<(), Fault> {
        if self.renamed.is_empty() {
            return Ok(());
        }
        let document = Rc::clone(&self.document);
        for reference in document.all.iter().flat_map(|element| &element.references) {
            if self.handled.contains(&reference.node) {
                continue;
            }
            for (index, name) in self.renames_in(reference) {
                let edit = self
                    .editor
                    .rename_in_reference(reference.node, index, &name);
                unless_gone(edit)?;
            }
        }
        for (element, name) in self.renamed.clone() {
            let node = self.node_of(element);
            within(&format!("\"{name}\""), self.editor.rename(node, &name))?;
        }
        Ok(())
    }

    // ---- 7. The package at the end: anew where boxes moved, or where it names a box that was renamed or moved.

    fn drawing(&mut self, drawing: &str, said: Option<&str>) -> Result<(), Fault> {
        let existing = match self.layout {
            None => None,
            Some(layout) => {
                let (start, end) = sure(self.editor.span(layout))?;
                Some(self.editor.print()[start..end].to_string())
            }
        };
        let read;
        let said = match said {
            Some(said) => Some(said),
            // What the text's own package said, as the text reads.
            None => {
                let title = self.base.of_text.title.as_deref();
                read = sysml_layout::layout_read(&self.base.diagram, &self.base.places, title)?;
                read.as_deref()
            }
        };
        let now = sysml_layout::by_identity(self.writer.diagram, self.writer.names.tree);
        if said == Some(&now) && (existing.is_none() || !self.is_box_renamed()) {
            return Ok(());
        }
        if existing.as_deref() == Some(drawing) {
            return Ok(());
        }
        let what = "The layout";
        // `writeSysmlDrawing`: in place of the one there, or at the end.
        let members = within(what, self.editor.members(None))?;
        let at = members.iter().position(|one| Some(*one) == self.layout);
        let next = at.and_then(|at| members.get(at + 1).copied());
        if let Some(layout) = self.layout.filter(|_| at.is_some()) {
            within(what, self.editor.remove_member(layout))?;
        }
        let place = Place {
            before: next,
            indent_as: None,
        };
        within(what, self.editor.add_member(None, drawing, place))?;
        Ok(())
    }

    /// Whether a box was renamed or moved, by its names from the top as the diagram and as the text's reading nest
    /// it: a box of no name has its keyword in both.
    fn is_box_renamed(&self) -> bool {
        let diagram = Some(&self.base.diagram);
        let mut frames: HashMap<&str, (&str, Option<&str>)> = HashMap::new();
        let elements = list(diagram, "elements");
        for element in elements {
            let of = |key| text(Some(element), key);
            let id = of("id").unwrap_or_default();
            frames.insert(id, (of("name").unwrap_or_default(), of("inside")));
        }
        // The frames of the diagram, each around its members.
        for key in ["boundary", "enclosing"] {
            let Some(frame) = self.base.diagram.get(key) else {
                continue;
            };
            let id = text(Some(frame), "id").unwrap_or_default();
            for member in list(Some(frame), "members")
                .iter()
                .filter_map(Value::as_str)
            {
                if let Some((_, around)) = frames.get_mut(member) {
                    around.get_or_insert(id);
                }
            }
            let name = text(Some(frame), "name").unwrap_or_default();
            let around = self.base.diagram.get("enclosing");
            let around = around.filter(|_| key == "boundary");
            frames.insert(id, (name, text(around, "id")));
        }
        self.claims.iter().any(|claim| {
            let mut path: Vec<&str> = Vec::new();
            let mut at = self.base_text(claim.base, "id");
            while let Some((name, around)) = at.and_then(|id| frames.get(id)) {
                path.insert(0, name);
                at = *around;
            }
            path.join("::") != self.path_name(claim.node)
        })
    }
}
