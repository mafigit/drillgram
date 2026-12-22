//! The hints of a profile (UML 15/15, `uml/profileHints.ts`), in UML's rule set: a stereotype
//! applied where UML does not apply it, a tagged value that does not fit its tag, a profile not
//! applied where its stereotype is used, a metaclass UML does not have. `apply_stereotype` answers
//! with the first three about its box.

use serde_json::Value;

use super::ocl;
use super::parts::{About, Element, Hint, Layer, listed, name_of, text, texts};
use super::uml::{called, uml_of};
use super::{RuleSet, ignored};
use crate::js;
use crate::model::Workspace;
use crate::ocl::check::Applied as Constrained;
use crate::session::Fault;
use crate::session::diagram::{applied_at, is_uml_metaclass, specializes, stereotype_for};
use crate::session::read::{Profile, Stereotype, profiles_of};
use crate::uml_data::js_object;

/// A stereotype a box has that a profile defines, with that definition (`applications`).
struct Applied<'a, 'w> {
    object: Element<'w>,
    name: &'w str,
    stereotype: &'a Stereotype,
}

impl Applied<'_, '_> {
    fn hint(&self, rule: &'static str, said: String) -> Hint {
        Hint::on_box(rule, self.object.id(), said)
    }
}

fn applications<'a, 'w>(
    ws: &'w Workspace,
    objects: impl Iterator<Item = &'a Element<'w>>,
    profiles: &'a [Profile],
) -> Vec<Applied<'a, 'w>>
where
    'w: 'a,
{
    let mut applied = Vec::new();
    for object in objects {
        for name in texts(object.data, "stereotypes") {
            if let Some(stereotype) = stereotype_for(ws, object.id(), name, profiles) {
                applied.push(Applied {
                    object: *object,
                    name,
                    stereotype,
                });
            }
        }
    }
    applied
}

/// The rules, in the reference's order.
pub(super) fn check(uml: &Layer) -> Result<Vec<Hint>, Fault> {
    let profiles = profiles_of(uml.ws);
    let applied = applications(uml.ws, uml.objects.iter(), &profiles);
    let mut hints = of_applications(uml.ws, &applied, &profiles)?;
    hints.extend(profile_metaclass(uml));
    let mut constrained = Vec::new();
    for one in &applied {
        for specification in &one.stereotype.constraints {
            let Value::String(specification) = specification else {
                return Err(Fault::Unported("a constraint whose OCL is no text".into()));
            };
            constrained.push(Constrained {
                object: one.object.id(),
                stereotype: one.stereotype,
                specification,
            });
        }
    }
    hints.extend(ocl::stereotype_hints(uml.ws, &constrained)?);
    Ok(hints)
}

/// `apply_stereotype`'s hints: those of a stereotype on one box, as `checkWorkspace` gives them,
/// none where UML's rule set is off or the hint is ignored.
pub(crate) fn about_box(ws: &Workspace, id: &str) -> Result<Vec<String>, Fault> {
    if RuleSet::Uml.off(ws) {
        return Ok(Vec::new());
    }
    let uml = uml_of(ws)?;
    let profiles = profiles_of(ws);
    let object = uml.objects.iter().filter(|o| o.id() == id);
    let applied = applications(ws, object, &profiles);
    let hints = of_applications(ws, &applied, &profiles)?.into_iter();
    Ok(hints
        .filter(|hint| hint.about == About::Object && !ignored(ws, hint))
        .map(|hint| hint.message)
        .collect())
}

fn of_applications(
    ws: &Workspace,
    applied: &[Applied],
    profiles: &[Profile],
) -> Result<Vec<Hint>, Fault> {
    let mut hints = stereotype_metaclass(applied);
    hints.extend(tagged_value(applied)?);
    hints.extend(profile_applied(ws, applied, profiles));
    Ok(hints)
}

/// A stereotype applied to a box of a metaclass it does not extend.
fn stereotype_metaclass(applied: &[Applied]) -> Vec<Hint> {
    let mut hints = Vec::new();
    for one in applied {
        let extended: Vec<&str> = one.stereotype.extends.iter().map(|(m, _)| &**m).collect();
        let extends = |general: &&str| specializes(one.object.metaclass, general);
        if extended.iter().any(extends) {
            continue;
        }
        let which = if extended.is_empty() {
            "which extends no metaclass".to_string()
        } else {
            format!("which extends {} only", listed(&extended))
        };
        let said = format!(
            "{} has the stereotype «{}», {which}: UML applies a stereotype to an instance of a metaclass it extends",
            called(&one.object),
            one.stereotype.name
        );
        hints.push(one.hint("uml.stereotype-metaclass", said));
    }
    hints
}

/// Whether a value as written is a literal of a primitive type of UML; none for any other type.
pub(super) fn literal_of(kind: &str, value: &str) -> Option<bool> {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let signed = |s: &str| digits(s.strip_prefix(['+', '-']).unwrap_or(s));
    Some(match kind {
        "Integer" => signed(value),
        "Boolean" => value == "true" || value == "false",
        // /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
        "Real" => {
            let rest = value.strip_prefix(['+', '-']).unwrap_or(value);
            let (mantissa, exponent) = match rest.split_once(['e', 'E']) {
                Some((mantissa, exponent)) => (mantissa, Some(exponent)),
                None => (rest, None),
            };
            let (whole, part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
            let empty = |s: &str| s.is_empty();
            let mantissa =
                (digits(whole) && (empty(part) || digits(part))) || (empty(whole) && digits(part));
            mantissa && exponent.is_none_or(signed)
        }
        "UnlimitedNatural" => value == "*" || digits(value),
        _ => return None,
    })
}

/// A tagged value that does not fit the type of its tag, or that names no tag of its stereotype.
fn tagged_value(applied: &[Applied]) -> Result<Vec<Hint>, Fault> {
    let mut hints = Vec::new();
    for one in applied {
        let values = one.object.data.get("taggedValues");
        let values = values
            .and_then(|all| all.get(one.name))
            .and_then(Value::as_object);
        for (tag_name, value) in js_object(values.cloned().unwrap_or_default()) {
            let Value::String(value) = value else {
                return Err(Fault::Unported("a tagged value that is no text".into()));
            };
            let mut tags = one.stereotype.tags.as_array().into_iter().flatten();
            let which = match tags.find(|tag| name_of(tag) == tag_name) {
                None => format!("which has no tag {tag_name}"),
                Some(tag) => {
                    let kind = text(tag, "type").unwrap_or_default();
                    // The reference finds a function of every object where it looks for a pattern.
                    if js::inherited(kind) {
                        return Err(Fault::Unported(
                            "a tag whose type the hints cannot read".into(),
                        ));
                    }
                    if literal_of(kind, js::trim(&value)) != Some(false) {
                        continue;
                    }
                    format!("which is no {kind}")
                }
            };
            let said = format!(
                "{} says {tag_name} = {value} for «{}», {which}",
                called(&one.object),
                one.stereotype.name
            );
            hints.push(one.hint("uml.tagged-value", said));
        }
    }
    Ok(hints)
}

/// A stereotype of a profile that is applied neither to the workspace nor to a box around the box.
fn profile_applied(ws: &Workspace, applied: &[Applied], profiles: &[Profile]) -> Vec<Hint> {
    let mut hints = Vec::new();
    for one in applied {
        let Some(profile) = profiles.iter().find(|p| p.id == one.stereotype.profile) else {
            continue;
        };
        if applied_at(ws, profile, one.object.id()) {
            continue;
        }
        let said = format!(
            "{} has the stereotype «{}» of the profile '{}', which is applied neither to the workspace nor to a box it stands in",
            called(&one.object),
            one.stereotype.name,
            profile.name
        );
        hints.push(one.hint("uml.profile-applied", said).info());
    }
    hints
}

/// A metaclass box whose name is no metaclass of UML 2.5.1.
fn profile_metaclass(uml: &Layer) -> Vec<Hint> {
    uml.objects
        .iter()
        .filter(|o| o.metaclass == "Metaclass" && !is_uml_metaclass(js::trim(o.name())))
        .map(|o| {
            let said = format!(
                "{} names no metaclass of UML 2.5.1: a stereotype extends one of UML's metaclasses",
                called(o)
            );
            Hint::on_box("uml.profile-metaclass", o.id(), said)
        })
        .collect()
}
