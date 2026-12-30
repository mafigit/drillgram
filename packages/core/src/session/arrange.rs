//! `arrange_diagram` (apps/web session/arrange.ts and the `arrange` of session/editor.ts): the cards
//! of the open view, or some of them, laid out by the layout engine linked into the core
//! (`crate::layout`): the frame of the opened box one card among its neighbours, the box around it
//! (J96), groups and lanes kept whole, a SysML part inside its owner (#103), notes and ports along
//! with their cards. As the reference goes about it, step by step: which cards the engine is asked
//! for, in which order, decides where they land.
//!
//! What the engine refuses is said as the reference says it, or left as it is there (`caught`);
//! what it is not asked (`Failed::Beyond`) is not ported, wherever it comes up.

use indexmap::IndexMap;
use serde_json::{Value, json};
use tidy_layout::api::{ArrangeRequest, Connection, LabelSize, RouteRequest};

use super::blocks::{
    Card, Laid, Link, Reach, Side, all, arrange_nested, beside_their_cards, clear_of_cards,
    crosses, greatest, least, place_block,
};
use super::client::{FromClient, wanted};
use super::edit::{texts, visible};
use super::places::{SNAP_GRID, attached, engine_card};
use super::schema::{Schema, ids, object, parse_args};
use super::{Answered, Fault, Opened, Session, refused};
use crate::boxes::{card_size, is_sticky_note};
use crate::frames::{
    GROUP_FRAME_BOTTOM, GROUP_FRAME_SIDE, GROUP_FRAME_TOP, Rect, card_box, cards_within,
};
use crate::js;
use crate::layout::{self, Failed};
use crate::model::{Point, Size, View, ViewGroup, Workspace};
use crate::nesting;
use crate::opened::{
    ENCLOSING_BOTTOM, ENCLOSING_SIDE, ENCLOSING_TOP, FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds,
};
use crate::quick::{HashMap, HashSet};
use crate::scene::frame_lines::{FrameLine, frame_lines_of};
use crate::scene::frames::{Route, Routes, frame_around, frame_ports, framed_of, lines_inside};
use crate::scene::lines::ViewLine;
use crate::sysml;
use crate::text::{Measure, Role};

/// The card the frame of the opened box stands as for the layout engine (`FRAME_CARD`).
pub(super) const FRAME_CARD: &str = "\u{0}frame";
/// The card the boundary around stands as (`ENCLOSURE_CARD`).
pub(super) const ENCLOSURE_CARD: &str = "\u{0}enclosure";
/// The block the lanes of an activity stand in, side by side (J106).
const LANES: &str = "\u{0}lanes";
/// Room around the frame's cards that its own connectors may take.
const FRAME_SLACK: f64 = 20.0;
/// How far a card stands off the frame it was arranged around, beyond that room.
const NEIGHBOUR_GAP: f64 = 60.0;
/// Room beside a label at either end, between a card and the frame.
const LABEL_ROOM: f64 = 12.0;
/// The room kept round a label moved off the cards (routeLabels.ts).
const CLEARANCE: f64 = 4.0;

/// Up to the grid.
fn up(value: f64) -> f64 {
    (value / SNAP_GRID).ceil() * SNAP_GRID
}

/// The block around boxes: the room of a frame at the sides, above and under, and the slack beyond.
fn with_room(boxes: &[Rect], [side, top, bottom]: [f64; 3]) -> Rect {
    let x = least(boxes.iter().map(|b| b.x)) - side - FRAME_SLACK;
    let y = least(boxes.iter().map(|b| b.y)) - top - FRAME_SLACK;
    let right = greatest(boxes.iter().map(|b| b.x + b.width)) + side + FRAME_SLACK;
    let under = greatest(boxes.iter().map(|b| b.y + b.height)) + bottom + FRAME_SLACK;
    Rect {
        x,
        y,
        width: right - x,
        height: under - y,
    }
}

/// A length up to the next half pixel. The engine moves cards by whole pixels: two whose sizes have
/// other fractions can end nearer than the gap it keeps, and it then finds no layout.
fn up_to_half(length: f64) -> f64 {
    (length * 2.0).ceil() / 2.0
}

/// The engine's arrange, asked for cards and the lines between them, in this order: each card as
/// large as the next half pixel, and as large as it was in the answer, where the engine made it no
/// larger.
pub(super) fn engine_arrange(cards: &[Card], links: &[Link], short: bool) -> Laid<Vec<Card>> {
    let asked = ArrangeRequest {
        cards: (cards.iter())
            .map(|c| {
                let (width, height) = (up_to_half(c.at.width), up_to_half(c.at.height));
                engine_card(
                    &c.id,
                    &Rect {
                        width,
                        height,
                        ..c.at
                    },
                )
            })
            .collect(),
        connections: links.iter().map(connection).collect(),
        short_paths: short,
    };
    let answer = layout::arrange(asked)?;
    let were: HashMap<&str, &Rect> = cards.iter().map(|c| (c.id.as_str(), &c.at)).collect();
    let own = |now: f64, was: Option<f64>| was.filter(|was| up_to_half(*was) == now).unwrap_or(now);
    Ok((answer.cards.into_iter())
        .map(|card| {
            let was = were.get(card.id.as_str());
            Card {
                at: Rect {
                    x: card.x,
                    y: card.y,
                    width: own(card.width, was.map(|at| at.width)),
                    height: own(card.height, was.map(|at| at.height)),
                },
                id: card.id,
            }
        })
        .collect())
}

pub(super) fn connection(link: &Link) -> Connection {
    Connection {
        from: link.from.clone(),
        to: link.to.clone(),
        label: link.label.map(|size| LabelSize {
            width: size.width,
            height: size.height,
        }),
    }
}

/// What the reference catches of the engine and says on the console alone.
fn caught<T>(laid: Laid<Option<T>>) -> Laid<Option<T>> {
    match laid {
        Err(Failed::Said(_)) => Ok(None),
        other => other,
    }
}

/// What arranging the open view works from (`ArrangeContext`).
pub(super) struct Arranging<'a> {
    pub(super) ws: &'a Workspace,
    pub(super) view: &'a View,
    pub(super) lines: Vec<ViewLine>,
    pub(super) frame_lines: Vec<FrameLine>,
    /// The frame of the opened box as drawn.
    pub(super) boundary: Option<Rect>,
    /// The cards the box around the opened one holds (J96).
    pub(super) enclosure: Option<HashSet<String>>,
    /// Where that box is drawn.
    pub(super) enclosure_rect: Option<Rect>,
    pub(super) label_size: &'a dyn Fn(&str) -> Size,
    pub(super) short: bool,
}

impl Arranging<'_> {
    pub(super) fn is_inside(&self, id: &str) -> bool {
        holds(self.ws, self.view, id)
    }

    /// The size of a line's label, where it says anything.
    pub(super) fn label(&self, label: Option<&str>) -> Option<Size> {
        label.filter(|label| !label.is_empty()).map(self.label_size)
    }

    /// `aroundTheFrame`: the connections around the frame, the frame one card.
    pub(super) fn around_the_frame(&self) -> Vec<Link> {
        let end = |id: &str| {
            if self.is_inside(id) {
                FRAME_CARD.to_string()
            } else {
                id.to_string()
            }
        };
        let own = self.lines.iter().map(|line| Link {
            from: end(&line.from),
            to: end(&line.to),
            label: self.label(line.label.as_deref()),
        });
        let frame = self.frame_lines.iter().map(|line| {
            let (other, frame) = (line.other.clone(), FRAME_CARD.to_string());
            let (from, to) = if line.inwards {
                (other, frame)
            } else {
                (frame, other)
            };
            Link {
                from,
                to,
                label: self.label(Some(&line.label)),
            }
        });
        own.chain(frame)
            .filter(|link| link.from != link.to)
            .collect()
    }

    /// `linesInsideAt`: the lines and labels between the frame's cards, routed for the places the
    /// cards are arranged to.
    fn lines_inside_at(&self, cards: &[Card]) -> Laid<Vec<Rect>> {
        if cards.len() < 2 {
            return Ok(Vec::new());
        }
        let ids: HashSet<&str> = cards.iter().map(|card| card.id.as_str()).collect();
        let is_inside = |id: &str| ids.contains(id);
        let among: Vec<&ViewLine> = (self.lines.iter())
            .filter(|line| is_inside(&line.from) && is_inside(&line.to))
            .collect();
        if among.is_empty() {
            return Ok(Vec::new());
        }
        let links = among.iter().map(|line| Link {
            from: line.from.clone(),
            to: line.to.clone(),
            label: self.label(line.label.as_deref()),
        });
        let routed = caught(
            route_with_clear_labels(cards, &links.collect::<Vec<_>>(), |_| vec![]).map(Some),
        )?;
        let Some(routed) = routed else {
            return Ok(Vec::new());
        };
        let ids = among.iter().map(|line| line.id.clone());
        let routes: Routes = ids.zip(routed).collect();
        Ok(lines_inside(
            &self.lines,
            &is_inside,
            &routes,
            self.label_size,
        ))
    }

    /// `arrangeAroundFrame`: the cards outside the frame laid out around it, the frame being one card
    /// around the cards inside, which are already arranged and move along with it. None where the
    /// engine finds no layout: the cards outside then stay.
    fn around_frame(&self, inside: &[Card], outside: &[Card]) -> Laid<Option<Vec<Card>>> {
        // The frame is drawn around the lines and labels between its cards too.
        let frame = if inside.is_empty() {
            match self.boundary {
                None => return Ok(None),
                Some(around) => with_room(&[around], [0.0; 3]),
            }
        } else {
            let mut drawn: Vec<Rect> = inside.iter().map(|card| card.at).collect();
            drawn.extend(self.lines_inside_at(inside)?);
            with_room(&drawn, [FRAME_SIDE, FRAME_TOP, FRAME_BOTTOM])
        };
        let to_frame = self.around_the_frame();
        let Some((placed, around)) =
            caught(self.among(FRAME_CARD, frame, outside, &to_frame).map(Some))?
        else {
            return Ok(None);
        };
        let by = Point {
            x: placed.x - frame.x,
            y: placed.y - frame.y,
        };
        // A frame that holds nothing is drawn where its first card will stand: its neighbours come
        // to it instead, in whole steps of the grid.
        if inside.is_empty() {
            let back = |value: f64| -(js::round(value / SNAP_GRID) * SNAP_GRID);
            let back = Point {
                x: back(by.x),
                y: back(by.y),
            };
            return Ok(Some(around.iter().map(|card| card.by(back)).collect()));
        }
        let moved: Vec<Card> = inside.iter().map(|card| card.by(by)).collect();
        // The engine laid the frame out as one card: each neighbour goes to the side nearest to the
        // cards it connects to, with room for the longest label of its lines into the frame (J42).
        let off_frame = |id: &str, side: Side| {
            let room = to_frame
                .iter()
                .filter(|link| {
                    (link.from == id && link.to == FRAME_CARD)
                        || (link.to == id && link.from == FRAME_CARD)
                })
                .map(|link| {
                    link.label.map_or(0.0, |label| {
                        let along = match side {
                            Side::Left | Side::Right => label.width,
                            Side::Top | Side::Bottom => label.height,
                        };
                        along + 2.0 * LABEL_ROOM - FRAME_SLACK
                    })
                });
            room.fold(NEIGHBOUR_GAP, f64::max)
        };
        let lines: Vec<(&str, &str)> = (self.lines.iter())
            .map(|line| (line.from.as_str(), line.to.as_str()))
            .collect();
        let beside = beside_their_cards(placed, &moved, &around, &lines, NEIGHBOUR_GAP, off_frame);
        Ok(Some([moved, beside.unwrap_or(around)].concat()))
    }

    /// Cards laid out around a block that stands as one card, last among them: where the block
    /// lands, and the cards.
    fn among(
        &self,
        id: &str,
        block: Rect,
        cards: &[Card],
        links: &[Link],
    ) -> Laid<(Rect, Vec<Card>)> {
        let mut laid = cards.to_vec();
        laid.push(Card {
            id: id.to_string(),
            at: block,
        });
        let here: HashSet<&str> = laid.iter().map(|card| card.id.as_str()).collect();
        let links: Vec<Link> = (links.iter())
            .filter(|link| here.contains(link.from.as_str()) && here.contains(link.to.as_str()))
            .cloned()
            .collect();
        let mut answer = engine_arrange(&laid, &links, self.short)?;
        let placed = answer.pop().expect("every card, in the order asked");
        Ok((placed.at, answer))
    }

    /// `arrangeAroundEnclosure`: the cards outside the frame laid out around it, with the boundary of
    /// the box around (J96) kept whole: first the frame among the cards that boundary holds, then
    /// that boundary, one card of its own, among the rest.
    fn around_enclosure(&self, inside: &[Card], outside: &[Card]) -> Laid<Option<Vec<Card>>> {
        let Some(members) = &self.enclosure else {
            return self.around_frame(inside, outside);
        };
        let (siblings, others): (Vec<Card>, Vec<Card>) =
            (outside.iter().cloned()).partition(|card| members.contains(&card.id));
        let first = if siblings.is_empty() {
            Some(inside.to_vec())
        } else {
            self.around_frame(inside, &siblings)?
        };
        let first = match first {
            Some(first) if !others.is_empty() => first,
            first => return Ok(first),
        };
        // The block: the frame as it will be drawn and the cards held, with the boundary's room
        // around them, up to the grid.
        let ids: HashSet<&str> = inside.iter().map(|card| card.id.as_str()).collect();
        let (own, held): (Vec<Card>, Vec<Card>) =
            (first.iter().cloned()).partition(|card| ids.contains(card.id.as_str()));
        let frame = if own.is_empty() {
            self.boundary
        } else {
            let cards: Vec<Rect> = own.iter().map(|card| card.at).collect();
            Some(frame_around(&cards, &self.lines_inside_at(&own)?))
        };
        let Some(frame) = frame else {
            return Ok(None);
        };
        let boxes: Vec<Rect> = (std::iter::once(frame))
            .chain(held.iter().map(|card| card.at))
            .collect();
        let room = [ENCLOSING_SIDE, ENCLOSING_TOP, ENCLOSING_BOTTOM].map(up);
        let block = with_room(&boxes, room);
        let end = |id: String| {
            if id == FRAME_CARD || members.contains(&id) {
                ENCLOSURE_CARD.to_string()
            } else {
                id
            }
        };
        let links: Vec<Link> = (self.around_the_frame().into_iter())
            .map(|link| Link {
                from: end(link.from),
                to: end(link.to),
                label: link.label,
            })
            .filter(|link| link.from != link.to)
            .collect();
        let laid = self.among(ENCLOSURE_CARD, block, &others, &links);
        let Some((placed, around)) = caught(laid.map(Some))? else {
            return Ok(None);
        };
        // The block's cards on the grid with it.
        let by = super::places::on_the_grid(Point {
            x: placed.x - block.x,
            y: placed.y - block.y,
        });
        let first = first.iter().map(|card| card.by(by));
        Ok(Some(first.chain(around).collect()))
    }

    /// `reachOfPorts`: how far the ports on a card's border reach out of it on each side (J109), and
    /// their names where those stand outside it.
    fn reach_of_ports(&self, id: &str) -> Reach {
        let view = self.view;
        let mut reach = Reach::default();
        let Some(at) = view.positions.get(id) else {
            return reach;
        };
        let size = card_size(view, id);
        for (port, on) in view.attached.iter().flatten() {
            if on != id || !view.positions.contains_key(port) {
                continue;
            }
            // A note stuck on the card may lie over anything, the container's border too.
            let object = self.ws.model.object(port);
            let Some(object) = object.filter(|one| crate::uml::is_port(Some(one))) else {
                continue;
            };
            let own = card_box(view, port);
            let named = sysml::port_name_outside(object).then(|| {
                let title = sysml::title(&object.name, object.sysml.as_ref());
                sysml::outside_name_box(card_box(view, id), own, &title)
            });
            for one in [Some(own), named].into_iter().flatten() {
                reach.left = reach.left.max(at.x - one.x);
                reach.top = reach.top.max(at.y - one.y);
                reach.right = reach.right.max(one.x + one.width - at.x - size.width);
                reach.bottom = reach.bottom.max(one.y + one.height - at.y - size.height);
            }
        }
        reach
    }
}

/// `routeWithClearLabels`: the routes of the lines around cards, each with a place for its label; a
/// label the router had to put on a card beside one piece of its line instead. `keep_off`: what else the
/// label of a link (by its place) may not lie on, though lines cross it: the line of a frame (J42).
pub(crate) fn route_with_clear_labels(
    cards: &[Card],
    links: &[Link],
    keep_off: impl Fn(usize) -> Vec<Rect>,
) -> Laid<Vec<Route>> {
    let answer = layout::route(RouteRequest {
        cards: cards.iter().map(|c| engine_card(&c.id, &c.at)).collect(),
        connections: links.iter().map(connection).collect(),
    })?;
    let point = |p: &tidy_layout::api::Position| Point { x: p.x, y: p.y };
    let mut routes: Vec<Route> = (answer.routes.iter())
        .zip(&answer.labels)
        .map(|(route, label)| Route {
            route: route.iter().map(point).collect(),
            label_at: label.as_ref().map(point),
        })
        .collect();
    let mut labels: Vec<Option<Rect>> = (routes.iter())
        .zip(links)
        .map(|(route, link)| {
            let (at, size) = (route.label_at?, link.label?);
            Some(Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            })
        })
        .collect();
    let covers = |i: usize, label: &Rect| {
        cards.iter().any(|card| crosses(label, &card.at))
            || keep_off(i).iter().any(|other| crosses(label, other))
    };
    let covered: Vec<usize> = (0..labels.len())
        .filter(|i| labels[*i].as_ref().is_some_and(|label| covers(*i, label)))
        .collect();
    if covered.is_empty() {
        return Ok(routes);
    }
    let pieces: Vec<Rect> = (routes.iter())
        .flat_map(|route| route.route.windows(2))
        .map(|ends| Rect {
            x: ends[0].x.min(ends[1].x),
            y: ends[0].y.min(ends[1].y),
            width: (ends[0].x - ends[1].x).abs(),
            height: (ends[0].y - ends[1].y).abs(),
        })
        .collect();
    for i in covered {
        let label = labels[i].expect("a label that covers a card");
        let others = labels.iter().enumerate().filter(|(j, _)| *j != i);
        let obstacles: Vec<Rect> = (cards.iter().map(|card| card.at))
            .chain(pieces.iter().copied())
            .chain(others.filter_map(|(_, other)| *other))
            .chain(keep_off(i))
            .collect();
        if let Some(corner) = clear_corner(&routes[i].route, label.size(), &obstacles) {
            routes[i].label_at = Some(corner);
            labels[i] = Some(Rect {
                x: corner.x,
                y: corner.y,
                ..label
            });
        }
    }
    Ok(routes)
}

/// `clearPlaces(route, size, obstacles)[0]`: the place for a label beside one piece of its line, the
/// closest to it: over the middle of the piece or at either end of it, on either side.
fn clear_corner(route: &[Point], size: Size, obstacles: &[Rect]) -> Option<Point> {
    let mut best: Option<(f64, Point)> = None;
    for ends in route.windows(2) {
        let upright = ends[0].x == ends[1].x;
        // Along the piece and across it, whichever way it runs.
        let turn = |x: f64, y: f64| if upright { (y, x) } else { (x, y) };
        let (from, line) = turn(ends[0].x, ends[0].y);
        let (to, _) = turn(ends[1].x, ends[1].y);
        let (length, depth) = turn(size.width, size.height);
        let (low, high) = (from.min(to), from.max(to));
        let middle = (low + high - length) / 2.0;
        // Off the ends far enough that a card the piece starts or ends at is not in the way.
        let room = high - low - length - 4.0 * CLEARANCE;
        let mut starts = vec![middle];
        if room > 0.0 {
            starts.extend([low + 2.0 * CLEARANCE, high - 2.0 * CLEARANCE - length]);
        }
        let half = depth / 2.0;
        for start in starts {
            let blocking: Vec<(f64, f64)> = (obstacles.iter())
                .filter_map(|b| {
                    let (along, across) = turn(b.x, b.y);
                    let (long, deep) = turn(b.width, b.height);
                    (along - CLEARANCE < start + length && along + long + CLEARANCE > start)
                        .then_some((across, deep))
                })
                .collect();
            for direction in [-1.0, 1.0] {
                // Each interval is a range of distances from the line where the label would hit a box.
                let mut blocked: Vec<(f64, f64)> = (blocking.iter())
                    .map(|(across, deep)| {
                        let near = direction * (across - line);
                        let far = direction * (across + deep - line);
                        (
                            near.min(far) - half - CLEARANCE,
                            near.max(far) + half + CLEARANCE,
                        )
                    })
                    .collect();
                crate::js::sort_by(&mut blocked, |a, b| {
                    a.0.partial_cmp(&b.0).expect("no place is NaN")
                });
                let mut distance = half + CLEARANCE;
                for (near, far) in blocked {
                    if distance <= near {
                        break;
                    }
                    distance = distance.max(far);
                }
                let side = line + direction * distance - half;
                let gap = (distance - half).max(0.0);
                // The closest; of two as close, the one found first.
                if best.is_none_or(|(least, _)| gap < least) {
                    let (x, y) = turn(start, side);
                    best = Some((gap, Point { x, y }));
                }
            }
        }
    }
    best.map(|(_, corner)| corner)
}

/// A frame as one block: its box, and its cards where they stand in it.
struct Block {
    at: Card,
    inside: Vec<Card>,
}

/// `arrangeWithGroups`: cards arranged with the frames around some of them kept whole: each frame's
/// cards laid out among themselves first, then every frame one card among the others.
struct Grouped<'a> {
    cards: &'a [Card],
    links: &'a [Link],
    groups: &'a [ViewGroup],
    /// The frames all of whose cards are arranged.
    whole: Vec<&'a ViewGroup>,
    short: bool,
}

fn block_id(group: &ViewGroup) -> String {
    format!("\u{0}group {}", group.id)
}

fn with_groups(
    cards: &[Card],
    links: &[Link],
    groups: &[ViewGroup],
    short: bool,
) -> Laid<Vec<Card>> {
    let asked: HashSet<&str> = cards.iter().map(|card| card.id.as_str()).collect();
    let whole: Vec<&ViewGroup> = (groups.iter())
        .filter(|group| {
            let all = cards_within(groups, &group.id);
            !all.is_empty() && all.iter().all(|id| asked.contains(id.as_str()))
        })
        .collect();
    if whole.is_empty() {
        return engine_arrange(cards, links, short);
    }
    // A card of a frame that is not whole is arranged as any other.
    let loose: Vec<Card> = (cards.iter())
        .filter(|card| !whole.iter().any(|group| group.members.contains(&card.id)))
        .cloned()
        .collect();
    let is_whole = |id: &str| whole.iter().any(|group| group.id == id);
    let outermost: Vec<&ViewGroup> = (whole.iter().copied())
        .filter(|group| !group.parent.as_deref().is_some_and(is_whole))
        .collect();
    let grouped = Grouped {
        cards,
        links,
        groups,
        whole,
        short,
    };
    Ok(grouped.lay(loose, &outermost)?.0)
}

impl Grouped<'_> {
    /// Cards and frames laid out side by side, each frame a block that brings its cards along: the
    /// cards where they land, and what was laid out (the cards and the frames' blocks).
    fn lay(&self, own: Vec<Card>, frames: &[&ViewGroup]) -> Laid<(Vec<Card>, Vec<Card>)> {
        let framed = all(frames.iter().map(|group| self.block(group)))?;
        // The partitions of a UML activity (J106): each lane was laid out on its own, as any frame;
        // the lanes then stand side by side in their order, as one block.
        let is_lane = |group: &ViewGroup| group.style.as_deref() == Some("umlPartition");
        let packing = frames.iter().filter(|group| is_lane(group)).count() > 1;
        let mut holder: HashMap<String, String> = HashMap::default();
        let (mut blocks, mut lanes) = (Vec::new(), Vec::new());
        for (group, block) in frames.iter().zip(framed) {
            let packed = packing && is_lane(group);
            let id = if packed {
                LANES.to_string()
            } else {
                block_id(group)
            };
            let cards = cards_within(self.groups, &group.id);
            holder.extend(cards.into_iter().map(|card| (card, id.clone())));
            if packed { &mut lanes } else { &mut blocks }.push(block);
        }
        if packing {
            blocks.push(lane_block(lanes));
        }
        let here = |id: &str| holder.contains_key(id) || own.iter().any(|card| card.id == id);
        let end = |id: &String| holder.get(id).unwrap_or(id).clone();
        let between: Vec<Link> = (self.links.iter())
            .filter(|link| here(&link.from) && here(&link.to))
            .map(|link| Link {
                from: end(&link.from),
                to: end(&link.to),
                label: link.label,
            })
            .filter(|link| link.from != link.to)
            .collect();
        let mut items = own;
        items.extend(blocks.iter().map(|block| block.at.clone()));
        let placed = if items.len() > 1 {
            engine_arrange(&items, &between, self.short)?
        } else {
            items
        };
        let mut cards = Vec::new();
        for item in &placed {
            match blocks.iter().find(|block| block.at.id == item.id) {
                // Where the block lands, and where the card stands in it.
                Some(block) => cards.extend(block.inside.iter().map(|card| card.by(item.at.at()))),
                None => cards.push(item.clone()),
            }
        }
        Ok((cards, placed))
    }

    /// A frame as one block: its cards and the frames in it laid out, the frame's room around them.
    fn block(&self, group: &ViewGroup) -> Laid<Block> {
        let own = self
            .cards
            .iter()
            .filter(|card| group.members.contains(&card.id));
        let frames: Vec<&ViewGroup> = (self.whole.iter().copied())
            .filter(|one| one.parent.as_ref() == Some(&group.id))
            .collect();
        let (laid, items) = self.lay(own.cloned().collect(), &frames)?;
        let items: Vec<Rect> = items.iter().map(|item| item.at).collect();
        // The frame's own room, up to the grid, so its cards stay on it.
        let around = Rect::around(
            &items,
            up(GROUP_FRAME_SIDE),
            up(GROUP_FRAME_TOP),
            up(GROUP_FRAME_BOTTOM),
        );
        let corner = Point {
            x: -around.x,
            y: -around.y,
        };
        Ok(Block {
            at: Card {
                id: block_id(group),
                at: around,
            },
            inside: laid.iter().map(|card| card.by(corner)).collect(),
        })
    }
}

/// Lanes side by side, left to right in their order (lanes.ts `packLanes`): one block, its cards
/// where their lanes put them.
fn lane_block(lanes: Vec<Block>) -> Block {
    let mut x = 0.0;
    let (mut inside, mut height) = (Vec::new(), f64::NEG_INFINITY);
    for lane in &lanes {
        inside.extend(lane.inside.iter().map(|card| card.by(Point { x, y: 0.0 })));
        height = height.max(lane.at.at.height);
        x += lane.at.at.width;
    }
    Block {
        at: Card {
            id: LANES.to_string(),
            at: Rect {
                x: 0.0,
                y: 0.0,
                width: x,
                height,
            },
        },
        inside,
    }
}

/// `arrangedView`: the change that arranges the open view, every card or `selection`; none where
/// there is no free place for them.
fn arranged_view(
    ctx: &Arranging,
    opened: &Opened,
    selection: Option<&[String]>,
) -> Laid<Option<Value>> {
    let (ws, view) = (ctx.ws, ctx.view);
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    let is_attached = |id: &str| attached(opened, &on_frame, id);
    let is_note = |id: &str| is_sticky_note(crate::boxes::object(ws, id));
    // Sticky notes (J69) are no part of the layout: they are made clear of the cards after it. A
    // port stuck on its box (J109) goes along with it as a stuck note does.
    let rides = |id: &str| is_note(id) || is_attached(id);
    let every = view.positions.iter().map(|(id, at)| {
        let size = card_size(view, id);
        Card {
            id: id.clone(),
            at: Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            },
        }
    });
    let (notes, cards): (Vec<Card>, Vec<Card>) = every.partition(|card| rides(&card.id));
    // On a diagram with a frame, the cards inside it: its neighbours stay around it.
    let framed = framed_of(ws, view).is_some();
    let chosen: HashSet<&str> = match selection {
        Some(ids) => (ids.iter().map(String::as_str))
            .filter(|id| !rides(id))
            .collect(),
        None => (cards.iter().map(|card| card.id.as_str()))
            .filter(|id| !framed || ctx.is_inside(id))
            .collect(),
    };
    // A connection of a port is laid out as one of its box.
    let end = |id: &String| {
        let on = view.attached.as_ref().and_then(|a| a.get(id));
        on.filter(|_| !is_note(id)).unwrap_or(id).clone()
    };
    let (laying, staying): (Vec<Card>, Vec<Card>) =
        (cards.iter().cloned()).partition(|card| chosen.contains(card.id.as_str()));
    let links: Vec<Link> = (ctx.lines.iter())
        .map(|line| (end(&line.from), end(&line.to), line))
        .filter(|(from, to, _)| {
            chosen.contains(from.as_str()) && chosen.contains(to.as_str()) && from != to
        })
        .map(|(from, to, line)| Link {
            from,
            to,
            label: ctx.label(line.label.as_deref()),
        })
        .collect();
    let groups = view.groups();
    // A part inside its owner's card (SysML's interconnection view) is laid out inside it (#103).
    let laid = arrange_nested(
        &laying,
        &links,
        &nesting::nested_cards(ws, view),
        &|cards, links| with_groups(&cards, &links, groups, ctx.short),
        &|id| ctx.reach_of_ports(id),
        &|id| nesting::title_width(ws.model.object(id)),
    )?;
    // With a frame, the whole diagram: then the frame, a card of its own, among its neighbours.
    let around = if framed && selection.is_none() && !staying.is_empty() {
        ctx.around_enclosure(&laid, &staying)?
    } else {
        None
    };
    let staying_at: Vec<Rect> = staying.iter().map(|card| card.at).collect();
    let others: &[Rect] = if around.is_some() { &[] } else { &staying_at };
    let cards = around.unwrap_or(laid);
    let block: Vec<Rect> = cards.iter().map(|card| card.at).collect();
    let Some(by) = place_block(&block, others) else {
        return Ok(None);
    };
    let moved: IndexMap<String, Card> = (cards.iter())
        .map(|card| (card.id.clone(), card.by(by)))
        .collect();
    // A note stuck on a card goes the same way, on anything; a loose note is made clear of the
    // cards and the loose notes, nothing else.
    let along = notes.iter().filter_map(|note| {
        let on = view.attached.as_ref()?.get(&note.id)?;
        let (to, was) = (moved.get(on)?.at, view.positions.get(on)?);
        Some(Card {
            id: note.id.clone(),
            at: Rect {
                x: note.at.x + to.x - was.x,
                y: note.at.y + to.y - was.y,
                ..note.at
            },
        })
    });
    let loose: Vec<Card> = (notes.iter())
        .filter(|note| !is_attached(&note.id))
        .cloned()
        .collect();
    let taken = moved
        .values()
        .map(|card| card.at)
        .chain(staying_at.iter().copied());
    let notes_now: Vec<Card> = along
        .chain(clear_of_cards(taken.collect(), &loose))
        .filter(|note| view.positions[&note.id] != note.at.at())
        .collect();
    let places: Vec<Value> = (moved.values().chain(&notes_now))
        .map(|Card { id, at }| {
            // Never a negative zero, which JSON has none of.
            let to = json!({ "x": at.x + 0.0, "y": at.y + 0.0 });
            let size = json!({ "width": at.width, "height": at.height });
            json!({ "object": id, "to": to, "size": size })
        })
        .collect();
    Ok(Some(
        json!({ "type": "viewArranged", "view": view.id, "cards": places }),
    ))
}

/// `arrangeProblem`: why the open view cannot be arranged; none when it can.
fn problem(view: &View) -> Option<&'static str> {
    if crate::flow_lines::flow_style(Some(view)) == Some("sequence") {
        return Some(
            "A flow drawn as a sequence lays itself out: set_flow_style collaboration to arrange its cards.",
        );
    }
    match crate::overview::interaction_notation(view) {
        Some("umlSequence") => Some(
            "A sequence diagram lays itself out: its lifelines stand in their order, its messages in theirs.",
        ),
        Some("umlTiming") => Some(
            "A timing diagram lays itself out: its lifelines are bands in their order, along its time axis.",
        ),
        _ => (view.positions.len() < 2)
            .then_some("Arrange needs a diagram with cards and an idle layout engine."),
    }
}

/// `arrange_diagram`: the open view or a selection of its boxes arranged, in short lines where the
/// argument asks for them or, without it, where the user chose so in the editor.
pub(crate) fn arrange_diagram(
    session: &mut Session,
    args: Option<&Value>,
    at: &str,
    client: &FromClient,
    measure: &Measure,
) -> Answered {
    let schema = object(vec![
        ("box_ids", ids().optional()),
        ("short_paths", Schema::Bool.optional()),
    ]);
    let args = parse_args("arrange_diagram", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let chosen = args.get("box_ids").map(|_| texts(&args, "box_ids"));
    for id in chosen.iter().flatten() {
        visible(view, id)?;
    }
    if chosen.as_ref().is_some_and(|ids| ids.len() < 2) {
        return refused("Choose at least two boxes to arrange a selection.");
    }
    if let Some(problem) = problem(view) {
        return refused(problem);
    }
    let short = match args.get("short_paths").and_then(Value::as_bool) {
        Some(short) => short,
        None => wanted(client.short_paths, json!({ "want": "shortPaths" }))?,
    };
    let label_size = |text: &str| crate::scene::label_box(measure.width(Role::Label, text));
    let ctx = super::read::with_scene_input(session, &opened, measure, |input| {
        let parts = crate::scene::view_parts_of(ws, &opened.view_id, input)?;
        let named: Vec<(&str, &str)> = (parts.cards.iter())
            .map(|card| (card.id.as_str(), card.data.name.as_str()))
            .collect();
        Ok::<_, Fault>(Arranging {
            ws,
            view,
            frame_lines: frame_lines_of(ws, view, &named, &parts.lines),
            lines: parts.lines,
            boundary: parts.frame.map(|frame| frame.rect()),
            enclosure_rect: parts.enclosure.as_ref().map(|one| one.rect),
            enclosure: parts.enclosure.map(|one| one.members.into_iter().collect()),
            label_size: &label_size,
            short,
        })
    })?;
    // Every label's width first: the engine takes its time, and is asked once.
    let framed = ctx.frame_lines.iter().map(|line| line.label.as_str());
    let labels = ctx.lines.iter().filter_map(|line| line.label.as_deref());
    for label in labels.chain(framed).filter(|label| !label.is_empty()) {
        measure.width(Role::Label, label);
    }
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    let event = arranged_view(&ctx, &opened, chosen.as_deref()).map_err(|why| match why {
        Failed::Said(words) => Fault::Refused(words),
        Failed::Beyond(why) => Fault::Unported(why),
    })?;
    let Some(event) = event else {
        return refused("Arrange found no free place for the cards.");
    };
    session.commit(&event, at)?;
    Ok(json!({ "view_id": opened.view_id }))
}

#[cfg(test)]
mod tests {
    use super::super::blocks::tests::{Four, cards, links, read, recorded, rect};
    use super::*;

    #[test]
    fn a_label_finds_the_place_beside_its_line_that_the_reference_finds() {
        for case in recorded("labels") {
            let route: Vec<(f64, f64)> = read(&case, "route");
            let route: Vec<Point> = route.into_iter().map(|(x, y)| Point { x, y }).collect();
            let (width, height) = read(&case, "size");
            let others: Vec<Four> = read(&case, "others");
            let others: Vec<Rect> = others.into_iter().map(rect).collect();
            let said = clear_corner(&route, Size { width, height }, &others);
            let expected: Option<(f64, f64)> = read(&case, "said");
            assert_eq!(said.map(|at| (at.x, at.y)), expected, "{case}");
        }
    }

    #[test]
    fn cards_whose_sizes_are_parts_of_a_pixel_are_arranged_each_as_large_as_it_was() {
        let sizes = [(222.4287, 138.7948), (221.1071, 158.2251), (230.5, 149.0)];
        let asked: Vec<Card> = (sizes.iter().enumerate())
            .map(|(at, (width, height))| Card {
                id: format!("card{at}"),
                at: Rect {
                    x: at as f64 * 90.0,
                    y: at as f64 * 170.0,
                    width: *width,
                    height: *height,
                },
            })
            .collect();
        let laid = engine_arrange(&asked, &[], false).expect("arranged");
        let are: Vec<(f64, f64)> = laid.iter().map(|c| (c.at.width, c.at.height)).collect();
        assert_eq!(are, sizes);
    }

    #[test]
    fn what_the_engine_refuses_around_a_frame_leaves_the_cards_there_and_what_it_is_not_asked_does_not()
     {
        let said = Failed::Said("no seed keeps every two cards 20 apart".into());
        assert!(matches!(caught::<Card>(Err(said)), Ok(None)));
        let beyond = Failed::Beyond("101 cards".into());
        assert!(matches!(
            caught::<Card>(Err(beyond)),
            Err(Failed::Beyond(_))
        ));
        assert!(matches!(caught(Ok(Some(1))), Ok(Some(1))));
    }

    #[test]
    fn labels_the_engine_puts_on_cards_are_moved_one_after_the_other() {
        for case in recorded("routes") {
            let routes = route_with_clear_labels(&cards(&case, "cards"), &links(&case), |_| vec![]);
            let said: Vec<Option<(f64, f64)>> = (routes.expect("routed").iter())
                .map(|route| route.label_at.map(|at| (at.x, at.y)))
                .collect();
            let expected: Vec<Option<(f64, f64)>> = read(&case, "said");
            assert_eq!(said, expected, "{case}");
        }
    }
}
