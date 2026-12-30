//! The texts of a drawing: shaped once, kept as signs and places, and drawn from one outline a sign. (usvg keeps
//! the outline of every letter of every text, which is most of what a large diagram would take.)

use std::collections::HashMap;
use std::ops::Range;

use harfrust::{Buffer, Direction, ShapeOptions, ShapePlan, ShapePlanKey, ShaperFont};
use resvg::tiny_skia::{
    FillRule, LineJoin, Paint, Path, PathBuilder, PixmapMut, Rect, Stroke, Transform,
};
use skrifa::font::glyph::outline::{DrawOptions, PathSink};
use skrifa::{DrawMemory, Font, GlyphId};
use unicode_segmentation::UnicodeSegmentation;

use crate::faces::{FACES, SIGNS, face_of};

/// How far a sign leans where a font has no slanted face, as browsers lean it.
const SLANT: f32 = 0.25;

/// What a text says of how it looks, as the core writes it.
pub struct Look {
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub mono: bool,
    pub weight: u16,
    /// Whether `x` is its start, its middle or its end: 0, a half or 1.
    pub anchor: f32,
    pub central: bool,
    pub italic: bool,
    pub underline: bool,
    pub spacing: f32,
    pub fill: Option<[u8; 4]>,
    /// Its outline, under the fill, and how wide.
    pub stroke: Option<([u8; 4], f32)>,
    pub opacity: f32,
}

pub struct Text {
    look: Look,
    face: usize,
    signs: Box<[Sign]>,
    width: f32,
}

struct Sign {
    /// The face it is of, or `HOLES`.
    of: u16,
    which: u16,
    /// Where it stands on the line, from the text's start.
    x: f32,
}

/// In the place of a sign that no font has: a frame, as wide as a sign of its kind is about. The widths are shares of the
/// size: a letter's, an ideograph's and an emoji's, as packages/core/src/text/guess.rs has them.
const HOLES: u16 = u16::MAX;
const HOLE: [f32; 3] = [0.58, 1.0, 1.25];

fn hole_of(cluster: &str) -> u16 {
    let any = |is: fn(char) -> bool| cluster.chars().any(is);
    if any(|c| matches!(c, '\u{fe0f}' | '\u{2705}'..='\u{27bf}' | '\u{1f000}'..='\u{1faff}')) {
        2
    } else {
        u16::from(any(|c| {
            matches!(c, '\u{1100}'..='\u{115f}' | '\u{2e80}'..='\u{a4cf}' | '\u{ac00}'..='\u{d7a3}'
                | '\u{f900}'..='\u{faff}' | '\u{fe30}'..='\u{fe6f}' | '\u{ff00}'..='\u{ff60}'
                | '\u{ffe0}'..='\u{ffe6}' | '\u{20000}'..='\u{3fffd}')
        }))
    }
}

/// Its frame, for a size of 1.
fn frame(which: u16) -> Option<Path> {
    const LINE: f32 = 0.06;
    let (left, right) = (0.08, HOLE[usize::from(which)] - 0.08);
    let mut path = PathBuilder::new();
    path.push_rect(Rect::from_ltrb(left, 0.0, right, 0.7)?);
    // The other way round, so that it is a hole in the first.
    path.move_to(left + LINE, LINE);
    path.line_to(left + LINE, 0.7 - LINE);
    path.line_to(right - LINE, 0.7 - LINE);
    path.line_to(right - LINE, LINE);
    path.close();
    path.finish()
}

struct Set {
    font: Font,
    plans: Vec<ShapePlan>,
    outlines: HashMap<u16, Option<Path>>,
    em: f32,
    /// How far under the middle of a line its base is, of the size.
    middle: f32,
}

impl Set {
    fn shape(&mut self, said: &str, buffer: &mut Buffer) -> bool {
        buffer.push_str(said);
        buffer.set_direction(Direction::LeftToRight);
        buffer.guess_segment_properties();
        let (script, language) = (buffer.script(), buffer.language());
        let key = ShapePlanKey::new(&self.font, script, Direction::LeftToRight).language(language);
        let plan = self
            .plans
            .iter()
            .position(|plan| key.matches(plan))
            .unwrap_or_else(|| {
                let made =
                    ShapePlan::new(&self.font, Direction::LeftToRight, script, language, &[]);
                self.plans.push(made);
                self.plans.len() - 1
            });
        let options = ShapeOptions::new().plan(Some(&self.plans[plan]));
        harfrust::shape(&ShaperFont::new(&self.font), buffer, options).is_ok()
    }

    /// Whether it draws all of a cluster. What Unicode has drawn as nothing, and the blanks made of the space, the shaper
    /// makes of any font (packages/core/src/text/itemise.rs).
    fn has(&self, cluster: &str) -> bool {
        let signs = self.font.charmap();
        cluster.chars().all(|c| {
            matches!(c, '\0'..='\u{20}' | '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{180b}'..='\u{180f}' | '\u{2000}'..='\u{200f}'
                | '\u{202a}'..='\u{202f}' | '\u{205f}'..='\u{206f}' | '\u{3000}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}'
                | '\u{e0000}'..='\u{e0fff}')
                || signs
                    .map_unicode(c)
                    .is_some_and(|sign| sign != GlyphId::NOTDEF)
        })
    }
}

/// How many signs without a font are named: more would tell nobody more.
const NAMED: usize = 40;

#[derive(Default)]
pub struct Texts {
    sets: [Option<Set>; FACES.len()],
    frames: [Option<Path>; HOLE.len()],
    buffer: Option<Buffer>,
    /// The signs no font has, each once.
    pub without: Vec<String>,
}

fn set_of(face: usize) -> Set {
    let font = Font::new(FACES[face].data, 0).expect("a font of ours");
    let metrics = font.metrics();
    let line = metrics.h_line().unwrap_or_default();
    let em = f32::from(metrics.raw_units_per_em);
    Set {
        em,
        middle: (line.ascender.to_f32() + line.descender.to_f32()) / 2.0 / em,
        font,
        plans: Vec::new(),
        outlines: HashMap::new(),
    }
}

impl Texts {
    fn set(&mut self, face: usize) -> &mut Set {
        self.sets[face].get_or_insert_with(|| set_of(face))
    }

    /// The parts of a text that one face draws, or none. Nothing is kerned across two, as in the core.
    fn parts(&mut self, face: usize, said: &str) -> Vec<(u16, Range<usize>)> {
        if said.bytes().all(|c| matches!(c, b' '..=b'~')) {
            return vec![(face as u16, 0..said.len())];
        }
        let mut parts: Vec<(u16, Range<usize>)> = Vec::new();
        for (at, cluster) in said.grapheme_indices(true) {
            let of = if self.set(face).has(cluster) {
                face as u16
            } else if self.set(SIGNS).has(cluster) {
                SIGNS as u16
            } else {
                HOLES
            };
            let end = at + cluster.len();
            match parts.last_mut() {
                Some((last, range)) if *last == of && of != HOLES => range.end = end,
                _ => parts.push((of, at..end)),
            }
        }
        parts
    }

    /// Puts a text's signs one after the other, and says how wide they are together.
    fn line(&mut self, face: usize, size: f32, spacing: f32, said: &str) -> (Vec<Sign>, f32) {
        let mut signs = Vec::new();
        let mut width = 0.0;
        for (of, range) in self.parts(face, said) {
            let part = &said[range];
            if of == HOLES {
                if self.without.len() < NAMED && !self.without.iter().any(|one| one == part) {
                    self.without.push(part.into());
                }
                let which = hole_of(part);
                signs.push(Sign {
                    of,
                    which,
                    x: width,
                });
                width += HOLE[usize::from(which)] * size + spacing;
                continue;
            }
            let mut buffer = self.buffer.take().unwrap_or_default();
            let set = self.set(of.into());
            if set.shape(part, &mut buffer) {
                let scale = size / set.em;
                signs.reserve_exact(buffer.len());
                for (sign, place) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
                    signs.push(Sign {
                        of,
                        which: sign.glyph_id as u16,
                        x: width + place.x_offset as f32 * scale,
                    });
                    width += place.x_advance as f32 * scale + spacing;
                }
            }
            buffer.clear();
            self.buffer = Some(buffer);
        }
        (signs, width)
    }

    /// How wide a text is drawn, as a share of its size.
    pub fn width(&mut self, mono: bool, weight: u16, said: &str) -> f32 {
        self.line(face_of(mono, weight), 1.0, 0.0, said).1
    }

    pub fn read(&mut self, look: Look, said: &str) -> Text {
        let face = face_of(look.mono, look.weight);
        self.set(face);
        let (signs, width) = self.line(face, look.size, look.spacing, said);
        Text {
            look,
            face,
            signs: signs.into(),
            width,
        }
    }

    /// Where its line begins, and its base.
    fn start(&self, text: &Text) -> (f32, f32) {
        let look = &text.look;
        let down = if look.central {
            self.sets[text.face].as_ref().map_or(0.0, |set| set.middle) * look.size
        } else {
            0.0
        };
        (look.x - text.width * look.anchor, look.y + down)
    }

    /// A box that holds all it draws.
    pub fn bounds(&self, text: &Text) -> Rect {
        let (left, base) = self.start(text);
        let size = text.look.size;
        Rect::from_ltrb(
            left - size,
            base - 1.5 * size,
            left + text.width + size,
            base + size,
        )
        .unwrap_or(Rect::from_xywh(0.0, 0.0, 1.0, 1.0).expect("a box"))
    }

    pub fn draw(&mut self, text: &Text, here: Transform, to: &mut PixmapMut) {
        let look = &text.look;
        let (left, base) = self.start(text);
        let paint = |[r, g, b, a]: [u8; 4]| {
            let mut paint = Paint::default();
            paint.set_color_rgba8(r, g, b, (f32::from(a) * look.opacity).round() as u8);
            paint
        };
        let stroke = look.stroke.map(|(colour, width)| {
            let how = Stroke {
                width,
                line_join: LineJoin::Round,
                ..Stroke::default()
            };
            (paint(colour), Some(how))
        });
        let fill = look.fill.map(|colour| (paint(colour), None));
        // The strokes of all signs, then the signs: none lies over its neighbour.
        for (paint, how) in [stroke, fill].iter().flatten() {
            for Sign { of, which, x } in &text.signs {
                let (outline, em) = match self.sets.get_mut(usize::from(*of)) {
                    Some(set) => {
                        let set = set.as_mut().expect("the face it was read with");
                        let (font, outlines) = (&set.font, &mut set.outlines);
                        let known = outlines
                            .entry(*which)
                            .or_insert_with(|| outline(font, *which));
                        (known.as_ref(), set.em)
                    }
                    None => {
                        let known = &mut self.frames[usize::from(*which)];
                        if known.is_none() {
                            *known = frame(*which);
                        }
                        (known.as_ref(), 1.0)
                    }
                };
                let Some(outline) = outline else { continue };
                let scale = look.size / em;
                let lean = if look.italic { SLANT * scale } else { 0.0 };
                let at = here.pre_concat(Transform::from_row(
                    scale,
                    0.0,
                    lean,
                    -scale,
                    left + x,
                    base,
                ));
                match how {
                    Some(how) => {
                        let how = Stroke {
                            width: how.width / scale,
                            ..how.clone()
                        };
                        to.stroke_path(outline, paint, &how, at, None);
                    }
                    None => to.fill_path(outline, paint, FillRule::Winding, at, None),
                }
            }
        }
        let rule = Rect::from_xywh(left, base + look.size * 0.075, text.width, look.size * 0.05);
        if look.underline
            && let (Some(fill), Some(rule)) = (look.fill, rule)
        {
            to.fill_rect(rule, &paint(fill), here, None);
        }
    }
}

struct Pen(PathBuilder);

impl PathSink for Pen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to(x, y);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to(x, y);
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        self.0.quad_to(a, b, x, y);
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        self.0.cubic_to(a, b, c, d, x, y);
    }
    fn close(&mut self) {
        self.0.close();
    }
}

fn outline(font: &Font, sign: u16) -> Option<Path> {
    let mut pen = Pen(PathBuilder::new());
    font.outline_glyphs()
        .get(GlyphId::new(u32::from(sign)))?
        .draw(&DrawOptions::default(), DrawMemory::Scratch, &mut pen)
        .ok()?;
    pen.0.finish()
}
