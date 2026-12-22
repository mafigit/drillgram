//! The boxes and connections of a text of D2's made ours (`Builder` of `diagram/d2Read.ts`): a
//! diagram of boxes, or an interaction where the whole text is a sequence diagram.

use std::collections::{HashMap, HashSet};

use indexmap::{IndexMap, IndexSet};
use serde_json::{Value as Json, json};

use super::super::Fields;
use super::super::colours::{colour_as_hex, nearest_fill_colour, nearest_line_colour};
use super::super::members::{is_operation_text, parse_attribute, parse_operation};
use super::super::mermaid::DEEPEST_FRAGMENT;
use super::super::pattern::{give_up, pattern};
use super::super::{Taken, id_from};
use super::board::{Board, FieldsSaid, ROOT, Said};
use super::left::{Left, Of};
use super::read::Arrow;
use crate::boxes::{FILL_COLOURS, LINE_COLOURS};
use crate::js::{inherited, is_space, lower, trim};
use crate::ocl::number_of;
use crate::uml_data::tidy_uml_element;

/// The settings that make a sequence diagram one, taken when it is read as one.
const SEQUENCE_SETTINGS: &[&str] = &["shape", "layout"];
/// A note's shape is part of the note counted.
const NOTE_SETTINGS: &[&str] = &["shape"];

/// D2's shapes as ours; `rectangle` and `square` are a plain box, `code` a text, a person and C4's
/// person a person.
fn shape_of_ours(shape: &str) -> Option<&'static str> {
    Some(match shape {
        "rectangle" | "square" => "plain",
        "page" => "page",
        "parallelogram" => "parallelogram",
        "document" => "document",
        "cylinder" => "cylinder",
        "queue" => "queue",
        "package" => "folder",
        "step" => "step",
        "callout" => "callout",
        "stored-data" => "storedData",
        "person" | "c4-person" => "person",
        "diamond" => "diamond",
        "oval" => "stadium",
        "circle" => "circle",
        "hexagon" => "hexagon",
        "cloud" => "cloud",
        "text" | "code" => "text",
        _ => return None,
    })
}

fn column_key(constraint: &str) -> Option<&'static str> {
    Some(match constraint {
        "primary-key" | "primary_key" => "primary",
        "foreign-key" | "foreign_key" => "foreign",
        "unique" => "unique",
        _ => return None,
    })
}

/// A run of spaces with an end of a line in it as one space, then none around.
fn one_line(text: &str) -> String {
    let mut line = String::with_capacity(text.len());
    let mut rest = trim(text);
    while let Some(from) = rest.find(is_space) {
        let run = &rest[from..];
        let run = &run[..run.find(|c| !is_space(c)).unwrap_or(run.len())];
        line.push_str(&rest[..from]);
        line.push_str(if run.contains(['\r', '\n']) { " " } else { run });
        rest = &rest[from + run.len()..];
    }
    line.push_str(rest);
    line
}

fn without_brackets(text: &str) -> String {
    let said = trim(text);
    let inside = said
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'));
    trim(inside.unwrap_or(said)).to_owned()
}

/// Whether a text is a colour at all (a value, a name of CSS or of ours, transparent): else a colour
/// of a theme of D2's, which we do not read.
fn is_colour(text: &str) -> bool {
    let said = lower(trim(text));
    let is_ours = |names: &[&str]| names.contains(&said.as_str());
    is_ours(&["transparent", "none"])
        || is_ours(FILL_COLOURS)
        || is_ours(LINE_COLOURS)
        || pattern!(r"^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$").test(&colour_as_hex(&said))
}

/// A line of markdown as plain text: no heading marks, emphasis, code ticks, links or tags.
fn plain_markdown(line: &str) -> String {
    let none = |_: &super::super::pattern::Found| String::new();
    let line = pattern!(r"^ {0,3}#{1,6}(\s+|$)").replace(line, none);
    let line = pattern!(r"\s+#+\s*$").replace(&line, none);
    let line = pattern!(r"^\s*(>\s*)+").replace(&line, none);
    let line = pattern!(r"^\s*([-*+]|\d+[.)])\s+").replace(&line, none);
    let line = pattern!(r"!?\[([^\]]*)\]\([^)]*\)").replace_all(&line, |f| f.or(1).to_owned());
    let line = pattern!(r"<[^>]+>").replace_all(&line, none);
    let line = pattern!(r"(\*\*|__|~~)(.+?)\1").replace_all(&line, |f| f.or(2).to_owned());
    let line = pattern!(r"(^|[^\w*])\*(?!\s)(.+?)\*(?![\w*])")
        .replace_all(&line, |f| format!("{}{}", f.or(1), f.or(2)));
    let line = pattern!(r"(^|\W)_(?!\s)(.+?)_(?!\w)")
        .replace_all(&line, |f| format!("{}{}", f.or(1), f.or(2)));
    let line = pattern!(r"`+([^`]*)`+").replace_all(&line, |f| f.or(1).to_owned());
    trim(&line).to_owned()
}

/// A box's name and description from its label: its first line that says something, then the rest;
/// of markdown its first heading, else its first line, without the markup. An empty label is an
/// empty name, as D2 draws it; a box without a label is named by its key.
fn named(said: Option<&Said>, key: &str) -> (String, Option<String>) {
    let Some(said) = said else {
        let key = trim(key);
        return (if key.is_empty() { "Box" } else { key }.to_owned(), None);
    };
    let lines: Vec<&str> = said.text.split('\n').collect();
    let Some(first) = lines.iter().position(|line| !trim(line).is_empty()) else {
        return (String::new(), None);
    };
    let markdown = said
        .tag
        .as_ref()
        .is_some_and(|tag| matches!(lower(tag).as_str(), "md" | "markdown"));
    let is_heading = |line: &&str| pattern!(r"^ {0,3}#{1,6}(\s|$)").test(line);
    let heading = lines.iter().position(is_heading).filter(|_| markdown);
    let at = heading.unwrap_or(first);
    let others: Vec<&str> = lines
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != at)
        .map(|(_, line)| *line)
        .collect();
    let others = others.join("\n");
    let description = trim(&others);
    let name = if markdown {
        plain_markdown(lines[at])
    } else {
        trim(lines[at]).to_owned()
    };
    (
        name,
        (!description.is_empty()).then(|| description.to_owned()),
    )
}

/// A method's parameters as UML writes them: `scale(factor float)` as `scale(factor: float)`.
fn go_parameters(key: &str) -> String {
    let (Some(open), Some(close)) = (key.find('('), key.rfind(')')) else {
        return key.to_owned();
    };
    if close < open {
        return key.to_owned();
    }
    let parameters: Vec<String> = key[open + 1..close]
        .split(',')
        .map(|part| {
            let said = trim(part);
            if said.contains(':') {
                return said.to_owned();
            }
            match pattern!(r"^(\S+)\s+(\S[\s\S]*)$").exec(said) {
                Some(pair) => format!("{}: {}", pair.or(1), pair.or(2)),
                None => said.to_owned(),
            }
        })
        .filter(|part| !part.is_empty())
        .collect();
    format!(
        "{}({}){}",
        &key[..open],
        parameters.join(", "),
        &key[close + 1..]
    )
}

/// A sequence diagram's parts: its actors, what in its groups stands for them, its groups, and the
/// notes and spans on its actors.
struct Sequence {
    actors: Vec<usize>,
    /// Each actor, and each key in a group that names one, to its actor.
    actor_of: IndexMap<usize, usize>,
    groups: IndexSet<usize>,
    notes: Vec<usize>,
    is_note: HashSet<usize>,
    /// The connections of its messages, in their order.
    messages: Vec<usize>,
}

/// What an item of a sequence diagram becomes, in the order the text has them.
enum Item {
    Message(usize),
    Group(usize),
    Ref {
        note: usize,
        actor: usize,
        text: String,
    },
}

struct BoxMade {
    obj: usize,
    inside: Option<usize>,
}

/// The boxes of a diagram, and which of them each key stands for.
#[derive(Default)]
struct Boxes {
    made: Vec<BoxMade>,
    of: HashMap<usize, usize>,
    sequences: Vec<Sequence>,
}

pub(super) struct Builder<'b> {
    board: &'b Board,
    pub(super) left: Left,
    /// The groups of sequence diagrams read as boxes, as messages run to them.
    group_boxes: HashSet<usize>,
    ids: HashMap<usize, String>,
    taken: Taken,
    fragment_ids: HashSet<String>,
    groups_left: usize,
    notes_left: Vec<usize>,
    /// How deep the group read now stands in others.
    depth: usize,
}

impl<'b> Builder<'b> {
    pub(super) fn new(board: &'b Board) -> Self {
        Builder {
            board,
            left: Left::default(),
            group_boxes: HashSet::new(),
            ids: HashMap::new(),
            taken: Taken::default(),
            fragment_ids: HashSet::new(),
            groups_left: 0,
            notes_left: Vec::new(),
            depth: 0,
        }
    }

    fn fields(&self, obj: usize) -> &'b FieldsSaid {
        &self.board.objs[obj].fields
    }

    fn label(&self, obj: usize) -> &'b str {
        self.fields(obj).get("label").map_or("", |said| &said.text)
    }

    fn seq(&self, obj: usize) -> usize {
        self.board.objs[obj].seq
    }

    fn parent(&self, obj: usize) -> Option<usize> {
        self.board.objs[obj].parent
    }

    /// The boxes in one, as they stand in it.
    fn children(&self, obj: usize) -> impl Iterator<Item = usize> + use<'b> {
        self.board.objs[obj].children.values().copied()
    }

    /// The boxes in one, in the order made.
    fn in_order(&self, obj: usize) -> Vec<usize> {
        let mut children: Vec<usize> = self.children(obj).collect();
        children.sort_by_key(|child| self.seq(*child));
        children
    }

    fn account(&mut self, obj: usize, of: Of, used: &[&str]) {
        self.left.account(self.fields(obj), of, used);
    }

    /// A box's shape as D2 names it now: in lower case, `sql-table` for `sql_table`.
    fn shape(&self, obj: usize) -> Option<String> {
        let said = lower(trim(&self.fields(obj).get("shape")?.text));
        if inherited(&said) {
            give_up("a shape with the name of what every object of JavaScript has");
        }
        Some(match said.as_str() {
            "sql_table" => "sql-table".to_owned(),
            "stored_data" => "stored-data".to_owned(),
            _ => said,
        })
    }

    fn has_shape(&self, obj: usize, shape: &str) -> bool {
        self.shape(obj).as_deref() == Some(shape)
    }

    /// Whether a box is a sequence diagram: by its shape, in either spelling, or by its layout.
    fn is_sequence(&self, obj: usize) -> bool {
        let layout = self.fields(obj).get("layout");
        matches!(
            self.shape(obj).as_deref(),
            Some("sequence_diagram" | "sequence-diagram")
        ) || layout.is_some_and(|said| lower(trim(&said.text)) == "sequence")
    }

    fn id_of(&mut self, obj: usize) -> String {
        if let Some(id) = self.ids.get(&obj) {
            return id.clone();
        }
        let base = id_from(&self.board.objs[obj].key, "n_");
        let id = self.taken.free(&base, "_");
        self.ids.insert(obj, id.clone());
        id
    }

    /// A box of ours: its kind, name, shape, fill, and for a table its columns, for a class its UML.
    fn element(&mut self, obj: usize, inside: Option<usize>) -> Json {
        let mut used = vec!["shape", "style.fill"];
        let label = self.fields(obj).get("label");
        let (name, description) = named(label, &self.board.objs[obj].key);
        let mut ours = None;
        let mut columns = Vec::new();
        let mut uml = None;
        match self.shape(obj).as_deref() {
            Some("sql-table") => {
                ours = Some("table");
                let parts = self.in_order(obj);
                columns = parts.into_iter().map(|part| self.column(part)).collect();
            }
            Some("class") => uml = self.uml_class(obj),
            // Read as a box with its actors in it (the caller says so).
            _ if self.is_sequence(obj) => used.extend(SEQUENCE_SETTINGS),
            Some(shape) => match shape_of_ours(shape) {
                None => self.left.shapes.push(shape.to_owned()),
                Some("plain") => {}
                found => ours = found,
            },
            None if label.is_some_and(|said| said.tag.is_some()) => ours = Some("text"),
            None => {}
        }
        let fill = self.fill(obj);
        self.account(obj, Of::Box, &used);
        let is_person = ours == Some("person");
        let id = self.id_of(obj);
        let inside = inside.map(|around| self.id_of(around));
        Fields::default()
            .set("id", id)
            .set("kind", if is_person { "person" } else { "box" })
            .set("name", name)
            .maybe("description", description)
            .maybe("shape", ours.filter(|_| !is_person))
            .maybe("columns", (!columns.is_empty()).then_some(columns))
            .maybe("fill", fill)
            .maybe("inside", inside)
            .maybe("uml", uml)
            .done()
    }

    fn fill(&mut self, obj: usize) -> Option<&'static str> {
        let said = &self.fields(obj).get("style.fill")?.text;
        let fill = nearest_fill_colour(said);
        if fill.is_none() && !is_colour(said) {
            self.left.colours.push(trim(said).to_owned());
        }
        fill
    }

    fn column(&mut self, obj: usize) -> Json {
        let said = self.fields(obj).get("constraint");
        let constraints: Vec<&str> = said
            .map_or(&[][..], Said::each)
            .iter()
            .map(|one| trim(one))
            .filter(|one| !one.is_empty())
            .collect();
        let keys: Vec<Option<&str>> = constraints
            .iter()
            .map(|one| column_key(&lower(one)))
            .collect();
        let key = ["primary", "foreign", "unique"]
            .into_iter()
            .find(|key| keys.contains(&Some(key)));
        let first = keys.iter().position(|one| one.is_some() && *one == key);
        for (i, one) in constraints.iter().enumerate() {
            if first != Some(i) {
                self.left.constraints.push((*one).to_owned());
            }
        }
        self.account(obj, Of::Box, &["constraint"]);
        self.account_below(obj);
        let name = trim(&self.board.objs[obj].key);
        let of = trim(self.label(obj));
        Fields::default()
            .set("name", if name.is_empty() { "column" } else { name })
            .maybe("type", (!of.is_empty()).then_some(of))
            .maybe("key", key)
            .done()
    }

    /// A D2 class as a UML class: its keys with brackets its operations, the others its attributes,
    /// their values the types.
    fn uml_class(&mut self, obj: usize) -> Option<Json> {
        let (mut attributes, mut operations) = (Vec::new(), Vec::new());
        for field in self.in_order(obj) {
            let key = trim(&self.board.objs[field].key);
            if key.is_empty() {
                self.left.nameless_members += 1;
                continue;
            }
            let of = trim(self.label(field));
            let nameless = || json!({ "name": key });
            if is_operation_text(key) {
                // D2 writes a parameter as Go does, its type after its name: `scale(factor float)`.
                let mut text = go_parameters(key);
                if !of.is_empty() {
                    text.push_str(": ");
                    text.push_str(of);
                }
                let read = parse_operation(&text, false).or_else(|| parse_operation(&text, true));
                operations.push(read.unwrap_or_else(nameless));
            } else {
                let mut attribute = parse_attribute(key, false).unwrap_or_else(nameless);
                if !of.is_empty() {
                    attribute["type"] = of.into();
                }
                attributes.push(attribute);
            }
            self.account(field, Of::Box, &[]);
            self.account_below(field);
        }
        tidy_uml_element(Some(&json!({
            "metaclass": "Class",
            "attributes": attributes,
            "operations": operations,
        })))
    }

    /// What stands under a part that holds nothing of ours (a column, a field): its settings counted.
    fn account_below(&mut self, obj: usize) {
        for child in self.children(obj) {
            self.account(child, Of::Box, &[]);
            self.account_below(child);
        }
    }

    /// A connection of ours: its label, colour and dashes.
    fn relationship(&mut self, edge: usize, from: String, to: String) -> Json {
        let edge = &self.board.edges[edge];
        let mut used = Vec::new();
        let label = edge.fields.get("label");
        let text = label.map_or(String::new(), |label| one_line(&label.text));
        let mut colour = None;
        if let Some(stroke) = edge.fields.get("style.stroke") {
            colour = nearest_line_colour(&stroke.text);
            if colour.is_none() && !is_colour(&stroke.text) {
                self.left.colours.push(trim(&stroke.text).to_owned());
            }
            used.push("style.stroke");
        }
        let line = dashes(&edge.fields, &mut used);
        self.count_arrow(edge.arrow);
        self.left.account(&edge.fields, Of::Edge, &used);
        Fields::default()
            .set("from", from)
            .set("to", to)
            .maybe("label", (!text.is_empty()).then_some(text))
            .maybe("colour", colour)
            .maybe("line", line)
            .done()
    }

    fn count_arrow(&mut self, arrow: Arrow) {
        match arrow {
            Arrow::Both => self.left.both_ways += 1,
            Arrow::Plain => self.left.no_arrows += 1,
            _ => {}
        }
    }

    /// The text near the top of the board, alone and joined to nothing: the diagram's title.
    fn title(&self, boxes: &[BoxMade], ends: &HashSet<usize>) -> Option<usize> {
        boxes.iter().map(|made| made.obj).find(|obj| {
            self.parent(*obj) == Some(ROOT)
                && self.children(*obj).next().is_none()
                && self.has_shape(*obj, "text")
                && self
                    .fields(*obj)
                    .get("near")
                    .is_some_and(|near| lower(trim(&near.text)).starts_with("top-"))
                && !ends.contains(obj)
        })
    }

    pub(super) fn build(&mut self) -> Json {
        let is_there = |at: &usize| {
            let edge = &self.board.edges[*at];
            let gone = |obj: usize| self.board.objs[obj].deleted;
            !edge.deleted && !gone(edge.from) && !gone(edge.to)
        };
        let edges: Vec<usize> = (0..self.board.edges.len()).filter(is_there).collect();
        // A sequence diagram that is the whole file: an interaction.
        let only: Vec<usize> = self.children(ROOT).collect();
        let whole = if self.is_sequence(ROOT) {
            Some(ROOT)
        } else {
            only.first().copied().filter(|one| {
                only.len() == 1
                    && self.is_sequence(*one)
                    && edges.iter().all(|at| self.board.edges[*at].scope != ROOT)
            })
        };
        whole
            .and_then(|sequence| self.interaction(sequence, &edges))
            .unwrap_or_else(|| self.boxes(&edges))
    }

    /// Which box each key is: a table's columns, a class's fields and a sequence diagram's groups,
    /// notes and spans are none.
    fn visit(
        &mut self,
        container: usize,
        inside: Option<usize>,
        edges: &[usize],
        boxes: &mut Boxes,
    ) {
        for child in self.children(container) {
            boxes.made.push(BoxMade { obj: child, inside });
            boxes.of.insert(child, child);
            if matches!(self.shape(child).as_deref(), Some("sql-table" | "class")) {
                for part in self.board.all_under(child) {
                    boxes.of.insert(part, child);
                }
            } else if self.is_sequence(child) {
                self.sequence_boxes(child, edges, boxes);
            } else {
                self.visit(child, Some(child), edges, boxes);
            }
        }
    }

    fn boxes(&mut self, edges: &[usize]) -> Json {
        let mut boxes = Boxes::default();
        let root_is_sequence = self.is_sequence(ROOT);
        if root_is_sequence {
            self.sequence_boxes(ROOT, edges, &mut boxes);
        } else {
            self.visit(ROOT, None, edges, &mut boxes);
        }
        let Boxes {
            mut made,
            of,
            sequences,
        } = boxes;
        let board = self.board;
        let box_for = |obj: usize| {
            let mut at = obj;
            while at != ROOT {
                if let Some(found) = of.get(&at) {
                    return Some(*found);
                }
                at = board.objs[at].parent?;
            }
            None
        };
        let ends: HashSet<usize> = edges
            .iter()
            .flat_map(|at| [board.edges[*at].from, board.edges[*at].to])
            .filter_map(box_for)
            .collect();
        made.sort_by_key(|one| self.seq(one.obj));
        let title = self.title(&made, &ends);
        let mut elements = Vec::new();
        for BoxMade { obj, inside } in made {
            if Some(obj) != title {
                elements.push(self.element(obj, inside));
            }
        }
        let mut relationships = Vec::new();
        for at in edges {
            let edge = &board.edges[*at];
            let (Some(from), Some(to)) = (box_for(edge.from), box_for(edge.to)) else {
                continue;
            };
            let at_column = |end: usize, of: usize| of != end && self.has_shape(of, "sql-table");
            if at_column(edge.from, from) || at_column(edge.to, to) {
                self.left.column_ends += 1;
            }
            let (from, to) = (self.id_of(from), self.id_of(to));
            relationships.push(self.relationship(*at, from, to));
        }
        for sequence in &sequences {
            self.left.sequences += 1;
            self.left.notes += sequence.notes.len();
            self.left.groups += sequence.groups.len();
            for group in &sequence.groups {
                if !self.group_boxes.contains(group) {
                    self.account(*group, Of::Box, &[]);
                }
            }
        }
        let used = if root_is_sequence {
            SEQUENCE_SETTINGS
        } else {
            &[]
        };
        self.account(ROOT, Of::Board, used);
        if let Some(title) = title {
            self.account(title, Of::Box, &["shape", "near"]);
        }
        let is_class = |element: &Json| element["uml"]["metaclass"] == "Class";
        let notation = !elements.is_empty() && elements.iter().all(is_class);
        Fields::default()
            .set("level", "context")
            .maybe("title", title.map(|title| self.title_text(title)))
            .set("elements", elements)
            .set("relationships", relationships)
            .maybe("notation", notation.then_some("umlClass"))
            .done()
    }

    fn title_text(&self, title: usize) -> String {
        let key = &self.board.objs[title].key;
        let said = self.fields(title).get("label");
        let line = one_line(said.map_or(key, |said| &said.text));
        if line.is_empty() { key.clone() } else { line }
    }

    fn analyse(&self, sequence: usize, edges: &[usize]) -> Sequence {
        let board = self.board;
        let inside = |obj: usize| {
            let mut at = Some(obj);
            while let Some(here) = at {
                if here == sequence {
                    return true;
                }
                at = board.objs[here].parent;
            }
            false
        };
        let messages: Vec<usize> = edges
            .iter()
            .copied()
            .filter(|at| inside(board.edges[*at].scope))
            .collect();
        // A group holds messages; a key under the diagram that holds none is an actor.
        let mut holding = HashSet::new();
        for message in &messages {
            let mut at = board.edges[*message].scope;
            while at != sequence && holding.insert(at) {
                let Some(parent) = board.objs[at].parent else {
                    break;
                };
                at = parent;
            }
        }
        let mut read = Sequence {
            actors: Vec::new(),
            actor_of: IndexMap::new(),
            groups: IndexSet::new(),
            notes: Vec::new(),
            is_note: HashSet::new(),
            messages,
        };
        self.walk(sequence, &holding, &mut HashMap::new(), &mut read);
        // Under an actor: a span where a message starts or ends, else a note.
        let mut reached = HashSet::new();
        for message in &read.messages {
            let edge = &board.edges[*message];
            for end in [edge.from, edge.to] {
                let mut at = Some(end);
                while let Some(here) = at.filter(|obj| !read.actor_of.contains_key(obj)) {
                    if !reached.insert(here) {
                        break;
                    }
                    at = board.objs[here].parent;
                }
            }
        }
        read.notes = read
            .actor_of
            .keys()
            .flat_map(|actor| self.children(*actor))
            .filter(|child| !reached.contains(child))
            .collect();
        read.notes.sort_by_key(|note| self.seq(*note));
        read.is_note = read.notes.iter().copied().collect();
        read.actors.sort_by_key(|actor| self.seq(*actor));
        read
    }

    fn walk(
        &self,
        container: usize,
        holding: &HashSet<usize>,
        by_key: &mut HashMap<&'b str, usize>,
        read: &mut Sequence,
    ) {
        for child in self.in_order(container) {
            if holding.contains(&child) {
                read.groups.insert(child);
                self.walk(child, holding, by_key, read);
                continue;
            }
            let actor = *by_key
                .entry(&self.board.objs[child].lower)
                .or_insert_with(|| {
                    read.actors.push(child);
                    child
                });
            read.actor_of.insert(child, actor);
        }
    }

    /// A sequence diagram among other boxes: its actors are boxes in it, its messages connections.
    fn sequence_boxes(&mut self, sequence: usize, edges: &[usize], boxes: &mut Boxes) {
        let read = self.analyse(sequence, edges);
        let inside = Some(sequence).filter(|obj| *obj != ROOT);
        for actor in &read.actors {
            boxes.made.push(BoxMade {
                obj: *actor,
                inside,
            });
            boxes.of.insert(*actor, *actor);
        }
        for (key, actor) in &read.actor_of {
            boxes.of.insert(*key, *actor);
            for below in self.board.all_under(*key) {
                boxes.of.insert(below, *actor);
            }
        }
        // A group a message runs to is a box, inside the nearest box around it, so that the message
        // lands.
        let mut reached: Vec<usize> = read
            .messages
            .iter()
            .flat_map(|at| [self.board.edges[*at].from, self.board.edges[*at].to])
            .filter(|end| read.groups.contains(end))
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        reached.sort_by_key(|group| self.seq(*group));
        for group in &reached {
            let mut around = self.parent(*group);
            while let Some(at) = around.filter(|at| *at != sequence && !reached.contains(at)) {
                around = self.parent(at);
            }
            boxes.made.push(BoxMade {
                obj: *group,
                inside: if around == Some(sequence) {
                    inside
                } else {
                    around
                },
            });
            boxes.of.insert(*group, *group);
            self.group_boxes.insert(*group);
        }
        if inside.is_some() {
            for group in read.groups.iter().filter(|group| !reached.contains(group)) {
                boxes.of.insert(*group, sequence);
            }
        }
        for note in &read.notes {
            self.account(*note, Of::Box, NOTE_SETTINGS);
        }
        self.account_actors(&read);
        boxes.sequences.push(read);
    }

    /// The settings of what stands for an actor in a group, and of the spans under them.
    fn account_actors(&mut self, read: &Sequence) {
        for (key, actor) in &read.actor_of {
            if key != actor {
                self.account(*key, Of::Box, &[]);
            }
            for below in self.board.all_under(*key) {
                if !read.is_note.contains(&below) {
                    self.account(below, Of::Box, &[]);
                }
            }
        }
    }

    /// The actor a message's end stands for: its actor, or the actor of the span it is on.
    fn actor_for(&self, read: &Sequence, end: usize) -> Option<usize> {
        let mut at = Some(end);
        while let Some(here) = at {
            if let Some(actor) = read.actor_of.get(&here) {
                return Some(*actor);
            }
            if read.groups.contains(&here) {
                return None;
            }
            at = self.parent(here);
        }
        None
    }

    /// A sequence diagram that is the whole file, as an interaction; none when a message runs to what
    /// is no actor.
    fn interaction(&mut self, sequence: usize, edges: &[usize]) -> Option<Json> {
        let read = self.analyse(sequence, edges);
        if read.messages.len() != edges.len() {
            return None;
        }
        for message in &read.messages {
            let edge = &self.board.edges[*message];
            self.actor_for(&read, edge.from)?;
            self.actor_for(&read, edge.to)?;
        }
        for actor in &read.actors {
            self.id_of(*actor);
        }
        // Ids of groups first, so that a message never takes one.
        let mut fragments = self.items(&read, sequence);
        self.number(&mut fragments, &mut 0);
        self.left.notes += self.notes_left.len();
        for note in std::mem::take(&mut self.notes_left) {
            self.account(note, Of::Box, NOTE_SETTINGS);
        }
        self.left.groups += self.groups_left;
        let elements: Vec<Json> = read
            .actors
            .iter()
            .map(|actor| self.element(*actor, None))
            .collect();
        // Spans on the actors draw what the messages say: nothing more to count than their settings.
        self.account_actors(&read);
        let mut title = None;
        if sequence == ROOT {
            self.account(ROOT, Of::Board, SEQUENCE_SETTINGS);
        } else {
            self.account(ROOT, Of::Board, &[]);
            self.account(sequence, Of::Box, SEQUENCE_SETTINGS);
            title = Some(one_line(self.label(sequence))).filter(|title| !title.is_empty());
        }
        let lifelines: Vec<Json> = elements
            .iter()
            .map(|element| json!({ "object": element["id"] }))
            .collect();
        Some(
            Fields::default()
                .set("level", "context")
                .maybe("title", title)
                .set("elements", elements)
                .set("relationships", Vec::<Json>::new())
                .set("notation", "umlSequence")
                .set(
                    "interaction",
                    json!({ "lifelines": lifelines, "fragments": fragments }),
                )
                .done(),
        )
    }

    fn message(&mut self, read: &Sequence, edge: usize) -> Json {
        let edge = &self.board.edges[edge];
        let label = edge.fields.get("label");
        let mut text = label.map_or(String::new(), |label| one_line(&label.text));
        let mut used = Vec::new();
        let mut kind = match dashes(&edge.fields, &mut used) {
            Some(_) => "reply",
            None => "sync",
        };
        for (mark, said) in [("«create»", "create"), ("«destroy»", "destroy")] {
            if let Some(rest) = text.strip_prefix(mark) {
                kind = said;
                text = trim(rest).to_owned();
            }
        }
        self.count_arrow(edge.arrow);
        self.left.account(&edge.fields, Of::Edge, &used);
        let mut id = |end: usize| {
            let actor = self.actor_for(read, end);
            actor.map_or(String::new(), |actor| self.id_of(actor))
        };
        let (from, to) = (id(edge.from), id(edge.to));
        Fields::default()
            .set("id", "")
            .set("kind", kind)
            .set("from", from)
            .set("to", to)
            .set(
                "text",
                if text.is_empty() {
                    "message".to_owned()
                } else {
                    text
                },
            )
            .done()
    }

    fn fragment_id(&mut self, obj: usize) -> String {
        let key = trim(&self.board.objs[obj].key);
        let base = if key.is_empty() { "f" } else { key };
        let mut id = base.to_owned();
        let mut n = 2;
        while !self.fragment_ids.insert(id.clone()) {
            id = format!("{base}_{n}");
            n += 1;
        }
        id
    }

    /// What a sequence diagram or a group of it holds, in the order written.
    fn items(&mut self, read: &Sequence, container: usize) -> Vec<Json> {
        let mut found: Vec<(usize, Item)> = Vec::new();
        for message in &read.messages {
            let edge = &self.board.edges[*message];
            if edge.scope == container {
                found.push((edge.seq, Item::Message(*message)));
            }
        }
        for child in self.children(container) {
            if read.groups.contains(&child) {
                found.push((self.seq(child), Item::Group(child)));
                continue;
            }
            for note in self
                .children(child)
                .filter(|note| read.is_note.contains(note))
            {
                let said = one_line(self.label(note));
                let Some(text) = pattern!(r"^ref\s+([\s\S]+)$", "i").exec(&said) else {
                    self.notes_left.push(note);
                    continue;
                };
                let text = trim(text.or(1)).to_owned();
                let actor = read.actor_of.get(&child).copied().unwrap_or(child);
                found.push((self.seq(note), Item::Ref { note, actor, text }));
            }
        }
        found.sort_by_key(|(seq, _)| *seq);
        let mut made = Vec::new();
        for (_, item) in found {
            match item {
                Item::Message(edge) => made.push(self.message(read, edge)),
                Item::Group(group) => made.extend(self.group(read, group)),
                Item::Ref { note, actor, text } => {
                    self.account(note, Of::Box, NOTE_SETTINGS);
                    let (id, covered) = (self.fragment_id(note), self.id_of(actor));
                    made.push(json!({
                        "id": id,
                        "operator": "ref",
                        "operands": [],
                        "text": text,
                        "covers": [covered],
                    }));
                }
            }
        }
        made
    }

    /// The operator a group is named by, and the text after it.
    fn operator_of(&self, obj: usize) -> Option<(String, String)> {
        let said = one_line(self.label(obj));
        let found = pattern!(r"^(alt|opt|loop|par|break|critical)\b\s*(.*)$", "is").exec(&said)?;
        Some((lower(found.or(1)), found.or(2).to_owned()))
    }

    fn group(&mut self, read: &Sequence, obj: usize) -> Vec<Json> {
        let operator = self.operator_of(obj);
        self.depth += 1;
        if self.depth > DEEPEST_FRAGMENT {
            give_up("groups of messages too deep in one another");
            return Vec::new();
        }
        self.account(obj, Of::Box, &[]);
        let Some((operator, guard)) = operator else {
            self.groups_left += 1;
            let inside = self.items(read, obj);
            self.depth -= 1;
            return inside;
        };
        let id = self.fragment_id(obj);
        let guard = without_brackets(&guard);
        let is_group = |child: &usize| read.groups.contains(child);
        let inner: Vec<usize> = self.in_order(obj).into_iter().filter(is_group).collect();
        let has_own = |at: &usize| self.board.edges[*at].scope == obj;
        let as_operands = !read.messages.iter().any(has_own)
            && !inner.is_empty()
            && inner.iter().all(|child| self.operator_of(*child).is_none())
            && self
                .children(obj)
                .all(|child| is_group(&child) || self.children(child).next().is_none());
        let operand = |guard: String, fragments: Vec<Json>| {
            Fields::default()
                .maybe("guard", (!guard.is_empty()).then_some(guard))
                .set("fragments", fragments)
                .done()
        };
        let mut operands = Vec::new();
        if as_operands {
            for (at, child) in inner.into_iter().enumerate() {
                self.account(child, Of::Box, &[]);
                let mut said = without_brackets(&one_line(self.label(child)));
                if said.is_empty() && at == 0 {
                    said.clone_from(&guard);
                }
                operands.push(operand(said, self.items(read, child)));
            }
        } else {
            operands.push(operand(guard, self.items(read, obj)));
        }
        self.depth -= 1;
        vec![json!({ "id": id, "operator": operator, "operands": operands })]
    }

    /// Each message its number, past the ids of the groups.
    fn number(&self, fragments: &mut [Json], n: &mut usize) {
        for fragment in fragments {
            if fragment.get("kind").is_some() {
                let mut id;
                loop {
                    *n += 1;
                    id = format!("m{n}");
                    if !self.fragment_ids.contains(&id) {
                        break;
                    }
                }
                fragment["id"] = id.into();
                continue;
            }
            for operand in fragment["operands"].as_array_mut().into_iter().flatten() {
                if let Some(inside) = operand["fragments"].as_array_mut() {
                    self.number(inside, n);
                }
            }
        }
    }
}

/// A connection's dashes: up to 2 dotted, more dashed, as D2 draws them.
fn dashes(fields: &FieldsSaid, used: &mut Vec<&str>) -> Option<&'static str> {
    let dash = number_of(trim(&fields.get("style.stroke-dash")?.text));
    if !dash.is_finite() {
        return None;
    }
    used.push("style.stroke-dash");
    if dash <= 0.0 {
        None
    } else if dash <= 2.0 {
        Some("dotted")
    } else {
        Some("dashed")
    }
}
