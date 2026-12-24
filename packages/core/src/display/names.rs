//! A card's name around the middle of its room: in two lines at most in the export
//! (`Drawing::wrapped`), in a live picture as the canvas has it (`crate::text::name`), apps/web's
//! `scene/cardName.ts`: a word too long for a line is cut off at the card's edge. A container's is
//! on one line, cut short with "…": what it holds starts under it.

use crate::scene::cards::CardData;
use crate::scene::geometry::{js_max, js_min};
use crate::text::name::{FarName, NameLine, name_lines};
use crate::text::roles::Role;

use super::far_card::chip_room;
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
    /// What a sign takes of it at its left: `NameRoom::beside_open`.
    pub clear: f64,
    /// What is free at its right besides, as much as its icons take at its left.
    pub spare: f64,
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

    /// The room with the sign in the card's corner that opens it: a name at the top of a card with
    /// nothing over it starts beside that (`besideOpen`); a code element's stands beside its badge.
    /// Far out that is a badge at the card's foot, and the chip of its kind is in the corner: a
    /// container's name starts beside it.
    pub(crate) fn beside_open(self, card: &CardData, drawing: &Drawing) -> Self {
        let clear = match (drawing.live, drawing.far()) {
            (Some(_), Some(far)) if self.one_line => chip_room(card, far),
            (Some(_), None) if card.opens && card.kind != "code" => BESIDE_OPEN,
            _ => 0.0,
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
    /// One on one line is cut short to keep `clear` free.
    pub(crate) fn of(said: &'n str, room: NameRoom, drawing: &Drawing) -> Self {
        let room = NameRoom {
            width: room.width - if room.one_line { room.clear } else { 0.0 },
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
                if line.goes_on {
                    item = item.data("goes-on", "");
                }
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

/// `nameOf`: a name around the middle of its room; far out larger, in a room so high, a container's
/// in that of one line near: what stands in it starts under that.
pub(crate) enum Name<'n> {
    Live(CardName<'n>),
    Far(&'n str, FarName, NameRoom),
    Export(Vec<Cut>),
}

impl<'n> Name<'n> {
    pub(crate) fn of(said: &'n str, room: NameRoom, height: f64, drawing: &Drawing) -> Self {
        if let Some(far) = drawing.far() {
            let height = match room.one_line {
                true => js_min(height, NAME_LINE),
                false => height,
            };
            let name = FarName::of(
                said,
                room.width - room.clear,
                far.name,
                far.tight,
                height,
                drawing.measure,
            );
            return Name::Far(said, name, room);
        }
        match drawing.live {
            Some(_) => Name::Live(CardName::of(said, room, drawing)),
            None => Name::Export(drawing.wrapped(said, room.width, 2, Role::Name)),
        }
    }

    pub(crate) fn height(&self) -> f64 {
        match self {
            Name::Live(name) => name.height,
            Name::Far(_, name, _) => name.lines.len() as f64 * name.tall,
            Name::Export(lines) => lines.len().max(1) as f64 * NAME_LINE,
        }
    }

    pub(crate) fn at(self, middle: f64, top: f64, look: NameLook) -> Vec<Item> {
        let lines = match self {
            Name::Live(name) => {
                // `nameStart`: in the middle while that is clear of the sign, else as far to the
                // right as it must and as there is room.
                let NameRoom { clear, spare, .. } = name.room;
                let room = name.room.width + if name.room.one_line { clear } else { 0.0 };
                let free = room - name.width;
                let start = js_max(free / 2.0, js_min(clear, free + spare));
                let left = middle - room / 2.0 + start;
                return name.at(left, top, look);
            }
            Name::Far(said, name, room) => {
                let widths = name.lines.iter().map(|(_, width)| *width);
                let width = widths.fold(f64::NEG_INFINITY, js_max) * (name.size / NAME_SIZE);
                let beside = js_max(0.0, room.clear - (room.width - width) / 2.0);
                return far_lines(said, name, middle + beside, top, look);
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

/// `farCardName`, drawn: its lines around their middle, the last with all of the name where that is cut.
fn far_lines(said: &str, name: FarName, middle: f64, top: f64, look: NameLook) -> Vec<Item> {
    let FarName {
        lines,
        cut,
        size,
        tall,
    } = name;
    let count = lines.len();
    let line = |(i, (line, width)): (usize, (String, f64))| {
        let y = top + tall * (i as f64 + 0.5);
        let ink = token("card-foreground");
        let mut item = text(middle, y, line, size, NAME_WEIGHT, ink)
            .in_line(Some(tall))
            .part("title")
            .full((cut && i + 1 == count).then(|| said.to_string()));
        item.width = Some(width * (size / NAME_SIZE));
        styled(item, look)
    };
    lines.into_iter().enumerate().map(line).collect()
}
