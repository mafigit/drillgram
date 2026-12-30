//! How the lines of a view run, for a client without a layout engine of its own (#112, #119, J201), as
//! apps/web `scene/routes.ts` and `scene/frameLines.ts` have it. What the engine is asked (`asked_of`) is
//! plain data, worked out from the workspace: the cards and the names of frames in the way, each line with
//! its label's size, the frames whose lines the labels keep off, and the lines to the frame of the opened
//! box. Laying them asks no session, so that a client can do it off the thread its canvas is on.

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::boxes::{is_placed, is_sticky_note};
use crate::display::Measure;
use crate::display::frame_names::{boundary_box, boundary_row, group_name_box};
use crate::frames::{Rect, card_box, cards_within, frame_boxes, sticky_notes};
use crate::from_text::from_text;
use crate::layout::Failed;
use crate::model::{Size, View, Workspace};
use crate::nesting::nested_cards;
use crate::opened::holds;
use crate::port_routes::{Around, end_on, port_request};
use crate::quick::{HashMap, HashSet};
use crate::scene::frame_lines::{frame_lines_of, outside_of, overlaps};
use crate::scene::frames::{
    Route, Routes, boundary, cards_inside, frame_around, frame_ports, framed_of, group_style,
    within_frame,
};
use crate::scene::{SceneGroup, SceneInput, ViewParts};
use crate::session::{EngineCard, EngineLink, route_with_clear_labels};
use crate::uml::is_port;

/// `NESTED_HEAD`: how tall a container's head is, above what it holds.
const HEAD: f64 = 56.0;

/// A card as the engine knows it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Card {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Card {
    fn new(id: String, at: Rect) -> Self {
        let Rect {
            x,
            y,
            width,
            height,
        } = at;
        Self {
            id,
            x,
            y,
            width,
            height,
        }
    }

    pub(crate) fn at(&self) -> Rect {
        Rect {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Line {
    pub from: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<Size>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Request {
    pub cards: Vec<Card>,
    pub connections: Vec<Line>,
}

/// `FrameLines`: the frames whose lines the labels keep off, and per line the frames that hold both its
/// ends: its label may lie across theirs.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct KeepOff {
    pub frames: Vec<Rect>,
    pub holding: Vec<Vec<usize>>,
}

/// How a line is drawn from the engine's answer: whose it is, and the ports its ends are put back on.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Drawn {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Rect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<Rect>,
}

/// The frame of the opened box, which goes round the lines inside it too: they are laid once more where
/// they took it further than its cards.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Opened {
    /// The cards it goes round.
    pub cards: Vec<Rect>,
    /// The lines (their places in the request) it goes round, and those with both ends in it.
    pub around: Vec<usize>,
    pub within: Vec<usize>,
    /// How wide its name is, with its kind; and whether the name is the last card of the request.
    pub name: f64,
    pub named: bool,
}

/// The view's lines: what the engine is asked for them first, and what it takes to go on.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Lines {
    pub request: Request,
    pub keep_off: KeepOff,
    pub drawn: Vec<Drawn>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opened: Option<Opened>,
}

/// A line to the frame of the opened box.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct ToFrame {
    pub key: String,
    pub other: String,
    pub inwards: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<Size>,
}

/// The lines to the frame, laid once those of the view are: the frame goes round `cards` and the lines
/// `around` (their places in the request of the view's).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Frame {
    pub cards: Vec<Rect>,
    pub around: Vec<usize>,
    pub outside: Vec<Card>,
    pub lines: Vec<ToFrame>,
}

/// What the engine is asked to lay a view's lines for.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Asked {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<Lines>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_frame: Option<Frame>,
}

/// The most work (`Request::work`) done at once where somebody waits for the answer. By size and never by a
/// clock, so that a diagram gives the same picture every time.
///
/// The engine's search takes the time, and by the square of the lines far more than by the cards. Measured in
/// the server's runtime on 2026-12-30 (wazero, a quiet desktop machine): 4 to 95 cards, 30 to 160 lines, all with
/// labels, far across the diagram, all to one card, or all between three cards, the slowest of all. The
/// slowest at each size took at most 7.3 millionths of a second for each unit of this work, so this is about
/// 5 s there; diagrams in layers with frames take a third of it and less. The server ends a call after 20 s.
const MOST_WORK: usize = 650_000;

/// The same for the cards of a request: 40 of these are what a line costs with no card in its way.
const LINE_ALONE: usize = 40;

/// How often the lines of a view are laid: once more for the frame they took further, or not.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Rounds {
    Once,
    Twice,
}

impl Request {
    /// About how much there is to do for the engine, in one round.
    fn work(&self) -> usize {
        work(self.cards.len(), self.connections.len())
    }
}

fn work(cards: usize, lines: usize) -> usize {
    lines * lines * (LINE_ALONE + cards)
}

impl Asked {
    /// How many cards and names of frames are in the way, and how many lines there are to lay.
    pub(crate) fn size(&self) -> (usize, usize) {
        let lines = self.lines.as_ref().map(|lines| &lines.request);
        let (cards, count) = lines.map_or((0, 0), |of| (of.cards.len(), of.connections.len()));
        let to_frame = self.to_frame.as_ref();
        let (outside, more) = to_frame.map_or((0, 0), |of| (of.outside.len(), of.lines.len()));
        (cards.max(outside), count + more)
    }

    /// How often they are laid for a call that somebody waits for; none where even once takes too long.
    pub(crate) fn rounds(&self) -> Option<Rounds> {
        let once = self.lines.as_ref().map_or(0, |lines| lines.request.work());
        // The frame is one more card.
        let to_frame =
            (self.to_frame.as_ref()).map_or(0, |to| work(to.outside.len() + 1, to.lines.len()));
        let opened = (self.lines.as_ref()).is_some_and(|lines| lines.opened.is_some());
        let twice = if opened { 2 * once } else { once };
        [(Rounds::Twice, twice), (Rounds::Once, once)]
            .into_iter()
            .find(|(_, work)| work + to_frame <= MOST_WORK)
            .map(|(rounds, _)| rounds)
    }
}

/// `namesInTheWay` for one more name: whether it stands clear of all these.
fn stands_clear(name: &Rect, of: &[Card]) -> bool {
    let apart = |a: &Rect, b: &Rect| {
        a.x + a.width + 1.0 <= b.x
            || b.x + b.width + 1.0 <= a.x
            || a.y + a.height + 1.0 <= b.y
            || b.y + b.height + 1.0 <= a.y
    };
    of.iter().all(|card| apart(name, &card.at()))
}

/// The name of a frame among the cards where nothing reaches it, the one after `names` others.
fn put_name(cards: &mut Vec<Card>, names: &mut usize, name: Rect) -> bool {
    let clear = stands_clear(&name, cards);
    if clear {
        cards.push(Card::new(format!("\0name {names}"), name));
        *names += 1;
    }
    clear
}

/// `groupFramesAt`: the frames around cards, in the order of the view's groups: each with where its name
/// is drawn and the cards it holds at any depth.
fn group_frames(ws: &Workspace, view: &View, measure: Measure) -> Vec<(Rect, Rect, Vec<String>)> {
    let groups = view.groups();
    let boxes = frame_boxes(view, &sticky_notes(ws));
    (groups.iter())
        .filter_map(|group| {
            let frame = *boxes.get(group.id.as_str())?;
            let style = group.style.as_deref().filter(|style| !style.is_empty());
            let name = group_name_box(
                &SceneGroup {
                    name: group.name.clone(),
                    group_type: group.group_type.clone(),
                    style: style.map(group_style),
                    colour: None,
                    opacity: None,
                    x: frame.x,
                    y: frame.y,
                    width: frame.width,
                    height: frame.height,
                },
                measure,
            );
            Some((frame, name, cards_within(groups, &group.id)))
        })
        .collect()
}

/// `routeRequestOfView`, with the frame round the cards inside alone: what the engine is asked first.
fn lines_of(
    ws: &Workspace,
    parts: &ViewParts,
    label: &dyn Fn(&str) -> Size,
    measure: Measure,
) -> Option<Lines> {
    let view = parts.view;
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    // A port on its owner's border is routed to as its owner's card stays in the way. A sticky note on a
    // card is no card to route around (J69), nor is a port of the opened box, on its frame.
    let attached = view.attached.iter().flatten();
    let owners: HashMap<&str, &str> = attached
        .filter(|(id, on)| {
            is_port(ws.model.object(id)) && !on_frame.contains(id.as_str()) && is_placed(view, on)
        })
        .map(|(id, on)| (id.as_str(), on.as_str()))
        .collect();
    let is_attached = |id: &str| {
        view.attached.as_ref().is_some_and(|on| on.contains_key(id)) || on_frame.contains(id)
    };
    let cards: Vec<(&str, Rect)> = (view.positions.keys())
        .filter(|id| owners.contains_key(id.as_str()) || !is_attached(id))
        .map(|id| (id.as_str(), card_box(view, id)))
        .collect();
    let places: HashMap<&str, Rect> = cards.iter().copied().collect();
    // A connector of a note runs straight, from card to card.
    let placed: Vec<_> = (parts.lines.iter())
        .filter(|line| {
            places.contains_key(line.from.as_str()) && places.contains_key(line.to.as_str())
        })
        .collect();
    if placed.is_empty() {
        return None;
    }
    let ends: Vec<(&str, &str)> = (placed.iter())
        .map(|line| (line.from.as_str(), line.to.as_str()))
        .collect();
    let containers = nested_cards(ws, view);
    let around = Around {
        owners,
        containers: &containers,
        head: HEAD,
    };
    let asked = port_request(&cards, &ends, &around);
    let routed: Vec<_> = (placed.into_iter().zip(asked.ends))
        .filter_map(|(line, ends)| Some((line, ends?)))
        .collect();
    if routed.is_empty() {
        return None;
    }
    let port = |id: &str| {
        let is_port = around.owners.contains_key(id);
        places.get(id).copied().filter(|_| is_port)
    };
    let drawn = (routed.iter())
        .map(|(line, _)| Drawn {
            id: line.id.clone(),
            start: port(&line.from),
            end: port(&line.to),
        })
        .collect();
    let mut request = Request {
        cards: (asked.cards.into_iter())
            .map(|(id, at)| Card::new(id, at))
            .collect(),
        connections: (routed.iter())
            .map(|(line, (from, to))| Line {
                from: from.clone(),
                to: to.clone(),
                label: line.label.as_deref().filter(|l| !l.is_empty()).map(label),
            })
            .collect(),
    };
    // The names of the frames are in the way of the lines as cards are, and of the labels (J42, J79). A
    // line crosses a frame, into it and out of it; its label stands inside the frame or outside, not
    // across the frame's line, unless the frame holds both its ends.
    let groups = group_frames(ws, view, measure);
    let mut names = 0;
    for (_, name, _) in &groups {
        put_name(&mut request.cards, &mut names, *name);
    }
    let mut frames_of: HashMap<&str, Vec<usize>> = HashMap::default();
    for (at, (_, _, held)) in groups.iter().enumerate() {
        for id in held {
            let frames = frames_of.entry(id).or_default();
            if frames.last() != Some(&at) {
                frames.push(at);
            }
        }
    }
    let holding = (routed.iter())
        .map(|(line, _)| {
            let of = |id: &str| frames_of.get(id).map_or(&[][..], Vec::as_slice);
            let to = of(&line.to);
            let both = of(&line.from).iter().copied();
            both.filter(|at| to.contains(at)).collect()
        })
        .collect();
    let keep_off = KeepOff {
        frames: groups.iter().map(|(frame, _, _)| *frame).collect(),
        holding,
    };
    let mut lines = Lines {
        request,
        keep_off,
        drawn,
        opened: None,
    };
    if let Some(about) = framed_of(ws, view) {
        // Its cards, no sticky note; its own ports stand on it, not in it.
        let sizes = |id: &str| holds(ws, view, id) && !is_sticky_note(ws.model.object(id));
        let inside = |id: &str| holds(ws, view, id);
        let both = |is: &dyn Fn(&str) -> bool| -> Vec<usize> {
            let ends = routed.iter().enumerate();
            ends.filter(|(_, (line, _))| is(&line.from) && is(&line.to))
                .map(|(at, _)| at)
                .collect()
        };
        let cards: Vec<Rect> = (cards.iter())
            .filter(|(id, _)| sizes(id) && !around.owners.contains_key(id))
            .map(|(_, at)| *at)
            .collect();
        let first = frame_around(&cards, &[]);
        lines.put_frame(
            Opened {
                around: both(&sizes),
                within: both(&inside),
                name: boundary_row(&boundary(about, first), measure),
                named: false,
                cards,
            },
            first,
        );
    }
    Some(lines)
}

impl Lines {
    /// The frame of the opened box, and its name, as the engine is asked with them.
    fn put_frame(&mut self, mut opened: Opened, frame: Rect) {
        let mut names = (self.request.cards.iter())
            .filter(|card| card.id.starts_with("\0name "))
            .count();
        let name = boundary_box(&frame, opened.name);
        opened.named = put_name(&mut self.request.cards, &mut names, name);
        let at = self.keep_off.frames.len();
        self.keep_off.frames.push(frame);
        for line in &opened.within {
            self.keep_off.holding[*line].push(at);
        }
        self.opened = Some(opened);
    }
}

/// What the engine is asked for the lines of a view; none where it has none to lay. `input` as the view is
/// drawn with, no line laid yet.
pub(crate) fn asked_of(
    ws: &Workspace,
    parts: &ViewParts,
    input: &SceneInput,
    measure: Measure,
) -> Option<Asked> {
    let view = parts.view;
    let lines = lines_of(ws, parts, input.label_size, measure);
    let to_frame = parts.frame.as_ref().and_then(|_| {
        let named: Vec<(&str, &str)> = (parts.cards.iter())
            .map(|card| (card.id.as_str(), card.data.name.as_str()))
            .collect();
        let found = frame_lines_of(ws, view, &named, &parts.lines);
        if found.is_empty() {
            return None;
        }
        let within = within_frame(ws, view);
        let ends: HashMap<&str, (&str, &str)> = (parts.lines.iter())
            .map(|line| (line.id.as_str(), (line.from.as_str(), line.to.as_str())))
            .collect();
        let laid = lines.iter().flat_map(|lines| &lines.drawn).enumerate();
        Some(Frame {
            cards: cards_inside(ws, &within, &parts.boxes),
            around: laid
                .filter(|(_, line)| {
                    let (from, to) = ends[line.id.as_str()];
                    within(from) && within(to)
                })
                .map(|(at, _)| at)
                .collect(),
            outside: (outside_of(ws, view, &parts.boxes).into_iter())
                .map(|(id, at)| Card::new(id, at))
                .collect(),
            lines: (found.into_iter())
                .map(|line| ToFrame {
                    label: (!line.label.is_empty()).then(|| (input.label_size)(&line.label)),
                    key: line.key,
                    other: line.other,
                    inwards: line.inwards,
                })
                .collect(),
        })
    });
    (lines.is_some() || to_frame.is_some()).then_some(Asked { lines, to_frame })
}

/// The lines of a view as they run: those between cards by their ids, those to the frame by their keys.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Laid {
    pub routes: Routes,
    pub frame_routes: Routes,
    /// Whether the engine refused some: they run with one bend.
    pub refused: bool,
    /// Whether they took the frame further and were not laid once more for it, as was asked (`Rounds`).
    pub cut_short: bool,
}

/// `frameEdges`: the line of a frame, as four boxes without a width: a label lies on it, or not.
fn frame_edges(frame: &Rect) -> [Rect; 4] {
    let level = |y: f64| Rect {
        y,
        height: 0.0,
        ..*frame
    };
    let upright = |x: f64| Rect {
        x,
        width: 0.0,
        ..*frame
    };
    [
        level(frame.y),
        level(frame.y + frame.height),
        upright(frame.x),
        upright(frame.x + frame.width),
    ]
}

/// What the engine refuses runs with one bend, as on the web: `None`.
fn unless_refused<T>(laid: Result<T, Failed>) -> Result<Option<T>, Failed> {
    match laid {
        Ok(laid) => Ok(Some(laid)),
        Err(Failed::Said(_)) => Ok(None),
        Err(beyond) => Err(beyond),
    }
}

fn routed(request: &Request, keep_off: &KeepOff) -> Result<Vec<Route>, Failed> {
    let cards: Vec<EngineCard> = (request.cards.iter())
        .map(|card| EngineCard {
            id: card.id.clone(),
            at: card.at(),
        })
        .collect();
    let links: Vec<EngineLink> = (request.connections.iter())
        .map(|line| EngineLink {
            from: line.from.clone(),
            to: line.to.clone(),
            label: line.label,
        })
        .collect();
    // `framesOff`: the lines of the frames that do not hold both its ends.
    route_with_clear_labels(&cards, &links, |line| {
        let holding = keep_off.holding.get(line).map_or(&[][..], Vec::as_slice);
        let frames = keep_off.frames.iter().enumerate();
        frames
            .filter(|(at, _)| !holding.contains(at))
            .flat_map(|(_, frame)| frame_edges(frame))
            .collect()
    })
}

impl Lines {
    /// The routes of the lines in the order asked, their ends put back on the ports.
    fn laid(&self) -> Result<Vec<Route>, Failed> {
        let mut routes = routed(&self.request, &self.keep_off)?;
        for (route, drawn) in routes.iter_mut().zip(&self.drawn) {
            let points = &mut route.route;
            let Some(last) = points.len().checked_sub(1).filter(|last| *last > 0) else {
                continue;
            };
            if let Some(port) = &drawn.start {
                end_on(points, 0, port);
            }
            if let Some(port) = &drawn.end {
                end_on(points, last, port);
            }
        }
        Ok(routes)
    }

    /// `linesInside`: the places these lines and their labels reach.
    fn reach(&self, routes: &[Route], lines: &[usize]) -> Vec<Rect> {
        let mut found = vec![];
        for at in lines {
            let (Some(route), Some(line)) = (routes.get(*at), self.request.connections.get(*at))
            else {
                continue;
            };
            found.extend(route.route.iter().map(|point| Rect {
                x: point.x,
                y: point.y,
                width: 0.0,
                height: 0.0,
            }));
            found.extend(route.label_at.zip(line.label).map(|(at, size)| Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }));
        }
        found
    }

    /// The same asked once more, with the frame of the opened box here.
    fn with_frame(&self, opened: &Opened, frame: Rect) -> Lines {
        let mut again = self.clone();
        if opened.named {
            again.request.cards.pop();
        }
        again.keep_off.frames.pop();
        for line in &opened.within {
            if let Some(holding) = again.keep_off.holding.get_mut(*line) {
                holding.pop();
            }
        }
        again.put_frame(opened.clone(), frame);
        again
    }

    /// `layLines`: laid for the frame round the cards inside first, and once more where the lines took it
    /// further, if that is wanted; and whether it was not.
    fn lay(&self, rounds: Rounds) -> Result<(Vec<Route>, bool), Failed> {
        let first = self.laid()?;
        let Some(opened) = &self.opened else {
            return Ok((first, false));
        };
        let drawn = frame_around(&opened.cards, &self.reach(&first, &opened.around));
        if drawn == frame_around(&opened.cards, &[]) {
            return Ok((first, false));
        }
        match rounds {
            Rounds::Once => Ok((first, true)),
            Rounds::Twice => Ok((self.with_frame(opened, drawn).laid()?, false)),
        }
    }
}

/// `frameRouteRequestOf`, laid: around the frame, the frame is a card of its own.
fn lay_to_frame(asked: &Frame, frame: Rect) -> Result<Routes, Failed> {
    const FRAME: &str = "\0frame";
    // A card dragged onto the frame has no way to it, and the engine takes no cards that touch.
    let mut cards: Vec<Card> = (asked.outside.iter())
        .filter(|card| !overlaps(&card.at(), &frame))
        .cloned()
        .collect();
    let lines: Vec<&ToFrame> = (asked.lines.iter())
        .filter(|line| cards.iter().any(|card| card.id == line.other))
        .collect();
    if lines.is_empty() {
        return Ok(Routes::default());
    }
    cards.push(Card::new(FRAME.into(), frame));
    let connections = (lines.iter())
        .map(|line| {
            let (other, frame) = (line.other.clone(), FRAME.to_string());
            let (from, to) = if line.inwards {
                (other, frame)
            } else {
                (frame, other)
            };
            Line {
                from,
                to,
                label: line.label,
            }
        })
        .collect();
    let routes = routed(&Request { cards, connections }, &KeepOff::default())?;
    let keys = lines.iter().map(|line| line.key.clone());
    Ok(keys.zip(routes).collect())
}

/// The lines laid; none where the engine is asked for more than the core asks it (`layout.rs`).
pub(crate) fn lay(asked: &Asked, rounds: Rounds) -> Result<Laid, Failed> {
    let mut laid = Laid::default();
    let mut routes = vec![];
    if let Some(lines) = &asked.lines {
        let found = unless_refused(lines.lay(rounds))?;
        laid.refused |= found.is_none();
        (routes, laid.cut_short) = found.unwrap_or_default();
        let ids = lines.drawn.iter().map(|line| line.id.clone());
        laid.routes = ids.zip(routes.iter().cloned()).collect();
    }
    // The frame goes round the lines inside it: so the lines to it are laid once those are.
    if let Some(to_frame) = &asked.to_frame {
        let lines = asked.lines.as_ref();
        let reach = lines.map_or(vec![], |lines| lines.reach(&routes, &to_frame.around));
        let frame = frame_around(&to_frame.cards, &reach);
        let found = unless_refused(lay_to_frame(to_frame, frame))?;
        laid.refused |= found.is_none();
        laid.frame_routes = found.unwrap_or_default();
    }
    Ok(laid)
}

/// What `linesAsked` of a session answers → `{routes, frameRoutes}`, each `{route, labelAt?}` by its line,
/// as `session_set` takes them; `{unported}` for more than the core asks the engine for.
pub fn lines_laid_json(input: &str) -> String {
    let asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => {
            return json!({ "error": format!("the request is no lines to lay: {why}") })
                .to_string();
        }
    };
    let said = |routes: Routes| -> serde_json::Map<String, serde_json::Value> {
        let said = routes.into_iter().map(|(id, route)| {
            let mut said = json!({ "route": route.route });
            if let Some(at) = route.label_at {
                said["labelAt"] = json!(at);
            }
            (id, said)
        });
        said.collect()
    };
    match lay(&asked, Rounds::Twice) {
        Ok(laid) => json!({
            "routes": said(laid.routes),
            "frameRoutes": said(laid.frame_routes),
        })
        .to_string(),
        Err(Failed::Beyond(why) | Failed::Said(why)) => json!({ "unported": why }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(cards: usize, lines: usize, opened: bool, to_frame: usize) -> Asked {
        let at = Rect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        };
        let line = Line {
            from: String::new(),
            to: String::new(),
            label: None,
        };
        let line_to = ToFrame {
            key: String::new(),
            other: String::new(),
            inwards: true,
            label: None,
        };
        Asked {
            lines: Some(Lines {
                request: Request {
                    cards: vec![Card::new(String::new(), at); cards],
                    connections: vec![line; lines],
                },
                keep_off: KeepOff::default(),
                drawn: vec![],
                opened: opened.then(|| Opened {
                    cards: vec![],
                    around: vec![],
                    within: vec![],
                    name: 0.0,
                    named: false,
                }),
            }),
            to_frame: (to_frame > 0).then(|| Frame {
                cards: vec![],
                around: vec![],
                outside: vec![Card::new(String::new(), at); 9],
                lines: vec![line_to; to_frame],
            }),
        }
    }

    /// The limit goes by the sizes alone: the lines count by their square, a round more counts again, and so
    /// do the lines to the frame.
    #[test]
    fn how_often_lines_are_laid_goes_by_the_size() {
        let (once, twice) = (Some(Rounds::Once), Some(Rounds::Twice));
        for (cards, lines, opened, to_frame, rounds) in [
            (22, 30, true, 5, twice),
            (40, 90, false, 0, twice),
            (40, 91, false, 0, None),
            (95, 69, false, 0, twice),
            (95, 70, false, 0, None),
            // Few cards make up for nothing: 12 with 500 lines took more than 20 s in one round.
            (12, 111, false, 0, twice),
            (12, 112, false, 0, None),
            (12, 500, false, 0, None),
            (40, 63, true, 0, twice),
            (40, 64, true, 0, once),
            (40, 90, true, 0, once),
            (40, 91, true, 0, None),
            // 50 for each two lines to a frame with nine cards outside.
            (40, 63, true, 18, once),
            (40, 90, false, 6, twice),
            (40, 90, false, 7, None),
            (0, 0, false, 114, twice),
            (0, 0, false, 115, None),
        ] {
            let asked = asked(cards, lines, opened, to_frame);
            assert_eq!(
                asked.rounds(),
                rounds,
                "{cards} cards, {lines} lines, {to_frame} to the frame"
            );
        }
    }
}
