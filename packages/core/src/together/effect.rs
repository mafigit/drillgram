//! Whether a change does the same after the first side's log as it did on its own side:
//! `together/effect.ts` of the model.

use std::rc::Rc;

use serde_json::{Map, Value, json};

use super::facts::{Fact, Facts, Shot, key_of, thing_of};
use crate::quick::{HashMap, HashSet, IndexMap, IndexSet};

pub struct Change<'a> {
    pub before: &'a Shot,
    pub after: &'a Shot,
}

/// What a change does not find or gives a place, and what the first side changed.
pub struct Known<'a> {
    /// The origins of the things it names that are not here.
    pub lost: &'a [String],
    /// The boxes it gives a place itself, by origin.
    pub placed: &'a HashSet<String>,
    pub theirs: &'a Overwriting,
}

/// What does not fit, as it is told, and the fact that differs, by its key: of a thing that is not
/// here, that it is there.
pub struct Misfit {
    pub told: Map<String, Value>,
    pub about: String,
}

/// Facts of a card that a view says itself wherever a change does not.
fn is_place(fact: &Fact) -> bool {
    fact.view.is_some() && (fact.field == "place" || fact.field == "size")
}
fn around(fact: &Fact) -> bool {
    fact.field.starts_with("around\n")
}
/// What a view brings by itself for what is in the model.
fn brought(fact: &Fact) -> bool {
    around(fact) || fact.field.starts_with("connections\n")
}
fn field_of(fact: &Fact) -> &str {
    fact.field.split('\n').next().unwrap_or_default()
}

fn misfit(
    about: String,
    reason: &str,
    thing: Option<Value>,
    field: &str,
    first: Option<&Fact>,
    second: Option<&Fact>,
) -> Option<Misfit> {
    let mut said = Map::new();
    said.insert("reason".into(), json!(reason));
    if let Some(thing) = thing {
        said.insert("thing".into(), thing);
    }
    if !field.is_empty() {
        said.insert("field".into(), json!(field));
    }
    for (key, fact) in [("first", first), ("second", second)] {
        if let Some(raw) = fact.and_then(|fact| fact.raw.as_ref()) {
            said.insert(key.into(), raw.clone());
        }
    }
    Some(Misfit { told: said, about })
}

fn things_in(facts: &Facts) -> HashSet<&str> {
    let there = facts.all.values();
    there
        .filter(|fact| fact.field.is_empty() && fact.view.is_none())
        .map(|fact| fact.value.as_str())
        .collect()
}
/// The key of the fact that a thing is there, by its origin.
pub fn key_of_thing(origin: &str) -> String {
    format!("{origin}\n\n\n\n")
}
fn key_of_order(list: &str) -> String {
    format!("order\n{list}")
}
/// The key of the card a fact is about.
fn card_of<'a>(key: &'a str, fact: &Fact) -> &'a str {
    &key[..key.len() - fact.field.len()]
}
fn value_of<'a>(facts: &'a Facts, key: &str) -> Option<&'a str> {
    facts.all.get(key).map(|fact| fact.value.as_str())
}

/// `misfitOf`: what does not fit of a change, the first thing found; nothing where it does the same.
pub fn misfit_of(own: &Change, joint: &Change, known: &Known) -> Option<Misfit> {
    if std::ptr::eq(own.before, own.after) && std::ptr::eq(joint.before, joint.after) {
        return None;
    }
    let (was, is) = (own.before.facts(), own.after.facts());
    let (had, has) = (joint.before.facts(), joint.after.facts());
    let (was_things, had_things, has_things) = (things_in(was), things_in(had), things_in(has));
    // No change of the workspace reaches a comment: a thread whose card is deleted stays where it is.
    let comments = !Rc::ptr_eq(&own.before.threads, &own.after.threads)
        || !Rc::ptr_eq(&joint.before.threads, &joint.after.threads);
    let passes = |fact: &Fact| !comments && fact.about.kind == "thread";
    let views_own = |fact: &Fact| is_place(fact) && !known.placed.contains(&fact.names[0]);

    for (key, fact) in &is.all {
        let before = value_of(was, key);
        if before == Some(&fact.value) || passes(fact) {
            continue;
        }
        let (there, now) = (had.all.get(key), has.all.get(key));
        if now.is_some_and(|now| now.value == fact.value) {
            continue;
        }
        // A card of a box that was there, which this change does not put there itself: the view brought it.
        let card = &fact.names[0];
        let brought_card = fact.view.is_some()
            && !known.placed.contains(card)
            && was_things.contains(card.as_str())
            && had_things.contains(card.as_str())
            && !has.all.contains_key(card_of(key, fact));
        if around(fact) || brought_card {
            continue;
        }
        let new_card = || is_place(fact) && !was.all.contains_key(card_of(key, fact));
        if now.is_some() && (views_own(fact) || new_card()) {
            continue;
        }
        // A thing it names that is on its own side and not here is why.
        let gone = known.lost.first().or_else(|| {
            fact.names.iter().find(|origin| {
                was_things.contains(origin.as_str()) && !had_things.contains(origin.as_str())
            })
        });
        if let Some(gone) = gone {
            let gone = key_of_thing(gone);
            let thing = match (is.all.get(&gone), was.all.get(&gone)) {
                (Some(there), _) => Some(thing_of(there, own.after)),
                (_, Some(there)) => Some(thing_of(there, own.before)),
                _ => None,
            };
            return misfit(gone, "deleted", thing, field_of(fact), None, None);
        }
        let thing = Some(thing_of(fact, own.after));
        let first = now.or(there).map(Rc::as_ref);
        return misfit(
            key.clone(),
            "otherEffect",
            thing,
            field_of(fact),
            first,
            Some(fact),
        );
    }
    for (key, fact) in &was.all {
        if is.all.contains_key(key) || passes(fact) {
            continue;
        }
        if let Some(now) = has.all.get(key) {
            if around(now) || views_own(now) {
                continue;
            }
            let thing = Some(thing_of(now, joint.after));
            return misfit(
                key.clone(),
                "otherEffect",
                thing,
                field_of(now),
                Some(now),
                None,
            );
        }
        let Some(there) = had.all.get(key) else {
            continue;
        };
        // A card's place goes with the card, and that is told; anything else said of a thing is work
        // that goes with it.
        if known.theirs.facts.contains_key(key)
            && !is_place(there)
            && !has_things.contains(there.names[0].as_str())
        {
            let thing = Some(thing_of(there, joint.before));
            return misfit(
                key.clone(),
                "takesAlong",
                thing,
                field_of(there),
                Some(there),
                None,
            );
        }
    }
    let brought_up = |fact: &Fact| {
        if fact.view.is_some() || brought(fact) {
            return true;
        }
        match fact.about.kind {
            "frame" | "step" => {
                let view = key_of("view", &fact.about.within, "");
                let view = joint.after.origins.get(&view);
                !view.is_some_and(|view| had_things.contains(view.as_str()))
            }
            // The view inside a box, made as soon as something is put there.
            "view" => {
                let view = fact.names[0].as_str();
                view.starts_with("inside\n") && !had_things.contains(view)
            }
            _ => false,
        }
    };
    for (key, now) in &has.all {
        let there = had.all.get(key).map(Rc::as_ref);
        if there.is_some_and(|there| there.value == now.value) || passes(now) {
            continue;
        }
        let mine = value_of(is, key);
        // The second side's own doing, or a card moved aside by the view.
        if (mine.is_some() && mine != value_of(was, key)) || views_own(now) {
            continue;
        }
        if mine == Some(&now.value) {
            let thing = Some(match there {
                Some(there) => thing_of(there, joint.before),
                None => thing_of(now, joint.after),
            });
            return misfit(
                key.clone(),
                "writesBack",
                thing,
                field_of(now),
                there,
                Some(now),
            );
        }
        if there.is_none() && brought_up(now) {
            continue;
        }
        let thing = Some(thing_of(now, joint.after));
        return misfit(
            key.clone(),
            "otherEffect",
            thing,
            field_of(now),
            there,
            Some(now),
        );
    }
    for (key, there) in &had.all {
        let mine = is.all.contains_key(key);
        if has.all.contains_key(key) || passes(there) || (was.all.contains_key(key) && !mine) {
            continue;
        }
        if brought(there) || is_place(there) {
            continue;
        }
        let goes = there
            .names
            .iter()
            .any(|origin| !has_things.contains(origin.as_str()));
        // A card the view had brought itself goes again when nothing brings it any more; its box stays.
        if !goes && there.view.is_some() && there.field.is_empty() {
            continue;
        }
        let reason = match (goes, mine) {
            (true, _) => "takesAlong",
            (false, true) => "otherEffect",
            // Of a thing that stays: an empty field said again.
            (false, false) => "writesBack",
        };
        let thing = Some(thing_of(there, joint.before));
        return misfit(
            key.clone(),
            reason,
            thing,
            field_of(there),
            Some(there),
            None,
        );
    }
    other_order([was, is, had, has], joint.after)
}

/// `amongAll`: the things of a list that are in all these, in the order of each.
fn among_all<const N: usize>(orders: [&[String]; N]) -> [Vec<&str>; N] {
    let sets = orders.map(|order| order.iter().map(String::as_str).collect::<HashSet<&str>>());
    orders.map(|order| {
        let each = order.iter().map(String::as_str);
        each.filter(|origin| sets.iter().all(|there| there.contains(origin)))
            .collect()
    })
}
fn order_in<'a>(facts: &'a Facts, list: &str) -> &'a [String] {
    facts.orders.get(list).map_or(&[], Vec::as_slice)
}
fn thing_at(origin: Option<&String>, facts: &Facts, shot: &Shot) -> Option<Value> {
    let fact = facts.all.get(&key_of_thing(origin?))?;
    Some(thing_of(fact, shot))
}

/// `otherOrder`: what a change does to the order of a list, things put elsewhere among those both have.
fn other_order([was, is, had, has]: [&Facts; 4], after: &Shot) -> Option<Misfit> {
    for (list, now) in &is.orders {
        let (before, first, joint) = (
            order_in(was, list),
            order_in(had, list),
            order_in(has, list),
        );
        let [a, b, c, d] = among_all([before, now, first, joint]);
        let [was_in, had_in, has_in] =
            [before, first, joint].map(|order| order.iter().collect::<HashSet<&String>>());
        // Something new between those that were there stands where it stood on its own side.
        let made: Vec<(usize, &String)> = now
            .iter()
            .enumerate()
            .filter(|(_, one)| {
                !was_in.contains(one) && !had_in.contains(one) && has_in.contains(one)
            })
            .collect();
        let between = made.iter().any(|(at, _)| *at < now.len() - made.len());
        let same = !between || {
            let [mine, here] = among_all([now, joint]);
            mine == here
        };
        if d == (if a == b { c } else { b }) && same {
            continue;
        }
        let at = made.first().map(|(_, one)| *one).or(joint.first());
        return misfit(
            key_of_order(list),
            "otherEffect",
            thing_at(at, has, after),
            "order",
            None,
            None,
        );
    }
    None
}

struct Theirs {
    fact: Rc<Fact>,
    value: Option<String>,
}

/// `Overwriting`: what the first side changed and the second did not have, and which entry of the
/// second wrote over it.
#[derive(Default)]
pub struct Overwriting {
    facts: IndexMap<String, Theirs>,
    orders: IndexSet<String>,
    by: IndexMap<String, Option<String>>,
}

enum Difference<'a> {
    Fact(&'a str, &'a Rc<Fact>, Option<&'a str>),
    Order(&'a str),
}

impl Overwriting {
    /// A step of the first side; `both`: one the second has too, whose doing is no more the first's alone.
    pub fn played(&mut self, before: &Shot, after: &Shot, both: bool) {
        differences(before, after, |difference| match difference {
            Difference::Fact(key, ..) if both => {
                self.facts.shift_remove(key);
            }
            Difference::Fact(key, fact, value) => {
                let theirs = Theirs {
                    fact: fact.clone(),
                    value: value.map(str::to_string),
                };
                self.facts.insert(key.to_string(), theirs);
            }
            Difference::Order(list) if both => {
                self.orders.shift_remove(list);
            }
            Difference::Order(list) => {
                self.orders.insert(list.to_string());
            }
        });
    }

    /// The first side is played: what it came back to is nothing it changed.
    pub fn settle(&mut self, start: &Shot) {
        let all = start.facts();
        self.facts
            .retain(|key, theirs| value_of(all, key) != theirs.value.as_deref());
    }

    /// A step of the second side here, by the entry of this id.
    pub fn wrote(&mut self, before: &Shot, after: &Shot, entry: Option<&str>) {
        let Overwriting { facts, orders, by } = self;
        differences(before, after, |difference| {
            let key = match difference {
                Difference::Fact(key, ..) if facts.contains_key(key) => key.to_string(),
                Difference::Order(list) if orders.contains(list) => key_of_order(list),
                _ => return,
            };
            by.insert(key, entry.map(str::to_string));
        });
    }

    /// What both changed, and the second's counts: `first` is the workspace before the second's
    /// entries, `end` the one after.
    pub fn told(&self, first: &Shot, end: &Shot) -> Vec<Value> {
        let (had, has) = (first.facts(), end.facts());
        let mut told = Vec::new();
        let mut tell = |key: &str, thing: Value, field: &str, raws: [Option<&Value>; 2]| {
            let mut said = Map::new();
            if let Some(Some(entry)) = self.by.get(key) {
                said.insert("entry".into(), json!(entry));
            }
            said.insert("thing".into(), thing);
            said.insert("field".into(), json!(field));
            for (key, raw) in ["first", "second"].into_iter().zip(raws) {
                if let Some(raw) = raw {
                    said.insert(key.into(), raw.clone());
                }
            }
            told.push(Value::Object(said));
        };
        for (key, Theirs { fact, value }) in &self.facts {
            let now = has.all.get(key);
            // A thing that is there or not is told by what is said of it; a comment by the thread itself.
            if now.map(|now| &now.value) == value.as_ref()
                || brought(fact)
                || fact.field.is_empty()
                || !self.by.contains_key(key)
            {
                continue;
            }
            let thing = now.map_or_else(|| thing_of(fact, first), |now| thing_of(now, end));
            let one = value.as_ref().and_then(|_| had.all.get(key)?.raw.as_ref());
            let other = now.and_then(|now| now.raw.as_ref());
            tell(key, thing, field_of(fact), [one, other]);
        }
        for list in &self.orders {
            let (one, two) = (order_in(had, list), order_in(has, list));
            let [a, b] = among_all([one, two]);
            if a == b {
                continue;
            }
            let at = two.iter().find(|origin| one.contains(origin));
            if let Some(thing) = thing_at(at, has, end) {
                tell(&key_of_order(list), thing, "order", [None, None]);
            }
        }
        told
    }
}

/// `Missing`: what the entries that were left out made and changed on their own side.
#[derive(Default)]
pub struct Missing(HashMap<String, String>);

impl Missing {
    /// An entry of this id is left out.
    pub fn left(&mut self, before: &Shot, after: &Shot, entry: &str) {
        differences(before, after, |difference| {
            let key = match difference {
                Difference::Fact(key, ..) => key.to_string(),
                Difference::Order(list) => key_of_order(list),
            };
            self.0.insert(key, entry.to_string());
        });
    }

    /// The entry left out that made or changed what a misfit is about.
    pub fn needed(&self, reason: &str, about: &str) -> Option<&String> {
        self.0.get(about).filter(|_| reason != "takesAlong")
    }
}

/// What the facts and the lists of two moments differ in.
fn differences(before: &Shot, after: &Shot, mut each: impl FnMut(Difference)) {
    if std::ptr::eq(before, after) {
        return;
    }
    let (was, is) = (before.facts(), after.facts());
    for (key, now) in &is.all {
        let there = was.all.get(key);
        if there.is_none_or(|there| there.value != now.value) {
            each(Difference::Fact(key, now, Some(&now.value)));
        }
    }
    for (key, gone) in &was.all {
        if !is.all.contains_key(key) {
            each(Difference::Fact(key, gone, None));
        }
    }
    for (list, now) in &is.orders {
        let [a, b] = among_all([order_in(was, list), now]);
        if a != b {
            each(Difference::Order(list));
        }
    }
}
