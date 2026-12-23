//! What is between two states of a history next to each other: the parts of the workspace that a
//! change made other ones, as they were and as they are. With it one state is made of the other in
//! either direction, so an undo costs what the change was large, not the changes since the last
//! state that was kept, and a state costs a copy of what changed, not of the workspace.

use serde::Serialize;
use serde_json::Value;

use crate::model::{
    Connection, CustomIconSet, Decision, HintSettings, KeySettings, Model, ModelObject, Point,
    TagGroup, View, Workspace,
};
use crate::quick::IndexMap;
use crate::shared::Shared;
use crate::workspace_change::{Alike, json, stretch, stretch_of};

/// Which of the two states is made.
#[derive(Clone, Copy, PartialEq)]
pub enum Way {
    Back,
    On,
}

/// What one of them has instead of the other.
struct Pair<T> {
    was: T,
    now: T,
}

impl<T: Clone> Pair<T> {
    fn at(&self, way: Way) -> T {
        match way {
            Way::Back => self.was.clone(),
            Way::On => self.now.clone(),
        }
    }
}

/// The one stretch of a list that has become another, from its place on.
struct Listed<T> {
    from: usize,
    stretch: Pair<Vec<T>>,
}

impl<T: Alike + Clone> Listed<T> {
    fn between(was: &[T], now: &[T]) -> Option<Listed<T>> {
        let (from, was_to, now_to) = stretch(was, now)?;
        let (was, now) = (was[from..was_to].to_vec(), now[from..now_to].to_vec());
        let stretch = Pair { was, now };
        Some(Listed { from, stretch })
    }

    fn make(&self, list: &mut Vec<T>, way: Way) {
        let there = match way {
            Way::Back => self.stretch.now.len(),
            Way::On => self.stretch.was.len(),
        };
        let after = list.split_off(self.from + there);
        list.truncate(self.from);
        list.extend(self.stretch.at(way));
        list.extend(after);
    }

    fn weighed(&self, one: impl Fn(&T) -> usize) -> usize {
        let all = self.stretch.was.iter().chain(&self.stretch.now);
        all.map(|part| size_of::<T>() + one(part)).sum()
    }
}

/// How two records differ, their order told too: the entries as a list.
struct Recorded<T>(Listed<(String, T)>);

impl<T: Alike + Clone> Recorded<T> {
    fn between(was: &IndexMap<String, T>, now: &IndexMap<String, T>) -> Option<Recorded<T>> {
        let entry = |all: &IndexMap<String, T>, at: usize| {
            let (id, one) = all.get_index(at).expect("an entry of the record");
            (id.clone(), one.clone())
        };
        let alike = |a: usize, b: usize| {
            let (was, now) = (was.get_index(a), now.get_index(b));
            was.zip(now)
                .is_some_and(|((a, was), (b, now))| a == b && was.alike(now))
        };
        let (from, was_to, now_to) = stretch_of(was.len(), now.len(), alike)?;
        let stretch = Pair {
            was: (from..was_to).map(|at| entry(was, at)).collect(),
            now: (from..now_to).map(|at| entry(now, at)).collect(),
        };
        Some(Recorded(Listed { from, stretch }))
    }

    fn make(&self, record: &mut IndexMap<String, T>, way: Way) {
        let Listed { from, stretch } = &self.0;
        let (there, put) = match way {
            Way::Back => (&stretch.now, &stretch.was),
            Way::On => (&stretch.was, &stretch.now),
        };
        // Mostly a card went elsewhere, or one was added at the end or taken from there.
        let same_ids = (there.iter().zip(put)).take_while(|((a, _), (b, _))| a == b);
        let same = same_ids.count();
        for (at, (_, one)) in put[..same].iter().enumerate() {
            record[from + at] = one.clone();
        }
        if from + there.len() == record.len() {
            record.truncate(from + same);
            record.extend(put[same..].iter().cloned());
        } else if same < there.len() || same < put.len() {
            let after = record.split_off(from + there.len());
            record.truncate(from + same);
            record.extend(put[same..].iter().cloned());
            record.extend(after);
        }
    }
}

/// How a view differs from itself: its cards' places and its lines one by one, since a view may
/// show thousands of them, and all else of it as it was and as it is.
struct Viewed {
    positions: Option<Recorded<Point>>,
    connections: Option<Listed<String>>,
    rest: Option<Box<Pair<View>>>,
}

/// A view without its cards' places and its lines.
fn rest_of(view: &View) -> View {
    View {
        positions: Default::default(),
        connections: Default::default(),
        id: view.id.clone(),
        name: view.name.clone(),
        scope: view.scope.clone(),
        sizes: view.sizes.clone(),
        groups: view.groups.clone(),
        deployed: view.deployed.clone(),
        around: view.around.clone(),
        attached: view.attached.clone(),
        flow: view.flow.clone(),
        notation: view.notation.clone(),
        left_off: view.left_off.clone(),
        context: view.context.clone(),
        enclosing: view.enclosing,
        interaction: view.interaction.clone(),
        sysml: view.sysml.clone(),
    }
}

impl Viewed {
    fn between(was: &View, now: &View) -> Viewed {
        let (before, after) = (rest_of(was), rest_of(now));
        // Most changes leave the places or the lines the part they are.
        let places = !was.positions.same(&now.positions);
        let lines = !was.connections.same(&now.connections);
        Viewed {
            positions: places
                .then(|| Recorded::between(&was.positions, &now.positions))
                .flatten(),
            connections: lines
                .then(|| Listed::between(&was.connections, &now.connections))
                .flatten(),
            rest: (!before.alike(&after)).then(|| {
                Box::new(Pair {
                    was: before,
                    now: after,
                })
            }),
        }
    }

    fn make(&self, view: &mut View, way: Way) {
        if let Some(rest) = &self.rest {
            let (positions, connections) = (
                std::mem::take(&mut view.positions),
                std::mem::take(&mut view.connections),
            );
            *view = View {
                positions,
                connections,
                ..rest.at(way)
            };
        }
        if let Some(positions) = &self.positions {
            positions.make(&mut view.positions, way);
        }
        if let Some(connections) = &self.connections {
            connections.make(&mut view.connections, way);
        }
    }

    fn weighed(&self) -> usize {
        let places = (self.positions.as_ref()).map_or(0, |all| all.0.weighed(|(id, _)| id.len()));
        let lines = (self.connections.as_ref()).map_or(0, |all| all.weighed(String::len));
        let rest = (self.rest.as_deref()).map_or(0, |rest| {
            text(&rest.was) + text(&rest.now) + 2 * size_of::<View>()
        });
        size_of::<Viewed>() + places + lines + rest
    }
}

enum Views {
    /// The same views in the same order: those that are other ones, each at its place.
    Each(Vec<(usize, Viewed)>),
    Other(Listed<Shared<View>>),
}

impl Views {
    fn between(was: &[Shared<View>], now: &[Shared<View>]) -> Option<Views> {
        let (from, _, to) = stretch(was, now)?;
        if was.len() == now.len() && was.iter().zip(now).all(|(a, b)| a.id == b.id) {
            let each = (from..to).filter(|&at| !was[at].alike(&now[at]));
            let each = each.map(|at| (at, Viewed::between(&was[at], &now[at])));
            return Some(Views::Each(each.collect()));
        }
        Listed::between(was, now).map(Views::Other)
    }

    fn make(&self, views: &mut Vec<Shared<View>>, way: Way) {
        match self {
            Views::Each(each) => {
                for (at, viewed) in each {
                    viewed.make(&mut views[*at], way);
                }
            }
            Views::Other(listed) => listed.make(views, way),
        }
    }
}

/// A field of the workspace that is another now; `None`: it is as it was.
type Field<T> = Option<Pair<Option<T>>>;

/// What is between a state and the next.
pub struct Between {
    objects: Option<Listed<Shared<ModelObject>>>,
    connections: Option<Listed<Shared<Connection>>>,
    views: Option<Views>,
    /// The interactions one by one where both states have some.
    interactions: Option<Recorded<Value>>,
    all_interactions: Field<IndexMap<String, Value>>,
    hints: Field<HintSettings>,
    key: Field<KeySettings>,
    tags: Field<Vec<TagGroup>>,
    decisions: Field<Vec<Decision>>,
    last_decision: Field<f64>,
    sysml_sources: Field<Vec<Value>>,
    icon_sets: Field<Vec<CustomIconSet>>,
    /// About how many bytes it takes.
    pub weight: usize,
}

fn field<T: Clone + Serialize>(was: &Option<T>, now: &Option<T>) -> Field<T> {
    if was.is_none() && now.is_none() {
        return None;
    }
    (!json(was).alike(&json(now))).then(|| Pair {
        was: was.clone(),
        now: now.clone(),
    })
}

impl std::fmt::Debug for Between {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "a step of {} bytes", self.weight)
    }
}

impl Between {
    pub fn of(was: &Workspace, now: &Workspace) -> Between {
        // Every field by name: a new one does not compile until it is told.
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
        let (one_by_one, all) = match (&was.interactions, interactions) {
            (Some(was), Some(now)) => (Recorded::between(was, now), None),
            (was, now) => (None, field(was, now)),
        };
        let mut between = Between {
            objects: Listed::between(&was.model.objects, objects),
            connections: Listed::between(&was.model.connections, connections),
            views: Views::between(&was.views, views),
            interactions: one_by_one,
            all_interactions: all,
            hints: field(&was.hints, hints),
            key: field(&was.key, key),
            tags: field(&was.tags, tags),
            decisions: field(&was.decisions, decisions),
            last_decision: field(&was.last_decision, last_decision),
            sysml_sources: field(&was.sysml_sources, sysml_sources),
            icon_sets: field(&was.icon_sets, icon_sets),
            weight: 0,
        };
        between.weight = between.weighed();
        between
    }

    /// The state after of the one before, or the other way round.
    pub fn make(&self, ws: &mut Workspace, way: Way) {
        if let Some(objects) = &self.objects {
            objects.make(&mut ws.model.objects, way);
        }
        if let Some(connections) = &self.connections {
            connections.make(&mut ws.model.connections, way);
        }
        if let Some(views) = &self.views {
            views.make(&mut ws.views, way);
        }
        if let (Some(each), Some(all)) = (&self.interactions, &mut ws.interactions) {
            each.make(all, way);
        }
        macro_rules! fields {
            ($($field:ident: $of:ident),*) => {
                $(if let Some(pair) = &self.$of {
                    ws.$field = pair.at(way);
                })*
            };
        }
        fields!(interactions: all_interactions, hints: hints, key: key, tags: tags,
            decisions: decisions, last_decision: last_decision, sysml_sources: sysml_sources,
            icon_sets: icon_sets);
    }

    fn weighed(&self) -> usize {
        let sum = [
            self.objects.as_ref().map(|all| all.weighed(text)),
            self.connections.as_ref().map(|all| all.weighed(text)),
            self.views.as_ref().map(|views| match views {
                Views::Each(each) => each.iter().map(|(_, one)| one.weighed()).sum(),
                Views::Other(all) => all.weighed(text),
            }),
            (self.interactions.as_ref())
                .map(|all| all.0.weighed(|(id, one)| id.len() + one.to_string().len())),
            weighed(&self.all_interactions),
            weighed(&self.hints),
            weighed(&self.key),
            weighed(&self.tags),
            weighed(&self.decisions),
            weighed(&self.sysml_sources),
            weighed(&self.icon_sets),
        ];
        size_of::<Between>() + sum.into_iter().flatten().sum::<usize>()
    }
}

fn weighed<T: Serialize>(field: &Field<T>) -> Option<usize> {
    field.as_ref().map(|pair| text(&pair.was) + text(&pair.now))
}

/// How long a part is as JSON.
fn text<T: Serialize>(part: &T) -> usize {
    json(part).to_string().len()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// Two workspaces of which every field and every part of a view is another, and what a field
    /// of the one becomes in the other: the field gone, come, and both there.
    fn parts() -> (Value, Value) {
        let object = |id: &str, name: &str| json!({ "id": id, "kind": "box", "name": name });
        let line =
            |id: &str, label: &str| json!({ "id": id, "from": "a", "to": "b", "label": label });
        let at = |x: f64| json!({ "x": x, "y": 40.0 });
        let view = |id: &str, n: f64, said: &str| {
            json!({
                "id": id, "name": said, "scope": said, "positions": { "a": at(n), "b": at(2.0) },
                "connections": [said, "same"], "sizes": { "a": { "width": n, "height": 9.0 } },
                "groups": [{ "id": "g", "name": said, "members": ["a"] }], "deployed": [said],
                "around": [said], "attached": { "a": said },
                "flow": { "steps": [{ "id": "f", "connection": "c", "text": said }] },
                "notation": said, "leftOff": [said], "context": said, "enclosing": n > 5.0,
                "interaction": said, "sysml": { "doc": said },
            })
        };
        let icons = |said: &str| json!([{ "prefix": said, "name": said, "licence": "MIT", "icons": { "x": said } }]);
        (
            json!({
                "model": { "objects": [object("a", "A"), object("b", "B")], "connections": [line("c", "1")] },
                "views": [view("landscape", 1.0, "one"), view("v", 3.0, "same")],
                "hints": { "off": ["c4"] }, "key": { "meanings": { "k": "1" } },
                "tags": [{ "id": "g", "name": "1", "tags": [] }],
                "decisions": [{ "number": 1.0, "title": "1", "status": "accepted", "date": "d" }],
                "lastDecision": 1.0, "interactions": { "i": { "lifelines": [] }, "j": 1 },
                "sysmlSources": [{ "id": "s" }], "iconSets": icons("one"),
            }),
            json!({
                "model": { "objects": [object("b", "C"), object("d", "D"), object("a", "A")],
                    "connections": [line("c", "2"), line("e", "")] },
                "views": [view("landscape", 9.0, "two"), view("w", 3.0, "same")],
                "hints": { "off": ["uml"] }, "key": { "meanings": { "k": "2" } },
                "tags": [{ "id": "g", "name": "2", "tags": [] }],
                "decisions": [{ "number": 1.0, "title": "2", "status": "accepted", "date": "d" }],
                "lastDecision": 2.0, "interactions": { "j": 1, "i": { "lifelines": [1] } },
                "sysmlSources": [{ "id": "t" }], "iconSets": icons("two"),
            }),
        )
    }

    fn same_both_ways(was: &Value, now: &Value) {
        let read =
            |value: &Value| serde_json::from_value::<Workspace>(value.clone()).expect("fits");
        let text = |ws: &Workspace| serde_json::to_string(ws).expect("JSON");
        for (was, now) in [(was, now), (now, was)] {
            let (was, now) = (read(was), read(now));
            let between = Between::of(&was, &now);
            let mut ws = was.clone();
            between.make(&mut ws, Way::On);
            assert_eq!(text(&ws), text(&now));
            between.make(&mut ws, Way::Back);
            assert_eq!(text(&ws), text(&was));
        }
    }

    #[test]
    fn each_state_is_made_of_the_other_whatever_is_between_them() {
        let (one, two) = parts();
        same_both_ways(&one, &one);
        same_both_ways(&one, &two);
        let fields = |value: &Value| value.as_object().expect("a record").clone();
        // Each field alone: another, and gone where it need not be there.
        for (name, value) in fields(&two) {
            let mut other = one.clone();
            other[&name] = value;
            same_both_ways(&one, &other);
            if name != "model" && name != "views" {
                other.as_object_mut().expect("a record").shift_remove(&name);
                same_both_ways(&one, &other);
            }
        }
        // So with each part of a view, which keeps its id.
        for (name, value) in fields(&two["views"][0]) {
            let mut other = one.clone();
            other["views"][0][&name] = value;
            same_both_ways(&one, &other);
            if !["id", "positions", "connections"].contains(&name.as_str()) {
                let view = other["views"][0].as_object_mut().expect("a record");
                view.shift_remove(&name);
                same_both_ways(&one, &other);
            }
        }
        // The same cards in another order, and a view more, fewer or elsewhere.
        let mut turned = one.clone();
        let places = fields(&one["views"][0]["positions"]);
        turned["views"][0]["positions"] = Value::Object(places.into_iter().rev().collect());
        assert_ne!(turned.to_string(), one.to_string());
        same_both_ways(&one, &turned);
        for views in [
            json!([one["views"][0]]),
            json!([one["views"][1], one["views"][0]]),
        ] {
            let mut other = one.clone();
            other["views"] = views;
            same_both_ways(&one, &other);
        }
    }

    /// Whatever cards went, came or stand in another order, and whichever of them went elsewhere.
    #[test]
    fn a_record_is_made_of_the_other_in_its_order() {
        let orders = crate::quick::tests::orders();
        let record = |ids: &[&str], elsewhere: usize| -> IndexMap<String, Point> {
            (ids.iter().enumerate())
                .map(|(i, id)| {
                    let x = f64::from(id.as_bytes()[0]) + f64::from(u8::from(i == elsewhere));
                    (id.to_string(), Point { x, y: 0.0 })
                })
                .collect()
        };
        for was in &orders {
            for now in &orders {
                for elsewhere in 0..=now.len() {
                    let (was, now) = (record(was, 9), record(now, elsewhere));
                    let same = was == now && was.keys().eq(now.keys());
                    let between = Recorded::between(&was, &now);
                    assert_eq!(between.is_none(), same);
                    let Some(between) = between else { continue };
                    for (way, from, to) in [(Way::On, &was, &now), (Way::Back, &now, &was)] {
                        let mut made = from.clone();
                        between.make(&mut made, way);
                        assert!(made.iter().eq(to.iter()), "{from:?} to {to:?}: {made:?}");
                    }
                }
            }
        }
    }
}
