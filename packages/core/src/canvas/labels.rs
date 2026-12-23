//! The labels of lines far out (apps/web `components/canvas/farLabels.ts`): zoomed out, a line's
//! label is drawn larger, beside its own line, wherever it has room clear of the names and of the
//! other labels; a selected card's and one pointed at say their technology too. A text is as wide
//! as the core's text layout has it (`src/text`, the role `label`), to its last bit: the reference
//! measures it at ten times its size, so that it is not rounded to the pixels of 12 px. And the
//! boxes of the labels at their own size, which a fit shows (`labelBoxes.ts`).

use std::collections::HashSet;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use super::fit::FAR_NAME_MOST;
use crate::display::parts::timing_boxes;
use crate::frames::Rect;
use crate::js::{hypot, round, trim};
use crate::model::{Point, Size};
use crate::quick::HashMap;
use crate::scene::ViewParts;
use crate::scene::geometry::{centre_of, js_max, js_min};
use crate::text::{Measure, Role};

/// The least a label drawn larger is on the screen, in px.
pub const LEGIBLE_LABEL: f64 = 10.0;
/// What a label of a selected card's line is on the screen far out, px.
pub const LIT_LABEL: f64 = 11.0;
/// A label's own size, px of the diagram.
pub const LABEL_FONT: f64 = 12.0;
/// Room kept between a label and what it must not lie on, px of a label at its own size.
const CLEARANCE: f64 = 4.0;
/// How much of its line a label leaves in sight at either end, the arrowhead's.
const END: f64 = 12.0;
/// Of the air a fit leaves round the diagram, what a label drawn larger may take, px of the screen.
const AIR_TAKEN: f64 = 16.0;
/// How far a label drawn larger stands from its own line, px of a label at its own size.
const TIE: f64 = 3.0;
/// Clear of each other by a gap, less a hair for the sums that put a label there.
const HAIR: f64 = 1e-6;
/// The most places tried along a piece of a line, those nearest to where the engine put its label: a
/// line of more than 110,000 px is longer than any diagram has.
const MOST_STEPS: f64 = 10_000.0;

/// `farLabelFont`: a label's own size near in, else at least `LEGIBLE_LABEL` px of the screen, in
/// steps of 2; where that would be larger than a card's name it keeps its own size, and waits.
pub fn far_label_font(zoom: f64) -> f64 {
    let font = js_max(LABEL_FONT, (LEGIBLE_LABEL / zoom / 2.0).ceil() * 2.0);
    if font <= FAR_NAME_MOST {
        font
    } else {
        LABEL_FONT
    }
}

/// `litLabelFont`: a selected card's lines' labels, `LIT_LABEL` px of the screen at the least.
pub fn lit_label_font(zoom: f64) -> f64 {
    js_max(LABEL_FONT, (LIT_LABEL / zoom / 2.0).ceil() * 2.0)
}

/// `airOf`: how far past what a fit shows a label drawn at `font` may reach, px of the diagram.
fn air_of(font: f64, least: f64) -> f64 {
    (AIR_TAKEN * (font - 2.0)) / least
}

/// `shortLabel`: a label's words without its technology ("Reads rides from [SQL]"), where it has
/// one, or without the blanks around it.
pub fn short_label(text: &str) -> Option<&str> {
    // The last pair of brackets, at the very end. It begins at the first
    // bracket opened since one was closed.
    let short = text.strip_suffix(']').and_then(|open| {
        let since = open.rfind(']').map_or(0, |closed| closed + 1);
        let at = since + open[since..].find('[')?;
        Some(&text[..at])
    });
    let short = trim(short.unwrap_or(text));
    (short != text && !short.is_empty()).then_some(short)
}

fn words_of(text: &str) -> &str {
    short_label(text).unwrap_or(text)
}

/// A line's label: its words, its line's points and the middle of the place the engine found for
/// it; and what else it may not lie on, though its line crosses it.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FarLabelInput {
    pub id: String,
    pub text: String,
    pub route: Vec<Point>,
    pub at: Point,
    #[serde(default)]
    pub keep_off: Vec<Rect>,
}

/// Where a label drawn larger goes, its middle, and what it says there.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FarLabel {
    pub text: String,
    pub at: Point,
}

/// The labels placed, each where it goes, and those with no place, which wait.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Placed {
    pub places: Vec<(String, FarLabel)>,
    pub waiting: Vec<String>,
}

/// What the labels are placed by, but the labels.
#[derive(Clone, Debug)]
pub struct Around {
    pub obstacles: Vec<Rect>,
    /// What a fit shows: every card and every frame.
    pub room: Rect,
    /// The size the labels are drawn at, px of the diagram.
    pub font: f64,
    /// The part of the diagram on the canvas, where not all of it is.
    pub within: Option<Rect>,
}

/// The box a label takes at its own size, its text as wide as it is (`exactLabelSize`).
fn exact_size(measure: &Measure, text: &str) -> Size {
    let width = measure.width(Role::Label, text);
    // A run the client has not measured yet is asked for, and the answer is not given.
    let width = if width.is_finite() { width } else { 0.0 };
    Size {
        width: width + 12.0,
        height: 22.0,
    }
}

/// `boxOfPlace`: the box a label placed at `font` px of the diagram takes.
pub fn box_of_place(measure: &Measure, place: &FarLabel, font: f64) -> Rect {
    let own = exact_size(measure, &place.text);
    let (width, height) = (
        (own.width * font) / LABEL_FONT,
        (own.height * font) / LABEL_FONT,
    );
    Rect {
        x: place.at.x - width / 2.0,
        y: place.at.y - height / 2.0,
        width,
        height,
    }
}

fn clear(a: &Rect, b: &Rect, gap: f64) -> bool {
    crate::work::did(1);
    a.x + a.width + gap - HAIR <= b.x
        || b.x + b.width + gap - HAIR <= a.x
        || a.y + a.height + gap - HAIR <= b.y
        || b.y + b.height + gap - HAIR <= a.y
}

fn within(b: &Rect, room: &Rect) -> bool {
    b.x >= room.x - HAIR
        && b.y >= room.y - HAIR
        && b.x + b.width <= room.x + room.width + HAIR
        && b.y + b.height <= room.y + room.height + HAIR
}

/// The pieces of a line, as boxes without a width or a height.
fn pieces_of(route: &[Point]) -> Vec<Rect> {
    route
        .windows(2)
        .map(|ends| {
            let (from, to) = (ends[0], ends[1]);
            Rect {
                x: js_min(from.x, to.x),
                y: js_min(from.y, to.y),
                width: (from.x - to.x).abs(),
                height: (from.y - to.y).abs(),
            }
        })
        .collect()
}

/// How far a box lies from the nearest of these pieces of a line.
fn distance_to(b: &Rect, pieces: &[Rect]) -> f64 {
    pieces.iter().fold(f64::INFINITY, |best, piece| {
        let dx = js_max(
            js_max(0.0, piece.x - (b.x + b.width)),
            b.x - (piece.x + piece.width),
        );
        let dy = js_max(
            js_max(0.0, piece.y - (b.y + b.height)),
            b.y - (piece.y + piece.height),
        );
        js_min(best, hypot(dx, dy))
    })
}

/// Boxes by the squares of the diagram they reach into, each with whose it is, so that a place is held
/// against what is near it and not against all there is.
#[derive(Default)]
struct ByPlace {
    boxes: Vec<(Rect, usize)>,
    squares: HashMap<(i64, i64), Vec<usize>>,
    /// Those in more squares than are worth it, or in none that has a number: near everything.
    vast: Vec<usize>,
}

/// How wide a square is, px of the diagram: about a card and the room beside it.
const SQUARE: f64 = 512.0;
/// The most squares a box is put in, or looked for in.
const MOST_SQUARES: f64 = 256.0;

/// The squares a box reaches into, `by` more to every side; none where they are too many.
fn squares_of(b: &Rect, by: f64) -> Option<impl Iterator<Item = (i64, i64)>> {
    let square = |at: f64| (at / SQUARE).floor();
    let (left, right) = (square(b.x - by), square(b.x + b.width + by));
    let (top, bottom) = (square(b.y - by), square(b.y + b.height + by));
    let many = (right - left + 1.0) * (bottom - top + 1.0);
    // Beyond 2^53 a square has no neighbour. What is no number is in none of these.
    let near = [left, right, top, bottom].iter().all(|at| at.abs() < 1e15);
    if !near || right < left || bottom < top || many > MOST_SQUARES {
        return None;
    }
    let (left, right, top, bottom) = (left as i64, right as i64, top as i64, bottom as i64);
    Some((left..=right).flat_map(move |x| (top..=bottom).map(move |y| (x, y))))
}

impl ByPlace {
    fn put(&mut self, b: Rect, whose: usize) {
        let at = self.boxes.len();
        self.boxes.push((b, whose));
        match squares_of(&b, 0.0) {
            Some(squares) => {
                for square in squares {
                    self.squares.entry(square).or_default().push(at);
                }
            }
            None => self.vast.push(at),
        }
    }

    /// Those that reach within `by` of one of these places, and maybe some more, each once.
    fn near(&self, places: &[Rect], by: f64) -> Vec<&(Rect, usize)> {
        let mut found = self.vast.clone();
        for place in places {
            let Some(squares) = squares_of(place, by) else {
                return self.boxes.iter().collect();
            };
            for square in squares {
                found.extend(self.squares.get(&square).into_iter().flatten());
            }
        }
        found.sort_unstable();
        found.dedup();
        found.into_iter().map(|at| &self.boxes[at]).collect()
    }
}

/// What a label drawn larger keeps to: what a fit shows and the air round it, what it may not lie on
/// (the cards, the labels placed before it), the lines by whose they are.
struct Ground<'a> {
    room: Rect,
    solid: ByPlace,
    lines: IndexMap<&'a str, Vec<Rect>>,
    /// Their pieces, by the line's place in `lines`.
    pieces: ByPlace,
    scale: f64,
}

fn ground_of<'a>(
    labels: impl Iterator<Item = &'a FarLabelInput>,
    around: &'a Around,
    least: f64,
) -> Ground<'a> {
    let air = air_of(around.font, least);
    let shown = around.room;
    let aired = Rect {
        x: shown.x - air,
        y: shown.y - air,
        width: shown.width + 2.0 * air,
        height: shown.height + 2.0 * air,
    };
    // Where a fit shows only a part of the diagram, that part of it (#78).
    let part = around.within;
    let left = js_max(aired.x, part.map_or(f64::NEG_INFINITY, |p| p.x));
    let top = js_max(aired.y, part.map_or(f64::NEG_INFINITY, |p| p.y));
    let right = js_min(
        aired.x + aired.width,
        part.map_or(f64::INFINITY, |p| p.x + p.width),
    );
    let bottom = js_min(
        aired.y + aired.height,
        part.map_or(f64::INFINITY, |p| p.y + p.height),
    );
    let lines: IndexMap<&str, Vec<Rect>> = labels
        .map(|label| (label.id.as_str(), pieces_of(&label.route)))
        .collect();
    let (mut solid, mut pieces) = (ByPlace::default(), ByPlace::default());
    for obstacle in &around.obstacles {
        solid.put(*obstacle, 0);
    }
    for (whose, line) in lines.values().enumerate() {
        for piece in line {
            pieces.put(*piece, whose);
        }
    }
    Ground {
        room: Rect {
            x: left,
            y: top,
            width: js_max(0.0, right - left),
            height: js_max(0.0, bottom - top),
        },
        solid,
        lines,
        pieces,
        scale: around.font / LABEL_FONT,
    }
}

/// `besideLine`: the places beside a line's pieces for a box of this size, `tie` off the piece on
/// either side: its middle at the piece's, at the engine's place, `clear` from either end, and along
/// the piece in steps of half its height, `MOST_STEPS` at most about `at`. The nearest to `at` first.
fn beside_line(pieces: &[Rect], size: Size, tie: f64, at: Point, clear: f64) -> Vec<Rect> {
    let step = size.height / 2.0;
    let mut places: Vec<(f64, Rect)> = Vec::new();
    for piece in pieces {
        let upright = piece.width == 0.0;
        let (low, high) = if upright {
            (piece.y, piece.y + piece.height)
        } else {
            (piece.x, piece.x + piece.width)
        };
        let half = if upright { size.height } else { size.width } / 2.0;
        let along = if upright { at.y } else { at.x };
        let last = ((high - low) / step).floor();
        let about = round((along - low) / step);
        let first = js_max(0.0, js_min(about - MOST_STEPS / 2.0, last - MOST_STEPS));
        // As many as an array of that length has: none of what is no number.
        let count = (js_min(last - first, MOST_STEPS) + 1.0) as usize;
        let fixed = [
            (low + high) / 2.0,
            along,
            low + clear + half,
            high - clear - half,
        ]
        .into_iter()
        .filter(|middle| *middle >= low && *middle <= high);
        let steps = (0..count).map(|i| low + (first + i as f64) * step);
        for middle in fixed.chain(steps) {
            for before in [true, false] {
                let (x, y) = match (upright, before) {
                    (true, true) => (piece.x - tie - size.width, middle - half),
                    (true, false) => (piece.x + tie, middle - half),
                    (false, true) => (middle - half, piece.y - tie - size.height),
                    (false, false) => (middle - half, piece.y + tie),
                };
                let place = Rect {
                    x,
                    y,
                    width: size.width,
                    height: size.height,
                };
                let middle = centre_of(&place);
                places.push((hypot(middle.x - at.x, middle.y - at.y), place));
            }
        }
    }
    // A stable sort, as the browser's: of two as near, the one tried first.
    crate::js::sort_by(&mut places, |a, b| a.0.total_cmp(&b.0));
    places.into_iter().map(|(_, place)| place).collect()
}

/// `placeLabel`: where a label goes, saying the first of `texts` that has room, clear of what is
/// `taken` already, and of what the ground has; none where none has. It stays where the engine put it where it lies on nothing
/// there and stands beside its own line, at most `TIE` away; else it goes beside its line, as near
/// the engine's place as it can. It stands where it crosses no other line where there is such a
/// place; else across one.
fn place_label(
    measure: &Measure,
    label: &FarLabelInput,
    texts: &[&str],
    ground: &Ground,
    taken: &[Rect],
) -> Option<(String, Rect)> {
    let scale = ground.scale;
    let (whose, _, own) = ground.lines.get_full(label.id.as_str())?;
    let gap = CLEARANCE * scale;
    let tie = TIE * scale;
    let reach = END * scale;
    let (Some(first), Some(last)) = (label.route.first(), label.route.last()) else {
        return None;
    };
    // The ends of its own line stay in sight, its arrowhead too.
    let ends = [first, last].map(|end| Rect {
        x: end.x - reach,
        y: end.y - reach,
        width: 2.0 * reach,
        height: 2.0 * reach,
    });
    let sizes: Vec<Size> = texts
        .iter()
        .map(|text| {
            let size = exact_size(measure, text);
            Size {
                width: size.width * scale,
                height: size.height * scale,
            }
        })
        .collect();
    // A place is no further than `TIE` off its own line, so all of it is within this of a piece of
    // it: what is not has no say.
    let wide = sizes.iter().fold(0.0, |most, size| {
        js_max(most, js_max(size.width, size.height))
    });
    let reached = wide + tie + gap + 1.0;
    let solid = ground.solid.near(own, reached);
    let blocking: Vec<&Rect> = solid
        .iter()
        .map(|(b, _)| b)
        .chain(taken)
        .chain(&label.keep_off)
        .chain(&ends)
        .collect();
    let others = ground.pieces.near(own, reached);
    let others: Vec<&Rect> = others
        .iter()
        .filter(|(_, line)| *line != whose)
        .map(|(b, _)| b)
        .collect();
    for crossed in [others.as_slice(), &[]] {
        let fits = |b: &Rect| {
            // Beside its own line, tied to it: off it, and no further than `TIE`.
            let tied = || {
                let far = distance_to(b, own);
                far > HAIR && far <= tie + HAIR
            };
            within(b, &ground.room)
                && tied()
                && blocking
                    .iter()
                    .chain(crossed)
                    .all(|other| clear(b, other, gap))
        };
        for (text, scaled) in texts.iter().zip(&sizes) {
            let there = Rect {
                x: label.at.x - scaled.width / 2.0,
                y: label.at.y - scaled.height / 2.0,
                width: scaled.width,
                height: scaled.height,
            };
            let place = if fits(&there) {
                Some(there)
            } else {
                beside_line(own, *scaled, tie, label.at, reach + gap)
                    .into_iter()
                    .find(fits)
            };
            if let Some(place) = place {
                return Some((text.to_string(), place));
            }
        }
    }
    None
}

/// Each label, one after another, where `place_label` finds room for it saying one of `texts_of`
/// it; one that finds none waits (`placeAll`).
fn place_all<'a>(
    measure: &Measure,
    labels: &'a [FarLabelInput],
    texts_of: impl Fn(&'a FarLabelInput) -> Vec<&'a str>,
    mut ground: Ground,
) -> Placed {
    let mut places: IndexMap<&str, FarLabel> = IndexMap::new();
    let mut waiting: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    for label in labels {
        match place_label(measure, label, &texts_of(label), &ground, &[]) {
            Some((text, place)) => {
                ground.solid.put(place, 0);
                let at = centre_of(&place);
                places.insert(&label.id, FarLabel { text, at });
            }
            None if seen.insert(&label.id) => waiting.push(label.id.clone()),
            None => {}
        }
    }
    Placed {
        places: places
            .into_iter()
            .map(|(id, place)| (id.to_string(), place))
            .collect(),
        waiting,
    }
}

/// `farLabels`: far out, the labels of the whole view, each saying its words without the technology
/// where it finds room; nothing where they are drawn at their own size.
pub fn far_labels(measure: &Measure, labels: &[FarLabelInput], around: &Around) -> Option<Placed> {
    if around.font <= LABEL_FONT {
        return None;
    }
    let ground = ground_of(labels.iter(), around, LEGIBLE_LABEL);
    Some(place_all(
        measure,
        labels,
        |label| vec![words_of(&label.text)],
        ground,
    ))
}

fn whole_or_short(label: &FarLabelInput) -> Vec<&str> {
    [label.text.as_str()]
        .into_iter()
        .chain(short_label(&label.text))
        .collect()
}

/// `litLabels`: far out, the labels of a selected card's lines (#69), whole or in their short form.
pub fn lit_labels(measure: &Measure, labels: &[FarLabelInput], around: &Around) -> Placed {
    let ground = ground_of(labels.iter(), around, LIT_LABEL);
    place_all(measure, labels, whole_or_short, ground)
}

/// Labels placed at a size.
#[derive(Clone, Debug, Deserialize)]
pub struct PlacedAt {
    pub font: f64,
    pub places: Vec<(String, FarLabel)>,
}

/// `outOfTheWay`: the labels of the whole view that stay while a card is selected: not those the
/// selected card's labels show themselves, nor those in their way.
pub fn out_of_the_way(measure: &Measure, far: PlacedAt, lit: &PlacedAt) -> Vec<(String, FarLabel)> {
    let gap = (CLEARANCE * lit.font) / LABEL_FONT;
    let lits: Vec<Rect> = lit
        .places
        .iter()
        .map(|(_, place)| box_of_place(measure, place, lit.font))
        .collect();
    far.places
        .into_iter()
        .filter(|(id, place)| {
            let own = box_of_place(measure, place, far.font);
            !lit.places.iter().any(|(other, _)| other == id)
                && lits.iter().all(|b| clear(&own, b, gap))
        })
        .collect()
}

/// `pointedLabel`: far out, the label of a line pointed at or chosen (#79), whole, else its words,
/// clear of the labels `taken` where it can, else over them; none where it has no room at all.
pub fn pointed_label(
    measure: &Measure,
    label: &FarLabelInput,
    lines: &[FarLabelInput],
    around: &Around,
    taken: &[Rect],
) -> Option<FarLabel> {
    let others = lines.iter().filter(|line| line.id != label.id);
    let ground = ground_of([label].into_iter().chain(others), around, LIT_LABEL);
    let texts = whole_or_short(label);
    for taken in [taken, &[]] {
        if let Some((text, place)) = place_label(measure, label, &texts, &ground, taken) {
            return Some(FarLabel {
                text,
                at: centre_of(&place),
            });
        }
    }
    None
}

/// `labelBoxesOf` (labelBoxes.ts): where the labels of a view's lines are drawn at their own size,
/// the lines to the frame's too, and what a sequence or timing diagram draws beyond its cards.
pub fn label_boxes_of(
    parts: &ViewParts,
    routes: &crate::scene::frames::Routes,
    label_size: &dyn Fn(&str) -> Size,
) -> Vec<Rect> {
    let laid = |b: &crate::scene::interaction::LaidBox| Rect {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
    };
    let lifeline = |x: f64, top: f64, bottom: f64| Rect {
        x,
        y: top,
        width: 1.0,
        height: bottom - top,
    };
    let mut boxes: Vec<Rect> = Vec::new();
    if let Some(interaction) = &parts.interaction {
        boxes.extend(interaction.messages.iter().map(|m| laid(&m.label_box)));
        boxes.extend(
            interaction
                .lifelines
                .iter()
                .map(|line| lifeline(line.x, line.top, line.bottom)),
        );
        boxes.extend(interaction.fragments.iter().map(|f| laid(&f.at)));
    }
    if let Some(timing) = &parts.timing {
        boxes.extend(
            timing_boxes(&timing.bands, &timing.constraints, &timing.axis)
                .iter()
                .map(laid),
        );
        boxes.extend(timing.messages.iter().map(|m| laid(&m.label_box)));
    }
    if let Some(sequence) = &parts.sequence {
        boxes.extend(sequence.messages.iter().map(|m| m.label_box));
        boxes.extend(
            sequence
                .lifelines
                .iter()
                .map(|line| lifeline(line.x, line.top, line.bottom)),
        );
        boxes.extend(sequence.boundary);
    }
    let sized = |at: Point, size: Size| Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    };
    for line in &parts.lines {
        let corner = routes.get(&line.id).and_then(|route| route.label_at);
        let label = line.label.as_deref().filter(|label| !label.is_empty());
        if let (Some(at), Some(label)) = (corner, label) {
            boxes.push(sized(at, label_size(label)));
        }
    }
    for line in parts.frame_lines.iter().filter(|l| !l.label.is_empty()) {
        let size = label_size(&line.label);
        let at = Point {
            x: line.label_x - size.width / 2.0,
            y: line.label_y - size.height / 2.0,
        };
        boxes.push(sized(at, size));
    }
    boxes
}
