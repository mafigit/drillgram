//! `Grid`: where things lie in a drawing, by cells of the plane, so that what holds or lies near a
//! place is found among those of its cell. Which of two as good is taken goes by the order they are
//! found in, so the order is the reference's: a point's cell, then those too large for cells; a
//! rectangle's, those first, then its cells column by column.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;

use crate::import::drawn::{Rect, holds};
use crate::import::pattern::give_up;

/// The side of a cell, in the drawing's pixels.
const CELL: f64 = 256.0;
/// A rectangle over more cells than this is in every cell's list.
const MANY_CELLS: f64 = 4096.0;
/// How often things may stand in the lists of one grid.
const MOST: usize = 20_000_000;

/// The cell of a place. No drawing here reaches further than a whole number says exactly (`FARTHEST`).
fn cell(at: f64) -> i64 {
    (at / CELL).floor() as i64
}

pub(super) struct Grid {
    rects: Vec<Rect>,
    cells: HashMap<(i64, i64), Vec<u32>>,
    /// The cells there are, column by column.
    columns: Vec<(i64, i64)>,
    everywhere: Vec<u32>,
    /// By which search each was found last, so that it is found once.
    found: RefCell<Vec<u32>>,
    search: Cell<u32>,
}

impl Grid {
    /// The things at these rectangles, each in the list of every cell its rectangle, grown by `by`, covers.
    pub(super) fn new(rects: impl IntoIterator<Item = Rect>, by: f64) -> Grid {
        let rects: Vec<Rect> = rects.into_iter().collect();
        let mut cells: HashMap<(i64, i64), Vec<u32>> = HashMap::new();
        let mut everywhere = Vec::new();
        let mut listed = 0;
        for (at, r) in rects.iter().enumerate() {
            let (x0, y0) = (cell(r.x - by), cell(r.y - by));
            let (x1, y1) = (cell(r.x + r.width + by), cell(r.y + r.height + by));
            let over = (x1 - x0 + 1) as f64 * (y1 - y0 + 1) as f64;
            if over > MANY_CELLS {
                everywhere.push(at as u32);
                continue;
            }
            listed += over as usize;
            if listed > MOST {
                give_up("a drawing of too many large shapes over one another");
                break;
            }
            for x in x0..=x1 {
                for y in y0..=y1 {
                    cells.entry((x, y)).or_default().push(at as u32);
                }
            }
        }
        let mut columns: Vec<(i64, i64)> = cells.keys().copied().collect();
        columns.sort_unstable();
        let found = RefCell::new(vec![0; rects.len()]);
        Grid {
            rects,
            cells,
            columns,
            everywhere,
            found,
            search: Cell::new(0),
        }
    }

    pub(super) fn rect(&self, at: usize) -> &Rect {
        &self.rects[at]
    }

    /// Those whose (grown) rectangle may cover a point.
    pub(super) fn at(&self, x: f64, y: f64) -> impl Iterator<Item = usize> {
        let here = self.cells.get(&(cell(x), cell(y)));
        here.into_iter()
            .flatten()
            .chain(&self.everywhere)
            .map(|at| *at as usize)
    }

    /// Those whose (grown) rectangle may meet a rectangle, each once.
    pub(super) fn over(&self, r: &Rect) -> Vec<usize> {
        let search = self.search.get() + 1;
        self.search.set(search);
        let mut seen = self.found.borrow_mut();
        let mut found: Vec<usize> = self.everywhere.iter().map(|at| *at as usize).collect();
        // Those everywhere are in no cell's list.
        let mut take = |list: &[u32]| {
            for at in list {
                let at = *at as usize;
                if seen[at] != search {
                    seen[at] = search;
                    found.push(at);
                }
            }
        };
        let (x0, y0) = (cell(r.x), cell(r.y));
        let (x1, y1) = (cell(r.x + r.width), cell(r.y + r.height));
        let over = (x1 - x0 + 1) as f64 * (y1 - y0 + 1) as f64;
        if over > self.columns.len() as f64 {
            // More cells than there are: those there are, in the same order.
            let from = self.columns.partition_point(|place| *place < (x0, y0));
            for place in &self.columns[from..] {
                if place.0 > x1 {
                    break;
                }
                if (y0..=y1).contains(&place.1) {
                    take(&self.cells[place]);
                }
            }
        } else {
            for x in x0..=x1 {
                for y in y0..=y1 {
                    if let Some(list) = self.cells.get(&(x, y)) {
                        take(list);
                    }
                }
            }
        }
        found
    }

    /// `smallestHolding`: the smallest that holds a rectangle, but those that are the thing itself.
    pub(super) fn smallest_holding(
        &self,
        rect: &Rect,
        is_self: impl Fn(usize) -> bool,
    ) -> Option<usize> {
        self.at(rect.x, rect.y)
            .filter(|at| !is_self(*at) && holds(self.rect(*at), rect))
            .reduce(|best, at| {
                if self.rect(at).area() < self.rect(best).area() {
                    at
                } else {
                    best
                }
            })
    }
}
