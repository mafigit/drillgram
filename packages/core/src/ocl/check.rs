//! The constraints of a workspace checked (`oclCheck.ts`): each constraint's context, and what each
//! element it is about says of each of its clauses: holds, breaks, or cannot be decided and why.
//!
//! An answer is JSON as the reference's is, its keys in the order the reference sets them.

use std::collections::HashMap;
use std::rc::Rc;

use serde_json::{Map, Value as Json, json};

use super::calls::call_checks;
use super::definitions::{Definitions, definitions_of, shared};
use super::limits::{self, Stop};
use super::objects::{
    Definition, Host, World, is_classifier, is_metaclass, metaclass, object_of, text,
};
use super::parse::{self, Clause, ClauseKind, Document, Problem, Unread, parse_document};
use super::value::{Object, Value};
use crate::js;
use crate::model::{ModelObject, Workspace};
use crate::session::diagram::stereotype_for;
use crate::session::read::{Stereotype, profiles_of};

pub(crate) type Fields = Map<String, Json>;

/// What a constraint is checked against (`ConstraintLevel`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Level {
    /// The objects of a class.
    Instances,
    /// The boxes of a metaclass.
    Model,
    /// The boxes with a stereotype.
    Stereotype,
    /// One box or connection.
    Element,
}

impl Level {
    pub fn said(self) -> &'static str {
        match self {
            Level::Instances => "instances",
            Level::Model => "model",
            Level::Stereotype => "stereotype",
            Level::Element => "element",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Context {
    pub id: Option<String>,
    pub name: String,
    pub level: Level,
}

/// A declaration of a constraint whose context was found.
#[derive(Clone)]
pub(crate) struct Declared<'w> {
    pub constraint: &'w ModelObject,
    pub context: Context,
    /// The text it is of, the same one of every constraint that says the same.
    pub document: Rc<Document>,
    /// Which of the text's declarations it is.
    pub at: usize,
}

impl Declared<'_> {
    pub fn declaration(&self) -> &parse::Context {
        &self.document.contexts[self.at]
    }

    pub fn clauses(&self, kind: ClauseKind) -> impl Iterator<Item = &Clause> {
        self.declaration()
            .clauses
            .iter()
            .filter(move |clause| clause.kind == kind)
    }
}

/// What a constraint on a box is checked against, by what the box is.
fn level_of(of: &ModelObject) -> Context {
    let what = metaclass(of.uml.as_ref());
    let (name, level) = match what {
        Some("Stereotype") => (of.name.as_str(), Level::Stereotype),
        Some("Metaclass") => (js::trim(&of.name), Level::Model),
        what if is_classifier(what) => (of.name.as_str(), Level::Instances),
        _ => (of.name.as_str(), Level::Element),
    };
    Context {
        id: Some(of.id.clone()),
        name: name.into(),
        level,
    }
}

/// The context of one declaration of a constraint: the classifier its text names, else the
/// connection it constrains, else the box it stands in; or why it has none.
fn context_of(
    ws: &Workspace,
    constraint: &ModelObject,
    declared: &parse::Context,
) -> Result<Context, String> {
    let called = format!("Constraint '{}'", constraint.name);
    if let Some(name) = &declared.classifier {
        let of = ws
            .model
            .objects
            .iter()
            .find(|o| *o.name == **name && is_classifier(metaclass(o.uml.as_ref())));
        return match of {
            Some(of) => Ok(level_of(of)),
            None if is_metaclass(name) => Ok(Context {
                id: None,
                name: name.to_string(),
                level: Level::Model,
            }),
            None => Err(format!(
                "{called} says context {name}, which is neither a classifier of the workspace nor a metaclass of UML"
            )),
        };
    }
    if let Some(on) = constraint
        .uml
        .as_ref()
        .and_then(|uml| text(uml, "connection"))
    {
        let line = ws.model.connections.iter().find(|c| c.id == on);
        return match line {
            Some(c) => Ok(Context {
                id: Some(c.id.clone()),
                name: c
                    .label
                    .as_deref()
                    .or(metaclass(c.uml.as_ref()))
                    .unwrap_or(&c.id)
                    .into(),
                level: Level::Element,
            }),
            None => Err(format!(
                "{called} constrains a connection that is not there any more"
            )),
        };
    }
    match constraint
        .parent
        .as_deref()
        .and_then(|id| object_of(ws, id))
    {
        Some(owner) => Ok(level_of(owner)),
        None => Err(format!(
            "{called} has no context: stick it on its element with \"Add constraint\", or say context and the classifier"
        )),
    }
}

/// What a result starts with: the element, the clause and its name.
pub(crate) fn result(element: &str, document: &Document, clause: &Clause) -> Fields {
    let mut said = Fields::new();
    said.insert("element".into(), element.into());
    said.insert("clause".into(), document.text(clause.expression).into());
    if let Some(name) = &clause.name {
        said.insert("name".into(), (&**name).into());
    }
    said
}

/// `holds` or `breaks`, or `undecided` and why.
pub(crate) fn outcome(into: &mut Fields, said: Result<bool, String>) {
    let (outcome, reason) = match said {
        Ok(true) => ("holds", None),
        Ok(false) => ("breaks", None),
        Err(reason) => ("undecided", Some(reason)),
    };
    into.insert("outcome".into(), outcome.into());
    if let Some(reason) = reason {
        into.insert("reason".into(), reason.into());
    }
}

/// What the constraints of a workspace are checked on.
struct Checks<'h, 'w> {
    host: &'h Host<'w>,
    instances: World,
    elements: World,
    stereotypes: HashMap<String, Rc<Vec<Definition>>>,
}

/// The constraints of a workspace as they were read, in the order of the model: what an answer about
/// each starts with, and its declarations, or why it has none.
type Read<'w> = Vec<(Fields, Result<Vec<Declared<'w>>, Json>)>;

/// Each constraint's text and contexts.
fn read_constraints(ws: &Workspace) -> Result<Read<'_>, Stop> {
    let constraints: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(|o| metaclass(o.uml.as_ref()) == Some("Constraint"))
        .collect();
    let mut texts: HashMap<&str, Result<Rc<Document>, Problem>> = HashMap::new();
    let mut read = Read::new();
    for constraint in constraints {
        let specification = constraint
            .uml
            .as_ref()
            .and_then(|uml| text(uml, "specification"))
            .unwrap_or_default();
        let mut base = Fields::new();
        base.insert("id".into(), constraint.id.as_str().into());
        base.insert("name".into(), constraint.name.as_str().into());
        base.insert("specification".into(), specification.into());
        if !texts.contains_key(specification) {
            let parsed = match parse_document(specification) {
                Ok(document) => Ok(Rc::new(document)),
                Err(Unread::Problem(problem)) => Err(problem),
                Err(Unread::Stop(stop)) => return Err(stop),
            };
            texts.insert(specification, parsed);
        }
        let declarations = match &texts[specification] {
            Err(at) => Err(json!({ "message": at.message, "line": at.line, "column": at.column })),
            Ok(document) => document
                .contexts
                .iter()
                .enumerate()
                .map(|(at, declared)| {
                    Ok(Declared {
                        constraint,
                        context: context_of(ws, constraint, declared)?,
                        document: document.clone(),
                        at,
                    })
                })
                .collect::<Result<Vec<Declared>, String>>()
                .map_err(|problem| json!({ "message": problem })),
        };
        read.push((base, declarations));
    }
    Ok(read)
}

/// The declarations of the constraints that have some.
fn declarations_of<'w>(read: &Read<'w>) -> Vec<Declared<'w>> {
    read.iter()
        .flat_map(|(_, declared)| declared.iter().flatten().cloned())
        .collect()
}

/// Every constraint of a workspace checked (`checkConstraints`), in the order of the model.
pub(crate) fn check_constraints(ws: &Workspace) -> Result<Vec<Json>, Stop> {
    // First each constraint's text and contexts; then the definitions all of them read; then what
    // each says.
    let read = read_constraints(ws)?;
    if read.is_empty() {
        return Ok(Vec::new());
    }
    let host = Host::new(ws)?;
    let declarations = declarations_of(&read);
    let Definitions {
        instances,
        elements,
        stereotypes,
        mut conflicts,
    } = definitions_of(&host, &declarations)?;
    let instances = shared(instances);
    let checks = Checks {
        host: &host,
        instances: host.layered(
            World::Instances,
            instances.clone(),
            Rc::default(),
            None,
            false,
        ),
        elements: host.layered(
            World::Elements,
            shared(elements),
            Rc::default(),
            None,
            false,
        ),
        stereotypes: stereotypes
            .into_iter()
            .map(|(id, defined)| (id, shared(defined)))
            .collect(),
    };
    let mut calls = match declarations.is_empty() {
        true => Default::default(),
        false => call_checks(&host, &declarations, instances)?,
    };
    let mut said = Vec::new();
    for (mut base, declared) in read {
        let id = base["id"].as_str().unwrap_or_default().to_string();
        match declared {
            Err(problem) => {
                base.insert("problem".into(), problem);
                base.insert("results".into(), json!([]));
            }
            Ok(own) => {
                let mut results = Vec::new();
                for one in &own {
                    checks.results_of(one, &mut results)?;
                }
                results.extend(calls.results.remove(&id).unwrap_or_default());
                if let Some(first) = own.first() {
                    let mut context = Fields::new();
                    if let Some(id) = &first.context.id {
                        context.insert("id".into(), id.as_str().into());
                    }
                    context.insert("name".into(), first.context.name.as_str().into());
                    context.insert("level".into(), first.context.level.said().into());
                    base.insert("context".into(), context.into());
                }
                base.insert("results".into(), results.into());
                for (key, list) in [
                    ("unchecked", calls.unchecked.remove(&id)),
                    ("conflicts", conflicts.remove(&id)),
                ] {
                    if let Some(list) = list {
                        base.insert(key.into(), list.into());
                    }
                }
            }
        }
        said.push(Json::Object(base));
    }
    Ok(said)
}

/// A stereotype a box has and one of its constraints, to be checked on that box.
pub(crate) struct Applied<'a> {
    pub object: &'a str,
    pub stereotype: &'a Stereotype,
    pub specification: &'a str,
}

/// What each constraint of a stereotype says of the box that has it (`checkStereotypeConstraint`):
/// of each invariant, whatever context the text names, as the stereotype's instance on that box,
/// with what the stereotype's definitions define; those of a metaclass are not laid over it.
/// Nothing for a text that does not parse.
pub(crate) fn check_applied(ws: &Workspace, asked: &[Applied]) -> Result<Vec<Vec<Json>>, Stop> {
    if asked.is_empty() {
        return Ok(Vec::new());
    }
    let host = Host::new(ws)?;
    let declarations = declarations_of(&read_constraints(ws)?);
    let defined = definitions_of(&host, &declarations)?.stereotypes;
    let checks = Checks {
        host: &host,
        instances: World::Instances,
        elements: World::Elements,
        stereotypes: defined
            .into_iter()
            .map(|(id, of)| (id, shared(of)))
            .collect(),
    };
    asked.iter().map(|one| checks.of_applied(one)).collect()
}

impl Checks<'_, '_> {
    fn of_applied(&self, asked: &Applied) -> Result<Vec<Json>, Stop> {
        let (host, world) = (self.host, self.elements);
        let document = match parse_document(asked.specification) {
            Ok(document) => document,
            Err(Unread::Problem(_)) => return Ok(Vec::new()),
            Err(Unread::Stop(stop)) => return Err(stop),
        };
        let of = object_of(host.ws, asked.object).zip(host.by_id(world, asked.object));
        let Some((of, element)) = of else {
            return Ok(Vec::new());
        };
        let definitions = self.stereotypes.get(&asked.stereotype.id);
        let definitions = definitions.cloned().unwrap_or_default();
        let stereotype = Rc::new(asked.stereotype.clone());
        let applied = host.applied(element, of, stereotype, definitions, world);
        let clauses = document.contexts.iter().flat_map(|one| &one.clauses);
        clauses
            .filter(|clause| clause.kind == ClauseKind::Inv)
            .map(|clause| self.judge(&document, clause, &applied, world, asked.object))
            .collect()
    }

    fn value(
        &self,
        document: &Document,
        clause: &Clause,
        of: &Object,
        world: World,
    ) -> Result<Value, Stop> {
        let clause_text = document.text(clause.expression).len() as u64;
        self.host.spend(limits::RESULT + clause_text)?;
        let of = Value::Object(of.clone());
        self.host
            .run(document, clause.expression, of, &[], world, 0)
    }

    /// What a clause says of `self`, as a result.
    fn judge(
        &self,
        document: &Document,
        clause: &Clause,
        of: &Object,
        world: World,
        element: &str,
    ) -> Result<Json, Stop> {
        let mut said = result(element, document, clause);
        let value = self.value(document, clause, of, world)?;
        outcome(&mut said, self.host.truth(&value)?);
        Ok(said.into())
    }

    /// A derivation against an object that gives the attribute a slot: the value derived and the
    /// slot's alike.
    fn judge_derivation(
        &self,
        declared: &Declared,
        clause: &Clause,
        property: &Rc<str>,
        of: &Object,
    ) -> Result<Option<Json>, Stop> {
        let host = self.host;
        let slot = host.property(of, property, 0)?;
        if matches!(slot, Value::Undefined | Value::Null) {
            return Ok(None);
        }
        let value = self.value(&declared.document, clause, of, self.instances)?;
        let mut said = result(&host.id_of(of), &declared.document, clause);
        said.insert("derivation".into(), json!({ "property": &**property }));
        let judged = match (&slot, &value) {
            (Value::Invalid(reason), _) | (_, Value::Invalid(reason)) => Err(reason.to_string()),
            (_, Value::Null) => Err(format!(
                "{} has no value",
                declared.document.text(clause.expression)
            )),
            _ => {
                let (derived, is) = (host.print(&value)?, host.print(&slot)?);
                let alike = derived == is;
                if !alike {
                    said["derivation"] =
                        json!({ "property": &**property, "said": is, "value": derived });
                }
                Ok(alike)
            }
        };
        outcome(&mut said, judged);
        Ok(Some(said.into()))
    }

    /// What each element a declaration is about says of its invariants and its derivation.
    fn results_of(&self, declared: &Declared, results: &mut Vec<Json>) -> Result<(), Stop> {
        let host = self.host;
        let context = &declared.context;
        let world = match context.level {
            Level::Instances => self.instances,
            _ => self.elements,
        };
        match context.level {
            Level::Instances | Level::Model => {
                let all: Vec<Object> = (0..host.size(world))
                    .map(|at| host.nth(world, at))
                    .filter(|object| host.is_kind_of(object, &context.name))
                    .collect();
                for clause in declared.clauses(ClauseKind::Inv) {
                    for object in &all {
                        let id = host.id_of(object);
                        results.push(self.judge(&declared.document, clause, object, world, &id)?);
                    }
                }
                if context.level == Level::Instances
                    && let Some((property, _)) = &declared.declaration().property
                {
                    for clause in declared.clauses(ClauseKind::Derive) {
                        for object in &all {
                            results
                                .extend(self.judge_derivation(declared, clause, property, object)?);
                        }
                    }
                }
            }
            Level::Element => {
                let element = context
                    .id
                    .as_deref()
                    .and_then(|id| Some((id, host.by_id(world, id)?)));
                if let Some((id, element)) = element {
                    for clause in declared.clauses(ClauseKind::Inv) {
                        results.push(self.judge(
                            &declared.document,
                            clause,
                            &element,
                            world,
                            id,
                        )?);
                    }
                }
            }
            Level::Stereotype => self.on_each_applied(declared, world, results)?,
        }
        Ok(())
    }

    /// A stereotype's constraint: on each box the stereotype is applied to, as its instance.
    fn on_each_applied(
        &self,
        declared: &Declared,
        world: World,
        results: &mut Vec<Json>,
    ) -> Result<(), Stop> {
        let host = self.host;
        let profiles = profiles_of(host.ws);
        let id = declared.context.id.as_deref().unwrap_or_default();
        let stereotype: Option<Rc<Stereotype>> = profiles
            .iter()
            .flat_map(|profile| &profile.stereotypes)
            .find(|one| one.id == id)
            .map(|one| Rc::new(one.clone()));
        let Some(stereotype) = stereotype else {
            return Ok(());
        };
        let definitions = self.stereotypes.get(id).cloned().unwrap_or_default();
        for of in &host.ws.model.objects {
            let is_applied = of
                .uml
                .as_ref()
                .and_then(|uml| uml.get("stereotypes"))
                .and_then(Json::as_array)
                .into_iter()
                .flatten()
                .filter_map(Json::as_str)
                .any(|name| {
                    stereotype_for(host.ws, &of.id, name, &profiles).is_some_and(|one| one.id == id)
                });
            let element = host.by_id(world, &of.id);
            let Some(element) = element.filter(|_| is_applied) else {
                continue;
            };
            let applied = host.applied(element, of, stereotype.clone(), definitions.clone(), world);
            for clause in declared.clauses(ClauseKind::Inv) {
                results.push(self.judge(&declared.document, clause, &applied, world, &of.id)?);
            }
        }
        Ok(())
    }
}
