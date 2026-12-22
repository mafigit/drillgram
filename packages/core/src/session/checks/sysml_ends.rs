//! SysML's hints about where a relationship ends and what a box is typed by, by kind: a connection
//! (`sysml/interconnectionHints.ts`), a satisfy, a verify and a derivation (`requirementHints.ts`),
//! an include, an actor and a case (`caseHints.ts`), a transition, a succession and a perform
//! (`behaviourHints.ts`), and a view's filter that was not evaluated (`viewHints.ts`).

use super::parts::{Element, Hint, Layer, list, text};
use super::sysml::{called, connection_called, say_of};
use super::sysml_names::{Names, Resolved};
use crate::js;
use crate::model::ModelObject;
use crate::sysml_data::{is_action, is_control_node, is_interconnection_line, is_state, is_usage};

/// `sysml.connection-end`: an end of a connection or a flow that is no feature of its context, the
/// box nearest above both of its ends: each end is reached from there through usages alone.
pub(super) fn connection_end(names: &Names) -> Vec<Hint> {
    // A box and its owners, going out.
    let outward = |object| {
        let mut way: Vec<&ModelObject> = vec![object];
        let mut at = names.owner(&object.id);
        while let Some(here) = at.filter(|here| !way.iter().any(|one| one.id == here.id)) {
            way.push(here);
            at = names.owner(&here.id);
        }
        way
    };
    let mut hints = Vec::new();
    for l in &names.layer.lines {
        if !is_interconnection_line(Some(l.metaclass)) {
            continue;
        }
        let (from, to) = (outward(l.from.object), outward(l.to.object));
        let context = from[1..]
            .iter()
            .find(|owner| to[1..].iter().any(|one| one.id == owner.id));
        for (verb, end, way) in [("starts", l.from, &from), ("ends", l.to, &to)] {
            let below = way
                .iter()
                .take_while(|one| context.is_none_or(|context| context.id != one.id));
            let mut stray = below.filter(|one| !is_usage(metaclass(one)));
            let Some(stray) = stray.next() else {
                continue;
            };
            let why = if stray.id == end.id() {
                format!("{} is no usage", say_of(stray))
            } else {
                format!("it stands in {}, which is no usage", say_of(stray))
            };
            let said = format!(
                "{} {verb} at {}, which is no feature of its context: {why}; SysML connects the features of one context, reached through usages",
                connection_called(l),
                called(&end)
            );
            hints.push(Hint::on_line("sysml.connection-end", &l.line.id, said));
        }
    }
    hints
}

fn metaclass(object: &ModelObject) -> Option<&str> {
    crate::sysml_data::metaclass(object.sysml.as_ref())
}

/// Which end of a relationship must be of a kind.
#[derive(PartialEq)]
enum End {
    To,
    Both,
}

/// `sysmlEndRule`: a relationship whose ends must be of a kind, said on the line for each that is not.
struct EndRule {
    rule: &'static str,
    metaclass: &'static str,
    end: End,
    accepts: fn(&str) -> bool,
    /// The kind in words, after "which is no".
    wanted: &'static str,
    /// Why, after the colon.
    why: &'static str,
}

impl EndRule {
    fn check(&self, sysml: &Layer) -> Vec<Hint> {
        let mut hints = Vec::new();
        for l in sysml.lines.iter().filter(|l| l.metaclass == self.metaclass) {
            for (verb, end) in [("starts", l.from), ("ends", l.to)] {
                if (verb == "starts" && self.end == End::To) || (self.accepts)(end.metaclass) {
                    continue;
                }
                let said = format!(
                    "{} {verb} at {}, which is no {}: {}",
                    l.called(),
                    called(&end),
                    self.wanted,
                    self.why
                );
                hints.push(Hint::on_line(self.rule, &l.line.id, said));
            }
        }
        hints
    }
}

/// `isSysmlRequirement`.
fn is_requirement(metaclass: &str) -> bool {
    matches!(metaclass, "RequirementDefinition" | "RequirementUsage")
}

/// `isSysmlRequirementKind`: a requirement, a concern or a viewpoint.
fn is_requirement_kind(metaclass: &str) -> bool {
    let concern = matches!(
        metaclass,
        "ConcernDefinition" | "ConcernUsage" | "ViewpointDefinition" | "ViewpointUsage"
    );
    concern || is_requirement(metaclass)
}

/// A satisfy or a verify that ends at no requirement, a derivation that starts or ends at none.
pub(super) fn requirement_ends(sysml: &Layer) -> Vec<Hint> {
    let rule = |metaclass, end, why| EndRule {
        rule: "sysml.requirement-end",
        metaclass,
        end,
        accepts: is_requirement_kind,
        wanted: "requirement",
        why,
    };
    let rules = [
        rule("Satisfy", End::To, "SysML's satisfy ends at a requirement"),
        rule("Verify", End::To, "SysML's verify ends at a requirement"),
        rule(
            "Derivation",
            End::Both,
            "SysML derives a requirement from a requirement",
        ),
    ];
    rules.iter().flat_map(|rule| rule.check(sysml)).collect()
}

/// `isSysmlCase`.
fn is_case(metaclass: &str) -> bool {
    is_use_case(metaclass)
        || matches!(
            metaclass,
            "AnalysisCaseDefinition"
                | "AnalysisCaseUsage"
                | "VerificationCaseDefinition"
                | "VerificationCaseUsage"
        )
}

fn is_use_case(metaclass: &str) -> bool {
    matches!(metaclass, "UseCaseDefinition" | "UseCaseUsage")
}

/// An include that starts or ends at no use case.
pub(super) fn include_end(sysml: &Layer) -> Vec<Hint> {
    let rule = EndRule {
        rule: "sysml.include-end",
        metaclass: "Include",
        end: End::Both,
        accepts: is_use_case,
        wanted: "use case",
        why: "SysML's include joins two use cases",
    };
    rule.check(sysml)
}

/// A transition that starts or ends at no state; a state machine's start and done are its own.
pub(super) fn transition_end(sysml: &Layer) -> Vec<Hint> {
    let rule = EndRule {
        rule: "sysml.transition-end",
        metaclass: "Transition",
        end: End::Both,
        accepts: |m| is_state(Some(m)) || matches!(m, "StartNode" | "DoneNode"),
        wanted: "state",
        why: "SysML's transition runs from a state to a state",
    };
    rule.check(sysml)
}

/// A succession that starts or ends at no action, state or node of a flow.
pub(super) fn succession_end(sysml: &Layer) -> Vec<Hint> {
    let rule = EndRule {
        rule: "sysml.succession-end",
        metaclass: "Succession",
        end: End::Both,
        accepts: |m| is_action(Some(m)) || is_state(Some(m)) || is_control_node(Some(m)),
        wanted: "action",
        why: "SysML's succession orders actions, states and the nodes of their flow",
    };
    rule.check(sysml)
}

/// An actor whose owner is no case and no requirement, or which has none.
pub(super) fn actor_owner(sysml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in sysml.objects.iter().filter(|o| o.metaclass == "ActorUsage") {
        let owner = o.parent().and_then(|p| metaclass(sysml.by_id.get(p)?));
        if !owner.is_some_and(|m| is_case(m) || is_requirement(m)) {
            let said = format!(
                "{} stands in no case or requirement: SysML's actor is one of a case or a requirement",
                called(o)
            );
            hints.push(Hint::on_box("sysml.actor-owner", o.id(), said));
        }
    }
    hints
}

const PART_OR_ITEM: &[&str] = &["PartDefinition", "ItemDefinition"];

/// What an actor and the usage of a case may be typed by, and how the hint says it (`TYPED_BY`).
fn case_typed_by(metaclass: &str) -> Option<(&'static [&'static str], &'static str)> {
    Some(match metaclass {
        "ActorUsage" => (PART_OR_ITEM, "types an actor by a part or item definition"),
        "UseCaseUsage" => (
            &["UseCaseDefinition"],
            "types a use case by a use case definition",
        ),
        "AnalysisCaseUsage" => (
            &["AnalysisCaseDefinition"],
            "types an analysis case by an analysis case definition",
        ),
        "VerificationCaseUsage" => (
            &["VerificationCaseDefinition"],
            "types a verification case by a verification case definition",
        ),
        _ => return None,
    })
}

/// ` is typed by Part 'x', a usage`: a box that types what it cannot, as the hints of cases and
/// performs name it.
fn typed_by(found: &Element) -> String {
    let usage = match is_usage(Some(found.metaclass)) {
        true => ", a usage",
        false => "",
    };
    format!("is typed by {}{usage}", called(found))
}

/// The first box a name means where none of them is of the metaclasses wanted.
fn wrongly_typed<'l, 'w>(
    names: &Names<'l, 'w>,
    name: &str,
    wanted: &[&str],
) -> Option<&'l Element<'w>> {
    let found = names.boxes(name)?;
    let fits = found.iter().any(|one| wanted.contains(&one.metaclass));
    found.first().copied().filter(|_| !fits)
}

/// `sysml.case-typing`: an actor or a case's subject typed by what is no part or item definition,
/// a case usage typed by no definition of its kind.
pub(super) fn case_typing(names: &Names) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &names.layer.objects {
        let mut hint = |who: String, named: Option<&str>, (by, says): (&[&str], &str)| {
            if let Some(found) = named.and_then(|named| wrongly_typed(names, named, by)) {
                let said = format!("{who} {}: SysML {says}", typed_by(found));
                hints.push(Hint::on_box("sysml.case-typing", o.id(), said));
            }
        };
        if let Some(typing) = case_typed_by(o.metaclass) {
            hint(called(o), text(o.data, "type"), typing);
        }
        if let Some(subject) = o.data.get("subject").filter(|_| is_case(o.metaclass)) {
            let who = format!(
                "Subject '{}' of {}",
                super::parts::name_of(subject),
                called(o)
            );
            let typing = (PART_OR_ITEM, "types a subject by a part or item definition");
            hint(who, text(subject, "type"), typing);
        }
    }
    hints
}

/// A perform that names no action, neither what it performs nor a type, or names what is none.
pub(super) fn perform_action(names: &Names) -> Vec<Hint> {
    let mut hints = Vec::new();
    let performs = |o: &&Element| o.metaclass == "PerformActionUsage";
    for o in names.layer.objects.iter().filter(performs) {
        let mut say = |said: String| {
            let said = format!("{} {said}", called(o));
            hints.push(Hint::on_box("sysml.perform-action", o.id(), said));
        };
        let named = text(o.data, "type");
        match text(o.data, "performs") {
            None if named.is_none() => say("names no action: SysML's perform performs an action, named after \"perform\" or by its type".into()),
            None => {}
            Some(performs) => {
                let last = performs.rsplit('.').next().unwrap_or_default();
                match names.resolve(js::trim(last)) {
                    Resolved::Missing => say(format!("performs '{performs}', which is not found: nothing in the workspace has that name")),
                    Resolved::Library(_) => {}
                    Resolved::Boxes(found) => {
                        let action = |one: &&Element| is_action(Some(one.metaclass)) || is_case(one.metaclass);
                        if !found.iter().any(action) {
                            say(format!("performs '{performs}', which is {}, no action: SysML's perform performs an action", called(found[0])));
                        }
                    }
                }
            }
        }
        let definitions = [
            "ActionDefinition",
            "UseCaseDefinition",
            "AnalysisCaseDefinition",
            "VerificationCaseDefinition",
        ];
        if let Some(found) = named.and_then(|named| wrongly_typed(names, named, &definitions)) {
            say(format!(
                "{}: SysML performs an action or a case, typed by its definition",
                typed_by(found)
            ));
        }
    }
    hints
}

/// A box kept on a view because a filter of it could not be evaluated.
pub(super) fn filter_undecided(sysml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for view in &sysml.ws.views {
        for entry in view.sysml.iter().flat_map(|data| list(data, "undecided")) {
            let id = text(entry, "box").unwrap_or_default();
            let Some(object) = sysml.objects.iter().find(|o| o.id() == id) else {
                continue;
            };
            if !view.positions.contains_key(id) {
                continue;
            }
            let said = format!(
                "The filter '{}' of the view '{}' is not evaluated for {} ({}): it stays on the view",
                text(entry, "filter").unwrap_or("undefined"),
                view.name.as_deref().unwrap_or("view"),
                called(object),
                text(entry, "why").unwrap_or("undefined")
            );
            hints.push(
                Hint::on_box("sysml.filter-undecided", id, said)
                    .info()
                    .at(&view.id),
            );
        }
    }
    hints
}
