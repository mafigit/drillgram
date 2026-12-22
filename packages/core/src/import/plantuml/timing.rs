//! A timing diagram of PlantUML's (`uml/plantumlReadTiming.ts`), as the interaction of a UML timing
//! diagram: a lifeline by its keyword and alias, `@100` the time what follows happens at, `id is
//! State` the state it enters then, a constraint between two times, a message at the time it stands
//! under, a note stuck on its lifeline.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{Value, json};

use super::lines::{Line, Source, bare, breaks};
use super::notes::read_note;
use super::parts::{Board, NoteOf, fill_of, names_of, read_name, read_tail};
use super::{Halt, Made};
use crate::import::Fields;
use crate::import::pattern::{Found, Pattern, give_up, pattern};
use crate::js::{number_string, trim};

const WHAT: &str = "timing diagram";

/// `TIME`: a time as PlantUML writes one: a date, a time of day, a number (`+50` after the last),
/// an anchor with what is added to it (`:opening+5`), periods of a clock (`T*2`).
const TIME: &str = r"\d{4}\/\d{1,2}\/\d{1,2}|\d+:\d{2}(?::\d{2})?|[+-]?\d+(?:\.\d+)?|:\w+(?:[+-]\d+(?:\.\d+)?)?|\w+\*\d+(?:\.\d+)?";

/// What the parts of a line of a timing diagram are named by.
const NAME: &str = r#""[^"]+"|[\p{L}\p{N}_.$]+"#;

/// What a timing diagram finds out about a box on the way.
#[derive(Default)]
struct Told {
    lifeline: bool,
    /// A value lifeline, not a state line.
    value: bool,
}

struct Clock {
    period: f64,
    offset: f64,
}

struct Change {
    lifeline: usize,
    at: f64,
    state: String,
}

struct Message {
    kind: &'static str,
    from: usize,
    to: usize,
    text: String,
    at: f64,
}

struct Constraint {
    lifeline: usize,
    from: f64,
    to: f64,
    text: String,
}

/// A pattern made of others, compiled once.
macro_rules! made {
    ($source:expr) => {{
        static PATTERN: OnceLock<Pattern> = OnceLock::new();
        PATTERN.get_or_init(|| Pattern::new(&$source, "u"))
    }};
}

fn number(digits: &str) -> f64 {
    digits.parse().unwrap_or(f64::NAN)
}

/// A time as JSON has it: `-0` is written `0`, a whole number without a point.
fn time_value(n: f64) -> Value {
    if !n.is_finite() {
        give_up("a time beyond a number");
        return Value::Null;
    }
    let whole = n.trunc() as i64;
    if whole as f64 == n && n.abs() < 9e15 {
        whole.into()
    } else {
        n.into()
    }
}

/// `Date.UTC(year, month - 1, day) / 1000`: a month or a day beyond its number counts on; a year
/// before 100 is one of the 20th century.
fn seconds_of(year: i64, month: i64, day: i64) -> f64 {
    let year = if year < 100 { 1900 + year } else { year };
    let months = year * 12 + month - 1;
    let (year, month) = (months.div_euclid(12), months.rem_euclid(12) + 1);
    // The days from 1970-01-01 to the first of the month, by years that start in March.
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year.rem_euclid(400);
    let of_year = (153 * ((month + 9) % 12) + 2) / 5;
    let days = era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468;
    ((days + day - 1) * 86_400) as f64
}

#[derive(Default)]
struct Reader {
    board: Board<Told>,
    clocks: HashMap<String, Clock>,
    /// The times the file names (`@0 as :opening`).
    anchors: HashMap<String, f64>,
    messages: Vec<Message>,
    changes: Vec<Change>,
    constraints: Vec<Constraint>,
    now: f64,
    /// The lifeline `@id` says what follows is of.
    context: Option<usize>,
    /// The earliest time before 0, and the line the first of them was read on.
    earliest: Option<(f64, usize)>,
}

impl Reader {
    fn dated(&mut self, line: &Line) {
        self.board.left.count(
            "date or time of day, read as seconds",
            "dates and times of day, read as seconds",
            line.line,
        );
    }

    fn time(&mut self, said: &str, line: &Line) -> Result<f64, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let whole = |found: &Found, group: usize| found.or(group).parse::<i64>().unwrap_or(0);
        let value = if let Some(date) = pattern!(r"^(\d{4})\/(\d{1,2})\/(\d{1,2})$").exec(said) {
            self.dated(line);
            seconds_of(whole(&date, 1), whole(&date, 2), whole(&date, 3))
        } else if let Some(day) = pattern!(r"^(\d+):(\d{2})(?::(\d{2}))?$").exec(said) {
            self.dated(line);
            number(day.or(1)) * 3600.0 + number(day.or(2)) * 60.0 + day.get(3).map_or(0.0, number)
        } else if let Some(anchor) = pattern!(r"^:(\w+)([+-]\d+(?:\.\d+)?)?$").exec(said) {
            let named = self.anchors.get(anchor.or(1)).ok_or_else(refuse)?;
            named + anchor.get(2).map_or(0.0, number)
        } else if let Some(periods) = pattern!(r"^(\w+)\*(\d+(?:\.\d+)?)$").exec(said) {
            let clock = self.clocks.get(periods.or(1)).ok_or_else(refuse)?;
            clock.offset + clock.period * number(periods.or(2))
        } else if let Some(after) = said.strip_prefix('+') {
            self.now + number(after)
        } else {
            number(said)
        };
        if !value.is_finite() {
            return Err(refuse());
        }
        let earliest = self.earliest.map_or(0.0, |(at, _)| at);
        if value < earliest {
            let first = self.earliest.map_or(line.line, |(_, line)| line);
            self.earliest = Some((value, first));
        }
        Ok(value)
    }

    /// The lifeline a name stands for.
    fn named(&self, name: &str, line: &Line) -> Result<usize, Halt> {
        self.board
            .find(bare(name))
            .filter(|at| self.board.elements[*at].own.lifeline)
            .ok_or_else(|| Halt::unread(WHAT, line))
    }

    fn state_of(&mut self, said: &str, line: &Line) -> Result<String, Halt> {
        let mut state = trim(said);
        if let Some(colour) = pattern!(r"\s+(#\S+)$").exec(state) {
            self.board
                .left
                .count("state colour", "state colours", line.line);
            state = trim(&state[..colour.start()]);
        }
        state = trim(bare(state));
        // `{-}` a state not known, `{Cold,Hot}` one of those, not said which.
        if let Some(braces) = pattern!(r"^\{(.*)\}$").exec(state) {
            let among: Vec<&str> = braces
                .or(1)
                .split(',')
                .map(|one| bare(trim(one)))
                .filter(|one| !one.is_empty() && *one != "-")
                .collect();
            if among.is_empty() {
                self.board.left.count(
                    "unknown state, drawn as a state named \"-\"",
                    "unknown states, drawn as a state named \"-\"",
                    line.line,
                );
                return Ok("-".into());
            }
            if among.len() > 1 {
                self.board.left.count(
                    "state between states, drawn as one named by both",
                    "states between states, drawn as one named by them all",
                    line.line,
                );
            }
            return Ok(among.join(" or "));
        }
        if state.is_empty() {
            return Err(Halt::unread(WHAT, line));
        }
        Ok(state.to_owned())
    }

    fn change(&mut self, lifeline: usize, at: f64, state: &str, line: &Line) -> Result<(), Halt> {
        let state = self.state_of(state, line)?;
        self.changes.push(Change {
            lifeline,
            at,
            state,
        });
        Ok(())
    }

    fn declare(&mut self, keyword: &str, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let timed = pattern!(
            r"\s+with\s+period\s+(\d+(?:\.\d+)?)(?:\s+pulse\s+\d+(?:\.\d+)?)?(?:\s+offset\s+(\d+(?:\.\d+)?))?\s*$",
            "i"
        )
        .exec(rest);
        // An analog signal's range says how it is drawn.
        let rest = &rest[..timed.as_ref().map_or(rest.len(), |timed| timed.start())];
        let rest = pattern!(r"\s+between\s+\S+\s+and\s+\S+", "i").replace(rest, |_| String::new());
        let name = read_name(&rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open.is_some() || tail.said.is_some() {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        if keyword == "clock" {
            self.board.left.count("clock", "clocks", line.line);
            let said = |group: usize, none: f64| {
                let said = timed.as_ref().and_then(|timed| timed.get(group));
                said.map_or(none, number)
            };
            let clock = Clock {
                period: said(1, 1.0),
                offset: said(2, 0.0),
            };
            self.clocks.insert(code, clock);
            return Ok(());
        }
        if keyword == "analog" {
            self.board.left.count(
                "analog signal, drawn as a value lifeline",
                "analog signals, drawn as value lifelines",
                line.line,
            );
        }
        if self.board.code(&code).is_some() {
            return Err(Halt::at(
                format!("This lifeline is declared twice: {shown}"),
                line.line,
            ));
        }
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", shown.as_str());
        let at = self
            .board
            .add(&code, &[&code], &[&shown], fields, line.line);
        let element = &mut self.board.elements[at];
        element.own = Told {
            lifeline: true,
            value: matches!(keyword, "concise" | "analog" | "rectangle"),
        };
        let (fill, styled) = fill_of(tail.colour.as_deref());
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
        if !tail.stereotypes.is_empty() {
            self.board.left.more(
                "stereotype of a lifeline",
                "stereotypes of lifelines",
                line.line,
                tail.stereotypes.len(),
            );
        }
        Ok(())
    }

    /// `@100` the time what follows happens at, `@id` the lifeline it is of.
    fn moment(&mut self, moment: &Found, line: &Line) -> Result<(), Halt> {
        let said = trim(moment.or(1));
        if is_time(said) {
            self.now = self.time(said, line)?;
            self.context = None;
            if let Some(anchor) = moment.get(2) {
                self.anchors.insert(anchor.to_owned(), self.now);
            }
        } else if self.clocks.contains_key(said) || moment.get(2).is_some() {
            return Err(Halt::unread(WHAT, line));
        } else {
            self.context = Some(self.named(said, line)?);
        }
        Ok(())
    }

    /// A line that is no note.
    fn line(&mut self, line: &Line) -> Result<(), Halt> {
        let text = line.text.as_str();
        if let Some(declared) = pattern!(
            r"^(?:(compact)\s+)?(robust|concise|binary|clock|analog|rectangle)\s+(.*)$",
            "i"
        )
        .exec(text)
        {
            if declared.get(1).is_some() {
                self.board.left.count(
                    "compact lifeline, drawn in full",
                    "compact lifelines, drawn in full",
                    line.line,
                );
            }
            return self.declare(&declared.or(2).to_ascii_lowercase(), declared.or(3), line);
        }
        let constraint = made!(format!(
            r"^(?:({NAME})@|@)({TIME})\s*<->\s*@({TIME})\s*(?::\s*(.*))?$"
        ));
        if let Some(found) = constraint.exec(text) {
            let lifeline = match found.get(1) {
                Some(name) => self.named(name, line)?,
                None => self.context.ok_or_else(|| Halt::unread(WHAT, line))?,
            };
            let a = self.time(found.or(2), line)?;
            let b = self.time(found.or(3), line)?;
            let said = trim(found.or(4));
            if said.is_empty() {
                return Err(Halt::at(
                    "This constraint does not say what it constrains",
                    line.line,
                ));
            }
            self.constraints.push(Constraint {
                lifeline,
                from: a.min(b),
                to: a.max(b),
                text: said.to_owned(),
            });
            return Ok(());
        }
        if let Some(moment) = pattern!(r"^@(.+?)(?:\s+as\s+:(\w+))?$").exec(text) {
            return self.moment(&moment, line);
        }
        if let Some(is) = pattern!(r#"^("[^"]+"|[\p{L}\p{N}_.$+]+)\s+is\s+(.+)$"#, "u").exec(text) {
            let (lifeline, at) = match self.context.filter(|_| is_time(is.or(1))) {
                Some(context) => (context, self.time(is.or(1), line)?),
                None => (self.named(is.or(1), line)?, self.now),
            };
            return self.change(lifeline, at, is.or(2), line);
        }
        if let Some(has) = pattern!(r#"^("[^"]+"|[\p{L}\p{N}_.$]+)\s+has\s+.+$"#, "u").exec(text) {
            self.named(has.or(1), line)?;
            self.board.left.count(
                "list of the states of a lifeline",
                "lists of the states of lifelines",
                line.line,
            );
            return Ok(());
        }
        let message = made!(format!(
            r"^({NAME})(?:@({TIME}))?\s*(-->|->|<--|<-)\s*({NAME})(?:@({TIME}))?\s*(?::\s*(.*))?$"
        ));
        if let Some(found) = message.exec(text) {
            return self.message(&found, line);
        }
        if pattern!(r"^highlight\b", "i").test(text) {
            self.board.left.count("highlight", "highlights", line.line);
            return Ok(());
        }
        if pattern!(
            r"^(mode\s+compact|manual\s+time-?axis|use\s+date\s+format\b.*)$",
            "i"
        )
        .test(text)
        {
            self.board.left.count("setting", "settings", line.line);
            return Ok(());
        }
        Err(Halt::unread(WHAT, line))
    }

    fn message(&mut self, found: &Found, line: &Line) -> Result<(), Halt> {
        let (first_at, second_at) = (found.get(2), found.get(5));
        let back = found.or(3).starts_with('<');
        let first = self.named(found.or(1), line)?;
        let second = self.named(found.or(4), line)?;
        let (from, to, sent_at) = if back {
            (second, first, second_at.or(first_at))
        } else {
            (first, second, first_at.or(second_at))
        };
        if first_at.is_some() && second_at.is_some() && first_at != second_at {
            self.board.left.count(
                "message that takes time, drawn at its start",
                "messages that take time, drawn at their start",
                line.line,
            );
        }
        let said = breaks(found.or(6), "\n");
        let text = match trim(&said) {
            "" => "message",
            said => said,
        };
        let at = match sent_at {
            Some(said) => self.time(said, line)?,
            None => self.now,
        };
        self.messages.push(Message {
            kind: if found.or(3).contains("--") {
                "reply"
            } else {
                "sync"
            },
            from,
            to,
            text: text.to_owned(),
            at,
        });
        Ok(())
    }

    /// Times start at 0 here: those before it move on, all by as much.
    fn move_on(&mut self) {
        let Some((at, line)) = self.earliest else {
            return;
        };
        let by = -at;
        self.changes.iter_mut().for_each(|one| one.at += by);
        self.messages.iter_mut().for_each(|one| one.at += by);
        for one in &mut self.constraints {
            one.from += by;
            one.to += by;
        }
        self.board.left.say(
            "moved",
            format!(
                "the times, moved on by {} so that none is before 0",
                number_string(by)
            ),
            line,
        );
    }
}

/// `IS_TIME.test(said)`.
fn is_time(said: &str) -> bool {
    made!(format!("^(?:{TIME})$")).test(said)
}

/// `readTimingDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let mut reader = Reader::default();
    let lines = &source.lines;
    let mut at = 0;
    while let Some(line) = lines.get(at) {
        let Some((note, next)) = read_note(lines, at)? else {
            reader.line(line)?;
            at += 1;
            continue;
        };
        let target = match note.targets.as_slice() {
            [one] => Some(reader.named(one, line)?),
            _ => None,
        };
        let of = NoteOf {
            colour: note.colour.as_deref(),
            attached_to: target.map(|at| reader.board.id(at)),
            ..NoteOf::default()
        };
        reader.board.note(&note.text, note.line, of);
        at = next;
    }
    let lifelines: Vec<Value> = reader
        .board
        .elements
        .iter()
        .filter(|element| element.own.lifeline)
        .map(|element| {
            Fields::default()
                .set("object", element.id())
                .maybe("timeline", element.own.value.then_some("value"))
                .done()
        })
        .collect();
    if lifelines.is_empty() {
        return Err(Halt::at(
            "This is no timing diagram: it has no lifeline",
            source.start,
        ));
    }
    reader.move_on();
    let mut board = reader.board;
    let messages: Vec<Value> = (1..)
        .zip(reader.messages)
        .map(|(n, one)| {
            json!({
                "id": format!("m{n}"),
                "kind": one.kind,
                "from": board.id(one.from),
                "to": board.id(one.to),
                "text": one.text,
                "at": time_value(one.at),
            })
        })
        .collect();
    let changes: Vec<Value> = (1..)
        .zip(reader.changes)
        .map(|(n, one)| {
            json!({
                "id": format!("s{n}"),
                "lifeline": board.id(one.lifeline),
                "at": time_value(one.at),
                "state": one.state,
            })
        })
        .collect();
    let constraints: Vec<Value> = (1..)
        .zip(reader.constraints)
        .map(|(n, one): (usize, _)| {
            Fields::default()
                .set("id", format!("c{n}"))
                .set("lifeline", board.id(one.lifeline))
                .set("from", time_value(one.from))
                .maybe("to", (one.to != one.from).then(|| time_value(one.to)))
                .set("text", one.text)
                .done()
        })
        .collect();
    let interaction = Fields::default()
        .set("lifelines", lifelines)
        .set("fragments", messages)
        .maybe("stateChanges", (!changes.is_empty()).then_some(changes))
        .maybe(
            "timeConstraints",
            (!constraints.is_empty()).then_some(constraints),
        );
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", board.boxes())
        .set("relationships", Vec::<Value>::new())
        .set("notation", "umlTiming")
        .set("interaction", interaction.done());
    Ok((diagram.done(), board.left))
}
