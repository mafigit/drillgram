//! `idsFor` (`uml/xmiRead.ts`): an id of the file as a box's id.

use std::collections::{HashMap, HashSet};

use crate::import::id_from;

/// What an id may not have becomes `_`, one each; the same id of the file gives the same.
#[derive(Default)]
pub(super) struct Ids {
    given: HashMap<String, String>,
    taken: HashSet<String>,
    /// The number to try next for a base: those below it are taken for good.
    next: HashMap<String, usize>,
}

impl Ids {
    /// The id of an element, by its id of the file.
    pub(super) fn of(&mut self, id: &str) -> String {
        if let Some(found) = self.given.get(id) {
            return found.clone();
        }
        let made = self.fresh(id);
        self.given.insert(id.to_owned(), made.clone());
        made
    }

    /// An id no other has, for an element whose id of the file one before had too, or that has none.
    pub(super) fn fresh(&mut self, id: &str) -> String {
        let base = id_from(id, "_");
        if self.taken.insert(base.clone()) {
            return base;
        }
        let next = self.next.entry(base.clone()).or_insert(2);
        loop {
            let made = format!("{base}_{next}");
            *next += 1;
            if self.taken.insert(made.clone()) {
                return made;
            }
        }
    }
}
