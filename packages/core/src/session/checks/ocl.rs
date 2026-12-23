//! The hints of OCL (UML 10/15, `uml/oclHints.ts`): its rule set, on while the workspace has a
//! constraint, and a stereotype's constraints among UML's hints. A constraint that an element
//! breaks is a hint on that element, one that cannot be decided for it a piece of information; one
//! that does not parse or has no context, and what of it is not checked or not read, a hint on its
//! note. Beyond the limits of `crate::ocl` the check answers not ported, with its reason.

use serde_json::Value;

use super::parts::{Hint, text};
use super::uml::metaclass_name;
use crate::model::Workspace;
use crate::ocl::check::{Applied, check_applied, check_constraints};
use crate::session::Fault;

/// Whether the workspace has a constraint.
pub(super) fn in_use(ws: &Workspace) -> bool {
    let constraint = |uml: Option<&Value>| crate::uml::metaclass(uml) == Some("Constraint");
    ws.model.objects.iter().any(|o| constraint(o.uml.as_ref()))
}

/// `constraintHints`: every hint of the workspace's constraints.
pub(super) fn constraint_hints(ws: &Workspace) -> Result<Vec<Hint>, Fault> {
    let checks = check_constraints(ws)?;
    Ok(checks
        .iter()
        .flat_map(|check| hints_of(ws, check))
        .collect())
}

/// `stereotypeHints` of each stereotype's constraint on a box it is applied to, in their order.
pub(super) fn stereotype_hints(ws: &Workspace, asked: &[Applied]) -> Result<Vec<Hint>, Fault> {
    let said = check_applied(ws, asked)?;
    let mut hints = Vec::new();
    for (one, results) in asked.iter().zip(said) {
        let context = format!("«{}»", one.stereotype.name);
        for result in &results {
            if let Some(message) = message(ws, &context, result) {
                let hint = Hint::on_box("uml.stereotype-constraint", one.object, message);
                hints.push(if undecided(result) { hint.info() } else { hint });
            }
        }
    }
    Ok(hints)
}

fn undecided(result: &Value) -> bool {
    result["outcome"] == "undecided"
}

/// A box or a connection as the hints name it (`calledById`): `Object 'p1'`, `Association 'places'`.
fn called(ws: &Workspace, id: &str) -> String {
    let kind = |uml: Option<&Value>, none: &str| {
        crate::uml::metaclass(uml).map_or(none.to_string(), metaclass_name)
    };
    if let Some(line) = line_of(ws, id) {
        let what = kind(line.uml.as_ref(), "Relationship");
        return format!("{what} '{}'", line.label.as_deref().unwrap_or(id));
    }
    let of = crate::boxes::object(ws, id);
    let what = kind(of.and_then(|of| of.uml.as_ref()), "Box");
    format!("{what} '{}'", of.map_or(id, |of| &of.name))
}

fn line_of<'w>(ws: &'w Workspace, id: &str) -> Option<&'w crate::model::Connection> {
    ws.model
        .connections
        .iter()
        .map(|c| &**c)
        .find(|c| c.id == id)
}

/// A clause in words (`clauseCalled`): `the invariant adult`, `a postcondition`.
fn clause(result: &Value) -> String {
    if let Some(derivation) = result.get("derivation") {
        return format!("the derivation of {}", said(derivation, "property"));
    }
    if let Some(initial) = result.get("initial") {
        return format!("the initial value of {}", said(initial, "property"));
    }
    let (article, kind) = match text(result, "kind") {
        Some("body") => return "the body".into(),
        Some("pre") => ("a", "precondition"),
        Some("post") => ("a", "postcondition"),
        _ => ("an", "invariant"),
    };
    match text(result, "name") {
        Some(name) => format!("the {kind} {name}"),
        None => format!("{article} {kind}"),
    }
}

/// A text a result always has.
fn said<'v>(of: &'v Value, key: &str) -> &'v str {
    text(of, key).unwrap_or_default()
}

/// The call a result is at, and through which refs, the outermost last.
fn call(result: &Value) -> Option<String> {
    let call = result.get("call")?;
    let via = call.get("via").and_then(Value::as_array);
    let refs = via.into_iter().flatten().rev();
    let refs: String = refs
        .map(|one| format!(" in ref {}", said(one, "text")))
        .collect();
    Some(format!("{}{refs}", said(call, "text")))
}

/// What a result says, in a sentence (`resultMessage`); nothing for one that holds.
fn message(ws: &Workspace, context: &str, result: &Value) -> Option<String> {
    if result["outcome"] == "holds" {
        return None;
    }
    let element = called(ws, said(result, "element"));
    let call = call(result);
    let of = match &call {
        None => context.to_string(),
        Some(call) if result.get("kind").is_none() && result.get("initial").is_none() => {
            format!("{context} after the call {call}")
        }
        Some(call) => {
            let of = text(result, "operation").unwrap_or(context);
            format!("{of} at the call {call}")
        }
    };
    let (clause, wrote) = (clause(result), said(result, "clause"));
    if undecided(result) {
        let reason = said(result, "reason");
        return Some(format!(
            "{element} cannot be checked against {clause} of {of}, {wrote}: {reason}"
        ));
    }
    if let Some(derivation) = result.get("derivation") {
        let [property, is, value] = ["property", "said", "value"].map(|key| said(derivation, key));
        return Some(format!(
            "{element} says {property} = {is}, but {context} derives {value}: {wrote}"
        ));
    }
    if let Some(initial) = result.get("initial") {
        let [property, is, value] = ["property", "said", "value"].map(|key| said(initial, key));
        let creates = call.as_deref().unwrap_or("its creation");
        return Some(format!(
            "{element} has {property} = {is} where {creates} creates it, but {context} gives {property} the initial value {value}: {wrote}"
        ));
    }
    Some(format!("{element} breaks {clause} of {of}: {wrote}"))
}

/// The rule a result is a hint of (`ruleOf`).
fn rule(result: &Value) -> &'static str {
    if undecided(result) {
        return "ocl.undecided";
    }
    if result.get("derivation").is_some() {
        return "ocl.derive";
    }
    if result.get("initial").is_some() {
        return "ocl.init";
    }
    match text(result, "kind") {
        Some("pre") => "ocl.precondition",
        Some("post" | "body") => "ocl.postcondition",
        _ => "ocl.invariant",
    }
}

/// The hints of one constraint (`hintsOf`): on its note when it, or a part of it, is not checked,
/// else on each element that breaks it or cannot be checked.
fn hints_of(ws: &Workspace, check: &Value) -> Vec<Hint> {
    let (id, name) = (said(check, "id"), said(check, "name"));
    if let Some(problem) = check.get("problem") {
        let message = said(problem, "message");
        let hint = match problem.get("line") {
            Some(line) => {
                let column = &problem["column"];
                let where_to = format!("at line {line}, column {column}: {message}");
                Hint::on_box(
                    "ocl.syntax",
                    id,
                    format!("Constraint '{name}' does not parse {where_to}"),
                )
            }
            None => Hint::on_box("ocl.context", id, message.into()),
        };
        return vec![hint];
    }
    let context = check.get("context");
    let context = context
        .filter(|of| of["level"] != "stereotype")
        .map(|of| text(of, "id").map_or_else(|| said(of, "name").to_string(), |id| called(ws, id)));
    let mut hints = Vec::new();
    let results = check["results"].as_array().into_iter().flatten();
    // A stereotype's are UML's hints (`stereotype_hints`).
    for (result, context) in results.filter_map(|result| Some((result, context.as_ref()?))) {
        let Some(message) = message(ws, context, result) else {
            continue;
        };
        let element = said(result, "element");
        let hint = match line_of(ws, element) {
            Some(_) => Hint::on_line(rule(result), element, message),
            None => Hint::on_box(rule(result), element, message),
        };
        hints.push(if undecided(result) { hint.info() } else { hint });
    }
    let reasons = |key: &str| {
        check
            .get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
    };
    let reasons = |key: &str| reasons(key).filter_map(Value::as_str);
    hints.extend(
        reasons("conflicts")
            .map(|why| Hint::on_box("ocl.definition", id, format!("Constraint '{name}' {why}"))),
    );
    hints.extend(reasons("unchecked").map(|why| {
        Hint::on_box(
            "ocl.unchecked",
            id,
            format!("Constraint '{name}' is not checked: {why}"),
        )
        .info()
    }));
    hints
}
