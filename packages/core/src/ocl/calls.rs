//! The constraints that run where a sequence diagram's messages reach an object of an object diagram
//! (`oclCalls.ts`): the pre- and postconditions and bodies of an operation at its calls, an initial
//! value at a create message, each invariant again after a call that changed what it reads.
//!
//! The calls of each sequence diagram run in order, each on the state the earlier ones left. A state
//! says of an object what the calls so far determined of its properties, and why any other is not
//! known. What each rule is for, the reference says; this is it, step for step.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};
use serde_json::{Value as Json, json};

use super::check::{Context, Declared, Fields, Level, outcome, result};
use super::evaluate::holds_object;
use super::limits::{self, Stop};
use super::objects::{
    Definition, End, Host, ObjectState, READS_AFTER, Reads, State, Unknown, World, general_names,
    generalization_chain, is_classifier, list, literal_value, metaclass, object_of, text,
};
use super::parse::{Clause, ClauseKind, Document, Id, Node, Op, Variable};
use super::value::{Object, Value};
use crate::imported_interactions::ref_target;
use crate::interactions::{
    Fields as Message, combined, fragments_of, interaction_of, is_message, lifeline_object,
    lifelines_of, messages, operands_of, shaped,
};
use crate::js;
use crate::uml_data::array_index;

/// What the calls say, by constraint id: results in their order, and what is not checked and why.
#[derive(Default)]
pub(crate) struct CallChecks {
    pub results: HashMap<String, Vec<Json>>,
    pub unchecked: HashMap<String, Vec<String>>,
}

/// An operation of a constraint's context, with what runs at its calls.
struct Operation<'w> {
    declared: Declared<'w>,
    qualified: String,
    parameters: Vec<Variable>,
    return_type: Option<Rc<str>>,
    /// The places of its pre- and postconditions and bodies among the clauses.
    clauses: Vec<usize>,
}

/// An attribute of a constraint's context with its initial values.
struct Initial<'w> {
    declared: Declared<'w>,
    property: Rc<str>,
}

/// An interaction use a call was reached through: where it stands, which fragment, what it says.
#[derive(Clone)]
struct Use {
    interaction: String,
    fragment: String,
    text: String,
}

/// Where a walk is: in which interaction, through which uses, with which messages outside at its gates.
struct Place<'w> {
    id: &'w str,
    interaction: &'w Json,
    messages: Vec<&'w Message>,
    stack: Vec<&'w str>,
    via: Vec<Use>,
    gates: HashMap<&'w str, &'w Message>,
    /// The messages into a ref that bind to one inside it: no calls of their own here.
    passing: HashSet<*const Message>,
}

struct Calls<'h, 'w> {
    host: &'h Host<'w>,
    definitions: Rc<Vec<Definition>>,
    operations: IndexMap<String, Vec<Operation<'w>>>,
    initials: Vec<Initial<'w>>,
    invariants: Vec<Declared<'w>>,
    /// The classes whose objects a message names: the classifiers but the types of values.
    classes: HashSet<&'w str>,
    called: RefCell<HashSet<(usize, usize)>>,
    created: RefCell<HashSet<usize>>,
    checks: RefCell<CallChecks>,
}

fn said<'v>(of: &'v Message, key: &str) -> Option<&'v str> {
    of.get(key).and_then(Json::as_str)
}

fn inside(operand: &Json) -> &[Json] {
    list(operand, "fragments")
}

/// A gate of a message: its name when it is on this end, of a ref (its id) or formal.
fn gate<'v>(message: &'v Message, end: &str, of: Option<&str>) -> Option<&'v str> {
    let gate = message.get("gate")?;
    (text(gate, "end") == Some(end) && text(gate, "ref") == of).then(|| text(gate, "name"))?
}

/// Whether an interaction is one the core walks: as the model writes it, with the parts the calls read.
fn walkable(interaction: &Json) -> bool {
    let fields = |of: &Message| {
        let well = |key: &str| of.get(key).is_none_or(Json::is_string);
        match is_message(of) {
            true => of.get("gate").is_none_or(|gate| {
                text(gate, "name").is_some()
                    && matches!(text(gate, "end"), Some("from" | "to"))
                    && gate.get("ref").is_none_or(Json::is_string)
            }),
            false => {
                well("interaction")
                    && matches!(
                        said(of, "operator"),
                        Some("alt" | "opt" | "loop" | "par" | "break" | "critical" | "ref")
                    )
            }
        }
    };
    let fragments = fragments_of(interaction);
    shaped(interaction).is_ok()
        && messages(fragments).into_iter().all(fields)
        && combined(fragments).into_iter().all(fields)
}

// ---------------------------------------------------------------------------------------------
// What a message says.

/// A name at the start of a text, and what follows it.
fn identifier(text: &str) -> Option<(&str, &str)> {
    let end = text
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .unwrap_or(text.len());
    (end > 0 && !text.starts_with(|c: char| c.is_ascii_digit())).then(|| text.split_at(end))
}

fn after_spaces(text: &str) -> &str {
    text.trim_start_matches(js::is_space)
}

/// The name of the operation a message calls: its operation, else its text's (`r = withdraw(30)` calls withdraw).
fn called_operation(message: &Message) -> Option<&str> {
    if let Some(operation) = said(message, "operation") {
        return Some(operation);
    }
    let of = |text| {
        let (name, rest) = identifier(text)?;
        let rest = after_spaces(rest);
        (rest.is_empty() || rest.starts_with('(')).then_some(name)
    };
    let text = after_spaces(said(message, "text")?);
    let assigned = identifier(text)
        .and_then(|(_, rest)| after_spaces(rest).strip_prefix('='))
        .and_then(|rest| of(after_spaces(rest)));
    assigned.or_else(|| of(text))
}

/// The parts of a list split at its separators that stand outside brackets and quotes.
fn split_top_level(text: &str, separator: char) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_i64;
    let mut quote = None;
    let mut from = 0;
    for (at, c) in text.char_indices() {
        if let Some(open) = quote {
            if c == open {
                quote = None;
            }
            continue;
        }
        match c {
            '\'' | '"' => quote = Some(c),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth -= 1,
            c if c == separator && depth == 0 => {
                parts.push(&text[from..at]);
                from = at + 1;
            }
            _ => {}
        }
    }
    parts.push(&text[from..]);
    parts
}

/// `/\((.*)\)\s*$/s`: what stands between the first bracket and the last, which ends the text.
fn in_brackets(text: &str) -> Option<&str> {
    let bare = text.trim_end_matches(js::is_space).strip_suffix(')')?;
    bare.find('(').map(|at| &bare[at + 1..])
}

/// `name = value`, as an argument is given by name; not `a == b`.
fn named_argument(part: &str) -> Option<(&str, &str)> {
    let (name, rest) = identifier(part)?;
    let value = after_spaces(rest).strip_prefix('=')?;
    (!value.starts_with('=')).then(|| (name, js::trim(value)))
}

/// `/^([+-]?\d+(\.\d+)?|'.*'|".*"|true|false|null)$/s`.
fn is_literal(said: &str) -> bool {
    let quoted = |q: char| said.strip_prefix(q).is_some_and(|rest| rest.ends_with(q));
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    let number = said.strip_prefix(['+', '-']).unwrap_or(said);
    let is_number = match number.split_once('.') {
        Some((whole, part)) => digits(whole) && digits(part),
        None => digits(number),
    };
    is_number || quoted('\'') || quoted('"') || matches!(said, "true" | "false" | "null")
}

/// The parts of an expression joined by its top-level `and`s, from the left.
fn conjuncts(document: &Document, expression: Id) -> Vec<Id> {
    let mut parts = Vec::new();
    let mut left = vec![expression];
    while let Some(id) = left.pop() {
        match document.node(id) {
            Node::Binary {
                op: Op::And,
                left: first,
                right,
            } => left.extend([*right, *first]),
            _ => parts.push(id),
        }
    }
    parts
}

/// The attribute `attr = e` or `self.attr = e` sets, and `e`; nothing for any other form.
fn equation(document: &Document, part: Id) -> Option<(&Rc<str>, Id)> {
    let Node::Binary {
        op: Op::Equal,
        left,
        right,
    } = document.node(part)
    else {
        return None;
    };
    let is_self = |id: Id| matches!(document.node(id), Node::Variable { name, pre: false } if &**name == "self");
    match document.node(*left) {
        Node::Variable { name, pre: false } if &**name != "self" => Some((name, *right)),
        Node::Property {
            source,
            name,
            pre: false,
        } if is_self(*source) => Some((name, *right)),
        _ => None,
    }
}

fn fragment_reason(operator: &str) -> &'static str {
    match operator {
        "alt" => "the model does not say which of its operands runs",
        "loop" => "the model does not say how often it runs",
        "par" => "the model does not say in which order its operands run",
        _ => "the model does not say whether it runs",
    }
}

/// What runs at the messages of every sequence diagram of the workspace, and what of it is not checked.
pub(crate) fn call_checks<'w>(
    host: &Host<'w>,
    declarations: &[Declared<'w>],
    definitions: Rc<Vec<Definition>>,
) -> Result<CallChecks, Stop> {
    let ws = host.ws;
    let mut calls = Calls {
        host,
        definitions,
        operations: IndexMap::new(),
        initials: Vec::new(),
        invariants: Vec::new(),
        classes: HashSet::new(),
        called: RefCell::default(),
        created: RefCell::default(),
        checks: RefCell::default(),
    };
    for declared in declarations {
        calls.declare(declared);
    }
    if calls.operations.is_empty() && calls.initials.is_empty() && calls.invariants.is_empty() {
        return Ok(calls.checks.into_inner());
    }
    calls.classes = ws
        .model
        .objects
        .iter()
        .filter(|o| {
            let what = metaclass(o.uml.as_ref());
            is_classifier(what)
                && !matches!(what, Some("Enumeration" | "DataType" | "PrimitiveType"))
        })
        .map(|o| o.name.as_str())
        .collect();
    if let Some(all) = &ws.interactions {
        if !all.values().all(walkable) {
            return Err(limits::ODD_INTERACTION);
        }
        // `Object.entries`: ids that are numbers first, as JavaScript keeps them.
        let mut ids: Vec<&String> = all.keys().collect();
        ids.sort_by_key(|id| array_index(id).map_or((1, 0), |n| (0, n)));
        for id in ids {
            let place = calls.place(id, &all[id], vec![id], Vec::new(), HashMap::new())?;
            calls.walk(&place, fragments_of(&all[id]), State::default())?;
        }
    }
    let mut unchecked = Vec::new();
    for (at, specs) in calls.operations.values().enumerate() {
        for (which, spec) in specs.iter().enumerate() {
            if !calls.called.borrow().contains(&(at, which)) {
                unchecked.push((
                    spec.declared.constraint.id.clone(),
                    format!("no sequence diagram calls {}", spec.qualified),
                ));
            }
        }
    }
    for (at, spec) in calls.initials.iter().enumerate() {
        if !calls.created.borrow().contains(&at) {
            unchecked.push((
                spec.declared.constraint.id.clone(),
                format!(
                    "no sequence diagram creates an object of {}",
                    spec.declared.context.name
                ),
            ));
        }
    }
    for (id, reason) in unchecked {
        calls.not_checked(&id, reason);
    }
    Ok(calls.checks.into_inner())
}

impl<'w> Calls<'_, 'w> {
    fn push(&self, constraint: &str, result: Fields) {
        self.checks
            .borrow_mut()
            .results
            .entry(constraint.to_string())
            .or_default()
            .push(result.into());
    }

    fn not_checked(&self, constraint: &str, reason: String) {
        let mut checks = self.checks.borrow_mut();
        let said = checks.unchecked.entry(constraint.to_string()).or_default();
        if !said.contains(&reason) {
            said.push(reason);
        }
    }

    /// What of a declaration runs at calls: its operation's clauses, its initial values, its invariants.
    fn declare(&mut self, declared: &Declared<'w>) {
        let document = declared.document.clone();
        let declaration = &document.contexts[declared.at];
        let context = &declared.context;
        let id = &declared.constraint.id;
        let is_class = context.level == Level::Instances;
        let class = if is_class { &context.name } else { "Class" };
        let clauses: Vec<usize> = (0..declaration.clauses.len())
            .filter(|at| {
                matches!(
                    declaration.clauses[*at].kind,
                    ClauseKind::Pre | ClauseKind::Post | ClauseKind::Body
                )
            })
            .collect();
        if let Some(first) = clauses.first() {
            match &declaration.operation {
                Some(operation) if is_class => {
                    let own = context
                        .id
                        .as_deref()
                        .and_then(|id| object_of(self.host.ws, id))
                        .and_then(|of| of.uml.as_ref())
                        .and_then(|uml| {
                            list(uml, "operations")
                                .iter()
                                .find(|one| text(one, "name") == Some(&operation.name))
                        });
                    let parameters = match own {
                        // As its context declares them, else as the class has them.
                        Some(own) if operation.parameters.is_empty() => list(own, "parameters")
                            .iter()
                            .filter(|p| text(p, "direction") != Some("out"))
                            .map(|p| Variable {
                                name: text(p, "name").unwrap_or_default().into(),
                                of_type: text(p, "type").map(Into::into),
                            })
                            .collect(),
                        _ => operation.parameters.clone(),
                    };
                    let return_type = operation
                        .return_type
                        .clone()
                        .or_else(|| own.and_then(|own| text(own, "returnType")).map(Into::into));
                    self.operations
                        .entry(operation.name.to_string())
                        .or_default()
                        .push(Operation {
                            declared: declared.clone(),
                            qualified: format!("{}::{}", context.name, operation.name),
                            parameters,
                            return_type,
                            clauses,
                        });
                }
                _ => {
                    let what = match declaration.clauses[*first].kind {
                        ClauseKind::Pre => "a precondition",
                        ClauseKind::Post => "a postcondition",
                        _ => "a body",
                    };
                    self.not_checked(
                        id,
                        format!("{what} needs its operation, context {class}::op(…)"),
                    );
                }
            }
        }
        if declared.clauses(ClauseKind::Init).next().is_some() {
            match &declaration.property {
                Some((property, _)) if is_class => self.initials.push(Initial {
                    declared: declared.clone(),
                    property: property.clone(),
                }),
                _ => self.not_checked(
                    id,
                    format!(
                        "an initial value needs its attribute, context {class}::attribute : Type"
                    ),
                ),
            }
        }
        if is_class && declared.clauses(ClauseKind::Inv).next().is_some() {
            self.invariants.push(declared.clone());
        }
    }

    fn instance(&self, id: &str) -> Option<usize> {
        self.host.instances().place(id)
    }

    fn name_of<'a>(&'a self, id: &'a str) -> &'a str {
        object_of(self.host.ws, id).map_or(id, |o| &o.name)
    }

    /// Whether a lifeline of a box is of a context: an object of the class, or the class or one that
    /// specializes it.
    fn applies(&self, to: &str, context: &Context) -> bool {
        match self.instance(to) {
            Some(at) => self.host.is_kind_of(&Object::Instance(at), &context.name),
            None => object_of(self.host.ws, to).is_some_and(|of| {
                is_classifier(metaclass(of.uml.as_ref()))
                    && general_names(self.host.ws, Some(&of.id)).contains(context.name.as_str())
            }),
        }
    }

    /// The operations of the constraints a message calls, by their places in the list of its name.
    fn specs(&self, message: &Message) -> Vec<(usize, usize)> {
        let to = said(message, "to").unwrap_or_default();
        let Some((at, _, specs)) =
            called_operation(message).and_then(|name| self.operations.get_full(name))
        else {
            return Vec::new();
        };
        (0..specs.len())
            .filter(|which| self.applies(to, &specs[*which].declared.context))
            .map(|which| (at, which))
            .collect()
    }

    /// Whether a message calls a query of its receiver: one that says isQuery, or one with a body.
    fn is_query(&self, message: &Message) -> bool {
        let to = said(message, "to").unwrap_or_default();
        let (Some(name), Some(at)) = (called_operation(message), self.instance(to)) else {
            return false;
        };
        let has_body = self.specs(message).into_iter().any(|(name, which)| {
            let spec = &self.operations[name][which];
            spec.declared.clauses(ClauseKind::Body).next().is_some()
        });
        if has_body {
            return true;
        }
        // The operation of that name its class has, or the nearest class it specializes.
        let ws = self.host.ws;
        let class = self.host.type_of(&Object::Instance(at));
        let of = ws
            .model
            .objects
            .iter()
            .find(|o| o.name == class && is_classifier(metaclass(o.uml.as_ref())));
        of.is_some_and(|of| {
            generalization_chain(ws, &of.id)
                .into_iter()
                .filter_map(|o| o.uml.as_ref())
                .flat_map(|uml| list(uml, "operations"))
                .find(|one| text(one, "name") == Some(name))
                .is_some_and(|one| one.get("isQuery") == Some(&Json::Bool(true)))
        })
    }

    /// The interaction a ref refers to, by its id; none when it names none.
    fn referred(&self, fragment: &'w Message) -> Result<Option<(&'w str, &'w Json)>, Stop> {
        let Some(id) = said(fragment, "interaction") else {
            return Ok(None);
        };
        let found = interaction_of(self.host.ws, id).map_err(|_| limits::INHERITED)?;
        Ok(found.map(|interaction| (id, interaction)))
    }

    /// The objects a call among these fragments changes, however deep, through interaction uses too.
    fn changed_in(
        &self,
        fragments: &'w [Json],
        interaction: &'w Json,
        seen: &[&'w str],
    ) -> Result<IndexSet<usize>, Stop> {
        if seen.len() > limits::USES {
            return Err(limits::TOO_DEEP_TO_RUN);
        }
        let mut changed = IndexSet::new();
        for fragment in fragments.iter().filter_map(Json::as_object) {
            self.host.spend(limits::NODE)?;
            if is_message(fragment) {
                if matches!(said(fragment, "kind"), Some("sync" | "async"))
                    && let Some(at) = said(fragment, "to").and_then(|to| self.instance(to))
                    && !self.is_query(fragment)
                {
                    changed.insert(at);
                }
            } else if said(fragment, "operator") == Some("ref") {
                changed.extend(self.referred_changes(fragment, interaction, seen)?);
            } else {
                for operand in operands_of(fragment) {
                    changed.extend(self.changed_in(inside(operand), interaction, seen)?);
                }
            }
        }
        Ok(changed)
    }

    fn referred_changes(
        &self,
        fragment: &'w Message,
        interaction: &'w Json,
        seen: &[&'w str],
    ) -> Result<IndexSet<usize>, Stop> {
        if let Some((id, referred)) = self.referred(fragment)?
            && !seen.contains(&id)
        {
            let seen = [seen, &[id]].concat();
            return self.changed_in(fragments_of(referred), referred, &seen);
        }
        Ok(covered_lifelines(interaction, fragment)
            .into_iter()
            .filter_map(|id| self.instance(id))
            .collect())
    }

    /// The objects that are, or may be, at the other end of an end of an object: their end of that
    /// association, not known from here on, and why; the rest of them as it was.
    fn loosen(
        &self,
        next: &mut HashMap<usize, Rc<ObjectState>>,
        at: usize,
        end: &End,
        reason: &dyn Fn(usize) -> Option<String>,
    ) -> Result<(), Stop> {
        let instances = self.host.instances();
        self.host.spend(limits::ITEM * instances.len() as u64)?;
        for other in 0..instances.len() {
            let theirs = instances.ends(other).get(&end.opposite);
            if other == at || theirs.map(|one| one.association) != Some(end.association) {
                continue;
            }
            let Some(why) = reason(other) else {
                continue;
            };
            let mut state = next
                .get(&other)
                .map_or_else(ObjectState::default, |s| (**s).clone());
            state.known.remove(end.opposite.as_str());
            state.ends.insert(end.opposite.clone(), why);
            next.insert(other, Rc::new(state));
        }
        Ok(())
    }

    /// Nothing known of these objects, and why; nor of the other end of their links.
    fn forget(
        &self,
        state: &State,
        all: &IndexSet<usize>,
        unknown: Unknown,
    ) -> Result<State, Stop> {
        let mut next = (**state).clone();
        for at in all {
            let forgotten = ObjectState {
                unknown: Some(unknown.clone()),
                ..ObjectState::default()
            };
            next.insert(*at, Rc::new(forgotten));
        }
        for at in all {
            for end in self.host.instances().ends(*at).values() {
                self.loosen(&mut next, *at, end, &|other| {
                    (!all.contains(&other)).then(|| unknown(&end.opposite))
                })?;
            }
        }
        Ok(Rc::new(next))
    }

    /// A value as a message writes it: of a class's type, the object of that name in a world.
    fn read(&self, world: World, written: &str, of_type: Option<&str>) -> Value {
        let Some(class) = of_type.filter(|name| self.classes.contains(name)) else {
            return literal_value(written, of_type, None);
        };
        let said = js::trim(written);
        if said == "null" {
            return Value::Null;
        }
        self.host
            .ws
            .model
            .objects
            .iter()
            .filter(|o| o.name == said)
            .filter_map(|o| self.host.by_id(world, &o.id))
            .find(|object| self.host.is_kind_of(object, class))
            .map_or_else(
                || {
                    Value::invalid(format!(
                        "{said} is no object of {class} in the object diagrams"
                    ))
                },
                Value::Object,
            )
    }

    /// The arguments of a call as UML writes a message (`withdraw(30)`, `withdraw(amount = 30)`),
    /// bound to the parameters; `-` or none says nothing.
    fn arguments(
        &self,
        world: World,
        message: &Message,
        parameters: &[Variable],
    ) -> Vec<(Rc<str>, Value)> {
        let written = in_brackets(said(message, "text").unwrap_or_default())
            .filter(|inside| !js::trim(inside).is_empty())
            .map(|inside| split_top_level(inside, ','))
            .unwrap_or_default();
        let mut named = HashMap::new();
        let mut positional = Vec::new();
        for part in written.into_iter().map(js::trim) {
            match named_argument(part) {
                Some((name, value)) => {
                    named.insert(name, value);
                }
                None => positional.push(part),
            }
        }
        parameters
            .iter()
            .enumerate()
            .map(|(at, parameter)| {
                let value = named.get(&*parameter.name).or(positional.get(at));
                let value = match value {
                    None | Some(&"-" | &"") => {
                        Value::invalid(format!("the call does not say {}", parameter.name))
                    }
                    Some(said) => self.read(world, said, parameter.of_type.as_deref()),
                };
                (parameter.name.clone(), value)
            })
            .collect()
    }

    /// What a reply says its call returns: after its colon (`withdraw: 70`), or the reply alone when
    /// it is a literal (`70`).
    fn reply_value(&self, world: World, reply: Option<&Message>, of_type: Option<&str>) -> Value {
        let missing = || Value::invalid("the call has no reply that says its result");
        let Some(written) = reply.and_then(|reply| said(reply, "text")) else {
            return missing();
        };
        let parts = split_top_level(written, ':');
        let said = js::trim(match parts[..] {
            [_] => written,
            _ => parts[parts.len() - 1],
        });
        if (parts.len() == 1 && !is_literal(said)) || said.is_empty() {
            return missing();
        }
        self.read(world, said, of_type)
    }

    /// The messages into a ref through its actual gates that bind to a message of the interaction it
    /// refers to through its formal gate of the same name, by the gate's name.
    fn gates_into(
        &self,
        fragment: &'w Message,
        interaction: &'w Json,
    ) -> Result<HashMap<&'w str, &'w Message>, Stop> {
        let mut bound = HashMap::new();
        let Some((_, referred)) = self.referred(fragment)? else {
            return Ok(bound);
        };
        let formal: HashSet<&str> = messages(fragments_of(referred))
            .into_iter()
            .filter_map(|one| gate(one, "from", None))
            .collect();
        for one in messages(fragments_of(interaction)) {
            if let Some(name) = gate(one, "to", said(fragment, "id"))
                && formal.contains(name)
            {
                bound.entry(name).or_insert(one);
            }
        }
        Ok(bound)
    }

    fn place(
        &self,
        id: &'w str,
        interaction: &'w Json,
        stack: Vec<&'w str>,
        via: Vec<Use>,
        gates: HashMap<&'w str, &'w Message>,
    ) -> Result<Place<'w>, Stop> {
        if via.len() > limits::USES {
            return Err(limits::TOO_DEEP_TO_RUN);
        }
        let fragments = fragments_of(interaction);
        let mut passing = HashSet::new();
        for fragment in combined(fragments) {
            let to = said(fragment, "interaction").unwrap_or_default();
            if said(fragment, "operator") == Some("ref") && !stack.contains(&to) {
                let bound = self.gates_into(fragment, interaction)?;
                passing.extend(bound.into_values().map(std::ptr::from_ref));
            }
        }
        Ok(Place {
            id,
            interaction,
            messages: messages(fragments),
            stack,
            via,
            gates,
            passing,
        })
    }

    /// Where a call stands, as a result says it: `call`.
    fn whereabouts(&self, place: &Place, message: &Message) -> Result<Json, Stop> {
        self.host
            .spend(limits::RESULT + limits::USE * place.via.len() as u64)?;
        let outside = place.outside(message);
        let mut call = Fields::new();
        let id = |of: &Message| Json::from(said(of, "id"));
        call.insert("interaction".into(), place.id.into());
        call.insert("message".into(), id(message));
        let text = said(outside.unwrap_or(message), "text");
        call.insert("text".into(), text.into());
        if !place.via.is_empty() {
            let via = place.via.iter().map(|one| {
                let mut said = Fields::new();
                said.insert("interaction".into(), one.interaction.as_str().into());
                said.insert("fragment".into(), one.fragment.as_str().into());
                said.insert("text".into(), one.text.as_str().into());
                Json::Object(said)
            });
            call.insert("via".into(), via.collect());
        }
        if let Some(outside) = outside {
            let mut gated = Fields::new();
            gated.insert("name".into(), gate(message, "from", None).into());
            gated.insert("message".into(), id(outside));
            call.insert("gate".into(), gated.into());
        }
        Ok(call.into())
    }

    /// Every invariant again on the state a call left, where it reads a property of an object the
    /// call changed.
    fn recheck(
        &self,
        place: &Place,
        message: &Message,
        state: &State,
        after: &State,
    ) -> Result<(), Stop> {
        let host = self.host;
        let moved: HashSet<usize> = after
            .iter()
            .filter(|(at, now)| state.get(*at).is_none_or(|then| !Rc::ptr_eq(then, now)))
            .map(|(at, _)| *at)
            .collect();
        if moved.is_empty() || self.invariants.is_empty() {
            return Ok(());
        }
        // What a state says of a property: its value, why it is not known, or else the object diagram's.
        let says = |at: usize, state: &State, property: &Rc<str>| -> Result<Option<String>, Stop> {
            let state = state.get(&at);
            if let Some(known) = state.and_then(|state| state.known.get(property)) {
                return Ok(Some(format!("= {}", host.print(known)?)));
            }
            if let Some(why) = state.and_then(|state| state.why(property)) {
                return Ok(Some(why));
            }
            Ok(match host.property(&Object::Instance(at), property, 0)? {
                Value::Undefined => None,
                own => Some(format!("= {}", host.print(&own)?)),
            })
        };
        let world = host.layered(
            World::Instances,
            self.definitions.clone(),
            after.clone(),
            None,
            true,
        );
        for declared in &self.invariants {
            for clause in declared.clauses(ClauseKind::Inv) {
                for at in 0..host.size(world) {
                    let object = host.nth(world, at);
                    if !host.is_kind_of(&object, &declared.context.name) {
                        continue;
                    }
                    let before = host.reads.replace(Some(Reads::new()));
                    let value = host.run(
                        &declared.document,
                        clause.expression,
                        Value::Object(object),
                        &[],
                        world,
                        0,
                    )?;
                    let judged = host.truth(&value)?;
                    let reads = host.reads.replace(before).unwrap_or_default();
                    let mut changed = false;
                    for (at, property) in &reads {
                        changed = moved.contains(at)
                            && says(*at, after, property)? != says(*at, state, property)?;
                        if changed {
                            break;
                        }
                    }
                    if changed {
                        let id = host.instances().id(at);
                        let mut said = result(id, &declared.document, clause);
                        said.insert("call".into(), self.whereabouts(place, message)?);
                        outcome(&mut said, judged);
                        self.push(&declared.constraint.id, said);
                    }
                }
            }
        }
        Ok(())
    }

    /// What a result at a call says of where it is: the element, the clause, which operation, which call.
    fn at_call(
        &self,
        place: &Place,
        message: &Message,
        spec: &Operation,
        clause: &Clause,
    ) -> Result<Fields, Stop> {
        let to = said(message, "to").unwrap_or_default();
        let mut base = result(to, &spec.declared.document, clause);
        self.host
            .spend(spec.declared.document.text(clause.expression).len() as u64)?;
        base.insert("operation".into(), spec.qualified.as_str().into());
        base.insert("kind".into(), clause.kind.said().into());
        base.insert("outcome".into(), "undecided".into());
        base.insert("call".into(), self.whereabouts(place, message)?);
        Ok(base)
    }

    fn call(&self, place: &Place<'w>, message: &'w Message, state: &State) -> Result<State, Stop> {
        let host = self.host;
        host.spend(limits::CALL + limits::KEPT * state.len() as u64)?;
        let to = said(message, "to").unwrap_or_default();
        let written = said(message, "text").unwrap_or_default();
        let specs = self.specs(message);
        self.called.borrow_mut().extend(&specs);
        let specs: Vec<&Operation> = specs
            .into_iter()
            .map(|(name, which)| &self.operations[name][which])
            .collect();
        let clauses = |spec: &Operation, pre: bool| -> Vec<usize> {
            let all = &spec.declared.declaration().clauses;
            let wanted = |at: &usize| (all[*at].kind == ClauseKind::Pre) == pre;
            spec.clauses.iter().copied().filter(wanted).collect()
        };
        let Some(at) = self.instance(to) else {
            for spec in specs {
                for clause in &spec.clauses {
                    let clause = &spec.declared.declaration().clauses[*clause];
                    let mut said = self.at_call(place, message, spec, clause)?;
                    let reason = format!(
                        "{} is a class, not an object of an object diagram",
                        self.name_of(to)
                    );
                    outcome(&mut said, Err(reason));
                    self.push(spec.constraint(), said);
                }
            }
            return Ok(state.clone());
        };
        let instances = host.instances();
        let before = self.world(state, None);
        let receiver = host.nth(before, at);
        let reply = place.reply_of(message);
        // A call in from a formal gate takes its arguments from the message outside it binds to.
        let outside = place.outside(message).unwrap_or(message);
        struct Bound<'s, 'w> {
            spec: &'s Operation<'w>,
            variables: Vec<(Rc<str>, Value)>,
            /// The variables and the reply's value as `result`.
            after: Vec<(Rc<str>, Value)>,
            result: Value,
        }
        let bound: Vec<Bound> = specs
            .iter()
            .map(|spec| {
                let variables = self.arguments(before, outside, &spec.parameters);
                let result = self.reply_value(before, reply, spec.return_type.as_deref());
                let mut after = variables.clone();
                after.push(("result".into(), result.clone()));
                Bound {
                    spec,
                    variables,
                    after,
                    result,
                }
            })
            .collect();
        let run = |spec: &Operation,
                   expression: Id,
                   of: &Object,
                   world: World,
                   variables: &[(Rc<str>, Value)]| {
            let of = Value::Object(of.clone());
            host.run(&spec.declared.document, expression, of, variables, world, 0)
        };

        let mut failed: Option<String> = None;
        for one in &bound {
            for clause in clauses(one.spec, true) {
                let document = &one.spec.declared.document;
                let clause = &one.spec.declared.declaration().clauses[clause];
                let value = run(
                    one.spec,
                    clause.expression,
                    &receiver,
                    before,
                    &one.variables,
                )?;
                let judged = host.truth(&value)?;
                let called = clause
                    .name
                    .as_deref()
                    .unwrap_or(document.text(clause.expression));
                match &judged {
                    Ok(true) => {}
                    Ok(false) => {
                        failed.get_or_insert(format!("its precondition {called} does not hold"));
                    }
                    Err(_) => {
                        failed.get_or_insert(format!(
                            "its precondition {called} cannot be decided there"
                        ));
                    }
                }
                let mut said = self.at_call(place, message, one.spec, clause)?;
                outcome(&mut said, judged);
                self.push(one.spec.constraint(), said);
            }
        }

        // The state after the call: what the postconditions determine of the receiver. A clause is
        // the same one in every constraint of the same text.
        let mut determined: HashMap<(*const Document, usize, usize), Fields> = HashMap::new();
        let clause_of = |spec: &Operation, clause: usize| {
            (
                Rc::as_ptr(&spec.declared.document),
                spec.declared.at,
                clause,
            )
        };
        let mut after = state.clone();
        if !self.is_query(message) {
            let mut known: HashMap<Rc<str>, Value> = HashMap::new();
            let mut tried: HashMap<Rc<str>, Rc<str>> = HashMap::new();
            let ends = instances.ends(at);
            if failed.is_none() {
                let blank = Object::Receiver(Rc::new(receiver.clone()));
                for one in &bound {
                    let document = &one.spec.declared.document;
                    for which in clauses(one.spec, false) {
                        let clause = &one.spec.declared.declaration().clauses[which];
                        if clause.kind != ClauseKind::Post {
                            continue;
                        }
                        for part in conjuncts(document, clause.expression) {
                            let Some((name, expression)) = equation(document, part) else {
                                continue;
                            };
                            let is_attribute = instances.has_attribute(at, name);
                            let end = ends.get(&**name).filter(|_| !is_attribute);
                            if known.contains_key(name) || (!is_attribute && end.is_none()) {
                                continue;
                            }
                            let value = run(one.spec, expression, &blank, before, &one.after)?;
                            if let Value::Invalid(reason) = &value {
                                if &**reason != READS_AFTER {
                                    tried.entry(name.clone()).or_insert_with(|| reason.clone());
                                }
                                continue;
                            }
                            let fits = match end {
                                Some(end) => self.fits(&value, end),
                                None => !holds_object(&value),
                            };
                            if !fits {
                                continue;
                            }
                            let shown = self.shown(&value)?;
                            determined
                                .entry(clause_of(one.spec, which))
                                .or_default()
                                .insert(name.to_string(), shown.into());
                            known.insert(name.clone(), value);
                        }
                    }
                }
            }
            // What the ends reach before and after the call, before what is known is the state's.
            let mut reach = Vec::new();
            for (role, end) in ends {
                let now = known
                    .get(role.as_str())
                    .and_then(|value| self.reached(value));
                let then = self.reached(&host.property(&receiver, &role.as_str().into(), 0)?);
                reach.push((role, end, now.zip(then)));
            }
            let operation = match specs.first() {
                Some(spec) => spec.qualified.clone(),
                None => format!(
                    "{}::{}",
                    host.type_of(&Object::Instance(at)),
                    called_operation(message).unwrap_or(written)
                ),
            };
            let text = written.to_string();
            let unknown = move |property: &str| {
                let why = match (&failed, tried.get(property)) {
                    (Some(failed), _) => format!(
                        "{failed}, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)"
                    ),
                    (None, Some(tried)) => tried.to_string(),
                    (None, None) => format!("no postcondition of {operation} determines it"),
                };
                format!("{property} after {text} is not known: {why}")
            };
            let mut next = (*after).clone();
            let receiver_state = ObjectState {
                known,
                unknown: Some(Rc::new(unknown)),
                ends: HashMap::new(),
            };
            next.insert(at, Rc::new(receiver_state));
            // The objects whose link to the receiver the call adds or takes away: their end of it is
            // not known. Where the end before or after the call is not known, any that may be at it.
            for (role, end, sure) in reach {
                self.loosen(&mut next, at, end, &|other| {
                    let opposite = &end.opposite;
                    let (to, other_name) = (self.name_of(to), self.name_of(instances.id(other)));
                    match &sure {
                        Some((now, then)) => (now.contains(&other) != then.contains(&other)).then(|| {
                            format!("{opposite} after {written} is not known: the call changes the {role} of {to}, at whose other end {other_name} is")
                        }),
                        None => Some(format!("{opposite} after {written} is not known: {other_name} may be at the other end of the {role} of {to}, which is not known after it")),
                    }
                })?;
            }
            after = Rc::new(next);
        }

        let later = self.world(&after, Some(before));
        let changed = host.nth(later, at);
        for one in &bound {
            for which in clauses(one.spec, false) {
                let clause = &one.spec.declared.declaration().clauses[which];
                let mut said = self.at_call(place, message, one.spec, clause)?;
                if clause.kind == ClauseKind::Post {
                    let value = run(one.spec, clause.expression, &changed, later, &one.after)?;
                    outcome(&mut said, host.truth(&value)?);
                    if let Some(sets) = determined.get(&clause_of(one.spec, which)) {
                        said.insert("determines".into(), sets.clone().into());
                    }
                } else {
                    // A body: the query's value, worked out on the object as it is, is what the reply says.
                    let value = run(
                        one.spec,
                        clause.expression,
                        &receiver,
                        before,
                        &one.variables,
                    )?;
                    let judged = match (&value, &one.result) {
                        (Value::Invalid(reason), _) | (_, Value::Invalid(reason)) => {
                            Err(reason.to_string())
                        }
                        (value, result) => Ok(host.print(value)? == host.print(result)?),
                    };
                    outcome(&mut said, judged);
                }
                self.push(one.spec.constraint(), said);
            }
        }
        self.recheck(place, message, state, &after)?;
        Ok(after)
    }

    fn world(&self, state: &State, before: Option<World>) -> World {
        self.host.layered(
            World::Instances,
            self.definitions.clone(),
            state.clone(),
            before,
            false,
        )
    }

    /// A value as a postcondition determined it: an object by its name.
    fn shown(&self, value: &Value) -> Result<String, Stop> {
        Ok(match value {
            Value::Object(object) => self.name_of(&self.host.id_of(object)).to_string(),
            Value::Collection(of) => {
                let items: Result<Vec<String>, Stop> =
                    of.items.iter().map(|item| self.shown(item)).collect();
                format!("{}{{{}}}", of.kind.said(), items?.join(", "))
            }
            value => self.host.print(value)?,
        })
    }

    /// The place of an object of the object diagrams, whichever world it is of.
    fn place_of(&self, value: &Value) -> Option<usize> {
        match value {
            Value::Object(object) => self.instance(&self.host.id_of(object)),
            _ => None,
        }
    }

    /// Whether a value is one an end can have: an object of the object diagrams or null for an end of
    /// one, a collection of them for one of many.
    fn fits(&self, value: &Value, end: &End) -> bool {
        match value {
            Value::Collection(of) => {
                end.many && of.items.iter().all(|item| self.place_of(item).is_some())
            }
            Value::Null => !end.many,
            value => !end.many && self.place_of(value).is_some(),
        }
    }

    /// The objects an end's value reaches; nothing where that is not known.
    fn reached(&self, value: &Value) -> Option<HashSet<usize>> {
        match value {
            Value::Null | Value::Undefined => Some(HashSet::new()),
            Value::Object(_) => Some(self.place_of(value).into_iter().collect()),
            Value::Collection(of) if of.items.iter().all(|one| matches!(one, Value::Object(_))) => {
                Some(
                    of.items
                        .iter()
                        .filter_map(|one| self.place_of(one))
                        .collect(),
                )
            }
            _ => None,
        }
    }

    fn create(
        &self,
        place: &Place<'w>,
        message: &'w Message,
        state: &State,
    ) -> Result<State, Stop> {
        let host = self.host;
        host.spend(limits::CALL + limits::KEPT * state.len() as u64)?;
        let to = said(message, "to").unwrap_or_default();
        let object = self.instance(to);
        let name = self.name_of(to);
        let world = self.world(state, None);
        for (which, spec) in self.initials.iter().enumerate() {
            let declared = &spec.declared;
            if !self.applies(to, &declared.context) {
                continue;
            }
            self.created.borrow_mut().insert(which);
            let property = &spec.property;
            for clause in declared.clauses(ClauseKind::Init) {
                let mut said = result(to, &declared.document, clause);
                said.insert("kind".into(), "init".into());
                said.insert("call".into(), self.whereabouts(place, message)?);
                said.insert("initial".into(), json!({ "property": &**property }));
                let judged = match object {
                    None => Err(format!(
                        "{name} is a class, not an object of an object diagram"
                    )),
                    Some(at) => match host.property(&Object::Instance(at), property, 0)? {
                        Value::Undefined | Value::Null => Err(format!(
                            "the object diagram gives {name} no value of {property}"
                        )),
                        slot => {
                            // The object being made: its own properties have no value before their initial values.
                            let fresh = Value::Object(Object::Fresh(Rc::new(Object::Instance(at))));
                            let value = host.run(
                                &declared.document,
                                clause.expression,
                                fresh,
                                &[],
                                world,
                                0,
                            )?;
                            match (&slot, &value) {
                                (Value::Invalid(reason), _) | (_, Value::Invalid(reason)) => {
                                    Err(reason.to_string())
                                }
                                (_, Value::Null) => Err(format!(
                                    "{} has no value",
                                    declared.document.text(clause.expression)
                                )),
                                _ => {
                                    let (is, first) = (host.print(&slot)?, host.print(&value)?);
                                    let alike = is == first;
                                    if !alike {
                                        said["initial"] = json!({ "property": &**property, "said": is, "value": first });
                                    }
                                    Ok(alike)
                                }
                            }
                        }
                    },
                };
                outcome(&mut said, judged);
                self.push(&declared.constraint.id, said);
            }
        }
        // A created object starts as the object diagram has it.
        let Some(at) = object.filter(|at| state.contains_key(at)) else {
            return Ok(state.clone());
        };
        let mut next = (**state).clone();
        next.remove(&at);
        Ok(Rc::new(next))
    }

    fn walk(&self, place: &Place<'w>, fragments: &'w [Json], start: State) -> Result<State, Stop> {
        let mut state = start;
        for fragment in fragments.iter().filter_map(Json::as_object) {
            if is_message(fragment) {
                if place.passing.contains(&std::ptr::from_ref(fragment)) {
                    continue;
                }
                match said(fragment, "kind") {
                    Some("sync" | "async") => state = self.call(place, fragment, &state)?,
                    Some("create") => state = self.create(place, fragment, &state)?,
                    _ => {}
                }
                continue;
            }
            let operator = said(fragment, "operator").unwrap_or_default();
            let operands = operands_of(fragment);
            match operator {
                "ref" => state = self.walk_use(place, fragment, state)?,
                "critical" => {
                    for operand in operands {
                        state = self.walk(place, inside(operand), state)?;
                    }
                }
                _ => {
                    let changed: Vec<IndexSet<usize>> = operands
                        .iter()
                        .map(|operand| {
                            self.changed_in(inside(operand), place.interaction, &place.stack)
                        })
                        .collect::<Result<_, _>>()?;
                    for (at, operand) in operands.iter().enumerate() {
                        let others: IndexSet<usize> = changed
                            .iter()
                            .enumerate()
                            .filter(|(which, _)| operator == "par" && *which != at)
                            .flat_map(|(_, ids)| ids.iter().copied())
                            .collect();
                        let from = if others.is_empty() {
                            state.clone()
                        } else {
                            self.forget(&state, &others, Rc::new(|name: &str| {
                                format!("{name} in this operand of par is not known: another of its operands may change it first")
                            }))?
                        };
                        self.walk(place, inside(operand), from)?;
                    }
                    let all: IndexSet<usize> = changed.into_iter().flatten().collect();
                    let (operator, reason) = (operator.to_string(), fragment_reason(operator));
                    state = self.forget(
                        &state,
                        &all,
                        Rc::new(move |name: &str| {
                            format!("{name} after the {operator} fragment is not known: {reason}")
                        }),
                    )?;
                }
            }
        }
        Ok(state)
    }

    /// An interaction use: walked into in place, on this state, unless it refers back to one it is
    /// in, or to none.
    fn walk_use(
        &self,
        place: &Place<'w>,
        fragment: &'w Message,
        state: State,
    ) -> Result<State, Stop> {
        let written = said(fragment, "text").unwrap_or_default();
        let referred = self.referred(fragment)?;
        if let Some((id, interaction)) = referred
            && !place.stack.contains(&id)
        {
            self.host
                .spend(limits::CALL + limits::USE * place.via.len() as u64)?;
            let mut via = place.via.clone();
            via.push(Use {
                interaction: place.id.into(),
                fragment: said(fragment, "id").unwrap_or_default().into(),
                text: written.into(),
            });
            let stack = [&place.stack[..], &[id]].concat();
            let gates = self.gates_into(fragment, place.interaction)?;
            let inner = self.place(id, interaction, stack, via, gates)?;
            return self.walk(&inner, fragments_of(interaction), state);
        }
        let why = match referred {
            Some(_) => {
                "it refers back to an interaction it is in, which is not walked into again".into()
            }
            None => match ref_target(self.host.ws, written, Some(place.id)) {
                Ok(_) => "it names no interaction of the workspace".into(),
                Err(why) => format!("it names no interaction of the workspace, and {why}"),
            },
        };
        let changed = self.referred_changes(fragment, place.interaction, &place.stack)?;
        let written = written.to_string();
        self.forget(
            &state,
            &changed,
            Rc::new(move |name: &str| format!("{name} after ref {written} is not known: {why}")),
        )
    }
}

impl Operation<'_> {
    fn constraint(&self) -> &str {
        &self.declared.constraint.id
    }
}

impl<'w> Place<'w> {
    /// The message outside whose words a message in from a formal gate says, when it was reached
    /// through a ref that binds it.
    fn outside(&self, message: &Message) -> Option<&'w Message> {
        gate(message, "from", None).and_then(|name| self.gates.get(name).copied())
    }

    fn reply_of(&self, message: &Message) -> Option<&'w Message> {
        if said(message, "kind") != Some("sync") {
            return None;
        }
        let at = self
            .messages
            .iter()
            .position(|one| std::ptr::eq(*one, message))?;
        self.messages[at + 1..].iter().copied().find(|later| {
            said(later, "kind") == Some("reply")
                && later.get("from") == message.get("to")
                && later.get("to") == message.get("from")
        })
    }
}

/// `coveredLifelines`: the lifelines a fragment covers, in the order of the interaction.
fn covered_lifelines<'v>(interaction: &'v Json, fragment: &Message) -> Vec<&'v str> {
    let order = lifelines_of(interaction).iter().filter_map(lifeline_object);
    let covers = fragment
        .get("covers")
        .and_then(Json::as_array)
        .map_or(&[][..], Vec::as_slice);
    if !covers.is_empty() {
        return order
            .filter(|id| covers.iter().any(|one| one.as_str() == Some(id)))
            .collect();
    }
    let touched: HashSet<&str> = operands_of(fragment)
        .iter()
        .flat_map(|operand| messages(inside(operand)))
        .flat_map(|message| [said(message, "from"), said(message, "to")])
        .flatten()
        .collect();
    order
        .filter(|id| touched.is_empty() || touched.contains(id))
        .collect()
}
