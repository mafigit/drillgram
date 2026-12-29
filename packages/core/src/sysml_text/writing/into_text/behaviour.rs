//! Behaviour written into an imported text (`editBehaviourParts`, `editBehaviourLines` of `exportBehaviour.ts`,
//! SysML 6/10): a box's parameters, a state's actions, what a send and an accept say, each in its place; and the
//! successions and transitions, each compared with the statement the import read it from: one still there stays, one
//! that changed is written anew where it stood, one gone is taken out, a new one goes to the end of its owner, or
//! right after the member it follows without naming it.

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::Value;

use super::rows::{before, same};
use super::{Claim, IntoText, sure, unless_gone, within};
use crate::scene::frames::sysml_keyword;
use crate::session::Fault;
use crate::sysml::{is_basic_name, sysml_name};
use crate::sysml_data::{is_behaviour_line, is_pin, is_state};
use crate::sysml_text::cst::NodeId;
use crate::sysml_text::document::{Element, ElementId};
use crate::sysml_text::reading::statements::{is_bare_entry, state_action};
use crate::sysml_text::writing::Owner;
use crate::sysml_text::writing::behaviour::{STATE_ACTIONS, is_else, parameter};
use crate::sysml_text::writing::editor::{ActionPart, Place, Role};
use crate::sysml_text::writing::words::{is, list, text};

/// `isParameterText`: a directed item or attribute.
fn is_parameter(element: &Element) -> bool {
    matches!(element.metaclass, "ItemUsage" | "AttributeUsage")
        && element.modifiers.direction.is_some()
}

/// `declaredName`: the name a statement is declared with, as written: `toOn`, `<t1> toOn`.
fn declared_name(element: &Element) -> Option<String> {
    let short = element.short_name.as_deref();
    let short = short.map(|short| format!("<{}>", sysml_name(short)));
    let name = element.name.as_deref().map(sysml_name);
    let said: Vec<String> = short.into_iter().chain(name).collect();
    (!said.is_empty()).then(|| said.join(" "))
}

/// `isTargetStatement`: one that follows the member before it: no `first`, no name (`then b;`, `if g then b;`).
fn is_target_statement(element: &Element) -> bool {
    let count = |role: &str| element.references.iter().filter(|r| r.role == role).count();
    count("source") == 0 && count("end") < 2 && element.name.is_none()
}

/// A line of the text whose own statement no longer says a line of the diagram.
struct Stale {
    /// Its place among the lines the import reads.
    base: usize,
    from: Option<usize>,
    to: Option<usize>,
    element: ElementId,
    is_header: bool,
}

/// Which end of a line a name is for.
#[derive(Clone, Copy)]
enum End {
    From,
    To,
}

impl IntoText<'_> {
    /// The parts of behaviour of a box of the text, edited in place.
    pub(super) fn edit_behaviour_parts(
        &mut self,
        claim: Claim,
        now: Option<&Value>,
        was: Option<&Value>,
    ) -> Result<(), Fault> {
        let document = Rc::clone(&self.document);
        let label = self.label(claim.node);
        let label = label.as_str();
        let node = self.node_of(claim.text);
        let members = &document.element(claim.text).members;
        let changed = |key: &str| text(now, key) != text(was, key);
        if is(now, "isParallel") != is(was, "isParallel") {
            let is_parallel = is(now, "isParallel");
            within(label, self.editor.set_parallel(node, is_parallel))?;
        }
        // What a send or an accept says, each part in its place; one with nothing to say as a fresh text says it.
        for (key, part) in [
            ("payload", ActionPart::Payload),
            ("via", ActionPart::Via),
            ("receiver", ActionPart::To),
        ] {
            if !changed(key) {
                continue;
            }
            let nothing = match text(now, "metaclass") {
                Some("SendActionUsage") => "()",
                _ => "when true",
            };
            let said = text(now, key).or((key == "payload").then_some(nothing));
            within(label, self.editor.set_action_part(node, part, said))?;
        }
        if changed("performs") {
            within(
                label,
                self.editor.set_performed(node, text(now, "performs")),
            )?;
        }
        // A state's entry, do and exit: written anew where they were, or before the first member that is no doc.
        let first = members
            .iter()
            .copied()
            .find(|id| document.element(*id).metaclass != "Documentation");
        for which in STATE_ACTIONS.into_iter().filter(|which| changed(which)) {
            let old = members.iter().copied().find(|id| {
                document.element(*id).membership.as_deref() == Some(which)
                    && !is_bare_entry(&document, *id)
                    && state_action(&document, *id).is_some()
            });
            let place = before(old.or(first).map(|id| self.node_of(id)));
            if let Some(action) = text(now, which) {
                let said = format!("{which} {action};");
                within(label, self.editor.add_member(Some(node), &said, place))?;
            }
            if let Some(old) = old {
                self.remove(label, old)?;
            }
        }
        self.edit_parameters(claim, list(now, "parameters"), list(was, "parameters"))
    }

    /// Parameters: by their order when as many as before, else by their names; new ones after the last.
    fn edit_parameters(
        &mut self,
        claim: Claim,
        rows: &[Value],
        was: &[Value],
    ) -> Result<(), Fault> {
        let is_same = |(now, was)| same(Some(now), Some(was));
        if rows.len() == was.len() && rows.iter().zip(was).all(is_same) {
            return Ok(());
        }
        let document = Rc::clone(&self.document);
        let label = self.label(claim.node);
        let members = &document.element(claim.text).members;
        let texts: Vec<ElementId> = (members.iter().copied())
            .filter(|id| is_parameter(document.element(*id)) && !self.is_box(*id))
            .collect();
        if rows.len() == was.len() && texts.len() == was.len() {
            for (at, row) in rows.iter().enumerate() {
                self.edit_parameter(&label, texts[at], row, &was[at])?;
            }
            return Ok(());
        }
        let name = |row: &Value| text(Some(row), "name").map(str::to_string);
        let mut left: Vec<usize> = (0..texts.len()).collect();
        let (mut kept, mut fresh) = (HashSet::new(), Vec::new());
        for row in rows {
            let mut found = left.iter().copied();
            let found = found.find(|at| was.get(*at).is_some_and(|old| name(old) == name(row)));
            let Some(at) = found else {
                fresh.push(row);
                continue;
            };
            left.retain(|one| *one != at);
            kept.insert(texts[at]);
            self.edit_parameter(&label, texts[at], row, &was[at])?;
        }
        for at in left {
            self.remove(&label, texts[at])?;
        }
        let last = texts.iter().rev().find(|id| kept.contains(id));
        let next = match last.and_then(|last| members.iter().position(|id| id == last)) {
            None => members.iter().find(|id| {
                document.element(**id).metaclass != "Documentation" && !texts.contains(id)
            }),
            Some(at) => {
                let mut rest = members[at + 1..].iter();
                rest.find(|id| !texts.contains(id) || kept.contains(id))
            }
        };
        let place = before(next.map(|id| self.node_of(*id)));
        let owner = Some(self.node_of(claim.text));
        for row in fresh {
            let said = parameter(row).join("\n");
            within(&label, self.editor.add_member(owner, &said, place))?;
        }
        Ok(())
    }

    fn edit_parameter(
        &mut self,
        label: &str,
        element: ElementId,
        row: &Value,
        old: &Value,
    ) -> Result<(), Fault> {
        let node = self.node_of(element);
        let (now, was) = (Some(row), Some(old));
        let changed = |key: &str| text(now, key) != text(was, key);
        if changed("name") {
            let name = text(now, "name").unwrap_or_default();
            self.renamed.insert(element, name.to_string());
        }
        if changed("type") {
            let names: Vec<String> = text(now, "type").map(str::to_string).into_iter().collect();
            within(
                label,
                self.editor.set_references(node, Role::Typing, &names),
            )?;
        }
        if changed("multiplicity") {
            let many = text(now, "multiplicity");
            within(label, self.editor.set_multiplicity(node, many))?;
        }
        if changed("direction") {
            let direction = text(now, "direction").or(Some("in"));
            within(label, self.editor.set_direction(node, direction))?;
        }
        Ok(())
    }

    /// `isImpliedNode`: whether a box stands for no element of the text, and is never added to it: a done, a start
    /// of no element in an owner of the text.
    pub(super) fn is_implied(&self, node: usize) -> bool {
        let names = &self.writer.names;
        match names.metaclass(node) {
            Some("DoneNode") => true,
            Some("StartNode") => {
                crate::sysml_layout::origin_of(names.sysml(node)).is_none()
                    && names.parent(node).is_some_and(|parent| {
                        self.handles.contains_key(&parent) && self.text_of.contains_key(&parent)
                    })
            }
            _ => false,
        }
    }

    /// `pinPlace`: where a new pin goes in the text of its action: right after the parameters there, or before the
    /// first member that is no doc where it has none; none for a box that is no pin, or an owner of no text.
    pub(super) fn pin_place(
        &self,
        node: usize,
        handle: Option<NodeId>,
    ) -> Result<Option<Place>, Fault> {
        let names = &self.writer.names;
        let owner = names.parent(node).and_then(|at| self.text_of.get(&at));
        let (Some(owner), Some(handle)) = (owner, handle) else {
            return Ok(None);
        };
        if !is_pin(names.sysml(node)) {
            return Ok(None);
        }
        let mut there = HashSet::new();
        for member in sure(self.editor.members(Some(handle)))? {
            there.insert(sure(self.editor.span(member))?.0);
        }
        let mut members = Vec::new();
        for member in &self.document.element(*owner).members {
            // A member that went from the owner (moved out) is no place.
            if there.contains(&sure(self.editor.span(self.node_of(*member)))?.0) {
                members.push(*member);
            }
        }
        let of = |id: &ElementId| self.document.element(*id);
        let next = match members.iter().rposition(|id| is_parameter(of(id))) {
            Some(last) => members.get(last + 1),
            None => (members.iter()).find(|id| of(id).metaclass != "Documentation"),
        };
        Ok(Some(before(next.map(|id| self.node_of(*id)))))
    }

    /// How a new statement names a box: as the tree names it, but a box whose element has no name in the text
    /// (`accept go;`) is given one there first; one in another owner than the statement's is refused in words, as no
    /// name written here would find it.
    fn naming(
        &mut self,
        owner: Owner,
        node: usize,
        end: End,
        line: usize,
        given: &mut HashSet<usize>,
    ) -> Result<String, Fault> {
        let names = &self.writer.names;
        let metaclass = names.metaclass(node);
        // A box renamed in the app is named in the text by that name (the renames are written later).
        let is_keyword_named = metaclass
            .and_then(sysml_keyword)
            .is_some_and(|keyword| keyword == names.name(node));
        let is_end = matches!(metaclass, Some("StartNode" | "DoneNode"));
        let element = self.text_of.get(&node).copied();
        let nameless = element.filter(|id| self.document.element(*id).effective_name().is_none());
        let is_here = names.parent(node) == owner;
        let nameless = nameless.filter(|_| is_keyword_named && !is_end);
        let Some(element) = nameless.filter(|_| !(given.contains(&node) && is_here)) else {
            return Ok(self.writer.step_in(owner, node));
        };
        let kind = match self.writer.lines[line].metaclass() {
            Some("Transition") => "transition",
            _ => "succession",
        };
        let end = match end {
            End::From => "from",
            End::To => "to",
        };
        let name = names.name(node);
        let what = format!("The {kind} {end} \"{name}\"");
        if !is_here {
            let called = |at: Owner| at.map_or("the top of the text", |at| names.name(at));
            let (stands, here) = (called(names.parent(node)), called(owner));
            return Err(Fault::Refused(format!(
                "{what} could not be written into its SysML v2 text: \"{name}\" has no name there and stands in \"{stands}\", not in \"{here}\", where the {kind} is written"
            )));
        }
        // Not a name of the text's owner either (a member that is no box: an attribute, a kept statement).
        let document = Rc::clone(&self.document);
        let around = document.element(element).owner;
        let members = around.map_or(&[][..], |owner| &document.element(owner).members);
        let called = members
            .iter()
            .filter_map(|id| document.element(*id).called_name());
        let taken: HashSet<&str> = called.collect();
        let is_taken = |name: &str| taken.contains(name);
        let name = self.writer.names.give_name(node, &is_taken);
        within(&what, self.editor.rename(self.node_of(element), &name))?;
        given.insert(node);
        Ok(self.writer.step_in(owner, node))
    }

    /// The box of the diagram a box the import read is: its claim, or the start or done of the same owner.
    fn mapped(&self, id: &str) -> Option<usize> {
        if let Some(node) = self.claim_of.get(id) {
            return Some(*node);
        }
        let mut elements = list(Some(&self.base.diagram), "elements").iter();
        let element = elements.find(|one| text(Some(one), "id") == Some(id))?;
        let metaclass = text(element.get("sysml"), "metaclass");
        let around = text(Some(element), "inside")?;
        if !matches!(metaclass, Some("StartNode" | "DoneNode")) {
            return None;
        }
        let names = &self.writer.names;
        let mut children = names.tree.children[*self.claim_of.get(around)?].iter();
        let found = children.find(|child| {
            names.metaclass(**child) == metaclass
                && crate::sysml_layout::origin_of(names.sysml(**child)).is_none()
        });
        found.copied()
    }

    /// The successions and transitions, written where the lines changed.
    pub(super) fn behaviour_lines(&mut self) -> Result<(), Fault> {
        let document = Rc::clone(&self.document);
        let is_behaviour = |at: &usize| is_behaviour_line(self.writer.lines[*at].metaclass());
        let mut left: Vec<usize> = (0..self.writer.lines.len()).filter(is_behaviour).collect();
        let mut stale: Vec<Stale> = Vec::new();
        let base = list(Some(&self.base.diagram), "relationships").to_vec();
        for (at, line) in base.iter().enumerate() {
            let sysml = line.get("sysml");
            let statement = self.base.of_text.statements[at];
            let is_behaviour = is_behaviour_line(text(sysml, "metaclass"));
            let Some((element, is_header)) = statement.filter(|_| is_behaviour) else {
                continue;
            };
            let end = |key: &str| self.mapped(text(Some(line), key)?);
            let (from, to) = (end("from"), end("to"));
            let same = left.iter().position(|one| {
                let one = &self.writer.lines[*one];
                Some(one.from) == from && Some(one.to) == to && same(one.sysml(), sysml)
            });
            if let Some(same) = same {
                left.remove(same);
                continue;
            }
            stale.push(Stale {
                base: at,
                from,
                to,
                element,
                is_header,
            });
        }
        let mut given = HashSet::new();
        for one in stale {
            let element = document.element(one.element);
            let was = base[one.base].get("sysml");
            // A state machine's initial `then Off;` to another state: its name written anew in place.
            let ends: Vec<NodeId> = (element.references.iter())
                .filter(|reference| reference.role == "end")
                .map(|reference| reference.node)
                .collect();
            let is_entry = one.from.is_some_and(|from| self.writer.is_entry(from));
            if let ([end], true) = (&ends[..], is_entry && !one.is_header && element.after_then) {
                let retarget = left.iter().copied().find(|at| {
                    let line = &self.writer.lines[*at];
                    Some(line.from) == one.from && !is_else(line) && same(line.sysml(), was)
                });
                if let Some(retarget) = retarget {
                    let to = self.writer.lines[retarget].to;
                    let owner = self.owner_of(retarget);
                    let name = self.naming(owner, to, End::To, retarget, &mut given)?;
                    let is_plain = is_basic_name(&name);
                    if is_plain && document.tree.node(*end).kind == "QualifiedName" {
                        left.retain(|at| *at != retarget);
                        within("A succession", self.editor.replace_reference(*end, &[name]))?;
                        continue;
                    }
                }
            }
            let instead = left.iter().copied().find(|at| {
                let line = &self.writer.lines[*at];
                Some(line.from) == one.from
                    && Some(line.to) == one.to
                    && line.metaclass() == text(was, "metaclass")
                    && !self.is_entry_line(*at)
            });
            left.retain(|at| Some(*at) != instead);
            let node = element.node;
            if one.is_header {
                // The `then` of a box's own header goes with its box; a box still there loses its `then`, and a
                // line changed is written before it.
                let Some(to) = one.to else {
                    continue;
                };
                let label = self.label(to);
                within(&label, self.editor.set_then(node, false))?;
                if let Some(instead) = instead {
                    self.add_line(instead, Some(node), None, false, &mut given)?;
                }
                continue;
            }
            if let Some(instead) = instead {
                let name = declared_name(element);
                let is_target = is_target_statement(element);
                self.add_line(instead, Some(node), name, is_target, &mut given)?;
            }
            // It may be inside a box already taken out.
            unless_gone(self.editor.remove_member(node))?;
        }
        for line in left {
            self.add_line(line, None, None, false, &mut given)?;
        }
        Ok(())
    }

    /// The owner a line's statement is written in: its source's.
    fn owner_of(&self, line: usize) -> Owner {
        self.writer.names.parent(self.writer.lines[line].from)
    }

    /// `isEntryLine`: a line from a state's start, written right after its `entry;`.
    fn is_entry_line(&self, line: usize) -> bool {
        let line = &self.writer.lines[line];
        self.writer.is_entry(line.from) && !is_else(line)
    }

    /// The members of an owner, and where the one after `target` stands among them; the first for one not there.
    fn after(&self, handle: Option<NodeId>, target: NodeId) -> Result<(Vec<NodeId>, usize), Fault> {
        let members = sure(self.editor.members(handle))?;
        let start = sure(self.editor.span(target))?.0;
        for (at, member) in members.iter().enumerate() {
            if sure(self.editor.span(*member))?.0 == start {
                return Ok((members, at + 1));
            }
        }
        Ok((members, 0))
    }

    /// Where an else succession goes: right after its source and the target successions that follow it.
    fn after_source(&mut self, handle: Option<NodeId>, source: usize) -> Result<Place, Fault> {
        let mut own = self.handles.get(&source).copied();
        let is_start = self.writer.names.metaclass(source) == Some("StartNode");
        // An action's start of no element (`first start then a;`): `first start;` of its own at the end of the
        // action, the else after it.
        if own.is_none() && is_start && !self.writer.in_state(source) && handle.is_some() {
            let added = self
                .editor
                .add_member(handle, "first start;", Place::default());
            let added = within("An else succession", added)?;
            self.handles.insert(source, added);
            own = Some(added);
        }
        let Some(own) = own else {
            let name = self.writer.names.name(source);
            return Err(Fault::Refused(format!(
                "The else succession from \"{name}\" could not be written into its SysML v2 text: \"{name}\" is no element of it"
            )));
        };
        let (members, first) = self.after(handle, own)?;
        let mut at = first;
        let follows = |at: usize| {
            let kind = members.get(at).map(|member| self.editor.kind(*member));
            matches!(kind, Some("TransitionUsage" | "SuccessionAsUsage"))
        };
        while at > 0 && follows(at) {
            at += 1;
        }
        Ok(Place {
            before: members.get(at).copied().filter(|_| at > 0),
            // Indented as the statements before it that follow the source, if there are any.
            indent_as: (at > first).then(|| members[at - 1]),
        })
    }

    /// Writes a line as a statement in its owner: before a member, with the name it had, as a target succession
    /// where it stood as one.
    fn add_line(
        &mut self,
        at: usize,
        stood: Option<NodeId>,
        name: Option<String>,
        is_target: bool,
        given: &mut HashSet<usize>,
    ) -> Result<(), Fault> {
        const SUCCESSION: &str = "A succession";
        let owner = self.owner_of(at);
        let handle = self.handle(owner);
        if owner.is_some() && handle.is_none() {
            return Ok(());
        }
        let (source, target) = (self.writer.lines[at].from, self.writer.lines[at].to);
        let is_of_text = crate::sysml_layout::origin_of(self.writer.names.sysml(source)).is_some();
        if self.is_entry_line(at) {
            let own = self.handles.get(&source).copied();
            // After a state's own `entry;`: `then Off;`, right after it.
            if let Some(own) = own.filter(|_| is_of_text) {
                let (members, after) = self.after(handle, own)?;
                let to = self.naming(owner, target, End::To, at, given)?;
                let place = before(members.get(after).copied());
                let said = format!("then {to};");
                within(SUCCESSION, self.editor.add_member(handle, &said, place))?;
                return Ok(());
            }
            // From a state machine's start of no element: right after its entry action and the `then`s that follow
            // it, or after an `entry;` of its own.
            if let (Some(owner_at), false) = (owner, is_of_text) {
                let document = Rc::clone(&self.document);
                let element = self.text_of.get(&owner_at);
                let members = element.map_or(&[][..], |id| &document.element(*id).members);
                let entry = members.iter().copied().find(|id| {
                    document.element(*id).membership.as_deref() == Some("entry")
                        && !is_bare_entry(&document, *id)
                });
                let to = self.naming(owner, target, End::To, at, given)?;
                let said = format!("then {to};");
                let mut place = Place::default();
                match entry {
                    None => {
                        let entry = self.editor.add_member(handle, "entry;", place);
                        within(SUCCESSION, entry)?;
                    }
                    Some(entry) => {
                        let members = within(SUCCESSION, self.editor.members(handle))?;
                        let node = self.node_of(entry);
                        let start = within(SUCCESSION, self.editor.span(node))?.0;
                        let mut after = 0;
                        for (index, member) in members.iter().enumerate() {
                            if within(SUCCESSION, self.editor.span(*member))?.0 == start {
                                after = index + 1;
                                break;
                            }
                        }
                        let kind = |at: usize| members.get(at).map(|one| self.editor.kind(*one));
                        while after > 0 && kind(after) == Some("SuccessionAsUsage") {
                            after += 1;
                        }
                        place = before(members.get(after).copied().filter(|_| after > 0));
                    }
                }
                within(SUCCESSION, self.editor.add_member(handle, &said, place))?;
                return Ok(());
            }
        }
        let is_otherwise = is_else(&self.writer.lines[at]);
        let is_state_else = self.writer.is_state_else(&self.writer.lines[at]);
        let place = if is_otherwise && !is_state_else {
            self.after_source(handle, source)?
        } else if stood.is_some() {
            before(stood)
        } else {
            self.place_in(owner)
        };
        // A target succession only where it reads as one: in an action, not a state (there it is a transition).
        let in_state = is_state(owner.and_then(|owner| self.writer.names.metaclass(owner)));
        let is_transition = self.writer.lines[at].metaclass() == Some("Transition");
        let is_target = is_target && !in_state && name.is_none() && !is_transition;
        // The source is named only where the statement says it.
        let to = self.naming(owner, target, End::To, at, given)?;
        let from = match is_target || (is_otherwise && !is_state_else) {
            true => None,
            false => Some(self.naming(owner, source, End::From, at, given)?),
        };
        let line = &self.writer.lines[at];
        let said = self
            .writer
            .succession_as(line, name.as_deref(), from.as_deref(), &to);
        let what = match is_transition || is_state_else {
            true => "A transition",
            false => SUCCESSION,
        };
        within(what, self.editor.add_member(handle, &said, place))?;
        Ok(())
    }
}
