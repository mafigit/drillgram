//! The first step for every kind of PlantUML's diagrams (`uml/plantumlReadLines.ts`): the lines
//! between `@startuml` and `@enduml`, each with its number in the file, without comments, with what
//! the preprocessor says worked in, and without the lines that only say how a diagram looks, which
//! are counted. The title is kept.

use std::cell::Cell;
use std::collections::VecDeque;

use indexmap::IndexMap;

use super::Halt;
use crate::import::pattern::{Pattern, is_word, pattern};
use crate::import::report::counted;
use crate::import::sniff::{first_statement, start_of};
use crate::js::{collapse_spaces, is_space, length, trim};

/// `SPRITE_IN_TEXT`: a sprite, a picture or an icon in a text.
pub(super) fn sprite_in_text() -> &'static Pattern {
    pattern!(
        r"<\$[\w.]+(?:\{[^}]*\})?>|<<\s*\$[\w.]+\s*>>|<img\b[^>]*>|<&[\w-]+(?:\{[^}]*\})?>",
        "i"
    )
}

/// `text.replace(/\\n/g, …)`: the line breaks a text writes.
pub(super) fn breaks(text: &str, with: &str) -> String {
    text.replace("\\n", with)
}

/// `text.replace(/^"(.*)"$/, '$1')`: a text without the quotes around it.
pub(super) fn bare(text: &str) -> &str {
    pattern!(r#"^"(.*)"$"#)
        .exec(text)
        .map_or(text, |found| found.or(1))
}

/// A line as a reader takes it: trimmed, with its number in the file (from 1).
#[derive(Clone)]
pub(super) struct Line {
    pub(super) text: String,
    pub(super) line: usize,
}

struct Counted {
    n: usize,
    many: &'static str,
    at: usize,
}

/// `Tally`: what a reader leaves out, each counted, said in the order the file has them.
#[derive(Default)]
pub(super) struct Tally {
    counts: IndexMap<&'static str, Counted>,
    said: IndexMap<&'static str, (String, usize)>,
}

impl Tally {
    /// One more of a thing left out, at a line.
    pub(super) fn count(&mut self, one: &'static str, many: &'static str, at: usize) {
        self.more(one, many, at, 1);
    }

    pub(super) fn more(&mut self, one: &'static str, many: &'static str, at: usize, n: usize) {
        self.counts
            .entry(one)
            .or_insert(Counted { n: 0, many, at })
            .n += n;
    }

    /// A thing left out that is said once, as a whole; the first time it is said stands.
    pub(super) fn say(&mut self, key: &'static str, text: String, at: usize) {
        self.said.entry(key).or_insert((text, at));
    }

    pub(super) fn add(&mut self, other: Tally) {
        for (one, Counted { n, many, at }) in other.counts {
            self.more(one, many, at, n);
        }
        for (key, (text, at)) in other.said {
            self.say(key, text, at);
        }
    }

    pub(super) fn words(self) -> Vec<String> {
        let mut all: Vec<(usize, String)> = self
            .counts
            .into_iter()
            .map(|(one, Counted { n, many, at })| (at, counted(n, one, many)))
            .chain(self.said.into_values().map(|(text, at)| (at, text)))
            .collect();
        all.sort_by_key(|(at, _)| *at);
        all.into_iter().map(|(_, text)| text).collect()
    }
}

/// `PumlText`.
pub(super) struct Source {
    pub(super) lines: Vec<Line>,
    pub(super) title: Option<String>,
    pub(super) left: Tally,
    /// The line of `@startuml`, for an error about the whole diagram.
    pub(super) start: usize,
    /// Whether the file includes a part of PlantUML's standard library other than C4.
    pub(super) library: bool,
}

/// `C4_MACRO`.
fn c4_macro() -> &'static Pattern {
    pattern!(
        r"^(Person|Person_Ext|System|System_Ext|SystemDb|SystemDb_Ext|SystemQueue|SystemQueue_Ext|Container|Container_Ext|ContainerDb|ContainerDb_Ext|ContainerQueue|ContainerQueue_Ext|Component|Component_Ext|ComponentDb|ComponentDb_Ext|ComponentQueue|ComponentQueue_Ext|Rel|BiRel|Rel_[A-Za-z]+|BiRel_[A-Za-z]+|Lay_[A-Za-z]+|Boundary|System_Boundary|Container_Boundary|Enterprise_Boundary|Deployment_Node|Deployment_Node_[LR]|Node_[LR]|LAYOUT_[A-Z_]+|SHOW_[A-Z_]+|HIDE_[A-Z_]+|AddElementTag|AddRelTag|AddBoundaryTag|UpdateElementStyle|UpdateRelStyle|UpdateBoundaryStyle)\s*\("
    )
}

fn refuse_c4(line: usize) -> Halt {
    Halt::at(
        "C4-PlantUML is not read yet: import the diagram as Mermaid C4 or as D2 instead",
        line,
    )
}

/// `ONE_LINERS`: whether a line only says how the diagram looks, which is then counted.
fn is_look(said: &str, at: usize, left: &mut Tally) -> bool {
    if pattern!(r"^skinparam\b", "i").test(said) || pattern!(r"^skin\s+\w+$", "i").test(said) {
        left.count("skinparam", "skinparams", at);
    } else if pattern!(r"^(hide|show|remove|restore)\b", "i").test(said) {
        left.count("hide or show command", "hide and show commands", at);
    } else if let Some(way) =
        pattern!(r"^(left\s+to\s+right|top\s+to\s+bottom)\s+direction$", "i").exec(said)
    {
        let way = collapse_spaces(&way.or(1).to_ascii_lowercase());
        left.say("direction", format!("the direction \"{way}\""), at);
    } else if pattern!(r"^scale\b", "i").test(said) {
        left.say("scale", "the scale".into(), at);
    } else if pattern!(r"^(?:(?:left|right|center)\s+)?caption\b", "i").test(said) {
        left.count("caption", "captions", at);
    } else if pattern!(r"^mainframe\b", "i").test(said) {
        left.say("mainframe", "the main frame".into(), at);
    } else if pattern!(r"^(allowmixing|allow_mixing)$", "i").test(said) {
        left.count("setting", "settings", at);
    } else if pattern!(r"^newpage\b", "i").test(said) {
        left.count("page break", "page breaks", at);
    } else if pattern!(r"^autonumber\b", "i").test(said) {
        left.say("autonumber", "the numbering of the messages".into(), at);
    } else {
        return false;
    }
    true
}

/// A block that only says how a diagram looks (`BLOCKS`): the words for one and more, the line
/// that ends it and how that is written; whether it may end on the line that opens it.
type Block = (
    &'static str,
    &'static str,
    &'static Pattern,
    &'static str,
    bool,
);

fn block_of(said: &str) -> Option<Block> {
    if pattern!(
        r"^(?:(?:top|bottom)\s+)?(?:(?:left|right|center)\s+)?legend\b(?!.*\bendlegend\b)",
        "i"
    )
    .test(said)
    {
        let end = pattern!(r"^end\s?legend$", "i");
        return Some(("legend", "legends", end, "endlegend", false));
    }
    if pattern!(r"^(?:(?:left|right|center)\s+)?header$", "i").test(said) {
        let end = pattern!(r"^end\s?header$", "i");
        return Some(("header", "headers", end, "endheader", false));
    }
    if pattern!(r"^(?:(?:left|right|center)\s+)?footer$", "i").test(said) {
        let end = pattern!(r"^end\s?footer$", "i");
        return Some(("footer", "footers", end, "endfooter", false));
    }
    if pattern!(r"^<style\b[^>]*>", "i").test(said) {
        let end = pattern!(r"<\/style>\s*$", "i");
        return Some(("style", "styles", end, "</style>", true));
    }
    None
}

/// `unquoted`: a value of the preprocessor as written, in quotes or not.
fn unquoted(value: &str) -> &str {
    let value = bare(trim(value));
    pattern!(r"^'(.*)'$")
        .exec(value)
        .map_or(value, |found| found.or(1))
}

/// A procedure of the preprocessor or a macro with arguments: what a call of it says.
struct Callable {
    /// Its parameters, each with the value it has when a call gives none.
    parameters: Vec<(String, Option<String>)>,
    body: Vec<String>,
    /// A macro's parameters are words (`n`), a procedure's variables (`$n`).
    is_macro: bool,
    line: usize,
    called: bool,
}

/// `argumentsOf`: the parts of a list between commas, not those in quotes or brackets.
fn arguments_of(said: &str) -> Vec<&str> {
    if trim(said).is_empty() {
        return Vec::new();
    }
    let mut parts = Vec::new();
    let mut depth = 0_i64;
    let mut quote = None;
    let mut from = 0;
    for (at, c) in said.char_indices() {
        match (quote, c) {
            (Some(open), _) => {
                if c == open {
                    quote = None;
                }
            }
            (None, '"' | '\'') => quote = Some(c),
            (None, '(' | '[' | '{') => depth += 1,
            (None, ')' | ']' | '}') => depth -= 1,
            (None, ',') if depth == 0 => {
                parts.push(trim(&said[from..at]));
                from = at + 1;
            }
            _ => {}
        }
    }
    parts.push(trim(&said[from..]));
    parts
}

/// How much the preprocessor may put in for names in all, in bytes: names whose values hold names
/// twice double it each time, until the reference's text is too long for its engine.
const MOST_PUT_IN: usize = 1 << 24;

/// How a name must stand in a text to be put its value for.
struct Standing {
    /// Between word characters and others at its start; at its end it always does.
    from_word_edge: bool,
    /// Not before an opening bracket, which calls it.
    not_called: bool,
}

/// `text.replace(new RegExp(name…, 'g'), () => value)`, the name taken letter by letter.
fn put_in(
    text: &str,
    name: &str,
    how: &Standing,
    value: &str,
    spent: &Cell<usize>,
) -> Result<String, Halt> {
    let edge = |at: usize| {
        text[..at].chars().next_back().is_some_and(is_word)
            != text[at..].chars().next().is_some_and(is_word)
    };
    let mut made = String::with_capacity(text.len());
    let mut from = 0;
    while from <= text.len() {
        let Some(at) = text[from..].find(name).map(|at| at + from) else {
            break;
        };
        let end = at + name.len();
        // Where the search goes on: after the name, or a character on.
        let next = |at: usize| at + text[at..].chars().next().map_or(1, char::len_utf8);
        let stands = (!how.from_word_edge || edge(at))
            && edge(end)
            && !(how.not_called && text[end..].trim_start_matches(is_space).starts_with('('));
        made.push_str(&text[from..at]);
        if stands {
            made.push_str(value);
            spent.set(spent.get() + value.len());
            if spent.get() > MOST_PUT_IN {
                return Err(Halt::Left(
                    "more text made by the preprocessor than the core follows".into(),
                ));
            }
        }
        from = if stands && end > at { end } else { next(at) };
        made.push_str(&text[if stands { end } else { at }.min(text.len())..from.min(text.len())]);
    }
    if from < text.len() {
        made.push_str(&text[from..]);
    }
    Ok(made)
}

/// `expand`: the lines a call says, its arguments put in for its parameters.
fn expand(callable: &Callable, given: &[&str], spent: &Cell<usize>) -> Result<Vec<String>, Halt> {
    let mut values: IndexMap<&str, &str> = IndexMap::new();
    for (at, (name, fallback)) in callable.parameters.iter().enumerate() {
        let value = given.get(at).copied().or(fallback.as_deref()).unwrap_or("");
        values.insert(name, unquoted(value));
    }
    // The longest names first, so that `$name` is not taken for `$n` followed by `ame`.
    values.sort_by(|a, _, b, _| length(b).cmp(&length(a)));
    let how = Standing {
        from_word_edge: callable.is_macro,
        not_called: false,
    };
    callable
        .body
        .iter()
        .map(|line| {
            values.iter().try_fold(line.clone(), |said, (name, value)| {
                put_in(&said, name, &how, value, spent)
            })
        })
        .collect()
}

/// How many lines calls may give in all: a procedure that calls itself without end is refused.
const MOST_CALLED_LINES: usize = 20_000;

/// A block being skipped: what ends it, and what it was.
struct Skipping {
    end: &'static Pattern,
    /// How many braces are open, for a block that ends where its braces do.
    braces: Option<i64>,
    what: String,
    line: usize,
}

struct Condition {
    reading: bool,
    taken: bool,
}

/// What the preprocessor knows.
#[derive(Default)]
struct Reader {
    left: Tally,
    library: bool,
    lines: Vec<Line>,
    defines: IndexMap<String, String>,
    variables: IndexMap<String, String>,
    /// The procedures and macros by their names, by their places in `made`.
    callables: IndexMap<String, usize>,
    made: Vec<Callable>,
    /// The conditions around the line: whether each branch is read.
    conditions: Vec<Condition>,
    title: Option<String>,
    skipping: Option<Skipping>,
    /// A procedure whose body is being read.
    defining: Option<usize>,
    title_lines: Option<(Vec<String>, usize)>,
    /// The lines a call gave, read before the next line of the file.
    called: VecDeque<Line>,
    called_lines: usize,
    /// How much was put in for names so far, in bytes.
    spent: Cell<usize>,
}

const NOT_CLOSED: &str = "This procedure is not closed with !endprocedure";

fn end_of_procedure() -> &'static Pattern {
    pattern!(r"^!\s*end\s?(procedure|function)\b", "i")
}

impl Reader {
    fn reading(&self) -> bool {
        // A branch is read only where those around it are.
        self.conditions.last().is_none_or(|one| one.reading)
    }

    fn substitute(&self, line: &str) -> Result<String, Halt> {
        let mut said = line.to_owned();
        for (names, is_variable) in [(&self.variables, true), (&self.defines, false)] {
            let how = Standing {
                from_word_edge: !is_variable,
                not_called: is_variable,
            };
            for (name, value) in names {
                if said.contains(name) {
                    said = put_in(&said, name, &how, value, &self.spent)?;
                }
            }
        }
        Ok(said)
    }

    /// `define`: a procedure or a macro with parameters; its place, or none for what is none.
    fn define(
        &mut self,
        head: &str,
        body: Vec<String>,
        is_macro: bool,
        line: usize,
    ) -> Option<usize> {
        let signature = pattern!(r"^(\$?[A-Za-z_]\w*)\s*\((.*)\)$").exec(trim(head))?;
        let parameters = arguments_of(signature.or(2))
            .into_iter()
            .map(|one| match pattern!(r"\s*=\s*(.*)", "s").exec(one) {
                Some(found) => (
                    trim(&one[..found.start()]).to_owned(),
                    Some(found.or(1).to_owned()),
                ),
                None => (one.to_owned(), None),
            })
            .collect();
        self.made.push(Callable {
            parameters,
            body,
            is_macro,
            line,
            called: false,
        });
        self.callables
            .insert(signature.or(1).to_owned(), self.made.len() - 1);
        Some(self.made.len() - 1)
    }

    /// The conditions of the preprocessor; whether the line was one.
    fn condition(&mut self, word: &str, after: &str, at: usize) -> Result<bool, Halt> {
        match word {
            "ifdef" | "ifndef" | "if" => {
                let outer = self.reading();
                let holds = if word == "if" {
                    self.left
                        .count("preprocessor condition", "preprocessor conditions", at);
                    true
                } else {
                    let known = self.defines.contains_key(after)
                        || self.variables.contains_key(after)
                        || self.callables.contains_key(after);
                    known == (word == "ifdef")
                };
                self.conditions.push(Condition {
                    reading: outer && holds,
                    taken: holds,
                });
            }
            "elseif" | "else" => {
                let outer = match self.conditions.len() {
                    0 => return Err(Halt::at(format!("!{word} without its !if"), at)),
                    1 => true,
                    n => self.conditions[n - 2].reading,
                };
                if let Some(condition) = self.conditions.last_mut() {
                    condition.reading = outer && !condition.taken;
                    condition.taken = true;
                }
            }
            "endif" => {
                if self.conditions.pop().is_none() {
                    return Err(Halt::at("!endif without its !if", at));
                }
            }
            _ => return Ok(false),
        }
        Ok(true)
    }

    /// Any other line of the preprocessor.
    fn directive(&mut self, word: &str, after: &str, at: usize) -> Result<(), Halt> {
        // `!unquoted procedure`, `!final function`: what follows the word says what it is.
        let marked = matches!(word, "unquoted" | "final")
            .then(|| {
                pattern!(
                    r"^(?:(?:unquoted|final)\s+)*(procedure|function)\b\s*(.*)$",
                    "i"
                )
                .exec(after)
            })
            .flatten();
        let (word, after) = match &marked {
            Some(found) => (found.or(1).to_ascii_lowercase(), trim(found.or(2))),
            None => (word.to_owned(), after),
        };
        match word.as_str() {
            word if word.starts_with("include") || word == "import" => {
                if pattern!(r"C4[-_/]|C4\.puml|[<\/]C4\b", "i").test(after) {
                    return Err(refuse_c4(at));
                }
                self.library |= pattern!(r"^<[^>]+>").test(after);
                self.left.count("include", "includes", at);
            }
            "define" => {
                if let Some(simple) = pattern!(r"^([A-Za-z_]\w*)(?:\s+(.*))?$").exec(after) {
                    self.defines
                        .insert(simple.or(1).to_owned(), trim(simple.or(2)).to_owned());
                    return Ok(());
                }
                let call = pattern!(r"^([A-Za-z_]\w*\s*\([^)]*\))\s*(.*)$").exec(after);
                if call
                    .and_then(|call| self.define(call.or(1), vec![call.or(2).to_owned()], true, at))
                    .is_none()
                {
                    self.left
                        .count("preprocessor macro", "preprocessor macros", at);
                }
            }
            "definelong" => {
                self.left
                    .count("preprocessor macro", "preprocessor macros", at);
                self.skip(
                    pattern!(r"^!\s*enddefinelong\b", "i"),
                    "This macro is not closed with !enddefinelong",
                    at,
                );
            }
            "undef" => {
                self.defines.shift_remove(after);
            }
            "procedure" | "function" => {
                // A function on one line has nothing more to read.
                if !pattern!(r"!return\b", "i").test(after) {
                    if word == "procedure" {
                        self.defining = self.define(after, Vec::new(), false, at);
                    }
                    if self.defining.is_some() {
                        return Ok(());
                    }
                    self.skip(end_of_procedure(), NOT_CLOSED, at);
                }
                self.left
                    .count("preprocessor procedure", "preprocessor procedures", at);
            }
            "theme" => {
                let name = pattern!(r"\s+from\s+", "i")
                    .exec(after)
                    .map_or(after, |from| &after[..from.start()]);
                self.left
                    .say("theme", format!("the theme \"{}\"", unquoted(name)), at);
            }
            _ => self
                .left
                .count("preprocessor line", "preprocessor lines", at),
        }
        Ok(())
    }

    fn skip(&mut self, end: &'static Pattern, what: impl Into<String>, line: usize) {
        self.skipping = Some(Skipping {
            end,
            braces: None,
            what: what.into(),
            line,
        });
    }

    /// Whether a line stands in a block that is skipped, a procedure or a title, which it goes to.
    fn inside(&mut self, said: &str) -> Result<bool, Halt> {
        if let Some(at) = self.defining {
            if end_of_procedure().test(said) {
                self.defining = None;
            } else {
                self.made[at].body.push(said.to_owned());
            }
            return Ok(true);
        }
        if let Some(skipping) = &mut self.skipping {
            let ended = match &mut skipping.braces {
                Some(open) => {
                    *open += said.matches('{').count() as i64 - said.matches('}').count() as i64;
                    *open <= 0
                }
                None => skipping.end.test(said),
            };
            if ended {
                self.skipping = None;
            }
            return Ok(true);
        }
        if self.title_lines.is_none() {
            return Ok(false);
        }
        if pattern!(r"^end\s?title$", "i").test(said) {
            let (lines, _) = self.title_lines.take().unwrap_or_default();
            let title = lines.join(" ");
            if !trim(&title).is_empty() {
                self.title = Some(trim(&title).to_owned());
            }
        } else {
            let said = self.substitute(said)?;
            if let Some((lines, _)) = &mut self.title_lines {
                lines.push(said);
            }
        }
        Ok(true)
    }

    /// A line without its comments.
    fn line(&mut self, said: &str, at: usize) -> Result<(), Halt> {
        if self.inside(said)? {
            return Ok(());
        }
        // The conditions of the preprocessor first, as they say whether the lines after them are read.
        let directive = pattern!(r"^!\s*([a-z_]+)\b\s*(.*)$", "i").exec(said);
        let directive =
            directive.map(|found| (found.or(1).to_ascii_lowercase(), trim(found.or(2))));
        if let Some((word, after)) = &directive
            && self.condition(word, after, at)?
        {
            return Ok(());
        }
        if !self.reading() {
            return Ok(());
        }
        if let Some(found) =
            pattern!(r"^!\s*(?:(?:global|local)\s+)?(\$\w+)\s*\??=\s*(.*)$", "i").exec(said)
        {
            let value = unquoted(&self.substitute(found.or(2))?).to_owned();
            self.variables.insert(found.or(1).to_owned(), value);
            return Ok(());
        }
        if let Some((word, after)) = &directive {
            return self.directive(word, after, at);
        }

        let said = self.substitute(said)?;
        // A call of a procedure or a macro of the file: the lines it says, read in its place.
        if let Some(call) = pattern!(r"^(\$?[A-Za-z_]\w*)\s*\((.*)\)$").exec(&said)
            && let Some(&callable) = self.callables.get(call.or(1))
        {
            self.made[callable].called = true;
            let given = expand(&self.made[callable], &arguments_of(call.or(2)), &self.spent)?;
            self.called_lines += given.len();
            if self.called_lines > MOST_CALLED_LINES {
                return Err(Halt::at(
                    format!("The procedure {} calls itself without end", call.or(1)),
                    at,
                ));
            }
            for text in given.into_iter().rev() {
                self.called.push_front(Line { text, line: at });
            }
            return Ok(());
        }
        // Other parts of the standard library share macro names with C4 (`LAYOUT_LEFT_RIGHT()`).
        if !self.library && c4_macro().test(&said) {
            return Err(refuse_c4(at));
        }
        if self.is_no_part(&said, at) {
            return Ok(());
        }
        let text = self.without_extras(said, at);
        self.lines.push(Line { text, line: at });
        Ok(())
    }

    /// The title, and what only says how the diagram looks; whether the line was such.
    fn is_no_part(&mut self, said: &str, at: usize) -> bool {
        if let Some(titled) = pattern!(r"^title(?:\s*:\s*(.*)|\s+(.*))?$", "i").exec(said) {
            let words = trim(titled.get(1).unwrap_or(titled.or(2)));
            if words.is_empty() {
                self.title_lines = Some((Vec::new(), at));
            } else {
                self.title = Some(breaks(words, " "));
            }
            return true;
        }
        if pattern!(r"^sprite\b", "i").test(said) {
            self.left.count("sprite", "sprites", at);
            if said.contains('{') && !said.contains('}') {
                self.skip(pattern!(r"^\}$"), "This sprite is not closed with }", at);
            }
            return true;
        }
        if pattern!(r"^skinparam\b.*\{$", "i").test(said) {
            self.left.count("skinparam", "skinparams", at);
            self.skipping = Some(Skipping {
                end: pattern!(r"^\}$"),
                braces: Some(1),
                what: "This skinparam is not closed with }".into(),
                line: at,
            });
            return true;
        }
        if let Some((one, many, end, closer, one_line)) = block_of(said) {
            self.left.count(one, many, at);
            if !(one_line && end.test(said)) {
                self.skip(end, format!("This {one} is not closed with {closer}"), at);
            }
            return true;
        }
        if let Some(found) =
            pattern!(r"^(?:(?:left|right|center)\s+)?(header|footer)\s+\S", "i").exec(said)
        {
            if found.or(1).eq_ignore_ascii_case("header") {
                self.left.count("header", "headers", at);
            } else {
                self.left.count("footer", "footers", at);
            }
            return true;
        }
        is_look(said, at, &mut self.left)
    }

    /// A line without its tags and its links to web pages; the sprites in it are counted.
    fn without_extras(&mut self, said: String, at: usize) -> String {
        let mut said = said;
        // Tags after a declaration (`class Loaf $bread`) only say what `hide $bread` works on.
        if !said.contains(':')
            && let Some(tags) = pattern!(r"(?:\s+\$[A-Za-z_]\w*)+(?=\s*\{?\s*$)").exec(&said)
        {
            let kept = trim(&said[..tags.start()]);
            if pattern!(r"^\S+\s+\S").test(kept) && !kept.ends_with(['-', '.', '>']) {
                let n = tags
                    .whole()
                    .split(is_space)
                    .filter(|tag| !tag.is_empty())
                    .count();
                self.left.more("tag", "tags", at, n);
                let without = format!("{}{}", &said[..tags.start()], &said[tags.end()..]);
                said = trim(&without).to_owned();
            }
        }
        // A link to a web page is no part of a drawing: its label stays in a text.
        let links = pattern!(r"\[\[[^\]]*\]\]").find_all(&said).len();
        if links > 0 {
            self.left
                .more("link to a web page", "links to web pages", at, links);
            let without = pattern!(r"\s*\[\[([^\]]*)\]\]").replace_all(&said, |link| {
                let inside = pattern!(r"\{[^}]*\}").replace_all(link.or(1), |_| " ".to_owned());
                let words = trim(&inside)
                    .split(is_space)
                    .filter(|word| !word.is_empty());
                words
                    .skip(1)
                    .fold(String::new(), |label, word| format!("{label} {word}"))
            });
            said = trim(&without).to_owned();
        }
        let sprites = sprite_in_text().find_all(&said).len();
        if sprites > 0 {
            self.left.more(
                "sprite or icon in a text",
                "sprites and icons in texts",
                at,
                sprites,
            );
        }
        said
    }
}

/// The lines of a text as `text.split(/\r?\n/)` gives them.
fn raw_lines(text: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = text.split('\n').collect();
    let last = lines.len() - 1;
    for line in &mut lines[..last] {
        *line = line.strip_suffix('\r').unwrap_or(line);
    }
    lines
}

/// Whether a line goes on in the next: a backslash at its end.
fn joined(line: &str) -> Option<&str> {
    line.trim_end_matches(is_space).strip_suffix('\\')
}

/// `plantumlLines`.
pub(super) fn read(text: &str) -> Result<Source, Halt> {
    let raw = raw_lines(text);
    let Some((first, kind)) = raw
        .iter()
        .enumerate()
        .find_map(|(at, line)| Some((at, start_of(line)?)))
    else {
        return Err(Halt::at(
            "Not a PlantUML diagram: it has no @startuml, the line a PlantUML diagram starts with",
            first_statement(text).map_or(1, |at| at + 1),
        ));
    };
    if kind != "uml" {
        return Err(Halt::at(
            format!(
                "PlantUML's \"{kind}\" diagrams are not read: Drillgram reads its UML diagrams, which start with @startuml"
            ),
            first + 1,
        ));
    }
    let mut reader = Reader::default();
    let mut in_comment = false;
    let mut at = first;
    loop {
        let (said, number) = if let Some(Line { text, line }) = reader.called.pop_front() {
            (text, line)
        } else {
            at += 1;
            let Some(line) = raw.get(at) else {
                break;
            };
            let number = at + 1;
            let mut said = (*line).to_owned();
            while at + 1 < raw.len()
                && let Some(kept) = joined(&said).map(str::len)
            {
                at += 1;
                said.truncate(kept);
                said.push_str(trim(raw[at]));
            }
            (said, number)
        };
        // Block comments, which may stand inside a line or run over several.
        let mut kept = String::new();
        let mut rest = said.as_str();
        while let Some((before, after)) = rest.split_once(if in_comment { "'/" } else { "/'" }) {
            if !in_comment {
                kept.push_str(before);
            }
            in_comment = !in_comment;
            rest = after;
        }
        if !in_comment {
            kept.push_str(rest);
        }
        let said = trim(&kept);
        if said.is_empty() || said.starts_with('\'') || said.starts_with("```") {
            continue;
        }
        if pattern!(r"^@end[a-z_]*\b", "i").test(said) {
            // PlantUML draws each diagram of a file on its own; the import reads the first.
            let further = raw
                .iter()
                .skip(at + 1)
                .filter(|line| start_of(line).is_some())
                .count();
            if further > 0 {
                reader.left.more(
                    "further diagram in the file, not read",
                    "further diagrams in the file, not read",
                    number,
                    further,
                );
            }
            break;
        }
        reader.line(said, number)?;
    }
    if in_comment {
        return Err(Halt::at("A comment is not closed with '/", raw.len()));
    }
    if let Some(at) = reader.defining {
        return Err(Halt::at(NOT_CLOSED, reader.made[at].line));
    }
    if let Some(skipping) = reader.skipping {
        return Err(Halt::at(skipping.what, skipping.line));
    }
    if let Some((_, line)) = reader.title_lines {
        return Err(Halt::at("This title is not closed with end title", line));
    }
    if !reader.conditions.is_empty() {
        return Err(Halt::at(
            "A condition of the preprocessor is not closed with !endif",
            raw.len(),
        ));
    }
    // What the file defines but never calls is left out, as it draws nothing.
    for at in reader.callables.values() {
        let callable = &reader.made[*at];
        if callable.called {
            continue;
        }
        let (one, many) = if callable.is_macro {
            ("preprocessor macro", "preprocessor macros")
        } else {
            ("preprocessor procedure", "preprocessor procedures")
        };
        reader.left.count(one, many, callable.line);
    }
    Ok(Source {
        lines: reader.lines,
        title: reader.title.filter(|title| !title.is_empty()),
        left: reader.left,
        start: first + 1,
        library: reader.library,
    })
}
