//! How a session's open view is looked at (#119, slice 5): its camera, and what is selected on it.
//! Neither is of the workspace, nor in its history: they are the reader's alone, as in the web,
//! where Vue Flow and `DiagramEditor.vue` have them. The rules on them are the canvas's own
//! (`crate::canvas`); here they are given what the session knows: the cards, the frames and the
//! labels of the open view as its reader sees it.
//!
//! What a change does to them (`settle`, after every change of the session):
//! - Another view opens: its camera is none until the client fits it, as the web shows every
//!   diagram it opens whole; where the reader left it the last time is said beside it (`left`). Cards
//!   it shows too stay selected, by their ids; a line, a message, a fragment let go.
//! - The workspace changes (a tool, undo, redo) or the lens does: the camera stays, and what is
//!   gone from the view leaves the selection. It does not come back selected.
//!
//! One kind of thing is selected at a time.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Fault, Opened, ROOT_VIEW_ID, Session, by_hand, connect, drag, error, item_drag, read};
use crate::canvas::camera::{self, Limits, Padding};
use crate::canvas::cards;
use crate::canvas::deletion::{deletion_of, removal_of};
use crate::canvas::fit::{Camera, FitRoom, Focus, MIN_ZOOM, MIN_ZOOM_NARROW};
use crate::canvas::focus::{ActedOn, Line, focus_of, leaving_with, moving_with};
use crate::canvas::gesture::{Hand, touched, wheeled};
use crate::canvas::labels::label_boxes_of;
use crate::canvas::{Said, key_answer, keys, marks, said};
use crate::display::frame_names::named_frame;
use crate::frames::{Rect, card_box};
use crate::model::{Size, View, Workspace};
use crate::scene::cards::{LaidCards, ViewCard, cards_of_view};
use crate::scene::frames::CardBoxes;
use crate::scene::lines::lines_of_view;
use crate::scene::{ViewParts, perspective_faded_of};
use crate::text::Measure;

/// An item of a sequence or a timing diagram.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub(crate) struct Item {
    #[serde(rename = "type")]
    pub(super) kind: ItemKind,
    pub(super) id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum ItemKind {
    Message,
    Fragment,
    Constraint,
    StateChange,
}

/// What is selected: cards, in the order they are drawn, none of them too; else one line, one line
/// to the opened box's frame, or one item.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Selection {
    Cards(Vec<String>),
    Line(String),
    FrameLine(String),
    Item(Item),
}

impl Selection {
    pub(super) fn cards(&self) -> &[String] {
        match self {
            Selection::Cards(cards) => cards,
            _ => &[],
        }
    }

    fn json(&self) -> Value {
        match self {
            Selection::Cards(cards) => json!({ "cards": cards }),
            Selection::Line(line) => json!({ "cards": [], "line": line }),
            Selection::FrameLine(line) => json!({ "cards": [], "frameLine": line }),
            Selection::Item(item) => json!({ "cards": [], "item": item }),
        }
    }
}

/// The camera and the selection of a session.
#[derive(Clone, Debug)]
pub(crate) struct Look {
    /// The view they are of: the one that was open as the session settled last.
    view: String,
    camera: Camera,
    /// Whether the camera was fitted or set since the view opened.
    placed: bool,
    /// Where the reader left the camera of each view.
    left: HashMap<String, Camera>,
    pub(super) selection: Selection,
    /// The fingers on the canvas and what they hold of the view.
    hand: Option<Hand>,
}

impl Default for Look {
    fn default() -> Look {
        Look {
            view: ROOT_VIEW_ID.to_string(),
            camera: Camera {
                x: 0.0,
                y: 0.0,
                zoom: 1.0,
            },
            placed: false,
            left: HashMap::new(),
            selection: Selection::Cards(Vec::new()),
            hand: None,
        }
    }
}

impl Look {
    pub(super) fn camera(&self) -> Option<Camera> {
        self.placed.then_some(self.camera)
    }

    /// `{camera, left, selection}`: what `session_shown` and every step say.
    pub(super) fn say(&self, into: &mut Value) {
        into["camera"] = json!(self.camera());
        into["left"] = json!(self.left.get(&self.view));
        into["selection"] = self.selection.json();
    }
}

/// What a step makes of the camera and the selection: what is none stays.
#[derive(Default)]
struct Change {
    camera: Option<Camera>,
    selection: Option<Selection>,
    /// Of fingers: what they hold after it.
    hand: Option<Option<Hand>>,
    /// Of a step that fitted: whether all of the diagram is in sight after it (J123).
    whole: Option<bool>,
}

impl Session {
    /// Brings the camera and the selection after a change of the session: see above. A view the
    /// core does not open leaves them as they are.
    pub(super) fn settle(&mut self) {
        let Ok(now) = crate::boxes::open_view(self.history.now(), &self.view) else {
            return;
        };
        let view = crate::boxes::find_view(&now, &self.view)
            .or_else(|| crate::boxes::find_view(&now, ROOT_VIEW_ID));
        let Some(view) = view else { return };
        let look = &mut self.look;
        if view.id != look.view {
            if let Some(camera) = look.camera() {
                look.left.insert(look.view.clone(), camera);
            }
            look.view = view.id.clone();
            look.placed = false;
            // What the fingers held was the view before: they let go of it.
            look.hand = None;
            if !matches!(look.selection, Selection::Cards(_)) {
                look.selection = Selection::Cards(Vec::new());
            }
        }
        let there = match &look.selection {
            Selection::Cards(cards) if cards.is_empty() => return,
            Selection::Cards(cards) => {
                let hidden = read::hidden_of(&now, &self.lens);
                look.selection =
                    Selection::Cards(shown_of(&now, view, &hidden, self.notes_hidden, cards));
                return;
            }
            Selection::Line(line) => {
                let hidden = read::hidden_of(&now, &self.lens);
                line_there(&now, &view.id, &hidden, line)
            }
            Selection::Item(item) => item_there(&now, view, item),
            // Its line is drawn from its card to the frame, whose place is a matter of the scene.
            Selection::FrameLine(line) => {
                let line = line.clone();
                let Ok(opened) = self.opened() else { return };
                let session = &*self;
                crate::text::ask::measured(&[], false, |measure| {
                    frame_line_there(session, &opened, measure, &line)
                })
                .is_ok_and(|(there, _)| there)
            }
        };
        if !there {
            self.look.selection = Selection::Cards(Vec::new());
        }
    }
}

/// Those of `among` the view shows, in the order it draws them (`cardsOfView`): the containers of
/// an interconnection view before what stands in them.
pub(super) fn shown_of(
    ws: &Workspace,
    view: &View,
    hidden: &HashSet<String>,
    notes_hidden: bool,
    among: &[String],
) -> Vec<String> {
    let among: HashSet<&str> = among.iter().map(String::as_str).collect();
    let mut shown: Vec<&str> = ws
        .model
        .objects
        .iter()
        .filter(|o| {
            among.contains(o.id.as_str())
                && view.positions.contains_key(&o.id)
                && !hidden.contains(&o.id)
                && !(notes_hidden && crate::boxes::is_sticky_note(Some(o)))
        })
        .map(|o| o.id.as_str())
        .collect();
    if shown.len() > 1 {
        let nesting = crate::nesting::nested_cards(ws, view);
        if !nesting.is_empty() {
            let depth = |id: &str| crate::nesting::depth_in(&nesting, id);
            crate::js::sort_by(&mut shown, |a, b| depth(a).cmp(&depth(b)));
        }
    }
    shown.into_iter().map(str::to_string).collect()
}

fn line_there(ws: &Workspace, view_id: &str, hidden: &HashSet<String>, line: &str) -> bool {
    lines_of_view(ws, view_id, hidden)
        .iter()
        .any(|one| one.id == line)
}

/// Whether the sequence or the timing diagram of the view draws the item, however wide its words are.
fn item_there(ws: &Workspace, view: &View, item: &Item) -> bool {
    let size = |_: &str| Size {
        width: 0.0,
        height: 0.0,
    };
    let laid = crate::scene::interaction::interaction_laid_of(ws, view, &size);
    if let Ok(Some(laid)) = laid {
        return match item.kind {
            ItemKind::Message => laid.messages.iter().any(|m| m.id == item.id),
            ItemKind::Fragment => laid.fragments.iter().any(|f| f.id == item.id),
            _ => false,
        };
    }
    let Ok(Some(laid)) = crate::scene::timing::timing_laid_of(ws, view, &size) else {
        return false;
    };
    match item.kind {
        ItemKind::Message => laid.messages.iter().any(|m| m.id == item.id),
        ItemKind::Constraint => laid.constraints.iter().any(|c| c.id == item.id),
        ItemKind::StateChange => laid
            .bands
            .iter()
            .any(|band| band.changes.iter().any(|c| c.id == item.id)),
        ItemKind::Fragment => false,
    }
}

fn frame_line_there(session: &Session, opened: &Opened, measure: &Measure, line: &str) -> bool {
    drawn(session, opened, measure)
        .is_ok_and(|drawn| drawn.parts.frame_lines.iter().any(|one| one.key == line))
}

/// The open view as its reader sees it, as far as a step asks for it.
struct Drawn<'o> {
    parts: ViewParts<'o>,
    cards: Vec<Rect>,
    /// The frames around cards, the dashed boundary, the opened box's frame.
    frames: Vec<Rect>,
    labels: Vec<Rect>,
}

fn drawn<'o>(session: &Session, opened: &'o Opened, measure: &Measure) -> Result<Drawn<'o>, Fault> {
    read::with_scene_input(session, opened, measure, |input| {
        let parts = crate::scene::view_parts_of(&opened.workspace, &opened.view_id, input)?;
        let frames = parts
            .groups
            .iter()
            .map(|group| group.rect)
            .chain(parts.enclosure.iter().map(|enclosure| enclosure.rect))
            .chain(parts.frame.iter().map(|frame| frame.rect()))
            .collect();
        Ok(Drawn {
            cards: parts.cards.iter().map(box_of).collect(),
            frames,
            labels: label_boxes_of(&parts, &session.platform.routes, input.label_size),
            parts,
        })
    })
}

fn box_of(card: &ViewCard) -> Rect {
    Rect {
        x: card.position.x,
        y: card.position.y,
        width: card.width,
        height: card.height,
    }
}

impl Drawn<'_> {
    fn card(&self, id: &str) -> Option<Rect> {
        let at = self.parts.cards.iter().position(|card| card.id == id)?;
        Some(self.cards[at])
    }

    /// "Fit to screen": all of it, or the part with the people and the boxes with parts.
    fn fit(&self, canvas: Size, panels: &FitRoom, measure: &Measure) -> crate::canvas::fit::Fit {
        let view = self.parts.view;
        let first = |card: &ViewCard| {
            (card.data.kind == "person" && card.data.uml.is_none())
                || (card.data.opens && card.data.parts > 0)
        };
        let room = FitRoom {
            framed: false,
            said: panels.said.or(Some(camera::SAID)),
            top: crate::overview::interaction_notation(view) == Some("umlSequence"),
            focus: (0..self.cards.len())
                .filter(|at| first(&self.parts.cards[*at]))
                .map(Focus::Card)
                .collect(),
            frames: self.frames.clone(),
            names: (self.parts.groups.iter().cloned())
                .map(|group| named_frame(&group.into(), &|text, role| measure.width(role, text)))
                .collect(),
            ..panels.clone()
        };
        // Where the labels are the diagram, they are drawn at their own size however far out.
        let drawn = view.flow.is_some()
            || crate::communication::is_communication_view(Some(view))
            || self.parts.interaction.is_some()
            || self.parts.timing.is_some()
            || self.parts.sequence.is_some();
        camera::view_showing(
            &self.cards,
            canvas,
            &room,
            &self.frames,
            &self.labels,
            Some(drawn),
        )
    }

    fn all_in_sight(&self, at: Camera, canvas: Size, corner: Option<Size>) -> bool {
        self.cards
            .iter()
            .chain(&self.frames)
            .all(|b| camera::in_sight(b, at, canvas, corner, false))
    }

    /// What stands in the top right corner: a panel, else the minimap while it shows.
    fn corner(&self, at: Camera, canvas: Size, panels: &FitRoom) -> Option<Size> {
        panels.corner.or_else(|| {
            panels
                .minimap
                .filter(|_| !self.all_in_sight(at, canvas, None))
        })
    }

    /// Fitted, and whether all of it is in sight then.
    fn fitted(&self, canvas: Size, panels: &FitRoom, measure: &Measure) -> (Camera, bool) {
        let fit = self.fit(canvas, panels, measure);
        let at = fit.camera();
        let whole = fit.whole || self.all_in_sight(at, canvas, self.corner(at, canvas, panels));
        (at, whole)
    }

    /// `reveal` of CanvasControls.vue: a card just added, or many (`whole`), brought into sight.
    fn revealed(&self, from: Camera, o: &Reveal, measure: &Measure) -> Change {
        let Some(card) = self.card(&o.card) else {
            return Change::default();
        };
        let seen = |at: Camera| {
            let corner = self.corner(at, o.canvas, &o.room);
            if o.whole {
                return self.all_in_sight(at, o.canvas, corner)
                    && o.title.is_none_or(|title| {
                        self.cards
                            .iter()
                            .all(|b| camera::apart(&camera::on_canvas(b, at), &title))
                    });
            }
            let on = camera::on_canvas(&card, at);
            camera::in_sight(&card, at, o.canvas, corner, false)
                && o.panels.iter().all(|panel| camera::apart(&on, panel))
                && self
                    .parts
                    .frame
                    .as_ref()
                    .is_none_or(|b| camera::in_sight(&b.rect(), at, o.canvas, corner, false))
        };
        if seen(from) {
            return Change::default();
        }
        let (at, whole) = self.fitted(o.canvas, &o.room, measure);
        // Too big to show whole at the smallest zoom: the new card is what is shown.
        let alone = !o.whole && !o.fitted && !seen(at);
        Change {
            camera: Some(if alone {
                camera::centred(at, &card, o.canvas)
            } else {
                at
            }),
            whole: Some(whole && !alone),
            ..Change::default()
        }
    }
}

struct Reveal {
    canvas: Size,
    room: FitRoom,
    card: String,
    whole: bool,
    fitted: bool,
    panels: Vec<Rect>,
    title: Option<Rect>,
}

/// These cards selected, of them those the view shows.
fn selected(session: &Session, opened: &Opened, ids: &[String]) -> Change {
    let (ws, view) = (&opened.workspace, opened.view());
    let hidden = read::hidden_of(ws, &session.lens);
    Change {
        selection: Some(Selection::Cards(shown_of(
            ws,
            view,
            &hidden,
            session.notes_hidden,
            ids,
        ))),
        ..Change::default()
    }
}

/// What a step (`LookStep` of js/canvas.ts) makes of the camera or the selection.
fn step(
    session: &Session,
    opened: &Opened,
    what: &str,
    o: &mut Said,
    measure: &Measure,
) -> Result<Result<Change, Fault>, String> {
    let look = &session.look;
    let (ws, view) = (&opened.workspace, opened.view());
    let seen = || drawn(session, opened, measure);
    let hidden = || read::hidden_of(ws, &session.lens);
    let shown = |ids: &[String]| shown_of(ws, view, &hidden(), session.notes_hidden, ids);
    let selected = |ids: Vec<String>| selected(session, opened, &ids);
    // What is not on the view is not selected, and leaves what is.
    let one = |there: bool, selection: Selection| Change {
        selection: there.then_some(selection),
        ..Change::default()
    };
    let moved = |camera: Camera| Change {
        camera: Some(camera),
        ..Change::default()
    };
    Ok(Ok(match what {
        "fit" => {
            let (canvas, room) = (o.of("canvas")?, o.maybe("room")?.unwrap_or_default());
            let (at, whole) = match seen() {
                Ok(drawn) => drawn.fitted(canvas, &room, measure),
                Err(fault) => return Ok(Err(fault)),
            };
            Change {
                whole: Some(whole),
                ..moved(at)
            }
        }
        "centre" => {
            let (canvas, card) = (o.of("canvas")?, o.of::<String>("card")?);
            match seen().map(|drawn| drawn.card(&card)) {
                Ok(Some(card)) => moved(camera::centred(look.camera, &card, canvas)),
                Ok(None) => Change::default(),
                Err(fault) => return Ok(Err(fault)),
            }
        }
        "reveal" => {
            let asked = Reveal {
                canvas: o.of("canvas")?,
                room: o.maybe("room")?.unwrap_or_default(),
                card: o.of("card")?,
                whole: o.maybe("whole")?.unwrap_or(false),
                fitted: o.maybe("fitted")?.unwrap_or(false),
                panels: o.list("panels")?,
                title: o.maybe("title")?,
            };
            match seen() {
                Ok(drawn) => drawn.revealed(look.camera, &asked, measure),
                Err(fault) => return Ok(Err(fault)),
            }
        }
        "minimap" => {
            let (canvas, map, by) = (o.of("canvas")?, o.of("map")?, o.of("by")?);
            let cards: Vec<Rect> = match card_boxes(session, opened, measure) {
                Ok(boxes) => boxes.into_values().collect(),
                Err(fault) => return Ok(Err(fault)),
            };
            let scale = camera::minimap_scale(&cards, look.camera, canvas, map);
            moved(camera::minimap_dragged(look.camera, by, scale))
        }
        "near" => {
            let (canvas, cards) = (o.of("canvas")?, o.list::<String>("cards")?);
            let padding = Padding {
                top: 56.0,
                bottom: o.of("bottom")?,
                left: 24.0,
                right: 24.0,
            };
            let limits = Limits {
                min: least(o)?,
                max: o.maybe("most")?.unwrap_or(1.0),
            };
            let drawn = match seen() {
                Ok(drawn) => drawn,
                Err(fault) => return Ok(Err(fault)),
            };
            let boxes: Vec<Rect> = drawn
                .parts
                .cards
                .iter()
                .filter(|card| cards.contains(&card.id))
                .map(box_of)
                .collect();
            if boxes.is_empty() {
                Change::default()
            } else {
                moved(camera::near(&boxes, canvas, padding, limits))
            }
        }
        "add" => {
            let more = shown(&o.list("cards")?);
            if more.is_empty() {
                Change::default()
            } else {
                let there = look.selection.cards().iter().cloned();
                selected(there.chain(more).collect())
            }
        }
        "press" => {
            let card: String = o.of("card")?;
            let several = o.maybe("several")?.unwrap_or(false);
            if shown(std::slice::from_ref(&card)).is_empty() {
                Change::default()
            } else {
                selected(cards::pressed(look.selection.cards(), &card, several))
            }
        }
        "band" => {
            let band = o.of("band")?;
            let drawn = match seen() {
                Ok(drawn) => drawn,
                Err(fault) => return Ok(Err(fault)),
            };
            let cards = drawn.parts.cards.iter().map(|card| card.id.as_str());
            let taken =
                cards::band_takes(cards.zip(drawn.cards.iter().copied()), band, look.camera);
            selected(taken.into_iter().map(str::to_string).collect())
        }
        "group" => {
            let group: String = o.of("group")?;
            let besides = o.maybe("besides")?.unwrap_or(false);
            let groups = view.groups();
            if groups.iter().any(|one| one.id == group) {
                selected(cards::group_takes(
                    groups,
                    &group,
                    look.selection.cards(),
                    besides,
                ))
            } else {
                Change::default()
            }
        }
        "line" => {
            let line: String = o.of("line")?;
            one(
                line_there(ws, &view.id, &hidden(), &line),
                Selection::Line(line),
            )
        }
        "frameLine" => {
            let line: String = o.of("line")?;
            one(
                frame_line_there(session, opened, measure, &line),
                Selection::FrameLine(line),
            )
        }
        "item" => {
            let item: Item = o.of("item")?;
            one(item_there(ws, view, &item), Selection::Item(item))
        }
        other => return Err(format!("no step is called \"{other}\"")),
    }))
}

/// The smallest zoom there is: a phone's (`narrow`) is smaller.
fn least(o: &mut Said) -> Result<f64, String> {
    Ok(if o.maybe("narrow")?.unwrap_or(false) {
        MIN_ZOOM_NARROW
    } else {
        MIN_ZOOM
    })
}

fn positive(camera: Camera) -> Result<Camera, String> {
    if camera.zoom <= 0.0 {
        return Err(format!("a zoom is more than 0, not {}", camera.zoom));
    }
    Ok(camera)
}

/// A step that asks nothing of the view: as cheap as a finger that pans needs it.
fn at_once(look: &Look, what: &str, o: &mut Said) -> Result<Option<Change>, String> {
    let moved = |camera: Camera| {
        Some(Change {
            camera: Some(camera),
            ..Change::default()
        })
    };
    Ok(match what {
        "camera" => moved(positive(o.of("camera")?)?),
        "zoom" => {
            let limits = Limits {
                min: least(o)?,
                max: camera::MAX_ZOOM,
            };
            moved(o.zoom()?.of(look.camera, o.of("canvas")?, limits))
        }
        "pan" => moved(camera::panned(look.camera, o.of("by")?)),
        "wheel" => {
            let limits = Limits {
                min: least(o)?,
                max: camera::MAX_ZOOM,
            };
            moved(wheeled(look.camera, &o.turn()?, o.of("canvas")?, limits))
        }
        "touch" => {
            let limits = Limits {
                min: least(o)?,
                max: camera::MAX_ZOOM,
            };
            let fingers = o.list("fingers")?;
            let (at, hand) = touched(
                look.camera,
                look.hand.clone(),
                o.of("what")?,
                &fingers,
                limits,
            );
            Some(Change {
                camera: Some(at),
                hand: Some(hand),
                ..Change::default()
            })
        }
        "mark" => {
            let mark = positive(o.of("mark")?)?;
            moved(marks::look_at(mark, o.of("canvas")?))
        }
        "clear" => Some(Change {
            selection: Some(Selection::Cards(Vec::new())),
            ..Change::default()
        }),
        _ => None,
    })
}

/// The cards of the open view as its reader sees them, but where a sequence puts them.
pub(super) fn cards_seen(session: &Session, opened: &Opened) -> Result<Vec<ViewCard>, Fault> {
    let reader = read::reader_of(session, &opened.workspace);
    Ok(cards_of_view(
        &opened.workspace,
        &opened.view_id,
        &reader,
        &LaidCards::default(),
        session.locked,
    )?)
}

/// Where the cards of the open view stand, without what they say: a step of a drag asks for them, and
/// a view may have thousands. A sequence or a timing diagram puts its cards where it draws them, and
/// the ports of the opened box stand on its frame, which is as large as what is shown in it.
pub(super) fn card_boxes(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
) -> Result<CardBoxes, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let as_kept = view.flow.is_none() && view.interaction.is_none();
    if as_kept && crate::scene::frames::frame_ports(ws, view).is_empty() {
        return Ok(placed_boxes(session, opened));
    }
    let drawn = drawn(session, opened, measure)?;
    let ids = drawn.parts.cards.iter().map(|card| card.id.clone());
    Ok(ids.zip(drawn.cards.iter().copied()).collect())
}

/// The cards the open view shows, where it has them.
fn placed_boxes(session: &Session, opened: &Opened) -> CardBoxes {
    let (ws, view) = (&opened.workspace, opened.view());
    let hidden = read::hidden_of(ws, &session.lens);
    let placed: Vec<String> = view.positions.keys().cloned().collect();
    let shown = shown_of(ws, view, &hidden, session.notes_hidden, &placed);
    let boxes = shown.into_iter().map(|id| {
        let b = card_box(view, &id);
        (id, b)
    });
    boxes.collect()
}

/// What the selection fades and lets flow (`focusOf`), and what a perspective fades (J12).
/// `played`: the step of the flow that plays (J13), by its number from 0.
fn focus(session: &Session, opened: &Opened, played: Option<usize>) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let cards = cards_seen(session, opened)?;
    let reader = read::reader_of(session, ws);
    let lines = lines_of_view(ws, &view.id, &reader.hidden);
    let lines: Vec<Line> = lines
        .iter()
        .map(|line| Line {
            id: (&*line.id).into(),
            from: (&*line.from).into(),
            to: (&*line.to).into(),
        })
        .collect();
    let played = played
        .and_then(|at| view.flow.as_ref()?.steps.get(at))
        .and_then(|step| crate::boxes::step_ends(ws, step))
        .map(|(from, to)| Line {
            id: format!("flow {from} {to}").into(),
            from: from.into(),
            to: to.into(),
        });
    let none = Default::default();
    let mut focus = focus_of(
        cards.iter().map(|card| card.id.as_str()),
        session.look.selection.cards(),
        &lines,
        view.attached.as_ref().unwrap_or(&none),
        played.as_ref(),
    );
    let faded = perspective_faded_of(&cards, reader.perspective.as_ref());
    if !faded.is_empty() {
        let already: HashSet<String> = focus.cards.iter().cloned().collect();
        focus.cards.extend(
            cards
                .into_iter()
                .map(|card| card.id)
                .filter(|id| faded.contains(id) && !already.contains(id)),
        );
    }
    Ok(json!(focus))
}

/// The cards of a flow drawn as a sequence that stand where the sequence puts them; none of another view.
pub(super) fn placed_by_sequence(ws: &Workspace, view: &View) -> HashSet<String> {
    let any = |_: &str| Size {
        width: 0.0,
        height: 0.0,
    };
    let sequence = crate::scene::sequence::sequence_of_view(ws, view, &any);
    let cards = sequence.into_iter().flat_map(|sequence| sequence.cards);
    cards.map(|(card, _)| card).collect()
}

/// What an action on the selection is applied to; `card`: the card it is asked on, the first
/// selected unsaid. Nothing on a diagram that is locked.
fn acts(session: &Session, opened: &Opened, card: Option<String>) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let selected = session.look.selection.cards();
    let grouped = selected.iter().any(|id| {
        let groups = view.groups.iter().flatten();
        groups.into_iter().any(|group| group.members.contains(id))
    });
    if session.locked {
        return Ok(
            json!({ "group": [], "grouped": grouped, "leaveOff": [], "move": [], "resize": [] }),
        );
    }
    let stay = placed_by_sequence(ws, view);
    let stays = |id: &str| stay.contains(id);
    let cards: Vec<ActedOn> = cards_seen(session, opened)?
        .into_iter()
        .map(|card| ActedOn {
            selected: selected.contains(&card.id),
            leavable: card.data.leavable,
            draggable: !stays(&card.id),
            id: card.id,
        })
        .collect();
    let on = card.or_else(|| selected.first().cloned());
    let on = on.and_then(|id| cards.iter().find(|card| card.id == id));
    let ports: Vec<&str> = ws
        .model
        .objects
        .iter()
        .filter(|o| crate::uml::is_port(Some(o)))
        .map(|o| o.id.as_str())
        .collect();
    let group = crate::frames::groupable(ws, view, selected)?;
    let mut answer = json!({
        "group": group,
        "grouped": grouped,
        "leaveOff": on.filter(|card| card.leavable).map_or_else(Vec::new, |card| leaving_with(&cards, &card.id)),
        "move": on.map_or_else(Vec::new, |card| moving_with(&cards, &card.id)),
        "resize": selected.iter().filter(|id| !ports.contains(&id.as_str())).collect::<Vec<_>>(),
    });
    if group.is_empty() {
        answer["noGroup"] = json!(no_group(ws, selected));
    }
    Ok(answer)
}

/// Why "Group" takes none of the selection, in the web's words (`groupTitle` of DiagramEditor.vue,
/// without its keys): nothing selected, sticky notes only, or cards from outside the box the view
/// looks into.
fn no_group(ws: &Workspace, selected: &[String]) -> &'static str {
    let notes = crate::frames::sticky_notes(ws);
    if selected.is_empty() {
        "Select the cards to put in a frame first"
    } else if selected.iter().all(|id| notes.contains(id)) {
        "A sticky note stands in no frame."
    } else {
        "Cards outside the frame are grouped on a diagram they are on, not here."
    }
}

/// What Delete does with the selection, or with these `cards` of the view, in the order they are
/// given; `left`: those of them to be left off the view were. Nothing on a diagram that is locked,
/// nor of a line that is none of the model's own (one to the opened box's frame).
fn deletion(
    session: &Session,
    opened: &Opened,
    cards: Option<Vec<String>>,
    left: bool,
) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    if session.locked {
        return Ok(Value::Null);
    }
    let given = match (cards, &session.look.selection) {
        (Some(cards), _) => cards,
        (None, Selection::Cards(cards)) => cards.clone(),
        (None, Selection::Item(item)) => return Ok(json!({ "do": "item", "item": item })),
        (None, Selection::Line(line)) if ws.model.connections.iter().any(|c| c.id == *line) => {
            return Ok(json!({ "do": "line", "line": line }));
        }
        (None, Selection::Line(_) | Selection::FrameLine(_)) => return Ok(Value::Null),
    };
    let hidden = read::hidden_of(ws, &session.lens);
    let there = shown_of(ws, view, &hidden, session.notes_hidden, &given);
    let cards: Vec<String> = given.into_iter().filter(|id| there.contains(id)).collect();
    Ok(match (cards.is_empty(), left) {
        (true, _) => Value::Null,
        (false, true) => removal_of(ws, &view.id, &cards)?,
        (false, false) => deletion_of(ws, &view.id, &cards)?,
    })
}

/// What a key does: with what the client says is open, the open view, its selection and its lock.
fn key(session: &Session, opened: &Opened, o: &mut Said) -> Result<Result<String, Fault>, String> {
    let (ws, view) = (&opened.workspace, opened.view());
    let press = o.press()?;
    let mut at = o.within("where")?;
    let mut place = at.key_place()?;
    if let Some(on) = at.maybe::<String>("card")? {
        let cards = match cards_seen(session, opened) {
            Ok(cards) => cards,
            Err(fault) => return Ok(Err(fault)),
        };
        let card = cards.into_iter().find(|card| card.id == on);
        place.card = card.map(|card| (card.id, card.data.opens));
    }
    let selection = &session.look.selection;
    let groupable = match crate::frames::groupable(ws, view, selection.cards()) {
        Ok(cards) => !cards.is_empty(),
        Err(not) => return Ok(Err(not.into())),
    };
    let before = keys::Before {
        up: crate::navigate::breadcrumb(ws, &view.id).len() > 1,
        locked: session.locked,
        cards: selection.cards().len(),
        groupable,
        item: matches!(selection, Selection::Item(_)),
        ..o.within("open")?.key_before()?
    };
    Ok(Ok(key_answer(keys::key_pressed(&press, &place, &before))))
}

/// `{handle, do, …, widths?, forget?}` → how the open view is looked at after the step:
/// `{camera, left, selection}`, and of a step that fitted `whole`; `{needs}` as `session_tool`, the
/// session as it was. `do: "focus"` → `{cards, edges, flowing}`, `do: "acts"` → `{group, grouped,
/// leaveOff, move, resize, noGroup?}`, `do: "deletion"` and `do: "key"` → what Delete and what a key does
/// (`SelectionDelete`, `KeyAnswered` of js/canvas.ts), nothing changed. `{unported}` where the core does not open the view.
pub fn look_json(input: &str) -> String {
    looked(input).unwrap_or_else(|why| error(format!("no look at a session: {why}")))
}

fn looked(input: &str) -> Result<String, String> {
    let mut o = Said::read(input)?;
    let handle: usize = o.of("handle")?;
    let what: String = o.of("do")?;
    super::with(handle, |session| {
        // As cheap as what is near the hand: what a line needs of the view is kept.
        if connect::STEPS.contains(&what.as_str()) {
            return connect::step_json(session, &what, &mut o);
        }
        if item_drag::STEPS.contains(&what.as_str()) {
            return item_drag::step_json(session, &what, &mut o);
        }
        session.settle();
        if !BY_PAGE.contains(&what.as_str()) {
            // Left out of the canvas build by this one line: nothing else calls `by_client`.
            if cfg!(not(feature = "full")) {
                return Err(format!("no step is called \"{what}\" in this build"));
            }
            return by_client(session, &what, &mut o);
        }
        let opened = match session.opened() {
            Ok(opened) => opened,
            Err(fault) => return Ok(faulted(fault)),
        };
        if what == "sameSizes" {
            return Ok(said(drag::same_sizes(session, &opened, &mut o)?));
        }
        let widths = o.list("widths")?;
        let forget = o.maybe("forget")?.unwrap_or(false);
        match what.as_str() {
            "pull" => by_hand::pull_json(session, &opened, &mut o, &widths, forget),
            "resize" => by_hand::resize_json(session, &opened, &mut o, &widths, forget),
            "drag" => drag::drag_json(session, &opened, &mut o, &widths, forget),
            "drop" => drag::drop_json(session, &opened, &mut o, &widths, forget),
            _ => {
                let change = selected(session, &opened, &o.list("cards")?);
                Ok(session.look_after(change))
            }
        }
    })
    .unwrap_or_else(|| Err(format!("no session {handle}")))
}

/// What a page asks beside the lines and the items (`connect::STEPS`, `item_drag::STEPS`): the canvas
/// build answers no other. The camera, the rest of the selection, the keys and Delete are the page's
/// own code, and here for a client without it.
const BY_PAGE: [&str; 6] = ["select", "sameSizes", "pull", "resize", "drag", "drop"];

/// Every other step.
fn by_client(session: &mut Session, what: &str, o: &mut Said) -> Result<String, String> {
    if let Some(change) = at_once(&session.look, what, o)? {
        return Ok(session.look_after(change));
    }
    let opened = match session.opened() {
        Ok(opened) => opened,
        Err(fault) => return Ok(faulted(fault)),
    };
    let answered = |answer: Result<Value, Fault>| answer.map_or_else(faulted, said);
    match what {
        "focus" => return Ok(answered(focus(session, &opened, o.maybe("played")?))),
        "acts" => return Ok(answered(acts(session, &opened, o.maybe("card")?))),
        "placeable" => {
            return Ok(said(json!(super::offers::placeable(
                &opened.workspace,
                opened.view()
            ))));
        }
        "deletion" => {
            let (cards, left) = (o.maybe("cards")?, o.yes("left")?);
            return Ok(answered(deletion(session, &opened, cards, left)));
        }
        "deletionTitle" => {
            return Ok(said(by_hand::title_of_deletion(session, &opened)));
        }
        "key" => return Ok(key(session, &opened, o)?.unwrap_or_else(faulted)),
        _ => {}
    }
    let widths = o.list("widths")?;
    let forget = o.maybe("forget")?.unwrap_or(false);
    if what == "placeNew" {
        return by_hand::place_new_json(session, &opened, o, &widths, forget);
    }
    let (change, needs) = crate::text::ask::measured(&widths, forget, |measure| {
        step(session, &opened, what, o, measure)
    })?;
    if !needs.is_empty() {
        return Ok(crate::text::ask::needs_json(needs));
    }
    Ok(match change? {
        Ok(change) => session.look_after(change),
        Err(fault) => faulted(fault),
    })
}

pub(crate) fn faulted(fault: Fault) -> String {
    match fault {
        Fault::Unported(why) => json!({ "unported": why }).to_string(),
        fault => error(format!("{fault:?}")),
    }
}

impl Session {
    fn look_after(&mut self, change: Change) -> String {
        let look = &mut self.look;
        if let Some(camera) = change.camera {
            look.camera = camera;
            look.placed = true;
        }
        if let Some(selection) = change.selection {
            look.selection = selection;
        }
        if let Some(hand) = change.hand {
            look.hand = hand;
        }
        let mut now = json!({});
        look.say(&mut now);
        if let Some(whole) = change.whole {
            now["whole"] = json!(whole);
        }
        now.to_string()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::look_json;
    use crate::session::{free_json, open_json, set_json, state_json};

    /// Why "Group" takes none of the selection, in the web's words (`groupTitle` of
    /// DiagramEditor.vue, without its keys): nothing selected; sticky notes only; cards from
    /// outside the box a view looks into. Where some can be grouped there is no why.
    #[test]
    fn acts_say_why_the_selection_cannot_be_grouped_in_the_webs_words() {
        let object = |id: &str, kind: &str| json!({ "id": id, "kind": kind, "name": id });
        let mut web = object("web", "container");
        web["parent"] = json!("shop");
        let mut note = object("note", "box");
        note["shape"] = json!("stickyNote");
        let at = json!({ "x": 0, "y": 0 });
        let base = json!({
            "model": { "objects": [object("shop", "softwareSystem"), web, object("pay", "softwareSystem"), note], "connections": [] },
            "views": [
                { "id": "root", "connections": [], "positions": { "shop": at, "pay": { "x": 400, "y": 0 }, "note": { "x": 0, "y": 300 } } },
                { "id": "inside", "scope": "shop", "connections": [], "positions": { "web": at, "pay": { "x": 400, "y": 0 } } },
            ],
        });
        let answer = |ask: fn(&str) -> String, input: Value| -> Value {
            serde_json::from_str(&ask(&input.to_string())).expect("JSON")
        };
        let handle = answer(open_json, json!({ "base": base }))["handle"].clone();
        let why = |view: &str, cards: Value| -> Value {
            answer(set_json, json!({ "handle": handle, "view": view }));
            answer(
                look_json,
                json!({ "handle": handle, "do": "select", "cards": cards }),
            );
            answer(look_json, json!({ "handle": handle, "do": "acts" }))["noGroup"].clone()
        };
        assert_eq!(
            why("root", json!([])),
            "Select the cards to put in a frame first"
        );
        assert_eq!(
            why("root", json!(["note"])),
            "A sticky note stands in no frame."
        );
        assert_eq!(
            why("root", json!(["note", "shop"])),
            Value::Null,
            "Shop can be grouped"
        );
        assert_eq!(
            why("inside", json!(["pay"])),
            "Cards outside the frame are grouped on a diagram they are on, not here."
        );
        assert_eq!(why("inside", json!(["web"])), Value::Null);
        free_json(&json!({ "handle": handle }).to_string());
    }

    #[test]
    fn what_is_no_step_says_so_and_changes_nothing() {
        let opened: serde_json::Value = serde_json::from_str(&open_json("{}")).unwrap();
        let handle = &opened["handle"];
        let look = |step: &str| look_json(&format!(r#"{{"handle":{handle},{step}}}"#));
        let before = state_json(&format!(r#"{{"handle":{handle}}}"#));
        assert!(look(r#""do":"spin""#).contains(r#"no step is called \"spin\""#));
        assert!(look(r#""do":"fit""#).contains("`canvas` is missing"));
        let still = r#""do":"camera","camera":{"x":0,"y":0,"zoom":0}"#;
        assert!(look(still).contains("a zoom is more than 0, not 0"));
        assert!(look_json(r#"{"handle":77,"do":"clear"}"#).contains("no session 77"));
        let none = r#"{"camera":null,"left":null,"selection":{"cards":[]}}"#;
        assert_eq!(look(r#""do":"press","card":"gone""#), none);
        assert_eq!(state_json(&format!(r#"{{"handle":{handle}}}"#)), before);
        free_json(&format!(r#"{{"handle":{handle}}}"#));
    }
}
