//! The rows of a box's compartments in an imported text, edited in place (`editRows` of `export.ts`,
//! `editRequirementParts` of `exportRequirements.ts`): one that changed where it stands, a new one after the last.

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::Value;

use super::{Claim, IntoText, Role, within};
use crate::session::Fault;
use crate::sysml_text::document::ElementId;
use crate::sysml_text::reading::statements::requirements::{is_row, row_texts};
use crate::sysml_text::writing::editor::{Edit, Place};
use crate::sysml_text::writing::requirements::{FIRST, ROWS, own_parts, part};
use crate::sysml_text::writing::words::{Described, is, list, text};

/// `sameSysml`: the same as JSON text.
pub(super) fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    let said = |value: Option<&Value>| value.map_or_else(|| "null".to_string(), Value::to_string);
    a == b && said(a) == said(b)
}

/// A place before a member; at the end for none.
pub(super) fn before(member: Option<usize>) -> Place {
    Place {
        before: member,
        indent_as: None,
    }
}

impl IntoText<'_> {
    /// The rows of a compartment: by their order when as many as before, else by their names; new ones after the
    /// last row (a port's after the last port, else after the attributes).
    pub(super) fn edit_rows(
        &mut self,
        claim: Claim,
        key: &str,
        metaclass: &str,
    ) -> Result<(), Fault> {
        let sysml = self.writer.names.sysml(claim.node);
        let was = self.base_sysml(claim).cloned();
        let (now, was) = (list(sysml, key), list(was.as_ref(), key));
        let is_same = |(now, was)| same(Some(now), Some(was));
        if now.len() == was.len() && now.iter().zip(was).all(is_same) {
            return Ok(());
        }
        let document = Rc::clone(&self.document);
        let label = self.label(claim.node);
        let members = &document.element(claim.text).members;
        let of = |kind: &str| -> Vec<ElementId> {
            let members = members.iter().copied();
            members
                .filter(|id| document.element(*id).metaclass == kind)
                .collect()
        };
        let rows_of = |into: &Self, kind: &str| -> Vec<ElementId> {
            of(kind)
                .into_iter()
                .filter(|id| !into.is_box(*id))
                .collect()
        };
        let texts = rows_of(self, metaclass);
        let name = |row: &Value| text(Some(row), "name").map(str::to_string);
        let is_paired = now.len() == was.len() && texts.len() == was.len();
        let mut gone: HashSet<ElementId> = HashSet::new();
        if is_paired {
            for (at, row) in now.iter().enumerate() {
                self.edit_row(&label, texts[at], row, &was[at])?;
            }
        } else {
            let mut left: Vec<usize> = (0..texts.len()).collect();
            for row in now {
                let found = left.iter().copied().find(|at| {
                    let old = was.get(*at);
                    old.is_some_and(|old| name(old) == name(row))
                });
                let Some(at) = found else {
                    continue;
                };
                left.retain(|one| *one != at);
                self.edit_row(&label, texts[at], row, &was[at])?;
            }
            for at in left {
                gone.insert(texts[at]);
                self.remove(&label, texts[at])?;
            }
        }
        // After the last row that stays (a port's after the last port, a box too, else the last attribute), else
        // before the first member that is no doc.
        let ports = of("PortUsage");
        let stays = |id: &ElementId| !gone.contains(id);
        let anchors = if texts.iter().any(stays) || metaclass == "AttributeUsage" {
            texts.clone()
        } else if !ports.is_empty() {
            ports
        } else {
            rows_of(self, "AttributeUsage")
        };
        let last = anchors.iter().rev().find(|id| stays(id));
        let next = match last.and_then(|last| members.iter().position(|one| one == last)) {
            None => (members.iter()).find(|id| document.element(**id).metaclass != "Documentation"),
            Some(at) => members[at + 1..].iter().find(|id| stays(id)),
        };
        let place = before(next.map(|id| self.node_of(*id)));
        let owner = Some(self.node_of(claim.text));
        for row in now {
            if is_paired || was.iter().any(|old| name(old) == name(row)) {
                continue;
            }
            let said = Described::row(metaclass, row).written().join("\n");
            within(&label, self.editor.add_member(owner, &said, place))?;
        }
        Ok(())
    }

    fn edit_row(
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
        if changed("shortName") {
            let short = text(now, "shortName");
            within(label, self.editor.set_short_name(node, short))?;
        }
        let typed = text(now, "type");
        let is_other_way = is(now, "isConjugated") != is(was, "isConjugated") && typed.is_some();
        if changed("type") || is_other_way {
            let conjugated = if is(now, "isConjugated") { "~" } else { "" };
            let names: Vec<String> = typed
                .iter()
                .map(|typed| format!("{conjugated}{typed}"))
                .collect();
            within(
                label,
                self.editor.set_references(node, Role::Typing, &names),
            )?;
            self.handle_references(element, "typing");
        }
        if changed("multiplicity") {
            let many = text(now, "multiplicity");
            within(label, self.editor.set_multiplicity(node, many))?;
        }
        if changed("direction") {
            let direction = text(now, "direction");
            within(label, self.editor.set_direction(node, direction))?;
        }
        Ok(())
    }

    /// A requirement's subject and constraints and a constraint's expression: the rows of a part that changed taken
    /// out and written anew where they stood.
    pub(super) fn edit_requirement_parts(&mut self, claim: Claim) -> Result<(), Fault> {
        let label = self.label(claim.node);
        within(&label, self.requirement_parts(claim))
    }

    fn requirement_parts(&mut self, claim: Claim) -> Edit {
        let document = Rc::clone(&self.document);
        let now = self.writer.names.sysml(claim.node);
        let was = self.base_sysml(claim).cloned();
        let was = was.as_ref();
        let owner = self.node_of(claim.text);
        if text(now, "expression") != text(was, "expression") {
            self.editor.set_result(owner, text(now, "expression"))?;
        }
        let said = |of: Option<&Value>, part: &str| of.and_then(|of| of.get(part)).cloned();
        let parts = own_parts(now, &[FIRST, ROWS].concat());
        let parts: Vec<&str> = parts
            .into_iter()
            .filter(|part| !same(said(now, part).as_ref(), said(was, part).as_ref()))
            .collect();
        if parts.is_empty() {
            return Ok(());
        }
        let members = &document.element(claim.text).members;
        let old_of = |part: &str| row_texts(&document, claim.text, part);
        let replaced: HashSet<ElementId> = parts.iter().flat_map(|part| old_of(part)).collect();
        let is_other_row = |id: &&ElementId| {
            let member = document.element(**id);
            !replaced.contains(id)
                && (is_row(&document, **id, claim.text)
                    || (member.metaclass == "AttributeUsage" && member.members.is_empty()))
        };
        let last_row = members.iter().rev().find(is_other_row).copied();
        for each in parts {
            let old = old_of(each);
            // Where they stood: before what came after the last of them; a part new after the other rows, a subject
            // after the doc.
            let after = old.last().copied();
            let after = after.or(last_row.filter(|_| each != "subject"));
            let from = match after {
                None => (members.iter())
                    .position(|id| document.element(*id).metaclass != "Documentation"),
                Some(after) => members.iter().position(|id| *id == after).map(|at| at + 1),
            };
            let next = from.and_then(|from| {
                let mut rest = members[from..].iter();
                rest.find(|id| !replaced.contains(id))
            });
            let place = before(next.map(|id| self.node_of(*id)));
            for row in old {
                self.editor.remove_member(self.node_of(row))?;
            }
            for said in part(now, each) {
                self.editor.add_member(Some(owner), &said, place)?;
            }
        }
        Ok(())
    }
}
