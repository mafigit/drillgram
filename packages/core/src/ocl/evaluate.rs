//! OCL worked out (`oclEvaluate.ts`): what cannot be is `invalid`, with the reason in words. Logic
//! has three values: `false and invalid` is false, `true or invalid` true. A name that is no
//! variable is a property of the implicit object, else a type.
//!
//! What stands to the left (a source, a left operand) is worked out in a loop, not in the depth, so
//! that a chain of a thousand steps takes no stack: the way down is kept in a list and gone back up.
//! What is as deep as the reference's calls is counted beside it (`limits::CALLS`).

use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashSet;
use std::rc::Rc;

use indexmap::IndexMap;

use super::limits::{self, Stop};
use super::objects::{Host, World};
use super::parse::{CollectionKind, Document, Id, Item, Node, Op, Variable};
use super::value::{Collection, Value, is_integer, number_of, sorted, string_of};
use crate::js;

type Valued = Result<Value, Stop>;

/// The variables in reach, the innermost first.
struct Binding {
    name: Rc<str>,
    value: Value,
    outer: Option<Rc<Binding>>,
}

/// The objects whose properties a bare name reads, the innermost first.
struct Implicit {
    value: Value,
    outer: Option<Rc<Implicit>>,
}

#[derive(Clone)]
struct Frame {
    variables: Option<Rc<Binding>>,
    implicit: Option<Rc<Implicit>>,
}

impl Frame {
    fn get(&self, name: &str) -> Option<&Value> {
        let mut at = self.variables.as_deref();
        while let Some(binding) = at {
            if &*binding.name == name {
                return Some(&binding.value);
            }
            at = binding.outer.as_deref();
        }
        None
    }

    fn with(&self, name: &Rc<str>, value: Value) -> Frame {
        Frame {
            variables: Some(Rc::new(Binding {
                name: name.clone(),
                value,
                outer: self.variables.clone(),
            })),
            implicit: self.implicit.clone(),
        }
    }

    /// `bound[name] = value`: sets no variable `__proto__`, which is no name of an object of
    /// JavaScript, unless a let made one.
    fn assign(&self, name: &Rc<str>, value: Value) -> Frame {
        if &**name == "__proto__" && self.get(name).is_none() {
            return self.clone();
        }
        self.with(name, value)
    }

    fn inside(&self, value: Value) -> Frame {
        Frame {
            variables: self.variables.clone(),
            implicit: Some(Rc::new(Implicit {
                value,
                outer: self.implicit.clone(),
            })),
        }
    }

    fn implicits(&self) -> impl Iterator<Item = &Value> {
        std::iter::successors(self.implicit.as_deref(), |one| one.outer.as_deref())
            .map(|one| &one.value)
    }
}

/// Where a node is worked out.
#[derive(Clone)]
struct At<'d> {
    document: &'d Document,
    frame: Frame,
    world: World,
    /// How deep the reference is there, in calls.
    calls: u32,
}

impl At<'_> {
    fn text(&self, id: Id) -> &str {
        self.document.text(id)
    }

    fn deeper(&self, calls: u32) -> Self {
        let mut at = self.clone();
        at.calls += calls;
        at
    }
}

/// An operation called: its node's text, and those of its source and first argument.
struct Called<'d> {
    name: &'d Rc<str>,
    text: &'d str,
    source: &'d str,
    first: Option<&'d str>,
}

/// Whether two values are equal without looking into them; nothing for what must be looked into.
fn plainly_same(a: &Value, b: &Value) -> Option<bool> {
    Some(match (a, b) {
        (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
        (Value::Number(a), Value::Number(b)) => a == b,
        (Value::Text(a), Value::Text(b)) => a == b,
        (Value::Boolean(a), Value::Boolean(b)) => a == b,
        (Value::Invalid(a), Value::Invalid(b)) => Rc::ptr_eq(a, b),
        (Value::Enum(a, one), Value::Enum(b, other)) => a == b && one == other,
        (Value::Type(a), Value::Type(b)) => a == b,
        (Value::Collection(a), Value::Collection(b)) if !Rc::ptr_eq(a, b) => return None,
        (Value::Tuple(a), Value::Tuple(b)) if !Rc::ptr_eq(a, b) => return None,
        (Value::Collection(_), Value::Collection(_)) | (Value::Tuple(_), Value::Tuple(_)) => true,
        (Value::Object(_), Value::Object(_)) => return None,
        _ => false,
    })
}

fn is_ordered(kind: CollectionKind) -> bool {
    matches!(kind, CollectionKind::Sequence | CollectionKind::OrderedSet)
}

fn is_primitive(name: &str) -> bool {
    matches!(
        name,
        "Integer"
            | "Real"
            | "String"
            | "Boolean"
            | "UnlimitedNatural"
            | "OclAny"
            | "OclVoid"
            | "OclInvalid"
            | "Set"
            | "Bag"
            | "Sequence"
            | "OrderedSet"
            | "Collection"
    )
}

fn no_value(text: &str) -> Value {
    Value::invalid(format!("{text} has no value"))
}

/// What an operand says as a Boolean: its truth, or why it has none.
enum Truth {
    Known(bool),
    Unknown(Value),
}

fn arithmetic(op: Op, a: f64, b: f64) -> Value {
    let by_zero = || Value::invalid("it divides by zero");
    Value::Number(match op {
        Op::Plus => a + b,
        Op::Minus => a - b,
        Op::Times => a * b,
        Op::Over if b == 0.0 => return by_zero(),
        Op::Over => a / b,
        _ if !is_integer(a) || !is_integer(b) => {
            return Value::invalid(format!("{} wants two integers", op.said()));
        }
        _ if b == 0.0 => return by_zero(),
        Op::Div => (a / b).trunc(),
        _ => a - (a / b).trunc() * b,
    })
}

/// `Math.max(a, b)` or `Math.min(a, b)`: what is no number wins, and 0 is above -0.
fn extreme(max: bool, a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        return f64::NAN;
    }
    if a == b {
        let negative = if max {
            a.is_sign_negative() && b.is_sign_negative()
        } else {
            a.is_sign_negative() || b.is_sign_negative()
        };
        return if a == 0.0 && negative { -0.0 } else { a };
    }
    if (a > b) == max { a } else { b }
}

/// Whether a value says true or false, or why it cannot decide (`oclTruth`).
pub(crate) type Said = Result<bool, String>;

struct Level<'h>(&'h std::cell::Cell<u32>);

impl Drop for Level<'_> {
    fn drop(&mut self) {
        self.0.set(self.0.get() - 1);
    }
}

impl Host<'_> {
    /// An expression worked out with a `self` in a world (`evaluateOcl`), `calls` deep in others.
    pub fn run(
        &self,
        document: &Document,
        expression: Id,
        of: Value,
        variables: &[(Rc<str>, Value)],
        world: World,
        calls: u32,
    ) -> Valued {
        let empty = Frame {
            variables: None,
            implicit: None,
        };
        let mut frame = empty.with(&"self".into(), of.clone()).inside(of);
        for (name, value) in variables {
            frame = frame.with(name, value.clone());
        }
        let at = At {
            document,
            frame,
            world,
            calls,
        };
        self.evaluate(expression, at)
    }

    /// Whether a value is true, false, or why it is neither.
    pub fn truth(&self, value: &Value) -> Result<Said, Stop> {
        Ok(match value {
            Value::Boolean(b) => Ok(*b),
            Value::Null => Err("it has no value".into()),
            Value::Invalid(reason) => Err(reason.to_string()),
            value => Err(format!("it is no Boolean but {}", self.print(value)?)),
        })
    }

    fn evaluate<'d>(&self, expression: Id, mut at: At<'d>) -> Valued {
        self.level.set(self.level.get() + 1);
        let _level = Level(&self.level);
        if self.level.get() > limits::LEVELS {
            return Err(limits::TOO_DEEP_TO_RUN);
        }
        // Down to what stands furthest to the left, then back up.
        let mut way: Vec<(Id, At<'d>, Vec<Value>)> = Vec::new();
        let mut id = expression;
        let document = at.document;
        let mut value = loop {
            self.spend(limits::NODE)?;
            if at.calls > limits::CALLS {
                return Err(limits::TOO_DEEP_TO_RUN);
            }
            let (next, args) = match document.node(id) {
                Node::Integer(n) | Node::Real(n) => break Value::Number(*n),
                Node::Text(said) => break Value::Text(said.clone()),
                Node::Boolean(b) => break Value::Boolean(*b),
                Node::Null => break Value::Null,
                Node::Invalid => break Value::invalid("it says invalid"),
                Node::Variable { name, pre: false } => break self.look_up(name, &at)?,
                Node::Variable { name, pre: true } => break self.look_up_before(name, id, &at)?,
                Node::Enum(path) => {
                    let (literal, of) = path.split_last().expect("a path has a name");
                    break Value::Enum(of.join("::").into(), literal.clone());
                }
                Node::Call { pre: true, .. } => break self.needs_to_run(id, &at),
                Node::Call {
                    source: None, args, ..
                } => {
                    let args = self.all(args, &at)?;
                    break self.implicit_call(id, args, &at)?;
                }
                Node::Call {
                    source: Some(source),
                    args,
                    ..
                } => (*source, self.all(args, &at)?),
                Node::Property { source, .. }
                | Node::Arrow { source, .. }
                | Node::Iterator { source, .. } => (*source, Vec::new()),
                Node::Unary { operand, .. } => (*operand, Vec::new()),
                Node::Binary { left, .. } => (*left, Vec::new()),
                Node::If {
                    condition,
                    then,
                    otherwise,
                } => {
                    match self.evaluate(*condition, at.deeper(1))? {
                        Value::Boolean(true) => id = *then,
                        Value::Boolean(false) => id = *otherwise,
                        said => break self.not_a(at.text(*condition), &said, "Boolean")?,
                    }
                    at.calls += 1;
                    continue;
                }
                Node::Let { variables, body } => {
                    at.frame = self.bind_all(variables, &at)?;
                    at.calls += 1;
                    id = *body;
                    continue;
                }
                Node::Collection { kind, items } => break self.literal(*kind, items, &at)?,
                Node::Tuple(parts) => break self.tuple(parts, &at)?,
            };
            let deeper = at.deeper(1);
            way.push((id, at, args));
            at = deeper;
            id = next;
        };
        while let Some((id, at, args)) = way.pop() {
            value = self.with_source(id, value, args, &at)?;
        }
        Ok(value)
    }

    /// A node whose source, or left operand, is worked out.
    fn with_source(&self, id: Id, source: Value, args: Vec<Value>, at: &At) -> Valued {
        let document = at.document;
        match document.node(id) {
            Node::Property {
                source: of,
                name,
                pre: false,
            } => self.property_of(&source, name, at.text(*of), at.calls),
            Node::Property {
                source: of, name, ..
            } => {
                let before = match &source {
                    Value::Object(object) => self.before(object),
                    _ => None,
                };
                match before {
                    Some(before) => {
                        let before = Value::Object(before);
                        self.after_call(self.property_of(&before, name, at.text(*of), at.calls)?)
                    }
                    None => Ok(self.needs_to_run(id, at)),
                }
            }
            Node::Call {
                source: of,
                name,
                args: given,
                ..
            } => {
                let called = Called {
                    name,
                    text: at.text(id),
                    source: of.map_or("self", |of| at.text(of)),
                    first: given.first().map(|one| at.text(*one)),
                };
                self.call(source, &called, &args, at)
            }
            Node::Arrow {
                source: of,
                name,
                args,
            } => {
                let source = self.as_collection(source, at.text(*of))?;
                let args = self.all(args, at)?;
                match source {
                    Ok(source) => {
                        self.collection_operation(&source, name, at.text(*of), &args, at.calls)
                    }
                    Err(invalid) => Ok(invalid),
                }
            }
            Node::Iterator { source: of, .. } => match self.as_collection(source, at.text(*of))? {
                Ok(source) => self.iterate(&source, id, at),
                Err(invalid) => Ok(invalid),
            },
            Node::Unary { not: true, operand } => match source {
                Value::Boolean(b) => Ok(Value::Boolean(!b)),
                said => self.not_a(at.text(*operand), &said, "Boolean"),
            },
            Node::Unary { operand, .. } => match source {
                Value::Number(n) => Ok(Value::Number(-n)),
                said => self.not_a(at.text(*operand), &said, "number"),
            },
            Node::Binary { op, left, right } => {
                let other = self.evaluate(*right, at.deeper(1))?;
                self.binary(*op, id, (*left, source), (*right, other), at)
            }
            _ => unreachable!("only what has a source waits for one"),
        }
    }

    fn all(&self, args: &[Id], at: &At) -> Result<Vec<Value>, Stop> {
        args.iter()
            .map(|arg| self.evaluate(*arg, at.deeper(1)))
            .collect()
    }

    fn bind_all(&self, variables: &[(Variable, Id)], at: &At) -> Result<Frame, Stop> {
        let mut at = at.deeper(1);
        for (variable, init) in variables {
            let value = self.evaluate(*init, at.clone())?;
            at.frame = at.frame.with(&variable.name, value);
        }
        Ok(at.frame)
    }

    fn literal(&self, kind: CollectionKind, given: &[Item], at: &At) -> Valued {
        let mut items = Vec::new();
        for item in given {
            match item {
                Item::One(item) => match self.evaluate(*item, at.deeper(1))? {
                    invalid @ Value::Invalid(_) => return Ok(invalid),
                    value => items.push(value),
                },
                Item::Range(first, last) => {
                    let from = self.evaluate(*first, at.deeper(1))?;
                    let to = self.evaluate(*last, at.deeper(1))?;
                    let said = || format!("{}..{}", at.text(*first), at.text(*last));
                    let (Some(from), Some(to)) = (from.integer(), to.integer()) else {
                        return Ok(Value::invalid(format!(
                            "{} is no range of integers",
                            said()
                        )));
                    };
                    if to - from > 100_000.0 {
                        return Ok(Value::invalid(format!("{} is too long a range", said())));
                    }
                    let mut n = from;
                    while n <= to {
                        self.spend(limits::ITEM)?;
                        items.push(Value::Number(n));
                        // Beyond what a number tells apart from the next, the reference never ends.
                        n += 1.0;
                        if items.len() > limits::ITEMS {
                            return Err(limits::TOO_LARGE);
                        }
                    }
                }
            }
        }
        let kind = match kind {
            CollectionKind::Collection => CollectionKind::Bag,
            kind => kind,
        };
        self.collection_of(kind, items)
    }

    fn tuple(&self, given: &[(Variable, Id)], at: &At) -> Valued {
        let mut parts = IndexMap::new();
        for (part, value) in given {
            let value = self.evaluate(*value, at.deeper(1))?;
            // `parts['__proto__'] = value` makes no part.
            if &*part.name != "__proto__" {
                parts.insert(part.name.clone(), value);
            }
        }
        self.spend(limits::ITEM * parts.len() as u64)?;
        Value::tuple(parts)
    }

    fn needs_to_run(&self, id: Id, at: &At) -> Value {
        Value::invalid(format!("{}: @pre needs the operation to run", at.text(id)))
    }

    /// The reason a value gives for what it is not, for an operand that is not what an operator needs.
    fn not_a(&self, text: &str, value: &Value, what: &str) -> Valued {
        Ok(match value {
            Value::Invalid(_) => value.clone(),
            Value::Null => no_value(text),
            value => Value::invalid(format!("{text} is no {what} but {}", self.print(value)?)),
        })
    }

    /// Whether two values are equal as OCL's `=` says, neither invalid.
    fn same(&self, a: &Value, b: &Value) -> Result<bool, Stop> {
        self.spend(1)?;
        if let Some(same) = plainly_same(a, b) {
            return Ok(same);
        }
        match (a, b) {
            (Value::Object(a), Value::Object(b)) => Ok(self.is_same(a, b)),
            (Value::Collection(a), Value::Collection(b)) => {
                if a.kind != b.kind || a.items.len() != b.items.len() {
                    return Ok(false);
                }
                if is_ordered(a.kind) {
                    for (one, other) in a.items.iter().zip(&b.items) {
                        if !self.same(one, other)? {
                            return Ok(false);
                        }
                    }
                    return Ok(true);
                }
                let mut left: Vec<&Value> = b.items.iter().collect();
                for item in &a.items {
                    let mut found = None;
                    for (at, other) in left.iter().enumerate() {
                        if self.same(item, other)? {
                            found = Some(at);
                            break;
                        }
                    }
                    match found {
                        None => return Ok(false),
                        Some(at) => {
                            self.spend((left.len() - at) as u64 / 8)?;
                            left.remove(at);
                        }
                    }
                }
                Ok(true)
            }
            (Value::Tuple(a), Value::Tuple(b)) => {
                if a.parts.len() != b.parts.len() {
                    return Ok(false);
                }
                for (name, part) in &a.parts {
                    match b.parts.get(name) {
                        Some(other) if self.same(part, other)? => {}
                        _ => return Ok(false),
                    }
                }
                Ok(true)
            }
            _ => Ok(false),
        }
    }

    fn holds(&self, items: &[Value], value: &Value) -> Result<bool, Stop> {
        Ok(self.place_of(items, value)?.is_some())
    }

    fn place_of(&self, items: &[Value], value: &Value) -> Result<Option<usize>, Stop> {
        for (at, item) in items.iter().enumerate() {
            if self.same(item, value)? {
                return Ok(Some(at));
            }
        }
        Ok(None)
    }

    /// The items another list holds, or does not.
    fn among(&self, items: &[Value], others: &[Value], wanted: bool) -> Result<Vec<Value>, Stop> {
        let mut kept = Vec::new();
        for item in items {
            if self.holds(others, item)? == wanted {
                kept.push(item.clone());
            }
        }
        Ok(kept)
    }

    /// A collection of a kind from items: a set keeps each once, an ordered set in its order.
    fn collection_of(&self, kind: CollectionKind, items: Vec<Value>) -> Valued {
        if !matches!(kind, CollectionKind::Set | CollectionKind::OrderedSet) {
            return self.collection(kind, items);
        }
        // Numbers and texts are told apart by a table, not each by each: a range is a long set.
        #[derive(PartialEq, Eq, Hash)]
        enum Key {
            Undefined,
            Null,
            Boolean(bool),
            Number(u64),
            Text(Rc<str>),
        }
        let key = |value: &Value| {
            Some(match value {
                Value::Undefined => Key::Undefined,
                Value::Null => Key::Null,
                Value::Boolean(b) => Key::Boolean(*b),
                // -0 is 0; what is no number equals nothing, itself neither.
                Value::Number(n) if !n.is_nan() => Key::Number((n + 0.0).to_bits()),
                Value::Text(said) => Key::Text(said.clone()),
                _ => return None,
            })
        };
        let keys: Option<Vec<Key>> = items.iter().map(key).collect();
        if let Some(keys) = keys {
            let mut seen = HashSet::new();
            let unique = items
                .into_iter()
                .zip(keys)
                .filter_map(|(item, key)| seen.insert(key).then_some(item))
                .collect();
            return self.collection(kind, unique);
        }
        let mut unique: Vec<Value> = Vec::new();
        for item in items {
            if !self.holds(&unique, &item)? {
                unique.push(item);
            }
        }
        self.collection(kind, unique)
    }

    /// Whether a value is of a type, by its name: a primitive, a collection, or the host's.
    fn is_kind(&self, value: &Value, of_type: &str) -> bool {
        match value {
            Value::Invalid(_) => of_type == "OclInvalid",
            _ if of_type == "OclAny" => !matches!(value, Value::Collection(_)),
            Value::Null => of_type == "OclVoid",
            Value::Number(n) => match of_type {
                "Real" => true,
                "Integer" => is_integer(*n),
                "UnlimitedNatural" => (is_integer(*n) && *n >= 0.0) || *n == f64::INFINITY,
                _ => false,
            },
            Value::Text(_) => of_type == "String",
            Value::Boolean(_) => of_type == "Boolean",
            Value::Collection(of) => of_type == "Collection" || of_type == of.kind.said(),
            Value::Enum(enumeration, _) => of_type == &**enumeration,
            Value::Object(object) => self.is_kind_of(object, of_type),
            Value::Undefined | Value::Tuple(_) | Value::Type(_) => false,
        }
    }

    fn is_of_type(&self, value: &Value, of_type: &str) -> bool {
        match value {
            Value::Number(n) => of_type == if is_integer(*n) { "Integer" } else { "Real" },
            Value::Object(object) => self.type_of(object) == of_type,
            Value::Collection(of) => of.kind.said() == of_type,
            value => self.is_kind(value, of_type),
        }
    }

    /// A name: a variable, a property of the implicit object, a type.
    fn look_up(&self, name: &Rc<str>, at: &At) -> Valued {
        if let Some(value) = at.frame.get(name) {
            return Ok(value.clone());
        }
        for implicit in at.frame.implicits() {
            match implicit {
                Value::Object(object) => match self.property(object, name, at.calls + 2)? {
                    Value::Undefined => {}
                    value => return Ok(value),
                },
                Value::Tuple(of) => {
                    if let Some(part) = of.parts.get(name) {
                        return Ok(part.clone());
                    }
                }
                _ => {}
            }
        }
        if is_primitive(name) || self.is_type(at.world, name) {
            return Ok(Value::Type(name.clone()));
        }
        Ok(Value::invalid(format!(
            "there is no variable, property or type {name}"
        )))
    }

    /// `name@pre`: a variable as it is, else a property of the implicit object before the call.
    fn look_up_before(&self, name: &Rc<str>, id: Id, at: &At) -> Valued {
        if let Some(value) = at.frame.get(name) {
            return Ok(value.clone());
        }
        for implicit in at.frame.implicits() {
            let Value::Object(object) = implicit else {
                continue;
            };
            let before = self.before(object);
            let read = before.as_ref().unwrap_or(object);
            match self.property(read, name, at.calls + 2)? {
                Value::Undefined => {}
                value if before.is_some() => return self.after_call(value),
                _ => return Ok(self.needs_to_run(id, at)),
            }
        }
        Ok(Value::invalid(format!(
            "there is no variable, property or type {name}"
        )))
    }

    /// `source.name`: a property of an object or a tuple; over a collection, of each item.
    fn property_of(&self, source: &Value, name: &Rc<str>, of: &str, calls: u32) -> Valued {
        Ok(match source {
            Value::Invalid(_) => source.clone(),
            Value::Null => no_value(of),
            Value::Collection(collection) => {
                let mut items = Vec::new();
                for item in &collection.items {
                    match self.property_of(item, name, of, calls + 1)? {
                        invalid @ Value::Invalid(_) => return Ok(invalid),
                        Value::Collection(more) => self.push_all(&mut items, &more.items, calls)?,
                        Value::Null => {}
                        value => items.push(value),
                    }
                }
                let kind = collected(collection.kind);
                return self.collection(kind, items);
            }
            Value::Tuple(tuple) => match tuple.parts.get(name) {
                Some(part) => part.clone(),
                None => Value::invalid(format!("the tuple {of} has no part {name}")),
            },
            Value::Object(object) => match self.property(object, name, calls + 2)? {
                Value::Undefined => {
                    Value::invalid(format!("{} has no property '{name}'", self.type_of(object)))
                }
                value => value,
            },
            value => Value::invalid(format!("{} has no property '{name}'", self.print(value)?)),
        })
    }

    /// `items.push(...more)`.
    fn push_all(&self, items: &mut Vec<Value>, more: &[Value], calls: u32) -> Result<(), Stop> {
        limits::at_once(more.len(), calls)?;
        self.spend(limits::ITEM * more.len() as u64)?;
        items.extend_from_slice(more);
        Ok(())
    }

    /// An operation called without a source: of the innermost implicit object that has one of that
    /// name, else of self.
    fn implicit_call(&self, id: Id, args: Vec<Value>, at: &At) -> Valued {
        let Node::Call {
            name, args: given, ..
        } = at.document.node(id)
        else {
            unreachable!("a call");
        };
        if let Some(bad) = args.iter().find(|arg| matches!(arg, Value::Invalid(_))) {
            return Ok(bad.clone());
        }
        for implicit in at.frame.implicits() {
            if let Value::Object(object) = implicit
                && self.has_operations(object)
            {
                match self.operation(object, name, &args, at.calls + 2)? {
                    Value::Undefined => {}
                    value => return Ok(value),
                }
            }
        }
        let source = at
            .frame
            .get("self")
            .cloned()
            .unwrap_or(Value::Null)
            .or_null();
        let called = Called {
            name,
            text: at.text(id),
            source: "self",
            first: given.first().map(|one| at.text(*one)),
        };
        self.call(source, &called, &args, at)
    }

    /// `source.name(args)`: what OclAny, numbers, strings and types can do.
    fn call(&self, source: Value, called: &Called, args: &[Value], at: &At) -> Valued {
        let name = called.name;
        match &**name {
            "oclIsUndefined" => {
                return Ok(Value::Boolean(matches!(
                    source,
                    Value::Null | Value::Invalid(_)
                )));
            }
            "oclIsInvalid" => return Ok(Value::Boolean(matches!(source, Value::Invalid(_)))),
            _ => {}
        }
        if matches!(source, Value::Invalid(_)) {
            return Ok(source);
        }
        if let Some(bad) = args.iter().find(|arg| matches!(arg, Value::Invalid(_))) {
            return Ok(bad.clone());
        }
        if let Value::Object(object) = &source {
            match self.operation(object, name, args, at.calls + 2)? {
                Value::Undefined => {}
                value => return Ok(value),
            }
        }
        let first = args.first().cloned().unwrap_or(Value::Undefined);
        match (&**name, &source) {
            ("allInstances", Value::Type(of_type)) => {
                return match self.all_instances(at.world, of_type)? {
                    Some(all) => self.collection_of(CollectionKind::Set, all),
                    None => Ok(Value::invalid(format!(
                        "{of_type} has no instances: it is no type of the model"
                    ))),
                };
            }
            ("oclIsKindOf" | "oclIsTypeOf" | "oclAsType", _) => {
                let Value::Type(of_type) = &first else {
                    return Ok(Value::invalid(format!(
                        "{name} wants a type, not {}",
                        called.first.unwrap_or("nothing")
                    )));
                };
                return Ok(match &**name {
                    "oclIsKindOf" => Value::Boolean(self.is_kind(&source, of_type)),
                    "oclIsTypeOf" => Value::Boolean(self.is_of_type(&source, of_type)),
                    _ if self.is_kind(&source, of_type) => source,
                    _ => Value::invalid(format!("{} is no {of_type}", called.source)),
                });
            }
            (_, Value::Null) => return Ok(no_value(called.source)),
            ("toString", Value::Text(_)) => return Ok(source),
            ("toString", _) => return Ok(Value::Text(self.print(&source)?.into())),
            _ => {}
        }
        let done = match &source {
            Value::Number(n) => self.number_operation(*n, called, first)?,
            Value::Text(said) => {
                let second = args.get(1).cloned().unwrap_or(Value::Undefined);
                self.text_operation(said, called, first, &second)?
            }
            _ => None,
        };
        if let Some(value) = done {
            return Ok(value);
        }
        Ok(Value::invalid(match &source {
            Value::Collection(_) => format!(
                "{} is a collection: write ->{name}(), not .{name}()",
                called.source
            ),
            _ => format!("{} has no operation {name}()", self.print(&source)?),
        }))
    }

    fn number_operation(
        &self,
        n: f64,
        called: &Called,
        first: Value,
    ) -> Result<Option<Value>, Stop> {
        let number = match &**called.name {
            "abs" => n.abs(),
            "floor" => n.floor(),
            "round" => (n + 0.5).floor(),
            "max" | "min" | "div" | "mod" => {
                let Value::Number(other) = first else {
                    let text = called.first.unwrap_or(called.text);
                    return self.not_a(text, &first.or_null(), "number").map(Some);
                };
                match &**called.name {
                    "max" => extreme(true, n, other),
                    "min" => extreme(false, n, other),
                    "div" => return Ok(Some(arithmetic(Op::Div, n, other))),
                    _ => return Ok(Some(arithmetic(Op::Mod, n, other))),
                }
            }
            _ => return Ok(None),
        };
        Ok(Some(Value::Number(number)))
    }

    fn text_operation(
        &self,
        said: &Rc<str>,
        called: &Called,
        first: Value,
        second: &Value,
    ) -> Result<Option<Value>, Stop> {
        self.spend(said.len() as u64 / 8)?;
        let size = || said.chars().count() as f64;
        let no = |what: &str| Value::invalid(format!("'{said}' is no {what}"));
        Ok(Some(match &**called.name {
            "size" => Value::Number(size()),
            "concat" | "indexOf" | "equalsIgnoreCase" => {
                let Value::Text(other) = &first else {
                    let text = called.first.unwrap_or(called.text);
                    return self.not_a(text, &first.or_null(), "String").map(Some);
                };
                self.spend(other.len() as u64 / 8)?;
                match &**called.name {
                    "concat" => self.joined(said, other)?,
                    "equalsIgnoreCase" => Value::Boolean(js::lower(said) == js::lower(other)),
                    // Unlike the others in UTF-16 units: the reference's `indexOf` is JavaScript's.
                    _ => Value::Number(
                        said.find(&**other)
                            .map_or(0.0, |at| js::length(&said[..at]) as f64 + 1.0),
                    ),
                }
            }
            "substring" => {
                let (Some(from), Some(to)) = (first.integer(), second.integer()) else {
                    return Ok(Some(Value::invalid("substring wants two integers")));
                };
                if from < 1.0 || to > size() || from > to + 1.0 {
                    return Ok(Some(Value::invalid(format!(
                        "'{said}' has no characters {} to {}",
                        js::number_string(from),
                        js::number_string(to)
                    ))));
                }
                // `slice(from - 1, to)`, whose end counts from the back when it is below 0; here it
                // is 0 at least.
                let (from, to) = (from as usize - 1, to as usize);
                let part: String = said.chars().take(to).skip(from).collect();
                Value::Text(part.into())
            }
            "toUpper" | "toUpperCase" => Value::Text(said.to_uppercase().into()),
            "toLower" | "toLowerCase" => Value::Text(js::lower(said).into()),
            "toInteger" => {
                let digits = js::trim(said);
                let bare = digits.strip_prefix(['+', '-']).unwrap_or(digits);
                match !bare.is_empty() && bare.bytes().all(|b| b.is_ascii_digit()) {
                    true => Value::Number(digits.parse().unwrap_or(f64::NAN)),
                    false => no("Integer"),
                }
            }
            "toReal" => match number_of(said) {
                n if n.is_finite() && !js::trim(said).is_empty() => Value::Number(n),
                _ => no("Real"),
            },
            "toBoolean" => match &**said {
                "true" => Value::Boolean(true),
                "false" => Value::Boolean(false),
                _ => no("Boolean"),
            },
            "at" => {
                let at = first.integer().filter(|n| *n >= 1.0 && *n <= size());
                match at.and_then(|n| said.chars().nth(n as usize - 1)) {
                    Some(c) => Value::text(c.encode_utf8(&mut [0; 4])),
                    None => {
                        let given = string_of(&first)?;
                        Value::invalid(format!("'{said}' has no character {given}"))
                    }
                }
            }
            "characters" => {
                let all = said
                    .chars()
                    .map(|c| Value::text(c.encode_utf8(&mut [0; 4])));
                self.collection(CollectionKind::Sequence, all.collect())?
            }
            _ => return Ok(None),
        }))
    }

    fn joined(&self, a: &str, b: &str) -> Valued {
        let length = a.len() + b.len();
        if length > limits::TEXT {
            return Err(limits::TOO_LARGE);
        }
        self.spend(length as u64 / 8)?;
        Ok(Value::Text([a, b].concat().into()))
    }

    /// What `->` works on: a collection; a single value is a set of it, no value an empty set.
    fn as_collection(&self, value: Value, of: &str) -> Result<Result<Rc<Collection>, Value>, Stop> {
        let items = match value {
            Value::Invalid(_) => return Ok(Err(value)),
            Value::Collection(collection) => return Ok(Ok(collection)),
            Value::Type(_) => {
                return Ok(Err(Value::invalid(format!(
                    "{of} is a type: write {of}.allInstances()"
                ))));
            }
            Value::Null => Vec::new(),
            value => vec![value],
        };
        match self.collection(CollectionKind::Set, items)? {
            Value::Collection(collection) => Ok(Ok(collection)),
            _ => unreachable!("a collection"),
        }
    }

    /// The sum of numbers, or what the first that is none says.
    fn sum(&self, items: &[Value], of: &str) -> Result<Result<f64, Value>, Stop> {
        let mut total = 0.0;
        for item in items {
            self.spend(1)?;
            match item {
                Value::Number(n) => total += n,
                item => return self.not_a(of, item, "number").map(Err),
            }
        }
        Ok(Ok(total))
    }

    /// `source->name(args)`: what a collection can do.
    fn collection_operation(
        &self,
        source: &Collection,
        name: &str,
        of: &str,
        args: &[Value],
        calls: u32,
    ) -> Valued {
        if let Some(bad) = args.iter().find(|arg| matches!(arg, Value::Invalid(_))) {
            return Ok(bad.clone());
        }
        let Collection { items, kind, .. } = source;
        let kind = *kind;
        self.spend(items.len() as u64)?;
        let first = args.first().cloned().unwrap_or(Value::Undefined).or_null();
        let other = match &first {
            Value::Collection(other) => Some(other),
            _ => None,
        };
        let wants = || Ok(Value::invalid(format!("{name} wants a collection")));
        let empty = |what: &str| Value::invalid(format!("{of} is empty: it has no {what}"));
        let list = |more: &[&[Value]]| -> Vec<Value> { more.concat() };
        let one = std::slice::from_ref(&first);
        match name {
            "size" => Ok(Value::Number(items.len() as f64)),
            "isEmpty" => Ok(Value::Boolean(items.is_empty())),
            "notEmpty" => Ok(Value::Boolean(!items.is_empty())),
            "includes" => Ok(Value::Boolean(self.holds(items, &first)?)),
            "excludes" => Ok(Value::Boolean(!self.holds(items, &first)?)),
            "includesAll" | "excludesAll" => {
                let Some(other) = other else {
                    return wants();
                };
                for one in &other.items {
                    if self.holds(items, one)? != (name == "includesAll") {
                        return Ok(Value::Boolean(false));
                    }
                }
                Ok(Value::Boolean(true))
            }
            "count" => {
                let mut count = 0;
                for item in items {
                    count += u32::from(self.same(item, &first)?);
                }
                Ok(Value::Number(f64::from(count)))
            }
            "sum" => Ok(self.sum(items, of)?.map_or_else(|why| why, Value::Number)),
            "max" | "min" => {
                if items.is_empty() {
                    return Ok(empty(name));
                }
                if let Err(why) = self.sum(items, of)? {
                    return Ok(why);
                }
                limits::at_once(items.len(), calls)?;
                let max = name == "max";
                let numbers = items.iter().map(|item| match item {
                    Value::Number(n) => *n,
                    _ => f64::NAN,
                });
                let top = numbers.reduce(|a, b| extreme(max, a, b));
                Ok(top.map_or(Value::Undefined, Value::Number))
            }
            "including" | "append" => self.collection_of(kind, list(&[items, one])),
            "prepend" => self.collection_of(kind, list(&[one, items])),
            "excluding" => self.collection(kind, self.among(items, one, false)?),
            "union" => match other {
                Some(other) => self.collection_of(kind, list(&[items, &other.items])),
                None => wants(),
            },
            "intersection" => match other {
                Some(other) => self.collection_of(kind, self.among(items, &other.items, true)?),
                None => wants(),
            },
            "symmetricDifference" => match other {
                Some(other) => {
                    let mut all = self.among(items, &other.items, false)?;
                    all.extend(self.among(&other.items, items, false)?);
                    self.collection_of(CollectionKind::Set, all)
                }
                None => wants(),
            },
            "asSet" => self.collection_of(CollectionKind::Set, items.clone()),
            "asBag" => self.collection_of(CollectionKind::Bag, items.clone()),
            "asSequence" => self.collection_of(CollectionKind::Sequence, items.clone()),
            "asOrderedSet" => self.collection_of(CollectionKind::OrderedSet, items.clone()),
            "first" => Ok(items.first().cloned().unwrap_or_else(|| empty("first"))),
            "last" => Ok(items.last().cloned().unwrap_or_else(|| empty("last"))),
            "at" => {
                let place = first
                    .integer()
                    .filter(|n| *n >= 1.0 && *n <= items.len() as f64);
                match place {
                    Some(n) => Ok(items[n as usize - 1].clone()),
                    None => Ok(Value::invalid(format!(
                        "{of} has no item {}",
                        self.print(&first)?
                    ))),
                }
            }
            "indexOf" => match self.place_of(items, &first)? {
                Some(at) => Ok(Value::Number(at as f64 + 1.0)),
                None => Ok(Value::invalid(format!(
                    "{of} does not hold {}",
                    self.print(&first)?
                ))),
            },
            "reverse" => self.collection(kind, items.iter().rev().cloned().collect()),
            "flatten" => {
                let mut flat = Vec::new();
                for item in items {
                    match item {
                        Value::Collection(inner) => {
                            self.spend(limits::ITEM * inner.items.len() as u64)?;
                            flat.extend_from_slice(&inner.items);
                        }
                        item => flat.push(item.clone()),
                    }
                }
                self.collection_of(kind, flat)
            }
            _ => Ok(Value::invalid(format!(
                "a collection has no operation ->{name}()"
            ))),
        }
    }

    /// The iterators: forAll, exists, select, reject, collect, any, one, isUnique, sortedBy, closure, iterate.
    fn iterate(&self, source: &Collection, id: Id, at: &At) -> Valued {
        let Node::Iterator {
            name,
            variables,
            accumulator,
            body,
            ..
        } = at.document.node(id)
        else {
            unreachable!("an iterator");
        };
        let Collection { items, kind, .. } = source;
        let kind = *kind;
        let inner = at.deeper(limits::BODY_CALLS);
        // The body for one element, or for several variables at once.
        let run = |values: &[&Value], frame: &Frame| -> Valued {
            let mut frame = frame.clone();
            for (at, variable) in variables.iter().enumerate() {
                let value = values.get(at).map_or(Value::Undefined, |v| (*v).clone());
                frame = frame.assign(&variable.name, value);
            }
            if variables.is_empty() {
                frame = frame.inside(values[0].clone());
            }
            self.evaluate(
                *body,
                At {
                    frame,
                    ..inner.clone()
                },
            )
        };
        let run_one = |item: &Value| run(&[item], &at.frame);
        let truth = |value: Value| -> Result<Truth, Stop> {
            Ok(match value {
                Value::Boolean(b) => Truth::Known(b),
                value => Truth::Unknown(self.not_a(at.text(*body), &value, "Boolean")?),
            })
        };
        match &**name {
            "forAll" | "exists" => {
                let wanted = &**name == "exists";
                // Every combination of the variables' values, which the reference makes one variable
                // after the other, passing all so far to a function each time.
                let count = variables.len().max(1);
                let mut combinations: usize = 1;
                for _ in 0..count {
                    combinations = combinations.saturating_mul(items.len());
                    limits::at_once(combinations, at.calls)?;
                }
                if items.is_empty() {
                    return Ok(Value::Boolean(!wanted));
                }
                let mut unknown = None;
                for nth in 0..combinations {
                    let mut rest = nth;
                    let mut values = vec![&items[0]; count];
                    for value in values.iter_mut().rev() {
                        *value = &items[rest % items.len()];
                        rest /= items.len();
                    }
                    match truth(run(&values, &at.frame)?)? {
                        Truth::Known(b) if b == wanted => return Ok(Value::Boolean(wanted)),
                        Truth::Known(_) => {}
                        Truth::Unknown(why) => {
                            unknown.get_or_insert(why);
                        }
                    }
                }
                Ok(unknown.unwrap_or(Value::Boolean(!wanted)))
            }
            "select" | "reject" => {
                let mut kept = Vec::new();
                for item in items {
                    match truth(run_one(item)?)? {
                        Truth::Known(b) if b == (&**name == "select") => kept.push(item.clone()),
                        Truth::Known(_) => {}
                        Truth::Unknown(why) => return Ok(why),
                    }
                }
                self.collection(kind, kept)
            }
            "collect" | "collectNested" => {
                let mut all = Vec::new();
                for item in items {
                    match run_one(item)? {
                        invalid @ Value::Invalid(_) => return Ok(invalid),
                        Value::Collection(more) if &**name == "collect" => {
                            self.push_all(&mut all, &more.items, at.calls)?;
                        }
                        value => all.push(value),
                    }
                }
                self.collection(collected(kind), all)
            }
            "any" | "one" => {
                let mut hits = 0;
                for item in items {
                    match truth(run_one(item)?)? {
                        Truth::Known(true) if &**name == "any" => return Ok(item.clone()),
                        Truth::Known(true) => hits += 1,
                        Truth::Known(false) => {}
                        Truth::Unknown(why) => return Ok(why),
                    }
                }
                Ok(match &**name {
                    "any" => Value::Null,
                    _ => Value::Boolean(hits == 1),
                })
            }
            "isUnique" => {
                let mut seen: Vec<Value> = Vec::new();
                for item in items {
                    let value = run_one(item)?;
                    if matches!(value, Value::Invalid(_)) {
                        return Ok(value);
                    }
                    if self.holds(&seen, &value)? {
                        return Ok(Value::Boolean(false));
                    }
                    seen.push(value);
                }
                Ok(Value::Boolean(true))
            }
            "sortedBy" => {
                let mut keyed = Vec::new();
                for item in items {
                    let key = run_one(item)?;
                    if !matches!(key, Value::Number(_) | Value::Text(_)) {
                        return self.not_a(at.text(*body), &key, "number or String");
                    }
                    keyed.push((key, item.clone()));
                }
                let kind = match kind {
                    CollectionKind::Set | CollectionKind::OrderedSet => CollectionKind::OrderedSet,
                    _ => CollectionKind::Sequence,
                };
                self.spend(keyed.len() as u64 * 16)?;
                self.collection(kind, sorted(keyed)?)
            }
            "closure" => {
                let mut reached: Vec<Value> = Vec::new();
                let mut level = items.clone();
                while !level.is_empty() {
                    let mut next = Vec::new();
                    for item in &level {
                        let value = run_one(item)?;
                        let found: Cow<[Value]> = match &value {
                            Value::Invalid(_) => return Ok(value),
                            Value::Collection(of) => Cow::Borrowed(&of.items),
                            Value::Null => Cow::Borrowed(&[]),
                            value => Cow::Owned(vec![value.clone()]),
                        };
                        for one in found.iter() {
                            if !self.holds(&reached, one)? {
                                reached.push(one.clone());
                                next.push(one.clone());
                            }
                        }
                    }
                    level = next;
                }
                let kind = match is_ordered(kind) {
                    true => CollectionKind::OrderedSet,
                    false => CollectionKind::Set,
                };
                self.collection_of(kind, reached)
            }
            _ => {
                let Some((accumulator, init)) = accumulator else {
                    return Ok(Value::invalid(
                        "iterate wants an accumulator: iterate(i; acc : T = init | …)",
                    ));
                };
                let mut value = self.evaluate(*init, at.deeper(2))?;
                for item in items {
                    let frame = at.frame.with(&accumulator.name, value);
                    value = run(&[item], &frame)?;
                }
                Ok(value)
            }
        }
    }

    /// The binary operators: logic with three values, comparisons, arithmetic.
    fn binary(
        &self,
        op: Op,
        id: Id,
        (left_id, left): (Id, Value),
        (right_id, right): (Id, Value),
        at: &At,
    ) -> Valued {
        let (left_text, right_text) = (at.text(left_id), at.text(right_id));
        if matches!(op, Op::And | Op::Or | Op::Xor | Op::Implies) {
            let truth = |value: Value, text: &str| -> Result<Truth, Stop> {
                Ok(match value {
                    Value::Boolean(b) => Truth::Known(b),
                    value => Truth::Unknown(self.not_a(text, &value, "Boolean")?),
                })
            };
            let (a, b) = (truth(left, left_text)?, truth(right, right_text)?);
            let says =
                |truth: &Truth, wanted: bool| matches!(truth, Truth::Known(b) if *b == wanted);
            let decided = match op {
                Op::And if says(&a, false) || says(&b, false) => Some(false),
                Op::Or if says(&a, true) || says(&b, true) => Some(true),
                Op::Implies if says(&a, false) || says(&b, true) => Some(true),
                _ => None,
            };
            return Ok(match (decided, a, b) {
                (Some(decided), ..) => Value::Boolean(decided),
                (None, Truth::Unknown(why), _) | (None, _, Truth::Unknown(why)) => why,
                (None, Truth::Known(a), Truth::Known(b)) => Value::Boolean(match op {
                    Op::And => true,
                    Op::Xor => a != b,
                    _ => false,
                }),
            });
        }
        if matches!(left, Value::Invalid(_)) {
            return Ok(left);
        }
        if matches!(right, Value::Invalid(_)) {
            return Ok(right);
        }
        match (op, &left, &right) {
            (Op::Equal, ..) => return Ok(Value::Boolean(self.same(&left, &right)?)),
            (Op::NotEqual, ..) => return Ok(Value::Boolean(!self.same(&left, &right)?)),
            (Op::Minus, Value::Collection(a), Value::Collection(b)) => {
                return self.collection_of(a.kind, self.among(&a.items, &b.items, false)?);
            }
            (Op::Plus, Value::Text(a), Value::Text(b)) => return self.joined(a, b),
            _ => {}
        }
        if matches!(op, Op::Less | Op::Greater | Op::LessEq | Op::GreaterEq) {
            let order = match (&left, &right) {
                (Value::Number(a), Value::Number(b)) => a.partial_cmp(b),
                (Value::Text(a), Value::Text(b)) => Some(js::utf16_cmp(a, b)),
                (Value::Null, _) => return Ok(no_value(left_text)),
                (_, Value::Null) => return Ok(no_value(right_text)),
                _ => {
                    return Ok(Value::invalid(format!(
                        "{} compares {} with {}",
                        at.text(id),
                        self.print(&left)?,
                        self.print(&right)?
                    )));
                }
            };
            return Ok(Value::Boolean(match op {
                Op::Less => order == Some(Ordering::Less),
                Op::Greater => order == Some(Ordering::Greater),
                Op::LessEq => order.is_some_and(Ordering::is_le),
                _ => order.is_some_and(Ordering::is_ge),
            }));
        }
        match (&left, &right) {
            (Value::Number(a), Value::Number(b)) => Ok(arithmetic(op, *a, *b)),
            (Value::Number(_), _) => self.not_a(right_text, &right, "number"),
            _ => self.not_a(left_text, &left, "number"),
        }
    }
}

/// What a collect over a collection of a kind gives: a sequence in its order, else a bag.
fn collected(kind: CollectionKind) -> CollectionKind {
    match is_ordered(kind) {
        true => CollectionKind::Sequence,
        false => CollectionKind::Bag,
    }
}

/// Whether a value holds an object anywhere.
pub(crate) fn holds_object(value: &Value) -> bool {
    match value {
        Value::Object(_) => true,
        Value::Collection(of) => of.items.iter().any(holds_object),
        Value::Tuple(of) => of.parts.values().any(holds_object),
        _ => false,
    }
}
