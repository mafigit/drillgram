//! `sysml.connection-chain` (`sysml/interconnectionHints.ts`): an end of a connection or a flow
//! written as a chain (`car.engine.fuelIn`) whose step after the box the line is drawn to names a
//! box that no longer stands in what the step before is, but stands elsewhere: it moved. A step the
//! workspace cannot follow is not judged.

use std::collections::{HashMap, HashSet};

use super::parts::{Hint, Layer, Line, Up, ancestry, list, name_of, text};
use super::sysml::{called, connection_called, say_of};
use super::sysml_names::{INHERITING, Names, is_called};
use crate::inherited::segments_of;
use crate::model::ModelObject;
use crate::sysml_data::{is_interconnection_line, is_usage, metaclass};

struct Chains<'l, 'w> {
    names: &'l Names<'l, 'w>,
    layer: &'l Layer<'w>,
    up: Up<'w>,
    inside: HashMap<&'w str, Vec<&'w ModelObject>>,
}

pub(super) fn connection_chain(names: &Names) -> Vec<Hint> {
    let layer = names.layer;
    let mut inside: HashMap<&str, Vec<&ModelObject>> = HashMap::new();
    for object in &layer.ws.model.objects {
        if let Some(owner) = names.owner(&object.id) {
            inside.entry(&owner.id).or_default().push(object);
        }
    }
    let chains = Chains {
        names,
        layer,
        up: layer.along(&INHERITING),
        inside,
    };
    let mut hints = Vec::new();
    for l in &layer.lines {
        if !is_interconnection_line(Some(l.metaclass)) {
            continue;
        }
        for (key, end) in [("sourceChain", l.from), ("targetChain", l.to)] {
            let moved = text(l.data, key).and_then(|chain| chains.moved(l, chain, end.object));
            hints.extend(
                moved.map(|said| Hint::on_line("sysml.connection-chain", &l.line.id, said)),
            );
        }
    }
    hints
}

impl<'w> Chains<'_, 'w> {
    /// What a box's features stand in: itself, its type's box and what those specialize; none
    /// where its type is no box of the workspace.
    fn holders(&self, one: &'w ModelObject) -> Option<Vec<&'w ModelObject>> {
        let mut start: Vec<&'w str> = vec![&one.id];
        if let Some(named) = one.sysml.as_ref().and_then(|s| text(s, "type")) {
            let named = named.strip_prefix('~').unwrap_or(named);
            start.extend(self.names.boxes(named)?.iter().map(|found| found.id()));
        }
        let mut found: Vec<&ModelObject> = Vec::new();
        for id in start.into_iter().flat_map(|id| ancestry(&self.up, id)) {
            if let Some(object) = self.layer.by_id.get(id)
                && !found.iter().any(|one| one.id == object.id)
            {
                found.push(object);
            }
        }
        Some(found)
    }

    fn standing_in(&self, one: &ModelObject) -> &[&'w ModelObject] {
        self.inside.get(one.id.as_str()).map_or(&[], |all| all)
    }

    fn child_named(&self, hold: &[&ModelObject], name: &str) -> Option<&'w ModelObject> {
        let mut children = hold.iter().flat_map(|one| self.standing_in(one));
        children.find(|one| is_called(one, name)).copied()
    }

    /// Whether a box of that name is found through the features of these, at most three deep.
    fn reached(&self, hold: &[&'w ModelObject], name: &str) -> bool {
        let mut level = hold.to_vec();
        let mut seen: HashSet<&str> = level.iter().map(|one| one.id.as_str()).collect();
        for _ in 0..3 {
            let mut next = Vec::new();
            let features = level.iter().flat_map(|one| self.standing_in(one));
            for feature in features.filter(|one| is_usage(metaclass(one.sysml.as_ref()))) {
                let around = self.holders(feature).unwrap_or_else(|| vec![feature]);
                if self.child_named(&around, name).is_some() {
                    return true;
                }
                next.extend(around.into_iter().filter(|one| seen.insert(&one.id)));
            }
            level = next;
        }
        false
    }

    /// What is wrong with an end's chain, in words; nothing where each step is found or not judged.
    fn moved(&self, l: &Line, chain: &str, end: &'w ModelObject) -> Option<String> {
        let written: Vec<&str> = chain.split('.').collect();
        let last_of = |step: &&str| segments_of(step).pop().unwrap_or_default();
        let steps: Vec<String> = written.iter().map(last_of).collect();
        let at = steps.iter().rposition(|step| is_called(end, step))?;
        let mut current = end;
        for (index, name) in steps.iter().enumerate().skip(at + 1) {
            let hold = self.holders(current)?;
            if let Some(next) = self.child_named(&hold, name) {
                current = next;
                continue;
            }
            // A row of a compartment, or a box of no name the workspace has: nothing to judge.
            let rows = hold.iter().filter_map(|one| one.sysml.as_ref());
            let mut rows = rows.flat_map(|s| list(s, "attributes").iter().chain(list(s, "ports")));
            if rows.any(|row| name_of(row) == name) {
                return None;
            }
            let mut objects = self.layer.objects.iter();
            let moved = objects.find(|one| is_called(one.object, name))?;
            if self.reached(&hold, name) {
                return None;
            }
            let owner = self.names.owner(moved.id());
            let free = owner.is_none_or(|owner| metaclass(owner.sysml.as_ref()) == Some("Package"));
            let verb = if end.id == l.from.id() {
                "starts"
            } else {
                "ends"
            };
            let to = owner.map_or("to the top".into(), |owner| format!("to {}", say_of(owner)));
            let text = if free {
                format!("starts the end anew at {}", called(moved))
            } else {
                format!("cuts the end to {}", written[..index].join("."))
            };
            return Some(format!(
                "{} {verb} at {chain}, but {} no longer stands in what {} is: it moved {to}. SysML v2 text {text}",
                connection_called(l),
                called(moved),
                say_of(current)
            ));
        }
        None
    }
}
