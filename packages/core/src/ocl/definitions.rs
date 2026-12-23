//! The definitions of a workspace's constraints (`oclDefinitions.ts`; OCL 2.4, 7.4.4): each for the
//! objects of its context, whichever constraint it stands in. One that takes the name of a feature
//! of its classifier, or of an earlier definition of its context, is not read, and says so.

use std::collections::HashMap;
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};

use super::check::{Context, Declared, Level};
use super::limits::Stop;
use super::objects::{
    DefinedFor, Definition, Host, World, general_names, is_classifier, list, lower_first,
    metaclass, object_of, text,
};
use super::parse::ClauseKind;
use crate::model::{ModelObject, Workspace};
use crate::session::checks::uml::metaclass_name;

#[derive(Default)]
pub(crate) struct Definitions {
    /// For the objects of the object diagrams.
    pub instances: Vec<Definition>,
    /// For the boxes and connections of the model.
    pub elements: Vec<Definition>,
    /// For the instance of each stereotype, by the stereotype's box.
    pub stereotypes: IndexMap<String, Vec<Definition>>,
    /// Of each constraint, by its id: what of its definitions is not read, and why.
    pub conflicts: HashMap<String, Vec<String>>,
}

const SHADOWS: &str = "a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)";

/// A context as the hints name it: `Class 'Account'`; a metaclass of UML by its name.
fn context_name(ws: &Workspace, context: &Context) -> String {
    let id = context.id.as_deref();
    if let Some(of) = id.and_then(|id| object_of(ws, id)) {
        let what = metaclass(of.uml.as_ref()).map_or("Box".into(), metaclass_name);
        return format!("{what} '{}'", of.name);
    }
    let line = ws
        .model
        .connections
        .iter()
        .find(|c| Some(c.id.as_str()) == id);
    match line {
        Some(c) => {
            let what = metaclass(c.uml.as_ref()).map_or("Relationship".into(), metaclass_name);
            format!("{what} '{}'", c.label.as_deref().unwrap_or(&c.id))
        }
        None => context.name.clone(),
    }
}

fn rows<'v>(of: &'v ModelObject, key: &str) -> impl Iterator<Item = &'v str> {
    of.uml
        .as_ref()
        .map_or(&[][..], |uml| list(uml, key))
        .iter()
        .filter_map(|row| text(row, "name"))
}

/// The names of a classifier's features: its attributes and operations and those of the classes it
/// specializes, and the ends its associations reach.
fn feature_names(ws: &Workspace, id: &str) -> IndexSet<String> {
    let generals = general_names(ws, Some(id));
    let classes: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(|o| generals.contains(o.name.as_str()) && is_classifier(metaclass(o.uml.as_ref())))
        .collect();
    let mut names: IndexSet<String> = classes
        .iter()
        .flat_map(|of| rows(of, "attributes").chain(rows(of, "operations")))
        .map(str::to_string)
        .collect();
    for association in &ws.model.connections {
        let Some(uml) = &association.uml else {
            continue;
        };
        if text(uml, "metaclass") != Some("Association") {
            continue;
        }
        let mut reach = |from: &str, far: &str, to: &str| {
            if classes.iter().any(|o| o.id == from) {
                let role = uml.get(far).and_then(|end| text(end, "role"));
                names.insert(role.map_or_else(
                    || lower_first(object_of(ws, to).map_or("", |o| &o.name)),
                    str::to_string,
                ));
            }
        };
        reach(&association.from, "target", &association.to);
        reach(&association.to, "source", &association.from);
    }
    names
}

/// Whether a box of the model has a property of a definition's name.
fn is_shadowed(host: &Host, definition: &Definition) -> Result<bool, Stop> {
    for at in 0..host.size(World::Elements) {
        let element = host.nth(World::Elements, at);
        if host.is_defined_for(definition, &element)
            && !host.property(&element, &definition.name, 0)?.is_undefined()
        {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Every definition of the workspace's constraints, for the world it is read in, and what of them
/// is not read.
pub(crate) fn definitions_of(host: &Host, declarations: &[Declared]) -> Result<Definitions, Stop> {
    let ws = host.ws;
    let mut found = Definitions::default();
    let mut first: HashMap<String, &str> = HashMap::new();
    for declared in declarations {
        let context = &declared.context;
        for clause in &declared.declaration().clauses {
            let (ClauseKind::Def, Some(name)) = (clause.kind, &clause.name) else {
                continue;
            };
            let id = context.id.as_deref();
            let definition = Definition {
                name: name.clone(),
                parameters: clause.parameters.clone(),
                document: declared.document.clone(),
                expression: clause.expression,
                of: match context.level {
                    Level::Instances | Level::Model => {
                        DefinedFor::Kind(context.name.as_str().into())
                    }
                    Level::Stereotype => DefinedFor::Any,
                    Level::Element => DefinedFor::Element(id.unwrap_or_default().into()),
                },
            };
            let shadows = match context.level {
                Level::Instances => id.is_some_and(|id| feature_names(ws, id).contains(&**name)),
                // A feature of a stereotype is a tag.
                Level::Stereotype => id
                    .and_then(|id| object_of(ws, id))
                    .is_some_and(|of| rows(of, "attributes").any(|tag| tag == &**name)),
                Level::Model | Level::Element => is_shadowed(host, &definition)?,
            };
            let mut conflict = |reason: String| {
                found
                    .conflicts
                    .entry(declared.constraint.id.clone())
                    .or_default()
                    .push(format!("defines {name}, {reason}"));
            };
            if shadows {
                conflict(format!(
                    "which {} has: {SHADOWS}",
                    context_name(ws, context)
                ));
                continue;
            }
            let key = format!(
                "{} {} {name}",
                context.level.said(),
                id.unwrap_or(&context.name)
            );
            if let Some(earlier) = first.get(&key) {
                conflict(format!(
                    "which Constraint '{earlier}' defines already: the first definition is what is read"
                ));
                continue;
            }
            first.insert(key, &declared.constraint.name);
            match context.level {
                Level::Instances => found.instances.push(definition),
                Level::Stereotype => found
                    .stereotypes
                    .entry(id.unwrap_or_default().into())
                    .or_default()
                    .push(definition),
                Level::Model | Level::Element => found.elements.push(definition),
            }
        }
    }
    Ok(found)
}

/// The definitions as every world shares them.
pub(crate) fn shared(definitions: Vec<Definition>) -> Rc<Vec<Definition>> {
    Rc::new(definitions)
}
