//! The lines to the frame of the opened box (apps/web `scene/frameLines.ts`, #112): the box's own
//! connections, made a level up, between the frame and the card outside that stands for their
//! other end; once a line between that card and a card inside says it more exactly, none.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;

use super::frames::{CardBoxes, LabelSize, Routes, frame_ports, framed_of};
use super::geometry::{elbow, joins, route_path};
use super::lines::ViewLine;
use crate::frames::Rect;
use crate::model::{Point, View, Workspace};
use crate::opened::{holds, reaches_card};

/// A line to the frame: the card outside it stands for, which way it runs, and what it says.
#[derive(Clone, Debug, PartialEq)]
pub struct FrameLine {
    pub key: String,
    pub other: String,
    pub inwards: bool,
    pub label: String,
    pub says: String,
}

/// Whether two boxes touch or overlap (`overlaps`).
pub fn overlaps(a: &Rect, b: &Rect) -> bool {
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
}

/// `frameLinesOf`: one line per card outside the frame (of `cards`, those shown: id and name) and
/// way round, however many connections it stands for. None on a flow, nor on a view about no box.
pub fn frame_lines_of(
    ws: &Workspace,
    view: &View,
    cards: &[(&str, &str)],
    lines: &[ViewLine],
) -> Vec<FrameLine> {
    let Some(about) = framed_of(ws, view) else {
        return Vec::new();
    };
    if view.flow.is_some() {
        return Vec::new();
    }
    let is_inside = |id: &str| holds(ws, view, id);
    let parents: HashMap<&str, Option<&str>> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), o.parent.as_deref()))
        .collect();
    let outside: IndexMap<&str, &str> = cards
        .iter()
        .filter(|(id, _)| !is_inside(id))
        .map(|(id, name)| (*id, *name))
        .collect();
    let mut explicit: HashSet<&str> = HashSet::new();
    for line in lines {
        if is_inside(&line.from) && !is_inside(&line.to) {
            explicit.insert(&line.to);
        }
        if is_inside(&line.to) && !is_inside(&line.from) {
            explicit.insert(&line.from);
        }
    }
    let mut found: IndexMap<String, (String, bool, Vec<String>)> = IndexMap::new();
    for connection in &ws.model.connections {
        let inwards = connection.to == about.id;
        let end = if inwards {
            Some(connection.from.as_str())
        } else if connection.from == about.id {
            Some(connection.to.as_str())
        } else {
            None
        };
        // The other end as the view shows it: itself, or what it is a part of.
        let mut other = end;
        while let Some(at) = other {
            if outside.contains_key(at) {
                break;
            }
            other = parents.get(at).copied().flatten();
        }
        let Some(other) = other else { continue };
        if explicit.contains(other) {
            continue;
        }
        // An infrastructure node is drawn only where it stands itself (J82).
        if !reaches_card(ws, end.unwrap_or(""), other) {
            continue;
        }
        let key = format!("{other} {inwards}");
        let pieces: Vec<String> = [
            connection.label.clone().filter(|l| !l.is_empty()),
            connection
                .technology
                .as_deref()
                .filter(|t| !t.is_empty())
                .map(|t| format!("[{t}]")),
        ]
        .into_iter()
        .flatten()
        .collect();
        let text = pieces.join(" ");
        found
            .entry(key)
            .or_insert_with(|| (other.to_string(), inwards, Vec::new()))
            .2
            .push(text);
    }
    found
        .into_iter()
        .map(|(key, (other, inwards, labels))| {
            let label = if labels.len() == 1 {
                labels[0].clone()
            } else {
                format!("{} connections", labels.len())
            };
            let name = outside.get(other.as_str()).copied().unwrap_or("undefined");
            let (from, to) = if inwards {
                (name, about.name.as_str())
            } else {
                (about.name.as_str(), name)
            };
            let says = if label.is_empty() {
                format!("{from} to {to}")
            } else {
                format!("{from} to {to}: {label}")
            };
            FrameLine {
                key,
                other,
                inwards,
                label,
                says,
            }
        })
        .collect()
}

/// `outsideOf`: the cards outside the frame where they stand now: no sticky note stuck on a card,
/// no port on the frame.
pub fn outside_of(ws: &Workspace, view: &View, boxes: &CardBoxes) -> Vec<(String, Rect)> {
    if framed_of(ws, view).is_none() {
        return Vec::new();
    }
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    let attached = |id: &str| view.attached.as_ref().is_some_and(|a| a.contains_key(id));
    boxes
        .iter()
        .filter(|(id, _)| !holds(ws, view, id) && !attached(id) && !on_frame.contains(id.as_str()))
        .map(|(id, b)| (id.clone(), *b))
        .collect()
}

/// A line to the frame as drawn (`BoundaryLine`).
#[derive(Clone, Debug, PartialEq)]
pub struct BoundaryLine {
    pub key: String,
    pub path: String,
    pub label_x: f64,
    pub label_y: f64,
    pub label: String,
    pub says: String,
    pub other: String,
    pub inwards: bool,
    pub points: Vec<Point>,
}

/// `boundaryLinesOf`: the lines to the frame as drawn, along the route the engine laid where it
/// still joins its card and the frame, else with one bend at most.
pub fn boundary_lines_of(
    frame: &Rect,
    outside: &[(String, Rect)],
    lines: &[FrameLine],
    routes: &Routes,
    label_size: LabelSize,
) -> Vec<BoundaryLine> {
    let cards: HashMap<&str, &Rect> = outside.iter().map(|(id, b)| (id.as_str(), b)).collect();
    lines
        .iter()
        .filter_map(|line| {
            let card = *cards.get(line.other.as_str())?;
            if overlaps(card, frame) {
                return None;
            }
            let (from, to) = if line.inwards {
                (card, frame)
            } else {
                (frame, card)
            };
            let mut points = elbow(from, to);
            let mut path = route_path(&points);
            if let Some(drawn) = routes.get(&line.key)
                && joins(&drawn.route, from, to)
            {
                points = drawn.route.clone();
                path = route_path(&points);
                if let Some(at) = drawn.label_at
                    && !line.label.is_empty()
                {
                    let size = label_size(&line.label);
                    path.label_x = at.x + size.width / 2.0;
                    path.label_y = at.y + size.height / 2.0;
                }
            }
            Some(BoundaryLine {
                key: line.key.clone(),
                path: path.path,
                label_x: path.label_x,
                label_y: path.label_y,
                label: line.label.clone(),
                says: line.says.clone(),
                other: line.other.clone(),
                inwards: line.inwards,
                points,
            })
        })
        .collect()
}
