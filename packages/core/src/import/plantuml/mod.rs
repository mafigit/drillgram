//! PlantUML read for the import (`diagram/plantumlRead.ts`): each of its UML diagrams into one of
//! ours, what is left out said in words. PlantUML tells the kind of a diagram by what it says, not
//! by a keyword: each kind is tried in turn, a sequence, a class, a state, a description (use
//! cases, components, nodes), an activity and a timing diagram, and the first that reads every line
//! has it. A text no kind reads is refused with the error of the kind that read furthest.
//!
//! `lines` takes the comments, the preprocessor and what only says how a diagram looks; `parts`
//! holds the board a kind collects its boxes on, `links` a line between two of them, `notes` a note.

mod activity;
mod class;
mod description;
mod lines;
mod links;
mod notes;
mod parts;
mod sequence;
mod state;
mod timing;

use serde_json::Value;

use super::pattern::pattern;
use super::validate;
use super::{Read, Stop};
use lines::{Source, Tally};
use parts::plain_text;

/// How deep blocks may stand in one another: beyond it the reference's own recursion ends.
const DEEPEST: usize = 1000;

/// Why a reader of one kind stops.
enum Halt {
    /// `DiagramFormatError`.
    Refused { words: String, line: usize },
    /// `UnreadLine`: a line this kind of diagram has not, kept as it was read, so that a tie of
    /// kinds can be said without naming one.
    Unread {
        what: &'static str,
        said: String,
        line: usize,
    },
    /// What the core does not follow: the text is not read at all.
    Left(String),
}

impl Halt {
    fn at(words: impl Into<String>, line: usize) -> Halt {
        Halt::Refused {
            words: words.into(),
            line,
        }
    }

    /// `cannotRead`.
    fn unread(what: &'static str, line: &lines::Line) -> Halt {
        Halt::Unread {
            what,
            said: line.text.clone(),
            line: line.line,
        }
    }

    fn line(&self) -> usize {
        match self {
            Halt::Refused { line, .. } | Halt::Unread { line, .. } => *line,
            Halt::Left(_) => 0,
        }
    }
}

impl From<Halt> for Stop {
    fn from(halt: Halt) -> Stop {
        match halt {
            Halt::Refused { words, line } => Stop::at(words, line),
            Halt::Unread { what, said, line } => {
                let article = if what.starts_with(['a', 'e', 'i', 'o', 'u']) {
                    "an"
                } else {
                    "a"
                };
                Stop::at(
                    format!("Cannot read this line of {article} {what}: {said}"),
                    line,
                )
            }
            Halt::Left(why) => Stop::Unported(why),
        }
    }
}

/// No block deeper than the core follows.
fn no_deeper(depth: usize) -> Result<(), Halt> {
    if depth > DEEPEST {
        return Err(Halt::Left("blocks too deep in one another".into()));
    }
    Ok(())
}

/// A diagram of a kind and what its reader left out.
type Made = (Value, Tally);

/// A reader of one kind of diagram.
type Reader = fn(&Source) -> Result<Made, Halt>;

/// The kinds, in the order PlantUML tries them.
const READERS: [Reader; 6] = [
    sequence::read,
    class::read,
    state::read,
    description::read,
    activity::read,
    timing::read,
];

/// `readPlantUml`.
pub(super) fn read(text: &str) -> Result<Read, Stop> {
    let source = lines::read(text)?;
    if source.lines.is_empty() {
        return Err(Stop::at(
            "This PlantUML diagram has nothing in it to read",
            source.start,
        ));
    }
    let old = |line: &&lines::Line| pattern!(r"\(\*(top)?\)").test(&line.text);
    if let Some(old) = source.lines.iter().find(old) {
        return Err(Stop::at(
            "PlantUML's old activity syntax ((*) and -->) is not read: write the activity in its new syntax (start, :action;, stop)",
            old.line,
        ));
    }
    let mut furthest: Option<Halt> = None;
    let mut tied = false;
    for reader in READERS {
        match reader(&source) {
            Ok((diagram, left)) => return finished(source, diagram, left),
            Err(halt @ Halt::Left(_)) => return Err(halt.into()),
            Err(halt) => match &furthest {
                Some(known) if halt.line() <= known.line() => {
                    tied |= halt.line() == known.line()
                        && matches!((&halt, known), (Halt::Unread { .. }, Halt::Unread { .. }));
                }
                _ => {
                    furthest = Some(halt);
                    tied = false;
                }
            },
        }
    }
    let Some(furthest) = furthest else {
        return Err(Stop::Unported("a text no reader is there for".into()));
    };
    // A file with a part of the standard library: the first of its macros a reader stopped at or before.
    if source.library
        && let Some(call) = source.lines.iter().find(|line| {
            line.line <= furthest.line() && pattern!(r"^[A-Za-z_]\w*\s*\(.*\)$").test(&line.text)
        })
    {
        return Err(Stop::at(
            format!(
                "PlantUML's standard library macros (Archimate, AWS, …) are not read: {}",
                call.text
            ),
            call.line,
        ));
    }
    match furthest {
        // Kinds that all stopped on one line: none is the kind of the diagram more than another.
        Halt::Unread { said, line, .. } if tied => Err(Stop::at(
            format!("Cannot read this line of a PlantUML diagram: {said}"),
            line,
        )),
        furthest => Err(furthest.into()),
    }
}

/// The diagram of the kind that read every line, its texts plain, with the title of the file.
fn finished(source: Source, mut diagram: Value, mut left: Tally) -> Result<Read, Stop> {
    plain_diagram(&mut diagram);
    if let (Some(title), Some(fields)) = (source.title, diagram.as_object_mut()) {
        fields.insert("title".into(), title.into());
    }
    if let Some(problem) = validate::problem(&diagram) {
        return Err(Stop::whole(format!(
            "The PlantUML reader made a diagram that is not valid: {problem}"
        )));
    }
    left.add(source.left);
    Ok(Read {
        diagram,
        left: left.words(),
        from: "PlantUML",
    })
}

/// A text of a diagram as it reads; one that would be empty without its markup stays as written.
fn plain(of: &mut Value, key: &str, lines: bool) {
    if let Some(Value::String(said)) = of.get_mut(key) {
        let plain = plain_text(said, lines);
        if !plain.is_empty() {
            *said = plain;
        }
    }
}

fn each(of: &mut Value, key: &str, what: impl FnMut(&mut Value)) {
    let items = of.get_mut(key).and_then(Value::as_array_mut);
    items.into_iter().flatten().for_each(what);
}

/// `plainDiagram`.
fn plain_diagram(diagram: &mut Value) {
    fn fragment(one: &mut Value) {
        plain(one, "text", true);
        each(one, "operands", |operand| {
            plain(operand, "guard", false);
            each(operand, "fragments", fragment);
        });
    }
    each(diagram, "elements", |element| {
        plain(element, "name", false);
        plain(element, "description", true);
    });
    each(diagram, "relationships", |relationship| {
        plain(relationship, "label", false);
        if let Some(uml) = relationship.get_mut("uml") {
            plain(uml, "guard", false);
        }
    });
    each(diagram, "frames", |frame| plain(frame, "name", false));
    if let Some(interaction) = diagram.get_mut("interaction") {
        each(interaction, "fragments", fragment);
        each(interaction, "stateChanges", |change| {
            plain(change, "state", false);
        });
        each(interaction, "timeConstraints", |constraint| {
            plain(constraint, "text", true);
        });
    }
}
