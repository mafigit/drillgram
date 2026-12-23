//! What lies at a point of a kept picture (#119): the piece a press there takes, which part of it, and
//! what a second press there is for. What has a ground of its own comes first, from the top down: a
//! card with what stands out of it, a line's label, a frame at its name alone, so that it lets its
//! cards through; then, where there is none, the nearest line in reach of the hand.
//!
//! `js/__tests__/hit.spec.ts` holds it to a slow one that asks every piece by what it paints, and
//! what a second press on a card is for to apps/web `components/canvas/pressedTwice.ts`.

use serde::Serialize;

use super::Item;
use super::cards::{drawn_as_object, is_port, sysml_only, sysml_sign, uml_metaclass};
use super::far_card::open_ground;
use super::far_view::FarView;
use super::levels::Far;
use super::live_signs::{open_box, opens};
use super::notation::constraint_text;
use super::picture::{Area, Drawn, Piece};
use crate::js::hypot;
use crate::model::Point;
use crate::scene::SceneCard;
use crate::scene::cards::CardData;
use crate::scene::geometry::flatten;
use crate::scene::key::{drawn_as_classifier, drawn_as_sysml};
use crate::uml::control_node_size;
use crate::work::did;

/// How far from a line a mouse or a pen still takes it, px of the diagram: Vue Flow's band of 20.
const REACH: f64 = 10.0;
/// A finger, at the least, px of the screen: a fingertip is 24 wide.
const FINGER: f64 = 12.0;
/// How far around its centre a note's pin is pressed: 24 px, as wide as "Open".
const PIN: f64 = 12.0;
/// What a frame's name has around it to be pressed (`px-1.5 py-0.5`).
const NAME_PAD: (f64, f64) = (6.0, 2.0);
/// No ground of a piece reaches further out of its room.
const NEAR: f64 = 12.0;
/// The pentagon of a fragment's operator: what it has beside the word, and its height.
const OPERATOR: (f64, f64) = (18.0, 20.0);

/// How the point was pointed at.
#[derive(Clone, Copy)]
pub(super) struct Hand {
    pub zoom: f64,
    pub finger: bool,
}

impl Hand {
    fn reach(self) -> f64 {
        if self.finger {
            REACH.max(FINGER / self.zoom)
        } else {
            REACH
        }
    }
}

/// What of a piece is pressed: none said, itself.
#[derive(Clone, Copy, Default)]
struct Part<'p> {
    part: Option<&'static str>,
    href: Option<&'p str>,
}

impl Part<'_> {
    fn called(part: &'static str) -> Part<'static> {
        Part {
            part: Some(part),
            href: None,
        }
    }
}

#[derive(Serialize)]
pub(super) struct Taken<'p> {
    id: &'p str,
    of: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    thing: Option<&'p str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    part: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    href: Option<&'p str>,
    /// What a second press there is for: `open`, `rename`, `write`, `form`.
    #[serde(skip_serializing_if = "Option::is_none")]
    twice: Option<&'static str>,
}

/// `PictureHit` of js/pictures.ts.
#[derive(Serialize)]
pub(super) struct Hit<'p> {
    #[serde(skip_serializing_if = "Option::is_none")]
    hit: Option<Taken<'p>>,
    /// The innermost frame around cards the point is in, or the one whose name is pressed.
    #[serde(skip_serializing_if = "Option::is_none")]
    frame: Option<&'p str>,
}

/// What lies at a point. `far`: the picture as it is drawn at the zoom, where that is another way than
/// near and it was asked for: a larger name is a larger ground to press. `connection`: whether a line is a connection of the workspace, which has a
/// form; a flow's step and a line lifted from below have none.
pub(super) fn hit<'p>(
    (pieces, far): (&'p [Drawn], Option<&'p FarView>),
    at: Point,
    hand: Hand,
    locked: bool,
    connection: impl Fn(&str) -> bool,
) -> Hit<'p> {
    let on_ground = |(place, drawn): (usize, &'p Drawn)| {
        let given = far.and_then(|view| Some((view.given(place)?, view.far()?)));
        Some((drawn, part_at(drawn, given, at)?))
    };
    let taken = pieces
        .iter()
        .enumerate()
        .rev()
        .find_map(on_ground)
        .or_else(|| Some((nearest(pieces, at, hand.reach())?, Part::default())));
    let frame = match taken {
        Some((drawn, _)) if drawn.piece.of == "group" => Some(&drawn.piece),
        _ => pieces
            .iter()
            .map(|drawn| &drawn.piece)
            .filter(|piece| piece.of == "group" && piece.rect.is_some_and(|rect| holds(&rect, at)))
            .min_by(|a, b| size_of(a).total_cmp(&size_of(b))),
    };
    let twice = |drawn: &Drawn, part: Option<&str>| match (drawn.card(), drawn.piece.of) {
        (Some(card), _) => match part {
            None | Some("title") => pressed_twice(&card.data, part.is_some(), locked),
            _ => None,
        },
        (None, "group") if !locked => Some("form"),
        (None, "line") if !locked => {
            let thing = drawn.piece.thing.as_deref();
            thing.is_some_and(&connection).then_some("form")
        }
        _ => None,
    };
    Hit {
        hit: taken.map(|(drawn, Part { part, href })| Taken {
            id: &drawn.piece.id,
            of: drawn.piece.of,
            thing: drawn.piece.thing.as_deref(),
            part,
            href,
            twice: twice(drawn, part),
        }),
        frame: frame.and_then(|piece| piece.thing.as_deref()),
    }
}

fn size_of(piece: &Piece) -> f64 {
    piece.rect.map_or(0.0, |rect| rect.width * rect.height)
}

/// Whether a point is in a box, its edges too.
fn holds(area: &Area, at: Point) -> bool {
    near(area, at, 0.0)
}

/// Whether a point is in a box or no further than `more` out of it, along and down.
fn near(area: &Area, at: Point, more: f64) -> bool {
    at.x >= area.x - more
        && at.x <= area.x + area.width + more
        && at.y >= area.y - more
        && at.y <= area.y + area.height + more
}

/// Which part of a piece is pressed at a point by its ground; none where it lets the press through.
/// `given`: as it is drawn far out.
fn part_at<'p>(drawn: &'p Drawn, given: Option<(&'p Piece, &Far)>, at: Point) -> Option<Part<'p>> {
    let piece = given.map_or(&*drawn.piece, |(piece, _)| piece);
    if !near(&piece.room, at, NEAR) {
        return None;
    }
    if let Some(card) = drawn.card() {
        let opens = match given {
            Some((_, far)) => open_ground(card, &piece.items, far),
            None => open_box(card),
        };
        return part_of_card(card, &piece.items, opens, at);
    }
    let (ground, part) = match piece.of {
        "line" | "message" | "frameLine" => {
            return on_rect(&piece.items, "label", at).then(|| Part::called("label"));
        }
        "constraint" | "stateChange" => (piece.room, Part::default()),
        "group" => {
            let said = said_room(&piece.items, &["title", "type"])?;
            let (more_x, more_y) = NAME_PAD;
            let name = Area {
                x: said.x - more_x,
                y: said.y - more_y,
                width: said.width + 2.0 * more_x,
                height: said.height + 2.0 * more_y,
            };
            (name, Part::called("title"))
        }
        "fragment" => {
            let (beside, height) = OPERATOR;
            let pentagon = Area {
                width: said_room(&piece.items, &["operator"])?.width + beside,
                height,
                ..piece.rect?
            };
            (pentagon, Part::called("operator"))
        }
        _ => return None,
    };
    holds(&ground, at).then_some(part)
}

/// What of a card is pressed: its pin, "Open", a link, its name; itself, and what stands out of it.
fn part_of_card<'p>(
    card: &SceneCard,
    items: &'p [Item],
    opens_at: Area,
    at: Point,
) -> Option<Part<'p>> {
    let pin = card.data.stuck_on.is_some()
        && hypot(at.x - (card.x + card.width / 2.0), at.y - (card.y + 2.0)) <= PIN;
    if pin {
        return Some(Part::called("pin"));
    }
    if opens(&card.data) && holds(&opens_at, at) {
        return Some(Part::called("open"));
    }
    let rect = Area {
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
    };
    if !holds(&rect, at) {
        // Far out its kind stands on its corner.
        let out = ["figure", "badge", "kind"];
        let on_it = out.iter().any(|part| on_rect(items, part, at));
        return on_it.then(Part::default);
    }
    let mut found = Part::default();
    texts_at(items, at, (true, true), &mut |text, by| {
        let link = text.links.iter().flatten().find(|link| {
            let from = by.left + link.x;
            by.in_height && by.in_width && by.x >= from && by.x <= from + link.width
        });
        if let Some(link) = link {
            found = Part {
                part: Some("link"),
                href: Some(&link.href),
            };
        } else if by.in_height && text.part == Some("title") && found.part.is_none() {
            found = Part::called("title");
        }
    });
    Some(found)
}

/// A point as a text has it: how far along, where the text begins, whether it is in its height, and
/// whether what the text is cut to reaches so far along.
struct By {
    x: f64,
    left: f64,
    in_height: bool,
    in_width: bool,
}

/// Every text of these items with the point in its own coordinates. `seen`: whether the groups they
/// are in show what is there, along and down; what is cut off is not pressed.
fn texts_at<'p>(
    items: &'p [Item],
    at: Point,
    seen: (bool, bool),
    each: &mut impl FnMut(&'p Item, By),
) {
    for item in items {
        if let Some(inner) = &item.items {
            let (from, scale) = (item.at.unwrap_or_default(), item.scale.unwrap_or(1.0));
            let own = Point {
                x: (at.x - from.x) / scale,
                y: (at.y - from.y) / scale,
            };
            let seen = item.clip.as_ref().map_or(seen, |clip| {
                let along = own.x >= clip.x && own.x <= clip.x + clip.width;
                let down = own.y >= clip.y && own.y <= clip.y + clip.height;
                (seen.0 && along, seen.1 && down)
            });
            texts_at(inner, own, seen, each);
        } else if item.kind == "text" {
            let room = text_room(item);
            let in_height = seen.1 && at.y >= room.y && at.y <= room.y + room.height;
            each(
                item,
                By {
                    x: at.x,
                    left: room.x,
                    in_height,
                    in_width: seen.0,
                },
            );
        }
    }
}

/// The room a line of text takes, on its baseline as a picture has it.
pub(super) fn text_room(item: &Item) -> Area {
    let (x, width) = (item.x.unwrap_or(0.0), item.width.unwrap_or(0.0));
    let left = match item.anchor {
        Some("end") => x - width,
        Some("middle") => x - width / 2.0,
        _ => x,
    };
    let size = item.font.as_ref().map_or(0.0, |font| font.size);
    Area {
        x: left,
        y: item.y.unwrap_or(0.0) - 1.1 * size,
        width,
        height: 1.5 * size,
    }
}

/// The room the texts of these parts take together.
fn said_room(items: &[Item], parts: &[&str]) -> Option<Area> {
    let mut all: Option<Area> = None;
    for item in items {
        let room = match &item.items {
            Some(inner) => said_room(inner, parts).map(|room| {
                let (from, scale) = (item.at.unwrap_or_default(), item.scale.unwrap_or(1.0));
                Area {
                    x: from.x + room.x * scale,
                    y: from.y + room.y * scale,
                    width: room.width * scale,
                    height: room.height * scale,
                }
            }),
            None => item
                .part
                .filter(|part| item.kind == "text" && parts.contains(part))
                .map(|_| text_room(item)),
        };
        let Some(room) = room else { continue };
        all = Some(match all {
            None => room,
            Some(so_far) => {
                let (x, y) = (so_far.x.min(room.x), so_far.y.min(room.y));
                let right = (so_far.x + so_far.width).max(room.x + room.width);
                let bottom = (so_far.y + so_far.height).max(room.y + room.height);
                Area {
                    x,
                    y,
                    width: right - x,
                    height: bottom - y,
                }
            }
        });
    }
    all
}

/// Whether a point is on a rectangle painted as this part of a piece.
fn on_rect(items: &[Item], part: &str, at: Point) -> bool {
    /// `within`: all of a group that is the part is of it, a badge's.
    fn walk(items: &[Item], part: &str, within: bool, at: Point) -> bool {
        items.iter().any(|item| {
            let of = within || item.part == Some(part);
            match (&item.items, item.x, item.y, item.width, item.height) {
                (Some(inner), ..) => walk(inner, part, of, at),
                (None, Some(x), Some(y), Some(width), Some(height)) => {
                    let area = Area {
                        x,
                        y,
                        width,
                        height,
                    };
                    of && item.kind == "rect" && holds(&area, at)
                }
                _ => false,
            }
        })
    }
    walk(items, part, false, at)
}

/// The nearest line no further off than `reach`, of two as near the one on top.
fn nearest(pieces: &[Drawn], at: Point, reach: f64) -> Option<&Drawn> {
    let mut found: Option<(&Drawn, f64)> = None;
    for drawn in pieces.iter().rev() {
        let Some(path) = drawn.path() else { continue };
        if !near(&drawn.piece.room, at, reach) {
            continue;
        }
        did(1);
        let far = from_path(path, at);
        if far <= reach && found.is_none_or(|(_, least)| far < least) {
            found = Some((drawn, far));
        }
    }
    found.map(|(drawn, _)| drawn)
}

/// How far a point is from a line as it is drawn, its corners round.
fn from_path(path: &str, at: Point) -> f64 {
    let points = flatten(path);
    let pairs = points.first().into_iter().chain(&points).zip(&points);
    pairs
        .map(|(a, b)| {
            let (dx, dy) = (b.x - a.x, b.y - a.y);
            let along = if dx == 0.0 && dy == 0.0 {
                0.0
            } else {
                let along = (at.x - a.x) * dx + (at.y - a.y) * dy;
                (along / (dx * dx + dy * dy)).clamp(0.0, 1.0)
            };
            hypot(at.x - (a.x + along * dx), at.y - (a.y + along * dy))
        })
        .fold(f64::INFINITY, f64::min)
}

/// `pressedTwice`: what a double-click or a double tap on a card does, on its name or elsewhere on it.
fn pressed_twice(data: &CardData, on_name: bool, locked: bool) -> Option<&'static str> {
    let metaclass = uml_metaclass(data);
    let vertex = matches!(metaclass, Some("Pseudostate" | "FinalState"));
    if data.opens && data.parts > 0 && !vertex {
        return Some("open");
    }
    if locked {
        return None;
    }
    if data.linked_from.is_some() {
        return Some("form");
    }
    if on_name {
        return Some("rename");
    }
    let shape = data.shape.as_deref().filter(|shape| !shape.is_empty());
    let sign = sysml_only(data).and_then(|sysml| sysml.get("metaclass")?.as_str());
    let notation = shape.is_none()
        && (drawn_as_classifier(data)
            || drawn_as_object(data)
            || (!is_port(data) && drawn_as_sysml(data))
            || control_node_size(data.uml.as_ref()).is_some()
            || sysml_sign(sign).is_some());
    let in_form =
        shape == Some("table") || notation || constraint_text(data.uml.as_ref()).is_some();
    Some(if in_form { "form" } else { "write" })
}
