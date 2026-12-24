//! A kept picture as it is drawn far out (`levels.rs`, #119; `liveViewOf` of apps/web
//! `scene/picture.ts`): its cards with larger names, its lines and frames as `far_places.rs` has found
//! room for what they say. A piece is drawn anew once for a step of the zoom, when it is asked for.

use std::rc::Rc;

use super::cards::card_items;
use super::changes::reaches;
use super::far_places::{FarPlaces, LabelAt, Lit, On, Sight};
use super::frame_names::BoundaryName;
use super::levels::{Far, Level, card_as, level_at, piece_at};
use super::lines;
use super::picture::{Area, Drawn, LaidFrom, Piece, redrawn};
use super::{Drawing, Item, Live};
use crate::canvas::labels::{LABEL_FONT, box_of};
use crate::js::number_string;
use crate::quick::HashMap;
use crate::scene::cards::CardData;
use crate::scene::{SceneCard, SceneConnector};
use crate::uml::{control_node_size, vertex_size};

/// How far a card's signs and a frame's name reach out of what they have near, px of the diagram: a
/// badge under a long name on a low card (`FURTHER`).
const FURTHER: f64 = 128.0;

/// `farAround`: a part of the view with so much round it that a piece whose box lies near in none of it
/// paints nothing in that part far out either, but for the label of a line. The name of a port grows to
/// twice what it is near at the most.
fn far_around(area: &Area, piece: &Piece) -> Area {
    let port = piece.of == "port";
    let more = FURTHER + if port { piece.room.width } else { 0.0 };
    Area {
        x: area.x - more,
        y: area.y - more,
        width: area.width + 2.0 * more,
        height: area.height + 2.0 * more,
    }
}

/// How a piece is drawn, where that is another way than near.
#[derive(Clone, PartialEq)]
pub(super) enum How {
    /// A card, at a step, and as small as its name may be there.
    Card(usize, f64),
    Label(LabelAt),
    /// The name of a frame round cards: its size, and where its top stands.
    Group(f64, f64),
    /// The opened box's; none where it waits.
    Frame(Option<BoundaryName>),
}

impl How {
    /// As a piece of these items says it (`Piece::drawn_as`).
    fn said(&self, far: &Far, items: &[Item]) -> String {
        let n = number_string;
        match self {
            How::Card(..) => card_as(far, items),
            How::Label(LabelAt::At(label, scale)) => {
                let (x, y) = (n(label.at.x), n(label.at.y));
                format!("{x} {y} {} {}", n(*scale), label.text)
            }
            How::Label(_) | How::Frame(None) => "waits".into(),
            How::Group(font, top) => format!("{} {}", n(*font), n(*top)),
            How::Frame(Some(name)) => format!("{} {}", n(name.scale), name.kind),
        }
    }
}

/// `growsFar`: whether a card is drawn another way far out: not a note, whose words are all it has, nor
/// a sign without a word.
fn grows_far(data: &CardData) -> bool {
    let shape = data.shape.as_deref().filter(|shape| !shape.is_empty());
    let uml = data.uml.as_ref();
    shape != Some("stickyNote")
        && !(shape.is_none() && control_node_size(uml).is_some())
        && vertex_size(uml).is_none()
}

/// How a card is drawn far out, where it is another way than near.
pub(super) fn card_far(card: &SceneCard, far: &Far) -> Option<How> {
    grows_far(&card.data).then_some(How::Card(far.step, far.tight))
}

/// A piece drawn anew so.
pub(super) fn drawn_so(
    drawn: &Drawn,
    how: &How,
    far: &Far,
    level: Level,
    drawing: &Drawing,
) -> Rc<Piece> {
    let labelled = |c: &SceneConnector, label: &LabelAt| {
        let (said, scale) = match label {
            LabelAt::At(label, scale) => (Some(label), *scale),
            _ => (None, 1.0),
        };
        let c = SceneConnector {
            label: said.map(|label| label.text.clone()),
            label_at: said.map(|label| label.at),
            ..c.clone()
        };
        lines::connector(&c, drawing, scale)
    };
    let items = match how {
        How::Card(..) => drawn.card().map(|card| {
            let live = drawing.live.map(|live| Live {
                far: Some(far),
                ..live
            });
            card_items(card, &Drawing { live, ..*drawing })
        }),
        How::Label(label) => drawn.connector().map(|(_, c)| labelled(c, label)),
        How::Group(font, top) => (drawn.group()).map(|group| {
            vec![lines::group_frame(
                group,
                drawing,
                Some((font / LABEL_FONT, *top)),
            )]
        }),
        How::Frame(name) => (drawn.boundary()).map(|frame| lines::boundary(frame, drawing, *name)),
    };
    let items = items.unwrap_or_default();
    let said = how.said(far, &items);
    let mut piece = redrawn(&drawn.piece, items, drawing);
    piece.soon = matches!(how, How::Label(LabelAt::Soon)).then_some(true);
    let piece = piece_at(&Rc::new(piece), level);
    let said = match &piece.drawn_as {
        Some(more) => format!("{said} {more}"),
        None => said,
    };
    Rc::new(Piece {
        drawn_as: Some(said),
        ..Rc::unwrap_or_clone(piece)
    })
}

pub(super) struct FarView {
    pub places: FarPlaces,
    level: Level,
    /// The pieces drawn anew for this step of the zoom, as they were last.
    drawn: HashMap<usize, (How, Rc<Piece>)>,
}

impl FarView {
    pub(super) fn new(pieces: &[Drawn], from: &LaidFrom) -> FarView {
        FarView {
            places: FarPlaces::new(pieces, from),
            level: Level::Full,
            drawn: HashMap::default(),
        }
    }

    /// The sizes at the step the picture went to last.
    pub(super) fn far(&self) -> Option<&Far> {
        self.places.far.as_ref()
    }

    /// Whether the picture went to this step last.
    pub(super) fn is_at(&self, far: &Far) -> bool {
        self.far() == Some(far)
    }

    /// Goes to a zoom: no label is placed for it yet.
    pub(super) fn go_to(&mut self, on: On, zoom: f64, sight: Option<&Sight>, lit: &Lit) {
        let was = self.far().map(|far| far.step);
        self.places.go_to(on, zoom, sight, lit);
        self.level = level_at(zoom);
        if self.far().map(|far| far.step) != was {
            self.drawn.clear();
        }
    }

    /// Places so many more labels: the pieces of their lines as they are drawn now, and whether there
    /// are more to place.
    pub(super) fn place(&mut self, on: On, count: usize) -> (Vec<Rc<Piece>>, bool) {
        let lines = self.places.place(on, count).to_vec();
        let pieces = lines.into_iter().map(|line| self.at(on, line)).collect();
        (pieces, !self.places.done())
    }

    /// How a piece is drawn; none where that is as near.
    pub(super) fn how(&mut self, on: On, at: usize) -> Option<How> {
        let far = self.places.far?;
        let drawn = &on.pieces[at];
        if let Some(card) = drawn.card() {
            return card_far(card, &far);
        }
        match drawn.piece.of {
            "line" | "frameLine" => {
                let (_, its) = drawn.connector()?;
                its.label.as_deref().filter(|said| !said.is_empty())?;
                self.places.label_of(on, at).map(How::Label)
            }
            "group" => self.places.group_drawn(at),
            "frame" => self.places.frame_drawn(),
            _ => None,
        }
    }

    /// A piece as it is drawn where the picture went to last.
    pub(super) fn at(&mut self, on: On, at: usize) -> Rc<Piece> {
        let how = self.how(on, at);
        let (Some(how), Some(far)) = (how, self.places.far) else {
            return piece_at(&on.pieces[at].piece, self.level);
        };
        if let Some((_, piece)) = self.drawn.get(&at).filter(|(was, _)| *was == how) {
            return piece.clone();
        }
        let piece = drawn_so(&on.pieces[at], &how, &far, self.level, on.drawing);
        self.drawn.insert(at, (how, piece.clone()));
        piece
    }

    /// A piece as it was given last for this step, if it was drawn anew for it.
    pub(super) fn given(&self, at: usize) -> Option<&Piece> {
        self.drawn.get(&at).map(|(_, piece)| &**piece)
    }

    /// Those that are wanted in a part of the view, or in all of it.
    pub(super) fn within(
        &mut self,
        on: On,
        area: Option<&Area>,
        wanted: &dyn Fn(&Piece) -> bool,
    ) -> Vec<Rc<Piece>> {
        let mut found = Vec::new();
        for (at, one) in on.pieces.iter().enumerate() {
            if wanted(&one.piece) && area.is_none_or(|area| self.near(on, at, area)) {
                let now = self.at(on, at);
                if area.is_none_or(|area| reaches(&now.room, area)) {
                    found.push(now);
                }
            }
        }
        found
    }

    /// Whether a piece may reach into a part of the view, as it is drawn now.
    fn near(&mut self, on: On, at: usize, area: &Area) -> bool {
        let piece = &on.pieces[at].piece;
        let area = &far_around(area, piece);
        if reaches(&piece.room, area) {
            return true;
        }
        if !matches!(piece.of, "line" | "frameLine") {
            return false;
        }
        let Some(LabelAt::At(label, scale)) = self.places.label_of(on, at) else {
            return false;
        };
        let size = |said: &str| lines::label_drawn(said, on.drawing.measure);
        reaches(&box_of(&size, &label, LABEL_FONT * scale), area)
    }

    /// Lights lines at a zoom, and gives the pieces that are drawn another way for that, or for others
    /// that were lit before.
    pub(super) fn light(&mut self, on: On, lit: &Lit, zoom: f64) -> Vec<Rc<Piece>> {
        let mut lines = self.places.touched(on);
        self.places.light(lit, zoom);
        for line in self.places.touched(on) {
            if !lines.contains(&line) {
                lines.push(line);
            }
        }
        lines.into_iter().map(|line| self.at(on, line)).collect()
    }
}
