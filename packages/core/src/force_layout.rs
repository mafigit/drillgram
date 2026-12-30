//! The force-directed layout of the model's graph (J98), as `forceLayout` of the model has it
//! (packages/model `diagram/forceLayout.ts`, which says how and why), step by step so that the places
//! are the same to the pixel; and the ends of its lines (`graphEdgeEnds`, apps/web `export/graphSvg.ts`).
//! It asks no session: a client runs it off the thread its canvas is on.

use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::from_text::from_text;
use crate::js::round;

/// How long a link likes to be between the edges of its boxes, in px.
const LINK: f64 = 80.0;
/// The least room between two boxes, in px.
const GAP: f64 = 24.0;
/// How hard every two nodes push each other apart.
const REPEL: f64 = 1200.0;
/// How hard the middle pulls.
const CENTRE: f64 = 0.04;
/// How many steps the simulation takes.
const STEPS: usize = 300;
/// The step from which boxes keep `GAP` apart.
const SOLID: usize = 150;
/// How much the forces cool a step: `1 - Math.pow(0.001, 1 / 300)`, written out as no two libraries
/// need agree on the last digit of a power.
const DECAY: f64 = 0.02276277904418933;
/// How far apart, in px, the first drawing puts two linked nodes.
const HOP: f64 = 200.0;
/// How many drawings are made; the one that crosses least is kept.
const TRIES: usize = 3;

#[derive(Deserialize)]
struct Node {
    id: String,
    #[serde(default = "usual_width")]
    width: f64,
    #[serde(default = "usual_height")]
    height: f64,
}
impl Node {
    fn size(&self) -> (f64, f64) {
        (self.width, self.height)
    }
}

fn usual_width() -> f64 {
    120.0
}
fn usual_height() -> f64 {
    44.0
}

#[derive(Deserialize)]
struct Tie {
    from: String,
    to: String,
    length: Option<f64>,
}

#[derive(Deserialize)]
struct Asked {
    nodes: Vec<Node>,
    links: Vec<Tie>,
    seed: Option<u32>,
}

struct Link {
    a: usize,
    b: usize,
    length: f64,
}

/// mulberry32: the same seed, the same numbers.
struct Random(u32);

impl Random {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

struct Drawing {
    x: Vec<f64>,
    y: Vec<f64>,
}

fn least(all: &[f64]) -> f64 {
    all.iter().copied().fold(f64::INFINITY, f64::min)
}
fn most(all: &[f64]) -> f64 {
    all.iter().copied().fold(f64::NEG_INFINITY, f64::max)
}

/// `forceLayout`: the middle of every node, in their order.
fn places(nodes: &[Node], links: &[Link], seed: u32) -> Drawing {
    if nodes.is_empty() {
        return Drawing {
            x: vec![],
            y: vec![],
        };
    }
    let mut random = Random(seed);
    let start = first_drawing(nodes.len(), links, &mut random);
    let mut best: Option<(Drawing, usize)> = None;
    for _ in 0..TRIES {
        if best.as_ref().is_some_and(|(_, crossings)| *crossings == 0) {
            break;
        }
        let drawing = simulate(&start, nodes, links, &mut random);
        let crossings = crossings_of(&drawing, links);
        if best.as_ref().is_none_or(|(_, least)| crossings < *least) {
            best = Some((drawing, crossings));
        }
    }
    let (best, _) = best.expect("there is a first try");
    // Whole pixels, and no negative zero.
    let whole = |all: Vec<f64>| all.into_iter().map(|at| round(at) + 0.0).collect();
    Drawing {
        x: whole(best.x),
        y: whole(best.y),
    }
}

/// The forces at work on a start, a little shaken, until the boxes rest.
fn simulate(start: &Drawing, nodes: &[Node], links: &[Link], random: &mut Random) -> Drawing {
    let count = nodes.len();
    let mut x: Vec<f64> = start
        .x
        .iter()
        .map(|at| at + (random.next() - 0.5) * HOP * 0.1)
        .collect();
    let mut y: Vec<f64> = start
        .y
        .iter()
        .map(|at| at + (random.next() - 0.5) * HOP * 0.1)
        .collect();
    let mut vx = vec![0.0; count];
    let mut vy = vec![0.0; count];
    let mut degree = vec![0.0_f64; count];
    for link in links {
        degree[link.a] += 1.0;
        degree[link.b] += 1.0;
    }
    let mut alpha = 1.0;
    for step in 0..STEPS {
        // A link pulls its ends to its length between the edges of their boxes.
        for &Link { a, b, length } in links {
            let dx = x[b] + vx[b] - x[a] - vx[a];
            let dy = y[b] + vy[b] - y[a] - vy[a];
            let far = (dx * dx + dy * dy).sqrt();
            let d = if far == 0.0 || far.is_nan() {
                1e-3
            } else {
                far
            };
            let reach = length
                + to_edge(nodes[a].size(), dx / d, dy / d)
                + to_edge(nodes[b].size(), dx / d, dy / d);
            let pull = ((d - reach) / d) * alpha / degree[a].min(degree[b]);
            let share = degree[a] / (degree[a] + degree[b]);
            vx[b] -= dx * pull * share;
            vy[b] -= dy * pull * share;
            vx[a] += dx * pull * (1.0 - share);
            vy[a] += dy * pull * (1.0 - share);
        }
        // Every two nodes push each other apart, less the further they are.
        for i in 0..count {
            for j in i + 1..count {
                let mut dx = x[j] - x[i];
                let mut dy = y[j] - y[i];
                let mut d2 = dx * dx + dy * dy;
                if d2 < 1e-6 {
                    dx = (random.next() - 0.5) * 1e-3;
                    dy = (random.next() - 0.5) * 1e-3;
                    d2 = dx * dx + dy * dy;
                }
                let push = (REPEL * alpha) / d2.max(400.0);
                vx[i] -= dx * push;
                vy[i] -= dy * push;
                vx[j] += dx * push;
                vy[j] += dy * push;
            }
        }
        // A weak pull to the middle keeps parts that are not linked near the rest.
        for i in 0..count {
            vx[i] -= x[i] * CENTRE * alpha;
            vy[i] -= y[i] * CENTRE * alpha;
            x[i] += vx[i];
            y[i] += vy[i];
            vx[i] *= 0.6;
            vy[i] *= 0.6;
        }
        if step >= SOLID {
            separate(&mut x, &mut y, nodes, 0.5);
        }
        alpha -= alpha * DECAY;
    }
    // Last, until none is: no two boxes nearer than GAP.
    for _ in 0..100 {
        if !separate(&mut x, &mut y, nodes, 1.0) {
            break;
        }
    }
    Drawing { x, y }
}

/// A first drawing: each part of the graph that is linked together on its own (`scaled`), the largest
/// first, packed in rows about as wide as they are tall, HOP px apart.
fn first_drawing(count: usize, links: &[Link], random: &mut Random) -> Drawing {
    let mut near: Vec<Vec<usize>> = vec![vec![]; count];
    for link in links {
        near[link.a].push(link.b);
        near[link.b].push(link.a);
    }
    let mut found = vec![false; count];
    let mut parts: Vec<Vec<usize>> = vec![];
    for first in 0..count {
        if found[first] {
            continue;
        }
        found[first] = true;
        let mut part = vec![first];
        let mut k = 0;
        while k < part.len() {
            for &to in &near[part[k]] {
                if !found[to] {
                    found[to] = true;
                    part.push(to);
                }
            }
            k += 1;
        }
        parts.push(part);
    }
    parts.sort_by_key(|part| std::cmp::Reverse(part.len()));
    struct Drawn {
        part: Vec<usize>,
        at: Drawing,
        width: f64,
        height: f64,
    }
    let drawn: Vec<Drawn> = (parts.into_iter())
        .map(|part| {
            let mut at = scaled(&part, &near, random);
            let (left, top) = (least(&at.x), least(&at.y));
            let (width, height) = (most(&at.x) - left, most(&at.y) - top);
            at.x.iter_mut().for_each(|v| *v -= left);
            at.y.iter_mut().for_each(|v| *v -= top);
            Drawn {
                part,
                at,
                width,
                height,
            }
        })
        .collect();
    let area = (drawn.iter()).fold(0.0, |sum, d| sum + (d.width + HOP) * (d.height + HOP));
    let row = (drawn.iter()).fold(area.sqrt(), |row, d| row.max(d.width));
    let (mut x, mut y) = (vec![0.0; count], vec![0.0; count]);
    let (mut left, mut top, mut tallest) = (0.0, 0.0, 0.0_f64);
    for d in &drawn {
        if left > 0.0 && left + d.width > row {
            left = 0.0;
            top += tallest + HOP;
            tallest = 0.0;
        }
        for (k, &node) in d.part.iter().enumerate() {
            x[node] = left + d.at.x[k];
            y[node] = top + d.at.y[k];
        }
        left += d.width + HOP;
        tallest = tallest.max(d.height);
    }
    // The middle on (0, 0).
    let mid_x = (least(&x) + most(&x)) / 2.0;
    let mid_y = (least(&y) + most(&y)) / 2.0;
    x.iter_mut().for_each(|v| *v -= mid_x);
    y.iter_mut().for_each(|v| *v -= mid_y);
    Drawing { x, y }
}

/// A part drawn HOP px to a link: classical multidimensional scaling of how many links apart every two of
/// its nodes are, the two axes found by power iteration from a seeded start.
fn scaled(part: &[usize], near: &[Vec<usize>], random: &mut Random) -> Drawing {
    let count = part.len();
    if count == 1 {
        return Drawing {
            x: vec![0.0],
            y: vec![0.0],
        };
    }
    let mut local = vec![usize::MAX; near.len()];
    for (k, &node) in part.iter().enumerate() {
        local[node] = k;
    }
    // Links apart, breadth first from every node; the squares of them.
    let mut b = vec![0.0_f64; count * count];
    for from in 0..count {
        let mut hops: Vec<Option<u32>> = vec![None; count];
        hops[from] = Some(0);
        let mut queue = vec![from];
        let mut head = 0;
        while head < queue.len() {
            let at = queue[head];
            head += 1;
            for &node in &near[part[at]] {
                let to = local[node];
                if hops[to].is_none() {
                    hops[to] = hops[at].map(|far| far + 1);
                    queue.push(to);
                }
            }
        }
        for (to, far) in hops.into_iter().enumerate() {
            let far = f64::from(far.expect("a part is linked together"));
            b[from * count + to] = far * far;
        }
    }
    // Centred twice: B = -1/2 J D² J.
    let size = count as f64;
    let mut means = vec![0.0_f64; count];
    let mut mean = 0.0;
    for (i, row) in b.chunks(count).enumerate() {
        for far in row {
            means[i] += far / size;
        }
        mean += means[i] / size;
    }
    let mut shift = 0.0_f64;
    for (i, row) in b.chunks_mut(count).enumerate() {
        let mut sum = 0.0;
        for (j, far) in row.iter_mut().enumerate() {
            *far = -0.5 * (*far - means[i] - means[j] + mean);
            sum += far.abs();
        }
        shift = shift.max(sum);
    }
    let mut units: Vec<Vec<f64>> = vec![];
    let mut axes: Vec<Vec<f64>> = vec![];
    for _ in 0..2 {
        let mut v: Vec<f64> = (0..count).map(|_| random.next() - 0.5).collect();
        let mut value = 0.0;
        for _ in 0..200 {
            let mut w: Vec<f64> = v.iter().map(|c| c * shift).collect();
            for (i, row) in b.chunks(count).enumerate() {
                for (j, c) in row.iter().enumerate() {
                    w[i] += c * v[j];
                }
            }
            // Not along an axis already found.
            for other in &units {
                let dot = (w.iter().zip(other)).fold(0.0, |dot, (a, b)| dot + a * b);
                w.iter_mut().zip(other).for_each(|(a, b)| *a -= dot * b);
            }
            let norm = w.iter().fold(0.0, |norm, c| norm + c * c).sqrt();
            if norm < 1e-9 {
                break;
            }
            value = norm - shift;
            v = w.into_iter().map(|c| c / norm).collect();
        }
        axes.push(
            v.iter()
                .map(|c| c * f64::max(0.0, value).sqrt() * HOP)
                .collect(),
        );
        units.push(v);
    }
    let y = axes.pop().expect("two axes");
    let x = axes.pop().expect("two axes");
    Drawing { x, y }
}

/// How many two links cross, drawn from middle to middle; links that share a node never do.
fn crossings_of(at: &Drawing, links: &[Link]) -> usize {
    let Drawing { x, y } = at;
    let turn = |p: usize, q: usize, r: usize| {
        let turn = (x[q] - x[p]) * (y[r] - y[p]) - (y[q] - y[p]) * (x[r] - x[p]);
        i8::from(turn > 0.0) - i8::from(turn < 0.0)
    };
    let mut crossings = 0;
    for (i, &Link { a, b, .. }) in links.iter().enumerate() {
        for &Link { a: c, b: d, .. } in &links[i + 1..] {
            if a == c || a == d || b == c || b == d {
                continue;
            }
            if turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0 {
                crossings += 1;
            }
        }
    }
    crossings
}

/// How far it is from the middle of a box to its edge, in a direction (a unit vector).
fn to_edge((width, height): (f64, f64), ux: f64, uy: f64) -> f64 {
    let along = |side: f64, u: f64| {
        if u == 0.0 {
            f64::INFINITY
        } else {
            side / 2.0 / u.abs()
        }
    };
    along(width, ux).min(along(height, uy))
}

/// Moves apart, along the shorter way out, every two boxes nearer to each other than GAP, by `share` of how
/// far they are in. Whether any were.
fn separate(x: &mut [f64], y: &mut [f64], nodes: &[Node], share: f64) -> bool {
    let mut any = false;
    for i in 0..x.len() {
        for j in i + 1..x.len() {
            let dx = x[j] - x[i];
            let dy = y[j] - y[i];
            let in_x = (nodes[i].width + nodes[j].width) / 2.0 + GAP - dx.abs();
            let in_y = (nodes[i].height + nodes[j].height) / 2.0 + GAP - dy.abs();
            if in_x <= 0.5 || in_y <= 0.5 {
                continue;
            }
            any = true;
            let side = |d: f64| if d < 0.0 { -1.0 } else { 1.0 };
            if in_x < in_y {
                let by = (side(dx) * in_x * share) / 2.0;
                x[i] -= by;
                x[j] += by;
            } else {
                let by = (side(dy) * in_y * share) / 2.0;
                y[i] -= by;
                y[j] += by;
            }
        }
    }
    any
}

/// `onOutline`: where the line from the middle of a box of a size to another's leaves the first's outline.
fn on_outline(size: (f64, f64), (x, y): (f64, f64), to: (f64, f64)) -> (f64, f64) {
    let (dx, dy) = (to.0 - x, to.1 - y);
    if dx == 0.0 && dy == 0.0 {
        return (x, y);
    }
    let scale = to_edge(size, dx, dy);
    (x + dx * scale, y + dy * scale)
}

/// A box: its size and its middle.
type Placed = ((f64, f64), (f64, f64));

/// `graphEdgeEnds`: the ends of a line between two boxes, on their outlines.
pub(crate) fn edge_ends(from: Placed, to: Placed) -> [(f64, f64); 2] {
    [
        on_outline(from.0, from.1, to.1),
        on_outline(to.0, to.1, from.1),
    ]
}

/// `{nodes: [{id, width?, height?}], links: [{from, to, length?}], seed?}` → `{places, lines}`: the middle
/// of each node, and the ends of each link's line on the outlines of its boxes, both in the order asked;
/// `null` for the line of a link to no node.
pub fn graph_layout_json(input: &str) -> String {
    let Asked { nodes, links, seed } = match from_text(input) {
        Ok(asked) => asked,
        Err(error) => {
            return json!({ "error": format!("the request is no graph: {error}") }).to_string();
        }
    };
    let index: HashMap<&str, usize> = (nodes.iter().enumerate())
        .map(|(i, n)| (n.id.as_str(), i))
        .collect();
    let ends: Vec<Option<(usize, usize)>> = (links.iter())
        .map(|link| {
            Some((
                *index.get(link.from.as_str())?,
                *index.get(link.to.as_str())?,
            ))
        })
        .collect();
    let drawn: Vec<Link> = (links.iter().zip(&ends))
        .filter_map(|(link, ends)| {
            let (a, b) = (*ends).filter(|(a, b)| a != b)?;
            Some(Link {
                a,
                b,
                length: link.length.unwrap_or(LINK),
            })
        })
        .collect();
    let Drawing { x, y } = places(&nodes, &drawn, seed.unwrap_or(1));
    let lines: Vec<Value> = (ends.into_iter())
        .map(|ends| {
            let Some((a, b)) = ends else {
                return Value::Null;
            };
            let laid = |i: usize| (nodes[i].size(), (x[i], y[i]));
            let [(x1, y1), (x2, y2)] = edge_ends(laid(a), laid(b));
            json!({ "x1": x1, "y1": y1, "x2": x2, "y2": y2 })
        })
        .collect();
    let places: Vec<Value> = (x.iter().zip(&y))
        .map(|(x, y)| json!({ "x": x, "y": y }))
        .collect();
    json!({ "places": places, "lines": lines }).to_string()
}
