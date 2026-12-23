//! What a selection does to the rest of the view, and whom an action on one of its cards takes with
//! it (apps/web `components/canvas/selectionFocus.ts`).

use std::borrow::Cow;
use std::collections::HashSet;

use indexmap::IndexSet;
use serde::{Deserialize, Serialize};

use crate::model::Record;

/// A line of the view and the cards at its ends.
#[derive(Clone, Debug, Deserialize)]
pub struct Line<'l> {
    pub id: Cow<'l, str>,
    pub from: Cow<'l, str>,
    pub to: Cow<'l, str>,
}

/// The cards and the lines that fade, the lines that flow.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Focus {
    pub cards: Vec<String>,
    pub edges: Vec<String>,
    pub flowing: Vec<String>,
}

fn each<'i>(ids: impl IntoIterator<Item = &'i str>) -> Vec<String> {
    let once: IndexSet<&str> = ids.into_iter().collect();
    once.into_iter().map(str::to_string).collect()
}

/// `focusOf`: a selected card, its lines and the cards at their other ends stay clear, the rest
/// fades; a card with no line fades nothing. While a flow plays (`played`), the step that is on.
pub fn focus_of<'c>(
    cards: impl Iterator<Item = &'c str>,
    selected: &[String],
    lines: &[Line],
    attached: &Record<String>,
    played: Option<&Line>,
) -> Focus {
    if let Some(played) = played {
        return Focus {
            cards: each(cards.filter(|id| *id != played.from && *id != played.to)),
            edges: each(
                lines
                    .iter()
                    .map(|line| &*line.id)
                    .filter(|id| *id != played.id),
            ),
            flowing: vec![played.id.to_string()],
        };
    }
    let chosen: HashSet<&str> = selected.iter().map(String::as_str).collect();
    let mut clear = chosen.clone();
    // A sticky note and the card it is stuck on are clear together.
    for (note, on) in attached {
        if chosen.contains(note.as_str()) || chosen.contains(on.as_str()) {
            clear.insert(note);
            clear.insert(on);
        }
    }
    // The lines of a selected card flow, from source to target: which way they run.
    let (flowing, resting): (Vec<&Line>, Vec<&Line>) = lines
        .iter()
        .partition(|line| chosen.contains(&*line.from) || chosen.contains(&*line.to));
    // A selection connected to nothing has nothing to bring forward: nothing fades then.
    if flowing.is_empty() {
        return Focus::default();
    }
    for line in &flowing {
        clear.insert(&line.from);
        clear.insert(&line.to);
    }
    Focus {
        cards: each(cards.filter(|id| !clear.contains(id))),
        edges: each(resting.iter().map(|line| &*line.id)),
        flowing: each(flowing.iter().map(|line| &*line.id)),
    }
}

/// A card of the canvas, as far as an action on it asks (`ActedOn`).
#[derive(Clone, Debug, Deserialize)]
pub struct ActedOn {
    pub id: String,
    #[serde(default)]
    pub selected: bool,
    /// It can be left off the view (J94).
    #[serde(default)]
    pub leavable: bool,
    /// Not false: it can be moved.
    #[serde(default = "yes")]
    pub draggable: bool,
}

fn yes() -> bool {
    true
}

/// `leavingWith`: "Leave off this view" on one card of several selected takes all of the selection
/// that can be left off; else the card alone.
pub fn leaving_with(cards: &[ActedOn], id: &str) -> Vec<String> {
    let chosen: Vec<&ActedOn> = cards.iter().filter(|card| card.selected).collect();
    if chosen.len() < 2 || !chosen.iter().any(|card| card.id == id) {
        return vec![id.to_string()];
    }
    chosen
        .iter()
        .filter(|card| card.leavable)
        .map(|card| card.id.clone())
        .collect()
}

/// `movingWith`: a card moved takes the cards selected with it; none where it stays put.
pub fn moving_with(cards: &[ActedOn], id: &str) -> Vec<String> {
    match cards.iter().find(|card| card.id == id) {
        Some(card) if card.draggable && card.selected => cards
            .iter()
            .filter(|card| card.selected && card.draggable)
            .map(|card| card.id.clone())
            .collect(),
        Some(card) if card.draggable => vec![id.to_string()],
        _ => Vec::new(),
    }
}
