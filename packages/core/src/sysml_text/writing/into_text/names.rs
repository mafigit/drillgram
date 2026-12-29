//! The names of an edited text that must still find what they found (`exportNames.ts`): a box moved to another
//! owner, a short name changed, a rename that an inherited member of the same name now hides can leave a name of the
//! text pointing at nothing, or at another element. Each name is read again, and one that no longer finds its element
//! is written anew: the shortest name that finds it from there, a qualified one qualified, else from the top; a later
//! step of a chain goes on through the features of the step before, or is cut where no way leads on. Where no name
//! finds an element, as a `perform steer;` it goes by is called the same as one beside it, that one is named.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use super::{IntoText, Wanted, sure, unread};
use crate::session::Fault;
use crate::sysml_text::cst::NodeId;
use crate::sysml_text::document::{Document, ElementId, Reference};
use crate::sysml_text::errors::TOO_DEEP;
use crate::sysml_text::writing::editor::first_token_offsets;
use crate::sysml_text::writing::names::name_for;

/// How often the names are read again after some were written anew: one written anew changes what a box inherits, and
/// so what others find. The last ones name from the top of the text, where nothing inherited is asked for.
const ROUNDS: usize = 6;
const ROUNDS_FROM_TOP: usize = 3;

/// `SYSML_KEYWORD_NAMED`: what the text may write without a name.
const KEYWORD_NAMED: [&str; 7] = [
    "PerformActionUsage",
    "SendActionUsage",
    "AcceptActionUsage",
    "ForkNode",
    "JoinNode",
    "DecisionNode",
    "MergeNode",
];

/// A name to write anew.
enum Anew {
    Steps(NodeId, usize, Vec<String>, bool),
    Step(NodeId, usize, Vec<String>),
    Length(NodeId, usize),
    Start(NodeId, Vec<String>, bool),
    Rename(NodeId, String),
}

/// The edited text read again, with what stands where in it.
struct After {
    document: Rc<Document>,
    /// Where each node of the editor is now.
    located: Vec<Option<usize>>,
    elements: HashMap<usize, Vec<ElementId>>,
    /// Each a reference by its element and its place there.
    references: HashMap<usize, Vec<(ElementId, usize)>>,
    /// The elements to be named.
    nameless: HashSet<ElementId>,
}

impl After {
    fn of(document: Rc<Document>, located: Vec<Option<usize>>) -> After {
        let firsts = first_token_offsets(&document.tree);
        let mut elements: HashMap<usize, Vec<ElementId>> = HashMap::new();
        let mut references: HashMap<usize, Vec<(ElementId, usize)>> = HashMap::new();
        for (id, element) in document.all.iter().enumerate() {
            if let Some(at) = firsts[element.node] {
                elements.entry(at).or_default().push(id);
            }
            for (index, reference) in element.references.iter().enumerate() {
                if let Some(at) = firsts[reference.node] {
                    references.entry(at).or_default().push((id, index));
                }
            }
        }
        After {
            document,
            located,
            elements,
            references,
            nameless: HashSet::new(),
        }
    }

    /// `now`: the element that one of the text before, or one an edit added, is now.
    fn now(&self, node: NodeId, kind: &str) -> Option<ElementId> {
        let here = self.elements.get(&self.located[node]?)?.iter().copied();
        let kind_of = |id: ElementId| self.document.tree.node(self.document.element(id).node).kind;
        here.into_iter().find(|id| kind_of(*id) == kind)
    }

    /// The reference written where a node of the editor's is.
    fn reference_at(
        &self,
        node: NodeId,
        kind: &str,
        role: Option<&str>,
    ) -> Option<(ElementId, usize)> {
        let here = self.references.get(&self.located[node]?)?.iter().copied();
        here.into_iter().find(|at| {
            let one = self.reference(*at);
            self.document.tree.node(one.node).kind == kind && role.is_none_or(|r| r == one.role)
        })
    }

    fn reference(&self, (element, index): (ElementId, usize)) -> &Reference {
        &self.document.element(element).references[index]
    }

    /// Whether a name finds an element, itself or by what stands for it there, which is no box of its own.
    fn finds(&self, found: Option<ElementId>, wanted: ElementId) -> bool {
        let is_wanted = |one: ElementId| {
            one == wanted || self.document.element(one).metaclass == "PerformActionUsage"
        };
        let found = found.and_then(|found| self.document.standing_for(found, &is_wanted));
        found == Some(wanted)
    }

    /// `nameOneOf`: has the element of no name of its own named that keeps `wanted` from being found by any name from
    /// where `asking` is written: it or an owner, or one found in its place.
    fn name_one_of(&mut self, wanted: ElementId, asking: ElementId) {
        let document = Rc::clone(&self.document);
        let mut next = Some(wanted);
        while let Some(at) = next {
            let element = document.element(at);
            next = element.owner;
            let found = element.called_name().and_then(|name| {
                let mut members = document.members(element.owner).iter().copied();
                members.find(|one| {
                    let one = document.element(*one);
                    one.called_name() == Some(name) || one.short_name.as_deref() == Some(name)
                })
            });
            if found == Some(at) && (at != asking || element.name.is_some()) {
                continue;
            }
            let is_unnamed = |id: &ElementId| {
                let one = document.element(*id);
                one.name.is_none()
                    && one.short_name.is_none()
                    && KEYWORD_NAMED.contains(&one.metaclass)
            };
            let unnamed = [Some(at), found].into_iter().flatten().find(is_unnamed);
            if let Some(unnamed) = unnamed {
                self.nameless.insert(unnamed);
            }
            return;
        }
    }

    /// `nameOf`: the names of an element's owners and its own, from the top of the text; none that finds it not.
    fn name_from_top(&self, element: ElementId) -> Option<(Vec<String>, bool)> {
        let mut names = Vec::new();
        let mut next = Some(element);
        while let Some(at) = next {
            let at = self.document.element(at);
            names.insert(0, at.called_name()?.to_string());
            next = at.owner;
        }
        (self.document.find(&names) == Some(element)).then_some((names, true))
    }
}

impl IntoText<'_> {
    /// `keepNamesFound`: writes each name anew that no longer finds what it found in the text read, and each name
    /// written that does not find what it was written for.
    pub(super) fn keep_names_found(&mut self) -> Result<(), Fault> {
        for round in (1..=ROUNDS).rev() {
            let Some(document) = sure(self.editor.document())? else {
                // An edit left the text unreadable: nothing is found in it, and the export says so elsewhere.
                return Ok(());
            };
            let after = After::of(document, self.editor.located());
            let edits = self.names_lost(after, round <= ROUNDS_FROM_TOP)?;
            if edits.is_empty() {
                return Ok(());
            }
            for edit in edits {
                let editor = &mut self.editor;
                sure(match edit {
                    Anew::Steps(node, step, names, is_global) => {
                        editor.set_reference_steps(node, step, &names, is_global)
                    }
                    Anew::Step(node, step, names) => editor.set_reference_step(node, step, &names),
                    Anew::Length(node, count) => editor.set_reference_length(node, count),
                    Anew::Start(node, names, is_global) => {
                        editor.set_reference_start(node, &names, is_global)
                    }
                    Anew::Rename(node, name) => editor.rename(node, &name),
                })?;
            }
        }
        Ok(())
    }

    /// The kind an element of the text, or one an edit added, is known by.
    fn kind_of(&self, node: NodeId) -> &'static str {
        match self.document.tree.nodes.get(node) {
            Some(node) => node.kind,
            None => self.editor.kind(node),
        }
    }

    fn names_lost(&self, mut after: After, from_top: bool) -> Result<Vec<Anew>, Fault> {
        let before = &self.document;
        let now = |after: &After, node: NodeId| after.now(node, self.kind_of(node));
        let element_now = |after: &After, id: ElementId| now(after, before.element(id).node);
        let mut edits = Vec::new();
        // A name the export wrote is read against what it was written for alone, though it reads as before.
        let written = self.written.iter();
        let written: Vec<Option<(ElementId, usize)>> = written
            .map(|(name, _)| after.reference_at(*name, self.editor.kind(*name), None))
            .collect();
        let known: HashSet<(ElementId, usize)> = written.iter().flatten().copied().collect();
        for reference in before.all.iter().flat_map(|element| &element.references) {
            let steps = before.steps(reference);
            if steps.first().copied().flatten().is_none() {
                continue;
            }
            let kind = self.kind_of(reference.node);
            let moved = after.reference_at(reference.node, kind, Some(reference.role));
            // A chain written anew with other steps leads where it was meant to.
            let Some(moved) = moved.filter(|moved| {
                !known.contains(moved) && after.reference(*moved).path.len() == reference.path.len()
            }) else {
                continue;
            };
            let moved = after.reference(moved).clone();
            // The first step that no longer finds what it found.
            let found = after.document.steps(&moved);
            let mut lost = None;
            for (step, target) in steps.iter().enumerate() {
                let Some((target, wanted)) =
                    target.and_then(|target| Some((target, element_now(&after, target)?)))
                else {
                    break;
                };
                if !after.finds(found[step], wanted) {
                    lost = Some((step, target, wanted));
                    break;
                }
            }
            let Some((step, target, wanted)) = lost else {
                continue;
            };
            let node = reference.node;
            // A later step: on through the features of the step before, where a way still leads there.
            let from = step.checked_sub(1).and_then(|before| found[before]);
            let way = from.and_then(|from| after.document.feature_path(from, wanted));
            if let Some(way) = way {
                edits.push(Anew::Step(node, step, way));
                continue;
            }
            // No way leads there. Started anew at a feature of another type, the name would be no feature accessible
            // from where it is written, which SysML refuses: it is cut after the last step that still finds its
            // element. A box in a package (a feature of no type) starts anew.
            let owner = after.document.element(wanted).owner;
            let is_accessible = owner.is_none_or(|owner| {
                matches!(
                    after.document.element(owner).metaclass,
                    "Package" | "LibraryPackage"
                )
            });
            if step > 0 && !is_accessible {
                edits.push(Anew::Length(node, step));
                continue;
            }
            let names = &reference.path[step];
            let target = before.element(target);
            let last = names.last().map(String::as_str);
            let is_short = last.is_some()
                && last == target.short_name.as_deref()
                && last != target.called_name();
            let name = if step == 0 && reference.global {
                after.name_from_top(wanted)
            } else {
                let how = (names.len() > 1, is_short, from_top);
                after.document.name_from(&moved, wanted, how)
            };
            match name.filter(|(names, _)| !names.is_empty()) {
                None => after.name_one_of(wanted, moved.owner),
                Some((names, is_global)) => {
                    edits.push(Anew::Steps(node, step, names, is_global));
                }
            }
        }
        for ((name, target), moved) in self.written.iter().zip(written) {
            let target = match *target {
                Wanted::Box(at) => self.handles.get(&at).copied(),
                Wanted::Text(element) => element.map(|element| before.element(element).node),
            };
            let wanted = target.and_then(|target| now(&after, target));
            let (Some(moved), Some(wanted)) = (moved, wanted) else {
                continue;
            };
            let moved = after.reference(moved).clone();
            // In a ring of headers what it finds may depend on what was asked before: it is to find it asked first,
            // too.
            let first = |steps: Vec<Option<ElementId>>| steps.first().copied().flatten();
            let document = Rc::clone(&after.document);
            if after.finds(first(document.steps(&moved)), wanted)
                && after.finds(first(document.apart(|| document.steps(&moved))), wanted)
            {
                continue;
            }
            let is_qualified = moved.path.first().is_some_and(|names| names.len() > 1);
            let found = document.name_from(&moved, wanted, (is_qualified, false, from_top));
            match found.filter(|(names, _)| !names.is_empty()) {
                None => after.name_one_of(wanted, moved.owner),
                Some((names, is_global)) => edits.push(Anew::Start(*name, names, is_global)),
            }
        }
        if !after.nameless.is_empty() {
            let called = after.document.all.iter().flat_map(|one| {
                let names = [one.called_name(), one.short_name.as_deref()];
                names.into_iter().flatten().map(str::to_string)
            });
            let mut taken: HashSet<String> = called.collect();
            for (id, element) in before.all.iter().enumerate() {
                let unnamed = element_now(&after, id);
                let Some(unnamed) = unnamed.filter(|id| after.nameless.contains(id)) else {
                    continue;
                };
                let metaclass = after.document.element(unnamed).metaclass;
                let name = name_for(Some(metaclass), |name| taken.contains(name));
                taken.insert(name.clone());
                edits.push(Anew::Rename(element.node, name));
            }
        }
        if after.document.too_deep() {
            return Err(unread(TOO_DEEP));
        }
        Ok(edits)
    }
}
