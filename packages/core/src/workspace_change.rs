//! How a history to show came from the one shown before (#120): what of the log is new, and the
//! parts of the workspace that changed. A client that keeps what it was shown is given that instead
//! of the whole workspace as JSON on every change, most of a frame at 2 MB (#109).

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::history::History;
use crate::interactions::same_json;
use crate::model::{Connection, Model, ModelObject, Point, View, Workspace};
use crate::quick::IndexMap;
use crate::shared::Shared;

/// Whether two values are the same, the order of their records too: a record is walked in its
/// order, and `==` on a map does not look at it.
pub(crate) trait Alike {
    fn alike(&self, other: &Self) -> bool;
}

fn alike_json(a: &Option<Value>, b: &Option<Value>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => same_json(a, b),
        (a, b) => a.is_none() && b.is_none(),
    }
}

type Ordered<T> = Shared<IndexMap<String, T>>;

fn same_order<T>(a: &Ordered<T>, b: &Ordered<T>) -> bool {
    a.same(b) || a.keys().eq(b.keys())
}

fn same_orders<T>(a: &Option<Ordered<T>>, b: &Option<Ordered<T>>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => same_order(a, b),
        _ => true,
    }
}

impl Alike for ModelObject {
    fn alike(&self, other: &Self) -> bool {
        self == other
            && alike_json(&self.uml, &other.uml)
            && alike_json(&self.sysml, &other.sysml)
            && alike_json(&self.svg, &other.svg)
    }
}

impl Alike for Connection {
    fn alike(&self, other: &Self) -> bool {
        self == other
            && alike_json(&self.uml, &other.uml)
            && alike_json(&self.sysml, &other.sysml)
            && alike_json(&self.messages, &other.messages)
    }
}

impl Alike for View {
    fn alike(&self, other: &Self) -> bool {
        self == other
            && same_order(&self.positions, &other.positions)
            && same_orders(&self.sizes, &other.sizes)
            && same_orders(&self.attached, &other.attached)
            && alike_json(&self.sysml, &other.sysml)
    }
}

impl<T: Alike> Alike for Shared<T> {
    fn alike(&self, other: &Self) -> bool {
        self.same(other) || (**self).alike(other)
    }
}

impl Alike for Value {
    fn alike(&self, other: &Self) -> bool {
        same_json(self, other)
    }
}

impl Alike for Point {
    fn alike(&self, other: &Self) -> bool {
        self == other
    }
}

impl Alike for String {
    fn alike(&self, other: &Self) -> bool {
        self == other
    }
}

impl<T: Alike> Alike for (String, T) {
    fn alike(&self, other: &Self) -> bool {
        self.0 == other.0 && self.1.alike(&other.1)
    }
}

/// The one stretch that differs between two lists: where it begins in both and where it ends in
/// each; none: they are alike.
pub(crate) fn stretch<T: Alike>(was: &[T], now: &[T]) -> Option<(usize, usize, usize)> {
    stretch_of(was.len(), now.len(), |i, j| was[i].alike(&now[j]))
}

/// The same of two lists so long, by whether what stands at a place of the one and at a place of
/// the other is alike.
pub(crate) fn stretch_of(
    was: usize,
    now: usize,
    alike: impl Fn(usize, usize) -> bool,
) -> Option<(usize, usize, usize)> {
    let most = was.min(now);
    let from = (0..most).find(|&i| !alike(i, i)).unwrap_or(most);
    if from == was && from == now {
        return None;
    }
    let after = (0..most - from)
        .find(|&i| !alike(was - 1 - i, now - 1 - i))
        .unwrap_or(most - from);
    Some((from, was - after, now - after))
}

/// Part of a list replaced: what stood from `from` up to `to` is now `put`.
pub(crate) fn splice<T: Alike + Serialize>(was: &[T], now: &[T]) -> Option<Value> {
    stretch(was, now).map(|(from, to, end)| {
        let put: Vec<Value> = now[from..end].iter().map(json).collect();
        json!({ "from": from, "to": to, "put": put })
    })
}

pub(crate) fn json<T: Serialize>(value: &T) -> Value {
    serde_json::to_value(value).expect("a part of a workspace is JSON")
}

/// How a workspace came from another: `{objects?, connections?, views?, set?, unset?}`, what is
/// left out as it was.
pub fn workspace_change(was: &Workspace, now: &Workspace) -> Value {
    // Every field by name: a new one does not compile until it is compared.
    let Workspace {
        model:
            Model {
                objects,
                connections,
                places: _,
            },
        views,
        hints,
        key,
        tags,
        decisions,
        last_decision,
        interactions,
        sysml_sources,
        icon_sets,
    } = now;
    let mut change = Map::new();
    let mut part = |name: &str, value: Option<Value>| {
        if let Some(value) = value {
            change.insert(name.into(), value);
        }
    };
    part("objects", splice(&was.model.objects, objects));
    part("connections", splice(&was.model.connections, connections));
    part("views", splice(&was.views, views));

    let mut set = Map::new();
    let mut unset = Vec::new();
    // The rest is small, or changes seldom: compared as the JSON it is, and given whole.
    let mut field = |name: &str, was: Value, now: Value| {
        if same_json(&was, &now) {
        } else if now.is_null() {
            unset.push(json!(name));
        } else {
            set.insert(name.into(), now);
        }
    };
    macro_rules! fields {
        ($($name:literal: $field:ident),*) => {
            $(if was.$field.is_some() || $field.is_some() {
                field($name, json(&was.$field), json($field));
            })*
        };
    }
    fields!("hints": hints, "key": key, "tags": tags, "decisions": decisions,
        "lastDecision": last_decision, "interactions": interactions,
        "sysmlSources": sysml_sources, "iconSets": icon_sets);
    if !set.is_empty() {
        change.insert("set".into(), Value::Object(set));
    }
    if !unset.is_empty() {
        change.insert("unset".into(), Value::Array(unset));
    }
    Value::Object(change)
}

/// What the log shown keeps of the one before: `keep` changes after the first `drop`; what comes
/// after them is new. `anew`: it begins from another workspace, and no state before is one of its.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kept {
    pub drop: usize,
    pub keep: usize,
    pub anew: bool,
}

impl Kept {
    pub const NOTHING: Kept = Kept {
        drop: 0,
        keep: 0,
        anew: true,
    };

    /// What a history made another way has in common with the one before it.
    pub fn between(was: &History, now: &History) -> Kept {
        // At the most a log keeps, the first changes went into its base: find where it begins now.
        let drop = match now.log().first() {
            Some(first) => was.log().iter().position(|entry| entry == first),
            None => Some(0),
        };
        let Some(drop) = drop else {
            return Kept {
                anew: !alike(&was.shared(0), now.base()),
                ..Kept::NOTHING
            };
        };
        if !alike(&was.shared(drop), now.base()) {
            return Kept::NOTHING;
        }
        let keep = was.log()[drop..]
            .iter()
            .zip(now.log())
            .take_while(|(a, b)| same_json(a, b))
            .count();
        Kept {
            drop,
            keep,
            anew: false,
        }
    }
}

fn alike(a: &Workspace, b: &Workspace) -> bool {
    std::ptr::eq(a, b)
        || matches!(workspace_change(a, b), Value::Object(change) if change.is_empty())
}

/// The history to show, as `LogShown` of js/index.ts has it, from the workspace shown before.
pub fn shown(was: &Workspace, kept: Kept, comments: bool, now: &History) -> Map<String, Value> {
    let here = now.shared(now.cursor());
    let mut shown = Map::new();
    shown.insert("cursor".into(), json!(now.cursor()));
    shown.insert(
        "log".into(),
        json!({ "drop": kept.drop, "keep": kept.keep, "put": &now.log()[kept.keep..] }),
    );
    if kept.anew {
        shown.insert("anew".into(), json!(true));
    }
    if comments {
        shown.insert("comments".into(), json!(now.comments()));
    }
    shown.insert("workspace".into(), workspace_change(was, &here));
    shown
}

/// No workspace at all: what the first one shown is told from.
pub fn nothing() -> Workspace {
    let mut nothing = Workspace::empty();
    nothing.views.clear();
    nothing
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace(value: Value) -> Workspace {
        serde_json::from_value(value).expect("a workspace")
    }

    fn with(objects: &[&str], positions: Value) -> Workspace {
        let objects: Vec<Value> = objects
            .iter()
            .map(|id| json!({ "id": id, "kind": "person", "name": id }))
            .collect();
        workspace(json!({
            "model": { "objects": objects, "connections": [] },
            "views": [{ "id": "landscape", "positions": positions, "connections": [] }],
        }))
    }

    #[test]
    fn only_the_stretch_that_differs_is_told() {
        let was = with(&["a", "b", "c", "d"], json!({}));
        let now = with(&["a", "x", "y", "d"], json!({}));
        let change = workspace_change(&was, &now);
        assert_eq!(change["objects"]["from"], 1);
        assert_eq!(change["objects"]["to"], 3);
        assert_eq!(change["objects"]["put"].as_array().unwrap().len(), 2);
        assert_eq!(change.as_object().unwrap().len(), 1);
        assert_eq!(workspace_change(&was, &was), json!({}));
        // One of several alike goes: the stretches before and after do not overlap.
        let fewer = workspace_change(
            &with(&["x", "a", "a", "a"], json!({})),
            &with(&["x", "a", "a"], json!({})),
        );
        assert_eq!(
            fewer,
            json!({ "objects": { "from": 3, "to": 4, "put": [] } })
        );
    }

    #[test]
    fn another_order_of_a_record_is_a_change() {
        let (a, b) = (json!({ "x": 1, "y": 2 }), json!({ "x": 3, "y": 4 }));
        let was = with(&["a", "b"], json!({ "a": a, "b": b }));
        let now = with(&["a", "b"], json!({ "b": b, "a": a }));
        assert_eq!(was, now);
        let change = workspace_change(&was, &now);
        let told: Vec<&String> = change["views"]["put"][0]["positions"]
            .as_object()
            .unwrap()
            .keys()
            .collect();
        assert_eq!(told, ["b", "a"]);
    }

    #[test]
    fn a_field_that_goes_is_said_to_go() {
        let now = with(&[], json!({}));
        let tags = json!([{ "id": "g1", "name": "Ownership", "tags": [] }]);
        let mut was = now.clone();
        was.tags = Some(serde_json::from_value(tags.clone()).expect("groups of tags"));
        assert_eq!(workspace_change(&was, &now), json!({ "unset": ["tags"] }));
        assert_eq!(workspace_change(&now, &was)["set"]["tags"], tags);
    }
}
