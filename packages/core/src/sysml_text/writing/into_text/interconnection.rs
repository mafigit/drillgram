//! Connections, interfaces, bindings and flows in an imported text, edited (`exportInterconnection.ts`, SysML
//! 4/10): a statement that still says a line of the diagram, the same, stays; one whose line still runs between the
//! same boxes is edited in its place, its flows each by itself; the others go; each line no statement says is
//! written in its context, at its end. A junction is written anew where its ends or its flows changed.

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::Value;

use super::rows::{before, same};
use super::{IntoText, Place, within};
use crate::scene::frames::sysml_keyword;
use crate::session::Fault;
use crate::sysml::sysml_name;
use crate::sysml_data::is_interconnection_line;
use crate::sysml_text::document::ElementId;
use crate::sysml_text::reading::statements::{Line as ReadLine, interconnection};
use crate::sysml_text::writing::editor::Edit;
use crate::sysml_text::writing::interconnection::{Carried, WrittenEnd, flow_statement};
use crate::sysml_text::writing::words::{list, text};
use crate::sysml_text::writing::{Line, Statement};

/// What a line's data says, but for some of it.
fn without(sysml: Option<&Value>, key: &str) -> Option<Value> {
    let mut said = sysml?.clone();
    if let Some(fields) = said.as_object_mut() {
        fields.shift_remove(key);
    }
    Some(said)
}

/// Whether two flows say the same but for the text they were read from.
fn same_parts(a: &Value, b: &Value) -> bool {
    same(
        without(Some(a), "text").as_ref(),
        without(Some(b), "text").as_ref(),
    )
}

/// `sameHeader`: whether a line says what a statement read says, but for the flows it carries.
fn same_header(line: &Line, read: &ReadLine) -> bool {
    line.label() == read.label.as_deref()
        && same(
            without(line.sysml(), "flows").as_ref(),
            without(read.sysml.as_ref(), "flows").as_ref(),
        )
}

fn kept_texts(sysml: Option<&Value>) -> Vec<&str> {
    let flows = list(sysml, "flows").iter();
    flows.filter_map(|flow| text(Some(flow), "text")).collect()
}

impl IntoText<'_> {
    /// Whether a line runs between the boxes a statement was read between, both still there.
    fn is_between(&self, line: &Line, read: &ReadLine) -> bool {
        let now = |id: &String| self.claim_of.get(id).copied();
        now(&read.from) == Some(line.from) && now(&read.to) == Some(line.to)
    }

    pub(super) fn interconnections(&mut self) -> Result<(), Fault> {
        const WHAT: &str = "A connection";
        let document = Rc::clone(&self.document);
        let mut left = self.lines_of(Statement::Interconnection);
        let mut stale: Vec<(ElementId, ReadLine)> = Vec::new();
        for (id, element) in document.all.iter().enumerate() {
            // A flow a junction carries is the junction's, even one that names it (`hub.s.fuel`).
            if !is_interconnection_line(Some(element.metaclass))
                || !self.is_read(id)
                || (element.owner)
                    .is_some_and(|owner| interconnection::is_junction(&document, owner))
            {
                continue;
            }
            let id_of = |one: ElementId| self.box_ids.get(&one).cloned();
            // Kept text: what a line has no place for.
            let Some(read) = interconnection::read(&document, id, &id_of) else {
                continue;
            };
            let kept = left.iter().position(|at| {
                let line = self.line(*at);
                self.is_between(line, &read)
                    && line.label() == read.label.as_deref()
                    && same(line.sysml(), read.sysml.as_ref())
            });
            match kept {
                Some(kept) => {
                    left.remove(kept);
                }
                None => stale.push((id, read)),
            }
        }
        for (id, read) in stale {
            // A line that still runs between the same boxes and carries flows kept from this statement's body, or
            // says the same but for its flows: this statement, edited in its place. Its header is written anew where
            // the line changed, its body stays, so the names of its flows follow renames and moves as the text's
            // other names do (`keep_names_found`); then only the flows that changed.
            let known = kept_texts(read.sysml.as_ref());
            let carries = |line: &Line| {
                let kept = kept_texts(line.sysml());
                !kept.is_empty() && kept.iter().all(|text| known.contains(text))
            };
            let find = |fits: &dyn Fn(&Line) -> bool| {
                left.iter().position(|at| {
                    let line = self.line(*at);
                    self.is_between(line, &read) && fits(line)
                })
            };
            let found = find(&carries).or_else(|| find(&|line| same_header(line, &read)));
            let Some(found) = found else {
                self.remove(WHAT, id)?;
                continue;
            };
            let line = &self.writer.lines[left.remove(found)];
            let context = self.writer.around(line);
            let element = document.element(id);
            let node = self.node_of(id);
            let owner = element
                .owner
                .and_then(|owner| self.box_now(owner))
                .flatten();
            if owner != context {
                let place = self.place_in(context);
                let owner = self.handle(context);
                within(WHAT, self.editor.move_member(node, owner, place))?;
            }
            // It carries none now: the statement without a body, in its place.
            let flows = list(line.sysml(), "flows");
            if flows.is_empty() {
                let said = self.writer.interconnection(line, context, Carried::Parts);
                within(WHAT, self.editor.replace_member(node, &said))?;
                continue;
            }
            if !same_header(line, &read) {
                let said = self.writer.interconnection(line, context, Carried::Header);
                within(WHAT, self.editor.replace_header(node, &said))?;
            }
            let names = self.writer.connection_ends(line.text("type"));
            let names = [names[0].as_str(), names[1].as_str()];
            let was: Vec<&Value> = list(read.sysml.as_ref(), "flows").iter().collect();
            let now: Vec<&Value> = flows.iter().collect();
            let write = |flow: &Value| flow_statement(flow, names);
            within(WHAT, self.edit_carried(id, &was, &now, &write))?;
        }
        for at in left {
            let line = self.line(at);
            let context = self.writer.around(line);
            // Its flows' kept texts named the ends of a line it no longer is: they are written from their parts.
            let said = self.writer.interconnection(line, context, Carried::Parts);
            // Where its context is written by its successions alone, a done of no element, at the end of the text.
            let owner = self.handle(context);
            let place = self.place_in(context);
            within(WHAT, self.editor.add_member(owner, &said, place))?;
        }
        self.junctions()
    }

    /// `editCarried`: the body of a statement edited to carry a line's flows, written back minimally: a member that
    /// still says a flow stays as it is; a flow edited takes the place of one that went between the same two kept
    /// ones, the others go; a flow new there is written before the next one kept, or at the end.
    fn edit_carried(
        &mut self,
        id: ElementId,
        read: &[&Value],
        flows: &[&Value],
        write: &dyn Fn(&Value) -> String,
    ) -> Edit {
        let document = Rc::clone(&self.document);
        let members = &document.element(id).members;
        let mut member_of: Vec<Option<usize>> = vec![None; flows.len()];
        let mut used: HashSet<usize> = HashSet::new();
        for by_text in [true, false] {
            for (at, flow) in flows.iter().enumerate() {
                if member_of[at].is_some() {
                    continue;
                }
                let kept = text(Some(flow), "text");
                let fits = |index: &usize| {
                    let was = read[*index];
                    !used.contains(index)
                        && (!by_text || (kept.is_some() && kept == text(Some(was), "text")))
                        && same_parts(flow, was)
                };
                if let Some(found) = (0..read.len()).find(fits) {
                    member_of[at] = Some(found);
                    used.insert(found);
                }
            }
        }
        // The members that went, each in the gap after as many kept ones as stand before it in the text.
        let gap_of = |index: usize| used.iter().filter(|one| **one < index).count();
        let mut gone: Vec<usize> = (0..members.len()).filter(|at| !used.contains(at)).collect();
        let mut kept_so_far = 0;
        for (at, flow) in flows.iter().enumerate() {
            if member_of[at].is_some() {
                kept_so_far += 1;
                continue;
            }
            let said = write(flow);
            let slot = gone.iter().position(|index| gap_of(*index) == kept_so_far);
            if let Some(slot) = slot {
                let member = self.node_of(members[gone.remove(slot)]);
                self.editor.replace_member(member, &said)?;
                continue;
            }
            let next = member_of[at + 1..].iter().flatten().next();
            let place: Place = before(next.map(|index| self.node_of(members[*index])));
            let owner = Some(self.node_of(id));
            self.editor.add_member(owner, &said, place)?;
        }
        for index in gone {
            self.editor.remove_member(self.node_of(members[index]))?;
        }
        Ok(())
    }

    /// `editJunctions`: one whose ends, as the export would write them now, are those written, and which still has a
    /// name where it had one, stays as it is (its name and type are the box's); another is written anew in its place.
    fn junctions(&mut self) -> Result<(), Fault> {
        let document = Rc::clone(&self.document);
        for (id, element) in document.all.iter().enumerate() {
            if !interconnection::is_junction(&document, id) || !self.is_read(id) {
                continue;
            }
            let Some(at) = self.box_now(id).flatten() else {
                continue;
            };
            let chains = element.references.iter().filter(|one| one.role == "end");
            let mut chains = chains.map(|one| one.text.clone());
            let written = interconnection::written_ends(&document, element).into_iter();
            let written: Vec<WrittenEnd> = written
                .map(|end| WrittenEnd {
                    chain: chains.next().unwrap_or_default(),
                    name: end.name,
                    multiplicity: end.multiplicity,
                })
                .collect();
            let now = self.writer.junction_ends(at);
            let names = &self.writer.names;
            let keyword = names.metaclass(at).and_then(sysml_keyword);
            let is_named = keyword.is_some_and(|keyword| keyword != names.name(at));
            let typed = element.reference("typing").map(|one| one.text.as_str());
            // Its own multiplicity is the box's, written in place as any usage's (`set_multiplicity`).
            let is_header_same = element.name.is_some() == is_named
                && typed == text(names.sysml(at), "type")
                && now == written;
            let was = interconnection::junction_flows(&document, element).unwrap_or_default();
            let was: Vec<&Value> = was.iter().collect();
            let flows = self.writer.junction_carries(at);
            let mut both = flows.iter().zip(&was);
            if is_header_same
                && flows.len() == was.len()
                && both.all(|(now, was)| same_parts(now, was))
            {
                continue;
            }
            let label = self.label(at);
            let node = self.node_of(id);
            let said = self.writer.junction(at).unwrap_or_default();
            // It carries none now, or had no body to keep, or has too few ends: written anew in its place.
            if flows.is_empty() || element.members.is_empty() || now.len() < 2 {
                within(&label, self.editor.replace_member(node, &said))?;
                continue;
            }
            if !is_header_same {
                within(&label, self.editor.replace_header(node, &said))?;
            }
            let write = |flow: &Value| {
                let ends = ["from", "to"].map(|end| text(Some(flow), end).unwrap_or_default());
                let [from, to] = ends.map(sysml_name);
                flow_statement(flow, [&from, &to])
            };
            within(&label, self.edit_carried(id, &was, &flows, &write))?;
        }
        Ok(())
    }
}
