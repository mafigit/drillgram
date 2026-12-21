//! What OCL's `self` and `allInstances` are in a workspace (`oclModel.ts`), read from the model
//! alone: the objects of the object diagrams, the boxes and connections as instances of their
//! metaclasses, a stereotype's instance on a box. And the worlds laid over them (`oclLayers.ts`):
//! the definitions (`def:`) every expression of their context reads, and the state the calls of a
//! sequence diagram left.
//!
//! An object is a handle (`value::Object`) and the `Host` says what it is, so that a world of ten
//! thousand objects takes nothing until something is read of it, and no object holds the others.

use std::cell::{Cell, OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};
use serde_json::Value as Json;

use super::limits::{self, Stop};
use super::parse::{CollectionKind, Document, Id, Variable};
use super::value::{Feature, Object, Value};
use crate::js;
use crate::model::{Connection, ModelObject, Workspace};
use crate::scene::key::UML_CLASSIFIERS;
use crate::session::diagram::{generals, specializes};
use crate::session::read::Stereotype;

type Valued = Result<Value, Stop>;

// ---------------------------------------------------------------------------------------------
// UML data, as the model writes it (`well_shaped` sees to that).

pub(crate) fn text<'v>(of: &'v Json, key: &str) -> Option<&'v str> {
    of.get(key).and_then(Json::as_str)
}

pub(crate) fn list<'v>(of: &'v Json, key: &str) -> &'v [Json] {
    of.get(key)
        .and_then(Json::as_array)
        .map_or(&[], Vec::as_slice)
}

fn says(of: &Json, key: &str) -> bool {
    of.get(key) == Some(&Json::Bool(true))
}

pub(crate) fn metaclass(uml: Option<&Json>) -> Option<&str> {
    uml.and_then(|uml| text(uml, "metaclass"))
}

pub(crate) fn is_classifier(metaclass: Option<&str>) -> bool {
    metaclass.is_some_and(|m| UML_CLASSIFIERS.contains(&m))
}

/// `isUmlMetaclassName`.
pub(crate) fn is_metaclass(name: &str) -> bool {
    generals(name).is_some()
}

pub(crate) fn object_of<'w>(ws: &'w Workspace, id: &str) -> Option<&'w ModelObject> {
    ws.model.objects.iter().find(|o| o.id == id)
}

/// `lowerFirst`: a character JavaScript keeps in two halves stays as it is.
pub(crate) fn lower_first(name: &str) -> String {
    let mut chars = name.chars();
    match chars.next() {
        Some(first) if first.len_utf16() == 1 => {
            js::lower(first.encode_utf8(&mut [0; 4])) + chars.as_str()
        }
        _ => name.to_string(),
    }
}

/// Whether the UML data OCL reads is as the model writes it: texts, lists of rows with their names.
fn well_shaped(ws: &Workspace) -> bool {
    let texts = |of: &Json, keys: &[&str]| {
        keys.iter()
            .all(|key| of.get(key).is_none_or(Json::is_string))
    };
    let named = |of: &Json, name: &str| text(of, name).is_some();
    let lists = |of: &Json, key: &str, well: &dyn Fn(&Json) -> bool| match of.get(key) {
        None => true,
        Some(Json::Array(rows)) => rows.iter().all(well),
        Some(_) => false,
    };
    let row = |keys: &'static [&'static str]| move |of: &Json| named(of, "name") && texts(of, keys);
    let attribute = row(&["type", "visibility", "multiplicity", "defaultValue"]);
    let parameter = row(&["type", "direction", "multiplicity"]);
    let operation = |of: &Json| {
        named(of, "name")
            && texts(of, &["returnType", "visibility"])
            && lists(of, "parameters", &parameter)
    };
    let slot = |of: &Json| named(of, "feature") && texts(of, &["value"]);
    let end = |uml: &Json, key: &str| {
        uml.get(key).is_none_or(|end| {
            end.is_object() && texts(end, &["role", "multiplicity", "aggregation"])
        })
    };
    let tagged = |uml: &Json| {
        uml.get("taggedValues").is_none_or(|tagged| {
            tagged.as_object().is_some_and(|all| {
                all.values().all(|values| {
                    values
                        .as_object()
                        .is_some_and(|values| values.values().all(Json::is_string))
                })
            })
        })
    };
    let words = [
        "visibility",
        "type",
        "multiplicity",
        "classifier",
        "kind",
        "specification",
        "connection",
    ];
    let boxes = ws.model.objects.iter().all(|o| {
        o.uml.as_ref().is_none_or(|uml| {
            named(uml, "metaclass")
                && texts(uml, &words)
                && lists(uml, "attributes", &attribute)
                && lists(uml, "operations", &operation)
                && lists(uml, "slots", &slot)
                && ["literals", "provided", "required", "stereotypes"]
                    .iter()
                    .all(|key| lists(uml, key, &Json::is_string))
                && tagged(uml)
        })
    });
    let lines = ws.model.connections.iter().all(|c| {
        c.uml.as_ref().is_none_or(|uml| {
            named(uml, "metaclass")
                && texts(uml, &["association"])
                && end(uml, "source")
                && end(uml, "target")
        })
    });
    let mut ids = HashSet::new();
    let once = ws
        .model
        .objects
        .iter()
        .map(|o| &o.id)
        .chain(ws.model.connections.iter().map(|c| &c.id))
        .all(|id| ids.insert(id));
    boxes && lines && once
}

/// `generalizationChain`: a box and those it specializes, nearest first, each once.
pub(crate) fn generalization_chain<'w>(ws: &'w Workspace, id: &str) -> Vec<&'w ModelObject> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut chain = Vec::new();
    let mut level: Vec<&str> = ws
        .model
        .objects
        .iter()
        .filter(|o| o.id == id)
        .take(1)
        .map(|o| o.id.as_str())
        .collect();
    while !level.is_empty() {
        let mut next = Vec::new();
        for at in level {
            if !seen.insert(at) {
                continue;
            }
            chain.extend(object_of(ws, at));
            next.extend(
                ws.model
                    .connections
                    .iter()
                    .filter(|c| c.from == at && metaclass(c.uml.as_ref()) == Some("Generalization"))
                    .map(|c| c.to.as_str()),
            );
        }
        level = next;
    }
    chain
}

/// `generalNames`.
pub(crate) fn general_names<'w>(ws: &'w Workspace, id: Option<&str>) -> IndexSet<&'w str> {
    id.map(|id| {
        generalization_chain(ws, id)
            .into_iter()
            .map(|o| o.name.as_str())
            .collect()
    })
    .unwrap_or_default()
}

/// `parseMultiplicity`: the lower bound and the upper one, infinite for `*`.
pub(crate) fn bounds_of(said: &str) -> Option<(f64, f64)> {
    let trimmed = js::trim(said);
    let breaks = |c| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}');
    let bare = trimmed
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .map(js::trim)
        .filter(|inside| !inside.contains(breaks))
        .unwrap_or(trimmed);
    let number = |part: &str| {
        (1..=9)
            .contains(&part.len())
            .then(|| part.bytes().all(|b| b.is_ascii_digit()))
            .filter(|digits| *digits)
            .and_then(|_| part.parse::<f64>().ok())
    };
    let upper = |part: &str| match part {
        "*" => Some(f64::INFINITY),
        part => number(part),
    };
    let parts: Vec<&str> = bare.split("..").map(js::trim).collect();
    match parts[..] {
        ["*"] => Some((0.0, f64::INFINITY)),
        [only] => number(only).map(|n| (n, n)),
        [lower, up] => Some((number(lower)?, upper(up)?)),
        _ => None,
    }
}

/// Whether an end reaches many: its multiplicity's upper bound, or one that says nothing.
fn is_many(end: Option<&Json>) -> bool {
    bounds_of(end.and_then(|e| text(e, "multiplicity")).unwrap_or("1"))
        .is_none_or(|(_, upper)| upper > 1.0)
}

fn is_whole(said: &str) -> bool {
    let digits = said.strip_prefix(['+', '-']).unwrap_or(said);
    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())
}

/// `/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/`.
fn is_real(said: &str) -> bool {
    let rest = said.strip_prefix(['+', '-']).unwrap_or(said);
    let (mantissa, exponent) = match rest.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, Some(exponent)),
        None => (rest, None),
    };
    let digits = |part: &str| part.bytes().all(|b| b.is_ascii_digit());
    let well = match mantissa.split_once('.') {
        Some((whole, part)) => {
            digits(whole) && digits(part) && !(whole.is_empty() && part.is_empty())
        }
        None => !mantissa.is_empty() && digits(mantissa),
    };
    well && exponent.is_none_or(is_whole)
}

type Enumerations<'w> = HashMap<&'w str, Vec<&'w str>>;

/// `literalValue`: a literal as written read as its type; one of no type by its form.
pub(crate) fn literal_value(
    written: &str,
    of_type: Option<&str>,
    enumerations: Option<&Enumerations>,
) -> Value {
    let said = js::trim(written);
    if said == "null" {
        return Value::Null;
    }
    let number = || Value::Number(said.parse().unwrap_or(f64::NAN));
    if let Some(name) = of_type
        && let Some(literals) = enumerations.and_then(|all| all.get(name))
    {
        let literal = said
            .strip_prefix(name)
            .and_then(|rest| rest.strip_prefix("::"))
            .unwrap_or(said);
        return match literals.contains(&literal) {
            true => Value::Enum(name.into(), literal.into()),
            false => Value::invalid(format!("{said} is no literal of {name}")),
        };
    }
    let quoted = || {
        let inside = ['\'', '"']
            .iter()
            .find_map(|q| said.strip_prefix(*q).and_then(|rest| rest.strip_suffix(*q)));
        Value::text(inside.unwrap_or(said))
    };
    let no = |what: &str| Value::invalid(format!("{said} is no {what}"));
    match of_type {
        Some("Integer") if is_whole(said) => number(),
        Some("Integer") => no("Integer"),
        Some("Real") if is_real(said) => number(),
        Some("Real") => no("Real"),
        Some("UnlimitedNatural") => match said {
            "*" => Value::Number(f64::INFINITY),
            said if !said.is_empty() && said.bytes().all(|b| b.is_ascii_digit()) => number(),
            _ => no("UnlimitedNatural"),
        },
        Some("Boolean") => match said {
            "true" => Value::Boolean(true),
            "false" => Value::Boolean(false),
            _ => no("Boolean"),
        },
        None if is_whole(said) || is_real(said) => number(),
        None if said == "true" || said == "false" => Value::Boolean(said == "true"),
        _ => quoted(),
    }
}

// ---------------------------------------------------------------------------------------------
// The worlds.

/// An end of an association an object's class has: what the object calls the other ones.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct End<'w> {
    pub association: &'w str,
    pub many: bool,
    /// What the objects at that end call this one.
    pub opposite: String,
}

struct Slot<'w> {
    feature: &'w str,
    of_type: Option<&'w str>,
    said: Option<&'w str>,
}

struct Link<'w> {
    /// What the object calls the other one.
    name: String,
    to: &'w str,
    /// Whether the association's end there is many; nothing without an association.
    many: Option<bool>,
}

struct Instance<'w> {
    id: &'w str,
    classifier: Option<&'w str>,
    kinds: IndexSet<&'w str>,
    slots: Vec<Slot<'w>>,
    links: Vec<Link<'w>>,
    /// The attributes of its class and those it specializes, with their types.
    attributes: IndexMap<&'w str, Option<&'w str>>,
    ends: IndexMap<String, End<'w>>,
}

/// The objects of the object diagrams (`instanceWorld`).
pub(crate) struct Instances<'w> {
    objects: IndexMap<&'w str, Instance<'w>>,
    enumerations: Enumerations<'w>,
    classifiers: HashSet<&'w str>,
}

#[derive(Clone, Copy)]
enum Entry<'w> {
    Box(&'w ModelObject, &'w Json),
    Line(&'w Connection, &'w Json),
}

/// The boxes and the connections with UML data (`elementWorld`).
pub(crate) struct Elements<'w> {
    entries: IndexMap<&'w str, Entry<'w>>,
    boxes: usize,
}

/// A world of objects: which names are types, and the instances of one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum World {
    Instances,
    Elements,
    Layer(usize),
}

/// The objects a definition is defined for.
#[derive(Clone, Debug)]
pub(crate) enum DefinedFor {
    /// Those of a class or a metaclass, by its name.
    Kind(Rc<str>),
    /// The box or connection of this id.
    Element(String),
    /// Whatever it is asked of: the instance of a stereotype.
    Any,
}

/// An attribute (no parameters) or an operation a `def:` defines.
#[derive(Clone, Debug)]
pub(crate) struct Definition {
    pub name: Rc<str>,
    pub parameters: Option<Vec<Variable>>,
    pub document: Rc<Document>,
    pub expression: Id,
    pub of: DefinedFor,
}

/// Why a property is not known, by its name.
pub(crate) type Unknown = Rc<dyn Fn(&str) -> String>;

/// What the calls so far say of an object: what they determined, and why any other property is not
/// known.
#[derive(Clone, Default)]
pub(crate) struct ObjectState {
    pub known: HashMap<Rc<str>, Value>,
    /// Why any property not known here is not known; without it, it is as it was before.
    pub unknown: Option<Unknown>,
    /// Why an end of its links is not known, by its name, before the reason of all.
    pub ends: HashMap<String, String>,
}

impl ObjectState {
    pub fn why(&self, name: &str) -> Option<String> {
        self.ends
            .get(name)
            .cloned()
            .or_else(|| self.unknown.as_ref().map(|unknown| unknown(name)))
    }
}

/// The state of the objects the calls reached, by their places among the instances.
pub(crate) type State = Rc<HashMap<usize, Rc<ObjectState>>>;

/// Which properties of which objects an evaluation read.
pub(crate) type Reads = HashSet<(usize, Rc<str>)>;

/// What definitions gave, by the object and the name, with what each read.
type Worked = HashMap<(usize, Rc<str>), (Value, Rc<Reads>)>;

/// A world with definitions and a state over it (`layered`).
struct Layer {
    /// The world it lies over: `World::Instances` or `World::Elements`.
    base: World,
    definitions: Rc<Vec<Definition>>,
    state: State,
    /// The world before a call, whose objects are what `@pre` reads of this one's.
    before: Option<usize>,
    /// The world after the call this one is before.
    after: Cell<Option<usize>>,
    /// Whether what is read of its objects is noted.
    noted: bool,
    worked: RefCell<Worked>,
    working: RefCell<HashSet<(usize, Rc<str>)>>,
}

/// The instance of a stereotype on a box (`stereotypeInstance`).
struct Applied<'w> {
    element: Object,
    of: &'w ModelObject,
    stereotype: Rc<Stereotype>,
    definitions: Rc<Vec<Definition>>,
    world: World,
    worked: RefCell<HashMap<Rc<str>, Value>>,
    working: RefCell<HashSet<Rc<str>>>,
}

/// A workspace as OCL reads it, and what one question has taken so far.
pub(crate) struct Host<'w> {
    pub ws: &'w Workspace,
    instances: OnceCell<Instances<'w>>,
    elements: OnceCell<Elements<'w>>,
    layers: RefCell<Vec<Rc<Layer>>>,
    applied: RefCell<Vec<Rc<Applied<'w>>>>,
    pub reads: RefCell<Option<Reads>>,
    steps: Cell<u64>,
    pub(super) level: Cell<u32>,
    /// How many operations of definitions run in one another, of objects and of stereotypes.
    running: Cell<u32>,
    running_of_stereotypes: Cell<u32>,
}

/// How deep a definition's operation may call itself, as the reference has it.
const DEPTH: u32 = 64;

/// What a determining equation may not read: the state after the call.
pub(crate) const READS_AFTER: &str = "it reads the state after the call";

impl<'w> Host<'w> {
    pub fn new(ws: &'w Workspace) -> Result<Host<'w>, Stop> {
        if !well_shaped(ws) {
            return Err(limits::ODD_DATA);
        }
        Ok(Host {
            ws,
            instances: OnceCell::new(),
            elements: OnceCell::new(),
            layers: RefCell::default(),
            applied: RefCell::default(),
            reads: RefCell::default(),
            steps: Cell::new(0),
            level: Cell::new(0),
            running: Cell::new(0),
            running_of_stereotypes: Cell::new(0),
        })
    }

    /// Note that something took so many steps; stops where it takes too long.
    pub fn spend(&self, steps: u64) -> Result<(), Stop> {
        let all = self.steps.get() + steps;
        self.steps.set(all);
        if all > limits::STEPS {
            return Err(limits::TOO_LONG);
        }
        Ok(())
    }

    /// A collection of these items as they are, its room taken.
    pub fn collection(&self, kind: CollectionKind, items: Vec<Value>) -> Valued {
        self.spend(limits::ITEM * items.len() as u64 + 1)?;
        Value::collection(kind, items)
    }

    pub fn instances(&self) -> &Instances<'w> {
        self.instances.get_or_init(|| Instances::of(self.ws))
    }

    pub fn elements(&self) -> &Elements<'w> {
        self.elements.get_or_init(|| Elements::of(self.ws))
    }

    /// Lay definitions and a state over a world (`layered`). `before`: the world before a call,
    /// whose objects then lead to these.
    pub fn layered(
        &self,
        base: World,
        definitions: Rc<Vec<Definition>>,
        state: State,
        before: Option<World>,
        noted: bool,
    ) -> World {
        let mut layers = self.layers.borrow_mut();
        let before = match before {
            Some(World::Layer(at)) => Some(at),
            _ => None,
        };
        if let Some(before) = before {
            layers[before].after.set(Some(layers.len()));
        }
        layers.push(Rc::new(Layer {
            base,
            definitions,
            state,
            before,
            after: Cell::new(None),
            noted,
            worked: RefCell::default(),
            working: RefCell::default(),
        }));
        World::Layer(layers.len() - 1)
    }

    fn layer(&self, at: usize) -> Rc<Layer> {
        self.layers.borrow()[at].clone()
    }

    /// The instance of a stereotype on a box, its element the box's in `world`.
    pub fn applied(
        &self,
        element: Object,
        of: &'w ModelObject,
        stereotype: Rc<Stereotype>,
        definitions: Rc<Vec<Definition>>,
        world: World,
    ) -> Object {
        let mut applied = self.applied.borrow_mut();
        applied.push(Rc::new(Applied {
            element,
            of,
            stereotype,
            definitions,
            world,
            worked: RefCell::default(),
            working: RefCell::default(),
        }));
        Object::Stereotype(applied.len() - 1)
    }

    /// How many objects a world has, and one by its place or id.
    pub fn size(&self, world: World) -> usize {
        match world {
            World::Instances => self.instances().objects.len(),
            World::Elements => self.elements().entries.len(),
            World::Layer(at) => self.size(self.layer(at).base),
        }
    }

    pub fn nth(&self, world: World, at: usize) -> Object {
        match world {
            World::Instances => Object::Instance(at),
            World::Elements => Object::Element(at),
            World::Layer(layer) => Object::Layer(layer, at),
        }
    }

    pub fn by_id(&self, world: World, id: &str) -> Option<Object> {
        let at = match world {
            World::Instances => self.instances().objects.get_index_of(id),
            World::Elements => self.elements().entries.get_index_of(id),
            World::Layer(layer) => return self.by_id_in(layer, id),
        }?;
        Some(self.nth(world, at))
    }

    fn by_id_in(&self, layer: usize, id: &str) -> Option<Object> {
        match self.by_id(self.layer(layer).base, id)? {
            Object::Instance(at) | Object::Element(at) => Some(Object::Layer(layer, at)),
            _ => None,
        }
    }

    /// The object of the world under a layer.
    fn under(&self, layer: &Layer, at: usize) -> Object {
        self.nth(layer.base, at)
    }

    // What a world knows.

    pub fn is_type(&self, world: World, name: &str) -> bool {
        match world {
            World::Instances => {
                let instances = self.instances();
                instances.classifiers.contains(name) || instances.enumerations.contains_key(name)
            }
            World::Elements => is_metaclass(name),
            World::Layer(at) => self.is_type(self.layer(at).base, name),
        }
    }

    /// The instances of a type; none for what is no type of the world.
    pub fn all_instances(&self, world: World, of_type: &str) -> Result<Option<Vec<Value>>, Stop> {
        let base = match world {
            World::Layer(at) => {
                let base = self.layer(at).base;
                let all = self.all_instances(base, of_type)?;
                return Ok(all.map(|all| {
                    all.into_iter()
                        .map(|value| match value {
                            Value::Object(Object::Instance(i) | Object::Element(i)) => {
                                Value::Object(Object::Layer(at, i))
                            }
                            value => value,
                        })
                        .collect()
                }));
            }
            base => base,
        };
        if base == World::Instances {
            let instances = self.instances();
            if let Some(literals) = instances.enumerations.get(of_type) {
                let name: Rc<str> = of_type.into();
                return Ok(Some(
                    literals
                        .iter()
                        .map(|one| Value::Enum(name.clone(), (*one).into()))
                        .collect(),
                ));
            }
            if !instances.classifiers.contains(of_type) {
                return Ok(None);
            }
        } else if !is_metaclass(of_type) {
            return Ok(None);
        }
        let many = match base {
            World::Elements => self.elements().boxes,
            _ => self.size(base),
        };
        self.spend(limits::ITEM * many as u64)?;
        Ok(Some(
            (0..many)
                .map(|at| self.nth(base, at))
                .filter(|object| self.is_kind_of(object, of_type))
                .map(Value::Object)
                .collect(),
        ))
    }

    // What an object is.

    pub fn type_of(&self, object: &Object) -> String {
        match object {
            Object::Instance(at) => self.instances().objects[*at]
                .classifier
                .unwrap_or("OclAny")
                .into(),
            Object::Element(at) => match self.elements().entries[*at] {
                Entry::Box(_, uml) | Entry::Line(_, uml) => {
                    text(uml, "metaclass").unwrap_or_default().into()
                }
            },
            Object::Feature(feature) => feature.of_type.into(),
            Object::Layer(layer, at) => self.type_of(&self.under(&self.layer(*layer), *at)),
            Object::Stereotype(at) => self.applied.borrow()[*at].stereotype.name.clone(),
            Object::After(object) | Object::Receiver(object) | Object::Fresh(object) => {
                self.type_of(object)
            }
        }
    }

    pub fn id_of(&self, object: &Object) -> String {
        match object {
            Object::Instance(at) => self.instances().objects[*at].id.into(),
            Object::Element(at) => self.elements().id(*at).into(),
            Object::Feature(feature) => {
                let name = feature.parts.iter().find(|(name, _)| *name == "name");
                let said = match name {
                    Some((_, Value::Text(name))) => name,
                    _ => "null",
                };
                format!("{}:{said}", feature.of_type)
            }
            Object::Layer(layer, at) => self.id_of(&self.under(&self.layer(*layer), *at)),
            Object::Stereotype(at) => {
                let applied = self.applied.borrow()[*at].clone();
                format!("{}.{}", applied.of.id, applied.stereotype.name)
            }
            Object::After(object) | Object::Receiver(object) | Object::Fresh(object) => {
                self.id_of(object)
            }
        }
    }

    /// Whether two are the same object to OCL: by their ids and types.
    pub fn is_same(&self, a: &Object, b: &Object) -> bool {
        match (a, b) {
            (Object::Instance(a), Object::Instance(b))
            | (Object::Element(a), Object::Element(b)) => a == b,
            (Object::Layer(world, a), Object::Layer(other, b)) if world == other => a == b,
            _ => self.id_of(a) == self.id_of(b) && self.type_of(a) == self.type_of(b),
        }
    }

    pub fn is_kind_of(&self, object: &Object, of_type: &str) -> bool {
        let any = of_type == "OclAny" || of_type == "Element";
        match object {
            Object::Instance(at) => {
                of_type == "OclAny" || self.instances().objects[*at].kinds.contains(of_type)
            }
            Object::Element(at) => match self.elements().entries[*at] {
                Entry::Box(_, uml) => {
                    let own = text(uml, "metaclass").unwrap_or_default();
                    any || own == of_type || specializes(own, of_type)
                }
                Entry::Line(_, uml) => {
                    any || of_type == "Relationship" || text(uml, "metaclass") == Some(of_type)
                }
            },
            Object::Feature(feature) => {
                any || feature.of_type == of_type || specializes(feature.of_type, of_type)
            }
            Object::Layer(layer, at) => {
                self.is_kind_of(&self.under(&self.layer(*layer), *at), of_type)
            }
            Object::Stereotype(at) => {
                let applied = self.applied.borrow()[*at].clone();
                applied.stereotype.name == of_type || self.is_kind_of(&applied.element, of_type)
            }
            Object::After(object) | Object::Receiver(object) | Object::Fresh(object) => {
                self.is_kind_of(object, of_type)
            }
        }
    }

    /// The object as it was before a call, which `@pre` reads.
    pub fn before(&self, object: &Object) -> Option<Object> {
        match object {
            Object::Layer(layer, at) => {
                let before = self.layer(*layer).before?;
                Some(Object::Layer(before, *at))
            }
            Object::After(object) | Object::Receiver(object) => Some((**object).clone()),
            _ => None,
        }
    }

    /// A value read with `@pre`: the objects it holds are those after the call again.
    pub fn after_call(&self, value: Value) -> Valued {
        match value {
            Value::Object(object) => Ok(Value::Object(self.object_after(object))),
            Value::Collection(of) => {
                let items: Result<Vec<Value>, Stop> = of
                    .items
                    .iter()
                    .map(|item| self.after_call(item.clone()))
                    .collect();
                self.collection(of.kind, items?)
            }
            value => Ok(value),
        }
    }

    fn object_after(&self, object: Object) -> Object {
        if let Object::Layer(layer, at) = object
            && let Some(after) = self.layer(layer).after.get()
        {
            return Object::Layer(after, at);
        }
        match self.before(&object) {
            Some(_) => object,
            None => Object::After(Rc::new(object)),
        }
    }

    // What an object has.

    /// A property's value; `Undefined` when it has none of that name.
    pub fn property(&self, object: &Object, name: &Rc<str>, calls: u32) -> Valued {
        self.spend(limits::NODE)?;
        // What an object that has the property says instead of its value.
        let hidden = |inner: &Object, reason: &dyn Fn() -> String| {
            Ok(match self.property(inner, name, calls + 1)? {
                Value::Undefined => Value::Undefined,
                _ => Value::invalid(reason()),
            })
        };
        match object {
            Object::Instance(at) => self.instances().property(self, *at, name),
            Object::Element(at) => self.elements().property(self, *at, name),
            Object::Feature(feature) => Ok(feature
                .parts
                .iter()
                .find(|(part, _)| *part == &**name)
                .map_or(Value::Undefined, |(_, value)| value.clone())),
            Object::Layer(layer, at) => self.layer_property(*layer, *at, name, calls),
            Object::Stereotype(at) => self.applied_property(*at, name, calls),
            Object::After(inner) => hidden(inner, &|| {
                format!("{name} after the call is not in the model")
            }),
            Object::Receiver(inner) => hidden(inner, &|| READS_AFTER.into()),
            Object::Fresh(inner) => hidden(inner, &|| {
                format!("{name} of an object being created has no value yet")
            }),
        }
    }

    /// Whether an object can have an operation besides OCL's own.
    pub fn has_operations(&self, object: &Object) -> bool {
        matches!(object, Object::Layer(..) | Object::Stereotype(_))
    }

    /// The value of an operation it has besides OCL's own; `Undefined` when it has none of that name.
    pub fn operation(&self, object: &Object, name: &Rc<str>, args: &[Value], calls: u32) -> Valued {
        match object {
            Object::Layer(at, _) => {
                let layer = self.layer(*at);
                let Some(defined) = self.definition(object, &layer, name, true) else {
                    return Ok(Value::Undefined);
                };
                self.run_operation(
                    object,
                    defined,
                    World::Layer(*at),
                    args,
                    &self.running,
                    calls,
                )
            }
            Object::Stereotype(at) => {
                let applied = self.applied.borrow()[*at].clone();
                match named(&applied.definitions, name, true) {
                    Some(defined) => self.run_operation(
                        object,
                        defined,
                        applied.world,
                        args,
                        &self.running_of_stereotypes,
                        calls,
                    ),
                    None => self.operation(&applied.element, name, args, calls + 1),
                }
            }
            _ => Ok(Value::Undefined),
        }
    }

    fn run_operation(
        &self,
        object: &Object,
        defined: &Definition,
        world: World,
        args: &[Value],
        running: &Cell<u32>,
        calls: u32,
    ) -> Valued {
        let name = &defined.name;
        let parameters = defined.parameters.as_deref().unwrap_or_default();
        if args.len() != parameters.len() {
            let one = if parameters.len() == 1 { "" } else { "s" };
            return Ok(Value::invalid(format!(
                "{name} takes {} argument{one}, not {}",
                parameters.len(),
                args.len()
            )));
        }
        if running.get() >= DEPTH {
            return Ok(Value::invalid(format!(
                "the definition of {name} calls itself more than {DEPTH} deep"
            )));
        }
        running.set(running.get() + 1);
        let variables: Vec<(Rc<str>, Value)> = parameters
            .iter()
            .zip(args)
            .map(|(parameter, arg)| (parameter.name.clone(), arg.clone()))
            .collect();
        let value = self.run(
            &defined.document,
            defined.expression,
            Value::Object(object.clone()),
            &variables,
            world,
            calls + limits::DEFINITION_CALLS,
        );
        running.set(running.get() - 1);
        value
    }

    fn definition<'d>(
        &self,
        object: &Object,
        layer: &'d Layer,
        name: &str,
        operation: bool,
    ) -> Option<&'d Definition> {
        layer.definitions.iter().find(|one| {
            &*one.name == name
                && one.parameters.is_some() == operation
                && self.is_defined_for(one, object)
        })
    }

    /// Whether a definition is one of an object.
    pub fn is_defined_for(&self, definition: &Definition, object: &Object) -> bool {
        match &definition.of {
            DefinedFor::Kind(name) => self.is_kind_of(object, name),
            DefinedFor::Element(id) => self.id_of(object) == *id,
            DefinedFor::Any => true,
        }
    }

    fn note(&self, reads: impl IntoIterator<Item = (usize, Rc<str>)>) {
        if let Some(noted) = &mut *self.reads.borrow_mut() {
            noted.extend(reads);
        }
    }

    fn layer_property(&self, world: usize, at: usize, name: &Rc<str>, calls: u32) -> Valued {
        let layer = self.layer(world);
        if layer.noted {
            self.note([(at, name.clone())]);
        }
        let said = layer.state.get(&at);
        if let Some(known) = said.and_then(|said| said.known.get(name)) {
            return self.relink(known.clone(), world);
        }
        let own = self.property(&self.under(&layer, at), name, calls + 1)?;
        if !own.is_undefined() {
            return match said.and_then(|said| said.why(name)) {
                Some(why) => Ok(Value::invalid(why)),
                None => self.wrap(own, world),
            };
        }
        let object = Object::Layer(world, at);
        let Some(defined) = self.definition(&object, &layer, name, false) else {
            return Ok(Value::Undefined);
        };
        let key = (at, name.clone());
        let done = layer.worked.borrow().get(&key).cloned();
        if let Some((value, reads)) = done {
            if layer.noted {
                self.spend(reads.len() as u64)?;
                self.note(reads.iter().cloned());
            }
            return Ok(value);
        }
        if !layer.working.borrow_mut().insert(key.clone()) {
            return Ok(Value::invalid(format!(
                "the definition of {name} reads itself"
            )));
        }
        // What it reads is noted with it, to be said again each time it is read.
        let outer = layer.noted.then(|| self.reads.replace(Some(Reads::new())));
        let value = self.run(
            &defined.document,
            defined.expression,
            Value::Object(object),
            &[],
            World::Layer(world),
            calls + limits::DEFINITION_CALLS,
        )?;
        let mut reads = Reads::new();
        if let Some(outer) = outer {
            reads = self.reads.replace(outer).unwrap_or_default();
            self.note(reads.iter().cloned());
        }
        layer.working.borrow_mut().remove(&key);
        layer
            .worked
            .borrow_mut()
            .insert(key, (value.clone(), Rc::new(reads)));
        Ok(value)
    }

    fn mapped(&self, value: Value, object: &dyn Fn(Object) -> Object) -> Valued {
        match value {
            Value::Object(one) => Ok(Value::Object(object(one))),
            Value::Collection(of) => {
                let items: Result<Vec<Value>, Stop> = of
                    .items
                    .iter()
                    .map(|item| self.mapped(item.clone(), object))
                    .collect();
                self.collection(of.kind, items?)
            }
            Value::Tuple(of) => {
                let parts: Result<IndexMap<Rc<str>, Value>, Stop> = of
                    .parts
                    .iter()
                    .map(|(name, part)| Ok((name.clone(), self.mapped(part.clone(), object)?)))
                    .collect();
                self.spend(limits::ITEM * of.parts.len() as u64)?;
                Value::tuple(parts?)
            }
            value => Ok(value),
        }
    }

    /// The objects of the world under a layer, in a value read there: this layer's.
    fn wrap(&self, value: Value, world: usize) -> Valued {
        self.mapped(value, &|object| match object {
            Object::Instance(at) | Object::Element(at) => Object::Layer(world, at),
            object => object,
        })
    }

    /// What a state determined may hold objects of the world before the call: this world's, by id.
    fn relink(&self, value: Value, world: usize) -> Valued {
        self.mapped(value, &|object| match object {
            Object::Layer(_, at) => Object::Layer(world, at),
            object => self.by_id_in(world, &self.id_of(&object)).unwrap_or(object),
        })
    }

    fn applied_property(&self, at: usize, name: &Rc<str>, calls: u32) -> Valued {
        let applied = self.applied.borrow()[at].clone();
        let (of, stereotype) = (applied.of, &applied.stereotype);
        let uml = of.uml.as_ref();
        let tag = stereotype
            .tags
            .as_array()
            .and_then(|tags| tags.iter().find(|tag| text(tag, "name") == Some(name)));
        if let Some(tag) = tag {
            let given = uml
                .and_then(|uml| uml.get("taggedValues"))
                .map(|all| match all.get(&stereotype.name) {
                    None if js::inherited(&stereotype.name) => Err(limits::INHERITED),
                    values => Ok(values),
                })
                .transpose()?
                .flatten()
                .and_then(|values| text(values, name));
            if given.is_none() && js::inherited(name) {
                return Err(limits::INHERITED);
            }
            return Ok(match given.or_else(|| text(tag, "defaultValue")) {
                Some(said) => literal_value(said, text(tag, "type"), None),
                None => Value::Null,
            });
        }
        if let Some(base) = name.strip_prefix("base_")
            && (stereotype.extends.iter().any(|(one, _)| one == base)
                || metaclass(uml) == Some(base))
        {
            return Ok(Value::Object(applied.element.clone()));
        }
        let Some(own) = named(&applied.definitions, name, false) else {
            return self.property(&applied.element, name, calls + 1);
        };
        if let Some(value) = applied.worked.borrow().get(name) {
            return Ok(value.clone());
        }
        if !applied.working.borrow_mut().insert(name.clone()) {
            return Ok(Value::invalid(format!(
                "the definition of {name} reads itself"
            )));
        }
        let value = self.run(
            &own.document,
            own.expression,
            Value::Object(Object::Stereotype(at)),
            &[],
            applied.world,
            calls + limits::DEFINITION_CALLS,
        )?;
        applied.working.borrow_mut().remove(name);
        applied
            .worked
            .borrow_mut()
            .insert(name.clone(), value.clone());
        Ok(value)
    }

    /// A value as the hints say it (`printOcl`): `3`, `'Ann'`, `Set{1, 2}`, an object's type and id.
    pub fn print(&self, value: &Value) -> Result<String, Stop> {
        let mut out = String::new();
        self.print_into(value, &mut out)?;
        Ok(out)
    }

    fn print_into(&self, value: &Value, out: &mut String) -> Result<(), Stop> {
        self.spend(1)?;
        match value {
            Value::Undefined => return Err(limits::NO_VALUE),
            Value::Null => out.push_str("null"),
            Value::Text(said) => {
                self.spend(said.len() as u64 / 8)?;
                out.push('\'');
                out.push_str(said);
                out.push('\'');
            }
            Value::Number(n) if *n == f64::INFINITY => out.push('*'),
            Value::Number(n) => out.push_str(&js::number_string(*n)),
            Value::Boolean(b) => out.push_str(if *b { "true" } else { "false" }),
            Value::Invalid(_) => out.push_str("invalid"),
            Value::Collection(of) => {
                out.push_str(of.kind.said());
                out.push('{');
                for (at, item) in of.items.iter().enumerate() {
                    if at > 0 {
                        out.push_str(", ");
                    }
                    self.print_into(item, out)?;
                }
                out.push('}');
            }
            Value::Tuple(of) => {
                out.push_str("Tuple{");
                for (at, (name, part)) in of.parts.iter().enumerate() {
                    if at > 0 {
                        out.push_str(", ");
                    }
                    out.push_str(name);
                    out.push_str(" = ");
                    self.print_into(part, out)?;
                }
                out.push('}');
            }
            Value::Enum(enumeration, literal) => {
                out.push_str(enumeration);
                out.push_str("::");
                out.push_str(literal);
            }
            Value::Type(name) => out.push_str(name),
            Value::Object(object) => {
                out.push_str(&self.type_of(object));
                out.push(' ');
                out.push_str(&self.id_of(object));
            }
        }
        if out.len() > limits::TEXT {
            return Err(limits::TOO_LARGE);
        }
        Ok(())
    }
}

fn named<'d>(definitions: &'d [Definition], name: &str, operation: bool) -> Option<&'d Definition> {
    definitions
        .iter()
        .find(|one| &*one.name == name && one.parameters.is_some() == operation)
}

// ---------------------------------------------------------------------------------------------
// The objects of the object diagrams.

impl<'w> Instances<'w> {
    fn of(ws: &'w Workspace) -> Instances<'w> {
        let model = &ws.model;
        let classifiers: HashSet<&str> = model
            .objects
            .iter()
            .filter(|o| is_classifier(metaclass(o.uml.as_ref())))
            .map(|o| o.name.as_str())
            .collect();
        let mut enumerations = Enumerations::new();
        for o in &model.objects {
            if let Some(uml) = &o.uml
                && metaclass(Some(uml)) == Some("Enumeration")
            {
                let literals = list(uml, "literals").iter().filter_map(Json::as_str);
                enumerations.insert(&o.name, literals.collect());
            }
        }
        let boxes: HashMap<&str, &ModelObject> =
            model.objects.iter().map(|o| (o.id.as_str(), o)).collect();
        let name_of = |id: &str| boxes.get(id).map(|o| o.name.as_str());
        let classifier_of = |id: &str| {
            let uml = boxes.get(id)?.uml.as_ref()?;
            text(uml, "classifier")
        };
        let is_instance =
            |o: &ModelObject| metaclass(o.uml.as_ref()) == Some("InstanceSpecification");
        let associations: Vec<(&Connection, &Json)> = model
            .connections
            .iter()
            .filter_map(|c| Some((c, c.uml.as_ref()?)))
            .filter(|(_, uml)| text(uml, "metaclass") == Some("Association"))
            .collect();

        // What each class gives its objects, worked out once for all of them.
        struct Class<'w> {
            kinds: IndexSet<&'w str>,
            own: IndexMap<&'w str, Option<&'w str>>,
            attributes: IndexMap<&'w str, Option<&'w str>>,
            ends: IndexMap<String, End<'w>>,
        }
        let class_of = |classifier: Option<&'w ModelObject>| -> Class<'w> {
            let kinds = general_names(ws, classifier.map(|o| o.id.as_str()));
            let mut own = IndexMap::new();
            let mut attributes = IndexMap::new();
            let of = |o: &'w ModelObject, into: &mut IndexMap<&'w str, Option<&'w str>>| {
                for attribute in o
                    .uml
                    .as_ref()
                    .map_or(&[][..], |uml| list(uml, "attributes"))
                {
                    let name = text(attribute, "name").unwrap_or_default();
                    into.entry(name).or_insert(text(attribute, "type"));
                }
            };
            if let Some(classifier) = classifier {
                for o in generalization_chain(ws, &classifier.id) {
                    of(o, &mut own);
                }
                for name in &kinds {
                    for o in &model.objects {
                        if o.name == *name && is_classifier(metaclass(o.uml.as_ref())) {
                            of(o, &mut attributes);
                        }
                    }
                }
            }
            let mut ends = IndexMap::new();
            for (association, uml) in &associations {
                let (Some(from), Some(to)) = (name_of(&association.from), name_of(&association.to))
                else {
                    continue;
                };
                let role = |end: Option<&Json>, class: &str| {
                    end.and_then(|e| text(e, "role"))
                        .map_or_else(|| lower_first(class), str::to_string)
                };
                let mut end = |far: Option<&Json>, far_class, near: Option<&Json>, near_class| {
                    ends.entry(role(far, far_class)).or_insert_with(|| End {
                        association: association.id.as_str(),
                        many: is_many(far),
                        opposite: role(near, near_class),
                    });
                };
                let (source, target) = (uml.get("source"), uml.get("target"));
                if kinds.contains(from) {
                    end(target, to, source, from);
                }
                if kinds.contains(to) {
                    end(source, from, target, to);
                }
            }
            Class {
                kinds,
                own,
                attributes,
                ends,
            }
        };
        let mut classes: HashMap<Option<&str>, Class<'w>> = HashMap::new();
        let mut objects = IndexMap::new();
        for o in model.objects.iter().filter(|o| is_instance(o)) {
            let uml = o.uml.as_ref().expect("an instance has UML data");
            let classifier = text(uml, "classifier");
            let class = classes.entry(classifier).or_insert_with(|| {
                class_of(classifier.and_then(|name| {
                    model
                        .objects
                        .iter()
                        .find(|o| o.name == name && is_classifier(metaclass(o.uml.as_ref())))
                }))
            });
            let slots = list(uml, "slots").iter().map(|slot| {
                let feature = text(slot, "feature").unwrap_or_default();
                Slot {
                    feature,
                    of_type: class.own.get(feature).copied().flatten(),
                    said: text(slot, "value"),
                }
            });
            let links = model.connections.iter().filter_map(|c| {
                let said = c.uml.as_ref()?;
                if text(said, "metaclass") != Some("Link") || (c.from != o.id && c.to != o.id) {
                    return None;
                }
                let outward = c.from == o.id;
                let to = if outward { &c.to } else { &c.from };
                let role = said
                    .get(if outward { "target" } else { "source" })
                    .and_then(|end| text(end, "role"));
                // The association it is typed by: of that name between the classes of the two, else any of that name.
                let ends = [classifier_of(&c.from), classifier_of(&c.to)];
                let typed = text(said, "association").and_then(|name| {
                    let mut called = associations
                        .iter()
                        .filter(|(a, _)| a.label.as_deref() == Some(name));
                    let between = |a: &Connection| {
                        let of = [name_of(&a.from), name_of(&a.to)];
                        of == ends || (of[0] == ends[1] && of[1] == ends[0])
                    };
                    let first = called.clone().next();
                    called.find(|(a, _)| between(a)).or(first)
                });
                let other = boxes.get(to.as_str()).filter(|o| is_instance(o));
                let other_class = other.and_then(|o| classifier_of(&o.id));
                let at = typed.and_then(|(association, uml)| {
                    let at_target = name_of(&association.to) == other_class;
                    uml.get(if at_target { "target" } else { "source" })
                });
                let name = role
                    .or_else(|| at.and_then(|end| text(end, "role")))
                    .map_or_else(
                        || lower_first(other_class.unwrap_or_default()),
                        str::to_string,
                    );
                Some(Link {
                    name,
                    to,
                    many: typed.map(|_| is_many(at)),
                })
            });
            objects.insert(
                o.id.as_str(),
                Instance {
                    id: &o.id,
                    classifier,
                    kinds: class.kinds.clone(),
                    slots: slots.collect(),
                    links: links.collect(),
                    attributes: class.attributes.clone(),
                    ends: class.ends.clone(),
                },
            );
        }
        Instances {
            objects,
            enumerations,
            classifiers,
        }
    }

    fn property(&self, host: &Host, at: usize, name: &str) -> Valued {
        let object = &self.objects[at];
        host.spend((object.slots.len() + object.links.len()) as u64)?;
        if let Some(slot) = object.slots.iter().find(|slot| slot.feature == name) {
            let of_type = slot
                .of_type
                .or_else(|| object.attributes.get(name).copied().flatten());
            return Ok(slot.said.map_or(Value::Null, |said| {
                literal_value(said, of_type, Some(&self.enumerations))
            }));
        }
        if object.attributes.contains_key(name) {
            return Ok(Value::Null);
        }
        let mut links = object.links.iter().filter(|link| link.name == name);
        let Some(first) = links.next() else {
            // An end of its class's associations with no link: no object, or none of many.
            return match object.ends.get(name) {
                None => Ok(Value::Undefined),
                Some(end) if end.many => host.collection(CollectionKind::Set, Vec::new()),
                Some(_) => Ok(Value::Null),
            };
        };
        let links: Vec<&Link> = std::iter::once(first).chain(links).collect();
        let mut others = links
            .iter()
            .filter_map(|link| self.objects.get_index_of(link.to))
            .map(|at| Value::Object(Object::Instance(at)));
        if first.many.unwrap_or(links.len() > 1) {
            return host.collection(CollectionKind::Set, others.collect());
        }
        Ok(others.next().unwrap_or(Value::Null))
    }

    /// The names of an object's attributes, its class's and those it specializes, and of its slots.
    pub fn has_attribute(&self, at: usize, name: &str) -> bool {
        let object = &self.objects[at];
        object.attributes.contains_key(name) || object.slots.iter().any(|s| s.feature == name)
    }

    /// The ends of the associations of an object's class.
    pub fn ends(&self, at: usize) -> &IndexMap<String, End<'w>> {
        &self.objects[at].ends
    }

    pub fn id(&self, at: usize) -> &'w str {
        self.objects[at].id
    }

    pub fn place(&self, id: &str) -> Option<usize> {
        self.objects.get_index_of(id)
    }

    pub fn len(&self) -> usize {
        self.objects.len()
    }
}

// ---------------------------------------------------------------------------------------------
// The boxes and connections of the model.

fn feature(of_type: &'static str, parts: Vec<(&'static str, Value)>) -> Value {
    Value::Object(Object::Feature(Rc::new(Feature { of_type, parts })))
}

fn text_or_null(of: &Json, key: &str) -> Value {
    text(of, key).map_or(Value::Null, Value::text)
}

fn bounds(multiplicity: Option<&str>) -> [(&'static str, Value); 2] {
    let (lower, upper) = multiplicity.and_then(bounds_of).unwrap_or((1.0, 1.0));
    [
        ("lower", Value::Number(lower)),
        ("upper", Value::Number(upper)),
    ]
}

fn attribute(a: &Json) -> Value {
    let mut parts = vec![
        ("name", text_or_null(a, "name")),
        ("type", text_or_null(a, "type")),
        ("visibility", text_or_null(a, "visibility")),
        ("multiplicity", text_or_null(a, "multiplicity")),
    ];
    parts.extend(bounds(text(a, "multiplicity")));
    parts.push(("defaultValue", text_or_null(a, "defaultValue")));
    for flag in ["isStatic", "isReadOnly", "isDerived"] {
        parts.push((flag, Value::Boolean(says(a, flag))));
    }
    feature("Property", parts)
}

fn operation(host: &Host, o: &Json) -> Valued {
    let parameters = list(o, "parameters").iter().map(|p| {
        feature(
            "Parameter",
            vec![
                ("name", text_or_null(p, "name")),
                ("type", text_or_null(p, "type")),
                (
                    "direction",
                    Value::text(text(p, "direction").unwrap_or("in")),
                ),
                ("multiplicity", text_or_null(p, "multiplicity")),
            ],
        )
    });
    let parameters = host.collection(CollectionKind::Sequence, parameters.collect())?;
    let mut parts = vec![
        ("name", text_or_null(o, "name")),
        ("type", text_or_null(o, "returnType")),
        ("visibility", text_or_null(o, "visibility")),
    ];
    for flag in ["isStatic", "isAbstract", "isQuery"] {
        parts.push((flag, Value::Boolean(says(o, flag))));
    }
    parts.push(("ownedParameter", parameters));
    Ok(feature("Operation", parts))
}

/// Each value once, one JavaScript tells apart from the others (`values.indexOf(value) === at`).
fn unique(values: Vec<Value>) -> Vec<Value> {
    let mut found: Vec<Value> = Vec::new();
    for value in values {
        let there = found.iter().any(|one| match (one, &value) {
            (Value::Text(a), Value::Text(b)) => a == b,
            (Value::Object(Object::Element(a)), Value::Object(Object::Element(b))) => a == b,
            (Value::Null, Value::Null) => true,
            _ => false,
        });
        if !there {
            found.push(value);
        }
    }
    found
}

impl<'w> Elements<'w> {
    fn of(ws: &'w Workspace) -> Elements<'w> {
        let mut entries: IndexMap<&str, Entry> = ws
            .model
            .objects
            .iter()
            .filter_map(|o| Some((o.id.as_str(), Entry::Box(o, o.uml.as_ref()?))))
            .collect();
        let boxes = entries.len();
        for c in &ws.model.connections {
            if let Some(uml) = &c.uml {
                entries.insert(&c.id, Entry::Line(c, uml));
            }
        }
        Elements { entries, boxes }
    }

    pub fn id(&self, at: usize) -> &'w str {
        match self.entries[at] {
            Entry::Box(o, _) => &o.id,
            Entry::Line(c, _) => &c.id,
        }
    }

    fn element(&self, id: &str) -> Option<Value> {
        self.entries
            .get_index_of(id)
            .map(|at| Value::Object(Object::Element(at)))
    }

    fn boxes(&self) -> impl Iterator<Item = (usize, &'w ModelObject, &'w Json)> {
        self.entries
            .values()
            .take(self.boxes)
            .enumerate()
            .filter_map(|(at, entry)| match entry {
                Entry::Box(o, uml) => Some((at, *o, *uml)),
                Entry::Line(..) => None,
            })
    }

    /// The box of a name, or the name.
    fn named(&self, name: &str) -> Value {
        self.boxes().find(|(_, o, _)| o.name == name).map_or_else(
            || Value::text(name),
            |(at, _, _)| Value::Object(Object::Element(at)),
        )
    }

    fn all_named(&self, uml: &Json, key: &str) -> Vec<Value> {
        list(uml, key)
            .iter()
            .filter_map(Json::as_str)
            .map(|name| self.named(name))
            .collect()
    }

    /// The boxes at the other end of a box's connections of these metaclasses.
    fn targets(
        &self,
        host: &Host,
        id: &str,
        metaclasses: &[&str],
        kind: Option<&str>,
    ) -> Vec<Value> {
        host.ws
            .model
            .connections
            .iter()
            .filter(|c| {
                c.from == id && metaclass(c.uml.as_ref()).is_some_and(|m| metaclasses.contains(&m))
            })
            .filter_map(|c| match self.entries.get_full(c.to.as_str())? {
                (at, _, Entry::Box(_, uml))
                    if kind.is_none_or(|k| text(uml, "metaclass") == Some(k)) =>
                {
                    Some(Value::Object(Object::Element(at)))
                }
                _ => None,
            })
            .collect()
    }

    fn property(&self, host: &Host, at: usize, name: &str) -> Valued {
        match self.entries[at] {
            Entry::Box(o, uml) => self.box_property(host, o, uml, name),
            Entry::Line(c, uml) => self.line_property(host, c, uml, name),
        }
    }

    fn box_property(&self, host: &Host, o: &ModelObject, uml: &Json, name: &str) -> Valued {
        use CollectionKind::{OrderedSet, Sequence, Set};
        let model = &host.ws.model;
        let looks = || host.spend((model.objects.len() + model.connections.len()) as u64 / 8);
        let inside = |kind: &str| {
            let of = self.boxes().filter(|(_, one, uml)| {
                one.parent.as_ref() == Some(&o.id)
                    && (kind.is_empty() || text(uml, "metaclass") == Some(kind))
            });
            host.collection(
                Set,
                of.map(|(at, _, _)| Value::Object(Object::Element(at)))
                    .collect(),
            )
        };
        let contracts = |key: &str, by: &str| {
            let mut all = self.all_named(uml, key);
            all.extend(self.targets(host, &o.id, &[by], Some("Interface")));
            host.collection(Set, unique(all))
        };
        Ok(match name {
            "name" => Value::text(&o.name),
            "visibility" | "multiplicity" | "kind" | "specification" => text_or_null(uml, name),
            "isAbstract" => Value::Boolean(says(uml, name)),
            "ownedAttribute" | "attribute" => host.collection(
                Sequence,
                list(uml, "attributes").iter().map(attribute).collect(),
            )?,
            "ownedOperation" => {
                let all: Result<Vec<Value>, Stop> = list(uml, "operations")
                    .iter()
                    .map(|one| operation(host, one))
                    .collect();
                host.collection(Sequence, all?)?
            }
            "ownedLiteral" => {
                let literals = list(uml, "literals").iter().filter_map(Json::as_str);
                let of =
                    |literal| feature("EnumerationLiteral", vec![("name", Value::text(literal))]);
                host.collection(OrderedSet, literals.map(of).collect())?
            }
            "general" => {
                looks()?;
                host.collection(Set, self.targets(host, &o.id, &["Generalization"], None))?
            }
            "provided" => {
                looks()?;
                contracts("provided", "Realization")?
            }
            "required" => {
                looks()?;
                contracts("required", "Dependency")?
            }
            "interfaceRealization" => {
                looks()?;
                let of = self.targets(host, &o.id, &["Realization"], Some("Interface"));
                let all: Result<Vec<Value>, Stop> = of
                    .into_iter()
                    .map(|contract| Value::tuple(IndexMap::from([("contract".into(), contract)])))
                    .collect();
                host.collection(Set, all?)?
            }
            "clientDependency" => {
                looks()?;
                const KINDS: &[&str] = &[
                    "Dependency",
                    "Realization",
                    "Manifestation",
                    "Deployment",
                    "Include",
                    "Extend",
                ];
                host.collection(Set, self.targets(host, &o.id, KINDS, None))?
            }
            "ownedRule" => {
                looks()?;
                inside("Constraint")?
            }
            "ownedPort" => {
                looks()?;
                inside("Port")?
            }
            "ownedElement" => {
                looks()?;
                inside("")?
            }
            "owner" => o
                .parent
                .as_deref()
                .and_then(|parent| self.element(parent))
                .unwrap_or(Value::Null),
            "stereotype" => {
                let names = list(uml, "stereotypes").iter().filter_map(Json::as_str);
                host.collection(Set, names.map(Value::text).collect())?
            }
            "type" | "classifier" => {
                looks()?;
                text(uml, name).map_or(Value::Null, |named| self.named(named))
            }
            "slot" => {
                let of = |s: &Json| {
                    let feature_name = text_or_null(s, "feature");
                    feature(
                        "Slot",
                        vec![
                            ("name", feature_name.clone()),
                            ("definingFeature", feature_name),
                            ("value", text_or_null(s, "value")),
                        ],
                    )
                };
                host.collection(Sequence, list(uml, "slots").iter().map(of).collect())?
            }
            _ => Value::Undefined,
        })
    }

    fn line_property(&self, host: &Host, c: &Connection, uml: &Json, name: &str) -> Valued {
        use CollectionKind::{OrderedSet, Sequence, Set};
        let end_of = |id: &str| {
            self.element(id)
                .or_else(|| object_of(host.ws, id).map(|o| Value::text(&o.name)))
                .unwrap_or(Value::Null)
        };
        let (from, to) = (end_of(&c.from), end_of(&c.to));
        let member = |at: &Value, key: &str| {
            let none = Json::Null;
            let said = uml.get(key).unwrap_or(&none);
            let mut parts = vec![
                ("name", text_or_null(said, "role")),
                ("type", at.clone()),
                ("multiplicity", text_or_null(said, "multiplicity")),
            ];
            parts.extend(bounds(text(said, "multiplicity")));
            parts.push((
                "aggregation",
                Value::text(text(said, "aggregation").unwrap_or("none")),
            ));
            parts.push(("isNavigable", Value::Boolean(says(said, "navigable"))));
            feature("Property", parts)
        };
        let generalizes = text(uml, "metaclass") == Some("Generalization");
        Ok(match name {
            "name" => c.label.as_deref().map_or(Value::Null, Value::text),
            "memberEnd" => host.collection(
                OrderedSet,
                vec![member(&from, "source"), member(&to, "target")],
            )?,
            "endType" => host.collection(Sequence, vec![from, to])?,
            "relatedElement" => host.collection(Set, unique(vec![from, to]))?,
            "source" => host.collection(Set, vec![from])?,
            "target" => host.collection(Set, vec![to])?,
            "general" if generalizes => to,
            "specific" if generalizes => from,
            "client" if !generalizes => host.collection(Set, vec![from])?,
            "supplier" if !generalizes => host.collection(Set, vec![to])?,
            _ => Value::Undefined,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_multiplicities() {
        let many = f64::INFINITY;
        for (said, read) in [
            ("1", Some((1.0, 1.0))),
            ("*", Some((0.0, many))),
            (" [ 0 .. 1 ] ", Some((0.0, 1.0))),
            ("[1..*]", Some((1.0, many))),
            ("5..2", Some((5.0, 2.0))),
            ("1234567890", None),
            ("1..2..3", None),
            ("*..1", None),
            ("n", None),
            ("", None),
        ] {
            assert_eq!(bounds_of(said), read, "{said}");
        }
    }

    #[test]
    fn tells_literals_by_their_form() {
        for (said, whole, real) in [
            ("42", true, true),
            ("+4", true, true),
            ("4.", false, true),
            (".5", false, true),
            (".", false, false),
            ("1e5", false, true),
            ("1e", false, false),
            ("1e+", false, false),
            ("-.5E-3", false, true),
            ("", false, false),
            ("-", false, false),
            ("4.5.6", false, false),
        ] {
            assert_eq!((is_whole(said), is_real(said)), (whole, real), "{said}");
        }
    }
}
