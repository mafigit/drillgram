//! A card's name around the middle of its room: in two lines at most in the export
//! (`Drawing::wrapped`), in a live picture as the canvas has it (`crate::text::name`), apps/web's
//! `scene/cardName.ts`: a word too long for a line is cut off at the card's edge.

use crate::scene::geometry::js_min;
use crate::text::name::{NameLine, name_lines};
use crate::text::roles::Role;

use super::picture::Area;
use super::text::Cut;
use super::{Drawing, Item, text, text_cut, token};

pub(crate) const NAME_LINE: f64 = 18.75;
const NAME_SIZE: f64 = 15.0;
const NAME_WEIGHT: f64 = 600.0;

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

/// A name as the canvas has it (`cardName`).
pub(crate) struct CardName<'n> {
    said: &'n str,
    lines: Vec<NameLine>,
    room: f64,
    /// Beside its room, where what is too wide still shows.
    pad: f64,
    cut: bool,
    pub height: f64,
    /// How wide it is: its line, or all its room where it takes more than one.
    pub width: f64,
}

impl<'n> CardName<'n> {
    pub(crate) fn of(
        said: &'n str,
        room: f64,
        pad: f64,
        anywhere: bool,
        drawing: &Drawing,
    ) -> Self {
        let lines = name_lines(said, room, anywhere, drawing.measure);
        let cut = lines.iter().any(|line| line.over);
        let width = match lines.as_slice() {
            [line] if !cut => js_min(line.width, room),
            _ => room,
        };
        CardName {
            said,
            height: lines.len().max(1) as f64 * NAME_LINE,
            lines,
            room,
            pad,
            cut,
            width,
        }
    }

    /// The name with the left end of its room at x, its top at y: its lines in the middle of its
    /// width, one wider than its room from where that starts.
    pub(crate) fn at(self, x: f64, y: f64, look: NameLook) -> Vec<Item> {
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
            x: -self.pad,
            y: 0.0,
            width: self.room + 2.0 * self.pad,
            height: self.height,
        });
        vec![group.full(Some(self.said.to_string()))]
    }
}

/// `nameOf`: a name around the middle of its room, `pad` beside it.
pub(crate) enum Name<'n> {
    Live(CardName<'n>),
    Export(Vec<Cut>),
}

impl<'n> Name<'n> {
    pub(crate) fn of(said: &'n str, room: f64, pad: f64, drawing: &Drawing) -> Self {
        match drawing.live {
            Some(_) => Name::Live(CardName::of(said, room, pad, false, drawing)),
            None => Name::Export(drawing.wrapped(said, room, 2, Role::Name)),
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
                let left = middle - name.width / 2.0;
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
