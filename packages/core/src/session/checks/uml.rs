//! UML's rules as hints (`uml/hints.ts`): the well-formedness rules of UML 2.5.1 that a class
//! diagram and a use case diagram break most, said of the boxes that carry `uml` data and the
//! connections between two of them that carry it too. The other rules of the set are in the files
//! beside this one.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::Value;

use super::parts::{
    About, Element, Hint, Layer, Line, Up, list, listed, name_of, ring, says, text, through,
    words_apart,
};
use super::{profile, uml_instances, uml_overview, uml_structure};
use crate::js;
use crate::model::Workspace;
use crate::session::Fault;
use crate::session::diagram::specializes;
use crate::sysml_layout::view_title;

/// The boxes and lines of UML (`umlOf`).
pub(super) fn uml_of(ws: &Workspace) -> Result<Layer<'_>, Fault> {
    Layer::of(ws, |o| o.uml.as_ref(), |c| c.uml.as_ref())
}

/// `metaclassName`: a metaclass as the palette names it, its words apart.
pub(crate) fn metaclass_name(metaclass: &str) -> String {
    match metaclass {
        "InstanceSpecification" => "Object".into(),
        "Property" => "Part".into(),
        "Interaction" => "Inline Interaction".into(),
        _ => words_apart(metaclass),
    }
}

/// `called`: `Class 'Order'`.
pub(super) fn called(one: &Element) -> String {
    format!("{} '{}'", metaclass_name(one.metaclass), one.name())
}

/// `generalsOf`: the general boxes of each box along its generalizations.
pub(super) fn generals_of<'w>(uml: &Layer<'w>) -> Up<'w> {
    uml.along(&["Generalization"])
}

/// The rules, in the reference's order.
pub(super) fn check(ws: &Workspace) -> Result<Vec<Hint>, Fault> {
    let uml = uml_of(ws)?;
    let mut hints = generalization_cycle(&uml);
    hints.extend(multiplicity(&uml));
    hints.extend(abstract_operation(&uml));
    hints.extend(interface_attribute(&uml));
    hints.extend(duplicate_feature(&uml));
    hints.extend(composite_multiplicity(&uml));
    hints.extend(use_case_subject(&uml));
    hints.extend(actor_association(&uml));
    hints.extend(actor_association_end(&uml));
    hints.extend(use_case_association(&uml));
    hints.extend(include_extend(&uml));
    hints.extend(uml_structure::check(&uml));
    hints.extend(uml_instances::check(&uml));
    hints.extend(uml_overview::check(&uml));
    hints.extend(profile::check(&uml)?);
    Ok(hints)
}

/// 1. A cycle of generalizations: no classifier is its own ancestor.
fn generalization_cycle(uml: &Layer) -> Vec<Hint> {
    let general = generals_of(uml);
    let mut hints = Vec::new();
    for o in &uml.objects {
        if let Some(way) = ring(&general, o.id()) {
            let said = format!(
                "{} is its own ancestor{}: UML allows no cycle of generalizations",
                called(o),
                through(uml, &way)
            );
            hints.push(Hint::on_box("uml.generalization-cycle", o.id(), said));
        }
    }
    hints
}

/// `parseMultiplicity`: a lower bound and an upper one, none for `*`.
pub(crate) fn parse_multiplicity(said: &str) -> Option<(u32, Option<u32>)> {
    let bare = js::trim(said);
    let ends_line = |c: char| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}');
    let inner = bare
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'));
    let bare = match inner.map(js::trim) {
        Some(inner) if !inner.contains(ends_line) => inner,
        _ => bare,
    };
    let number = |part: &str| {
        let digits = (1..=9).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_digit());
        digits.then(|| part.parse::<u32>().ok()).flatten()
    };
    let parts: Vec<&str> = bare.split("..").map(js::trim).collect();
    match parts.as_slice() {
        ["*"] => Some((0, None)),
        [only] => number(only).map(|n| (n, Some(n))),
        [lower, "*"] => number(lower).map(|n| (n, None)),
        [lower, upper] => Some((number(lower)?, Some(number(upper)?))),
        _ => None,
    }
}

/// `multiplicityProblem`: what is wrong with a multiplicity as written, and why.
fn multiplicity_problem(said: &str) -> Option<&'static str> {
    match parse_multiplicity(said) {
        None => Some("which UML cannot read: it writes one as 1, *, 0..1 or 1..*"),
        Some((lower, Some(upper))) if upper < lower => {
            Some("which makes no sense: UML wants a lower bound no greater than the upper one")
        }
        Some((_, Some(0))) => Some("which makes no sense: UML wants an upper bound above 0"),
        Some(_) => None,
    }
}

/// 2. A multiplicity that does not parse, or makes no sense, on an attribute, a parameter, or an
///    end of a connection.
fn multiplicity(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    let mut hint = |about: About, id: &str, what: String, said: Option<&str>| {
        if let Some((said, problem)) = said.and_then(|s| Some((s, multiplicity_problem(s)?))) {
            let message = format!("{what} has the multiplicity '{said}', {problem}");
            hints.push(Hint {
                about,
                ..Hint::on_box("uml.multiplicity", id, message)
            });
        }
    };
    for o in &uml.objects {
        for a in list(o.data, "attributes") {
            let what = format!("Attribute '{}' of {}", name_of(a), called(o));
            hint(About::Object, o.id(), what, text(a, "multiplicity"));
        }
        for op in list(o.data, "operations") {
            for p in list(op, "parameters") {
                let what = format!(
                    "Parameter '{}' of operation '{}' of {}",
                    name_of(p),
                    name_of(op),
                    called(o)
                );
                hint(About::Object, o.id(), what, text(p, "multiplicity"));
            }
        }
    }
    for l in &uml.lines {
        for (side, end) in [("source", l.from), ("target", l.to)] {
            let what = format!("The end at '{}' of {}", end.name(), l.called());
            let said = l.data.get(side).and_then(|end| text(end, "multiplicity"));
            hint(About::Connection, &l.line.id, what, said);
        }
    }
    hints
}

/// 3. An abstract operation in a class that is not abstract.
fn abstract_operation(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &uml.objects {
        if o.metaclass != "Class" || says(o.data, "isAbstract") {
            continue;
        }
        for op in list(o.data, "operations") {
            if says(op, "isAbstract") {
                let said = format!(
                    "{} is not abstract, yet has the abstract operation '{}': UML gives abstract operations to abstract classes only",
                    called(o),
                    name_of(op)
                );
                hints.push(Hint::on_box("uml.abstract-operation", o.id(), said));
            }
        }
    }
    hints
}

/// 4. An attribute of an interface that is neither static nor read-only.
fn interface_attribute(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in uml.objects.iter().filter(|o| o.metaclass == "Interface") {
        for a in list(o.data, "attributes") {
            if !says(a, "isStatic") && !says(a, "isReadOnly") {
                let said = format!(
                    "{} has the attribute '{}', neither static nor read-only: an interface keeps no state of its own, only constants",
                    called(o),
                    name_of(a)
                );
                hints.push(Hint::on_box("uml.interface-attribute", o.id(), said));
            }
        }
    }
    hints
}

/// `repeated`: what is said more than once in a list, with how often, in the order it first comes.
pub(super) fn repeated<K: std::hash::Hash + Eq>(
    keys: impl IntoIterator<Item = K>,
) -> impl Iterator<Item = (K, usize)> {
    let mut counts: IndexMap<K, usize> = IndexMap::new();
    for key in keys {
        *counts.entry(key).or_insert(0) += 1;
    }
    counts.into_iter().filter(|(_, count)| *count > 1)
}

/// `signature`: what tells an operation from another of its name, its parameters' directions and types.
fn signature(op: &Value) -> (&str, Vec<(&str, &str)>) {
    let parameter = |p| {
        let direction = text(p, "direction").unwrap_or("in");
        (direction, text(p, "type").unwrap_or(""))
    };
    let parameters = list(op, "parameters").iter().map(parameter).collect();
    (name_of(op), parameters)
}

/// 5. Two features of one classifier that cannot be told apart.
fn duplicate_feature(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &uml.objects {
        let mut hint = |said: String| {
            let said = format!("{} has {said}", called(o));
            hints.push(Hint::on_box("uml.duplicate-feature", o.id(), said));
        };
        for (name, count) in repeated(list(o.data, "attributes").iter().map(name_of)) {
            hint(format!(
                "{count} attributes named '{name}': UML tells the attributes of a classifier apart by their names"
            ));
        }
        for ((name, _), count) in repeated(list(o.data, "operations").iter().map(signature)) {
            hint(format!(
                "{count} operations '{name}' with the same parameters: UML tells the operations of a classifier apart by their names and parameters"
            ));
        }
    }
    hints
}

/// 6. A composite end with an upper bound above 1: a part belongs to one whole at a time.
fn composite_multiplicity(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for l in &uml.lines {
        for (side, whole) in [("source", l.from), ("target", l.to)] {
            let end = l.data.get(side);
            let Some(said) = end
                .filter(|end| text(end, "aggregation") == Some("composite"))
                .and_then(|end| text(end, "multiplicity"))
            else {
                continue;
            };
            let many = parse_multiplicity(said)
                .is_some_and(|(_, upper)| upper.is_none_or(|upper| upper > 1));
            if many {
                let said = format!(
                    "The composite end at '{}' of {} has the multiplicity '{said}': a part belongs to one whole at a time, so UML wants at most 1 there",
                    whole.name(),
                    l.called()
                );
                hints.push(Hint::on_line(
                    "uml.composite-multiplicity",
                    &l.line.id,
                    said,
                ));
            }
        }
    }
    hints
}

/// 7. A use case outside its subject: in no box, or on a use case diagram of another box.
fn use_case_subject(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in uml.objects.iter().filter(|o| o.metaclass == "UseCase") {
        let Some(parent) = o.parent() else {
            let said = format!(
                "{} stands in no box: UML draws a use case inside its subject, the system it is a goal of",
                called(o)
            );
            hints.push(Hint::on_box("uml.use-case-subject", o.id(), said).info());
            continue;
        };
        let subject = uml.by_id.get(parent).map_or(parent, |p| p.name.as_str());
        for view in &uml.ws.views {
            if view.notation.as_deref() != Some("umlUseCase")
                || view.scope.as_deref() == Some(parent)
                || !view.positions.contains_key(o.id())
            {
                continue;
            }
            let said = format!(
                "{} stands on '{}' outside its subject '{subject}': UML draws a use case inside the subject it is a goal of",
                called(o),
                view_title(uml.ws, view)
            );
            hints.push(Hint::on_box("uml.use-case-subject", o.id(), said).at(&view.id));
        }
    }
    hints
}

fn associations<'l, 'w>(uml: &'l Layer<'w>) -> impl Iterator<Item = &'l Line<'w>> {
    uml.lines.iter().filter(|l| l.metaclass == "Association")
}

/// 8. An actor with no association with a use case, its own or one of the actors it specializes.
fn actor_association(uml: &Layer) -> Vec<Hint> {
    let mut taking = HashSet::new();
    for l in associations(uml) {
        if l.from.metaclass == "UseCase" {
            taking.insert(l.to.id());
        }
        if l.to.metaclass == "UseCase" {
            taking.insert(l.from.id());
        }
    }
    let general = generals_of(uml);
    let mut hints = Vec::new();
    for o in uml.objects.iter().filter(|o| o.metaclass == "Actor") {
        let above = super::parts::ancestry(&general, o.id());
        if !above.iter().any(|id| taking.contains(id)) {
            let said = format!(
                "{} has no association with a use case: UML's actor takes part in the use cases of its subject through associations",
                called(o)
            );
            hints.push(Hint::on_box("uml.actor-association", o.id(), said).info());
        }
    }
    hints
}

/// 9. An association of an actor with what is no use case, component or class.
fn actor_association_end(uml: &Layer) -> Vec<Hint> {
    let partner =
        |other: &Element| other.metaclass == "UseCase" || specializes(other.metaclass, "Class");
    let actor_to = |actor: &Element, other: &Element| actor.metaclass == "Actor" && !partner(other);
    associations(uml)
        .filter(|l| actor_to(&l.from, &l.to) || actor_to(&l.to, &l.from))
        .map(|l| {
            let said = format!(
                "{} joins {} to {}: UML associates an actor with use cases, components and classes only",
                l.called(),
                called(&l.from),
                called(&l.to)
            );
            Hint::on_line("uml.actor-association-end", &l.line.id, said)
        })
        .collect()
}

/// 10. An association between two use cases of one subject, the box both stand in.
fn use_case_association(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for l in associations(uml) {
        let cases = l.from.metaclass == "UseCase" && l.to.metaclass == "UseCase";
        let Some(parent) = l.from.parent().filter(|_| cases) else {
            continue;
        };
        if l.to.parent() == Some(parent) {
            let subject = uml.by_id.get(parent).map_or(parent, |p| p.name.as_str());
            let said = format!(
                "{} joins two use cases of the subject '{subject}': UML associates no use cases of one subject; an include or an extend joins them",
                l.called()
            );
            hints.push(Hint::on_line("uml.use-case-association", &l.line.id, said));
        }
    }
    hints
}

/// The ends of a line that are not what they should be, each as a hint names it, with `which` for
/// one of them or for both.
pub(super) fn stray_ends(
    l: &Line,
    fits: impl Fn(&Element) -> bool,
    which: [&'static str; 2],
) -> Option<(String, &'static str)> {
    let stray: Vec<String> = [l.from, l.to]
        .iter()
        .filter(|end| !fits(end))
        .map(called)
        .collect();
    let which = *which.get(stray.len().checked_sub(1)?)?;
    Some((listed(&stray), which))
}

/// 11. An include or an extend that does not join two use cases.
fn include_extend(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for l in &uml.lines {
        if !matches!(l.metaclass, "Include" | "Extend") {
            continue;
        }
        let which = ["which is no use case", "which are no use cases"];
        if let Some((stray, which)) = stray_ends(l, |end| end.metaclass == "UseCase", which) {
            let said = format!(
                "{} joins {stray}, {which}: UML's {} joins two use cases",
                l.called(),
                l.metaclass.to_lowercase()
            );
            hints.push(Hint::on_line("uml.include-extend", &l.line.id, said));
        }
    }
    hints
}

/// The boxes of UML by their names, in the order of the model.
pub(super) fn by_name<'l, 'w>(uml: &'l Layer<'w>) -> HashMap<&'w str, Vec<&'l Element<'w>>> {
    let mut named: HashMap<&str, Vec<&Element>> = HashMap::new();
    for o in &uml.objects {
        named.entry(o.name()).or_default().push(o);
    }
    named
}
