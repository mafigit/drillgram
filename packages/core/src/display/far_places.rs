//! Where the names of frames and the labels of lines go far out (`levels.rs`, #119), where they are
//! drawn larger and need more room than the diagram has for them (apps/web `scene/farPlaces.ts`): a
//! name of a frame as large as it lies on nothing, a label beside its line, clear of the cards, the
//! names and the labels before it, and waiting where it has no such place (J130, J136). For the whole
//! diagram and once for each step of the zoom, so that nothing moves while the view does.

use indexmap::IndexMap;
use serde::Deserialize;

use super::far_card::badge_box;
use super::far_view::How;
use super::frame_names::{
    AS_NEAR, BoundaryName, GrownName, across, boundary_name_at, boundary_name_box, group_name_at,
    group_name_box, lie_on,
};
use super::levels::{Far, far_at};
use super::lines::label_drawn;
use super::picture::{Drawn, LaidFrom};
use super::{Drawing, Measure};
use crate::boxes::find_view;
use crate::by_place::{ByPlace, NOBODY};
use crate::canvas::labels::{
    FarLabel, FarLabelInput, Ground, LABEL_FONT, box_of, edges, ground_of, is_clear,
    lit_label_font, place_label, pointed_on, room_of, whole_or_short, words_of,
};
use crate::communication::is_communication_view;
use crate::frames::Rect;
use crate::model::{Point, Size};
use crate::quick::HashMap;
use crate::scene::geometry::{centre_of, js_max, js_min};

/// What is in sight where the canvas itself has put the view, px of the diagram (`Sight`): labels stay
/// clear of what covers it, and are not cut by its edge.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Sight {
    /// The zoom that view has.
    zoom: f64,
    /// What of the diagram shows.
    part: Rect,
    /// What stands over it.
    panels: Vec<Rect>,
}

/// Lines whose labels say all they can, by their pieces (`Lit`): a selected card's (#69), and the one
/// pointed at or chosen (#79).
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Lit {
    lines: Vec<String>,
    pointed: Vec<String>,
}

/// What a line's label is far out: drawn so much larger somewhere, waiting, or not placed yet.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum LabelAt {
    At(FarLabel, f64),
    Waits,
    Soon,
}

/// How the names of frames are drawn: of those round cards the ones drawn larger, by their pieces; the
/// opened box's, none where it waits.
struct Names {
    groups: HashMap<usize, GrownName>,
    frame: Option<BoundaryName>,
}

/// Labels being placed one after another (`Placing`): of as many as were looked at, where they go,
/// none for one that waits.
struct Placing {
    ground: Ground,
    places: Vec<Option<FarLabel>>,
}

/// The pieces of a picture, and what they are drawn with.
#[derive(Clone, Copy)]
pub(super) struct On<'a> {
    pub pieces: &'a [Drawn],
    pub drawing: &'a Drawing<'a>,
}

/// The least a lit label has: a view that comes nearer again holds on to a step for a little.
const LIT_LEAST: f64 = 14.0;
/// Of the 24 px of the screen a fit leaves round the diagram, what a label may take at the end of a step.
const AIR: f64 = 16.0;

pub(super) struct FarPlaces {
    /// The labels to place, those of lines to the frame last, and beside each its line's piece.
    labels: Vec<FarLabelInput>,
    lines: Vec<usize>,
    /// The pieces of the frames round cards; of the opened box's, and of that around it.
    groups: Vec<usize>,
    frame: Option<usize>,
    enclosing: Option<usize>,
    /// The labels are the diagram and drawn at their own size at every zoom, as Arrange has left them
    /// room (a flow's steps, a communication's messages).
    fixed: bool,
    pub far: Option<Far>,
    names: Names,
    sight: Option<Sight>,
    /// The labels of the whole view; none where they are drawn as near, or wait.
    placing: Option<Placing>,
    lit: Lit,
    lit_font: f64,
    lit_ground: Option<Ground>,
    /// The labels that say another thing for what is lit, in the order they were found.
    over: Option<IndexMap<usize, LabelAt>>,
}

/// Whether the labels of a view are drawn at their own size at every zoom.
pub(super) fn labels_fixed(from: &LaidFrom) -> bool {
    let view = find_view(&from.ws, &from.view);
    view.is_some_and(|view| view.flow.is_some()) || is_communication_view(view)
}

/// Whether labels at a step are other ones than near: larger, or waiting.
pub(super) fn labels_differ(far: &Far) -> bool {
    far.label.is_some() || far.waits
}

/// `boundsOf`: the box round all of these.
fn bounds_of(all: impl Iterator<Item = Rect>) -> Rect {
    let (mut left, mut top) = (f64::INFINITY, f64::INFINITY);
    let (mut right, mut bottom) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for b in all {
        (left, top) = (js_min(left, b.x), js_min(top, b.y));
        right = js_max(right, b.x + b.width);
        bottom = js_max(bottom, b.y + b.height);
    }
    Rect {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    }
}

/// Whether a line runs along and down alone: one with a slanting piece has no side to stand at.
fn upright(points: &[Point]) -> bool {
    let straight = |ends: &[Point]| ends[0].x == ends[1].x || ends[0].y == ends[1].y;
    points.len() > 1 && points.windows(2).all(straight)
}

impl On<'_> {
    fn rect(&self, piece: usize) -> Rect {
        self.pieces[piece].piece.rect.expect("a frame has a box")
    }

    fn cards(&self) -> impl Iterator<Item = (&crate::scene::SceneCard, Rect)> {
        self.pieces
            .iter()
            .filter_map(|one| Some((one.card()?, one.piece.rect?)))
    }

    fn measure(&self) -> Measure<'_> {
        self.drawing.measure
    }
}

impl FarPlaces {
    pub(super) fn new(pieces: &[Drawn], from: &LaidFrom) -> FarPlaces {
        let mut found = FarPlaces {
            labels: Vec::new(),
            lines: Vec::new(),
            groups: Vec::new(),
            frame: None,
            enclosing: None,
            fixed: labels_fixed(from),
            far: None,
            names: Names {
                groups: HashMap::default(),
                frame: Some(AS_NEAR),
            },
            sight: None,
            placing: None,
            lit: Lit::default(),
            lit_font: LABEL_FONT,
            lit_ground: None,
            over: None,
        };
        for (at, drawn) in pieces.iter().enumerate() {
            match drawn.piece.of {
                "group" => found.groups.push(at),
                "frame" => found.frame = Some(at),
                "enclosing" => found.enclosing = Some(at),
                "line" | "frameLine" => {
                    let Some((known, its)) = drawn.connector() else {
                        continue;
                    };
                    let said = its.label.as_ref().filter(|said| !said.is_empty());
                    let Some((text, label_at)) = said.zip(its.label_at) else {
                        continue;
                    };
                    if !upright(&known.points) {
                        continue;
                    }
                    // A line to the frame says what the opened box does outside: its label stands there.
                    let off = (from.frame.as_ref()).filter(|_| drawn.piece.of == "frameLine");
                    found.labels.push(FarLabelInput {
                        id: drawn.piece.id.clone(),
                        text: text.clone(),
                        route: known.points.clone(),
                        at: label_at,
                        keep_off: off.map(|frame| frame.rect()).into_iter().collect(),
                    });
                    found.lines.push(at);
                }
                _ => {}
            }
        }
        found
    }

    /// Whether all labels have been looked at for this step of the zoom.
    pub(super) fn done(&self) -> bool {
        (self.placing.as_ref()).is_none_or(|placing| placing.places.len() == self.labels.len())
    }

    /// Goes to a zoom. `sight`: what was last in sight as the canvas put it, which has a say in the
    /// step of its own zoom alone.
    pub(super) fn go_to(&mut self, on: On, zoom: f64, sight: Option<&Sight>, lit: &Lit) {
        let far = far_at(zoom);
        let step = |far: &Option<Far>| far.map(|far| far.step);
        let another = step(&far) != step(&self.far);
        let sight = sight.filter(|sight| step(&far_at(sight.zoom)) == step(&far));
        // The labels of a step stand for all of it.
        self.far = far;
        if another || sight != self.sight.as_ref() {
            self.sight = sight.cloned();
            (self.lit_ground, self.over, self.placing) = (None, None, None);
            if let Some(far) = far {
                if another {
                    self.names = self.grown(on, &far);
                }
                if let Some(font) = far.label.filter(|_| !self.fixed) {
                    self.placing = Some(Placing {
                        ground: self.ground_at(on, &far, font),
                        places: Vec::new(),
                    });
                }
            }
        }
        self.light(lit, zoom);
    }

    /// Places so many more labels: the pieces of their lines.
    pub(super) fn place(&mut self, on: On, count: usize) -> &[usize] {
        let Some(Placing { ground, places }) = &mut self.placing else {
            return &[];
        };
        let measure = on.measure();
        let from = places.len();
        for label in self.labels[from..].iter().take(count) {
            let texts = [words_of(&label.text)];
            let found = place_label(
                &|said| label_drawn(said, measure),
                label,
                &texts,
                ground,
                &[],
            );
            places.push(found.map(|(text, place)| {
                ground.solid.put(place, NOBODY);
                let at = centre_of(&place);
                FarLabel { text, at }
            }));
        }
        // One of the view's may now be in the way of one that is lit.
        if places.len() > from {
            self.over = None;
        }
        &self.lines[from..places.len()]
    }

    /// Which lines are lit, at a zoom: the size of their labels goes with it, not with the steps.
    pub(super) fn light(&mut self, lit: &Lit, zoom: f64) {
        let another = self.far.is_some_and(|far| labels_differ(&far)) && !self.fixed;
        let font = if another {
            js_max(LIT_LEAST, lit_label_font(zoom))
        } else {
            LABEL_FONT
        };
        if font != self.lit_font {
            self.lit_ground = None;
        } else if *lit == self.lit {
            return;
        }
        self.over = None;
        self.lit = lit.clone();
        self.lit_font = font;
    }

    /// How the frame round cards of a piece is drawn, where its name is larger than near.
    pub(super) fn group_drawn(&self, piece: usize) -> Option<How> {
        let name = self.names.groups.get(&piece)?;
        Some(How::Group(name.font, name.top))
    }

    /// How the opened box's frame is drawn, where its name is larger or waits.
    pub(super) fn frame_drawn(&self) -> Option<How> {
        let name = self.names.frame;
        (name.is_none_or(|name| name.scale != 1.0)).then_some(How::Frame(name))
    }

    /// The label of a line that has one, by its piece; none where it is drawn as near.
    pub(super) fn label_of(&mut self, on: On, piece: usize) -> Option<LabelAt> {
        let far = self.far.filter(|_| !self.fixed)?;
        let label = self.lines.binary_search(&piece).ok();
        if let Some(label) = label
            && let Some(lit) = self.lit_labels(on).get(&label)
        {
            return Some(lit.clone());
        }
        if far.waits {
            return Some(LabelAt::Waits);
        }
        let Placing { places, .. } = self.placing.as_ref()?;
        // One that is not among those to place has no side to stand at.
        Some(match label.map(|label| places.get(label)) {
            Some(Some(Some(place))) => LabelAt::At(place.clone(), far.label? / LABEL_FONT),
            Some(None) => LabelAt::Soon,
            _ => LabelAt::Waits,
        })
    }

    /// The lines whose labels say another thing than without what is lit, by their pieces.
    pub(super) fn touched(&mut self, on: On) -> Vec<usize> {
        let labels: Vec<usize> = self.lit_labels(on).keys().copied().collect();
        labels.into_iter().map(|label| self.lines[label]).collect()
    }

    /// What the labels drawn at `font` keep to.
    fn ground_at(&self, on: On, far: &Far, font: f64) -> Ground {
        let frames = self.groups.iter().chain(&self.frame);
        let frames: Vec<Rect> = frames.map(|&frame| on.rect(frame)).collect();
        let shown = bounds_of(
            on.cards()
                .map(|(_, rect)| rect)
                .chain(frames.iter().copied())
                .chain(self.enclosing.map(|around| on.rect(around))),
        );
        let mut solid = Vec::new();
        for (card, rect) in on.cards() {
            solid.push(rect);
            solid.extend(badge_box(card, far));
        }
        for group in &self.groups {
            solid.push(match self.names.groups.get(group) {
                Some(name) => name.room,
                None => self.near_name(on, *group),
            });
        }
        solid.extend(self.opened_name(on, self.names.frame));
        let room = |within| room_of(shown, AIR * far.px, within);
        let mut rooms = vec![room(None)];
        if let Some(sight) = &self.sight {
            solid.extend(&sight.panels);
            solid.extend(edges(&sight.part));
            // In what is in sight before all; else it is out of it whole, not cut by its edge.
            rooms.insert(0, room(Some(sight.part)));
        }
        ground_of(self.labels.iter(), &solid, frames, rooms, font)
    }

    /// The labels that say another thing for what is lit: those of the lit lines, and those of the view
    /// in their way, which wait meanwhile.
    fn lit_labels(&mut self, on: On) -> &IndexMap<usize, LabelAt> {
        if self.over.is_none() {
            self.over = Some(self.lit_now(on));
        }
        self.over.as_ref().expect("just put there")
    }

    fn lit_now(&mut self, on: On) -> IndexMap<usize, LabelAt> {
        let mut over = IndexMap::new();
        let font = self.lit_font;
        let Some(far) = self.far.filter(|_| {
            font > LABEL_FONT && !(self.lit.lines.is_empty() && self.lit.pointed.is_empty())
        }) else {
            return over;
        };
        if self.lit_ground.is_none() {
            self.lit_ground = Some(self.ground_at(on, &far, font));
        }
        let ground = self.lit_ground.as_ref().expect("just put there");
        let measure = on.measure();
        let size_of = |said: &str| label_drawn(said, measure);
        let scale = font / LABEL_FONT;
        let labels = &self.labels;
        let find = |ids: &[String]| -> Vec<usize> {
            let lit = |at: &usize| ids.contains(&labels[*at].id);
            (0..labels.len()).filter(lit).collect()
        };
        // A selected card's come first, on no other of them.
        let mut own: IndexMap<usize, FarLabel> = IndexMap::new();
        let mut taken = Vec::new();
        for at in find(&self.lit.lines) {
            let label = &labels[at];
            let found = place_label(&size_of, label, &whole_or_short(label), ground, &taken);
            if let Some((text, place)) = found {
                taken.push(place);
                let middle = centre_of(&place);
                own.insert(at, FarLabel { text, at: middle });
            }
        }
        let boxed = |place: &FarLabel| box_of(&size_of, place, font);
        let lits: Vec<Rect> = own.values().map(boxed).collect();
        let viewed = far.label.unwrap_or(LABEL_FONT);
        // The view's that stay, each with its box; those in the way of the lit ones wait.
        let mut stay: Vec<(usize, Rect)> = Vec::new();
        let placed = self.placing.iter().flat_map(|placing| &placing.places);
        for (at, place) in placed.enumerate() {
            let Some(place) = place else { continue };
            let room = box_of(&size_of, place, viewed);
            if own.is_empty() || (!own.contains_key(&at) && is_clear(&room, &lits, font)) {
                stay.push((at, room));
            } else {
                over.insert(at, LabelAt::Waits);
            }
        }
        for (at, place) in &own {
            over.insert(*at, LabelAt::At(place.clone(), scale));
        }
        // One pointed at says all it can clear of those too where it has the room, else over them; else
        // it is grown where it is.
        for at in find(&self.lit.pointed) {
            let lit = own.keys().copied().zip(lits.iter().copied());
            let others = stay.iter().copied().chain(lit);
            let others: Vec<Rect> = others
                .filter(|(other, _)| *other != at)
                .map(|(_, room)| room)
                .collect();
            let label = &labels[at];
            let place = pointed_on(&size_of, label, ground, &others).or_else(|| {
                let shows = own.contains_key(&at) || stay.iter().any(|(other, _)| *other == at);
                (!shows).then(|| FarLabel {
                    text: label.text.clone(),
                    at: label.at,
                })
            });
            if let Some(place) = place {
                over.insert(at, LabelAt::At(place, scale));
            }
        }
        over
    }

    fn near_name(&self, on: On, piece: usize) -> Rect {
        let group = on.pieces[piece].group().expect("a frame round cards");
        group_name_box(group, on.measure())
    }

    /// Where the opened box's name stands on its frame.
    fn opened_name(&self, on: On, name: Option<BoundaryName>) -> Option<Rect> {
        let frame = on.pieces[self.frame?].boundary()?;
        Some(boundary_name_box(frame, name?, on.measure()))
    }

    /// Each frame's name as large as it lies on nothing, the outer frames' first.
    fn grown(&self, on: On, far: &Far) -> Names {
        let measure = on.measure();
        let boundary = self.frame.and_then(|frame| on.pieces[frame].boundary());
        let frame = boundary.and_then(|frame| boundary_name_at(frame, far.frame, measure));
        let mut groups: HashMap<usize, GrownName> = HashMap::default();
        if self.groups.is_empty() {
            return Names { groups, frame };
        }
        let mut solid = ByPlace::default();
        for (_, rect) in on.cards() {
            solid.put(rect, NOBODY);
        }
        // The labels where they stand as near; larger ones are placed after this, and keep off these
        // names.
        if self.fixed || !labels_differ(far) {
            for label in &self.labels {
                let Size { width, height } = label_drawn(&label.text, measure);
                let room = Rect {
                    x: label.at.x - width / 2.0,
                    y: label.at.y - height / 2.0,
                    width,
                    height,
                };
                solid.put(room, NOBODY);
            }
        }
        if let Some(room) = self.opened_name(on, frame) {
            solid.put(room, NOBODY);
        }
        for other in [self.frame, self.enclosing].into_iter().flatten() {
            for edge in edges(&on.rect(other)) {
                solid.put(edge, NOBODY);
            }
        }
        let (mut others, mut drawn) = (ByPlace::default(), ByPlace::default());
        for &group in &self.groups {
            for edge in edges(&on.rect(group)) {
                solid.put(edge, group);
            }
            others.put(self.near_name(on, group), group);
        }
        let (mut lines, mut runs) = (ByPlace::default(), Vec::new());
        for one in on.pieces {
            if let (Some((known, _)), "line" | "frameLine") = (one.connector(), one.piece.of) {
                for ends in known.points.windows(2) {
                    let ends = [ends[0], ends[1]];
                    let point = |p: Point| Rect {
                        x: p.x,
                        y: p.y,
                        width: 0.0,
                        height: 0.0,
                    };
                    lines.put(bounds_of(ends.map(point).into_iter()), runs.len());
                    runs.push(ends);
                }
            }
        }
        for &group in &self.groups {
            let clear = |room: &Rect| {
                let place = std::slice::from_ref(room);
                let any = |all: &ByPlace, of: &dyn Fn(usize) -> bool| {
                    let near = all.near(place, 0.0);
                    near.iter().any(|(b, whose)| of(*whose) && lie_on(room, b))
                };
                // Its own line it may cross: its name stands on it then. The names before it are as
                // they are drawn, those after it at their own size.
                !any(&solid, &|whose| whose != group)
                    && !any(&others, &|whose| {
                        whose != group && !groups.contains_key(&whose)
                    })
                    && !any(&drawn, &|_| true)
                    && !(lines.near(place, 0.0).iter()).any(|(_, run)| across(room, runs[*run]))
            };
            let of = on.pieces[group].group().expect("a frame round cards");
            if let Some(name) = group_name_at(of, far.group, &clear, measure) {
                drawn.put(name.room, group);
                groups.insert(group, name);
            }
        }
        Names { groups, frame }
    }
}
