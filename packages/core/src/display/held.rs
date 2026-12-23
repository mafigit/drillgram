//! A kept picture while cards of it are held by a hand (#119): dragged, or pulled to another size.
//! What of the picture is otherwise with the cards there is laid out and drawn again, and only that:
//! the cards, their lines, the frames round them, what is tied to them. What a thing says stays as
//! it is kept; only where it is changes, until the cards are let go.
//!
//! `js/__tests__/held.spec.ts` holds it to a slow one that lays the whole view out again
//! (`heldReference.ts`). A step costs what is held and a look at each line of the opened box; what is
//! worked out once for a hand on these cards is `Grab`.

use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use super::changes::Gone;
use super::picture::{
    Area, Connector, Drawn, LaidFrom, LaidOut, Picture, Piece, picture_of, stands_over,
};
use super::{Arrowhead, Drawing};
use crate::boxes::{find_view, is_sticky_note};
use crate::frames::{Rect, sticky_notes};
use crate::js::sort_by;
use crate::model::{Point, Size, View, Workspace};
use crate::opened::enclosing_of;
use crate::quick::{HashMap, HashSet};
use crate::scene::frame_lines::{FrameLine, boundary_lines_of, frame_lines_of, outside_of};
use crate::scene::frames::{
    Boundary, CardBoxes, LabelSize, Route, Routes, Tether, cards_inside, course_along,
    enclosing_frame, frame_around, frame_ports, group_frames_of, lines_inside, within_frame,
};
use crate::scene::geometry::{joins, route_path, tether, tether_to_line};
use crate::scene::lines::ViewLine;
use crate::scene::{SceneCard, SceneEnclosing, SceneGroup, course_drawn, frame_line_connector};
use crate::sysml::port_name_outside;
use crate::uml::{port_place, port_side};
use crate::wasm::RouteRequest;
use crate::work::did;

/// A card held: where the hand has it, its size where that is another one, and where it would land
/// for the lines that are laid to there. One the picture does not show is passed over.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Card {
    card: String,
    at: Point,
    size: Option<Size>,
    lands: Option<Point>,
}

/// Routes laid for the cards where they are held; none where a line has no more.
type Rerouted = IndexMap<String, Option<RouteRequest>>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Asked {
    pub handle: usize,
    pub cards: Vec<Card>,
    #[serde(default)]
    routes: Rerouted,
    #[serde(default)]
    frame_routes: Rerouted,
    pub area: Option<Area>,
    pub zoom: Option<f64>,
    #[serde(default)]
    pub widths: crate::text::ask::GivenWidths,
    #[serde(default)]
    pub forget: bool,
}

/// A piece as it is kept, all of it so far to the right and down.
#[derive(Serialize)]
pub(super) struct Moved<'p> {
    id: &'p str,
    by: Point,
    #[serde(rename = "box")]
    room: Area,
}

/// What of the picture is otherwise (`PictureWhileHeld` of js/pictures.ts).
pub(super) struct Shown<'p> {
    pub moved: Vec<Moved<'p>>,
    pub gone: Vec<Gone<'p>>,
    /// What is another piece than the one kept, or a new one: from back to front, each with the room
    /// it took.
    pub put: Vec<(Rc<Piece>, Option<Area>)>,
    /// The pieces the kept picture has not, each with the one it comes over, by their ids.
    pub after: Vec<(String, String)>,
    /// Those the kept picture has not.
    pub arrowheads: Vec<Arrowhead>,
}

/// What a sticky note or a constraint is tied to.
enum To {
    Card(String),
    Line(usize),
}

/// Cards a frame goes round, of which some are held: the others are what they take together.
#[derive(Default)]
struct Round {
    rest: Vec<Rect>,
    held: Vec<String>,
}

/// What is worked out once for a hand on these cards.
pub(super) struct Grab {
    /// The cards in the hand.
    held: HashSet<String>,
    /// Where the pieces are in the picture, the cards by their own ids, and the lines in the view.
    pieces: HashMap<String, usize>,
    cards: HashMap<String, usize>,
    lines: HashMap<String, usize>,
    /// The ports on the frame of the opened box, which go where it goes, but for one in the hand,
    /// and where on the view each is put.
    ports: Vec<(String, Point)>,
    /// The lines of what is held and of those ports, in their order.
    touched: Vec<usize>,
    /// The frame of the opened box: the cards in it that stay, those that may move, the names of
    /// whose ports count too, and what each line in it takes; none of a view about no box, nor of one
    /// a sequence places.
    frame: Option<InFrame>,
    /// The box around it: its cards.
    around: Round,
    groups: View,
    group_rest: CardBoxes,
    frame_lines: Vec<FrameLine>,
    outside: Vec<(String, Rect)>,
    ties: Vec<(String, To)>,
}

struct InFrame {
    rest: Vec<Rect>,
    near: HashSet<String>,
    inner: HashSet<String>,
    lines: Vec<Vec<Rect>>,
}

/// The places of a list by the names of those in it.
fn places<T>(list: &[T], name: fn(&T) -> Option<&String>) -> HashMap<String, usize> {
    let mut places = HashMap::default();
    for (at, one) in list.iter().enumerate() {
        if let Some(name) = name(one) {
            places.insert(name.clone(), at);
        }
    }
    places
}

/// All that rectangles take together, as its upper left and its lower right corner: a frame round
/// those is the frame round them all.
fn corners(boxes: &[Rect]) -> Vec<Rect> {
    let Some(first) = boxes.first() else {
        return Vec::new();
    };
    let (mut least, mut most) = (first.at(), first.at());
    for b in boxes {
        least = Point {
            x: least.x.min(b.x),
            y: least.y.min(b.y),
        };
        most = Point {
            x: most.x.max(b.x + b.width),
            y: most.y.max(b.y + b.height),
        };
    }
    vec![rect_at(least, NOTHING), rect_at(most, NOTHING)]
}

const NOTHING: Size = Size {
    width: 0.0,
    height: 0.0,
};

fn rect_at(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

fn rect_of(card: &SceneCard) -> Rect {
    Rect {
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
    }
}

/// How far a box went; none where it has another size.
fn went(was: &Rect, now: &Rect) -> Option<Point> {
    (was.width == now.width && was.height == now.height).then_some(Point {
        x: now.x - was.x,
        y: now.y - was.y,
    })
}

const STILL: Point = Point { x: 0.0, y: 0.0 };

/// The picture kept, with what it was laid out from.
#[derive(Clone, Copy)]
pub(super) struct Kept<'k> {
    pub picture: &'k Picture,
    pub from: &'k LaidFrom,
}

impl<'k> Kept<'k> {
    fn view(self) -> &'k View {
        find_view(&self.from.ws, &self.from.view).expect("the view that was drawn")
    }
}

impl Grab {
    pub(super) fn is_of(&self, cards: &[Card]) -> bool {
        let mut shown = 0;
        for Card { card, .. } in cards {
            if self.held.contains(card) {
                shown += 1;
            } else if self.cards.contains_key(card) {
                return false;
            }
        }
        shown == self.held.len()
    }

    pub(super) fn new(kept: Kept, cards: &[Card], label_size: LabelSize) -> Grab {
        let Kept { picture, from } = kept;
        let (ws, view) = (&from.ws, kept.view());
        let mut boxes = CardBoxes::default();
        let mut named: Vec<(&str, &str)> = Vec::new();
        for card in picture.pieces.iter().filter_map(Drawn::card) {
            boxes.insert(card.id.clone(), rect_of(card));
            named.push((&card.id, &card.data.name));
        }
        let mut held = HashSet::default();
        for Card { card, .. } in cards {
            if boxes.contains_key(card) {
                held.insert(card.clone());
            }
        }
        let framed = from.frame.is_some() && !from.placed_by_sequence;
        let mut ports = Vec::new();
        for id in if framed {
            frame_ports(ws, view)
        } else {
            Vec::new()
        } {
            if let Some(at) = view.positions.get(id)
                && boxes.contains_key(id)
                && !held.contains(id)
            {
                ports.push((id.to_string(), *at));
            }
        }
        let moves = |id: &str| held.contains(id) || ports.iter().any(|(port, _)| port == id);
        let mut touched = Vec::new();
        for (at, line) in from.lines.iter().enumerate() {
            let drawn = boxes.contains_key(&line.from) && boxes.contains_key(&line.to);
            if drawn && (moves(&line.from) || moves(&line.to)) {
                touched.push(at);
            }
        }
        let mut around = Round::default();
        if from.enclosure.is_some()
            && let Some((_, members)) = enclosing_of(ws, view)
        {
            let mut rest = Vec::new();
            for id in members {
                match boxes.get(&id) {
                    Some(_) if moves(&id) => around.held.push(id),
                    Some(rect) => rest.push(*rect),
                    None => {}
                }
            }
            around.rest = corners(&rest);
        }
        let (groups, group_rest) = groups_round(kept, view, &boxes, &moves);
        Grab {
            pieces: places(&picture.pieces, |one| Some(&one.piece.id)),
            cards: places(&picture.pieces, |one| Some(&one.card()?.id)),
            lines: places(&from.lines, |line| Some(&line.id)),
            touched,
            frame: framed.then(|| in_frame(kept, view, &boxes, &held, label_size)),
            around,
            groups,
            group_rest,
            frame_lines: match from.frame {
                Some(_) => frame_lines_of(ws, view, &named, &from.lines),
                None => Vec::new(),
            },
            outside: outside_of(ws, view, &boxes),
            ties: ties_of(kept, view, &boxes),
            ports,
            held,
        }
    }
}

/// What the frame of the opened box goes round.
fn in_frame(
    Kept { from, .. }: Kept,
    view: &View,
    boxes: &CardBoxes,
    held: &HashSet<String>,
    label_size: LabelSize,
) -> InFrame {
    let ws = &from.ws;
    let within = within_frame(ws, view);
    let mut stay = CardBoxes::default();
    let (mut near, mut inner) = (held.clone(), HashSet::default());
    for (id, rect) in boxes {
        if within(id) {
            inner.insert(id.clone());
        }
        if !held.contains(id) {
            stay.insert(id.clone(), *rect);
        }
        // The name of a port that stands outside it hangs on the port and on its box.
        if let Some(port) = ws.model.object(id)
            && let Some(owner) = &port.parent
            && boxes.contains_key(owner)
            && (held.contains(id) || held.contains(owner))
            && port_name_outside(port)
        {
            near.insert(id.clone());
            near.insert(owner.clone());
        }
    }
    let mut lines = Vec::new();
    for line in &from.lines {
        let line = std::slice::from_ref(line);
        lines.push(corners(&lines_inside(
            line,
            &within,
            &from.routes,
            label_size,
        )));
    }
    InFrame {
        rest: corners(&cards_inside(ws, &within, &stay)),
        inner,
        near,
        lines,
    }
}

/// The view with the groups alone whose frame may change, each with its cards that may move and two
/// that stand for the others: the corners of what those take.
fn groups_round(
    Kept { picture, from }: Kept,
    view: &View,
    boxes: &CardBoxes,
    moves: &dyn Fn(&str) -> bool,
) -> (View, CardBoxes) {
    let groups = view
        .groups
        .as_ref()
        .map_or(&[][..], |groups| groups.as_slice());
    let notes = sticky_notes(&from.ws);
    let moves = |id: &String| boxes.contains_key(id) && !notes.contains(id) && moves(id);
    let mut changing: HashSet<&str> = HashSet::default();
    for group in groups
        .iter()
        .filter(|group| group.members.iter().any(moves))
    {
        let mut at = Some(group);
        while let Some(group) = at.filter(|group| changing.insert(&group.id)) {
            at = groups
                .iter()
                .find(|one| Some(&one.id) == group.parent.as_ref());
        }
    }
    // The frames in others that stay as they are.
    let mut still = Vec::new();
    for one in picture.pieces.iter().filter(|one| one.piece.of == "group") {
        let id = one.piece.thing.as_ref();
        let group = groups.iter().find(|group| Some(&group.id) == id);
        let group = group.filter(|group| !changing.contains(&*group.id));
        let parent = group.and_then(|group| group.parent.as_ref());
        still.extend(parent.zip(one.piece.rect.as_ref().map(rect_in)));
    }
    let (mut reduced, mut rest) = (View::default(), CardBoxes::default());
    let mut found = Vec::new();
    for group in groups.iter().filter(|group| changing.contains(&*group.id)) {
        let (mut taken, mut members) = (Vec::new(), Vec::new());
        for id in &group.members {
            if moves(id) {
                members.push(id.clone());
            } else if view.positions.contains_key(id) && !notes.contains(id) {
                let shown = boxes.get(id).copied();
                taken.push(shown.unwrap_or_else(|| crate::frames::card_box(view, id)));
            }
        }
        for (parent, rect) in &still {
            if **parent == group.id {
                taken.push(*rect);
            }
        }
        let mut group = group.clone();
        group.members = members;
        for (corner, at) in corners(&taken).into_iter().zip(["least", "most"]) {
            let id = format!("\0{at} {}", group.id);
            rest.insert(id.clone(), corner);
            group.members.push(id);
        }
        for id in &group.members {
            reduced.positions.insert(id.clone(), STILL);
        }
        found.push(group);
    }
    reduced.groups = Some(found.into());
    (reduced, rest)
}

/// What the notes and constraints shown are tied to, in the order of `tethers_of`.
fn ties_of(kept: Kept, view: &View, boxes: &CardBoxes) -> Vec<(String, To)> {
    let ws: &Workspace = &kept.from.ws;
    let mut ties = Vec::new();
    for (note, on) in view.attached.iter().flatten() {
        let shown = boxes.contains_key(note) && boxes.contains_key(on);
        if shown && is_sticky_note(ws.model.object(note)) {
            ties.push((note.clone(), To::Card(on.clone())));
        }
    }
    let connection = |id: &str| {
        let uml = ws.model.object(id)?.uml.as_ref()?;
        let constraint = uml.get("metaclass")?.as_str()? == "Constraint";
        uml.get("connection")?.as_str().filter(|_| constraint)
    };
    for id in boxes.keys() {
        let on = connection(id);
        let at = on.and_then(|on| kept.from.lines.iter().position(|line| line.id == on));
        if let Some(at) = at {
            let line = &kept.from.lines[at];
            if boxes.contains_key(&line.from) && boxes.contains_key(&line.to) {
                ties.push((id.clone(), To::Line(at)));
            }
        }
    }
    ties
}

/// A step: the cards at their places in the hand.
struct Step<'s, 'k> {
    kept: Kept<'k>,
    grab: &'s Grab,
    asked: &'s Asked,
    label_size: LabelSize<'s>,
    /// Where the cards are that are not where they were.
    now: CardBoxes,
    /// Where those would land of whom that is said.
    lands: CardBoxes,
}

/// A line as it runs now.
struct Run<'r> {
    route: Option<Route>,
    from: Rect,
    to: Rect,
    line: &'r ViewLine,
}

impl<'k> Step<'_, 'k> {
    fn piece(&self, id: &str) -> Option<&'k Drawn> {
        Some(&self.kept.picture.pieces[*self.grab.pieces.get(id)?])
    }

    fn card(&self, id: &str) -> Option<&'k SceneCard> {
        self.kept.picture.pieces[*self.grab.cards.get(id)?].card()
    }

    fn was(&self, id: &str) -> Rect {
        rect_of(self.card(id).expect("a card that is shown"))
    }

    fn rect(&self, id: &str) -> Rect {
        self.now.get(id).copied().unwrap_or_else(|| self.was(id))
    }

    /// How far a card went; none of one with another size.
    fn went(&self, id: &str) -> Option<Point> {
        match self.now.get(id) {
            Some(now) => went(&self.was(id), now),
            None => Some(STILL),
        }
    }

    /// Where a line's route has to join a card: where it lands, if that is said.
    fn placed(&self, id: &str) -> Rect {
        let lands = self.lands.get(id).copied();
        lands.unwrap_or_else(|| self.rect(id))
    }

    /// How far a line went with all it is: both its ends the same way, and no route laid anew. The
    /// one place that says so: without it such a line is laid straight from card to card.
    fn went_along(&self, line: &ViewLine) -> Option<Point> {
        if self.asked.routes.contains_key(&line.id) {
            return None;
        }
        let (from, to) = (self.went(&line.from)?, self.went(&line.to)?);
        (from == to).then_some(from)
    }

    /// A line's route now and the boxes it runs between; one that joins its cards no longer is none.
    fn running(&self, at: usize) -> Run<'k> {
        let line = &self.kept.from.lines[at];
        let (from, to) = (self.rect(&line.from), self.rect(&line.to));
        let kept = &self.kept.from.routes;
        let run = |route, from, to| Run {
            route,
            from,
            to,
            line,
        };
        if let Some(by) = self.went_along(line) {
            let along = |p: &Point| Point {
                x: p.x + by.x,
                y: p.y + by.y,
            };
            let gone = kept.get(&line.id).map(|route| Route {
                route: route.route.iter().map(along).collect(),
                label_at: route.label_at.as_ref().map(along),
            });
            return run(gone, from, to);
        }
        let route = rerouted(kept, &self.asked.routes, &line.id);
        let (there, here) = (self.placed(&line.from), self.placed(&line.to));
        match route.filter(|route| joins(&route.route, &there, &here)) {
            Some(route) => run(Some(route), there, here),
            None => run(None, from, to),
        }
    }

    /// The points a line runs through, and where the engine put its label.
    fn course(
        &self,
        Run {
            route,
            from,
            to,
            line,
        }: Run,
    ) -> (Vec<Point>, Option<Point>) {
        let route = route.filter(|route| joins(&route.route, &from, &to));
        let shape_of = |id: &str| self.card(id).and_then(|card| card.data.shape.clone());
        let points = course_along(line, &from, &to, route.as_ref(), &shape_of);
        (points, route.and_then(|route| route.label_at))
    }

    /// The frame of the opened box round its cards and lines where they are now.
    fn frame(&self, touched: &[usize]) -> Option<Boundary> {
        let from = self.kept.from;
        let mut frame = from.frame.clone()?;
        let Some(inside) = &self.grab.frame else {
            return Some(frame);
        };
        let mut boxes = CardBoxes::default();
        for id in &inside.near {
            boxes.insert(id.clone(), self.rect(id));
        }
        let within = |id: &str| inside.inner.contains(id);
        let mut cards = cards_inside(&from.ws, &within, &boxes);
        cards.extend(&inside.rest);
        let mut lines: Vec<Rect> = Vec::new();
        for (at, taken) in inside.lines.iter().enumerate() {
            if touched.binary_search(&at).is_err() {
                lines.extend(taken);
            }
        }
        for &at in touched {
            let run = self.running(at);
            if let Some(route) = run.route {
                let mut routes = Routes::default();
                routes.insert(run.line.id.clone(), route);
                let line = std::slice::from_ref(run.line);
                lines.extend(lines_inside(line, &within, &routes, self.label_size));
            }
        }
        let around = frame_around(&cards, &lines);
        (frame.x, frame.y) = (around.x, around.y);
        (frame.width, frame.height) = (around.width, around.height);
        Some(frame)
    }
}

/// The routes of the kept picture with those asked for in their place.
fn rerouted(kept: &Routes, asked: &Rerouted, key: &str) -> Option<Route> {
    match asked.get(key) {
        Some(route) => route.as_ref().map(|route| Route {
            route: route.route.clone(),
            label_at: route.label_at,
        }),
        None => kept.get(key).cloned(),
    }
}

/// What of a kept picture is otherwise with cards held so.
pub(super) fn held<'k>(
    kept: Kept<'k>,
    grab: &Grab,
    asked: &Asked,
    label_size: LabelSize,
    drawing: &Drawing,
    locked: bool,
) -> Shown<'k> {
    let from = kept.from;
    let mut step = Step {
        kept,
        grab,
        asked,
        label_size,
        now: CardBoxes::default(),
        lands: CardBoxes::default(),
    };
    for held in &asked.cards {
        let id = &held.card;
        let Some(card) = step.card(id) else {
            continue;
        };
        let size = held.size.unwrap_or_else(|| rect_of(card).size());
        step.now.insert(id.clone(), rect_at(held.at, size));
        if let Some(lands) = held.lands {
            step.lands.insert(id.clone(), rect_at(lands, size));
        }
    }
    let mut touched = grab.touched.clone();
    for id in asked.routes.keys() {
        if let Some(at) = grab.lines.get(id)
            && grab.touched.binary_search(at).is_err()
            && step.piece(&format!("line:{id}")).is_some()
        {
            touched.push(*at);
        }
    }
    sort_by(&mut touched, usize::cmp);
    let frame = step.frame(&touched);
    let new_frame = frame.as_ref().map(Boundary::rect);
    let reframed = new_frame != from.frame.as_ref().map(Boundary::rect);
    let mut sides = Vec::new();
    for (id, wanted) in &grab.ports {
        let Some(frame) = new_frame else { continue };
        let size = step.was(id).size();
        let rect = rect_at(port_place(frame, size, *wanted), size);
        sides.push((id, port_side(frame, rect)));
        step.now.insert(id.clone(), rect);
    }

    let mut laid = LaidOut::default();
    laid.locked = locked;
    let mut shown = Changed::default();
    // The cards.
    let mut cards = Vec::new();
    for id in step.now.keys() {
        cards.push(grab.cards[id]);
    }
    sort_by(&mut cards, usize::cmp);
    for card in cards
        .iter()
        .filter_map(|&at| kept.picture.pieces[at].card())
    {
        let rect = step.now[&card.id];
        let side = sides.iter().find(|(id, _)| **id == card.id);
        let side = side.map(|(_, side)| *side).or(card.data.port_side);
        let id = format!("card:{}", card.id);
        match went(&rect_of(card), &rect).filter(|_| side == card.data.port_side) {
            Some(by) => shown.went(&step, &id, by),
            None => {
                let mut card = card.clone();
                (card.x, card.y) = (rect.x, rect.y);
                (card.width, card.height) = (rect.width, rect.height);
                card.data.port_side = side;
                laid.scene.cards.push(card);
            }
        }
    }
    // Their lines.
    let mut courses: Vec<(usize, Vec<Point>)> = Vec::new();
    for at in touched {
        let line = &from.lines[at];
        let id = format!("line:{}", line.id);
        let Some((known, drawn)) = step.piece(&id).and_then(Drawn::connector) else {
            continue;
        };
        did(1);
        if let Some(by) = step.went_along(line) {
            shown.went(&step, &id, by);
            continue;
        }
        let (points, corner) = step.course(step.running(at));
        let label = line.label.as_deref();
        let (path, label_at) = course_drawn(&points, corner, label, label_size);
        let (mut known, mut drawn) = (known.clone(), drawn.clone());
        known.points.clone_from(&points);
        drawn.points.clone_from(&points);
        (drawn.path, drawn.label_at) = (path, Some(label_at));
        courses.push((at, points));
        laid.connectors.push(known);
        laid.scene.connectors.push(drawn);
    }
    // What is tied to them.
    let mut ties = Section::default();
    for (note, to) in &grab.ties {
        let id = format!("tether:{note}");
        let moved = step.went(note);
        let (along, now) = match to {
            To::Card(on) => {
                if moved == Some(STILL) && step.went(on) == Some(STILL) {
                    ties.stays(&step, &id);
                    continue;
                }
                let along = moved.filter(|by| step.went(on) == Some(*by));
                (along, tether(&step.rect(note), &step.rect(on)))
            }
            To::Line(at) => {
                let line = &from.lines[*at];
                let course = courses.binary_search_by_key(at, |(at, _)| *at);
                let course = course.ok().map(|found| &courses[found].1);
                let by = match course {
                    Some(_) => None,
                    None => step.went_along(line),
                };
                if moved == Some(STILL) && by == Some(STILL) {
                    ties.stays(&step, &id);
                    continue;
                }
                let along = moved.filter(|moved| by == Some(*moved));
                let points = match course {
                    Some(points) => points.clone(),
                    None => step.course(step.running(*at)).0,
                };
                let middle = route_path(&points);
                let middle = Point {
                    x: middle.label_x,
                    y: middle.label_y,
                };
                (along, tether_to_line(&step.rect(note), middle))
            }
        };
        if let Some(by) = along {
            ties.stays(&step, &id);
            shown.went(&step, &id, by);
        } else if let Some((from, to)) = now {
            ties.is_there(&step, id, &mut shown);
            laid.tethers.push(Tether {
                note: note.clone(),
                from,
                to,
            });
        } else {
            shown.goes(&step, &id);
        }
    }
    let below_ties = |one: &Drawn| match one.card() {
        Some(card) => !stands_over(card),
        None => matches!(one.piece.of, "groupFill" | "line"),
    };
    let pieces = &kept.picture.pieces;
    if let Some(first) = ties.first {
        let below = pieces.iter().take_while(|one| below_ties(one)).last();
        shown.comes_over(first, below);
    }
    // The frames of groups.
    let mut boxes = grab.group_rest.clone();
    for id in grab
        .groups
        .positions
        .keys()
        .filter(|id| !id.starts_with('\0'))
    {
        boxes.insert(id.clone(), step.rect(id));
    }
    let frames = match &grab.groups.groups {
        Some(groups) if !groups.is_empty() => {
            group_frames_of(&grab.groups, &boxes, &HashSet::default())
        }
        _ => Vec::new(),
    };
    for group in frames {
        let was = step
            .piece(&format!("group:{}", group.id))
            .and_then(|drawn| drawn.piece.rect);
        let by = was.and_then(|was| went(&rect_in(&was), &group.rect));
        if let Some(by) = by {
            for of in ["group", "groupFill"] {
                shown.went(&step, &format!("{of}:{}", group.id), by);
            }
            continue;
        }
        laid.groups.push(group.id.clone());
        laid.scene.groups.push(SceneGroup::from(group));
    }
    // The frame of the opened box, and the box around it.
    if let (Some(frame), Some(now), Some(was)) = (&frame, new_frame, &from.frame)
        && reframed
    {
        match went(&was.rect(), &now) {
            Some(by) => shown.went(&step, "frame", by),
            None => {
                laid.scene.boundary = Some(frame.clone());
                laid.about = step
                    .piece("frame")
                    .and_then(|drawn| drawn.piece.thing.clone());
            }
        }
    }
    if let (Some(around), Some(frame)) = (&from.enclosure, new_frame) {
        let mut cards = grab.around.rest.clone();
        for id in &grab.around.held {
            cards.push(step.rect(id));
        }
        let rect = enclosing_frame(frame, cards);
        match went(&around.rect, &rect) {
            Some(by) => shown.went(&step, "enclosing", by),
            None => {
                let mut around = around.clone();
                around.rect = rect;
                laid.around = Some(around.id.clone());
                laid.scene.enclosing = Some(SceneEnclosing::from(around));
            }
        }
    }
    // The lines to the frame.
    let mut to_frame = Section::default();
    for line in &grab.frame_lines {
        let id = format!("frameLine:{}", line.key);
        let given = asked.frame_routes.contains_key(&line.key);
        if !reframed && !given && step.went(&line.other) == Some(STILL) {
            to_frame.stays(&step, &id);
            continue;
        }
        did(1);
        let other = grab.outside.iter().find(|(id, _)| *id == line.other);
        let outside = other.map(|(id, _)| (id.clone(), step.rect(id)));
        let route = rerouted(&from.frame_routes, &asked.frame_routes, &line.key);
        let mut routes = Routes::default();
        if let Some(route) = route {
            routes.insert(line.key.clone(), route);
        }
        let drawn = new_frame.zip(outside).and_then(|(frame, outside)| {
            let line = std::slice::from_ref(line);
            boundary_lines_of(&frame, &[outside], line, &routes, label_size).pop()
        });
        match drawn {
            Some(drawn) => {
                to_frame.is_there(&step, id, &mut shown);
                laid.scene.connectors.push(frame_line_connector(&drawn));
                laid.connectors.push(Connector::of_frame_line(&drawn));
            }
            None => shown.goes(&step, &id),
        }
    }
    let over = |one: &&Drawn| one.piece.of == "frameLine" || one.card().is_some_and(stands_over);
    if let Some(first) = to_frame.first {
        shown.comes_over(first, pieces.iter().rev().find(|one| !over(one)));
    }

    // Drawn as any picture; what turns out as it was is taken over from the kept one.
    let mut before = Vec::new();
    for line in &laid.connectors {
        before.extend(step.piece(line.id()).cloned());
    }
    let drawn = picture_of(laid, drawing, &before);
    let mut put = Vec::new();
    for Drawn { piece, .. } in drawn.pieces {
        let was = step.piece(&piece.id);
        if was.is_none_or(|was| *was.piece != *piece) {
            put.push((piece, was.map(|was| was.piece.room)));
        }
    }
    let mut arrowheads = Vec::new();
    for end in drawn.arrowheads {
        if !kept.picture.arrowheads.contains(&end) {
            arrowheads.push(end);
        }
    }
    Shown {
        moved: shown.moved,
        gone: shown.gone,
        put,
        after: shown.after,
        arrowheads,
    }
}

fn rect_in(area: &Area) -> Rect {
    Rect {
        x: area.x,
        y: area.y,
        width: area.width,
        height: area.height,
    }
}

/// What is known to be otherwise before anything is drawn.
#[derive(Default)]
struct Changed<'k> {
    moved: Vec<Moved<'k>>,
    gone: Vec<Gone<'k>>,
    after: Vec<(String, String)>,
}

impl<'k> Changed<'k> {
    fn went(&mut self, step: &Step<'_, 'k>, id: &str, by: Point) {
        if by == STILL {
            return;
        }
        if let Some(drawn) = step.piece(id) {
            let room = drawn.piece.room;
            self.moved.push(Moved {
                id: &drawn.piece.id,
                by,
                room: Area {
                    x: room.x + by.x,
                    y: room.y + by.y,
                    ..room
                },
            });
        }
    }

    /// A new piece with none of its kind before it, over this one.
    fn comes_over(&mut self, id: String, below: Option<&Drawn>) {
        if let Some(below) = below {
            self.after.push((id, below.piece.id.clone()));
        }
    }

    fn goes(&mut self, step: &Step<'_, 'k>, id: &str) {
        if let Some(drawn) = step.piece(id) {
            self.gone.push(Gone {
                id: &drawn.piece.id,
                was: drawn.piece.room,
            });
        }
    }
}

/// The pieces of a kind that come and go, in their order: what comes comes over the one before it.
#[derive(Default)]
struct Section {
    last: Option<String>,
    /// One that comes with none of its kind before it.
    first: Option<String>,
}

impl Section {
    /// One that is there as it was, if it was.
    fn stays(&mut self, step: &Step, id: &str) {
        if step.piece(id).is_some() {
            self.last = Some(id.to_string());
        }
    }

    /// One that is there now.
    fn is_there(&mut self, step: &Step, id: String, shown: &mut Changed) {
        if step.piece(&id).is_none() {
            match &self.last {
                Some(last) => {
                    shown.after.push((id.clone(), last.clone()));
                }
                None => self.first = Some(id.clone()),
            }
        }
        self.last = Some(id);
    }
}
