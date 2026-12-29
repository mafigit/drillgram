//! The lines an imported text says in statements of their own, edited: dependencies (`edited` of `export.ts`),
//! satisfy, verify, derivation and refinement (`exportRequirements.ts`), objectives, includes and messages
//! (`exportCases.ts`), allocations (`exportAllocation.ts`). A statement whose lines are all still there stays as
//! written, the others go, and the lines new are written in their owners.

use std::collections::HashSet;
use std::rc::Rc;

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use super::rows::{before, same};
use super::{IntoText, within};
use crate::session::Fault;
use crate::sysml_text::document::{ElementId, Reference};
use crate::sysml_text::reading::statements::{allocation, cases, requirements};
use crate::sysml_text::writing::cases::{Message, successions_kept};
use crate::sysml_text::writing::words::text;
use crate::sysml_text::writing::{Line, Owner, Statement};

/// A message as the text says it: between two boxes of the diagram, each by its mark, none for one gone.
struct Read {
    element: ElementId,
    ends: [Option<Option<usize>>; 2],
    text: String,
    events: Option<Value>,
}

/// The events of a message, apart from the messages it follows.
fn events(sysml: Option<&Value>) -> Option<Value> {
    let mut said = sysml?.as_object()?.clone();
    said.shift_remove("follows");
    (!said.is_empty()).then_some(Value::Object(said))
}

impl IntoText<'_> {
    /// The lines that are statements of a kind, by their number.
    pub(super) fn lines_of(&self, kind: Statement) -> Vec<usize> {
        let lines = self.writer.lines.iter().enumerate();
        let is_of =
            |line: &Line| matches!(self.writer.place_of(line), Some((one, _)) if one == kind);
        lines
            .filter(|(_, line)| is_of(line))
            .map(|(at, _)| at)
            .collect()
    }

    pub(super) fn line(&self, at: usize) -> &Line<'_> {
        &self.writer.lines[at]
    }

    /// Lines by the box their statements stand in, in the order the boxes come.
    fn by_owner(&self, lines: &[usize]) -> IndexMap<Owner, Vec<usize>> {
        let mut by_owner: IndexMap<Owner, Vec<usize>> = IndexMap::new();
        for &at in lines {
            let place = self.writer.place_of(self.line(at));
            let owner = place.and_then(|(_, owner)| owner);
            by_owner.entry(owner).or_default().push(at);
        }
        by_owner
    }

    // ---- 4. Dependencies.

    pub(super) fn dependencies(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "A dependency";
        let document = Rc::clone(&self.document);
        let is_plain = |line: &Line| matches!(line.metaclass(), None | Some("Dependency"));
        let lines = 0..self.writer.lines.len();
        let mut left: Vec<usize> = lines.filter(|at| is_plain(self.line(*at))).collect();
        let any: &dyn Fn(&Reference) -> Option<String> = &|_| Some("box".to_string());
        for (id, element) in document.all.iter().enumerate() {
            if element.metaclass != "Dependency"
                || !self.is_read(id)
                || requirements::lines(&document, id, Some("owner"), any).is_some()
            {
                continue;
            }
            let ends = |role: &str| -> Option<Vec<Option<usize>>> {
                let ends = element.references.iter().filter(|one| one.role == role);
                ends.map(|one| self.box_named(one)).collect()
            };
            // A dependency to a name the file does not have is no line: kept text.
            let (Some(clients), Some(suppliers)) = (ends("client"), ends("supplier")) else {
                continue;
            };
            if clients.is_empty() || suppliers.is_empty() {
                continue;
            }
            let pairs = clients
                .iter()
                .flat_map(|from| suppliers.iter().map(move |to| (*from, *to)));
            let find = |(from, to): (Option<usize>, Option<usize>)| {
                left.iter().copied().find(|at| {
                    let line = self.line(*at);
                    Some(line.from) == from
                        && Some(line.to) == to
                        && line.label() == element.name.as_deref()
                })
            };
            let found: Option<Vec<usize>> = pairs.map(find).collect();
            match found {
                Some(found) => left.retain(|at| !found.contains(at)),
                None => self.remove(WHAT, id)?,
            }
        }
        for at in left {
            let said = self.writer.dependency(self.line(at));
            self.add_statement(WHAT, None, &said)?;
        }
        Ok(())
    }

    // ---- Satisfy, verify, derivation and refinement (SysML 5/10).

    pub(super) fn requirement_statements(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "A line of requirements";
        let document = Rc::clone(&self.document);
        let mut left = self.lines_of(Statement::Requirement);
        for (id, element) in document.all.iter().enumerate() {
            if !self.is_read(id) {
                continue;
            }
            let owner = element.owner.and_then(|owner| self.box_now(owner));
            let owner = owner.flatten().map(|at| at.to_string());
            let box_of = |reference: &Reference| self.marked(reference);
            let read = requirements::lines(&document, id, owner.as_deref(), &box_of);
            let Some(read) = read else {
                continue;
            };
            let find = |one: &requirements::RequirementLine| {
                left.iter().copied().find(|at| {
                    let line = self.line(*at);
                    line.from.to_string() == one.from
                        && line.to.to_string() == one.to
                        && line.metaclass() == Some(one.metaclass)
                        && line.label() == one.label.as_deref()
                        && line.text("multiplicity") == one.multiplicity.as_deref()
                })
            };
            let found: Option<Vec<usize>> = read.iter().map(find).collect();
            match found {
                Some(found) => left.retain(|at| !found.contains(at)),
                None => self.remove(WHAT, id)?,
            }
        }
        for (owner, here) in self.by_owner(&left) {
            let lines = here.iter().map(|at| &self.writer.lines[*at]);
            for said in self.writer.requirements(owner, lines) {
                self.add_statement(WHAT, owner, &said)?;
            }
        }
        Ok(())
    }

    // ---- Objectives, includes and messages (SysML 7/10).

    pub(super) fn case_statements(&mut self) -> Result<(), Fault> {
        self.objectives()?;
        self.includes()?;
        self.messages()
    }

    /// Objectives: written anew where one changed.
    fn objectives(&mut self) -> Result<(), Fault> {
        let document = Rc::clone(&self.document);
        for (id, element) in document.all.iter().enumerate() {
            let Some(at) = self
                .box_now(id)
                .flatten()
                .filter(|_| cases::is_case(element))
            else {
                continue;
            };
            let read = element
                .members
                .iter()
                .enumerate()
                .find_map(|(place, member)| {
                    let box_of = |reference: &Reference| self.marked(reference);
                    let (doc, verifies) = cases::objective(&document, *member, id, &box_of)?;
                    let mut said = Map::new();
                    cases::objective_rows(&document, *member, &mut said);
                    said.insert("doc".into(), json!(doc));
                    said.insert("verifies".into(), json!(verifies));
                    Some((place, Value::Object(said)))
                });
            let sysml = self.writer.names.sysml(at);
            let verifies: Vec<String> = match self.writer.is_verification(at) {
                false => Vec::new(),
                true => (self.writer.lines_from(at))
                    .filter(|line| line.metaclass() == Some("Verify"))
                    .map(|line| line.to.to_string())
                    .collect(),
            };
            let part = |key: &str| sysml.and_then(|sysml| sysml.get(key));
            let rows = ["stakeholders", "concerns", "frames"];
            let was = read.as_ref().map(|(_, said)| said);
            let is_same = |key: &str| same(part(key), was.and_then(|was| was.get(key)));
            let was_verifies = was.map_or(json!([]), |was| was["verifies"].clone());
            if text(sysml, "objective") == was.and_then(|was| was["doc"].as_str())
                && rows.into_iter().all(is_same)
                && was_verifies == json!(verifies)
            {
                continue;
            }
            let said = self.writer.objective(at);
            let label = self.label(at);
            let owner = Some(self.node_of(id));
            let members = &element.members;
            let Some((place, _)) = read else {
                let is_objective = |id: &ElementId| {
                    document.element(*id).membership.as_deref() == Some("objective")
                };
                if members.iter().any(is_objective) {
                    return Err(Fault::Refused(format!(
                        "{label} could not be written into its SysML v2 text: its objective says more than a doc \
                         and verifies, and is kept as written"
                    )));
                }
                let Some(said) = said else {
                    return Err(Fault::Unported(
                        "a case of stakeholders and no objective".into(),
                    ));
                };
                // After its subject and its doc, before the rest.
                let next = members.iter().find(|id| {
                    let member = document.element(**id);
                    member.metaclass != "Documentation"
                        && member.membership.as_deref() != Some("subject")
                });
                let place = before(next.map(|id| self.node_of(*id)));
                within(&label, self.editor.add_member(owner, &said, place))?;
                continue;
            };
            self.remove(&label, members[place])?;
            if let Some(said) = said {
                let next = members.get(place + 1).map(|id| self.node_of(*id));
                within(&label, self.editor.add_member(owner, &said, before(next)))?;
            }
        }
        Ok(())
    }

    fn includes(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "An include";
        let document = Rc::clone(&self.document);
        let lines = 0..self.writer.lines.len();
        let mut left: Vec<usize> = lines
            .filter(|at| self.line(*at).metaclass() == Some("Include"))
            .collect();
        for (id, element) in document.all.iter().enumerate() {
            let owner = element.owner.and_then(|owner| self.box_now(owner));
            let Some(from) = owner.flatten() else {
                continue;
            };
            let box_of = |reference: &Reference| self.marked(reference);
            let Some((to, label)) = cases::include(&document, id, &box_of) else {
                continue;
            };
            let found = left.iter().position(|at| {
                let line = self.line(*at);
                line.from == from && line.to.to_string() == to && line.label() == label.as_deref()
            });
            match found {
                Some(found) => {
                    left.remove(found);
                }
                None => self.remove(WHAT, id)?,
            }
        }
        for at in left {
            let line = self.line(at);
            let owner = line.from;
            let said = self.writer.include(owner, line);
            self.add_statement(WHAT, Some(owner), &said)?;
        }
        Ok(())
    }

    /// Messages: the same as far as they are the same and in order (the order their successions give, as the import
    /// reads it); the rest anew after them. A succession between them stays where the order drawn keeps it, goes
    /// where it does not, and is written where the order drawn has a new one.
    fn messages(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "A message";
        const SUCCESSION: &str = "A succession";
        let document = Rc::clone(&self.document);
        // What the text says, by the box it stands in now, with the element that box is.
        let mut read: IndexMap<Owner, (Option<ElementId>, Vec<cases::Message>)> = IndexMap::new();
        let mut successions: Vec<(ElementId, (ElementId, ElementId))> = Vec::new();
        let is_box = |one: ElementId| self.is_box(one);
        let here = (0..document.all.len()).filter(|id| self.is_read(*id));
        let here: Vec<ElementId> = here.collect();
        // One after the other, as the reference asks: what a name in a ring of headers finds may depend on what was
        // asked before.
        for &id in &here {
            if let Some(succession) = cases::succession(&document, id, &is_box) {
                successions.push((id, succession));
            }
        }
        for id in here {
            let element = document.element(id);
            let Some(message) = cases::message(&document, id, &is_box) else {
                continue;
            };
            let owner = match element.owner {
                None => None,
                Some(owner) => match self.box_now(owner).flatten() {
                    None => continue,
                    now => now,
                },
            };
            let here = read.entry(owner).or_default();
            here.0 = element.owner;
            here.1.push(message);
        }
        let mut owners: Vec<Owner> = read.keys().copied().collect();
        let now = self.writer.messages.iter().map(|(owner, _)| *owner);
        owners.extend(now.filter(|owner| !read.contains_key(owner)));
        for owner in owners {
            // Where nothing was read, what stands at the top of the text is asked, as the reference does.
            let (around, written) = read.shift_remove(&owner).unwrap_or_default();
            let of_owner = |(id, _): &&(ElementId, _)| document.element(*id).owner == around;
            let statements: Vec<_> = successions.iter().filter(of_owner).copied().collect();
            let pairs: Vec<_> = statements.iter().map(|(_, pair)| *pair).collect();
            let was = cases::in_order(&document, &written, &pairs);
            let was: Vec<Read> = was.into_iter().map(|one| self.read(one)).collect();
            let wanted = self.writer.messages_in(owner);
            let kept = successions_kept(&wanted);
            let is_same = |(was, message): &(&Read, &Message)| {
                was.ends == [message.from, message.to].map(|end| Some(Some(end)))
                    && was.text == message.text
                    && same(was.events.as_ref(), events(message.sysml).as_ref())
            };
            let held = was.iter().zip(&wanted).take_while(is_same).count();
            let takes_then = self.writer.takes_then(owner);
            let anew = |then: bool| -> Vec<String> {
                let rest = wanted[held..].iter().enumerate();
                rest.map(|(at, message)| {
                    let then = (then || at > 0) && takes_then;
                    self.writer.message(owner, message, then)
                })
                .collect()
            };
            let (first, after) = (anew(false), anew(true));
            let says = |at: usize, (first, then): (ElementId, ElementId)| {
                let name = |id: ElementId| document.element(id).name.as_deref();
                Some(kept[at].first.as_str()) == name(first)
                    && Some(kept[at].then.as_str()) == name(then)
            };
            let mut new: Vec<usize> = (0..kept.len()).collect();
            for (id, pair) in &statements {
                match new.iter().position(|at| says(*at, *pair)) {
                    Some(still) => {
                        new.remove(still);
                    }
                    None => self.remove(SUCCESSION, *id)?,
                }
            }
            let gone: HashSet<ElementId> = was[held..].iter().map(|one| one.element).collect();
            for one in &was[held..] {
                self.remove(WHAT, one.element)?;
            }
            // `then` after a message only: the last message kept, where it is the last member that stays.
            let stays = |id: &&ElementId| {
                let is_gone = |(one, pair): &(ElementId, _)| {
                    one == *id && !(0..kept.len()).any(|at| says(at, *pair))
                };
                !gone.contains(id) && !statements.iter().any(is_gone)
            };
            let members = around.map_or(&[][..], |around| &document.element(around).members);
            let last = members.iter().rev().find(stays).copied();
            let is_after = held > 0 && last == Some(was[held - 1].element);
            for said in if is_after { after } else { first } {
                self.add_statement(WHAT, owner, &said)?;
            }
            for at in new {
                self.add_statement(SUCCESSION, owner, &kept[at].text)?;
            }
        }
        Ok(())
    }

    fn read(&self, message: cases::Message) -> Read {
        let ends = [message.from, message.to].map(|end| self.box_now(end));
        let mut said = Map::new();
        if message.by_events {
            said.insert("byEvents".into(), json!(true));
        }
        for (key, event) in [
            ("fromEvent", message.from_event),
            ("toEvent", message.to_event),
        ] {
            if let Some(event) = event {
                said.insert(key.into(), event.into());
            }
        }
        Read {
            element: message.element,
            ends,
            text: message.text,
            events: (!said.is_empty()).then_some(Value::Object(said)),
        }
    }

    // ---- Allocations (SysML 8/10).

    pub(super) fn allocations(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "An allocation";
        let document = Rc::clone(&self.document);
        let mut left = self.lines_of(Statement::Allocation);
        for (id, element) in document.all.iter().enumerate() {
            // Those the import read: at the top of the file or in a box; nested ones by their statement.
            let is_allocation = matches!(
                element.metaclass,
                "AllocationUsage" | "AllocationDefinition"
            );
            if !is_allocation || !self.is_read(id) {
                continue;
            }
            let mut visits = vec![id];
            while let Some(id) = visits.pop() {
                let id_of = |one: ElementId| self.box_now(one).map(Self::mark);
                let read = allocation(&document, id, &id_of);
                let Some(own) = read.and_then(|lines| lines.into_iter().next()) else {
                    continue;
                };
                let is_between = |line: &Line| {
                    line.from.to_string() == own.from && line.to.to_string() == own.to
                };
                let kept = left.iter().position(|at| {
                    let line = self.line(*at);
                    is_between(line)
                        && line.label() == own.label.as_deref()
                        && same(line.sysml(), own.sysml.as_ref())
                });
                let element = document.element(id);
                if let Some(kept) = kept {
                    left.remove(kept);
                    visits.extend(element.members.iter().rev());
                    continue;
                }
                // Its own line changed: written anew where it stood (without what was nested in it, which is
                // written anew where it goes).
                let changed = left.iter().position(|at| {
                    let line = self.line(*at);
                    is_between(line) && line.metaclass() == text(own.sysml.as_ref(), "metaclass")
                });
                if let Some(changed) = changed {
                    let line = self.line(left.remove(changed));
                    let said = self.writer.allocation(line, self.writer.around(line));
                    let owner = element.owner.map(|owner| self.node_of(owner));
                    let place = before(Some(self.node_of(id)));
                    within(WHAT, self.editor.add_member(owner, &said, place))?;
                }
                self.remove(WHAT, id)?;
            }
        }
        for (owner, here) in self.by_owner(&left) {
            for at in here {
                let said = self.writer.allocation(self.line(at), owner);
                self.add_statement(WHAT, owner, &said)?;
            }
        }
        Ok(())
    }
}
