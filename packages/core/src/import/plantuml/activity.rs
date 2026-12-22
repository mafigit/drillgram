//! An activity diagram of PlantUML's in its new syntax (`uml/plantumlReadActivity.ts`), as a UML
//! activity, or an interaction overview when its steps are interactions: steps, decisions and
//! merges, loops, forks and joins, the labels, guards and styles of flows, labels and gotos, lanes
//! and partitions as frames, notes stuck on the step before them.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{Value, json};

use super::lines::{Line, Source, bare, breaks};
use super::notes::read_note;
use super::parts::{Board, NoteOf, fill_of, link_style_of};
use super::{Halt, Made, no_deeper};
use crate::boxes::LINE_COLOURS;
use crate::import::Fields;
use crate::import::colours::{nearest_fill_colour, nearest_line_colour};
use crate::import::pattern::{Found, pattern};
use crate::js::{lower, trim};
use crate::uml_data::{tidy_uml_connection, tidy_uml_element};

const WHAT: &str = "activity diagram";

/// How many flows may be begun twice (`split again`, `(A)`), and how many drawn: each `split again`
/// may double those before it, until the reference's memory ends.
const MOST_FLOWS: usize = 200_000;

/// `Tail`: a flow that has begun and goes to the next node, with what its arrow says.
#[derive(Clone, Default)]
struct Tail {
    from: usize,
    /// A label set here: where the flow goes on from it is where a goto to it goes.
    mark: Option<Rc<str>>,
    guard: Option<Rc<str>>,
    label: Option<Rc<str>>,
    object: bool,
    colour: Option<&'static str>,
    line: Option<&'static str>,
}

impl Tail {
    fn of(from: usize, guard: Option<&str>) -> Tail {
        Tail {
            from,
            guard: guard.map(Rc::from),
            ..Tail::default()
        }
    }
}

/// An open block, by what it is.
enum Block {
    If {
        decision: usize,
        branches: Vec<Tail>,
        otherwise: bool,
    },
    Switch {
        decision: usize,
        branches: Vec<Tail>,
        started: bool,
    },
    /// A loop: back to its decision (`while`) or to the merge it starts at (`repeat`).
    Loop {
        repeat: bool,
        to: usize,
        backward: Option<usize>,
        breaks: Vec<Tail>,
    },
    Fork {
        fork: usize,
        branches: Vec<Tail>,
    },
    Split {
        entry: Vec<Tail>,
        branches: Vec<Tail>,
    },
    Partition,
    Group,
}

impl Block {
    /// Its word, and what closes it (`CLOSER`).
    fn words(&self) -> (&'static str, &'static str) {
        match self {
            Block::If { .. } => ("if", "endif"),
            Block::Switch { .. } => ("switch", "endswitch"),
            Block::Loop { repeat: false, .. } => ("while", "endwhile"),
            Block::Loop { repeat: true, .. } => ("repeat", "repeat while"),
            Block::Fork { .. } => ("fork", "end fork"),
            Block::Split { .. } => ("split", "end split"),
            Block::Partition => ("partition", "}"),
            Block::Group => ("group", "end group"),
        }
    }
}

struct Opened {
    block: Block,
    line: usize,
    /// The partition the lines in it stand in.
    frame: Option<usize>,
}

struct Frame {
    id: String,
    name: String,
    colour: Option<&'static str>,
    parent: Option<usize>,
    members: Vec<Value>,
}

struct Goto {
    name: Rc<str>,
    from: Vec<Tail>,
    line: usize,
}

/// `guardOf`: a branch's text in parentheses, read as its guard: `(yes)`, `([paid])`.
fn guard_of(said: Option<&str>) -> Option<&str> {
    let said = trim(said?);
    let said = pattern!(r"^\[(.*)\]$")
        .exec(said)
        .map_or(said, |found| found.or(1));
    Some(trim(said)).filter(|said| !said.is_empty())
}

/// `frameColour`: the colour of a lane or a partition: its background as PlantUML draws it, a pale
/// one by the paper it is nearest to.
fn frame_colour(said: Option<&str>) -> Option<&'static str> {
    let said = said?;
    let value = said.strip_prefix('#').unwrap_or(said);
    nearest_line_colour(value)
        .or_else(|| nearest_fill_colour(value).filter(|fill| LINE_COLOURS.contains(fill)))
}

/// A decision's text, or what one without is called.
fn asked(said: &str) -> &str {
    match trim(said) {
        "" => "Decision",
        said => said,
    }
}

/// Whether a line starts a statement, not more of a step's text (`STATEMENT`).
fn is_statement(text: &str) -> bool {
    pattern!(
        r"^(?:[:#|}(*-]|(?:start|stop|end|kill|detach|if|else|elseif|endif|while|endwhile|repeat|backward|fork|split|switch|case|endswitch|break|partition|group|package|rectangle|card|note|floating|label|goto)\b)",
        "i"
    )
    .test(text)
}

struct Reader<'s> {
    /// What a node knows on the way is the frame it stands in.
    board: Board<Option<usize>>,
    lines: &'s [Line],
    frames: Vec<Frame>,
    lanes: HashMap<String, usize>,
    open: Vec<Opened>,
    connectors: HashMap<String, Vec<Tail>>,
    tails: Vec<Tail>,
    lane: Option<usize>,
    /// The last step, which a note is stuck on.
    last: Option<usize>,
    interactions: usize,
    /// The line of the last arrow, which a label of it is counted at.
    arrow_line: usize,
    /// The nodes the flow goes on to from each label.
    labelled: HashMap<Rc<str>, Vec<usize>>,
    /// The labels set so far: a goto jumps only back to one of them.
    labels: HashSet<Rc<str>>,
    gotos: Vec<Goto>,
    /// How many flows were begun twice.
    copied: usize,
}

fn too_many() -> Halt {
    Halt::Left("more flows than the core follows".into())
}

impl Reader<'_> {
    fn frame_here(&self) -> Option<usize> {
        self.open.last().and_then(|open| open.frame).or(self.lane)
    }

    fn open(&mut self, block: Block, line: &Line) {
        let frame = self.open.last().and_then(|open| open.frame);
        self.open.push(Opened {
            block,
            line: line.line,
            frame,
        });
    }

    fn copies(&mut self, tails: &[Tail]) -> Result<Vec<Tail>, Halt> {
        self.copied += tails.len();
        if self.copied > MOST_FLOWS {
            return Err(too_many());
        }
        Ok(tails.to_vec())
    }

    /// `flowTo`: flows from each tail to a node.
    fn flow_to(&mut self, to: usize, from: &[Tail]) -> Result<(), Halt> {
        for tail in from {
            if let Some(mark) = &tail.mark {
                let targets = self.labelled.entry(mark.clone()).or_default();
                if !targets.contains(&to) {
                    targets.push(to);
                }
                continue;
            }
            let metaclass = if tail.object {
                "ObjectFlow"
            } else {
                "ControlFlow"
            };
            let uml = Fields::default()
                .set("metaclass", metaclass)
                .maybe("guard", tail.guard.as_deref())
                .done();
            let made = Fields::default()
                .set("from", self.board.id(tail.from))
                .set("to", self.board.id(to))
                .maybe("label", tail.label.as_deref())
                .maybe("colour", tail.colour)
                .maybe("line", tail.line)
                .maybe("uml", tidy_uml_connection(Some(&uml)));
            self.board.relationships.push(made.0);
        }
        if self.board.relationships.len() > MOST_FLOWS {
            return Err(too_many());
        }
        Ok(())
    }

    /// `node`: a new node, in the lane or partition it stands in, that no flow goes to.
    fn apart(&mut self, name: &str, uml: Value, line: usize) -> usize {
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", name)
            .set("uml", uml);
        let at = self.board.add(name, &[], &[], fields, line);
        self.board.elements[at].own = self.frame_here();
        self.last = Some(at);
        at
    }

    /// `node`: a new node the flow goes to, and goes on from.
    fn node(&mut self, name: &str, metaclass: &str, line: usize) -> Result<usize, Halt> {
        let at = self.apart(name, json!({ "metaclass": metaclass }), line);
        self.join(at)?;
        Ok(at)
    }

    fn join(&mut self, at: usize) -> Result<(), Halt> {
        let tails = std::mem::replace(&mut self.tails, vec![Tail::of(at, None)]);
        self.flow_to(at, &tails)
    }

    /// `meet`: the tails of every branch, met again where there are two or more.
    fn meet(
        &mut self,
        all: Vec<Tail>,
        name: &str,
        metaclass: &str,
        line: usize,
    ) -> Result<(), Halt> {
        let flows = all.iter().filter(|tail| tail.mark.is_none()).count();
        self.tails = all;
        if flows >= 2 {
            self.node(name, metaclass, line)?;
        }
        Ok(())
    }

    /// Where the text of a step ends on a line: at its `;`, or at a sign of a shape where the next
    /// line starts a statement; how much of the line it is, the sign and the stereotype.
    fn end_of<'t>(&self, said: &'t str, at: usize) -> Option<Found<'t>> {
        let found = pattern!(r"([;|<>/\\\]}])\s*(?:<<\s*([^>]*?)\s*>>)?\s*$").exec(said)?;
        let ends = found.or(1) == ";"
            || self
                .lines
                .get(at + 1)
                .is_none_or(|line| is_statement(&line.text));
        ends.then_some(found)
    }

    /// `step`: `:text;` over one line or several; its node, which no flow goes to yet, and the
    /// index of the line after it.
    fn step(&mut self, at: usize, start: &str) -> Result<(usize, usize), Halt> {
        let lines = self.lines;
        let line = &lines[at];
        let colour = pattern!(r"^(#[^:]*):").exec(start);
        let mut text = &start[colour.as_ref().map_or(1, |found| found.end())..];
        let mut parts = Vec::new();
        let mut next = at;
        let end = loop {
            if let Some(end) = self.end_of(text, next) {
                break end;
            }
            parts.push(text);
            next += 1;
            text = match lines.get(next) {
                Some(line) => &line.text,
                None => return Err(Halt::at("This step is not closed with ;", line.line)),
            };
        };
        parts.push(&text[..end.start()]);
        if end.or(1) != ";" {
            self.board
                .left
                .count("shape of a step", "shapes of steps", line.line);
        }
        let said = breaks(&parts.join("\n"), "\n");
        let said: Vec<&str> = said
            .split('\n')
            .map(trim)
            .filter(|part| !part.is_empty())
            .collect();
        let Some(first) = said.first() else {
            return Err(Halt::unread(WHAT, line));
        };
        let stereotype = end.get(2).map(trim);
        let mut metaclass = match stereotype.map(lower).as_deref() {
            Some("procedure") => "CallBehaviorAction",
            Some("object") => "ObjectNode",
            _ => "Action",
        };
        let mut name = said.join(" ");
        let mut description = None;
        if metaclass == "Action"
            && let Some(interaction) = pattern!(r"^(ref|sd)\s+(.+)$").exec(first)
        {
            self.interactions += 1;
            metaclass = if interaction.or(1) == "ref" {
                "InteractionUse"
            } else {
                "Interaction"
            };
            name = trim(interaction.or(2)).to_owned();
            description = (said.len() > 1).then(|| said[1..].join("\n"));
        }
        let stereotypes = stereotype
            .filter(|said| metaclass == "Action" && !said.is_empty())
            .map(|said| vec![said]);
        let uml = Fields::default()
            .set("metaclass", metaclass)
            .maybe("stereotypes", stereotypes);
        let made = self.apart(&name, uml.done(), line.line);
        let element = &mut self.board.elements[made];
        if let Some(description) = description {
            element.set("description", description);
        }
        let (fill, styled) = fill_of(colour.as_ref().map(|found| found.or(1)));
        if let Some(fill) = fill {
            element.set("fill", fill);
        }
        if styled {
            self.board.left.count(
                "box outline or text style",
                "box outline and text styles",
                line.line,
            );
        }
        Ok((made, next + 1))
    }

    /// A step the flow goes to; the index of the line after it.
    fn joined_step(&mut self, at: usize, start: &str) -> Result<usize, Halt> {
        let (made, next) = self.step(at, start)?;
        self.join(made)?;
        Ok(next)
    }

    /// Reads the thing that starts at a line; the index of the line after it.
    fn read(&mut self, at: usize) -> Result<usize, Halt> {
        let lines = self.lines;
        if let Some((note, next)) = read_note(lines, at)? {
            let on = self.last.filter(|_| !note.floating);
            let of = NoteOf {
                colour: note.colour.as_deref(),
                attached_to: on.map(|at| self.board.id(at)),
                ..NoteOf::default()
            };
            self.board.note(&note.text, note.line, of);
            return Ok(next);
        }
        let line = &lines[at];
        let text = line.text.as_str();
        if pattern!(r"^(#[^:]*)?:").test(text) {
            return self.joined_step(at, text);
        }
        if let Some(repeat) = pattern!(r"^repeat\s*(:.*)?$", "i").exec(text) {
            let to = self.node("Merge", "MergeNode", line.line)?;
            let block = Block::Loop {
                repeat: true,
                to,
                backward: None,
                breaks: Vec::new(),
            };
            self.open(block, line);
            return match repeat.get(1) {
                Some(start) => self.joined_step(at, start),
                None => Ok(at + 1),
            };
        }
        if let Some(back) = pattern!(r"^backward\s*(:.*)$", "i").exec(text) {
            if !matches!(self.block(), Some(Block::Loop { .. })) {
                return Err(Halt::unread(WHAT, line));
            }
            let kept = self.last;
            let (made, next) = self.step(at, back.or(1))?;
            self.last = kept;
            if let Some(Block::Loop { backward, .. }) = self.block() {
                *backward = Some(made);
            }
            return Ok(next);
        }
        let known = self.simple(text, line)?
            || self.jump(text, line)
            || self.arrow(text, line)
            || self.branch(text, line)?
            || self.choice(text, line)?
            || self.loops(text, line)?
            || self.forks(text, line)?
            || self.frames(text, line)?;
        if known {
            Ok(at + 1)
        } else {
            Err(Halt::unread(WHAT, line))
        }
    }

    fn block(&mut self) -> Option<&mut Block> {
        self.open.last_mut().map(|open| &mut open.block)
    }

    /// The start and the ends, an action of a list.
    fn simple(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        if pattern!(r"^start;?$", "i").test(text) {
            self.tails.clear();
            self.node("Start", "InitialNode", line.line)?;
            return Ok(true);
        }
        if let Some(word) = pattern!(r"^(stop|end|kill);?$", "i").exec(text) {
            let (name, metaclass) = match word.or(1).to_ascii_lowercase().as_str() {
                "stop" => ("Stop", "ActivityFinalNode"),
                "end" => ("End", "FlowFinalNode"),
                _ => ("Kill", "FlowFinalNode"),
            };
            self.node(name, metaclass, line.line)?;
            self.tails.clear();
            return Ok(true);
        }
        if pattern!(r"^detach;?$", "i").test(text) {
            self.board.left.count("detach", "detaches", line.line);
            self.tails.clear();
            return Ok(true);
        }
        let Some(listed) = pattern!(r"^(?:-|(\*+))\s*(.*?)\s*$").exec(text) else {
            return Ok(false);
        };
        if listed.or(2).is_empty() || pattern!(r"^-+(?:\[[^\]]*\])?-*>").test(text) {
            return Ok(false);
        }
        if listed.or(1).len() > 1 {
            self.board.left.count(
                "level of an action in a list",
                "levels of actions in a list",
                line.line,
            );
        }
        self.node(listed.or(2), "Action", line.line)?;
        Ok(true)
    }

    /// `label` and `goto`.
    fn jump(&mut self, text: &str, line: &Line) -> bool {
        if let Some(marked) = pattern!(r"^label\s+(\S.*?)\s*;?$", "i").exec(text) {
            let mark: Rc<str> = marked.or(1).into();
            self.labels.insert(mark.clone());
            self.tails.push(Tail {
                mark: Some(mark),
                ..Tail::default()
            });
            return true;
        }
        let Some(jump) = pattern!(r"^goto\s+(\S.*?)\s*;?$", "i").exec(text) else {
            return false;
        };
        // PlantUML jumps only back to a label set above; a goto to any other draws nothing, the
        // flow going on to the next line.
        if let Some(name) = self.labels.get(jump.or(1)) {
            self.gotos.push(Goto {
                name: name.clone(),
                from: std::mem::take(&mut self.tails),
                line: line.line,
            });
        } else {
            self.board.left.count(
                "goto to no label above it, drawn as PlantUML draws it: the flow goes on",
                "gotos to no label above them, drawn as PlantUML draws them: the flow goes on",
                line.line,
            );
        }
        true
    }

    /// What an arrow says of the flows that go on.
    fn arrow(&mut self, text: &str, line: &Line) -> bool {
        let Some(arrow) = pattern!(r"^-+(?:\[([^\]]*)\])?-*>\s*(.*?)\s*;?$").exec(text) else {
            return false;
        };
        let style = link_style_of(arrow.or(1));
        let dashed = pattern!(r"(^|,)\s*dashed\s*(,|$)", "i").test(arrow.or(1));
        if style.hidden {
            self.board
                .left
                .count("hidden arrow", "hidden arrows", line.line);
            self.tails.clear();
            return true;
        }
        if style.bold {
            self.board
                .left
                .count("bold arrow", "bold arrows", line.line);
        }
        let said = pattern!(r"^\[([^\]]*)\]\s*(.*)$").exec(arrow.or(2));
        let guard = said.as_ref().and_then(|said| guard_of(said.get(1)));
        let label = trim(said.as_ref().map_or(arrow.or(2), |said| said.or(2)));
        self.arrow_line = line.line;
        let guard: Option<Rc<str>> = guard.map(Rc::from);
        let label: Option<Rc<str>> = (!label.is_empty()).then(|| label.into());
        for tail in &mut self.tails {
            tail.guard = guard.clone().or(tail.guard.take());
            tail.label = label.clone().or(tail.label.take());
            tail.object |= dashed;
            tail.colour = style.colour.or(tail.colour);
            tail.line = style.line.filter(|_| !dashed).or(tail.line);
        }
        true
    }

    /// `if`, `elseif`, `else` and `endif`.
    fn branch(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        if let Some(asks) = pattern!(
            r"^if\s*\((.*?)\)\s*(?:(?:is|equals)\s*\((.*?)\)\s*)?then\s*(?:\((.*)\))?$",
            "i"
        )
        .exec(text)
        {
            let decision = self.node(asked(asks.or(1)), "DecisionNode", line.line)?;
            self.tails = vec![Tail::of(decision, guard_of(asks.get(3).or(asks.get(2))))];
            let block = Block::If {
                decision,
                branches: Vec::new(),
                otherwise: false,
            };
            self.open(block, line);
            return Ok(true);
        }
        // `(no) elseif (flour?) then (yes)`: the text before it is the guard of the way to the next decision.
        let elseif = pattern!(
            r"^(?:\((.*?)\)\s*)?else\s*if\s*\((.*?)\)\s*(?:(?:is|equals)\s*\((.*?)\)\s*)?(?:then\s*(?:\((.*)\))?)?$",
            "i"
        )
        .exec(text);
        let otherwise = pattern!(r"^else\s*(?:\((.*)\))?$", "i").exec(text);
        if elseif.is_none() && otherwise.is_none() {
            if !pattern!(r"^end\s*if$", "i").test(text) {
                return Ok(false);
            }
            if !matches!(self.block(), Some(Block::If { .. })) {
                return Err(refuse());
            }
            if let Some(Opened {
                block:
                    Block::If {
                        decision,
                        mut branches,
                        otherwise,
                    },
                ..
            }) = self.open.pop()
            {
                branches.append(&mut self.tails);
                if !otherwise {
                    branches.push(Tail::of(decision, None));
                }
                self.meet(branches, "Merge", "MergeNode", line.line)?;
            }
            return Ok(true);
        }
        let mut tails = std::mem::take(&mut self.tails);
        let Some(Block::If {
            decision,
            branches,
            otherwise: closed @ false,
        }) = self.block()
        else {
            return Err(refuse());
        };
        branches.append(&mut tails);
        let from = *decision;
        let Some(elseif) = elseif else {
            *closed = true;
            let guard = otherwise.as_ref().and_then(|found| guard_of(found.get(1)));
            self.tails = vec![Tail::of(from, guard)];
            return Ok(true);
        };
        self.tails = vec![Tail::of(from, guard_of(elseif.get(1)))];
        let made = self.node(asked(elseif.or(2)), "DecisionNode", line.line)?;
        if let Some(Block::If { decision, .. }) = self.block() {
            *decision = made;
        }
        self.tails = vec![Tail::of(made, guard_of(elseif.get(4).or(elseif.get(3))))];
        Ok(true)
    }

    /// `switch`, `case` and `endswitch`.
    fn choice(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        if let Some(choice) = pattern!(r"^switch\s*\((.*)\)$", "i").exec(text) {
            let decision = self.node(asked(choice.or(1)), "DecisionNode", line.line)?;
            self.tails.clear();
            let block = Block::Switch {
                decision,
                branches: Vec::new(),
                started: false,
            };
            self.open(block, line);
            return Ok(true);
        }
        let case = pattern!(r"^case\s*\((.*)\)$", "i").exec(text);
        if case.is_none() && !pattern!(r"^end\s*switch$", "i").test(text) {
            return Ok(false);
        }
        let mut tails = std::mem::take(&mut self.tails);
        let Some(Block::Switch {
            decision,
            branches,
            started,
        }) = self.block()
        else {
            return Err(Halt::unread(WHAT, line));
        };
        if let Some(case) = case {
            if *started {
                branches.append(&mut tails);
            }
            *started = true;
            let from = *decision;
            self.tails = vec![Tail::of(from, guard_of(case.get(1)))];
        } else {
            branches.append(&mut tails);
            let all = std::mem::take(branches);
            self.open.pop();
            self.meet(all, "Merge", "MergeNode", line.line)?;
        }
        Ok(true)
    }

    /// `while` and `endwhile`, `repeat while`, `break`.
    fn loops(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        if let Some(asks) = pattern!(r"^while\s*\((.*?)\)\s*(?:is\s*\((.*)\))?$", "i").exec(text) {
            let to = self.node(asked(asks.or(1)), "DecisionNode", line.line)?;
            self.tails = vec![Tail::of(to, guard_of(asks.get(2)))];
            let block = Block::Loop {
                repeat: false,
                to,
                backward: None,
                breaks: Vec::new(),
            };
            self.open(block, line);
            return Ok(true);
        }
        if pattern!(r"^break$", "i").test(text) {
            let mut tails = std::mem::take(&mut self.tails);
            let around = self
                .open
                .iter_mut()
                .rev()
                .find_map(|open| match &mut open.block {
                    Block::Loop { breaks, .. } => Some(breaks),
                    _ => None,
                });
            around.ok_or_else(refuse)?.append(&mut tails);
            return Ok(true);
        }
        let ended = pattern!(r"^end\s*while\s*(?:\((.*)\))?$", "i").exec(text);
        let until = pattern!(
            r"^repeat\s*while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*(?:not\s*\((.*)\))?$",
            "i"
        )
        .exec(text);
        if ended.is_none() && until.is_none() {
            return Ok(false);
        }
        let (to, backward, breaks) = match self.block() {
            Some(Block::Loop {
                repeat,
                to,
                backward,
                breaks,
            }) if *repeat == until.is_some() => (*to, *backward, std::mem::take(breaks)),
            _ => return Err(refuse()),
        };
        self.open.pop();
        // A `repeat` asks where it ends whether to go on; a `while` where it starts.
        let (decision, out) = if let Some(until) = until {
            let made = self.node(asked(until.or(1)), "DecisionNode", line.line)?;
            self.tails = vec![Tail::of(made, guard_of(until.get(2)))];
            (made, guard_of(until.get(3)).map(str::to_owned))
        } else {
            let out = ended.as_ref().and_then(|ended| guard_of(ended.get(1)));
            (to, out.map(str::to_owned))
        };
        let back = std::mem::take(&mut self.tails);
        // A backward step stands on the way back.
        if let Some(backward) = backward {
            self.flow_to(backward, &back)?;
            self.flow_to(to, &[Tail::of(backward, None)])?;
        } else {
            self.flow_to(to, &back)?;
        }
        self.tails = vec![Tail::of(decision, out.as_deref())];
        self.tails.extend(breaks);
        Ok(true)
    }

    /// `fork` and `split`, each with its `again` and its end.
    fn forks(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        if pattern!(r"^fork$", "i").test(text) {
            let fork = self.node("Fork", "ForkNode", line.line)?;
            let branches = Vec::new();
            self.open(Block::Fork { fork, branches }, line);
        } else if pattern!(r"^fork\s+again$", "i").test(text) {
            let mut tails = std::mem::take(&mut self.tails);
            let Some(Block::Fork { fork, branches }) = self.block() else {
                return Err(refuse());
            };
            branches.append(&mut tails);
            let from = *fork;
            self.tails = vec![Tail::of(from, None)];
        } else if let Some(end) = pattern!(r"^end\s*(fork|merge)\s*(\{.*\})?$", "i").exec(text) {
            let Some(Block::Fork { branches, .. }) = self.block() else {
                return Err(refuse());
            };
            let mut all = std::mem::take(branches);
            all.append(&mut self.tails);
            self.open.pop();
            if end.get(2).is_some() {
                self.board.left.count(
                    "specification of a join",
                    "specifications of joins",
                    line.line,
                );
            }
            let (name, metaclass) = if end.or(1).eq_ignore_ascii_case("merge") {
                ("Merge", "MergeNode")
            } else {
                ("Join", "JoinNode")
            };
            self.meet(all, name, metaclass, line.line)?;
        } else if pattern!(r"^split$", "i").test(text) {
            let tails = std::mem::take(&mut self.tails);
            self.tails = self.copies(&tails)?;
            let block = Block::Split {
                entry: tails,
                branches: Vec::new(),
            };
            self.open(block, line);
        } else if pattern!(r"^split\s+again$", "i").test(text) {
            let mut tails = std::mem::take(&mut self.tails);
            let Some(Block::Split { entry, branches }) = self.block() else {
                return Err(refuse());
            };
            branches.append(&mut tails);
            let entry = entry.clone();
            self.tails = self.copies(&entry)?;
        } else if pattern!(r"^end\s*split$", "i").test(text) {
            let Some(Block::Split { branches, .. }) = self.block() else {
                return Err(refuse());
            };
            let mut all = std::mem::take(branches);
            all.append(&mut self.tails);
            self.tails = all;
            self.open.pop();
        } else {
            return Ok(false);
        }
        Ok(true)
    }

    /// Lanes, partitions and groups, and a connector.
    fn frames(&mut self, text: &str, line: &Line) -> Result<bool, Halt> {
        // A lane by its name, or by an alias with its name after it: `|#palegreen|b| Baker`, then `|b|`.
        if let Some(lane) = pattern!(r"^\|(?:(#[^|]*)\|)?([^|]+)\|\s*(.*)$").exec(text) {
            let key = trim(lane.or(2));
            let known = self.lanes.get(key).copied();
            self.lane = Some(known.unwrap_or_else(|| {
                let name = match trim(lane.or(3)) {
                    "" => key,
                    name => name,
                };
                let made = self.frame(name, frame_colour(lane.get(1)), None);
                self.lanes.insert(key.to_owned(), made);
                made
            }));
            return Ok(true);
        }
        if let Some(partition) = pattern!(
            r#"^partition\s+(#\S+\s+)?("[^"]+"|[^{#]+?)\s*(#\S+)?\s*\{$"#,
            "i"
        )
        .exec(text)
        {
            let name = trim(bare(partition.or(2)));
            let colour = frame_colour(partition.get(1).or(partition.get(3)).map(trim));
            let frame = self.frame(name, colour, self.frame_here());
            self.open(Block::Partition, line);
            if let Some(open) = self.open.last_mut() {
                open.frame = Some(frame);
            }
            return Ok(true);
        }
        if pattern!(r"^(group|package|rectangle|card)\b.*?\{?$", "i").test(text)
            && !pattern!(r"^(group|package|rectangle|card)\s*$", "i").test(text)
        {
            self.board.left.count("group", "groups", line.line);
            self.open(Block::Group, line);
            return Ok(true);
        }
        if text == "}" || pattern!(r"^end\s*group$", "i").test(text) {
            if !matches!(self.block(), Some(Block::Partition | Block::Group)) {
                return Err(Halt::unread(WHAT, line));
            }
            self.open.pop();
            return Ok(true);
        }
        let Some(connector) = pattern!(r"^\(([^()]+)\)$").exec(text) else {
            return Ok(false);
        };
        self.board.left.count(
            "connector, drawn as the flow it stands for",
            "connectors, drawn as the flow they stand for",
            line.line,
        );
        let known = self
            .connectors
            .entry(trim(connector.or(1)).to_owned())
            .or_default();
        if self.tails.is_empty() {
            let known = known.clone();
            self.tails = self.copies(&known)?;
        } else {
            known.append(&mut self.tails);
        }
        Ok(true)
    }

    fn frame(&mut self, name: &str, colour: Option<&'static str>, parent: Option<usize>) -> usize {
        self.frames.push(Frame {
            id: self.board.id_for(name),
            name: name.to_owned(),
            colour,
            parent,
            members: Vec::new(),
        });
        self.frames.len() - 1
    }

    /// The flows of the gotos, each to where its label goes on.
    fn gotos(&mut self) -> Result<(), Halt> {
        // A label right before a goto goes on where that goto goes.
        let mut via: HashMap<Rc<str>, Rc<str>> = HashMap::new();
        let gotos = std::mem::take(&mut self.gotos);
        for jump in &gotos {
            for mark in jump.from.iter().filter_map(|tail| tail.mark.clone()) {
                via.entry(mark).or_insert_with(|| jump.name.clone());
            }
        }
        for jump in &gotos {
            let mut seen: HashSet<&str> = HashSet::new();
            let mut label = Some(&jump.name);
            let mut targets = Vec::new();
            while let Some(name) = label.filter(|name| seen.insert(name)) {
                if let Some(found) = self.labelled.get(name) {
                    targets.clone_from(found);
                    break;
                }
                label = via.get(name);
            }
            if targets.is_empty() {
                self.board
                    .left
                    .count("goto to no step", "gotos to no step", jump.line);
            }
            let flows = jump.from.iter().filter(|tail| tail.mark.is_none());
            let flows: Vec<Tail> = flows.cloned().collect();
            for target in targets {
                self.flow_to(target, &flows)?;
            }
        }
        Ok(())
    }
}

/// `readActivityDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let mut reader = Reader {
        board: Board::default(),
        lines: &source.lines,
        frames: Vec::new(),
        lanes: HashMap::new(),
        open: Vec::new(),
        connectors: HashMap::new(),
        tails: Vec::new(),
        lane: None,
        last: None,
        interactions: 0,
        arrow_line: 0,
        labelled: HashMap::new(),
        labels: HashSet::new(),
        gotos: Vec::new(),
        copied: 0,
    };
    let mut at = 0;
    while at < source.lines.len() {
        at = reader.read(at)?;
        no_deeper(reader.open.len())?;
    }
    if let Some(unclosed) = reader.open.first() {
        let (word, closer) = unclosed.block.words();
        return Err(Halt::at(
            format!("This {word} is not closed with {closer}"),
            unclosed.line,
        ));
    }
    reader.gotos()?;
    let Reader {
        mut board,
        mut frames,
        tails,
        interactions,
        arrow_line,
        ..
    } = reader;
    if tails.iter().any(|tail| tail.label.is_some()) {
        board.left.count(
            "arrow label with no step after it",
            "arrow labels with no step after them",
            arrow_line,
        );
    }
    if board.elements.is_empty() {
        return Err(Halt::at(
            "This is no activity: it has no step",
            source.start,
        ));
    }
    for element in &mut board.elements {
        if element.fields.contains_key("uml") {
            match tidy_uml_element(element.fields.get("uml")) {
                Some(uml) => element.set("uml", uml),
                None => element.unset("uml"),
            }
        }
        if let Some(frame) = element.own {
            frames[frame].members.push(element.id().into());
        }
    }
    let ids: Vec<String> = frames.iter().map(|frame| frame.id.clone()).collect();
    let frames: Vec<Value> = frames
        .into_iter()
        .map(|frame| {
            Fields::default()
                .set("id", frame.id)
                .set("name", frame.name)
                .set("style", "umlPartition")
                .maybe("colour", frame.colour)
                .maybe("parent", frame.parent.map(|parent| ids[parent].as_str()))
                .set("members", frame.members)
                .done()
        })
        .collect();
    let notation = if interactions > 0 {
        "umlInteractionOverview"
    } else {
        "umlActivity"
    };
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", board.boxes())
        .set("relationships", board.lines())
        .set("notation", notation)
        .maybe("frames", (!frames.is_empty()).then_some(frames));
    Ok((diagram.done(), board.left))
}
