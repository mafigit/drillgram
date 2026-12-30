//! How the lines of a view run, for a client without a layout engine of its own (#112, #119, J201), as
//! apps/web `scene/routes.ts` and `scene/frameLines.ts` have it. What the engine is asked (`asked_of`) is
//! plain data, worked out from the workspace: the cards and the names of frames in the way, each line with
//! its label's size, the frames whose lines the labels keep off, and the lines to the frame of the opened
//! box. Laying them asks no session, so that a client can do it off the thread its canvas is on.

use serde::{Deserialize, Serialize};

use crate::boxes::{is_placed, is_sticky_note};
use crate::display::Measure;
use crate::display::frame_names::{boundary_box, boundary_row, group_name_box};
use crate::frames::{Rect, card_box, cards_within, frame_boxes, sticky_notes};
use crate::model::{Size, View, Workspace};
use crate::nesting::nested_cards;
use crate::opened::holds;
use crate::port_routes::{Around, port_request};
use crate::quick::{HashMap, HashSet};
use crate::scene::frame_lines::{frame_lines_of, outside_of};
use crate::scene::frames::{
    boundary, cards_inside, frame_around, frame_ports, framed_of, group_style, within_frame,
};
use crate::scene::{SceneGroup, SceneInput, ViewParts};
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
