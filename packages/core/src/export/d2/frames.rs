//! Where each box of a view stands in D2's file: D2 nests what a frame holds in its block, and names it by its
//! way down. The boundary holds its parts, the boundary around holds that one, a frame of the view its boxes
//! and the frames in it: in the boundary where all it holds is there, else at the top.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::super::words::{id, list, text};
use super::{boxes, kind_words, quote};

/// Where a block comes among others when it holds no element: at the end.
const LAST: usize = usize::MAX;

type Joints<'v> = HashMap<&'v str, Vec<(String, bool)>>;

struct Frame<'v> {
    is: &'v Value,
    parent: Option<usize>,
    inner: Vec<usize>,
    /// Its own elements: those no frame before it holds.
    elements: Vec<usize>,
    /// Where the first element it holds stands, those of the frames in it too.
    first: usize,
    /// Whether it stands in the boundary.
    bound: bool,
}

pub(super) struct Frames<'v> {
    elements: &'v [Value],
    boundary: Option<&'v Value>,
    enclosing: Option<&'v Value>,
    members: HashSet<&'v str>,
    around: HashSet<&'v str>,
    frames: Vec<Frame<'v>>,
    /// By the id of an element, the frame whose block it is in.
    frame_of: HashMap<&'v str, usize>,
    /// By a frame's place, the way down to its block, its key last.
    ways: Vec<String>,
}

/// What is still to be written, the next last: by a list, as frames nest to any depth.
enum Next {
    Element(usize, usize),
    Frame(usize, usize),
    Boundary(usize),
    Close(usize),
}

fn members(of: Option<&Value>) -> HashSet<&str> {
    let members = of.map_or(&[][..], |of| list(of, "members"));
    members.iter().filter_map(Value::as_str).collect()
}

impl<'v> Frames<'v> {
    pub fn of(diagram: &'v Value) -> Self {
        let elements = list(diagram, "elements");
        let (boundary, enclosing) = (diagram.get("boundary"), diagram.get("enclosing"));
        let said = list(diagram, "frames");
        let place: HashMap<&str, usize> = (said.iter().enumerate().rev())
            .map(|(at, frame)| (id(frame), at))
            .collect();
        let mut frames: Vec<Frame> = (said.iter())
            .map(|is| Frame {
                is,
                parent: text(is, "parent").and_then(|parent| place.get(parent).copied()),
                inner: Vec::new(),
                elements: Vec::new(),
                first: LAST,
                bound: boundary.is_some(),
            })
            .collect();
        let mut frame_of = HashMap::new();
        for (at, frame) in said.iter().enumerate() {
            for member in list(frame, "members").iter().filter_map(Value::as_str) {
                frame_of.entry(member).or_insert(at);
            }
        }
        let mut found = Frames {
            elements,
            boundary,
            enclosing,
            members: members(boundary),
            around: members(enclosing),
            frames: Vec::new(),
            frame_of,
            ways: vec![String::new(); said.len()],
        };
        for (at, element) in elements.iter().enumerate() {
            if let Some(frame) = found.frame_of.get(id(element)) {
                let frame = &mut frames[*frame];
                frame.elements.push(at);
                frame.first = frame.first.min(at);
                frame.bound &= found.members.contains(id(element));
            }
        }
        for at in 0..frames.len() {
            if let Some(parent) = frames[at].parent {
                frames[parent].inner.push(at);
            }
        }
        // From the frames at the top down, and what each holds back up.
        let mut down: Vec<usize> = (0..frames.len())
            .filter(|at| frames[*at].parent.is_none())
            .collect();
        let mut next = 0;
        while next < down.len() {
            down.extend(frames[down[next]].inner.iter());
            next += 1;
        }
        for at in down.iter().rev() {
            let (first, bound) = (frames[*at].first, frames[*at].bound);
            if let Some(parent) = frames[*at].parent {
                let parent = &mut frames[parent];
                parent.first = parent.first.min(first);
                parent.bound &= bound;
            }
        }
        for at in down {
            let above = match (frames[at].parent, boundary) {
                (Some(parent), _) => {
                    frames[at].bound = frames[parent].bound;
                    format!("{}.", found.ways[parent])
                }
                (None, Some(boundary)) if frames[at].bound => {
                    found.down(format!("{}.", quote(id(boundary))))
                }
                _ => String::new(),
            };
            found.ways[at] = format!("{above}{}", quote(&key(&said[at])));
        }
        found.frames = frames;
        found
    }

    /// The boundary around holds the boundary and its own members.
    fn down(&self, to: String) -> String {
        match self.enclosing {
            Some(enclosing) => format!("{}.{to}", quote(id(enclosing))),
            None => to,
        }
    }

    /// The way down to a box, or to the boundary, its key last.
    pub fn path(&self, id: &str) -> String {
        self.beside(id, id)
    }

    /// The way to a key beside a box, in the block the box is in.
    pub fn beside(&self, id: &str, key: &str) -> String {
        let key = quote(key);
        let boundary = self.boundary.map(super::id);
        if let Some(frame) = self.frame_of.get(id) {
            format!("{}.{key}", self.ways[*frame])
        } else if let Some(boundary) = boundary.filter(|_| self.members.contains(id)) {
            self.down(format!("{}.{key}", quote(boundary)))
        } else if self.around.contains(id) || boundary == Some(id) {
            self.down(key)
        } else {
            key
        }
    }

    /// Blocks in the order of their first elements, the next last.
    fn ordered(mut blocks: Vec<(usize, Next)>) -> impl Iterator<Item = Next> {
        blocks.sort_by_key(|(first, _)| *first);
        blocks.into_iter().rev().map(|(_, next)| next)
    }

    fn inside(&self, frame: &Frame, indent: usize) -> Vec<(usize, Next)> {
        let elements = frame.elements.iter();
        let elements = elements.map(|at| (*at, Next::Element(*at, indent)));
        let inner = frame.inner.iter();
        let inner = inner.map(|at| (self.frames[*at].first, Next::Frame(*at, indent)));
        elements.chain(inner).collect()
    }

    /// The frames at the top, or those in the boundary.
    fn topmost(&self, bound: bool, indent: usize) -> impl Iterator<Item = (usize, Next)> {
        let frames = self.frames.iter().enumerate();
        let frames = frames.filter(move |(_, f)| f.parent.is_none() && f.bound == bound);
        frames.map(move |(at, frame)| (frame.first, Next::Frame(at, indent)))
    }

    /// The elements in no frame that `held` says stand in a block.
    fn free(
        &self,
        indent: usize,
        held: impl Fn(&str) -> bool,
    ) -> impl Iterator<Item = (usize, Next)> {
        let elements = self.elements.iter().map(id).enumerate();
        let free = elements.filter(move |(_, id)| !self.frame_of.contains_key(id) && held(id));
        free.map(move |(at, _)| (at, Next::Element(at, indent)))
    }

    /// The blocks of the boxes, each beside its lollipops and sockets and the balls and sockets of the
    /// assemblies it is the source of (`joints`, each with whether it is turned).
    pub fn write(&self, joints: &Joints, lines: &mut Vec<String>) {
        let within = |id: &str| self.members.contains(id) || self.around.contains(id);
        let mut blocks: Vec<(usize, Next)> = self.free(0, |id| !within(id)).collect();
        // What is in the boundary, and around it, is written together where the first of it stands.
        if self.boundary.is_some() {
            let first = self.elements.iter().position(|e| within(id(e)));
            blocks.push((first.unwrap_or(LAST), Next::Boundary(0)));
        }
        blocks.extend(self.topmost(false, 0));
        let mut left: Vec<Next> = Self::ordered(blocks).collect();
        let mut opened = false;
        while let Some(next) = left.pop() {
            match next {
                Next::Element(at, depth) => {
                    let (element, indent) = (&self.elements[at], "  ".repeat(depth));
                    boxes::write(element, &indent, lines);
                    for (key, back) in joints.get(id(element)).into_iter().flatten() {
                        boxes::joint(key, *back, &indent, lines);
                    }
                }
                Next::Close(depth) => lines.push(format!("{}}}", "  ".repeat(depth))),
                Next::Frame(at, depth) => {
                    let frame = &self.frames[at];
                    self.open(at, &"  ".repeat(depth), lines);
                    left.push(Next::Close(depth));
                    left.extend(Self::ordered(self.inside(frame, depth + 1)));
                }
                // The boundary around first, then the boundary in it.
                Next::Boundary(depth) => {
                    let around = self.enclosing.filter(|_| !opened);
                    opened = true;
                    left.push(Next::Close(depth));
                    let Some(of) = around.or(self.boundary) else {
                        continue;
                    };
                    bound(of, &"  ".repeat(depth), lines);
                    if around.is_some() {
                        left.push(Next::Boundary(depth + 1));
                        let own: Vec<_> = self
                            .free(depth + 1, |id| self.around.contains(id))
                            .collect();
                        left.extend(own.into_iter().rev().map(|(_, next)| next));
                    } else {
                        let own = self.free(depth + 1, |id| self.members.contains(id));
                        let own = own.chain(self.topmost(true, depth + 1)).collect();
                        left.extend(Self::ordered(own));
                    }
                }
            }
        }
    }

    fn open(&self, at: usize, indent: &str, lines: &mut Vec<String>) {
        let frame = self.frames[at].is;
        let style = text(frame, "style");
        let name = quote(text(frame, "name").unwrap_or_default());
        let look = match style {
            Some("umlPartition") => "",
            Some("umlInterruptibleRegion") => "stroke-dash: 4; border-radius: 12; ",
            _ => "stroke-dash: 4; ",
        };
        let key = quote(&key(frame));
        let style = style.map(|style| format!(" {style}")).unwrap_or_default();
        lines.push(format!("{indent}{key}: {name} {{"));
        lines.push(format!("{indent}  # UML frame{style}"));
        lines.push(format!("{indent}  style: {{fill: transparent; stroke: \"#666666\"; {look}font-color: \"#444444\"}}"));
    }
}

fn key(frame: &Value) -> String {
    format!("frame-{}", id(frame))
}

/// The head of the block of the boundary, or of the one around it.
fn bound(of: &Value, indent: &str, lines: &mut Vec<String>) {
    let name = text(of, "name").unwrap_or_default();
    let label = quote(&format!("{name}\n[{}]", kind_words(of)));
    lines.push(format!("{indent}{}: {label} {{", quote(id(of))));
    lines.push(format!("{indent}  style: {{fill: transparent; stroke: \"#666666\"; stroke-dash: 4; font-color: \"#444444\"}}"));
    boxes::uml_comments(of, false, &format!("{indent}  "), lines);
}
