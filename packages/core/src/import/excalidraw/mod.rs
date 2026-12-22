//! An Excalidraw drawing (`diagram/excalidraw.ts`, J180), read as boxes as it is drawn: a file, what
//! Excalidraw puts on the clipboard, or a drawing of Excalidraw for Obsidian (its JSON in Markdown,
//! or packed). A shape keeps its outline, fill and size where it lies, a shape drawn round others is
//! a frame, an arrow between two shapes a connection. What has no shape of ours, figures grouped as
//! one, free drawings, images, lines that join nothing, is kept as drawn (J181).

mod element;
mod grid;
mod lz;

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Map, Value};

use super::colours::{nearest_fill_colour, nearest_line_colour};
use super::drawn::{self, Ids, Point, Rect, around, drawn_rect, holds, markdown, num, number};
use super::pattern::give_up;
use super::report::left_out;
use super::{Fields, Read, Stop};
use crate::js::{self, Unparsed, inherited, is_space, trim};
use element::{Element, lines, says, written};
use grid::Grid;

const NO_DRAWING: &str = "This is no Excalidraw drawing. Open a .excalidraw file, or copy elements in Excalidraw and paste them here.";
const NOT_UNPACKED: &str = "This drawing of Excalidraw for Obsidian cannot be unpacked. Open it in Obsidian and save it again, or export it as a .excalidraw file.";
const NOTHING: &str = "This drawing has nothing Drillgram takes: rectangles, ellipses, diamonds, sticky notes, texts and the arrows between them.";

/// How near (in the drawing's pixels) an arrow's loose end must come to a shape to reach it.
const REACH: f64 = 16.0;
/// How deep frames may stand in one another: beyond, the reference calls itself for each until its
/// stack is at its end, and for two that hold each other always.
const DEEPEST: usize = 1000;

/// A shape of the drawing that is a box: its outline, ours, where it is not a plain one.
fn shape_of(kind: &str) -> Option<Option<&'static str>> {
    Some(match kind {
        "rectangle" => None,
        "ellipse" => Some("circle"),
        "diamond" => Some("diamond"),
        "stickynote" => Some("stickyNote"),
        _ => return None,
    })
}

/// Elements that are boxes only where an arrow is bound to them.
fn only_connected(kind: &str) -> bool {
    matches!(kind, "image" | "embeddable" | "iframe")
}

fn is_frame(kind: &str) -> bool {
    matches!(kind, "frame" | "magicframe")
}

fn is_line(kind: &str) -> bool {
    matches!(kind, "arrow" | "line")
}

/// `KNOWN`: what a drawing may hold and is read or knowingly left out.
fn is_known(kind: &str) -> bool {
    shape_of(kind).is_some()
        || only_connected(kind)
        || is_frame(kind)
        || is_line(kind)
        || matches!(kind, "text" | "freedraw" | "selection")
}

/// `UNNAMED`: the name of a box that says nothing.
fn unnamed(kind: &str) -> &'static str {
    match kind {
        "stickynote" => "Note",
        "rectangle" => "Rectangle",
        "ellipse" => "Ellipse",
        "diamond" => "Diamond",
        "image" => "Image",
        "embeddable" | "iframe" => "Embed",
        _ => "Box",
    }
}

/// What stands between a fence of Markdown's of this language and the next fence: the text after
/// "```json", spaces and a new line.
fn fenced<'t>(text: &'t str, language: &str) -> Option<&'t str> {
    let mut rest = text;
    while let Some(at) = rest.find(language) {
        let after = &rest[at + language.len()..];
        let spaces = after.len() - after.trim_start_matches(is_space).len();
        // The last new line of the spaces: what comes after it is the text's.
        if let Some(line) = after[..spaces].rfind('\n') {
            let said = &after[line + 1..];
            return said.find("```").map(|end| &said[..end]);
        }
        rest = after;
    }
    None
}

/// `unwrapped` and `JSON.parse`: the scene of a drawing.
fn scene(text: &str) -> Result<Value, Stop> {
    let unpacked;
    let said = if let Some(packed) = fenced(text, "```compressed-json") {
        let packed: String = packed.chars().filter(|c| !is_space(*c)).collect();
        unpacked = lz::unpacked(&packed).ok_or_else(|| Stop::whole(NOT_UNPACKED))?;
        &unpacked
    } else {
        fenced(text, "```json").unwrap_or(text)
    };
    js::parse(said).map_err(|unread| {
        if let Unparsed::Unported(_) = unread {
            give_up("JSON that JavaScript reads and the core does not");
        }
        Stop::whole(NO_DRAWING)
    })
}

/// A card of the drawing: a shape, a text on its own, or figures kept as drawn.
#[derive(Clone)]
struct Card {
    /// The element's id, or `group:` and the group's.
    id: String,
    /// The element among `all`; none for figures grouped as one.
    element: Option<usize>,
    rect: Rect,
    drawn: Option<Drawn>,
}

#[derive(Clone, Default)]
struct Drawn {
    parts: Vec<Value>,
    said: Vec<String>,
}

/// Lines that label something, and where their text lies.
struct Label {
    at: Point,
    lines: Vec<String>,
}

/// `readingOrder`: the lines of texts from top to bottom and left to right.
fn reading_order<'l>(labels: impl IntoIterator<Item = &'l Label>) -> Vec<String> {
    let mut labels: Vec<&Label> = labels.into_iter().collect();
    let order = |a: f64, b: f64| a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal);
    labels.sort_by(|a, b| order(a.at.y, b.at.y).then_with(|| order(a.at.x, b.at.x)));
    labels
        .into_iter()
        .flat_map(|label| label.lines.iter().cloned())
        .collect()
}

/// `inkedRect`: where a text's lines show: its box but for blank lines at its start and end.
fn inked(rect: &Rect, said: &str) -> Rect {
    let lines: Vec<&str> = said.split('\n').collect();
    let says = |line: &&str| !trim(line).is_empty();
    let (Some(first), Some(last)) = (lines.iter().position(says), lines.iter().rposition(says))
    else {
        return *rect;
    };
    let line = rect.height / lines.len() as f64;
    Rect {
        x: rect.x,
        y: rect.y + first as f64 * line,
        width: rect.width,
        height: (last - first + 1) as f64 * line,
    }
}

/// `figuresOf`: the figures Excalidraw groups that are one figure, each by its group: the elements in
/// it, with the texts bound to them. A group is one where it holds two figures at least and at most
/// one text that says something; else its groups within are looked at.
fn figures_of<'v>(all: &[Element<'v>]) -> IndexMap<&'v str, Vec<usize>> {
    /// How many figures and texts that say something a group holds.
    #[derive(Default)]
    struct Held {
        drawn: usize,
        texts: usize,
    }
    let mut held: HashMap<&str, Held> = HashMap::new();
    for e in all {
        for group in e.groups().into_iter().flatten() {
            let held = held.entry(group).or_default();
            if e.kind == "text" {
                held.texts += usize::from(says(e.said()));
            } else if !is_frame(e.kind) {
                held.drawn += 1;
            }
        }
    }
    let is_figure = |group: &str| held[group].drawn >= 2 && held[group].texts <= 1;
    let mut figures: IndexMap<&str, Vec<usize>> = IndexMap::new();
    let mut group_of: HashMap<&str, &str> = HashMap::new();
    for (at, e) in all.iter().enumerate() {
        if is_frame(e.kind) {
            continue;
        }
        // The outermost group that is one figure.
        let outermost = e
            .groups()
            .and_then(|groups| groups.rev().find(|group| is_figure(group)));
        if let Some(group) = outermost {
            figures.entry(group).or_default().push(at);
            group_of.insert(e.id, group);
        }
    }
    // A text bound to a figure is in it, grouped with it or not.
    for (at, e) in all.iter().enumerate() {
        if e.kind != "text" || group_of.contains_key(e.id) {
            continue;
        }
        let group = e.text("containerId").and_then(|id| {
            // Only what is grouped itself: a text bound to a text bound to a figure is not in it.
            group_of.get(id)
        });
        if let Some(group) = group {
            figures[*group].push(at);
        }
    }
    figures
}

/// `stacksOf`: the stacks among shapes: rectangles of one size, each a little down and right (or up
/// and left) of the next, as a shadow or a pile of one thing is drawn. The one with a text of its
/// own, else the one drawn last, stands for all: by its id the rectangle round them, and for each of
/// the stack the one that stands for it.
fn stacks_of<'v>(
    shapes: &[(usize, Rect)],
    all: &[Element<'v>],
    labelled: impl Fn(&str) -> bool,
) -> (HashMap<&'v str, &'v str>, HashMap<&'v str, Rect>) {
    const STEP: f64 = 30.0;
    const SLACK: f64 = 4.0;
    let rectangles: Vec<(&str, Rect)> = shapes
        .iter()
        .filter(|(at, _)| all[*at].kind == "rectangle")
        .map(|(at, rect)| (all[*at].id, *rect))
        .collect();
    let grid = Grid::new(rectangles.iter().map(|(_, rect)| *rect), STEP);
    // The pile each is in, by one of it.
    let mut up: Vec<usize> = (0..rectangles.len()).collect();
    fn top(up: &mut [usize], mut at: usize) -> usize {
        while up[at] != at {
            up[at] = up[up[at]];
            at = up[at];
        }
        at
    }
    for (at, (_, a)) in rectangles.iter().enumerate() {
        for other in grid.over(a) {
            let b = grid.rect(other);
            let (dx, dy) = (b.x - a.x, b.y - a.y);
            let step = |d: f64, size: f64| d.abs() > 0.0 && d.abs() <= STEP.min(size / 4.0);
            if (a.width - b.width).abs() <= SLACK
                && (a.height - b.height).abs() <= SLACK
                && step(dx, a.width)
                && step(dy, a.height)
                && (dx > 0.0) == (dy > 0.0)
            {
                let (one, two) = (top(&mut up, at), top(&mut up, other));
                up[one] = two;
            }
        }
    }
    let mut piles: IndexMap<usize, Vec<usize>> = IndexMap::new();
    for at in 0..rectangles.len() {
        piles.entry(top(&mut up, at)).or_default().push(at);
    }
    let mut stack_of = HashMap::new();
    let mut stacked = HashMap::new();
    for pile in piles.values().filter(|pile| pile.len() > 1) {
        let mut said = pile.iter().filter(|at| labelled(rectangles[**at].0));
        let named = said.next();
        // Two with texts of their own are two things.
        if said.next().is_some() {
            continue;
        }
        let head = rectangles[*named.unwrap_or(&pile[pile.len() - 1])].0;
        for at in pile {
            stack_of.insert(rectangles[*at].0, head);
        }
        stacked.insert(head, around(pile.iter().map(|at| rectangles[*at].1)));
    }
    (stack_of, stacked)
}

/// A frame of the view, and what it holds.
struct Frame {
    parent: Option<usize>,
    members: Vec<String>,
    value: Fields,
}

/// Which frames hold a card or another frame that does: the others draw nothing round anything.
fn used_frames(frames: &[Frame]) -> Vec<bool> {
    let mut inner: Vec<Vec<usize>> = vec![Vec::new(); frames.len()];
    for (at, frame) in frames.iter().enumerate() {
        if let Some(parent) = frame.parent {
            inner[parent].push(at);
        }
    }
    fn used(
        at: usize,
        deep: usize,
        frames: &[Frame],
        inner: &[Vec<usize>],
        known: &mut [Option<bool>],
    ) -> bool {
        if let Some(known) = known[at] {
            return known;
        }
        if deep > DEEPEST {
            give_up("frames too deep in one another");
            return false;
        }
        let found = !frames[at].members.is_empty()
            || inner[at]
                .iter()
                .any(|one| used(*one, deep + 1, frames, inner, known));
        known[at] = Some(found);
        found
    }
    let mut known = vec![None; frames.len()];
    (0..frames.len())
        .map(|at| used(at, 0, frames, &inner, &mut known))
        .collect()
}

/// `drawingOf`: the diagram of a drawing, and what it leaves out, in words.
fn drawing(given: Vec<Element>, files: Option<&Map<String, Value>>) -> (Value, Vec<String>) {
    // An id is one element's: the first that has it.
    let mut by_id: HashMap<&str, usize> = HashMap::new();
    let mut all: Vec<Element> = Vec::with_capacity(given.len());
    for e in given {
        if !by_id.contains_key(e.id) {
            by_id.insert(e.id, all.len());
            all.push(e);
        }
    }
    let all = all;
    let texts_bound = |e: &Element| {
        e.text("containerId")
            .filter(|id| by_id.contains_key(id))
            .is_some()
    };
    // Figures grouped as one (J181), each a card kept as drawn.
    let figures = figures_of(&all);
    let group_id = |group: &str| format!("group:{group}");
    let mut figure_of: HashMap<&str, String> = HashMap::new();
    for (group, held) in &figures {
        for at in held {
            figure_of.insert(all[*at].id, group_id(group));
        }
    }
    let loose: Vec<usize> = (0..all.len())
        .filter(|at| !figure_of.contains_key(all[*at].id))
        .collect();
    // The texts bound to a shape or an arrow are its label, as they read.
    let mut labels: HashMap<&str, Vec<Label>> = HashMap::new();
    let label = |e: &Element| Label {
        at: e.place(),
        lines: written(e.said()),
    };
    let mut bound: HashSet<&str> = HashSet::new();
    for at in &loose {
        let e = &all[*at];
        if e.kind == "text" && texts_bound(e) {
            let container = e.text("containerId").unwrap_or_default();
            labels.entry(container).or_default().push(label(e));
        }
        if is_line(e.kind) {
            bound.extend(e.bound_to("startBinding"));
            bound.extend(e.bound_to("endBinding"));
        }
    }
    let with_file: Vec<bool> = all.iter().map(|e| e.image(files).is_some()).collect();
    let found: Vec<(usize, Rect)> = loose
        .iter()
        .map(|at| (*at, &all[*at]))
        .filter(|(at, e)| {
            shape_of(e.kind).is_some()
                || (only_connected(e.kind) && !with_file[*at] && bound.contains(e.id))
        })
        .map(|(at, e)| (at, e.rect()))
        .collect();
    let (stack_of, stacked) = stacks_of(&found, &all, |id| labels.contains_key(id));
    let shapes: Vec<(usize, Rect)> = found
        .into_iter()
        .filter_map(|(at, rect)| match stacked.get(all[at].id) {
            Some(round) => Some((at, *round)),
            None => (!stack_of.contains_key(all[at].id)).then_some((at, rect)),
        })
        .collect();

    // Each figure, free drawing and image of its own a card kept as drawn, with the elements it draws.
    let mut figure_cards: Vec<Card> = Vec::new();
    let mut drawn_by: Vec<Vec<usize>> = Vec::new();
    for (group, held) in &figures {
        figure_cards.push(Card {
            id: group_id(group),
            element: None,
            rect: drawn_rect(&around(held.iter().map(|at| all[*at].bounds()))),
            drawn: None,
        });
        drawn_by.push(held.clone());
    }
    let grouped = figure_cards.len();
    for at in &loose {
        let e = &all[*at];
        if (e.kind == "freedraw" && !e.points.is_empty()) || with_file[*at] {
            figure_cards.push(Card {
                id: e.id.to_owned(),
                element: Some(*at),
                rect: drawn_rect(&e.bounds()),
                drawn: None,
            });
            drawn_by.push(vec![*at]);
        }
    }
    // A text on its own that lies on figures grouped as one is theirs: its middle in them, in the smallest.
    let figure_grid = Grid::new(figure_cards[..grouped].iter().map(|card| card.rect), 0.0);
    let mut own_texts: Vec<usize> = Vec::new();
    for at in &loose {
        let e = &all[*at];
        // Asked of every element, a text or not: the reference splits what each says.
        let said = e.said();
        if e.kind != "text" || texts_bound(e) || lines(said).is_empty() {
            continue;
        }
        let middle = e.rect().middle();
        let on = figure_grid
            .at(middle.x, middle.y)
            .filter(|card| near(figure_grid.rect(*card), middle, 0.0))
            .reduce(|best, card| smaller(&figure_grid, best, card));
        match on {
            Some(card) => drawn_by[card].push(*at),
            None => own_texts.push(*at),
        }
    }
    for (card, held) in figure_cards.iter_mut().zip(&drawn_by) {
        let mut parts = Vec::new();
        for at in held {
            all[*at].draw(card.rect.corner(), files, &mut parts);
        }
        let said = match card.element {
            None => {
                let texts: Vec<Label> = held
                    .iter()
                    .map(|at| &all[*at])
                    .filter(|e| e.kind == "text")
                    .map(|e| Label {
                        at: e.place(),
                        lines: lines(e.said()),
                    })
                    .collect();
                reading_order(&texts)
            }
            Some(at) if all[at].kind == "image" => lines(all[at].text_or_empty("link")),
            Some(_) => Vec::new(),
        };
        card.drawn = Some(Drawn { parts, said });
    }

    // A shape drawn round others is a frame round their cards. What lies in a shape has its top left
    // corner in it.
    let mut whole: Vec<(&str, Rect)> = shapes
        .iter()
        .filter(|(at, _)| all[*at].kind != "stickynote")
        .map(|(at, rect)| (all[*at].id, *rect))
        .collect();
    whole.extend(
        figure_cards
            .iter()
            .map(|card| (card.id.as_str(), card.rect)),
    );
    let corners = Grid::new(
        whole.iter().map(|(_, rect)| Rect {
            width: 0.0,
            height: 0.0,
            ..*rect
        }),
        0.0,
    );
    let holders: HashSet<&str> = shapes
        .iter()
        .filter(|(at, rect)| {
            let e = &all[*at];
            !only_connected(e.kind)
                && e.kind != "stickynote"
                && corners.over(&rect.grown(1.0)).into_iter().any(|other| {
                    let (id, other) = &whole[other];
                    *id != e.id && holds(rect, other)
                })
        })
        .map(|(at, _)| all[*at].id)
        .collect();
    drop(corners);
    // A text on its own that lies in a shape is its label, as it looks: in the smallest shape that
    // holds it. In a shape drawn round others, the first such text names the frame.
    let shape_grid = Grid::new(shapes.iter().map(|(_, rect)| *rect), 1.0);
    let mut boxes: Vec<Card> = shapes
        .iter()
        .filter(|(at, _)| !holders.contains(all[*at].id))
        .map(|(at, rect)| Card {
            id: all[*at].id.to_owned(),
            element: Some(*at),
            rect: *rect,
            drawn: None,
        })
        .collect();
    for at in own_texts {
        let e = &all[at];
        let rect = e.rect();
        let ink = inked(&rect, e.said());
        // Drawn text often runs a little past its box's edge: what is held but for its rim is held.
        let rim = (ink.width.min(ink.height) / 10.0).min(24.0);
        let within = Rect {
            x: ink.x + rim,
            y: ink.y + rim,
            width: ink.width - 2.0 * rim,
            height: ink.height - 2.0 * rim,
        };
        let shape = shape_grid
            .smallest_holding(&ink, |_| false)
            .or_else(|| shape_grid.smallest_holding(&within, |_| false))
            .map(|shape| all[shapes[shape].0].id)
            .filter(|id| !(holders.contains(id) && labels.contains_key(id)));
        match shape {
            Some(id) => labels.entry(id).or_default().push(label(e)),
            None => boxes.push(Card {
                id: e.id.to_owned(),
                element: Some(at),
                rect,
                drawn: None,
            }),
        }
    }
    drop(shape_grid);
    boxes.extend(figure_cards);
    let labels = labels;
    let written_label = |id: &str| reading_order(labels.get(id).into_iter().flatten());
    let label_of = |id: &str| -> Vec<String> {
        let mut said = written_label(id);
        said.retain(|line| !line.is_empty());
        said
    };
    let frame_shapes: Vec<(usize, Rect)> = shapes
        .iter()
        .copied()
        .filter(|(at, _)| holders.contains(all[*at].id))
        .collect();
    let own_frames: Vec<(usize, Rect)> = (0..all.len())
        .filter(|at| is_frame(all[*at].kind))
        .map(|at| (at, all[at].rect()))
        .collect();

    let mut made = Ids::default();
    let mut ids: HashMap<String, String> = HashMap::new();
    for card in &boxes {
        ids.insert(card.id.clone(), made.give('x', &card.id));
    }
    // The frames, Excalidraw's first: which one each is, by its id in the drawing.
    let framed: Vec<(usize, Rect)> = own_frames.iter().chain(&frame_shapes).copied().collect();
    let frame_ids: Vec<String> = framed
        .iter()
        .map(|(at, _)| made.give('x', all[*at].id))
        .collect();
    let frame_at: HashMap<&str, usize> = framed
        .iter()
        .enumerate()
        .map(|(n, (at, _))| (all[*at].id, n))
        .collect();

    // The arrows and lines from shape to shape: an end bound to one, or loose on or near one.
    let reach = Grid::new(boxes.iter().map(|card| card.rect), REACH);
    let end_at = |bound: Option<&str>, at: Point| -> Option<&str> {
        if let Some(said) = bound {
            // One bound to a figure grouped as one, or to one of a stack, joins its card.
            let card = if ids.contains_key(said) {
                Some(said)
            } else {
                figure_of
                    .get(said)
                    .map(String::as_str)
                    .or_else(|| stack_of.get(said).copied())
            };
            if let Some(id) = card.and_then(|card| ids.get(card)) {
                return Some(id);
            }
            // Bound to a text that is a shape's label: to the shape.
            let text = by_id.get(said).map(|at| &all[*at]);
            let of = text
                .filter(|e| e.kind == "text")
                .and_then(|e| e.text("containerId"));
            if let Some(id) = of.and_then(|of| ids.get(of)) {
                return Some(id);
            }
        }
        let best = reach
            .at(at.x, at.y)
            .filter(|card| near(reach.rect(*card), at, REACH))
            .reduce(|best, card| smaller(&reach, best, card))?;
        ids.get(&boxes[best].id).map(String::as_str)
    };
    let mut relationships: Vec<Value> = Vec::new();
    let mut unjoined: Vec<usize> = Vec::new();
    let mut to_frame = 0;
    for at in &loose {
        let e = &all[*at];
        if !is_line(e.kind) {
            continue;
        }
        let ends = match (e.points.first(), e.points.last()) {
            (Some(first), Some(last)) if e.points.len() > 1 && e.points_are_whole() => {
                (*first, *last)
            }
            _ => {
                unjoined.push(*at);
                continue;
            }
        };
        let bindings = ["startBinding", "endBinding"].map(|end| e.bound_to(end));
        let (from, to) = (end_at(bindings[0], ends.0), end_at(bindings[1], ends.1));
        let (Some(from), Some(to), true) = (from, to, from != to) else {
            // Bound to a frame, which takes no connection: kept as drawn, and said.
            if bindings
                .into_iter()
                .flatten()
                .any(|id| frame_at.contains_key(id))
            {
                to_frame += 1;
            }
            unjoined.push(*at);
            continue;
        };
        // An arrow that points back only goes from its end to its start.
        let back = e.is_true("startArrowhead") && !e.is_true("endArrowhead");
        let (from, to) = if back { (to, from) } else { (from, to) };
        let said = label_of(e.id).join(" ");
        relationships.push(
            Fields::default()
                .set("from", from)
                .set("to", to)
                .maybe("label", (!said.is_empty()).then_some(said))
                .maybe(
                    "colour",
                    nearest_line_colour(e.text_or_empty("strokeColor")),
                )
                .maybe("line", e.dash())
                .done(),
        );
    }
    drop(reach);
    // A line or arrow that joins no two shapes is kept as drawn, with its label; one of no length
    // draws nothing.
    let mut labels_of: HashMap<&str, Vec<usize>> = HashMap::new();
    for at in &loose {
        if all[*at].kind == "text"
            && let Some(id) = all[*at].text("containerId")
        {
            labels_of.entry(id).or_default().push(*at);
        }
    }
    let mut line_cards: Vec<Card> = Vec::new();
    for at in unjoined {
        let e = &all[at];
        let figure = e.bounds();
        if e.points.len() < 2 || (figure.width == 0.0 && figure.height == 0.0) {
            continue;
        }
        let rect = drawn_rect(&figure);
        let mut parts = Vec::new();
        for one in [at].iter().chain(labels_of.get(e.id).into_iter().flatten()) {
            all[*one].draw(rect.corner(), files, &mut parts);
        }
        let said = label_of(e.id);
        line_cards.push(Card {
            id: e.id.to_owned(),
            element: Some(at),
            rect,
            drawn: Some(Drawn { parts, said }),
        });
    }
    for card in &line_cards {
        ids.insert(card.id.clone(), made.give('x', &card.id));
    }
    boxes.extend(line_cards);

    let mut layout = Map::new();
    let mut elements: Vec<Fields> = boxes
        .iter()
        .map(|card| {
            let id = &ids[&card.id];
            layout.insert(id.clone(), card.rect.json());
            box_of(card, id, &all, &by_id, |id| {
                (written_label(id), stacked.contains_key(id))
            })
        })
        .collect();

    // A sticky note lying on a shape is stuck on it: on the one it covers most (J69).
    let kind_of = |card: &Card| match (&card.drawn, card.element) {
        (None, Some(at)) => all[at].kind,
        _ => "figure",
    };
    let box_grid = Grid::new(boxes.iter().map(|card| card.rect), 0.0);
    for (at, note) in boxes.iter().enumerate() {
        if kind_of(note) != "stickynote" {
            continue;
        }
        let mut best: Option<(usize, f64)> = None;
        for other in box_grid.over(&note.rect) {
            if matches!(kind_of(&boxes[other]), "stickynote" | "text" | "figure") {
                continue;
            }
            let covered = shared(&note.rect, &boxes[other].rect);
            if covered > best.map_or(0.0, |(_, most)| most) {
                best = Some((other, covered));
            }
        }
        if let Some((on, _)) = best {
            let one = std::mem::take(&mut elements[at]);
            elements[at] = one.set("attachedTo", ids[&boxes[on].id].as_str());
        }
    }
    drop(box_grid);

    // Each card and frame in the frame that holds it: the smallest shape drawn round it, else the
    // frame of Excalidraw it says it stands in, else one that nothing says it stands in and that
    // holds it.
    let frame_grid = Grid::new(frame_shapes.iter().map(|(_, rect)| *rect), 1.0);
    let said_frames: HashSet<&str> = all.iter().filter_map(|e| e.text("frameId")).collect();
    let unsaid: Vec<(usize, Rect)> = own_frames
        .iter()
        .copied()
        .filter(|(at, _)| !said_frames.contains(all[*at].id))
        .collect();
    let unsaid_grid = Grid::new(unsaid.iter().map(|(_, rect)| *rect), 1.0);
    let frame_of = |id: &str, element: Option<usize>, rect: &Rect| -> Option<usize> {
        let is = |frames: &[(usize, Rect)], one: usize| all[frames[one].0].id == id;
        if let Some(round) = frame_grid.smallest_holding(rect, |one| is(&frame_shapes, one)) {
            return Some(own_frames.len() + round);
        }
        // Figures grouped as one stand where the first of them does.
        let one = match id.strip_prefix("group:") {
            Some(group) => figures.get(group).map(|held| held[0]),
            None => element,
        };
        let own = one
            .and_then(|at| all[at].text("frameId"))
            .filter(|own| *own != id)
            .and_then(|own| frame_at.get(own));
        if let Some(own) = own {
            return Some(*own);
        }
        let lies = unsaid_grid.smallest_holding(rect, |one| is(&unsaid, one))?;
        frame_at.get(all[unsaid[lies].0].id).copied()
    };
    let mut members: Vec<Vec<String>> = vec![Vec::new(); framed.len()];
    for card in &boxes {
        if let Some(frame) = frame_of(&card.id, card.element, &card.rect) {
            members[frame].push(ids[&card.id].clone());
        }
    }
    let frames: Vec<Frame> = framed
        .iter()
        .zip(members)
        .enumerate()
        .map(|(n, ((at, rect), members))| {
            let (e, id) = (&all[*at], &frame_ids[n]);
            let own = is_frame(e.kind);
            let said = if own {
                lines(e.text_or_empty("name"))
            } else {
                label_of(e.id)
            };
            let parent = if own {
                None
            } else {
                frame_of(e.id, Some(*at), rect)
            };
            layout.insert(id.clone(), rect.json());
            // The colour of its outline, else of its fill, where either is one.
            let colour = if own {
                None
            } else {
                nearest_line_colour(e.text_or_empty("strokeColor"))
                    .or_else(|| nearest_line_colour(e.text_or_empty("backgroundColor")))
            };
            let said = said.join(" ");
            let name = match (said.is_empty(), own) {
                (false, _) => said,
                (true, true) => "Frame".into(),
                (true, false) => "Group".into(),
            };
            Frame {
                parent,
                members,
                value: Fields::default()
                    .set("id", id.as_str())
                    .set("name", name)
                    .maybe("parent", parent.map(|up| frame_ids[up].as_str()))
                    .maybe("colour", colour),
            }
        })
        .collect();
    let used = used_frames(&frames);
    let frame_count = frames.len();
    let kept: Vec<Value> = frames
        .into_iter()
        .zip(used)
        .filter(|(_, used)| *used)
        .map(|(frame, _)| frame.value.set("members", frame.members).done())
        .collect();

    let came: HashSet<&str> = boxes.iter().map(|card| card.id.as_str()).collect();
    let count =
        |wanted: &dyn Fn(&Element) -> bool| loose.iter().filter(|at| wanted(&all[**at])).count();
    let gone = |kinds: &'static [&'static str]| {
        count(&|e| kinds.contains(&e.kind) && !came.contains(e.id))
    };
    // The looks of a shape or a text Drillgram has no place for.
    let shown: HashSet<&str> = boxes
        .iter()
        .filter(|card| card.drawn.is_none())
        .map(|card| card.id.as_str())
        .chain(frame_shapes.iter().map(|(at, _)| all[*at].id))
        .collect();
    let looked = |wanted: &dyn Fn(&Element) -> bool| {
        count(&|e| {
            let of = e.text("containerId").filter(|_| e.kind == "text");
            (shown.contains(e.id) || of.is_some_and(|of| shown.contains(of))) && wanted(e)
        })
    };
    let outlined = |e: &Element| shape_of(e.kind).is_some() && e.kind != "stickynote";
    let left = [
        left_out(gone(&["freedraw"]), "free drawing", "free drawings"),
        left_out(gone(&["image"]), "image", "images"),
        left_out(gone(&["embeddable", "iframe"]), "embed", "embeds"),
        left_out(
            gone(&["arrow", "line"]).saturating_sub(relationships.len()),
            "arrow or line that joins no two shapes",
            "arrows or lines that join no two shapes",
        ),
        left_out(frame_count - kept.len(), "empty frame", "empty frames"),
        left_out(
            count(&|e| !is_known(e.kind)),
            "element of a kind Drillgram does not read",
            "elements of a kind Drillgram does not read",
        ),
        left_out(
            looked(&|e| outlined(e) && !holders.contains(e.id) && e.is_coloured()),
            "outline colour",
            "outline colours",
        ),
        left_out(
            looked(&|e| outlined(e) && e.dash().is_some()),
            "dashed outline",
            "dashed outlines",
        ),
        left_out(
            looked(&|e| e.kind == "text" && e.is_coloured()),
            "text colour",
            "text colours",
        ),
        left_out(
            looked(&|e| e.is_turned()),
            "rotated shape",
            "rotated shapes",
        ),
        left_out(
            to_frame,
            "arrow to a frame (kept as drawn: a frame takes no connection)",
            "arrows to a frame (kept as drawn: a frame takes no connection)",
        ),
    ];
    let elements: Vec<Value> = elements.into_iter().map(Fields::done).collect();
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", elements)
        .set("relationships", relationships)
        .maybe("frames", (!kept.is_empty()).then_some(kept))
        .set(
            "layout",
            Fields::default()
                .set("boxes", layout)
                .set("lines", Vec::<Value>::new())
                .done(),
        )
        .done();
    (diagram, left.into_iter().flatten().collect())
}

/// Whether a place is in a rectangle grown by `by`.
fn near(r: &Rect, p: Point, by: f64) -> bool {
    p.x >= r.x - by && p.x <= r.x + r.width + by && p.y >= r.y - by && p.y <= r.y + r.height + by
}

/// The smaller of two of a grid, the first of two as large.
fn smaller(grid: &Grid, best: usize, other: usize) -> usize {
    if grid.rect(other).area() < grid.rect(best).area() {
        other
    } else {
        best
    }
}

/// How much two rectangles cover of each other.
fn shared(a: &Rect, b: &Rect) -> f64 {
    let along = |a: f64, a_size: f64, b: f64, b_size: f64| {
        ((a + a_size).min(b + b_size) - a.max(b)).max(0.0)
    };
    along(a.x, a.width, b.x, b.width) * along(a.y, a.height, b.y, b.height)
}

/// A card as a box of the diagram; `label_of` its label as written, and whether it is a stack.
fn box_of(
    card: &Card,
    id: &str,
    all: &[Element],
    by_id: &HashMap<&str, usize>,
    label_of: impl Fn(&str) -> (Vec<String>, bool),
) -> Fields {
    let made = |name: String| {
        Fields::default()
            .set("id", id)
            .set("kind", "box")
            .set("name", name)
    };
    // The name is the first line that says something; a sign before it (an emoji, a brace) is kept
    // in the description, before the rest.
    let named = |said: &[String]| said.iter().position(|line| says(line));
    if let Some(drawn) = &card.drawn {
        // Figures kept as drawn are named by all their caption says ("File Writer" over two lines).
        let from = &drawn.said[named(&drawn.said).unwrap_or(0)..];
        let name = if from.is_empty() {
            let kind = by_id.get(card.id.as_str()).map(|at| all[*at].kind);
            if kind.is_some_and(inherited) {
                give_up("an element of the type of what every object of JavaScript has");
            }
            match kind {
                Some("image") => "Image",
                Some("arrow") => "Arrow",
                Some("line") => "Line",
                _ => "Drawing",
            }
            .to_owned()
        } else {
            from.join(" ")
        };
        let svg = Fields::default()
            .set("width", number(num(card.rect.width)))
            .set("height", number(num(card.rect.height)))
            .set("parts", drawn.parts.clone())
            .done();
        return made(name).set("svg", svg);
    }
    let Some(at) = card.element else {
        return made(String::new());
    };
    let e = &all[at];
    let (written, is_stack) = if e.kind == "text" {
        (written(e.said()), false)
    } else {
        label_of(&card.id)
    };
    let said: Vec<String> = written
        .iter()
        .filter(|line| !line.is_empty())
        .cloned()
        .collect();
    let first = named(&said);
    let name = match said.get(first.unwrap_or(0)) {
        Some(name) => name.clone(),
        None if only_connected(e.kind) && e.is_true("link") => e.text_or_empty("link").to_owned(),
        None => unnamed(e.kind).to_owned(),
    };
    // A sticky note shows its text alone, all of it (J69). Another's description is what follows
    // its name, with the gaps between its paragraphs; the signs before the name come first.
    let description = if said.is_empty() {
        None
    } else if e.kind == "stickynote" {
        Some(written.join("\n"))
    } else {
        let after = written
            .iter()
            .position(|line| *line == name)
            .map_or(0, |at| at + 1);
        let mut rest: Vec<&str> = said[..first.unwrap_or(0)]
            .iter()
            .map(String::as_str)
            .collect();
        let follows = written[after..].iter().map(String::as_str);
        rest.extend(follows.skip_while(|line| line.is_empty()));
        (!rest.is_empty()).then(|| rest.join("\n"))
    };
    let shape = match e.kind {
        "text" => Some("text"),
        _ if is_stack => Some("processes"),
        kind => shape_of(kind).flatten(),
    };
    let fill = (e.kind != "text")
        .then(|| nearest_fill_colour(e.text_or_empty("backgroundColor")))
        .flatten();
    made(name)
        .maybe("description", description.as_deref().map(markdown))
        .maybe("drawnText", description.map(|_| true))
        .maybe("shape", shape)
        .maybe("fill", fill)
}

/// `readExcalidraw`: a drawing or a copy read for the import, with what it leaves out.
pub(super) fn read(text: &str) -> Result<Read, Stop> {
    let scene = scene(text)?;
    let kind = scene.get("type");
    let elements = scene
        .get("elements")
        .and_then(Value::as_array)
        .filter(|_| {
            kind.is_none_or(|kind| {
                matches!(kind.as_str(), Some("excalidraw" | "excalidraw/clipboard"))
            })
        })
        .ok_or_else(|| Stop::whole(NO_DRAWING))?;
    let elements: Vec<Element> = elements.iter().filter_map(Element::read).collect();
    let (diagram, left) = drawing(elements, scene.get("files").and_then(Value::as_object));
    if diagram["elements"].as_array().is_none_or(Vec::is_empty) {
        return Err(Stop::whole(NOTHING));
    }
    let report = drawn::report(&diagram, &left, "drawing");
    Ok(Read {
        diagram,
        left,
        from: "Excalidraw",
        report,
    })
}
