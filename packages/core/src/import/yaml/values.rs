//! The values of a document, `Document.toJS` with `maxAliasCount`: plain objects, lists and
//! scalars, what an alias names shared, `<<` merged (`nodes/`, `schema/yaml-1.1/merge.js`).

use std::collections::HashMap;

use indexmap::IndexMap;

use super::compose::{Node, NodeId, What};
use super::scalars::Scalar;
use crate::import::pattern::give_up;
use crate::js::number_string;

/// How deep values may stand in one another, those an alias brings in included.
const DEEPEST: usize = 300;
/// The nodes that may be looked at to count what the aliases of a text come to.
const MOST_COUNTED: usize = 20_000_000;

/// A value as JavaScript has it; lists and objects are shared, by their places in `Values`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Js {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    /// The symbol of a key `<<`.
    Merge,
    List(usize),
    Object(usize),
}

#[derive(Default)]
pub(crate) struct Values {
    lists: Vec<Vec<Js>>,
    objects: Vec<IndexMap<String, Js>>,
}

impl Values {
    pub(crate) fn list(&self, value: &Js) -> Option<&[Js]> {
        match value {
            Js::List(at) => self.lists.get(*at).map(Vec::as_slice),
            _ => None,
        }
    }

    pub(crate) fn object(&self, value: &Js) -> Option<&IndexMap<String, Js>> {
        match value {
            Js::Object(at) => self.objects.get(*at),
            _ => None,
        }
    }
}

/// A key of a JavaScript `Map`, which tells `1` from `"1"`.
#[derive(Clone, PartialEq, Eq, Hash)]
enum Key {
    Null,
    Bool(bool),
    Number(u64),
    Text(String),
}

impl Key {
    fn of(value: Js) -> Key {
        match value {
            Js::Null => Key::Null,
            Js::Bool(is) => Key::Bool(is),
            // Both zeros are one key, and every NaN.
            Js::Number(0.0) => Key::Number(0),
            Js::Number(n) if n.is_nan() => Key::Number(f64::NAN.to_bits()),
            Js::Number(n) => Key::Number(n.to_bits()),
            Js::Text(text) => Key::Text(text),
            Js::Merge | Js::List(_) | Js::Object(_) => {
                give_up("a key of YAML that is a list or a map");
                Key::Null
            }
        }
    }

    /// `String(key)`.
    fn name(self) -> String {
        match self {
            Key::Null => "null".into(),
            Key::Bool(is) => is.to_string(),
            Key::Number(n) => number_string(f64::from_bits(n)),
            Key::Text(text) => text,
        }
    }
}

/// What the package remembers of an anchor.
struct Anchor {
    alias_count: usize,
    count: usize,
    value: Option<Js>,
}

pub(super) struct Reader<'n> {
    nodes: &'n [Node],
    /// The node each alias names: the last before it with that anchor.
    named: HashMap<NodeId, NodeId>,
    anchors: HashMap<NodeId, Anchor>,
    values: Values,
    depth: usize,
    counted: usize,
}

/// The document's value, or the words the package throws.
pub(super) fn read(nodes: &[Node], contents: NodeId) -> Result<(Js, Values), String> {
    let mut reader = Reader {
        nodes,
        named: HashMap::new(),
        anchors: HashMap::new(),
        values: Values::default(),
        depth: 0,
        counted: 0,
    };
    let mut last = HashMap::new();
    reader.name_aliases(contents, &mut last);
    let value = reader.value(contents)?;
    Ok((value, reader.values))
}

const EXCESSIVE: &str = "Excessive alias count indicates a resource exhaustion attack";
const NO_MAP: &str = "Merge sources must be maps or map aliases";

impl<'n> Reader<'n> {
    /// Goes through the nodes as `visit` does, each before what it holds.
    fn name_aliases(&mut self, id: NodeId, last: &mut HashMap<&'n str, NodeId>) {
        let node = &self.nodes[id];
        if let Some(anchor) = &node.anchor {
            last.insert(anchor, id);
        }
        match &node.what {
            What::Alias(name) => {
                if let Some(found) = last.get(name.as_str()) {
                    self.named.insert(id, *found);
                }
            }
            What::Map(items) => {
                for (key, value) in items {
                    self.name_aliases(*key, last);
                    if let Some(value) = value {
                        self.name_aliases(*value, last);
                    }
                }
            }
            What::Seq(items) => {
                for item in items {
                    self.name_aliases(*item, last);
                }
            }
            What::Scalar { .. } => {}
        }
    }

    fn deeper<T>(&mut self, run: impl FnOnce(&mut Self) -> Result<T, String>) -> Result<T, String> {
        if self.depth >= DEEPEST {
            give_up("YAML too deep in one another");
            return Err(String::new());
        }
        self.depth += 1;
        let made = run(self);
        self.depth -= 1;
        made
    }

    /// `toJS`.
    fn value(&mut self, id: NodeId) -> Result<Js, String> {
        self.deeper(|reader| {
            let node = &reader.nodes[id];
            if node.anchor.is_some() {
                let anchor = Anchor {
                    alias_count: 0,
                    count: 1,
                    value: None,
                };
                reader.anchors.insert(id, anchor);
            }
            // A list or an object is there for what it holds before it holds it.
            let keep = |reader: &mut Self, value: &Js| {
                if node.anchor.is_some()
                    && let Some(anchor) = reader.anchors.get_mut(&id)
                {
                    anchor.value = Some(value.clone());
                }
            };
            Ok(match &node.what {
                What::Scalar { value, .. } => {
                    let value = match value {
                        Scalar::Null => Js::Null,
                        Scalar::Bool(is) => Js::Bool(*is),
                        Scalar::Number(n) => Js::Number(*n),
                        Scalar::Text(text) => Js::Text(text.clone()),
                        Scalar::Merge => Js::Merge,
                    };
                    keep(reader, &value);
                    value
                }
                What::Alias(name) => {
                    let Some(found) = reader.resolve(id)? else {
                        return Err(format!(
                            "Unresolved alias (the anchor must be set before the alias): {name}"
                        ));
                    };
                    let value = reader.anchors.get(&found).and_then(|one| one.value.clone());
                    value.unwrap_or(Js::Null)
                }
                What::Seq(items) => {
                    let at = reader.values.lists.len();
                    reader.values.lists.push(Vec::with_capacity(items.len()));
                    keep(reader, &Js::List(at));
                    for item in items {
                        let value = reader.value(*item)?;
                        reader.values.lists[at].push(value);
                    }
                    Js::List(at)
                }
                What::Map(items) => {
                    let at = reader.values.objects.len();
                    reader.values.objects.push(IndexMap::new());
                    keep(reader, &Js::Object(at));
                    for (key, value) in items {
                        if reader.is_merge_key(*key) {
                            for (key, value) in reader.merged(*value)? {
                                reader.values.objects[at].entry(key.name()).or_insert(value);
                            }
                            continue;
                        }
                        let name = match Key::of(reader.value(*key)?) {
                            Key::Null => String::new(),
                            key => key.name(),
                        };
                        let value = reader.value_or_null(*value)?;
                        reader.values.objects[at].insert(name, value);
                    }
                    Js::Object(at)
                }
            })
        })
    }

    fn value_or_null(&mut self, id: Option<NodeId>) -> Result<Js, String> {
        id.map_or(Ok(Js::Null), |id| self.value(id))
    }

    fn is_merge_key(&self, id: NodeId) -> bool {
        match &self.nodes[id].what {
            What::Scalar { value, plain } => {
                *value == Scalar::Merge
                    || (*plain && matches!(value, Scalar::Text(text) if text == "<<"))
            }
            _ => false,
        }
    }

    /// `addMergeToJSMap`: what the value of `<<` brings in, in the order it does; what is there
    /// already stays, so that of two of one key the first counts.
    fn merged(&mut self, value: Option<NodeId>) -> Result<Vec<(Key, Js)>, String> {
        let source = self.aliased(value)?;
        let sources: Vec<Option<NodeId>> = match source.map(|id| &self.nodes[id].what) {
            Some(What::Seq(items)) => items.iter().copied().map(Some).collect(),
            _ => vec![source],
        };
        let mut found = Vec::new();
        for source in sources {
            let source = self.aliased(source)?;
            let Some(What::Map(items)) = source.map(|id| &self.nodes[id].what) else {
                return Err(NO_MAP.into());
            };
            let map = self.deeper(|reader| {
                let mut map: IndexMap<Key, Js> = IndexMap::new();
                for (key, value) in items {
                    if reader.is_merge_key(*key) {
                        for (key, value) in reader.merged(*value)? {
                            map.entry(key).or_insert(value);
                        }
                    } else {
                        let key = Key::of(reader.value(*key)?);
                        let value = reader.value_or_null(*value)?;
                        map.insert(key, value);
                    }
                }
                Ok(map)
            })?;
            found.extend(map);
        }
        Ok(found)
    }

    /// `resolveAliasValue`.
    fn aliased(&mut self, value: Option<NodeId>) -> Result<Option<NodeId>, String> {
        match value {
            Some(id) if matches!(self.nodes[id].what, What::Alias(_)) => self.resolve(id),
            _ => Ok(value),
        }
    }

    /// `Alias.resolve`: what it names, counted.
    fn resolve(&mut self, id: NodeId) -> Result<Option<NodeId>, String> {
        let Some(found) = self.named.get(&id).copied() else {
            return Ok(None);
        };
        if !self.anchors.contains_key(&found) {
            self.value(found)?;
        }
        let uncounted = match self.anchors.get_mut(&found) {
            Some(anchor) => {
                anchor.count += 1;
                anchor.alias_count == 0
            }
            None => false,
        };
        let count = if uncounted {
            Some(self.alias_count(found))
        } else {
            None
        };
        if let Some(anchor) = self.anchors.get_mut(&found) {
            if let Some(count) = count {
                anchor.alias_count = count;
            }
            if anchor.count * anchor.alias_count > 1000 {
                return Err(EXCESSIVE.into());
            }
        }
        Ok(Some(found))
    }

    /// `getAliasCount`.
    fn alias_count(&mut self, id: NodeId) -> usize {
        self.counted += 1;
        if self.counted > MOST_COUNTED {
            give_up("YAML whose aliases take too long to count");
            return 0;
        }
        match &self.nodes[id].what {
            What::Scalar { .. } => 1,
            What::Alias(_) => self
                .named
                .get(&id)
                .and_then(|found| self.anchors.get(found))
                .map_or(0, |anchor| anchor.count * anchor.alias_count),
            What::Seq(items) => items
                .iter()
                .map(|item| self.alias_count(*item))
                .max()
                .unwrap_or(0),
            What::Map(items) => items
                .iter()
                .map(|(key, value)| {
                    let key = self.alias_count(*key);
                    // A value that is none counts as one.
                    key.max(value.map_or(1, |value| self.alias_count(value)))
                })
                .max()
                .unwrap_or(0),
        }
    }
}
