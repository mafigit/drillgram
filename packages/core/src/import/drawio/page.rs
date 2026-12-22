//! One page of a draw.io file as a diagram (`readPage` of `diagram/drawioRead.ts`): its cells, what
//! each is and where it lies, then a box, a frame, a connection or a figure kept as drawn of each.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::html;
use super::stack;
use super::style::{Style, drawing, fill_of, is_person, number_of, shape_of};
use crate::import::Fields;
use crate::import::colours::nearest_line_colour;
use crate::import::drawn::{
    Ids, Point, Rect, bounds, drawn_rect, head_at, holds, least_rect, markdown, num, number,
    path_through,
};
use crate::import::pattern::{give_up, pattern};
use crate::import::report::counted;
use crate::import::xml::{Document, Element};
use crate::js::{collapse_spaces, inherited, trim};

/// How deep cells, or containers, may lie in one another: the reference reads them with a function
/// that calls itself, whose stack comes to its end somewhere beyond.
const DEEPEST: usize = 1000;
/// The most points an edge may have: the reference hands them to a function as its arguments.
const MOST_POINTS: usize = 100_000;
/// The most bytes that placeholders may fill in, all together.
const MOST_FILLED: usize = 64 << 20;
/// Places beyond this make sums that are no numbers.
const FARTHEST: f64 = 1e50;

/// A cell of the model, as read; a wrapper's id, label and data are its own.
struct Cell<'d> {
    id: &'d str,
    value: &'d str,
    style: Style<'d>,
    vertex: bool,
    edge: bool,
    parent: Option<&'d str>,
    source: Option<&'d str>,
    target: Option<&'d str>,
    hidden: bool,
    geometry: Option<&'d Element>,
    /// The wrapper round it (`<object room="B12">`): its placeholders, and those of the cells in
    /// it, are filled from its attributes.
    data: Option<&'d Element>,
    /// Whether its label's placeholders (`%room%`) are filled in.
    placeholders: bool,
}

/// What a vertex is.
#[derive(Clone, Debug, PartialEq)]
enum What {
    /// A frame round others.
    Frame,
    /// A stack of rows, by their cells.
    Stack(Vec<usize>),
    /// A row of one, or a cell of a row.
    Row,
    /// A group of others.
    Group,
    /// A label of an edge.
    Label,
    Box {
        person: bool,
        shape: Option<&'static str>,
    },
    Image(Option<String>),
    Stencil {
        round: bool,
    },
    Nothing,
}

/// `cellsOf`: the cells of a model, in the order written; an id is the first cell's that has it.
fn cells_of<'d>(document: &'d Document, model: &'d Element) -> Vec<Cell<'d>> {
    let child = |of: &'d Element, local: &str| document.children(of).find(|one| one.local == local);
    let mut cells = Vec::new();
    let mut seen = HashSet::new();
    let Some(root) = child(model, "root") else {
        return cells;
    };
    for element in document.children(root) {
        let (wrapper, cell) = match &*element.local {
            "mxCell" => (None, Some(element)),
            "object" | "UserObject" => (Some(element), child(element, "mxCell")),
            _ => (None, None),
        };
        let Some(cell) = cell else { continue };
        let id = wrapper.unwrap_or(cell).attr("id").unwrap_or_default();
        if id.is_empty() || !seen.insert(id) {
            continue;
        }
        let is_on = |key: &str| cell.attr(key) == Some("1");
        let value = match wrapper {
            Some(wrapper) => wrapper.attr("label"),
            None => cell.attr("value"),
        };
        cells.push(Cell {
            id,
            value: value.unwrap_or_default(),
            style: Style::new(cell.attr("style").unwrap_or_default()),
            vertex: is_on("vertex"),
            edge: is_on("edge") && !is_on("vertex"),
            parent: cell.attr("parent"),
            source: cell.attr("source"),
            target: cell.attr("target"),
            hidden: cell.attr("visible") == Some("0"),
            geometry: child(cell, "mxGeometry"),
            data: wrapper,
            placeholders: wrapper.is_some_and(|one| one.attr("placeholders") == Some("1")),
        });
    }
    cells
}

/// `parentsOf`: each cell's parent, as a tree: a parent that is not there, or one that would close a
/// ring, is none.
fn parents_of(cells: &[Cell], by_id: &HashMap<&str, usize>) -> Vec<Option<usize>> {
    let mut parents = vec![None; cells.len()];
    // The walk that came by each: one that comes by a cell of its own has gone round.
    let mut walks = vec![None; cells.len()];
    for start in 0..cells.len() {
        let mut at = start;
        while walks[at].is_none() {
            walks[at] = Some(start);
            let up = cells[at].parent.and_then(|id| by_id.get(id));
            match up {
                Some(up) if walks[*up] != Some(start) => {
                    parents[at] = Some(*up);
                    at = *up;
                }
                _ => break,
            }
        }
    }
    parents
}

/// `linesOf`: the lines of a text that say something, their spaces as one.
fn lines_of(text: &str) -> Vec<String> {
    text.split('\n')
        .map(|line| trim(&collapse_spaces(line)).to_owned())
        .filter(|line| !line.is_empty())
        .collect()
}

/// `rectOf`: where a cell lies, `base` its parent's place: its geometry from the parent's corner, a
/// relative one in the parent's size.
fn placed(cell: &Cell, base: Rect) -> Rect {
    let said = |key: &str| {
        let n = number_of(cell.geometry.and_then(|g| g.attr(key)));
        if n.abs() > FARTHEST {
            give_up("a cell too far away or too large");
        }
        n
    };
    let (x, y, width, height) = (said("x"), said("y"), said("width"), said("height"));
    let is_relative = cell.geometry.and_then(|g| g.attr("relative")) == Some("1");
    let (x, y) = if is_relative && cell.vertex {
        (base.x + x * base.width, base.y + y * base.height)
    } else {
        (base.x + x, base.y + y)
    };
    Rect {
        x: x.min(x + width),
        y: y.min(y + height),
        width: width.abs(),
        height: height.abs(),
    }
}

/// The model of a page and what is known of its cells, each by its place among them.
struct Page<'d> {
    document: &'d Document,
    cells: Vec<Cell<'d>>,
    by_id: HashMap<&'d str, usize>,
    parents: Vec<Option<usize>>,
    children: Vec<Vec<usize>>,
    /// Whether a cell, or one it lies in, is hidden.
    hidden: Vec<bool>,
    rects: Vec<Rect>,
    /// The container with nothing of its own that a cell lies in.
    held_by: Vec<Option<usize>>,
    whats: Vec<Option<What>>,
    /// The lines of the labels an edge has as cells of their own.
    edge_labels: HashMap<usize, Vec<String>>,
}

impl<'d> Page<'d> {
    fn new(document: &'d Document, model: &'d Element) -> Page<'d> {
        let cells = cells_of(document, model);
        let by_id: HashMap<&str, usize> =
            cells.iter().enumerate().map(|(at, c)| (c.id, at)).collect();
        let parents = parents_of(&cells, &by_id);
        let mut children = vec![Vec::new(); cells.len()];
        for (at, up) in parents.iter().enumerate() {
            if let Some(up) = up {
                children[*up].push(at);
            }
        }
        // From the outermost cells inwards: where a cell lies depends on what it lies in.
        const NOWHERE: Rect = Rect {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
        };
        let mut hidden = vec![false; cells.len()];
        let mut rects = vec![NOWHERE; cells.len()];
        let mut level: Vec<usize> = (0..cells.len())
            .filter(|at| parents[*at].is_none())
            .collect();
        for depth in 0.. {
            if level.is_empty() {
                break;
            }
            if depth > DEEPEST {
                give_up("cells that lie too deep in one another");
                break;
            }
            for at in &level {
                let up = parents[*at];
                hidden[*at] = cells[*at].hidden || up.is_some_and(|up| hidden[up]);
                let base = up
                    .filter(|up| cells[*up].vertex)
                    .map_or(NOWHERE, |up| rects[up]);
                rects[*at] = placed(&cells[*at], base);
            }
            level = level
                .iter()
                .flat_map(|at| children[*at].iter().copied())
                .collect();
        }
        let count = cells.len();
        let mut page = Page {
            document,
            cells,
            by_id,
            parents,
            children,
            hidden,
            rects,
            held_by: vec![None; count],
            whats: vec![None; count],
            edge_labels: HashMap::new(),
        };
        page.find_what_lies_in_containers();
        page.tell_what_each_is();
        page
    }

    fn parent(&self, at: usize) -> Option<&Cell<'d>> {
        self.parents[at].map(|up| &self.cells[up])
    }

    /// Whether a cell has a cell of its own that draws something.
    fn has_children(&self, at: usize) -> bool {
        self.children[at]
            .iter()
            .any(|child| self.cells[*child].vertex || self.cells[*child].edge)
    }

    /// A cell that groups others and says nothing of its own.
    fn is_group(&self, at: usize, holds: bool) -> bool {
        let cell = &self.cells[at];
        cell.style.has("group") || (holds && cell.value.is_empty() && cell.style.is_empty())
    }

    /// `isContainer`: a frame round what it holds, a box where it holds nothing.
    fn is_container(&self, at: usize, holds: bool) -> bool {
        let style = &self.cells[at].style;
        !self.is_group(at, holds)
            && (style.is("shape", "swimlane")
                || style.has("swimlane")
                || style.is("container", "1"))
    }

    /// A container with nothing of its own holds what lies in it beside it (an AWS template's
    /// groups): the smallest one round a shape of the same parent.
    fn find_what_lies_in_containers(&mut self) {
        let visible: Vec<usize> = (0..self.cells.len())
            .filter(|at| self.cells[*at].vertex && !self.hidden[*at])
            .filter(|at| !self.parent(*at).is_some_and(|up| up.edge))
            .collect();
        // By their parent, the smallest first.
        let mut empty: HashMap<Option<usize>, Vec<usize>> = HashMap::new();
        for at in &visible {
            if !self.has_children(*at) && self.is_container(*at, false) {
                empty.entry(self.parents[*at]).or_default().push(*at);
            }
        }
        let area = |at: &usize| self.rects[*at].area();
        for containers in empty.values_mut() {
            containers.sort_by(|a, b| area(a).total_cmp(&area(b)));
        }
        let mut held_by = vec![None; self.cells.len()];
        for at in &visible {
            let Some(containers) = empty.get(&self.parents[*at]) else {
                continue;
            };
            let larger = containers.partition_point(|one| area(one) <= area(at));
            let mut larger = containers[larger..].iter();
            held_by[*at] = larger
                .find(|one| holds(&self.rects[**one], &self.rects[*at]))
                .copied();
        }
        self.held_by = held_by;
    }

    /// `rowsOf`: the rows of a class or a table drawn as a stack of them (a `stackLayout`, an ER
    /// table's `tableLayout`): rows of text, lines between them, a table's rows of cells.
    fn rows_of(&self, at: usize) -> Option<Vec<usize>> {
        let layout = self.cells[at].style.get("childLayout");
        if !matches!(layout, Some("stackLayout" | "tableLayout")) {
            return None;
        }
        let is_leaf = |one: usize| !self.children[one].iter().any(|c| self.cells[*c].vertex);
        let has_cells = |one: usize| {
            let shape = self.cells[one].style.get("shape");
            matches!(shape, Some("tableRow" | "partialRectangle"))
                && self.children[one]
                    .iter()
                    .all(|c| !self.cells[*c].vertex || is_leaf(*c))
        };
        let rows = self.shown_in(at);
        let is_row =
            |one: &usize| !self.is_container(*one, false) && (is_leaf(*one) || has_cells(*one));
        (!rows.is_empty() && rows.iter().all(is_row)).then_some(rows)
    }

    /// The vertices in a cell that are not hidden.
    fn shown_in(&self, at: usize) -> Vec<usize> {
        let shown = |one: &usize| self.cells[*one].vertex && !self.hidden[*one];
        self.children[at].iter().copied().filter(shown).collect()
    }

    /// The rows and the cells in them, all that is in a stack.
    fn in_rows(&self, rows: &[usize]) -> Vec<usize> {
        rows.iter()
            .flat_map(|row| std::iter::once(*row).chain(self.children[*row].iter().copied()))
            .collect()
    }

    fn tell_what_each_is(&mut self) {
        let mut in_stack = vec![false; self.cells.len()];
        for at in 0..self.cells.len() {
            if !self.cells[at].vertex || self.hidden[at] || in_stack[at] {
                continue;
            }
            let of_edge = self.parent(at).is_some_and(|up| up.edge);
            if let Some(rows) = self.rows_of(at).filter(|_| !of_edge) {
                for one in self.in_rows(&rows) {
                    in_stack[one] = true;
                }
                self.whats[at] = Some(What::Stack(rows));
            }
        }
        for (at, is_in) in in_stack.into_iter().enumerate() {
            if is_in {
                self.whats[at] = Some(What::Row);
            }
        }
        let holds_any: HashSet<usize> = self.held_by.iter().flatten().copied().collect();
        for at in 0..self.cells.len() {
            if !self.cells[at].vertex || self.hidden[at] || self.whats[at].is_some() {
                continue;
            }
            let what = self.what_is(at, holds_any.contains(&at));
            if let (What::Label, Some(edge)) = (&what, self.parents[at]) {
                let lines = self.label_lines(at);
                self.edge_labels.entry(edge).or_default().extend(lines);
            }
            self.whats[at] = Some(what);
        }
    }

    /// `whatIs`.
    fn what_is(&self, at: usize, holds_any: bool) -> What {
        let style = &self.cells[at].style;
        if self.parent(at).is_some_and(|up| up.edge) {
            return What::Label;
        }
        let holds = self.has_children(at);
        let names_shape = |name: &&&str| {
            shape_of(name).is_some() || is_person(name) || matches!(**name, "image" | "swimlane")
        };
        let shape = style
            .get("shape")
            .or_else(|| style.named.iter().find(names_shape).copied());
        if self.is_group(at, holds) {
            return What::Group;
        }
        if self.is_container(at, holds) && (holds || holds_any) {
            return What::Frame;
        }
        let of_ours = |shape| What::Box {
            person: false,
            shape,
        };
        // A lane that holds nothing: a box as large.
        if shape == Some("swimlane") || style.has("swimlane") {
            return of_ours(None);
        }
        if shape == Some("image") || (style.has("image") && style.get("image").is_some()) {
            return What::Image(style.image());
        }
        if shape.is_some_and(is_person) {
            return What::Box {
                person: true,
                shape: None,
            };
        }
        if shape == Some("text") || style.has("text") || style.has("edgeLabel") {
            return if self.label_lines(at).is_empty() {
                What::Nothing
            } else {
                of_ours(Some("text"))
            };
        }
        match shape.map_or(Some(None), shape_of) {
            Some(ours) => of_ours(ours),
            None => What::Stencil {
                round: style.is("perimeter", "ellipsePerimeter"),
            },
        }
    }

    /// `valueOf`: a label with its placeholders (`%room%`) filled in, as draw.io fills them: from the
    /// cell's own data, then its parents', up to the file's; one found nowhere stays as written.
    fn value_of(&self, at: usize) -> String {
        let cell = &self.cells[at];
        if !cell.placeholders {
            return cell.value.to_owned();
        }
        let is_html = cell.style.is("html", "1");
        let filled = std::cell::Cell::new(0);
        pattern!(r"%([^%\s]+)%").replace_all(cell.value, |found| {
            let name = found.or(1);
            if matches!(name, "label" | "placeholders" | "id") || filled.get() > MOST_FILLED {
                return found.whole().to_owned();
            }
            let mut from = Some(at);
            while let Some(one) = from {
                if let Some(data) = self.cells[one].data {
                    if let Some(said) = data.attr(name) {
                        filled.set(filled.get() + said.len());
                        if filled.get() > MOST_FILLED {
                            give_up("placeholders that fill in more than 64 MB");
                        }
                        return if is_html {
                            said.replace('&', "&amp;")
                                .replace('<', "&lt;")
                                .replace('>', "&gt;")
                        } else {
                            said.to_owned()
                        };
                    }
                    if inherited(name) {
                        give_up("a placeholder with the name of a function of every object");
                    }
                }
                from = self.parents[one];
            }
            found.whole().to_owned()
        })
    }

    /// The lines of a cell's label, as plain text.
    fn label_lines(&self, at: usize) -> Vec<String> {
        let value = self.value_of(at);
        if self.cells[at].style.is("html", "1") {
            lines_of(&html::plain(&value))
        } else {
            lines_of(&value)
        }
    }

    /// `rowLines`: the texts of a row of a stack: its cells', left to right, else its own lines.
    fn row_lines(&self, row: usize) -> Vec<Vec<String>> {
        let mut cells = self.shown_in(row);
        if cells.is_empty() {
            return self
                .label_lines(row)
                .into_iter()
                .map(|line| vec![line])
                .collect();
        }
        let left = |at: usize| number_of(self.cells[at].geometry.and_then(|g| g.attr("x")));
        cells.sort_by(|a, b| left(*a).partial_cmp(&left(*b)).expect("a number"));
        vec![
            cells
                .iter()
                .map(|one| self.label_lines(*one).join(" "))
                .collect(),
        ]
    }

    /// Where an edge kept as drawn runs: from its source's middle or its own start, through its
    /// points, to its target's middle or its own end. None where it does not say.
    fn points_of(&self, at: usize) -> Option<Vec<Point>> {
        let cell = &self.cells[at];
        let origin = match self.parents[at].filter(|up| self.cells[*up].vertex) {
            Some(up) => self.rects[up].corner(),
            None => Point { x: 0.0, y: 0.0 },
        };
        let point = |element: &Element| {
            let said = |key: &str| {
                let n = number_of(element.attr(key));
                if n.abs() > FARTHEST {
                    give_up("a point too far away");
                }
                n
            };
            Point {
                x: origin.x + said("x"),
                y: origin.y + said("y"),
            }
        };
        let inside =
            |of: Option<&'d Element>| of.into_iter().flat_map(|one| self.document.children(one));
        let given = |local: &str, name: &str| {
            inside(cell.geometry).find(|one| one.local == local && one.attr("as") == Some(name))
        };
        let middle = |end: Option<&str>| {
            let end = *self.by_id.get(end?)?;
            self.cells[end].vertex.then(|| self.rects[end].middle())
        };
        let start = middle(cell.source).or_else(|| given("mxPoint", "sourcePoint").map(point))?;
        let end = middle(cell.target).or_else(|| given("mxPoint", "targetPoint").map(point))?;
        let through = inside(given("Array", "points")).filter(|one| one.local == "mxPoint");
        let mut points = vec![start];
        points.extend(through.map(point));
        points.push(end);
        if points.len() > MOST_POINTS {
            give_up("an edge with too many points");
        }
        Some(points)
    }
}

/// How many of each the import leaves out, or draws otherwise (`DrawioLeft`).
#[derive(Default)]
struct Left {
    arrow: usize,
    frame: usize,
    to_frame: usize,
    linked: usize,
    open: usize,
    outline: usize,
    dashed_outline: usize,
    text_colour: usize,
    rotated: usize,
    gradient: usize,
}

impl Left {
    /// The looks of a box Drillgram has no place for, counted.
    fn count_looks(&mut self, style: &Style, is_text: bool) {
        self.outline += usize::from(!is_text && style.says_colour("strokeColor"));
        self.dashed_outline += usize::from(style.is("dashed", "1"));
        self.text_colour += usize::from(style.says_colour("fontColor"));
        self.rotated += usize::from(style.number("rotation") % 360.0 != 0.0);
        self.gradient += usize::from(style.says_colour("gradientColor"));
    }

    fn words(&self) -> Vec<String> {
        [
            (
                self.arrow,
                "edge that joins nothing",
                "edges that join nothing",
                "",
            ),
            (self.frame, "empty container", "empty containers", ""),
            (
                self.open,
                "line without an arrowhead",
                "lines without an arrowhead",
                ", drawn with one",
            ),
            (self.outline, "outline colour", "outline colours", ""),
            (self.dashed_outline, "dashed outline", "dashed outlines", ""),
            (self.text_colour, "text colour", "text colours", ""),
            (self.rotated, "rotated shape", "rotated shapes", ""),
            (self.gradient, "gradient", "gradients", ""),
            (
                self.linked,
                "picture given by address",
                "pictures given by address",
                "",
            ),
            (
                self.to_frame,
                "edge to a container",
                "edges to a container",
                " (kept as drawn: a frame takes no connection)",
            ),
        ]
        .into_iter()
        .filter(|(n, ..)| *n > 0)
        .map(|(n, one, many, more)| counted(n, one, many) + more)
        .collect()
    }
}

/// The diagram under construction.
struct Drawing<'p, 'd> {
    page: &'p Page<'d>,
    ids: Ids,
    /// The box a cell became, or lies in.
    boxes: Vec<Option<String>>,
    /// The frames, by their cell: its id and the boxes in it.
    frames: HashMap<usize, (String, Vec<String>)>,
    elements: Vec<Value>,
    layout: Map<String, Value>,
    left: Left,
}

impl Drawing<'_, '_> {
    /// `frameOf`: the frame a cell stands in: the nearest container round it, by what holds it or
    /// where it lies.
    fn frame_of(&self, cell: usize) -> Option<usize> {
        let is_frame = |at: &usize| self.frames.contains_key(at);
        let mut at = Some(cell);
        while let Some(one) = at {
            let up = self.page.parents[one];
            let found = self.page.held_by[one].filter(is_frame);
            if let Some(frame) = found.or(up.filter(is_frame)) {
                return Some(frame);
            }
            at = up;
        }
        None
    }

    /// A box of a cell, `is` all of it but its id.
    fn add(&mut self, cell: usize, is: Fields, rect: Rect) {
        let id = self.ids.give('d', self.page.cells[cell].id);
        let mut element = Map::from_iter([("id".to_owned(), Value::from(id.as_str()))]);
        element.extend(is.0);
        self.elements.push(Value::Object(element));
        self.layout.insert(id.clone(), rect.json());
        if let Some(frame) = self.frame_of(cell)
            && let Some((_, members)) = self.frames.get_mut(&frame)
        {
            members.push(id.clone());
        }
        self.boxes[cell] = Some(id);
    }

    /// The boxes of the vertices, in their order.
    fn add_boxes(&mut self) {
        let page = self.page;
        for (at, cell) in page.cells.iter().enumerate() {
            let Some(what) = &page.whats[at] else {
                continue;
            };
            let style = &cell.style;
            let rect = page.rects[at];
            if matches!(what, What::Frame | What::Row | What::Label | What::Nothing) {
                continue;
            }
            let lines = page.label_lines(at);
            if *what == What::Group {
                // A group draws nothing but its label: a text where draw.io writes it.
                if let Some((name, rest)) = lines.split_first() {
                    let height = 20.0 * lines.len() as f64;
                    let y = match (
                        style.get("verticalLabelPosition"),
                        style.get("verticalAlign"),
                    ) {
                        (Some("bottom"), _) => rect.y + rect.height,
                        (Some("top"), _) => rect.y - height,
                        (_, Some("top")) => rect.y,
                        (_, Some("bottom")) => rect.y + rect.height - height,
                        _ => rect.y + (rect.height - height) / 2.0,
                    };
                    let is = Fields::default()
                        .set("kind", "box")
                        .set("name", name.as_str())
                        .maybe("description", (!rest.is_empty()).then(|| rest.join("\n")))
                        .set("shape", "text");
                    self.add(at, is, Rect { y, height, ..rect });
                }
                continue;
            }
            // A picture given by its address is never asked for: the import fetches nothing.
            let picture = style.get("image").unwrap_or_default();
            self.left.linked += usize::from(!picture.is_empty() && !picture.starts_with("data:"));
            match what {
                What::Stack(rows) => {
                    self.left.count_looks(style, false);
                    let texts: Vec<Vec<String>> =
                        rows.iter().flat_map(|row| page.row_lines(*row)).collect();
                    self.add(at, stack::element(&lines, style, &texts), rect);
                    for one in page.in_rows(rows) {
                        self.boxes[one] = self.boxes[at].clone();
                    }
                }
                What::Box { person, shape } => {
                    let is_text = *shape == Some("text");
                    self.left.count_looks(style, is_text);
                    let (kind, unnamed) = if *person {
                        ("person", "Person")
                    } else {
                        ("box", "Box")
                    };
                    let rest = lines.get(1..).filter(|rest| !rest.is_empty());
                    let fill = style.get("fillColor").filter(|_| !is_text);
                    let is = Fields::default()
                        .set("kind", kind)
                        .set("name", lines.first().map_or(unnamed, String::as_str))
                        .maybe("description", rest.map(|rest| markdown(&rest.join("\n"))))
                        .maybe("drawnText", rest.map(|_| true))
                        .maybe("shape", *shape)
                        .maybe("fill", fill_of(fill));
                    self.add(at, is, rect);
                }
                _ => self.add_drawn(at, what, &lines),
            }
        }
    }

    /// A stencil or an image, kept as drawn (J181): where it lies, never less than can be pressed.
    fn add_drawn(&mut self, at: usize, what: &What, lines: &[String]) {
        let style = &self.page.cells[at].style;
        let rect = &self.page.rects[at];
        let card = least_rect(rect);
        let inner = Rect {
            x: rect.x - card.x,
            y: rect.y - card.y,
            ..*rect
        };
        let said = |n: f64| number(num(n));
        let figure = Fields::default();
        let figure = match what {
            What::Image(Some(href)) => figure
                .set("type", "image")
                .set("x", said(inner.x))
                .set("y", said(inner.y))
                .set("width", said(inner.width))
                .set("height", said(inner.height))
                .set("href", href.as_str())
                .done(),
            What::Stencil { round: true } => {
                let middle = inner.middle();
                let figure = figure
                    .set("type", "ellipse")
                    .set("cx", said(middle.x))
                    .set("cy", said(middle.y))
                    .set("rx", said(inner.width / 2.0))
                    .set("ry", said(inner.height / 2.0));
                style.paint(figure, true, true)
            }
            _ => {
                let path = path_through(&inner.corners(), Point { x: 0.0, y: 0.0 }, true);
                style.paint(figure.set("type", "path").set("d", path), true, true)
            }
        };
        let is_image = matches!(what, What::Image(_));
        let under = is_image || style.is("verticalLabelPosition", "bottom");
        let mut parts = vec![figure];
        parts.extend(style.label(lines, &card, under, |x, y| (x, y)));
        let name = match lines {
            [] if is_image => "Image".into(),
            [] => "Drawing".into(),
            lines => lines.join(" "),
        };
        let is = Fields::default()
            .set("kind", "box")
            .set("name", name)
            .set("svg", drawing(&card, parts));
        self.add(at, is, card);
    }

    /// The edges: between two boxes a connection, else kept as drawn through its points.
    fn add_edges(&mut self) -> Vec<Value> {
        let page = self.page;
        let mut connections = Vec::new();
        for (at, cell) in page.cells.iter().enumerate() {
            if !cell.edge || page.hidden[at] {
                continue;
            }
            let mut said = page.label_lines(at);
            said.extend(page.edge_labels.get(&at).into_iter().flatten().cloned());
            let said = said.join(" ");
            let style = &cell.style;
            let has_start = style.get("startArrow").unwrap_or("none") != "none";
            let has_end = style.get("endArrow").unwrap_or("classic") != "none";
            let ends = [cell.source, cell.target].map(|end| page.by_id.get(end?).copied());
            match ends.map(|end| self.boxes[end?].clone()) {
                [Some(from), Some(to)] if from == to => {}
                [Some(mut from), Some(mut to)] => {
                    // An edge that points back only goes from its end to its start.
                    if has_start && !has_end {
                        std::mem::swap(&mut from, &mut to);
                    }
                    // A connection has an arrowhead: one without is said.
                    self.left.open += usize::from(!has_start && !has_end);
                    let colour = nearest_line_colour(style.get("strokeColor").unwrap_or_default());
                    let connection = Fields::default()
                        .set("from", from)
                        .set("to", to)
                        .maybe("label", (!said.is_empty()).then_some(said))
                        .maybe("colour", colour)
                        .maybe("line", style.dash());
                    connections.push(connection.done());
                    continue;
                }
                _ => {
                    let is_frame = |at: &usize| self.frames.contains_key(at);
                    self.left.to_frame += usize::from(ends.iter().flatten().any(is_frame));
                }
            }
            let points = page.points_of(at).unwrap_or_default();
            let ([first, second, ..], [.., before, last]) = (&points[..], &points[..]) else {
                self.left.arrow += 1;
                continue;
            };
            let round = bounds(points.iter().copied());
            if round.width == 0.0 && round.height == 0.0 {
                self.left.arrow += 1;
                continue;
            }
            let card = drawn_rect(&round);
            let origin = card.corner();
            let path = |d: String| Fields::default().set("type", "path").set("d", d);
            let mut parts =
                vec![style.paint(path(path_through(&points, origin, false)), false, true)];
            let heads = [
                has_end.then(|| head_at(*last, *before, origin)),
                has_start.then(|| head_at(*first, *second, origin)),
            ];
            let heads = heads.into_iter().flatten().flatten();
            parts.extend(heads.map(|d| style.paint(path(d), false, false)));
            let middle = points[points.len() / 2];
            let lines = if said.is_empty() {
                vec![]
            } else {
                vec![said.clone()]
            };
            let nothing = Rect {
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
            };
            parts.extend(style.label(&lines, &nothing, false, |x, y| {
                (num(middle.x - card.x + x), num(middle.y - card.y + y))
            }));
            let name = match said.as_str() {
                "" if has_end || has_start => "Arrow",
                "" => "Line",
                said => said,
            };
            let is = Fields::default()
                .set("kind", "box")
                .set("name", name)
                .set("svg", drawing(&card, parts));
            self.add(at, is, card);
        }
        connections
    }

    /// The containers, each a frame round what it holds; one round nothing draws nothing.
    fn used_frames(&mut self) -> Vec<Value> {
        let page = self.page;
        let all: Vec<usize> = (0..page.cells.len())
            .filter(|at| self.frames.contains_key(at))
            .collect();
        let round: HashMap<usize, usize> = all
            .iter()
            .filter_map(|at| Some((*at, self.frame_of(*at)?)))
            .collect();
        let mut used = HashSet::new();
        for at in &all {
            let mut depth = 0;
            let mut up = Some(at);
            while let Some(one) = up {
                depth += 1;
                if depth > DEEPEST {
                    give_up("containers that lie too deep in one another");
                    return Vec::new();
                }
                up = round.get(one);
            }
            let mut up = Some(at).filter(|at| !self.frames[*at].1.is_empty());
            while let Some(one) = up.filter(|one| used.insert(**one)) {
                up = round.get(one);
            }
        }
        let mut frames = Vec::new();
        for at in &all {
            // Read for each, used or not, as the reference does: it may give up.
            let name = page.label_lines(*at).join(" ");
            let (id, members) = &self.frames[at];
            if !used.contains(at) {
                self.left.frame += 1;
                continue;
            }
            let style = &page.cells[*at].style;
            self.left.dashed_outline += usize::from(style.is("dashed", "1"));
            // A frame kept stands in the nearest frame kept round it.
            let mut up = round.get(at);
            while let Some(one) = up.filter(|one| !used.contains(*one)) {
                up = round.get(one);
            }
            let colour = |key: &str| nearest_line_colour(style.get(key).unwrap_or_default());
            let frame = Fields::default()
                .set("id", id.as_str())
                .set("name", if name.is_empty() { "Container" } else { &name })
                .maybe("parent", up.map(|up| self.frames[up].0.as_str()))
                .maybe(
                    "colour",
                    colour("strokeColor").or_else(|| colour("fillColor")),
                )
                .set("members", members.clone());
            frames.push(frame.done());
            self.layout.insert(id.clone(), page.rects[*at].json());
        }
        frames
    }
}

/// `readPage`: the page of a model, with what it leaves out in words; none where it has nothing
/// Drillgram takes.
pub(super) fn read(document: &Document, model: &Element) -> Option<(Value, Vec<String>)> {
    let page = Page::new(document, model);
    let mut ids = Ids::default();
    let frames = page.cells.iter().enumerate();
    let frames = frames
        .filter(|(at, _)| page.whats[*at] == Some(What::Frame))
        .map(|(at, cell)| (at, (ids.give('d', cell.id), Vec::new())))
        .collect();
    let mut drawing = Drawing {
        page: &page,
        ids,
        boxes: vec![None; page.cells.len()],
        frames,
        elements: Vec::new(),
        layout: Map::new(),
        left: Left::default(),
    };
    drawing.add_boxes();
    let connections = drawing.add_edges();
    let frames = drawing.used_frames();
    if drawing.elements.is_empty() {
        return None;
    }
    // A page of classes alone is a class diagram: its export writes it so. Only a stack has UML data,
    // and always a classifier's.
    let are_classes = drawing.elements.iter().all(|one| one.get("uml").is_some());
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", drawing.elements)
        .set("relationships", connections)
        .maybe("frames", (!frames.is_empty()).then_some(frames))
        .maybe("notation", are_classes.then_some("umlClass"))
        .set("layout", json!({ "boxes": drawing.layout, "lines": [] }))
        .done();
    Some((diagram, drawing.left.words()))
}
