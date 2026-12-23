//! A card's name around the middle of its room: in two lines at most in the export
//! (`Drawing::wrapped`), in a live picture as the canvas has it (`crate::text::name`), apps/web's
//! `scene/cardName.ts`: a word too long for a line is cut off at the card's edge. A container's is
//! on one line, cut short with "…": what it holds starts under it.

use crate::scene::cards::CardData;
use crate::scene::geometry::{js_max, js_min};
use crate::text::name::{NameLine, name_lines};
use crate::text::roles::Role;

use super::picture::Area;
use super::text::Cut;
use super::{Drawing, Item, text, text_cut, token};

pub(crate) const NAME_LINE: f64 = 18.75;
const NAME_SIZE: f64 = 15.0;
const NAME_WEIGHT: f64 = 600.0;
const BESIDE_OPEN: f64 = 16.0;

/// How a name is set: slanted, underlined (`NameLook`).
#[derive(Clone, Copy, Default)]
pub(crate) struct NameLook {
    pub italic: bool,
    pub underline: bool,
}

/// One line of a name, set in `look`.
fn styled(item: Item, look: NameLook) -> Item {
    item.italic(look.italic).underline(look.underline)
}

/// How a name takes its room.
#[derive(Clone, Copy, Default)]
pub(crate) struct NameRoom {
    pub width: f64,
    /// Beside it, where what is too wide still shows.
    pub pad: f64,
    /// Whether a word too long for a line breaks.
    pub anywhere: bool,
    /// Whether it stays on one line: a container's.
    pub one_line: bool,
    /// How far into its room it starts at the least: `NameRoom::beside_open`.
    pub clear: f64,
}

impl NameRoom {
    /// The room of a card's name.
    pub(crate) fn on(card: &CardData, width: f64) -> Self {
        NameRoom {
            width,
            one_line: card.holds == Some(true),
            ..NameRoom::default()
        }
    }

    /// The room with the sign in the card's corner that opens it kept clear: a container's name
    /// that has nothing over it starts beside that (`besideOpen`).
    pub(crate) fn beside_open(self, card: &CardData, drawing: &Drawing) -> Self {
        let clear = if drawing.live.is_some() && self.one_line && card.opens {
            BESIDE_OPEN
        } else {
            0.0
        };
        NameRoom { clear, ..self }
    }
}

/// A name as the canvas has it (`cardName`).
pub(crate) struct CardName<'n> {
    said: &'n str,
    lines: Vec<NameLine>,
    /// Its one line where it is cut short, in place of `lines`.
    short: Option<Cut>,
    room: NameRoom,
    cut: bool,
    pub height: f64,
    /// How wide it is: its line, or all its room where it takes more than one.
    pub width: f64,
}

impl<'n> CardName<'n> {
    /// In what `room` leaves beside its `clear`.
    pub(crate) fn of(said: &'n str, room: NameRoom, drawing: &Drawing) -> Self {
        let room = NameRoom {
            width: room.width - room.clear,
            ..room
        };
        let mut lines = name_lines(said, room.width, room.anywhere, drawing.measure);
        let long = lines.len() > 1 || lines.iter().any(|line| line.over);
        let short = (room.one_line && long).then(|| {
            lines.truncate(1);
            drawing.cut(said, room.width, Role::Name)
        });
        let cut = short.is_none() && lines.iter().any(|line| line.over);
        let width = match lines.as_slice() {
            [line] if !cut => js_min(line.width, room.width),
            _ => room.width,
        };
        CardName {
            said,
            height: lines.len().max(1) as f64 * NAME_LINE,
            width: if short.is_some() { room.width } else { width },
            lines,
            short,
            room,
            cut,
        }
    }

    /// The name with the left end of its room at x, its top at y: its lines in the middle of its
    /// width, one wider than its room from where that starts.
    pub(crate) fn at(self, x: f64, y: f64, look: NameLook) -> Vec<Item> {
        if let Some(line) = self.short {
            let ink = token("card-foreground");
            let (x, y) = (x + self.room.width / 2.0, y + NAME_LINE / 2.0);
            let line = text_cut(x, y, line, NAME_SIZE, NAME_WEIGHT, ink).in_line(Some(NAME_LINE));
            return vec![styled(line.part("title"), look)];
        }
        let (left, top) = if self.cut { (0.0, 0.0) } else { (x, y) };
        let middle = left + self.width / 2.0;
        let cut = self.cut;
        let lines = self.lines.into_iter().enumerate().map(|(i, line)| {
            let y = top + NAME_LINE * (i as f64 + 0.5);
            let x = if line.over { left } else { middle };
            let ink = token("card-foreground");
            let mut item = text(x, y, line.text, NAME_SIZE, NAME_WEIGHT, ink)
                .in_line(Some(NAME_LINE))
                .anchor(if line.over { "start" } else { "middle" });
            if !cut {
                item = item.part("title");
            }
            styled(item, look)
        });
        let lines = lines.collect();
        if !cut {
            return lines;
        }
        let mut group = Item::group(lines).part("title").at(x, y);
        group.clip = Some(Area {
            x: -self.room.pad,
            y: 0.0,
            width: self.room.width + 2.0 * self.room.pad,
            height: self.height,
        });
        vec![group.full(Some(self.said.to_string()))]
    }
}

/// `nameOf`: a name around the middle of its room.
pub(crate) enum Name<'n> {
    Live(CardName<'n>),
    Export(Vec<Cut>),
}

impl<'n> Name<'n> {
    pub(crate) fn of(said: &'n str, room: NameRoom, drawing: &Drawing) -> Self {
        match drawing.live {
            Some(_) => Name::Live(CardName::of(said, room, drawing)),
            None => Name::Export(drawing.wrapped(said, room.width, 2, Role::Name)),
        }
    }

    pub(crate) fn height(&self) -> f64 {
        match self {
            Name::Live(name) => name.height,
            Name::Export(lines) => lines.len().max(1) as f64 * NAME_LINE,
        }
    }

    pub(crate) fn at(self, middle: f64, top: f64, look: NameLook) -> Vec<Item> {
        let lines = match self {
            Name::Live(name) => {
                let (room, clear) = (name.room.width + name.room.clear, name.room.clear);
                let left = js_max(middle - name.width / 2.0, middle - room / 2.0 + clear);
                return name.at(left, top, look);
            }
            Name::Export(lines) => lines,
        };
        let line = |(i, line)| {
            let y = top + NAME_LINE * (i as f64 + 0.5);
            let ink = token("card-foreground");
            let item = text_cut(middle, y, line, NAME_SIZE, NAME_WEIGHT, ink).part("title");
            styled(item, look)
        };
        lines.into_iter().enumerate().map(line).collect()
    }
}
