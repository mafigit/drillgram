//! Lines routed where they end at ports and cards stand in containers (apps/web
//! `components/canvas/portRoutes.ts`). The layout engine takes no cards that overlap or touch; a port
//! stands on its owner's border, half in it, and a container holds cards. So the engine is asked about
//! stand-ins: a line ends at the half of its port off its owner's border, a pixel clear of it, and its end
//! is put back on the port's border (`end_on`); a container is its head alone. What still overlaps is
//! left out, and with it a line it ends.

use crate::by_place::ByPlace;
use crate::frames::Rect;
use crate::model::Point;
use crate::quick::{HashMap, HashSet, IndexMap};
use crate::uml::{Side, port_side};

/// What a view's cards are to each other (`CardsAround`): whose border a port stands on, which card
/// holds a card, and how tall a container's head is, above what it holds.
pub(crate) struct Around<'a> {
    pub owners: HashMap<&'a str, &'a str>,
    pub containers: &'a IndexMap<String, String>,
    pub head: f64,
}

/// What the engine is asked: the cards, and per line, in the order given, its ends as the engine knows
/// them, none where it cannot route it.
pub(crate) struct Asked {
    pub cards: Vec<(String, Rect)>,
    pub ends: Vec<Option<(String, String)>>,
}

/// The room kept between a port's half and its owner, or the port beside it.
const CLEAR: f64 = 1.0;

/// `portHalf`: the part of a port off its owner's border, outward or inward, clear of the owner and of a
/// port beside it.
fn port_half(port: Rect, owner: Rect, inward: bool) -> Option<Rect> {
    let side = port_side(owner, port);
    let level = matches!(side, Side::Top | Side::Bottom);
    let border = match side {
        Side::Left => owner.x,
        Side::Right => owner.x + owner.width,
        Side::Top => owner.y,
        Side::Bottom => owner.y + owner.height,
    };
    // Along the side (a pixel in at each end, so that ports side by side do not touch) and across it.
    let (along, long, start, deep) = if level {
        (port.x, port.width, port.y, port.height)
    } else {
        (port.y, port.height, port.x, port.width)
    };
    let (along, long) = (along + CLEAR, long - 2.0 * CLEAR);
    // Whether the half wanted lies before the border on its axis (to the left of it, above it).
    let before = matches!(side, Side::Left | Side::Top) != inward;
    let (from, to) = if before {
        (start, border - CLEAR)
    } else {
        (border + CLEAR, start + deep)
    };
    if to - from <= 0.0 || long <= 0.0 {
        return None;
    }
    let (x, y, width, height) = if level {
        (along, from, long, to - from)
    } else {
        (from, along, to - from, long)
    };
    Some(Rect {
        x,
        y,
        width,
        height,
    })
}

/// The gap between two boxes, as the engine measures it: zero or less where they touch or overlap.
fn gap(a: &Rect, b: &Rect) -> f64 {
    (b.x - (a.x + a.width))
        .max(a.x - (b.x + b.width))
        .max(b.y - (a.y + a.height))
        .max(a.y - (b.y + b.height))
}

/// `endOn`: an end of a route put on a port's border: the last piece of the route runs on or back the
/// pixel between the half it was laid to and the border, the way it runs.
pub(crate) fn end_on(route: &mut [Point], at: usize, port: &Rect) {
    let Some(&next) = route.get(if at == 0 { 1 } else { at - 1 }) else {
        return;
    };
    let end = &mut route[at];
    if next.x == end.x && next.y != end.y {
        end.y = if next.y < end.y {
            port.y
        } else {
            port.y + port.height
        };
    } else if next.y == end.y && next.x != end.x {
        end.x = if next.x < end.x {
            port.x
        } else {
            port.x + port.width
        };
    }
}

/// `portRequest`: the cards and lines to ask the engine about. `cards`: all to route among, ports and
/// containers too; `lines`: from which to which.
pub(crate) fn port_request(
    cards: &[(&str, Rect)],
    lines: &[(&str, &str)],
    around: &Around,
) -> Asked {
    let by_id: HashMap<&str, Rect> = cards.iter().copied().collect();
    let holders: HashSet<&str> = around.containers.values().map(String::as_str).collect();
    // Whether a card stands in another, however deep; a port as its owner does.
    let is_in = |id: &str, outer: &str| {
        let first = around.owners.get(id).copied().unwrap_or(id);
        std::iter::successors(around.containers.get(first), |at| {
            around.containers.get(*at)
        })
        .take(by_id.len() + 1)
        .any(|at| at == outer)
    };
    let mut asked: IndexMap<String, Rect> = IndexMap::default();
    for (id, at) in cards {
        if around.owners.contains_key(id) {
            continue;
        }
        if holders.contains(id) {
            let height = at.height.min(around.head - 2.0 * CLEAR);
            asked.insert(format!("\0head {id}"), Rect { height, ..*at });
        } else {
            asked.insert((*id).to_string(), *at);
        }
    }
    // Each end of each line: the card itself, or the half of its port towards the other end.
    let mut end_of = |id: &str, other: &str| -> Option<String> {
        let Some(owner) = around.owners.get(id) else {
            return (!holders.contains(id) && by_id.contains_key(id)).then(|| id.to_string());
        };
        let inward = is_in(other, owner);
        let half = port_half(*by_id.get(id)?, *by_id.get(owner)?, inward)?;
        let key = format!("\0port {id} {}", if inward { "in" } else { "out" });
        asked.insert(key.clone(), half);
        Some(key)
    };
    let mut ends: Vec<Option<(String, String)>> = (lines.iter())
        .map(|(from, to)| {
            // Both are asked for, whatever the first says: each puts its half among the cards.
            let (from, to) = (end_of(from, to), end_of(to, from));
            from.zip(to).filter(|(from, to)| from != to)
        })
        .collect();
    // What still overlaps goes: a card no line ends at first, else the later one with its lines.
    let all: Vec<(String, Rect)> = asked.into_iter().collect();
    let mut places = ByPlace::default();
    for (at, (_, card)) in all.iter().enumerate() {
        places.put(*card, at);
    }
    let mut gone: HashSet<usize> = HashSet::default();
    for (i, (id, a)) in all.iter().enumerate() {
        if gone.contains(&i) {
            continue;
        }
        for (b, j) in places.near(&[*a], 0.0) {
            if gone.contains(&i) {
                break;
            }
            if *j <= i || gone.contains(j) || gap(a, b) > 0.0 {
                continue;
            }
            let ends_at = |end: &(String, String), id: &str| end.0 == id || end.1 == id;
            let ending = |id: &str| ends.iter().flatten().any(|end| ends_at(end, id));
            let going = if ending(&all[*j].0) && !ending(id) {
                i
            } else {
                *j
            };
            gone.insert(going);
            for end in &mut ends {
                if end.as_ref().is_some_and(|end| ends_at(end, &all[going].0)) {
                    *end = None;
                }
            }
        }
    }
    let kept = all.into_iter().enumerate();
    Asked {
        cards: kept
            .filter(|(at, _)| !gone.contains(at))
            .map(|(_, card)| card)
            .collect(),
        ends,
    }
}
