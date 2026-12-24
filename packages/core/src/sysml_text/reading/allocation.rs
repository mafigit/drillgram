//! Allocations read into lines (`importAllocation.ts`, SysML 8/10).

use serde_json::json;

use super::{Line, trimmed_start};
use crate::sysml_text::document::{Document, Element, ElementId, Reference};

/// The id of the box an element of the text is; none for no box.
type IdOf<'a> = &'a dyn Fn(ElementId) -> Option<String>;

/// `plainHeader`: nothing in its header but what a line of allocation keeps.
fn plain(element: &Element) -> bool {
    let m = &element.modifiers;
    element.short_name.is_none()
        && element.visibility.is_none()
        && element.membership.is_none()
        && element.multiplicity.is_none()
        && element.value.is_none()
        && !element.after_then
        && !m.any_flag()
        && m.direction.is_none()
        && m.portion.is_none()
}

/// `endOf`: the innermost box of an end's chain, and the chain when it goes on past that box.
fn end_of(
    document: &Document,
    reference: &Reference,
    id_of: IdOf,
) -> Option<(String, Option<String>)> {
    let steps = document.steps_to(reference, &|one| id_of(one).is_some());
    let found = steps.iter().enumerate().rev();
    let (at, id) = found
        .filter_map(|(at, step)| Some((at, id_of((*step)?)?)))
        .next()?;
    Some((id, (at + 1 != steps.len()).then(|| reference.text.clone())))
}

/// `/\ballocate\s*\(/`: named or n-ary ends.
fn has_named_ends(text: &str) -> bool {
    text.match_indices("allocate").any(|(at, word)| {
        let after = &text[at + word.len()..];
        !text[..at].ends_with(super::is_word)
            && trimmed_start(after).unwrap_or(after).starts_with('(')
    })
}

/// `usageLines`: the lines an allocation draws, its own and those nested in it.
fn usage(document: &Document, id: ElementId, id_of: IdOf, into: &mut Vec<Line>) -> Option<()> {
    let element = document.element(id);
    if element.metaclass != "AllocationUsage"
        || !plain(element)
        || has_named_ends(document.text_of(id))
    {
        return None;
    }
    let of = |role: &str| -> Vec<&Reference> {
        let references = element.references.iter();
        references.filter(|one| one.role == role).collect()
    };
    let (ends, typing) = (of("end"), of("typing"));
    if ends.len() != 2
        || typing.len() > 1
        || ends.len() + typing.len() != element.references.len()
        || typing.iter().any(|one| one.conjugated)
    {
        return None;
    }
    let source = end_of(document, ends[0], id_of);
    let target = end_of(document, ends[1], id_of);
    let ((from, source), (to, target)) = (source?, target?);
    let mut sysml = json!({ "metaclass": "AllocationUsage" });
    let typed = typing.first().map(|one| one.text.clone());
    for (key, said) in [
        ("sourceChain", source),
        ("targetChain", target),
        ("type", typed),
    ] {
        if let Some(said) = said {
            sysml[key] = said.into();
        }
    }
    into.push(Line {
        label: element.name.clone(),
        ..Line::of(from, to, sysml)
    });
    for member in &element.members {
        usage(document, *member, id_of, into)?;
    }
    Some(())
}

/// `definitionLine`: the line an allocation def draws between the types of its two ends.
fn definition(document: &Document, id: ElementId, id_of: IdOf) -> Option<Line> {
    let element = document.element(id);
    if element.metaclass != "AllocationDefinition"
        || !plain(element)
        || element.name.is_none()
        || !element.references.is_empty()
        || element.members.len() != 2
    {
        return None;
    }
    let ends = [0, 1].map(|at| {
        let end = document.element(element.members[at]);
        let m = &end.modifiers;
        let mut flags = m.clone();
        flags.is_end = false;
        let [typing] = &end.references[..] else {
            return None;
        };
        let plain = end.metaclass == "ReferenceUsage"
            && m.is_end
            && end.short_name.is_none()
            && end.members.is_empty()
            && end.multiplicity.is_none()
            && end.value.is_none()
            && end.visibility.is_none()
            && typing.role == "typing"
            && !typing.conjugated
            && !flags.any_flag()
            && m.direction.is_none();
        let typed = plain.then(|| document.resolve(typing)).flatten()?;
        Some((id_of(typed)?, end.name.clone()))
    });
    let [Some((from, source)), Some((to, target))] = ends else {
        return None;
    };
    let mut sysml = json!({ "metaclass": "AllocationDefinition" });
    for (key, said) in [("sourceEnd", source), ("targetEnd", target)] {
        if let Some(said) = said {
            sysml[key] = said.into();
        }
    }
    Some(Line {
        label: element.name.clone(),
        ..Line::of(from, to, sysml)
    })
}

/// `readAllocation`: the lines a statement of allocation draws; none for what is no line.
pub fn read(document: &Document, id: ElementId, id_of: IdOf) -> Option<Vec<Line>> {
    if document.element(id).metaclass != "AllocationUsage" {
        return definition(document, id, id_of).map(|line| vec![line]);
    }
    let mut lines = Vec::new();
    usage(document, id, id_of, &mut lines)?;
    Some(lines)
}
