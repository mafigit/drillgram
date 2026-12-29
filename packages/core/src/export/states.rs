//! `uml/stateTree.ts` of the model: a state machine (J105) as the text formats nest it, the regions each with
//! its states and the transitions written in it.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::words::{id, list, metaclass, text};

/// A region: its states in the diagram's order (their places in `StateTree::elements`), and the
/// transitions written in it.
#[derive(Default)]
pub(super) struct Region<'v> {
    pub states: Vec<usize>,
    pub transitions: Vec<&'v Value>,
}

/// `stateTree`: the regions, the diagram itself the first, and by each state's place its own.
pub(super) struct StateTree<'v> {
    pub elements: &'v [Value],
    pub regions: Vec<Region<'v>>,
    pub inside: Vec<Vec<usize>>,
}

/// Whether a vertex is written `[*]` at the start of a line.
pub(super) fn is_start(element: Option<&Value>) -> bool {
    element.is_some_and(|e| {
        metaclass(e) == Some("Pseudostate") && text(&e["uml"], "kind") == Some("initial")
    })
}

/// Whether a vertex is written `[*]` at the end of a line.
pub(super) fn is_end(element: Option<&Value>) -> bool {
    element.is_some_and(|e| metaclass(e) == Some("FinalState"))
}

type Key<'v> = (&'v str, &'v str);

fn key_of(element: &Value) -> Key<'_> {
    (
        text(element, "inside").unwrap_or_default(),
        text(element, "region").unwrap_or_default(),
    )
}

impl<'v> StateTree<'v> {
    pub fn of(diagram: &'v Value) -> Self {
        let elements = list(diagram, "elements");
        let by_id: HashMap<&str, usize> =
            (elements.iter().enumerate().map(|(i, e)| (id(e), i))).collect();
        let mut regions = vec![Region::default()];
        let mut places: HashMap<Key, usize> = HashMap::from([(("", ""), 0)]);
        let mut inside = vec![Vec::new(); elements.len()];
        for (i, element) in elements.iter().enumerate() {
            let at = *places.entry(key_of(element)).or_insert_with(|| {
                regions.push(Region::default());
                let at = regions.len() - 1;
                if let Some(holder) = text(element, "inside").and_then(|id| by_id.get(id)) {
                    inside[*holder].push(at);
                }
                at
            });
            regions[at].states.push(i);
        }
        // The regions from the diagram down to the one an element stands in.
        let way = |from: Option<&'v Value>| -> Vec<Key<'v>> {
            let mut up = Vec::new();
            let mut seen = HashSet::new();
            let mut at = from;
            loop {
                let Some(element) = at.filter(|e| seen.insert(id(e))) else {
                    up.push(("", ""));
                    break;
                };
                up.push(key_of(element));
                let Some(holder) = text(element, "inside") else {
                    break;
                };
                at = by_id.get(holder).map(|i| &elements[*i]);
            }
            up.reverse();
            up
        };
        for relationship in list(diagram, "relationships") {
            let end = |key: &str| {
                let at = by_id.get(text(relationship, key)?)?;
                Some(&elements[*at])
            };
            let (from, to) = (end("from"), end("to"));
            let key = match (from, to) {
                (Some(from), _) if is_start(Some(from)) => key_of(from),
                (_, Some(to)) if is_end(Some(to)) => key_of(to),
                _ => {
                    let (a, b) = (way(from), way(to));
                    let shared = a.iter().zip(&b).take_while(|(a, b)| a == b).last();
                    shared.map_or(("", ""), |(key, _)| *key)
                }
            };
            regions[places.get(&key).copied().unwrap_or(0)]
                .transitions
                .push(relationship);
        }
        StateTree {
            elements,
            regions,
            inside,
        }
    }

    /// Whether a state is written by itself: an initial and a final one are where a transition starts or ends.
    pub fn is_drawn(&self, at: usize) -> bool {
        let element = Some(&self.elements[at]);
        !self.inside[at].is_empty() || !(is_start(element) || is_end(element))
    }
}
