//! The picture of a view a live canvas is painted from (#116, #119), as apps/web's
//! `pictureOfView` (`scene/picture.ts`) gives it: the display list's items in the view's own
//! coordinates, in pieces. A piece is what one thing of the view draws, a card, a line, a frame,
//! with its id, what it is, its name for who does not see it, the room it takes and where it is
//! taken hold of: what a painter needs to change one thing alone, and what a press, a pointer, a
//! selection or a reader of the page finds. The title, the key and what is left off are the page's own.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use serde_json::Value;

use crate::event::Applied;
use crate::frames::Rect;
use crate::js::{number_string, value_string};
use crate::model::{Point, Workspace};
use crate::scene::cards::CardData;
use crate::scene::frame_lines::BoundaryLine;
use crate::scene::frames::{Boundary, Enclosure, Routes, Tether, framed_of};
use crate::scene::geometry::{js_max, js_min};
use crate::scene::interaction::{Direction, LaidBox, message_points};
use crate::scene::key::{drawn_as_classifier, drawn_as_sysml};
use crate::scene::lines::ViewLine;
use crate::scene::{
    Scene, SceneCard, SceneConnector, SceneGroup, SceneInput, SceneInteraction, SceneTiming,
    ViewParts, scene_and_lines, tethers_of_parts, view_parts_of,
};
use crate::text::roles::{Family, Role};

use super::cards::{card_items, drawn_as_object, is_port};
use super::frame_names::AS_NEAR;
use super::hit::text_room;
use super::notation::sysml_corners;
use super::parts::{interaction_items, timing_items};
use super::{
    Arrowhead, Drawing, Font, Item, Live, Measure, credits_of, lifeline_item, lines, tether_items,
    token,
};

/// A box on the plane.
pub type Area = Rect;

/// What one thing of a view draws (`Piece`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Piece {
    /// Its own in the picture, and the same after a change: "card:shop", "line:c3".
    pub id: String,
    /// What it belongs to (`PieceOf`): a card, a line, the frame.
    pub of: &'static str,
    /// The id in the workspace of what it draws; the card's of a line to the frame, the lifeline's
    /// of what stands on one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thing: Option<String>,
    /// What it is called, for who does not see it: "Shop", "Customer to Shop: Buys from".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// All the room it paints, or a little more.
    #[serde(rename = "box")]
    pub room: Area,
    /// The box itself, without what stands out of it: a card's, a frame's, a group's.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rect: Option<Area>,
    /// The sides of a card a line is drawn from by hand.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub handles: Option<[&'static str; 1]>,
    /// Under a perspective it has no tag of its group (J12).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub faded: Option<bool>,
    /// What more it is, for a reader to find it by.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Data>,
    /// How it is drawn, where that is another way than near (`levels.rs`): of one piece the same
    /// means drawn the same.
    #[serde(rename = "as", skip_serializing_if = "Option::is_none")]
    pub drawn_as: Option<String>,
    /// It says that in a moment and not all of it yet (`far_places.rs`): who has it painted leaves it
    /// as it is till then.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub soon: Option<bool>,
    /// What it paints, from back to front.
    pub items: Vec<Item>,
}

type Data = IndexMap<&'static str, String>;

/// A view as a live canvas paints it (`Picture`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Picture {
    pub title: String,
    /// The custom icons it may draw, whose they are and under what licence (#104).
    pub credits: Vec<String>,
    /// The arrowheads its lines end in.
    pub arrowheads: Vec<Arrowhead>,
    /// From back to front.
    #[serde(serialize_with = "pieces_alone")]
    pub pieces: Vec<Drawn>,
}

/// A piece as it is drawn, and what it was drawn from, for the next picture to take it over where
/// that is the same: drawing a card again costs more than comparing it.
#[derive(Clone, Debug, PartialEq)]
pub struct Drawn {
    pub piece: Rc<Piece>,
    from: From,
}

/// What a piece was drawn from.
#[derive(Clone, Debug, PartialEq)]
enum From {
    Card(Box<SceneCard>),
    Connector(Box<(Connector, SceneConnector)>),
    Group(Box<SceneGroup>),
    /// The opened box's.
    Frame(Box<Boundary>),
    /// Few and quickly drawn: always anew.
    Else,
}

impl Drawn {
    /// The card it draws, a port or a note too.
    pub(super) fn card(&self) -> Option<&SceneCard> {
        match &self.from {
            From::Card(card) => Some(card),
            _ => None,
        }
    }

    /// The line or the message it draws: what is known of it, and as it is drawn.
    pub(super) fn connector(&self) -> Option<&(Connector, SceneConnector)> {
        match &self.from {
            From::Connector(of) => Some(of),
            _ => None,
        }
    }

    /// The frame round cards it draws.
    pub(super) fn group(&self) -> Option<&SceneGroup> {
        match &self.from {
            From::Group(group) => Some(group),
            _ => None,
        }
    }

    /// The opened box's frame, where it draws that.
    pub(super) fn boundary(&self) -> Option<&Boundary> {
        match &self.from {
            From::Frame(frame) => Some(frame),
            _ => None,
        }
    }

    /// The path of the line it draws.
    pub(super) fn path(&self) -> Option<&str> {
        self.connector().map(|of| &*of.1.path)
    }
}

fn pieces_alone<S: Serializer>(pieces: &[Drawn], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(pieces.iter().map(|drawn| &*drawn.piece))
}

/// How far a line's ends, its arrow, a diamond, a triangle, reach out of its points (`ENDS`).
const ENDS: f64 = 20.0;
/// How far under its middle a text stands, in its own size: half of what Geist reaches over its
/// line and under it.
const UNDER_MIDDLE: f64 = 0.355;
/// Half a line's width, and a hair for what is rounded (`EDGE`).
const EDGE: f64 = 2.0;
/// How far a note's shadow reaches out of it, at its foot (`NOTE_SHADE`).
const NOTE_SHADE: f64 = 7.0;

/// What is taken of the plane (`Extent`).
#[derive(Clone, Copy)]
struct Extent {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl Extent {
    const NONE: Extent = Extent {
        left: f64::INFINITY,
        top: f64::INFINITY,
        right: f64::NEG_INFINITY,
        bottom: f64::NEG_INFINITY,
    };

    fn add(&mut self, x: f64, y: f64, width: f64, height: f64, more: f64) {
        self.left = js_min(self.left, x - more);
        self.top = js_min(self.top, y - more);
        self.right = js_max(self.right, x + width + more);
        self.bottom = js_max(self.bottom, y + height + more);
    }

    fn of(area: Area, more: f64) -> Extent {
        let mut extent = Extent::NONE;
        extent.add(area.x, area.y, area.width, area.height, more);
        extent
    }

    fn along(points: &[Point], more: f64) -> Extent {
        let mut extent = Extent::NONE;
        for point in points {
            extent.add(point.x, point.y, 0.0, 0.0, more);
        }
        extent
    }

    fn area(&self) -> Area {
        Area {
            x: self.left,
            y: self.top,
            width: self.right - self.left,
            height: self.bottom - self.top,
        }
    }

    /// `reach`: what items take of the plane, but for their paths, which their piece's own room
    /// holds. `at` and `scale`: where the group they are in stands.
    fn reach(&mut self, items: &[Item], at: Point, scale: f64) {
        for item in items {
            let of = |value: Option<f64>| value.unwrap_or(0.0);
            let (x, y, width, height) = match item.kind {
                "rect" | "image" => (of(item.x), of(item.y), of(item.width), of(item.height)),
                "circle" => {
                    let r = of(item.r);
                    (of(item.cx) - r, of(item.cy) - r, 2.0 * r, 2.0 * r)
                }
                "line" => {
                    let (x1, x2) = (of(item.x1), of(item.x2));
                    let (y1, y2) = (of(item.y1), of(item.y2));
                    (
                        js_min(x1, x2),
                        js_min(y1, y2),
                        (x2 - x1).abs(),
                        (y2 - y1).abs(),
                    )
                }
                "shape" => {
                    let size = 24.0 * of(item.scale);
                    let at = item.at.unwrap_or_default();
                    (at.x, at.y, size, size)
                }
                "text" => {
                    let room = text_room(item);
                    (room.x, room.y, room.width, room.height)
                }
                "group" => {
                    let from = item.at.unwrap_or_default();
                    let at = Point {
                        x: at.x + from.x * scale,
                        y: at.y + from.y * scale,
                    };
                    let scale = scale * item.scale.unwrap_or(1.0);
                    // What is cut off is not painted.
                    match &item.clip {
                        Some(clip) => {
                            let seen = Item::rect(clip.x, clip.y, clip.width, clip.height);
                            self.reach(&[seen], at, scale);
                        }
                        None => self.reach(item.items.as_deref().unwrap_or_default(), at, scale),
                    }
                    continue;
                }
                _ => continue,
            };
            self.add(
                at.x + x * scale,
                at.y + y * scale,
                width * scale,
                height * scale,
                EDGE,
            );
        }
    }
}

/// The role of the font an item is drawn in, upright, a slanted face being as wide. Every text of
/// a picture is in one or brings its width along (`picture.spec.ts`).
fn role_of(font: &Font) -> Option<Role> {
    let family = match font.family {
        Some("mono") => Family::Mono,
        _ => Family::Sans,
    };
    Role::of(crate::text::Font {
        family,
        weight: font.weight.unwrap_or(400.0) as u16,
        size: font.size,
    })
}

/// The pieces of a picture put together, each with an id of its own, its texts measured and its
/// room (`Pieces`).
struct Pieces<'d, 'a> {
    drawing: &'d Drawing<'a>,
    pieces: Vec<Drawn>,
    taken: HashSet<String>,
    /// The pieces of the picture before, by id, where it was drawn with the same.
    before: HashMap<&'d str, &'d Drawn>,
}

/// A piece before it is measured: what `Pieces::add` is told of it.
struct Made {
    id: String,
    of: &'static str,
    thing: Option<String>,
    name: Option<String>,
    room: Extent,
    rect: Option<Area>,
    handles: Option<[&'static str; 1]>,
    faded: Option<bool>,
    data: Option<Data>,
    items: Vec<Item>,
}

impl Made {
    fn new(id: impl Into<String>, of: &'static str, room: Extent, items: Vec<Item>) -> Made {
        Made {
            id: id.into(),
            of,
            thing: None,
            name: None,
            room,
            rect: None,
            handles: None,
            faded: None,
            data: None,
            items,
        }
    }

    /// A piece with a box of its own.
    fn boxed(id: impl Into<String>, of: &'static str, rect: Area, items: Vec<Item>) -> Made {
        Made {
            rect: Some(rect),
            ..Made::new(id, of, Extent::of(rect, EDGE), items)
        }
    }

    fn thing(mut self, thing: impl Into<String>) -> Made {
        self.thing = Some(thing.into());
        self
    }

    fn name(mut self, name: impl Into<String>) -> Made {
        self.name = Some(name.into());
        self
    }

    fn data(mut self, data: Data) -> Made {
        self.data = Some(data);
        self
    }
}

impl Pieces<'_, '_> {
    fn add(&mut self, made: Made) {
        self.add_as(made, From::Else);
    }

    fn add_as(&mut self, made: Made, from: From) {
        let id = self.own(made.id.clone());
        let piece = self.finished(id, made);
        self.put(piece, from);
    }

    /// The piece called `id` drawn from this: the one of the picture before, or made anew.
    fn add_from(&mut self, id: String, from: From, make: impl FnOnce(&Self, &From) -> Made) {
        let id = self.own(id);
        if let Some(same) = self.before.get(&*id).filter(|before| before.from == from) {
            self.pieces.push((*same).clone());
            return;
        }
        let made = make(self, &from);
        let piece = self.finished(id, made);
        self.put(piece, from);
    }

    fn add_connectors(&mut self, connectors: Vec<(Connector, SceneConnector)>) {
        for drawn in connectors {
            let id = drawn.0.id.clone();
            let from = From::Connector(Box::new(drawn));
            self.add_from(id, from, |made, from| match from {
                From::Connector(of) => connector_made(&of.0, &of.1, made.drawing),
                _ => unreachable!("a line is drawn from a connector"),
            });
        }
    }

    fn add_cards(&mut self, cards: Vec<SceneCard>, locked: bool) {
        for card in cards {
            let id = format!("card:{}", card.id);
            self.add_from(id, From::Card(Box::new(card)), |made, from| match from {
                From::Card(card) => card_made(card, made.drawing, locked),
                _ => unreachable!("a card is drawn from a card"),
            });
        }
    }

    fn put(&mut self, piece: Piece, from: From) {
        let piece = Rc::new(piece);
        self.pieces.push(Drawn { piece, from });
    }

    /// An id no other piece has.
    fn own(&mut self, wanted: String) -> String {
        let mut id = wanted.clone();
        let mut again = 2;
        while !self.taken.insert(id.clone()) {
            id = format!("{wanted} {again}");
            again += 1;
        }
        id
    }

    fn finished(&self, id: String, made: Made) -> Piece {
        let mut items = made.items;
        let room = measured(&mut items, made.room, self.drawing);
        Piece {
            id,
            of: made.of,
            thing: made.thing,
            name: made.name,
            room,
            rect: made.rect,
            handles: made.handles,
            faded: made.faded,
            data: made.data,
            drawn_as: None,
            soon: None,
            items,
        }
    }
}

/// `sized`: items with their texts measured, and all the room they take, `room` at the least.
fn measured(items: &mut [Item], mut room: Extent, drawing: &Drawing) -> Area {
    measure(items, drawing);
    room.reach(items, Point::default(), 1.0);
    room.area()
}

/// `measured`: each run of text with its width, and each on its baseline: where the middle of a font's
/// letters is, every browser and platform says for itself.
fn measure(items: &mut [Item], drawing: &Drawing) {
    for item in items {
        if let (Some(true), Some(y), Some(font)) = (item.middle, item.y, &item.font) {
            item.y = Some(y + UNDER_MIDDLE * font.size);
            item.middle = None;
        } else if let (Some(room), Some("middle"), Some(x)) = (item.room, item.anchor, item.x) {
            // What was cut starts at the left end of its room, in its middle or not.
            item.x = Some(x - room / 2.0);
            item.anchor = Some("start");
        }
        if let Some(inner) = item.items.as_mut() {
            measure(inner, drawing);
        } else if let (None, Some(said), Some(font)) = (item.width, &item.text, &item.font) {
            let width = role_of(font).map(|role| drawing.width(said, role));
            item.width = Some(width.unwrap_or(0.0));
        }
    }
}

/// A piece of a picture as it paints these items instead.
pub(super) fn redrawn(piece: &Piece, mut items: Vec<Item>, drawing: &Drawing) -> Piece {
    let least = Extent::of(piece.rect.unwrap_or(piece.room), EDGE);
    let room = measured(&mut items, least, drawing);
    Piece {
        room,
        items,
        ..piece.clone()
    }
}

fn room_of(group: &SceneGroup) -> Area {
    Area {
        x: group.x,
        y: group.y,
        width: group.width,
        height: group.height,
    }
}

fn area_of(at: &LaidBox) -> Area {
    Area {
        x: at.x,
        y: at.y,
        width: at.width,
        height: at.height,
    }
}

/// What is known of a connector of the scene besides how it is drawn, in the scene's order.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Connector {
    id: String,
    of: &'static str,
    thing: String,
    name: String,
    pub(super) points: Vec<Point>,
    data: Option<Data>,
    /// A message with an open arrowhead, as UML draws all but a call and what destroys.
    open: bool,
}

/// The names of the workspace's boxes by id, or the id of what is none.
#[derive(Default)]
struct Names<'w>(HashMap<&'w str, &'w str>);

impl Names<'_> {
    fn of<'s>(&'s self, id: &'s str) -> &'s str {
        self.0.get(id).copied().unwrap_or(id)
    }
}

/// The lines of a view and its messages, in the order the scene has their connectors.
fn connectors_of(parts: &ViewParts, names: &Names) -> Vec<Connector> {
    let metaclass = |typed: &Option<Value>| {
        let of = typed.as_ref()?.get("metaclass")?;
        Some(value_string(of))
    };
    let mut found = Vec::new();
    for course in &parts.courses {
        let line = &course.line;
        let filled = |said: &Option<String>| said.clone().filter(|said| !said.is_empty());
        let said = filled(&line.label).map_or(String::new(), |label| format!(": {label}"));
        let data = [
            ("colour", filled(&line.colour)),
            ("line", filled(&line.line)),
            ("lifted", line.lifted.then(|| "true".to_string())),
            ("uml", metaclass(&line.uml)),
            ("sysml", metaclass(&line.sysml)),
        ];
        found.push(Connector {
            id: format!("line:{}", line.id),
            of: "line",
            thing: line.id.clone(),
            name: format!("{} to {}{said}", names.of(&line.from), names.of(&line.to)),
            points: course.points.clone(),
            data: Some(said_of(data)),
            open: false,
        });
    }
    let message = |id: &str, from: &str, to: &str, said: &str| Connector {
        id: format!("message:{id}"),
        of: "message",
        thing: id.to_string(),
        name: format!("{} to {}: {said}", names.of(from), names.of(to)),
        points: Vec::new(),
        data: None,
        open: true,
    };
    for m in parts.sequence.iter().flat_map(|s| &s.messages) {
        let direction = if m.x2 < m.x1 { "left" } else { "right" };
        found.push(Connector {
            points: vec![Point { x: m.x1, y: m.y }, Point { x: m.x2, y: m.y }],
            data: Some(said_of([
                ("reply", m.reply.then(|| "true".to_string())),
                ("direction", Some(direction.to_string())),
            ])),
            open: false,
            ..message(&m.id, &m.from, &m.to, &m.label)
        });
    }
    for m in parts.interaction.iter().flat_map(|l| &l.messages) {
        let direction = match m.direction {
            Direction::Left => "left",
            Direction::Right => "right",
            Direction::SelfMessage => "self",
        };
        found.push(Connector {
            points: message_points(m),
            data: Some(said_of([
                ("kind", Some(m.kind.clone())),
                ("direction", Some(direction.to_string())),
            ])),
            open: !matches!(m.kind.as_str(), "sync" | "destroy"),
            ..message(&m.id, &m.from, &m.to, &m.text)
        });
    }
    for m in parts.timing.iter().flat_map(|l| &l.messages) {
        found.push(Connector {
            points: m.points.clone(),
            data: Some(said_of([("kind", Some(m.kind.clone()))])),
            ..message(&m.id, &m.from, &m.to, &m.text)
        });
    }
    found.extend(parts.frame_lines.iter().map(Connector::of_frame_line));
    found
}

impl Connector {
    /// The id of its piece.
    pub(super) fn id(&self) -> &str {
        &self.id
    }

    pub(super) fn of_frame_line(line: &BoundaryLine) -> Connector {
        Connector {
            id: format!("frameLine:{}", line.key),
            of: "frameLine",
            thing: line.other.clone(),
            name: line.says.clone(),
            points: line.points.clone(),
            data: None,
            open: false,
        }
    }
}

/// What is said of a piece, what is not left out.
fn said_of<const N: usize>(said: [(&'static str, Option<String>); N]) -> Data {
    said.into_iter()
        .filter_map(|(key, value)| Some((key, value?)))
        .collect()
}

/// `cardData`: a card's look, for who looks for one: what `data-` says of it on the canvas.
fn card_data(card: &CardData) -> Data {
    let fill = card.fill.clone();
    let note = (card.shape.as_deref() == Some("stickyNote")).then(|| "yellow".to_string());
    let as_sysml = !is_port(card)
        && !drawn_as_classifier(card)
        && !drawn_as_object(card)
        && drawn_as_sysml(card);
    let sysml = card.sysml.as_ref().filter(|_| as_sysml);
    let yes = || "true".to_string();
    said_of([
        ("card-name", Some(card.name.clone())),
        ("fill", fill.or(note)),
        ("sysml", sysml.map(|sysml| sysml_corners(sysml).to_string())),
        ("container", (card.holds == Some(true)).then(yes)),
        ("drawn", card.svg.as_ref().map(|_| yes())),
        (
            "shape",
            card.shape.clone().filter(|shape| !shape.is_empty()),
        ),
    ])
}

/// A view laid out, not drawn yet: its scene, and what in the workspace each part of it is of.
#[derive(Default)]
pub struct LaidOut<'a> {
    pub(super) scene: Scene,
    names: Names<'a>,
    /// Those of the scene, in its order.
    pub(super) connectors: Vec<Connector>,
    /// The ids of its frames of groups, in their order.
    pub(super) groups: Vec<String>,
    /// The boxes its two frames are of: the one around the opened one, and that itself.
    pub(super) around: Option<String>,
    pub(super) about: Option<String>,
    pub(super) tethers: Vec<Tether>,
    lifelines: Vec<Lifeline>,
    pub(super) locked: bool,
    /// The lines of the view, those that are not drawn too.
    lines: Vec<ViewLine>,
}

/// The view of `ws` these parts are of (`view_parts_of`), `ws` with that view opened, laid out: its
/// labels are measured by then.
pub fn laid_out<'a>(ws: &'a Workspace, input: &SceneInput, parts: ViewParts) -> LaidOut<'a> {
    let names = Names(
        ws.model
            .objects
            .iter()
            .map(|o| (o.id.as_str(), o.name.as_str()))
            .collect(),
    );
    let connectors = connectors_of(&parts, &names);
    let groups = parts.groups.iter().map(|group| group.id.clone()).collect();
    let around = parts.enclosure.as_ref().map(|around| around.id.clone());
    let about = framed_of(ws, parts.view).map(|about| about.id.clone());
    let tethers = tethers_of_parts(ws, input, &parts);
    let lifelines = lifelines_of(&parts);
    let (scene, lines) = scene_and_lines(ws, input, parts);
    LaidOut {
        scene,
        names,
        connectors,
        groups,
        around,
        about,
        tethers,
        lifelines,
        locked: input.locked,
        lines,
    }
}

/// The picture of a view, `ws` with it opened, and what it was laid out from; none where the client is
/// to measure its labels first, `waits`.
pub fn picture_of_view(
    ws: &Workspace,
    view: &str,
    input: &SceneInput,
    measure: Measure,
    icons: &HashSet<String>,
    before: &[Drawn],
    waits: &dyn Fn() -> bool,
) -> Applied<Option<(Picture, LaidFrom)>> {
    let parts = view_parts_of(ws, view, input)?;
    let placed_by_sequence = parts.sequence.is_some();
    let (frame, enclosure) = (parts.frame.clone(), parts.enclosure.clone());
    let mut laid = laid_out(ws, input, parts);
    if waits() {
        return Ok(None);
    }
    let from = LaidFrom {
        ws: ws.clone(),
        view: view.to_string(),
        lines: std::mem::take(&mut laid.lines),
        routes: input.routes.clone(),
        frame_routes: input.frame_routes.clone(),
        placed_by_sequence,
        frame,
        enclosure,
    };
    let live = Live {
        icon_title: input.icon_title,
        icon_ratio: input.icon_ratio,
        kindless: false,
        far: None,
    };
    let drawing = Drawing::live(measure, icons, live);
    Ok(Some((picture_of(laid, &drawing, before), from)))
}

/// What a kept picture was laid out from, for a part of it to be laid out again (`held.rs`).
pub struct LaidFrom {
    /// The workspace with the view opened.
    pub(super) ws: Workspace,
    pub(super) view: String,
    pub(super) lines: Vec<ViewLine>,
    pub(super) routes: Routes,
    pub(super) frame_routes: Routes,
    /// Its cards and its frame stand where a sequence puts them (J97).
    pub(super) placed_by_sequence: bool,
    pub(super) frame: Option<Boundary>,
    pub(super) enclosure: Option<Enclosure>,
}

/// `pictureOfView`: a view as a live canvas paints it.
///
/// `before`: the pieces of the picture before, drawn with the same, a lock too; what was drawn from
/// what is the same now is taken over.
pub fn picture_of(laid: LaidOut, drawing: &Drawing, before: &[Drawn]) -> Picture {
    let LaidOut {
        scene,
        names,
        connectors,
        groups,
        around,
        about,
        tethers,
        lifelines,
        locked,
        lines: _,
    } = laid;
    let mut made = Pieces {
        drawing,
        pieces: Vec::new(),
        taken: HashSet::new(),
        before: before
            .iter()
            .map(|drawn| (drawn.piece.id.as_str(), drawn))
            .collect(),
    };
    // As the canvas has them: the fills of groups, the lines, the cards; over those its layer of
    // frames, with their names, and of diagrams; over all of it sticky notes and ports
    // (`ViewCard.zIndex`).
    for (group, id) in scene.groups.iter().zip(&groups) {
        let fill = lines::group_fill(group);
        if let Some(fill) = fill {
            let room = Extent::of(room_of(group), EDGE);
            made.add(Made::new(format!("groupFill:{id}"), "groupFill", room, vec![fill]).thing(id));
        }
    }
    let credits = credits_of(&scene, drawing);
    let drawn = connectors.into_iter().zip(scene.connectors);
    let (lines, others): (Vec<_>, Vec<_>) = drawn.partition(|(one, _)| one.of == "line");
    let (messages, frame_lines): (Vec<_>, Vec<_>) =
        others.into_iter().partition(|(one, _)| one.of == "message");
    made.add_connectors(lines);
    let (over, under): (Vec<_>, Vec<_>) = scene.cards.into_iter().partition(stands_over);
    made.add_cards(under, locked);
    for tether in tethers {
        let room = Extent::along(&[tether.from, tether.to], EDGE);
        let items = tether_items(tether.from, tether.to).into();
        let id = format!("tether:{}", tether.note);
        made.add(Made::new(id, "tether", room, items).thing(tether.note));
    }
    for (group, id) in scene.groups.into_iter().zip(&groups) {
        let style = group.style.as_ref().and_then(|style| style.get("id"));
        let colour = group.colour.clone().filter(|colour| !colour.is_empty());
        let items = vec![lines::group_frame(&group, drawing, None)];
        let piece = Made::boxed(format!("group:{id}"), "group", room_of(&group), items)
            .thing(id)
            .name(format!("Group {}", group.name))
            .data(said_of([
                ("name", Some(group.name.clone())),
                ("style", style.map(value_string)),
                ("colour", colour),
            ]));
        made.add_as(piece, From::Group(Box::new(group)));
    }
    if let Some(frame) = &scene.enclosing {
        let rect = Area {
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
        };
        let items = vec![lines::enclosing_frame(frame, drawing)];
        let mut piece = Made::boxed("enclosing", "enclosing", rect, items).name(&frame.name);
        piece.thing = around;
        made.add(piece);
    }
    if let Some(frame) = scene.boundary {
        let items = lines::boundary(&frame, drawing, Some(AS_NEAR));
        let mut piece = Made::boxed("frame", "frame", frame.rect(), items).name(&frame.name);
        piece.thing = about;
        made.add_as(piece, From::Frame(Box::new(frame)));
    }
    let above = match &scene.interaction {
        Some(interaction) => add_fragments(&mut made, interaction),
        None => Vec::new(),
    };
    if let Some(timing) = &scene.timing {
        add_timing(&mut made, timing, &names);
    }
    for line in &lifelines {
        let mut room = Extent::NONE;
        room.add(line.x, line.top, 0.0, line.bottom - line.top, EDGE);
        let items = vec![lifeline_item(line.x, line.top, line.bottom)];
        made.add(
            Made::new(format!("lifeline:{}", line.id), "lifeline", room, items).thing(&line.id),
        );
    }
    if let Some(interaction) = &scene.interaction {
        add_over(&mut made, interaction, &lifelines, above, &names);
    }
    made.add_connectors(messages);
    for band in scene.timing.iter().flat_map(|timing| &timing.bands) {
        for change in &band.changes {
            let point = Item::circle(change.x, change.y, 5.0)
                .fill(token("canvas"))
                .stroke(token("foreground"))
                .stroke_width(2.0);
            let id = format!("stateChange:{}", change.id);
            made.add(
                Made::new(id, "stateChange", Extent::NONE, vec![point])
                    .thing(&change.id)
                    .name(format!(
                        "State {} of {} at {}",
                        change.state,
                        names.of(&band.id),
                        number_string(change.at)
                    )),
            );
        }
    }
    made.add_connectors(frame_lines);
    made.add_cards(over, locked);
    let mut arrowheads: Vec<Arrowhead> = Vec::new();
    for item in made.pieces.iter().flat_map(|drawn| &drawn.piece.items) {
        if let Some(end) = item.end.as_ref().filter(|end| !arrowheads.contains(end)) {
            arrowheads.push(end.clone());
        }
    }
    Picture {
        credits,
        title: scene.title,
        arrowheads,
        pieces: made.pieces,
    }
}

/// A lifeline, a participant's or a sequence diagram's.
struct Lifeline {
    id: String,
    x: f64,
    top: f64,
    bottom: f64,
    destroyed: bool,
}

fn lifelines_of(parts: &ViewParts) -> Vec<Lifeline> {
    let laid = parts.interaction.iter().flat_map(|l| &l.lifelines);
    let flow = parts.sequence.iter().flat_map(|s| &s.lifelines);
    let laid = laid.map(|l| Lifeline {
        id: l.id.clone(),
        x: l.x,
        top: l.top,
        bottom: l.bottom,
        destroyed: l.destroyed,
    });
    laid.chain(flow.map(|l| Lifeline {
        id: l.id.clone(),
        x: l.x,
        top: l.top,
        bottom: l.bottom,
        destroyed: false,
    }))
    .collect()
}

/// A sequence diagram's fragments; what it has over its lifelines is given back.
fn add_fragments(made: &mut Pieces, interaction: &SceneInteraction) -> Vec<Item> {
    let (under, over) = interaction_items(interaction, made.drawing);
    for (fragment, item) in interaction.fragments.iter().zip(under) {
        let id = value_string(&fragment.id);
        let said = fragment.text.as_deref().filter(|said| !said.is_empty());
        let said = said.map_or(String::new(), |said| format!(" {said}"));
        let operator = value_string(&fragment.operator);
        let rect = area_of(&fragment.at);
        made.add(
            Made::boxed(format!("fragment:{id}"), "fragment", rect, vec![item])
                .thing(id)
                .name(format!("Fragment {operator}{said}")),
        );
    }
    over
}

/// What a sequence diagram has over its lifelines, in the order of `interaction_items`: its
/// activations, the crosses of destroyed lifelines, SysML's event occurrences.
fn add_over(
    made: &mut Pieces,
    interaction: &SceneInteraction,
    lifelines: &[Lifeline],
    over: Vec<Item>,
    names: &Names,
) {
    let mut over = over.into_iter();
    let mut drawn = || over.by_ref().take(1).collect::<Vec<Item>>();
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for activation in &interaction.activations {
        let lifeline = activation.lifeline.as_str();
        let count = counts.entry(lifeline).or_default();
        *count += 1;
        let id = format!("activation:{lifeline}:{count}");
        let rect = area_of(&activation.at);
        made.add(Made::boxed(id, "activation", rect, drawn()).thing(lifeline));
    }
    for line in lifelines.iter().filter(|line| line.destroyed) {
        let mut room = Extent::NONE;
        room.add(line.x, line.bottom, 0.0, 0.0, 9.0);
        let id = format!("destroyed:{}", line.id);
        made.add(Made::new(id, "destroyed", room, drawn()).thing(&line.id));
    }
    for event in &interaction.events {
        let name = value_string(&event.name);
        let id = match &event.message {
            Some((message, end)) => format!("event:{message}:{end}"),
            None => format!("event:{}:{name}", event.lifeline),
        };
        let of = names.of(&event.lifeline);
        made.add(
            Made::new(id, "event", Extent::NONE, drawn())
                .thing(&event.lifeline)
                .name(format!("Event occurrence {name} of {of}")),
        );
    }
}

/// A timing diagram's bands, constraints and axis.
fn add_timing(made: &mut Pieces, timing: &SceneTiming, names: &Names) {
    let mut drawn = timing_items(timing, true).into_iter();
    for (band, item) in timing.bands.iter().zip(drawn.by_ref()) {
        let name = names.of(&band.id);
        made.add(
            Made::boxed(
                format!("timeline:{}", band.id),
                "timeline",
                area_of(&band.at),
                vec![item],
            )
            .thing(&band.id)
            .name(name)
            .data(said_of([
                ("style", Some(value_string(&band.style))),
                ("name", Some(name.to_string())),
            ])),
        );
    }
    let level = |x1: f64, x2: f64, y: f64| {
        let mut room = Extent::NONE;
        room.add(x1, y, x2 - x1, 0.0, 6.0);
        room
    };
    for constraint in &timing.constraints {
        let id = &constraint.id;
        let room = level(constraint.x1, constraint.x2, constraint.y);
        let items = drawn.by_ref().take(1).collect();
        let of = names.of(&constraint.lifeline);
        made.add(
            Made::new(format!("constraint:{id}"), "constraint", room, items)
                .thing(id)
                .name(format!("Constraint {} of {of}", constraint.text)),
        );
    }
    let axis = &timing.axis;
    let room = level(axis.x1, axis.x2, axis.y);
    made.add(Made::new("axis", "axis", room, drawn.collect()));
}

/// Whether a card is drawn over the frames, not under them: a sticky note, a port.
pub(super) fn stands_over(card: &SceneCard) -> bool {
    is_note(&card.data) || is_port(&card.data)
}

fn is_note(card: &CardData) -> bool {
    card.shape.as_deref() == Some("stickyNote")
}

fn card_made(card: &SceneCard, drawing: &Drawing, locked: bool) -> Made {
    let data = &card.data;
    let of = if is_port(data) {
        "port"
    } else if is_note(data) {
        "note"
    } else {
        "card"
    };
    let rect = Area {
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
    };
    let items = card_items(card, drawing);
    let shade = if is_note(data) { NOTE_SHADE } else { 0.0 };
    Made {
        room: Extent::of(rect, EDGE + shade),
        handles: (!locked).then_some(["right"]),
        faded: card.faded.filter(|&faded| faded),
        ..Made::boxed(format!("card:{}", card.id), of, rect, items)
            .thing(&card.id)
            .name(&data.name)
            .data(card_data(data))
    }
}

/// A line or a message as its connector is drawn, a message with UML's arrowhead.
fn connector_made(connector: &Connector, drawn: &SceneConnector, drawing: &Drawing) -> Made {
    let mut items = lines::connector(drawn, drawing, 1.0);
    if connector.open {
        for end in items.iter_mut().filter_map(|item| item.end.as_mut()) {
            end.head = "open";
        }
    }
    let room = Extent::along(&connector.points, ENDS);
    Made {
        data: connector.data.clone(),
        ..Made::new(&connector.id, connector.of, room, items)
            .thing(&connector.thing)
            .name(&connector.name)
    }
}
