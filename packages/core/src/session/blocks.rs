//! Cards moved as blocks (#119): the free place nearest to a wanted one, ring by ring over the grid
//! (apps/web components/canvas/blockPlace.ts), sticky notes made clear of the cards (notes.ts,
//! `clearOfCards`), the neighbours of a frame beside the cards they connect to (besideFrame.ts), and
//! a container's parts laid out inside it (lib/arrangeNested.ts). Every number as the reference
//! computes it, in the same order.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;

use super::places::SNAP_GRID;
use crate::boxes::{CARD, CARD_GAP};
use crate::clearance::{KeptClear, Sides, all_clear};
use crate::frames::Rect;
use crate::js;
use crate::layout::Failed;
use crate::model::{Point, Record, Size};
use crate::nesting;
use crate::scene::geometry::centre_of;

/// A card laid out, or what stands for several.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Card {
    pub id: String,
    pub at: Rect,
}

impl Card {
    /// Moved by so much.
    pub(crate) fn by(&self, by: Point) -> Card {
        Card {
            id: self.id.clone(),
            at: Rect {
                x: self.at.x + by.x,
                y: self.at.y + by.y,
                ..self.at
            },
        }
    }
}

/// A line between two cards laid out, with the size of its label.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Link {
    pub from: String,
    pub to: String,
    pub label: Option<Size>,
}

/// What the layout engine answers, or why it does not.
pub(crate) type Laid<T> = Result<T, Failed>;
/// The layout engine: the cards where it puts them.
pub(crate) type Arranger<'a> = &'a dyn Fn(Vec<Card>, Vec<Link>) -> Laid<Vec<Card>>;

pub(crate) fn least(values: impl Iterator<Item = f64>) -> f64 {
    values.fold(f64::INFINITY, f64::min)
}

pub(crate) fn greatest(values: impl Iterator<Item = f64>) -> f64 {
    values.fold(f64::NEG_INFINITY, f64::max)
}

/// `Promise.all` of what is laid out side by side. The first to fail speaks in the reference: which
/// one that is hangs on how deep each stands, so where two fail in different words it is not said.
pub(crate) fn all<T>(sides: impl Iterator<Item = Laid<T>>) -> Laid<Vec<T>> {
    let (mut done, mut failed) = (Vec::new(), Vec::new());
    for side in sides {
        match side {
            Ok(one) => done.push(one),
            Err(why @ Failed::Beyond(_)) => return Err(why),
            Err(why) => failed.push(why),
        }
    }
    let first = failed.first().cloned();
    match first {
        None => Ok(done),
        Some(first) if failed.iter().all(|one| *one == first) => Err(first),
        Some(_) => Err(Failed::Beyond(
            "frames laid out side by side that the layout engine refuses in different words".into(),
        )),
    }
}

/// The steps of one ring of the grid, the nearest first (blockPlace.ts, both searches).
fn ring_steps(ring: i64) -> Vec<(i64, i64)> {
    let mut steps: Vec<(i64, i64)> = Vec::new();
    for i in -ring..=ring {
        steps.extend([(i, -ring), (i, ring)]);
        if i.abs() < ring {
            steps.extend([(-ring, i), (ring, i)]);
        }
    }
    let far = |(x, y): &(i64, i64)| (x * x + y * y, *y, *x);
    js::sort_by(&mut steps, |a, b| far(a).cmp(&far(b)));
    steps
}

/// How many rings are looked at.
const REACH: i64 = 200;

/// Whether a box at a place keeps `CARD_GAP` to another (`apart`, `fits`).
fn apart(at: Point, size: Size, other: &Rect) -> bool {
    at.x >= other.x + other.width + CARD_GAP
        || at.x + size.width + CARD_GAP <= other.x
        || at.y >= other.y + other.height + CARD_GAP
        || at.y + size.height + CARD_GAP <= other.y
}

/// `placeBlock`: how far to move cards, all by the same, so that each keeps the gap to every other:
/// the nearest place of the first ring of the grid that has one.
pub(crate) fn place_block(block: &[Rect], others: &[Rect]) -> Option<Point> {
    let free = |by: &Point| {
        block.iter().all(|card| {
            let at = Point {
                x: card.x + by.x,
                y: card.y + by.y,
            };
            others.iter().all(|other| apart(at, card.size(), other))
        })
    };
    (0..=REACH).find_map(|ring| {
        let steps = ring_steps(ring).into_iter().map(|(x, y)| Point {
            x: x as f64 * SNAP_GRID,
            y: y as f64 * SNAP_GRID,
        });
        steps.into_iter().find(free)
    })
}

/// `nearestPlace`: the place of the grid nearest to a wanted one that fits, within `reach` rings.
pub(super) fn nearest_place(
    wanted: Point,
    reach: i64,
    fits: impl Fn(&Point) -> bool,
) -> Option<Point> {
    let origin = super::places::on_the_grid(wanted);
    (0..=reach).find_map(|ring| {
        let steps = ring_steps(ring).into_iter().map(|(x, y)| Point {
            x: origin.x + x as f64 * SNAP_GRID,
            y: origin.y + y as f64 * SNAP_GRID,
        });
        steps.into_iter().find(&fits)
    })
}

/// `nearestClear`: `nearest_place` where all of `kept` keeps its gap. A place is out where one of the
/// others is met both in its column of the grid and in its row, so each of them is asked for the
/// columns and the rows, not for each place.
pub(super) fn nearest_clear(wanted: Point, reach: i64, kept: &[KeptClear]) -> Option<Point> {
    let origin = super::places::on_the_grid(wanted);
    if all_clear(kept, origin) {
        return Some(origin);
    }
    let line = |from: f64| -> Vec<f64> {
        let steps = (-reach..=reach).map(|step| from + step as f64 * SNAP_GRID);
        steps.collect()
    };
    let (columns, rows) = (line(origin.x), line(origin.y));
    // The places of each row that are out, and how many of it are left.
    let mut out = vec![vec![false; columns.len()]; rows.len()];
    let mut left = vec![columns.len(); rows.len()];
    for KeptClear { sides, others } in kept {
        let across: Vec<Sides> = (columns.iter())
            .map(|x| sides(Point { x: *x, y: origin.y }))
            .collect();
        let down: Vec<Sides> = (rows.iter())
            .map(|y| sides(Point { x: origin.x, y: *y }))
            .collect();
        // All the places the card is tried at, as one box: what that keeps its gap to is near none.
        let (first, last) = (across[0], across[across.len() - 1]);
        let all = Sides {
            left: first.left,
            top: down[0].top,
            right: last.right,
            bottom: down[down.len() - 1].bottom,
        };
        for other in others {
            if all.clear_across(other) || all.clear_down(other) {
                continue;
            }
            let met: Vec<usize> = (0..columns.len())
                .filter(|column| !across[*column].clear_across(other))
                .collect();
            for (row, there) in down.iter().enumerate() {
                if left[row] == 0 || there.clear_down(other) {
                    continue;
                }
                for column in &met {
                    left[row] -= usize::from(!std::mem::replace(&mut out[row][*column], true));
                }
            }
        }
    }
    if left.iter().all(|places| *places == 0) {
        return None;
    }
    (0..=reach).find_map(|ring| {
        let at = |(x, y): (i64, i64)| ((x + reach) as usize, (y + reach) as usize);
        let mut places = ring_steps(ring).into_iter().map(at);
        let (column, row) = places.find(|(column, row)| !out[*row][*column])?;
        Some(Point {
            x: columns[column],
            y: rows[row],
        })
    })
}

/// `clearOfCards`: sticky notes made clear of the cards after these were laid out without them: each
/// where it is, else on the free place nearest to that, clear of the notes put before it too.
pub(crate) fn clear_of_cards(cards: Vec<Rect>, notes: &[Card]) -> Vec<Card> {
    let mut taken = cards;
    notes
        .iter()
        .map(|note| {
            let fits = |at: &Point| taken.iter().all(|other| apart(*at, note.at.size(), other));
            let here = note.at.at();
            let at = if fits(&here) {
                here
            } else {
                nearest_place(here, REACH, fits).unwrap_or(here)
            };
            let placed = Rect {
                x: at.x,
                y: at.y,
                ..note.at
            };
            taken.push(placed);
            Card {
                id: note.id.clone(),
                at: placed,
            }
        })
        .collect()
}

/// A side of a frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

const SIDES: [Side; 4] = [Side::Top, Side::Right, Side::Bottom, Side::Left];

/// `besideTheirCards`: the cards around a frame, each at the side nearest to the cards inside it
/// connects to, level with them; none where two of different sides would meet at a corner. Cards at
/// one side keep `gap` to each other, and to the frame what `off_frame` asks.
pub(crate) fn beside_their_cards(
    frame: Rect,
    inside: &[Card],
    outside: &[Card],
    lines: &[(&str, &str)],
    gap: f64,
    off_frame: impl Fn(&str, Side) -> f64,
) -> Option<Vec<Card>> {
    let within: HashMap<&str, &Card> = inside.iter().map(|c| (c.id.as_str(), c)).collect();
    let (right, bottom) = (frame.x + frame.width, frame.y + frame.height);
    // Where each card wants to be: the side, and the place along it.
    let wants: Vec<(&Card, Side, Point)> = outside
        .iter()
        .map(|card| {
            let theirs: Vec<Point> = lines
                .iter()
                .filter_map(|(from, to)| {
                    let other = if *from == card.id {
                        *to
                    } else if *to == card.id {
                        *from
                    } else {
                        return None;
                    };
                    within.get(other).map(|found| centre_of(&found.at))
                })
                .collect();
            let own = centre_of(&card.at);
            if theirs.is_empty() {
                // Nothing inside: as far as it stands off each side now, the furthest wins.
                let off = |side: Side| match side {
                    Side::Top => frame.y - own.y,
                    Side::Right => own.x - right,
                    Side::Bottom => own.y - bottom,
                    Side::Left => frame.x - own.x,
                };
                let furthest = |best, next| if off(next) > off(best) { next } else { best };
                let side = SIDES.into_iter().reduce(furthest).expect("four sides");
                return (card, side, own);
            }
            let count = theirs.len() as f64;
            let at = Point {
                x: theirs.iter().fold(0.0, |sum, p| sum + p.x) / count,
                y: theirs.iter().fold(0.0, |sum, p| sum + p.y) / count,
            };
            // How near the middle of its cards is to each side, the nearest wins.
            let near = |side: Side| match side {
                Side::Top => at.y - frame.y,
                Side::Right => right - at.x,
                Side::Bottom => bottom - at.y,
                Side::Left => at.x - frame.x,
            };
            let nearest = |best, next| if near(next) < near(best) { next } else { best };
            let side = SIDES.into_iter().reduce(nearest).expect("four sides");
            (card, side, at)
        })
        .collect();
    let mut placed: Vec<Card> = Vec::new();
    for side in SIDES {
        let level = matches!(side, Side::Top | Side::Bottom);
        let length = |card: &Card| {
            if level { card.at.width } else { card.at.height }
        };
        let mut row: Vec<(&Card, f64)> = wants
            .iter()
            .filter(|(_, wanted, _)| *wanted == side)
            .map(|(card, _, at)| {
                (
                    *card,
                    (if level { at.x } else { at.y }) - length(card) / 2.0,
                )
            })
            .collect();
        js::sort_by(&mut row, |(a, a_at), (b, b_at)| {
            let first = a_at.partial_cmp(b_at).expect("no place is NaN");
            first.then_with(|| js::utf16_cmp(&a.id, &b.id))
        });
        // One after the other, each at its place or behind the one before.
        let line = |shift: f64, on_grid: fn(f64) -> f64| {
            let mut starts: Vec<f64> = Vec::new();
            for (at, (_, wanted)) in row.iter().enumerate() {
                let before = match at {
                    0 => f64::NEG_INFINITY,
                    _ => starts[at - 1] + length(row[at - 1].0) + gap,
                };
                starts.push(on_grid(wanted - shift).max(before));
            }
            starts
        };
        // Then all back by the mean of what that pushed them, measured off the grid.
        let pushed = (line(0.0, |value| value).iter().zip(&row))
            .fold(0.0, |sum, (start, (_, wanted))| sum + (start - wanted))
            / row.len() as f64;
        let starts = line(pushed, |value| js::round(value / SNAP_GRID) * SNAP_GRID);
        for ((card, _), along) in row.iter().zip(starts) {
            let off = off_frame(&card.id, side);
            // Off the frame by the gap, on the grid, never nearer.
            let down = |value: f64| (value / SNAP_GRID).floor() * SNAP_GRID;
            let up = |value: f64| (value / SNAP_GRID).ceil() * SNAP_GRID;
            let (x, y) = match side {
                Side::Top => (along, down(frame.y - off - card.at.height)),
                Side::Bottom => (along, up(bottom + off)),
                Side::Left => (down(frame.x - off - card.at.width), along),
                Side::Right => (up(right + off), along),
            };
            placed.push(Card {
                id: card.id.clone(),
                at: Rect { x, y, ..card.at },
            });
        }
    }
    // Two rows can only meet beyond a corner of the frame.
    let meet = placed
        .iter()
        .enumerate()
        .any(|(at, card)| (placed[at + 1..].iter()).any(|other| crosses(&card.at, &other.at)));
    (!meet).then_some(placed)
}

/// Whether two boxes lie on each other (`overlap` of besideFrame.ts, `overlaps` of routeLabels.ts).
pub(crate) fn crosses(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/// How far what stands on a card's border (its ports, with their names outside it) reaches out of it
/// on each side (`Reach`).
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Reach {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

/// The room a container laid out at the top keeps beyond its card from the layout engine's
/// (`AROUND`): the model's gap around a container less the 20 px the engine keeps between cards.
const AROUND: f64 = nesting::GAP - 20.0;

/// `arrangeNested`: the cards laid out with each container's parts inside it, the engine asked once
/// per level.
struct Nesting<'a> {
    cards: &'a [Card],
    links: &'a [Link],
    /// Each card that stands in another: the card it stands in.
    nested: &'a Record<String>,
    parts: IndexMap<&'a str, Vec<&'a str>>,
    /// The containers laid out as one card: asked for with every part they hold.
    blocks: HashSet<&'a str>,
    arrange: Arranger<'a>,
    reach: &'a dyn Fn(&str) -> Reach,
    /// How wide a container is at least, for its title.
    titled: &'a dyn Fn(&str) -> f64,
    /// Where each card stands in the block it is laid out in.
    places: RefCell<HashMap<String, Card>>,
}

pub(crate) fn arrange_nested(
    cards: &[Card],
    links: &[Link],
    nested: &Record<String>,
    arrange: Arranger,
    reach: &dyn Fn(&str) -> Reach,
    titled: &dyn Fn(&str) -> f64,
) -> Laid<Vec<Card>> {
    let asked: HashSet<&str> = cards.iter().map(|card| card.id.as_str()).collect();
    let mut parts: IndexMap<&str, Vec<&str>> = IndexMap::new();
    for (part, container) in nested {
        parts.entry(container).or_default().push(part);
    }
    /// Whether all a container holds on the view, however deep, is asked for.
    fn whole(parts: &IndexMap<&str, Vec<&str>>, asked: &HashSet<&str>, container: &str) -> bool {
        (parts.get(container).into_iter().flatten())
            .all(|part| asked.contains(part) && whole(parts, asked, part))
    }
    let blocks: HashSet<&str> = (parts.keys().copied())
        .filter(|container| asked.contains(container) && whole(&parts, &asked, container))
        .collect();
    if blocks.is_empty() {
        return arrange(cards.to_vec(), links.to_vec());
    }
    let nesting = Nesting {
        cards,
        links,
        nested,
        parts,
        blocks,
        arrange,
        reach,
        titled,
        places: RefCell::new(HashMap::new()),
    };
    let top = nesting.level(None)?;
    let mut placed = Vec::new();
    for card in &top {
        nesting.put(card, Point { x: 0.0, y: 0.0 }, &mut placed);
    }
    Ok(placed)
}

impl Nesting<'_> {
    /// The card a part is laid out in: the block it stands in, or none at the top (`holderOf`).
    fn holder(&self, id: &str) -> Option<&str> {
        let container = self.nested.get(id)?.as_str();
        self.blocks.contains(container).then_some(container)
    }

    /// What a card at the top is given the engine larger by, left and right, above and below
    /// (`roomOf`): what stands on its border, a container the room the model keeps around it too.
    fn room_of(&self, id: &str) -> Point {
        let own = if self.blocks.contains(id) {
            AROUND
        } else {
            0.0
        };
        let out = (self.reach)(id);
        Point {
            x: own + out.left.max(out.right).ceil(),
            y: own + out.top.max(out.bottom).ceil(),
        }
    }

    /// The cards of one level, each block among them laid out first and sized around its parts.
    fn level(&self, holder: Option<&str>) -> Laid<Vec<Card>> {
        let own = (self.cards.iter()).filter(|card| self.holder(&card.id) == holder);
        // At the top each card has room around it, which it gives back once laid out.
        let room = |id: &str| match holder {
            None => self.room_of(id),
            Some(_) => Point { x: 0.0, y: 0.0 },
        };
        let items = all(own.map(|card| {
            let size = if self.blocks.contains(card.id.as_str()) {
                self.block(&card.id)?
            } else {
                Size {
                    width: card.at.width,
                    height: card.at.height,
                }
            };
            let room = room(&card.id);
            Ok(Card {
                id: card.id.clone(),
                at: Rect {
                    x: card.at.x - room.x,
                    y: card.at.y - room.y,
                    width: size.width + 2.0 * room.x,
                    height: size.height + 2.0 * room.y,
                },
            })
        }))?;
        let here: HashSet<&str> = items.iter().map(|item| item.id.as_str()).collect();
        // The card at this level that stands for a card, itself or the block it is in.
        let standing = |id: &str| {
            let mut at = Some(id);
            while let Some(one) = at {
                if here.contains(one) {
                    return Some(one.to_string());
                }
                at = self.holder(one);
            }
            None
        };
        let between: Vec<Link> = (self.links.iter())
            .filter_map(|link| {
                let (from, to) = (standing(&link.from)?, standing(&link.to)?);
                (from != to).then_some(Link {
                    from,
                    to,
                    label: link.label,
                })
            })
            .collect();
        let laid = if items.len() > 1 || holder.is_none() {
            (self.arrange)(items, between)?
        } else {
            items
        };
        Ok(laid
            .into_iter()
            .map(|card| {
                let room = room(&card.id);
                let at = Rect {
                    x: card.at.x + room.x,
                    y: card.at.y + room.y,
                    width: card.at.width - 2.0 * room.x,
                    height: card.at.height - 2.0 * room.y,
                };
                Card { id: card.id, at }
            })
            .collect())
    }

    /// A container as one card: its parts laid out, its size around them, each part's place in it.
    fn block(&self, container: &str) -> Laid<Size> {
        let laid = self.level(Some(container))?;
        // Its parts with what stands on their borders, as the model sizes a container.
        let reach = |card: &Card| (self.reach)(&card.id);
        let left = least(laid.iter().map(|card| card.at.x - reach(card).left));
        let top = least(laid.iter().map(|card| card.at.y - reach(card).top));
        let right =
            greatest((laid.iter()).map(|card| card.at.x + card.at.width + reach(card).right));
        let bottom =
            greatest((laid.iter()).map(|card| card.at.y + card.at.height + reach(card).bottom));
        let mut places = self.places.borrow_mut();
        for card in laid {
            let at = Rect {
                x: card.at.x - left + nesting::PAD,
                y: card.at.y - top + nesting::HEAD,
                ..card.at
            };
            places.insert(card.id.clone(), Card { id: card.id, at });
        }
        Ok(Size {
            width: (CARD.width)
                .max(right - left + 2.0 * nesting::PAD)
                .max((self.titled)(container)),
            height: (CARD.height).max(bottom - top + nesting::HEAD + nesting::PAD),
        })
    }

    /// A card where it lands on the view: its place in its block, from where the block lands.
    fn put(&self, card: &Card, by: Point, placed: &mut Vec<Card>) {
        let at = card.by(by);
        let corner = at.at.at();
        placed.push(at);
        if !self.blocks.contains(card.id.as_str()) {
            return;
        }
        for part in self.parts.get(card.id.as_str()).into_iter().flatten() {
            let inside = self.places.borrow()[*part].clone();
            self.put(&inside, corner, placed);
        }
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// The rings, held against what blockPlace.ts answers to the same cards.
    #[test]
    fn a_block_moves_to_the_place_the_reference_finds() {
        type Cards = Vec<[f64; 4]>;
        let cases: Vec<(Cards, Cards, (f64, f64))> = vec![
            (
                vec![[0.0, 0.0, 100.0, 60.0]],
                vec![[0.0, 0.0, 100.0, 60.0]],
                (0.0, -80.0),
            ),
            (
                vec![[227.0, 186.0, 86.0, 85.0], [178.0, 100.0, 92.0, 87.0]],
                vec![[179.0, 98.0, 134.0, 46.0], [183.0, 275.0, 55.0, 52.0]],
                (80.0, 80.0),
            ),
            (
                vec![[128.0, 150.0, 109.0, 41.0], [285.0, 1.0, 45.0, 116.0]],
                vec![
                    [190.0, 199.0, 144.0, 61.0],
                    [107.0, 249.0, 72.0, 104.0],
                    [178.0, 23.0, 156.0, 98.0],
                ],
                (-80.0, -120.0),
            ),
            (
                vec![[209.0, 151.0, 127.0, 103.0], [258.0, 307.0, 125.0, 40.0]],
                vec![[136.0, 217.0, 149.0, 126.0], [123.0, 272.0, 132.0, 81.0]],
                (60.0, -60.0),
            ),
            (
                vec![[192.0, 178.0, 153.0, 91.0], [61.0, 37.0, 47.0, 120.0]],
                vec![
                    [94.0, 29.0, 89.0, 85.0],
                    [316.0, 217.0, 48.0, 71.0],
                    [248.0, 75.0, 126.0, 101.0],
                ],
                (-60.0, 20.0),
            ),
            (
                vec![[84.0, 151.0, 104.0, 110.0], [146.0, 137.0, 141.0, 61.0]],
                vec![[205.0, 52.0, 117.0, 59.0], [72.0, 201.0, 122.0, 57.0]],
                (-120.0, -80.0),
            ),
            (
                vec![[88.0, 207.0, 101.0, 79.0], [223.0, 197.0, 153.0, 111.0]],
                vec![[419.0, 180.0, 124.0, 96.0], [151.0, 156.0, 53.0, 125.0]],
                (20.0, 100.0),
            ),
            (
                vec![[229.0, 244.0, 67.0, 84.0]],
                vec![
                    [226.0, 136.0, 91.0, 120.0],
                    [11.0, 35.0, 120.0, 123.0],
                    [239.0, 338.0, 112.0, 101.0],
                ],
                (-80.0, 40.0),
            ),
            (
                vec![[104.0, 138.0, 139.0, 105.0], [274.0, 179.0, 110.0, 122.0]],
                vec![
                    [221.0, 25.0, 77.0, 73.0],
                    [229.0, 266.0, 126.0, 44.0],
                    [337.0, 369.0, 157.0, 56.0],
                ],
                (-60.0, -60.0),
            ),
        ];
        let rects = |cards: &Cards| -> Vec<Rect> {
            let of = |[x, y, width, height]: &[f64; 4]| Rect {
                x: *x,
                y: *y,
                width: *width,
                height: *height,
            };
            cards.iter().map(of).collect()
        };
        for (block, others, expected) in &cases {
            let by = place_block(&rects(block), &rects(others)).expect("a place near");
            assert_eq!((by.x, by.y), *expected, "{block:?} beside {others:?}");
        }
    }

    /// What apps/web's functions answer to seeded cases, which js/__tests__/blocks.spec.ts holds to them.
    pub(in crate::session) fn recorded(what: &str) -> Vec<serde_json::Value> {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("testdata/arrange.json")).expect("the file reads");
        all[what].as_array().expect("cases").clone()
    }

    pub(in crate::session) fn read<T: serde::de::DeserializeOwned>(
        case: &serde_json::Value,
        key: &str,
    ) -> T {
        serde_json::from_value(case[key].clone()).expect("as blocks.spec.ts writes it")
    }

    pub(in crate::session) type Four = [f64; 4];

    pub(in crate::session) fn rect([x, y, width, height]: Four) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    pub(in crate::session) fn cards(case: &serde_json::Value, key: &str) -> Vec<Card> {
        (read::<Vec<(String, Four)>>(case, key).into_iter())
            .map(|(id, at)| Card { id, at: rect(at) })
            .collect()
    }

    /// Lines with the width of what they say; none for 0.
    pub(in crate::session) fn links(case: &serde_json::Value) -> Vec<Link> {
        (read::<Vec<(String, String, f64)>>(case, "links").into_iter())
            .map(|(from, to, width)| Link {
                from,
                to,
                label: (width > 0.0).then_some(Size {
                    width,
                    height: 22.0,
                }),
            })
            .collect()
    }

    #[test]
    fn cards_stand_beside_a_frame_as_in_the_reference() {
        for case in recorded("beside") {
            let lines: Vec<(String, String)> = read(&case, "lines");
            let lines: Vec<(&str, &str)> = (lines.iter())
                .map(|(from, to)| (from.as_str(), to.as_str()))
                .collect();
            let off: f64 = read(&case, "off");
            let off = |_: &str, side: Side| match side {
                Side::Top => off,
                Side::Right => off + 7.0,
                Side::Bottom => off + 20.0,
                Side::Left => off - 13.0,
            };
            let said = beside_their_cards(
                rect(read(&case, "frame")),
                &cards(&case, "inside"),
                &cards(&case, "outside"),
                &lines,
                60.0,
                off,
            );
            let expected = (!case["said"].is_null()).then(|| cards(&case, "said"));
            assert_eq!(said, expected, "{case}");
        }
    }

    /// The stand-in for the engine of blocks.spec.ts (`inARow`).
    fn in_a_row(cards: Vec<Card>, links: Vec<Link>) -> Laid<Vec<Card>> {
        let at = |id: &str| cards.iter().position(|card| card.id == id).unwrap() + 1;
        let low: f64 = (links.iter().enumerate())
            .map(|(n, link)| {
                let ends = (3 * at(&link.from) + 5 * at(&link.to)) as f64;
                (n + 1) as f64 * (ends + link.label.map_or(7.0, |label| label.width))
            })
            .sum();
        let mut x = 11.0;
        let placed = cards.iter().enumerate().map(|(n, card)| {
            let at = Rect {
                x,
                y: (n as f64 * low) % 97.0,
                ..card.at
            };
            x += card.at.width + 60.0;
            Card {
                id: card.id.clone(),
                at,
            }
        });
        Ok(placed.collect())
    }

    #[test]
    fn parts_are_laid_out_inside_their_owners_as_in_the_reference() {
        for case in recorded("nested") {
            let laying = cards(&case, "cards");
            let holds: Vec<(String, String)> = read(&case, "holds");
            let reach: Vec<Four> = read(&case, "reach");
            let reach = |id: &str| {
                let at = laying.iter().position(|card| card.id == id).unwrap();
                let [left, top, right, bottom] = reach[at];
                Reach {
                    left,
                    top,
                    right,
                    bottom,
                }
            };
            let holds = holds.into_iter().collect();
            let titles: Vec<f64> = read(&case, "titles");
            let titled = |id: &str| titles[laying.iter().position(|card| card.id == id).unwrap()];
            let said = arrange_nested(&laying, &links(&case), &holds, &in_a_row, &reach, &titled);
            assert_eq!(said, Ok(cards(&case, "said")), "{case}");
        }
    }

    #[test]
    fn of_frames_refused_side_by_side_only_the_same_words_are_said() {
        let said = |words: &str| Err::<u8, _>(Failed::Said(words.into()));
        let beyond = || Err(Failed::Beyond("too far".into()));
        assert_eq!(all([Ok(1), Ok(2)].into_iter()), Ok(vec![1, 2]));
        assert_eq!(
            all([Ok(1), said("no"), said("no")].into_iter()),
            Err(Failed::Said("no".into()))
        );
        assert!(matches!(
            all([said("no"), said("never")].into_iter()),
            Err(Failed::Beyond(why)) if why.contains("different words")
        ));
        assert_eq!(
            all([said("no"), beyond()].into_iter()),
            Err(Failed::Beyond("too far".into()))
        );
    }
}
