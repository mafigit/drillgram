//! The lines of headers an import leaves out because their name finds nothing, though the text has
//! a box so named (`leftOut.ts`), in words for a person. A name is told only where it can be found
//! nowhere: nothing on the way of its search leads out of the text, as else it may be found there.
//! Under a header whose name finds nothing only that one is told, not the names that wait for it; in
//! a ring of headers, where they wait for each other, all are.

use std::collections::{HashMap, HashSet};

use indexmap::IndexSet;

use crate::js;
use crate::sysml::sysml_name;
use crate::sysml_text::document::{Document, Element, ElementId, Reference, inherits};

/// `TOLD`: how many headers' lines left out are told one by one.
const TOLD: usize = 5;

/// A reference by the element it is written on and its place among that element's.
type Place = (ElementId, usize);

/// `SysmlLostName`: a header's name that found nothing, and the box it is written on by its owners'
/// names and its own.
pub(super) struct Lost {
    pub reference: Place,
    pub on: Vec<String>,
}

/// What is unresolved on the way of a name's search; none where the way leads out of the text.
///
/// In the order they are met: what a name in a ring finds depends on what was asked before.
type Above = Option<IndexSet<Place>>;

/// `sysmlLeftOut`: the names lost that are told, a sentence each for the first few, then how many
/// more. `boxes`: the elements of the text that are boxes.
pub(super) fn told(
    document: &Document,
    lost: &[Lost],
    boxes: impl Iterator<Item = ElementId>,
) -> Vec<String> {
    if lost.is_empty() {
        return Vec::new();
    }
    let mut declared: HashMap<&str, Vec<ElementId>> = HashMap::new();
    for id in boxes {
        let element = document.element(id);
        for name in [&element.name, &element.short_name].into_iter().flatten() {
            declared.entry(name).or_default().push(id);
        }
    }
    let mut search = Search {
        document,
        declared,
        near: HashMap::new(),
        far: HashMap::new(),
    };
    // Asked apart: what is asked here changes no answer the text gives later.
    let found: Vec<&Lost> = document.apart(|| {
        let lost = lost.iter();
        lost.filter(|one| search.is_told(one.reference)).collect()
    });
    let mut told: Vec<String> = (found.iter().take(TOLD))
        .map(|one| {
            let on: Vec<String> = one.on.iter().map(|name| sysml_name(name)).collect();
            let (on, words) = (
                on.join("::"),
                one_line(&reference(document, one.reference).text),
            );
            format!("{on} refers to {words}, which could not be found; the line was left out.")
        })
        .collect();
    if found.len() > TOLD {
        told.push(format!("And {} more.", found.len() - TOLD));
    }
    told
}

/// `text.replace(/\s+/g, ' ')`
fn one_line(text: &str) -> String {
    let words = text.split(js::is_space).filter(|word| !word.is_empty());
    words.collect::<Vec<_>>().join(" ")
}

fn reference(document: &Document, (on, at): Place) -> &Reference {
    &document.element(on).references[at]
}

struct Search<'d> {
    document: &'d Document,
    /// The boxes by the names the text declares for them.
    declared: HashMap<&'d str, Vec<ElementId>>,
    near: HashMap<Place, Above>,
    far: HashMap<Place, Above>,
}

impl Search<'_> {
    /// `isTold`: whether a name can be found nowhere, and nothing above it is unresolved but names
    /// that wait for it in turn.
    fn is_told(&mut self, place: Place) -> bool {
        let Some(others) = self.above(place) else {
            return false;
        };
        others
            .into_iter()
            .all(|other| self.above(other).is_some_and(|all| all.contains(&place)))
    }

    /// `above`: all that waits above a name: what is unresolved on its way, and on the way of each
    /// of those.
    fn above(&mut self, place: Place) -> Above {
        if let Some(known) = self.far.get(&place) {
            return known.clone();
        }
        let mut all = IndexSet::new();
        let mut waiting = vec![place];
        let mut found = true;
        while let (true, Some(next)) = (found, waiting.pop()) {
            match self.next_above(next) {
                None => found = false,
                Some(next) => waiting.extend(next.into_iter().filter(|one| all.insert(*one))),
            }
        }
        let above = found.then_some(all);
        self.far.insert(place, above.clone());
        above
    }

    fn next_above(&mut self, place: Place) -> Above {
        if let Some(known) = self.near.get(&place) {
            return known.clone();
        }
        let above = if self.is_declared(place) {
            self.unresolved_above(place)
        } else {
            None
        };
        self.near.insert(place, above.clone());
        above
    }

    /// `isDeclared`: whether each name of a reference is declared by a box that is not the element
    /// it is written on (`part engine :>> engine` of a library's part).
    fn is_declared(&self, place: Place) -> bool {
        let mut names = reference(self.document, place).path.iter().flatten();
        names.all(|name| {
            let boxes = self.declared.get(name.as_str());
            boxes.is_some_and(|boxes| boxes.iter().any(|one| *one != place.0))
        })
    }

    /// `unresolvedAbove`: the names left unresolved where a reference's is looked for: in the owners
    /// outward until one has its first name, then in what each name finds, and in all they inherit
    /// and import.
    fn unresolved_above(&self, place: Place) -> Above {
        let document = self.document;
        let asked = reference(document, place);
        let mut look = Look {
            document,
            place,
            unresolved: IndexSet::new(),
            outside: false,
        };
        let mut names = asked.path.iter().flatten();
        let first = names.next()?;
        let mut seen = HashSet::new();
        let mut at = (!asked.global)
            .then(|| document.element(place.0).owner)
            .flatten();
        let mut found = loop {
            look.at(at, first, &mut seen);
            let member = document.member(at, first).filter(|one| *one != place.0);
            match at {
                Some(inner) if member.is_none() => at = document.element(inner).owner,
                _ => break member,
            }
        };
        for name in names {
            let Some(from) = found else {
                break;
            };
            look.at(Some(from), name, &mut HashSet::new());
            found = document.member(Some(from), name);
        }
        (!look.outside).then_some(look.unresolved)
    }
}

/// One name's way through the namespaces it is looked for in.
struct Look<'d> {
    document: &'d Document,
    place: Place,
    unresolved: IndexSet<Place>,
    outside: bool,
}

impl Look<'_> {
    /// `look`: a namespace (the top of the text for none), and all it inherits and imports.
    fn at(
        &mut self,
        namespace: Option<ElementId>,
        name: &str,
        seen: &mut HashSet<Option<ElementId>>,
    ) {
        let mut waiting = vec![namespace];
        while let Some(namespace) = waiting.pop() {
            if !seen.insert(namespace) {
                continue;
            }
            let members = self.document.members(namespace).iter().copied();
            for id in members.clone() {
                if self.may_be_called(id, name) {
                    self.outside = true;
                }
            }
            let own = namespace.map_or(&[][..], |id| &self.document.element(id).references);
            for (at, general) in own.iter().enumerate() {
                let place = (general.owner, at);
                if !inherits(general.role) || place == self.place {
                    continue;
                }
                match self.document.resolve(general) {
                    None => _ = self.unresolved.insert(place),
                    found => waiting.push(found),
                }
            }
            for id in members {
                let member = self.document.element(id);
                if !matches!(member.metaclass, "Import" | "Expose") {
                    continue;
                }
                let target = member.reference("import");
                match target.and_then(|target| self.document.resolve(target)) {
                    None => self.outside = true,
                    found => waiting.push(found),
                }
            }
        }
    }

    /// Whether a member is called so without the reading saying it: `perform steer;` is called as
    /// what it performs; an alias of that name leads out of the text.
    fn may_be_called(&self, id: ElementId, name: &str) -> bool {
        let member = self.document.element(id);
        if member.metaclass == "Alias" {
            return member.name.as_deref() == Some(name)
                || member.short_name.as_deref() == Some(name);
        }
        id != self.place.0 && is_called_as(member, name)
    }
}

/// `isCalledAs`: whether an element of no name of its own is called so by what it names.
fn is_called_as(element: &Element, name: &str) -> bool {
    let mut names = element.references.iter();
    element.effective_name().is_none()
        && names.any(|one| {
            let last = one.path.last().and_then(|step| step.last());
            one.role == "referenceSubsetting" && last.is_some_and(|last| last == name)
        })
}
