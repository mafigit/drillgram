//! A state diagram of Mermaid's (`uml/mermaidState.ts`): a state, a pseudostate and a final state
//! each a box with its UML data, inside the composite state it stands in and in its region; a
//! transition a connection with its trigger, guard and effect; a note a sticky note on its state.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::front_matter::unquoted;
use super::text::{
    Fills, Properties, label as plain, statements, without_comment, without_directives,
};
use super::{DEEPEST, Made, checked, no_deeper, other_way};
use crate::import::pattern::pattern;
use crate::import::report::{Accessible, left_out};
use crate::import::{Fields, Stop, Taken, id_from, is_element_id};
use crate::js::trim;
use crate::uml::uml_shape;

/// `ID` of the reference.
macro_rules! id {
    () => {
        r#"[^\s"{}<>:]+?"#
    };
}

struct State {
    name: String,
    description: Option<String>,
    uml: Option<Value>,
    shape: Option<&'static str>,
    /// What it was given after it was made, in that order: the reference's object has it last.
    late: Vec<&'static str>,
    /// The composite state it stands in, and which region of it.
    inside: Option<(String, usize)>,
    attached_to: Option<String>,
}

struct Transition {
    from: String,
    to: String,
    label: Option<String>,
    uml: Value,
}

struct Note {
    on: String,
    lines: Vec<String>,
}

/// What the lines are in: the diagram, or a composite state's block and the region of it.
#[derive(Default)]
struct Block {
    holder: Option<String>,
    region: usize,
}

#[derive(Default)]
struct Left {
    direction: Option<String>,
    styles: usize,
    clicks: usize,
    accessible: Accessible,
    settings: bool,
}

#[derive(PartialEq)]
enum Front {
    Before,
    Inside,
    After,
}

/// `parseTransitionLabel` (`uml/state.ts`): `trigger [guard] / effect`.
pub(crate) fn transition_of(label: Option<&str>) -> Value {
    let uml = Fields::default().set("metaclass", "Transition");
    let Some(label) = label else {
        return uml.done();
    };
    let Some(found) = pattern!(
        r"^((?:[^[/<]|<br\s*\/>|<)*?)\s*(?:\[([^\]]*)\])?\s*(?:\/(.*))?$",
        "is"
    )
    .exec(trim(label)) else {
        return uml.set("trigger", trim(label)).done();
    };
    let part = |group: usize| found.get(group).map(trim).filter(|said| !said.is_empty());
    uml.maybe("trigger", part(1))
        .maybe("guard", part(2))
        .maybe("effect", part(3))
        .done()
}

/// The lines of a note, without its markup.
fn note_lines(said: &str) -> Vec<String> {
    plain(said)
        .split('\n')
        .map(|line| trim(line).to_owned())
        .collect()
}

struct Reader {
    states: IndexMap<String, State>,
    transitions: Vec<Transition>,
    /// How many regions each composite state has.
    regions: HashMap<String, usize>,
    blocks: Vec<Block>,
    /// The initial and final state of each region, made at its first `[*]`.
    pseudo: HashMap<(bool, Option<String>, usize), String>,
    /// The note whose lines come, until `end note`.
    in_note: Option<Note>,
    notes: Vec<Note>,
    made: usize,
    fills: Fills,
    left: Left,
    title: Option<String>,
    /// A composite state declared without its brace: the next line may open it.
    pending: Option<String>,
    in_description: bool,
}

impl Reader {
    /// The composite state and the region the lines are in.
    fn here(&self) -> Option<(String, usize)> {
        let block = self.blocks.last()?;
        Some((block.holder.clone()?, block.region))
    }

    fn state(&mut self, id: &str) -> &mut State {
        if !self.states.contains_key(id) {
            let state = State {
                name: id.to_owned(),
                description: None,
                uml: Some(json!({ "metaclass": "State" })),
                shape: None,
                late: Vec::new(),
                inside: self.here(),
                attached_to: None,
            };
            self.states.insert(id.to_owned(), state);
        }
        &mut self.states[id]
    }

    /// An id that no state has: `initial_1`, `note_2`.
    fn made(&mut self, word: &str) -> String {
        loop {
            self.made += 1;
            let id = format!("{word}_{}", self.made);
            if !self.states.contains_key(&id) {
                return id;
            }
        }
    }

    /// `end`: the state at an end of a transition; `[*]` the initial or the final one of the region.
    fn end(&mut self, said: &str, is_start: bool) -> String {
        if said != "[*]" {
            self.state(said);
            return said.to_owned();
        }
        let inside = self.here();
        let region = self.blocks.last().map_or(0, |block| block.region);
        let key = (
            is_start,
            inside.as_ref().map(|(holder, _)| holder.clone()),
            region,
        );
        if let Some(known) = self.pseudo.get(&key) {
            return known.clone();
        }
        let id = self.made(if is_start { "initial" } else { "final" });
        let uml = if is_start {
            json!({ "metaclass": "Pseudostate", "kind": "initial" })
        } else {
            json!({ "metaclass": "FinalState" })
        };
        let state = State {
            name: if is_start { "Initial" } else { "Final" }.to_owned(),
            description: None,
            shape: uml_shape(Some(&uml)),
            uml: Some(uml),
            late: Vec::new(),
            inside,
            attached_to: None,
        };
        self.states.insert(id.clone(), state);
        self.pseudo.insert(key, id.clone());
        id
    }

    fn describe(&mut self, id: &str, said: &str) {
        let said = plain(said);
        let said = trim(&said);
        let state = self.state(id);
        if said.is_empty() {
            return;
        }
        state.description = Some(match state.description.take() {
            Some(known) => format!("{known}\n{said}"),
            None => {
                state.late.push("description");
                said.to_owned()
            }
        });
    }

    fn styled(&mut self, said: &Properties) {
        self.left.styles += usize::from(said.says_more(&["fill"]));
    }

    fn open(&mut self, holder: String) -> Result<(), Stop> {
        self.blocks.push(Block {
            holder: Some(holder),
            region: 0,
        });
        no_deeper(self.blocks.len(), DEEPEST, "states")
    }

    /// `statement`: one after the header, trimmed, without its comment.
    fn statement(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        let pending = self.pending.take();
        if content == "{"
            && let Some(pending) = pending
        {
            self.open(pending)?;
            return Ok(());
        }
        if let Some(note) =
            pattern!(r"^note\s+(?:left|right)\s+of\s+(\S+)(?:\s*:(.*))?$").exec(content)
        {
            // On a state in this block, made if it is not yet.
            let on = note.or(1).to_owned();
            self.state(&on);
            match note.get(2) {
                None => {
                    self.in_note = Some(Note {
                        on,
                        lines: Vec::new(),
                    })
                }
                Some(said) => self.notes.push(Note {
                    on,
                    lines: note_lines(said),
                }),
            }
        } else if pattern!(r"^(hide|scale)\b").test(content) {
            // Lines of PlantUML's, for which Mermaid draws nothing.
        } else if pattern!(r"^click\s").test(content) {
            self.left.clicks += 1;
        } else if let Some(direction) = pattern!(r"^direction\s+(\w+)$").exec(content) {
            if let Some(way) = other_way(direction.or(1)) {
                self.left.direction = Some(way);
            }
        } else if let Some(defined) = pattern!(r"^classDef\s+([\w,-]+)\s+(.*)$").exec(content) {
            let said = Properties::read(defined.or(2));
            self.fills.define(defined.or(1), &said);
            self.styled(&said);
        } else if let Some(class) =
            pattern!(r"^class\s+([^\s]+(?:\s*,\s*[^\s,]+)*)\s+([\w-]+)$").exec(content)
        {
            for id in class.or(1).split(',') {
                self.fills.give(trim(id), class.or(2));
            }
        } else if let Some(style) = pattern!(r"^style\s+(\S+)\s+(.*)$").exec(content) {
            let said = Properties::read(style.or(2));
            if let Some(fill) = said.get("fill") {
                self.fills
                    .own
                    .insert(style.or(1).to_owned(), fill.to_owned());
            }
            self.styled(&said);
        } else if let Some(found) = pattern!(r"^acc(Title|Descr)\s*(\{)?").exec(content) {
            if found.or(1) == "Title" {
                self.left.accessible.title = true;
            } else {
                self.left.accessible.description = true;
            }
            self.in_description |= found.get(2).is_some() && !content.ends_with('}');
        } else if let Some(titled) = pattern!(r"^title\s+(.+)$").exec(content) {
            self.title = Some(trim(titled.or(1)).to_owned());
        } else if content == "}" {
            if self.blocks.len() == 1 {
                return Err(Stop::at("Unexpected }", line));
            }
            self.blocks.pop();
        } else if content == "--" || content == "||" {
            let Some(Block {
                holder: Some(holder),
                region,
            }) = self.blocks.last_mut()
            else {
                return Err(Stop::at(
                    "A region is split off inside a composite state only",
                    line,
                ));
            };
            *region += 1;
            self.regions.insert(holder.clone(), *region + 1);
        } else {
            return self.about_states(content, line);
        }
        Ok(())
    }

    fn about_states(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        let declared = pattern!(concat!(
            r#"^state\s+(?:"([^"]*)"\s+as\s+)?("#,
            id!(),
            r")\s*(?:<<\s*(\w+)\s*>>|\[\[\s*(\w+)\s*\]\])?\s*(?:(\{)|:\s*(.*))?$"
        ));
        let transition = pattern!(concat!(
            r"^(\[\*\]|",
            id!(),
            r")(?::::([\w-]+))?\s*-->\s*(\[\*\]|",
            id!(),
            r")(?::::([\w-]+))?(?:\s*:\s*(.*))?$"
        ));
        if let Some(found) = declared.exec(content) {
            let id = found.or(2);
            self.state(id);
            if let Some(name) = found.get(1).filter(|name| !trim(name).is_empty()) {
                let name = plain(name);
                if !trim(&name).is_empty() {
                    self.state(id).name = trim(&name).to_owned();
                }
            }
            let description = found.get(6);
            self.describe(id, description.unwrap_or(""));
            let kind = found.get(3).or(found.get(4)).map(str::to_lowercase);
            if let Some(kind) = kind
                .as_deref()
                .filter(|kind| matches!(*kind, "choice" | "fork" | "join"))
            {
                let uml = json!({ "metaclass": "Pseudostate", "kind": kind });
                let state = self.state(id);
                if state.shape.is_none() {
                    state.late.push("shape");
                }
                state.shape = uml_shape(Some(&uml));
                state.uml = Some(uml);
            }
            if found.get(5).is_some() {
                self.open(id.to_owned())?;
            } else if description.is_none() && kind.is_none() {
                self.pending = Some(id.to_owned());
            }
        } else if let Some(found) = transition.exec(content) {
            // A transition's label is one line: its trigger, guard and effect are each said on one.
            let label = found.get(5).map(|said| {
                let said = pattern!(r"\s*\n\s*").replace_all(&plain(said), |_| " ".to_owned());
                trim(&said).to_owned()
            });
            let label = label.filter(|label| !label.is_empty());
            for (end, class) in [(1, 2), (3, 4)] {
                if let Some(class) = found.get(class) {
                    self.fills.give(found.or(end), class);
                }
            }
            let uml = transition_of(label.as_deref());
            let transition = Transition {
                from: self.end(found.or(1), true),
                to: self.end(found.or(3), false),
                label,
                uml,
            };
            self.transitions.push(transition);
        } else if let Some(found) = pattern!(concat!("^(", id!(), r")\s*:\s*(.*)$")).exec(content) {
            self.describe(found.or(1), found.or(2));
        } else if let Some(found) =
            pattern!(concat!("^(", id!(), r")(?::::([\w-]+))?$")).exec(content)
        {
            self.state(found.or(1));
            if let Some(class) = found.get(2) {
                self.fills.give(found.or(1), class);
            }
        } else {
            return Err(Stop::at(
                format!("Cannot read this line of a state diagram: {content}"),
                line,
            ));
        }
        Ok(())
    }
}

/// `readMermaidState`.
pub(super) fn read(source: &str) -> Result<Made, Stop> {
    let (text, directives) = without_directives(source);
    let mut reader = Reader {
        states: IndexMap::new(),
        transitions: Vec::new(),
        regions: HashMap::new(),
        blocks: vec![Block::default()],
        pseudo: HashMap::new(),
        in_note: None,
        notes: Vec::new(),
        made: 0,
        fills: Fills::default(),
        left: Left::default(),
        title: None,
        pending: None,
        in_description: false,
    };
    let mut started = false;
    let mut front = Front::Before;
    for (index, raw) in text.split('\n').enumerate() {
        let line = index + 1;
        let content = trim(if reader.in_note.is_some() {
            raw
        } else {
            without_comment(raw, false)
        });
        if content.starts_with("```") {
            continue;
        }
        if !started && front != Front::After && content == "---" {
            front = if front == Front::Before {
                Front::Inside
            } else {
                Front::After
            };
            continue;
        }
        if front == Front::Inside {
            let said = pattern!(r"^title\s*:\s*(.*)$").exec(content);
            match said
                .map(|said| trim(said.or(1)))
                .filter(|said| !said.is_empty())
            {
                Some(said) => reader.title = Some(unquoted(said, '"').to_owned()),
                None => reader.left.settings |= !content.is_empty() && !content.starts_with('#'),
            }
            continue;
        }
        if content.is_empty() || content.starts_with("%%") {
            continue;
        }
        if reader.in_description {
            reader.in_description = !content.ends_with('}');
            continue;
        }
        if !started {
            if content != "stateDiagram" && content != "stateDiagram-v2" {
                return Err(Stop::at(
                    format!("Expected stateDiagram-v2, got: {content}"),
                    line,
                ));
            }
            started = true;
            continue;
        }
        if let Some(mut note) = reader.in_note.take() {
            if pattern!(r"^end\s+note$").test(content) {
                reader.notes.push(note);
            } else {
                note.lines.extend(note_lines(content));
                reader.in_note = Some(note);
            }
            continue;
        }
        // `;` ends a statement as a new line does; a statement of a line goes on to its end.
        let whole = pattern!(r"^(?:classDef|class|style|click|direction|accTitle|accDescr)\b")
            .test(content);
        for piece in if whole {
            vec![content]
        } else {
            statements(content)
        } {
            let said = trim(piece);
            if !said.is_empty() {
                reader.statement(said, line)?;
            }
        }
    }
    if !started {
        return Err(Stop::whole("Expected stateDiagram-v2"));
    }
    if let Some(Block {
        holder: Some(holder),
        ..
    }) = reader.blocks.last()
    {
        return Err(Stop::whole(format!(
            "The state {holder} is not closed with }}"
        )));
    }
    if reader.in_note.is_some() {
        return Err(Stop::whole("A note is not closed with \"end note\""));
    }

    // A note is a sticky note stuck on its state, in the state (and region) that state stands in.
    for note in std::mem::take(&mut reader.notes) {
        let mut lines = note.lines.into_iter().filter(|line| !line.is_empty());
        let Some(name) = lines.next() else {
            continue;
        };
        let rest: Vec<String> = lines.collect();
        let id = reader.made("note");
        let inside = reader.states[note.on.as_str()].inside.clone();
        let state = State {
            name,
            description: (!rest.is_empty()).then(|| rest.join("\n")),
            uml: None,
            shape: Some("stickyNote"),
            late: Vec::new(),
            inside,
            attached_to: Some(note.on),
        };
        reader.states.insert(id, state);
    }
    let Reader {
        states,
        transitions,
        regions,
        fills,
        left,
        title,
        ..
    } = reader;

    // Ids of ours: a state's id that is one keeps it, any other gets one made from it, none taken twice.
    let mut taken = Taken::default();
    states
        .keys()
        .filter(|id| is_element_id(id))
        .for_each(|id| taken.take(id));
    let ids: HashMap<&str, String> = states
        .keys()
        .map(|id| {
            (
                id.as_str(),
                if is_element_id(id) {
                    id.clone()
                } else {
                    taken.free(&id_from(id, "s_"), "_")
                },
            )
        })
        .collect();
    let id_of = |id: &str| ids.get(id).cloned().unwrap_or_else(|| id.to_owned());
    let elements: Vec<Value> = states
        .iter()
        .map(|(id, state)| {
            let is_state = state
                .uml
                .as_ref()
                .is_some_and(|uml| uml["metaclass"] == "State");
            let inside = state.inside.as_ref().map(|(holder, _)| id_of(holder));
            let attached = state.attached_to.as_deref().map(id_of);
            // A composite state split by `--` has regions; one that is not has one, which is no
            // frame. The reference asks by the id of ours, of which its count knows only those that
            // are the file's too.
            let region = state
                .inside
                .as_ref()
                .zip(inside.as_ref())
                .filter(|(_, holder)| regions.get(*holder).is_some_and(|count| *count > 1))
                .map(|((_, region), _)| format!("Region {}", region + 1));
            let description = |late: bool| {
                state
                    .description
                    .as_deref()
                    .filter(|_| state.late.contains(&"description") == late)
            };
            let shape = |late: bool| {
                state
                    .shape
                    .filter(|_| state.late.contains(&"shape") == late)
            };
            let mut fields = Fields::default()
                .set("id", id_of(id))
                .set("kind", "box")
                .set("name", state.name.as_str())
                .maybe("description", description(false))
                .maybe("shape", shape(false))
                .maybe("attachedTo", attached)
                .maybe("inside", inside)
                .maybe("uml", state.uml.clone());
            for key in &state.late {
                fields = fields.maybe(
                    key,
                    if *key == "shape" {
                        shape(true)
                    } else {
                        description(true)
                    },
                );
            }
            fields
                .maybe("fill", is_state.then(|| fills.of(id, true)).flatten())
                .maybe("region", region)
                .done()
        })
        .collect();
    let relationships: Vec<Value> = transitions
        .into_iter()
        .map(|one| {
            Fields::default()
                .set("from", id_of(&one.from))
                .set("to", id_of(&one.to))
                .maybe("label", one.label)
                .set("uml", one.uml)
                .done()
        })
        .collect();
    let diagram = Fields::default()
        .set("level", "context")
        .maybe("title", title)
        .set("elements", elements)
        .set("relationships", relationships)
        .set("notation", "umlState");
    let said = vec![
        left.direction.map(|way| format!("the direction \"{way}\"")),
        left_out(
            left.styles,
            "style of outlines or text",
            "styles of outlines or text",
        ),
        left_out(left.clicks, "click action", "click actions"),
        left.accessible.said(),
        left_out(directives, "setting of Mermaid's", "settings of Mermaid's"),
        left.settings
            .then(|| "the settings of its front matter".to_owned()),
    ];
    checked(diagram.done(), said)
}
