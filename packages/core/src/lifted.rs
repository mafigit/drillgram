//! The connections a view shows one level up from where they were made (`liftedConnections` and
//! `liftedLabel` in `diagram/workspace.ts`): one line per pair of cards and way round that hold the
//! ends of connections made inside them, by environment where deployments come in (J83, J91), none
//! where the view draws a connection of its own between the same two cards. Derived every time.

use std::collections::HashSet;

use indexmap::IndexMap;

use crate::boxes::{ancestors, find_view, is_deployment_node, is_placed, object};
use crate::js;
use crate::model::{Connection, ModelObject, View, Workspace};
use crate::opened::{Deployments, reaches_card};

/// What a diagram shows of the connections made inside its cards (`LiftedConnection`): that the
/// two cards which hold their ends are connected, this way round, standing for `connections` in
/// the order they were made.
#[derive(Clone, Debug)]
pub struct LiftedConnection<'w> {
    pub from: String,
    pub to: String,
    pub connections: Vec<&'w Connection>,
}

/// `liftedLabel`: what a lifted line says, the one connection it stands for with its technology;
/// for several, how many. `(label, technology)`.
pub fn lifted_label(lifted: &LiftedConnection) -> (Option<String>, Option<String>) {
    match lifted.connections.as_slice() {
        [one] => (one.label.clone(), one.technology.clone()),
        many => (
            Some(format!(
                "{} connections",
                js::number_string(many.len() as f64)
            )),
            None,
        ),
    }
}

/// A card a connection's end is drawn at, and the environment it belongs to (none: any).
#[derive(Clone, Debug, PartialEq)]
struct EndCard {
    card: String,
    environment: Option<String>,
}

/// `sameEnvironment`: two ends may be drawn connected unless they are of two environments.
fn same_environment(a: &EndCard, b: &EndCard) -> bool {
    match (&a.environment, &b.environment) {
        (Some(a), Some(b)) => a == b,
        _ => true,
    }
}

/// What `liftedConnections` asks of a view once.
struct Lifting<'a, 'w> {
    ws: &'w Workspace,
    view: &'w View,
    deployments: &'a Deployments<'w>,
    /// The environment of the deployment node the view is inside, if it is inside one.
    within: Option<String>,
    scope_is_node: bool,
}

impl Lifting<'_, '_> {
    /// `structural`: the card of an object placed on the view, with its environment.
    fn structural(&self, o: &ModelObject) -> Option<EndCard> {
        if !is_placed(self.view, &o.id) {
            return None;
        }
        // What is deployed in the node this diagram is inside is that instance, of its environment.
        let deployed_here = self
            .view
            .deployed
            .as_ref()
            .is_some_and(|d| d.iter().any(|id| id == &o.id));
        let environment = if self.scope_is_node && deployed_here {
            self.within.clone()
        } else {
            self.deployments.environment_of_object(Some(&o.id))
        };
        Some(EndCard {
            card: o.id.clone(),
            environment,
        })
    }

    /// `instance`: the card that holds a deployment node, the nearest of it and its ancestors placed.
    fn instance(&self, node: &str) -> Option<String> {
        ancestors(self.ws, Some(node))
            .into_iter()
            .find(|o| is_placed(self.view, &o.id))
            .map(|o| o.id.clone())
    }

    /// `endCards`: the cards the view draws a connection's end at (J91).
    fn end_cards(&self, end: &str) -> Vec<EndCard> {
        let other = |environment: Option<&String>| matches!((&self.within, environment), (Some(within), Some(e)) if e != within);
        for o in ancestors(self.ws, Some(end)) {
            if let Some(found) = self.structural(o) {
                return if other(found.environment.as_ref()) {
                    Vec::new()
                } else {
                    vec![found]
                };
            }
        }
        let Some((_, nodes)) = self.deployments.instances_of(end) else {
            return Vec::new();
        };
        let mut found: Vec<EndCard> = Vec::new();
        for node in nodes {
            let environment = self.deployments.environment(node);
            if other(Some(&environment)) {
                continue;
            }
            if let Some(card) = self.instance(node) {
                let at = EndCard {
                    card,
                    environment: Some(environment),
                };
                if !found.contains(&at) {
                    found.push(at);
                }
            }
        }
        found
    }
}

/// `liftedConnections`: the connections a view shows one level up from where they were made, one
/// entry per pair of cards and way round, in the order of their first connection.
pub fn lifted_connections<'w>(ws: &'w Workspace, view_id: &str) -> Vec<LiftedConnection<'w>> {
    let Some(view) = find_view(ws, view_id) else {
        return Vec::new();
    };
    // A flow draws its steps only (J13), a sequence diagram its messages (J107).
    if view.flow.is_some() || view.interaction.is_some() {
        return Vec::new();
    }
    let deployments = Deployments::of(ws);
    let lifting = Lifting {
        ws,
        view,
        deployments: &deployments,
        within: deployments.environment_of_object(view.scope.as_deref()),
        scope_is_node: is_deployment_node(view.scope.as_deref().and_then(|s| object(ws, s))),
    };
    let own: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    let drawn: HashSet<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| own.contains(c.id.as_str()))
        .map(|c| format!("{} {}", c.from, c.to))
        .collect();
    let mut lifted: IndexMap<String, (LiftedConnection<'w>, Vec<usize>)> = IndexMap::new();
    for (index, connection) in ws.model.connections.iter().enumerate() {
        if own.contains(connection.id.as_str()) {
            continue;
        }
        let froms = lifting.end_cards(&connection.from);
        let tos = lifting.end_cards(&connection.to);
        for from_card in &froms {
            for to_card in &tos {
                let (from, to) = (&from_card.card, &to_card.card);
                if !same_environment(from_card, to_card) || from == to {
                    continue;
                }
                if from == &connection.from && to == &connection.to {
                    continue;
                }
                if !reaches_card(ws, &connection.from, from)
                    || !reaches_card(ws, &connection.to, to)
                {
                    continue;
                }
                let key = format!("{from} {to}");
                if drawn.contains(&key) {
                    continue;
                }
                let (entry, taken) = lifted.entry(key).or_insert_with(|| {
                    (
                        LiftedConnection {
                            from: from.clone(),
                            to: to.clone(),
                            connections: Vec::new(),
                        },
                        Vec::new(),
                    )
                });
                // `includes`: the same connection object, by its place in the model.
                if !taken.contains(&index) {
                    taken.push(index);
                    entry.connections.push(connection);
                }
            }
        }
    }
    lifted.into_values().map(|(line, _)| line).collect()
}
