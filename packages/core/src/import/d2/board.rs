//! The statements of a text of D2's, evaluated (`Board` of `diagram/d2Read.ts`): the boxes and
//! connections D2 makes of them, their settings as said, with vars, classes and globs applied,
//! before anything is ours.
//!
//! Boxes, connections and scopes of vars stand in lists and are named by their place there, where
//! the reference holds the objects themselves.

use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};

use super::super::Stop;
use super::super::pattern::pattern;
use super::glob::{Way, is_deep, is_glob};
use super::read::{
    Arrow, End, Index, Named, Path, Reference, Segment, Statement, Statements, Value, What,
};
use crate::js::{self, is_space, trim};

/// A value as said, with its vars put in: a text, a block string's text and language, a list.
#[derive(Clone, Debug)]
pub(super) struct Said {
    pub(super) text: String,
    pub(super) tag: Option<String>,
    pub(super) list: Option<Vec<String>>,
}

impl Said {
    fn text(text: String) -> Said {
        Said {
            text,
            tag: None,
            list: None,
        }
    }

    /// Each value of a list, or the one there is.
    pub(super) fn each(&self) -> &[String] {
        self.list
            .as_deref()
            .unwrap_or(std::slice::from_ref(&self.text))
    }
}

pub(super) type FieldsSaid = IndexMap<String, Said>;

pub(super) struct Obj {
    pub(super) key: String,
    pub(super) lower: String,
    pub(super) parent: Option<usize>,
    pub(super) children: IndexMap<String, usize>,
    pub(super) fields: FieldsSaid,
    pub(super) seq: usize,
    pub(super) deleted: bool,
    suspended: bool,
    depth: usize,
}

pub(super) struct Edge {
    pub(super) scope: usize,
    pub(super) from: usize,
    pub(super) to: usize,
    /// Never `<-`: such a one is `->` with its ends changed over.
    pub(super) arrow: Arrow,
    pub(super) fields: FieldsSaid,
    pub(super) seq: usize,
    pub(super) deleted: bool,
    suspended: bool,
}

/// An end of a connection to a connection: a box, or the connection named, which D2 looks for once
/// the whole board is read.
#[derive(Clone)]
enum BranchEnd {
    Obj(usize),
    Edge { scope: usize, named: Rc<Named> },
}

/// A connection with a connection at an end, D2 master's `(a -> b)[0] -> c`: counted, its label and
/// settings with it, and the box at its other end is kept.
struct Branch {
    from: BranchEnd,
    to: BranchEnd,
    arrow: Arrow,
    fields: FieldsSaid,
    line: usize,
    deleted: bool,
    suspended: bool,
}

/// What settings are said of.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub(super) enum Target {
    Obj(usize),
    Edge(usize),
    Branch(usize),
    /// What a class or a glob gives, kept apart (`given`).
    Given,
}

#[derive(Default)]
struct Vars {
    parent: Option<usize>,
    values: HashMap<String, String>,
    maps: HashMap<String, Statements>,
}

struct Class {
    statements: Statements,
    value: Option<Value>,
    vars: usize,
    rest: Option<String>,
    line: usize,
}

struct Glob {
    scope: usize,
    statement: Rc<Statement>,
    vars: usize,
    /// What is made from here on is past the block the glob is written in, which it no longer reaches.
    until: Option<usize>,
}

/// A glob of connections while its block is read: it connects the boxes made meanwhile.
struct LazyEdges {
    scope: usize,
    paths: Vec<Path>,
    arrows: Vec<Arrow>,
    statement: Rc<Statement>,
    vars: usize,
}

struct Filter {
    not: bool,
    path: Path,
    value: Option<Value>,
    line: usize,
}

/// The keys of a board that hold no box.
pub(super) const BOARDS: [&str; 3] = ["layers", "scenarios", "steps"];

/// What the globs before this one gave.
type GivenByGlobs = IndexMap<Target, FieldsSaid>;

pub(super) const ROOT: usize = 0;
/// Maps spread in one another, and boxes in one another, are not followed deeper than this.
const DEEPEST: usize = 200;
const DEEPEST_BOX: usize = 400;
/// Globs that connect everything to everything make no more connections than this.
const MOST_EDGES: usize = 200_000;
/// The steps a text may take: some seconds.
const MOST_STEPS: usize = 60_000_000;
/// The bytes vars may put into texts.
const MOST_TEXT: usize = 30_000_000;

/// The keys D2 reserves on a box or a connection: the rest of a path from one of them on is a setting.
fn is_keyword(segment: &Segment) -> bool {
    !segment.quoted
        && matches!(
            js::lower(&segment.text).as_str(),
            "shape"
                | "label"
                | "icon"
                | "tooltip"
                | "annotation"
                | "link"
                | "near"
                | "width"
                | "height"
                | "top"
                | "left"
                | "style"
                | "class"
                | "direction"
                | "constraint"
                | "layout"
                | "elk-layer-constraint"
                | "grid-map"
                | "grid-rows"
                | "grid-columns"
                | "grid-gap"
                | "vertical-gap"
                | "horizontal-gap"
                | "source-arrowhead"
                | "target-arrowhead"
        )
}

/// D2's layouts: `layout` is the keyword where it names one, else a box, as it was before D2 made it
/// a keyword.
fn is_layout(word: &str) -> bool {
    matches!(
        word,
        "auto" | "hierarchical" | "orthogonal" | "grid" | "cycle" | "sequence"
    )
}

fn is_layout_name(segment: &Segment) -> bool {
    !segment.quoted && js::lower(&segment.text) == "layout"
}

/// Where the settings of a statement's path start: at its first keyword, `layout` only when it is
/// last and names a layout.
fn setting_at(path: &[Segment], value: Option<&Value>) -> Option<usize> {
    let layout =
        matches!(value, Some(Value::Text { text, .. }) if is_layout(&js::lower(trim(text))));
    path.iter().enumerate().position(|(i, segment)| {
        is_keyword(segment) && (!is_layout_name(segment) || i == path.len() - 1 && layout)
    })
}

/// A path as the name of a setting: its keys in lower case.
fn setting_name(path: &[Segment]) -> String {
    let keys: Vec<String> = path
        .iter()
        .map(|segment| js::lower(&segment.text))
        .collect();
    keys.join(".")
}

fn texts(path: &[Segment]) -> String {
    let keys: Vec<&str> = path.iter().map(|segment| segment.text.as_str()).collect();
    keys.join(".")
}

fn is_around(segment: &Segment) -> bool {
    !segment.quoted && segment.text == "_"
}

/// `value.trim() === '${name}'`: the name.
fn variable_alone(value: Option<&Value>) -> Option<&str> {
    let Some(Value::Text { text, vars: true }) = value else {
        return None;
    };
    let name = trim(text).strip_prefix("${")?.strip_suffix('}')?;
    (!name.contains(['{', '}'])).then(|| trim(name))
}

fn is_plain(end: &End) -> Option<&Path> {
    match end {
        End::Path(path) => Some(path),
        End::Edge(_) => None,
    }
}

fn has_glob(end: &End) -> bool {
    is_plain(end).is_some_and(|path| path.iter().any(is_glob))
}

fn maps_of(statement: &Statement) -> &[Rc<Statement>] {
    statement.map.as_ref().map_or(&[], |map| map.as_slice())
}

/// An arrow as it is kept, and whether its ends change over.
fn kept(arrow: Arrow) -> (Arrow, bool) {
    match arrow {
        Arrow::Back => (Arrow::On, true),
        other => (other, false),
    }
}

/// The filters of a glob's statement: `&shape: person`, `!&label: x`.
fn filters_of(statement: &Statement) -> Vec<Filter> {
    maps_of(statement)
        .iter()
        .filter_map(|one| match &one.what {
            What::Filter { not, path } => Some(Filter {
                not: *not,
                path: path.clone(),
                value: one.value.clone(),
                line: one.line,
            }),
            _ => None,
        })
        .collect()
}

/// A reference to a connection between boxes, not one with a connection at an end.
struct Plain<'s> {
    scope: &'s Path,
    from: &'s Path,
    to: &'s Path,
    arrow: Arrow,
    index: Index,
}

impl<'s> Plain<'s> {
    fn of(what: &'s Reference) -> Option<Plain<'s>> {
        Some(Plain {
            scope: &what.scope,
            from: is_plain(&what.from)?,
            to: is_plain(&what.to)?,
            arrow: what.arrow,
            index: what.index,
        })
    }

    fn named(named: &'s Named) -> Plain<'s> {
        Plain {
            scope: &named.scope,
            from: &named.from,
            to: &named.to,
            arrow: named.arrow,
            index: Index::One(named.index),
        }
    }

    fn has_glob(&self) -> bool {
        [self.scope, self.from, self.to]
            .iter()
            .any(|path| path.iter().any(is_glob))
    }
}

fn index_text(index: Index) -> String {
    match index {
        Index::One(number) => js::number_string(number),
        Index::All => "*".to_owned(),
    }
}

/// `found[index]`, or all of them.
fn chosen(found: Vec<usize>, index: Index) -> Vec<usize> {
    match index {
        Index::All => found,
        Index::One(number) if number < found.len() as f64 => vec![found[number as usize]],
        Index::One(_) => Vec::new(),
    }
}

/// An end of a connection as written, for a message.
fn end_text(end: &End) -> String {
    match end {
        End::Path(path) => texts(path),
        End::Edge(named) => {
            let scope = if named.scope.is_empty() {
                String::new()
            } else {
                format!("{}.", texts(&named.scope))
            };
            format!(
                "{scope}({} {} {})[{}]",
                texts(&named.from),
                named.arrow.said(),
                texts(&named.to),
                js::number_string(named.index)
            )
        }
    }
}

/// The names in a grid map, each once, in the order first written: cells apart by spaces, `_` an
/// empty one, a name in quotes as said.
fn grid_cells(text: &str) -> Vec<Segment> {
    let mut cells = Vec::new();
    let mut seen = HashSet::new();
    let cell = pattern!(r#""((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|(\S+)"#);
    for found in cell.find_all(text) {
        let (text, quoted) = if let Some(double) = found.get(1) {
            let said = pattern!(r"\\(.)").replace_all(double, |escape| match escape.or(1) {
                "n" => "\n".to_owned(),
                "t" => "\t".to_owned(),
                other => other.to_owned(),
            });
            (said, true)
        } else if let Some(single) = found.get(2) {
            (single.replace("''", "'"), true)
        } else {
            (found.or(3).to_owned(), false)
        };
        if !quoted && text == "_" || trim(&text).is_empty() || !seen.insert(js::lower(&text)) {
            continue;
        }
        cells.push(Segment { text, quoted });
    }
    cells
}

/// A block string's text: its lines without the indentation they share, without empty lines around.
fn dedent(text: &str) -> String {
    let lines: Vec<&str> = text
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();
    let says = |line: &&str| !trim(line).is_empty();
    let Some(first) = lines.iter().position(says) else {
        return String::new();
    };
    let last = lines.iter().rposition(says).unwrap_or(first);
    let lines = &lines[first..=last];
    let indent = lines
        .iter()
        .filter(|line| says(line))
        .map(|line| line.len() - line.trim_start_matches([' ', '\t']).len())
        .min()
        .unwrap_or(0);
    // A line of spaces only comes out empty however many are cut off it.
    let cut: Vec<&str> = lines
        .iter()
        .map(|line| if says(line) { &line[indent..] } else { "" })
        .map(|line| line.trim_end_matches(is_space))
        .collect();
    cut.join("\n")
}

pub(super) struct Board {
    pub(super) objs: Vec<Obj>,
    pub(super) edges: Vec<Edge>,
    branches: Vec<Branch>,
    /// The connections to connections still there once the board is read.
    pub(super) branched: usize,
    vars: Vec<Vars>,
    /// Each class by its name: what each statement of it gives, in order.
    classes: HashMap<String, Vec<Rc<Class>>>,
    globs: Vec<Glob>,
    pub(super) imports: Vec<String>,
    /// The names of `BOARDS`.
    pub(super) boards: [Vec<String>; 3],
    pub(super) settings: IndexSet<String>,
    /// Globs with filters not read: how many, and the settings they would give.
    pub(super) globs_not_applied: usize,
    pub(super) glob_settings_not_applied: Vec<String>,
    seq: usize,
    lazy: Vec<Rc<LazyEdges>>,
    given: FieldsSaid,
    depth: usize,
    steps: Cell<usize>,
    text: Cell<usize>,
}

impl Board {
    pub(super) fn read(statements: &Statements) -> Result<Board, Stop> {
        let mut board = Board {
            objs: vec![Obj {
                key: String::new(),
                lower: String::new(),
                parent: None,
                children: IndexMap::new(),
                fields: IndexMap::new(),
                seq: 0,
                deleted: false,
                suspended: false,
                depth: 0,
            }],
            edges: Vec::new(),
            branches: Vec::new(),
            branched: 0,
            vars: vec![Vars::default()],
            classes: HashMap::new(),
            globs: Vec::new(),
            imports: Vec::new(),
            boards: Default::default(),
            settings: IndexSet::new(),
            globs_not_applied: 0,
            glob_settings_not_applied: Vec::new(),
            seq: 1,
            lazy: Vec::new(),
            given: IndexMap::new(),
            depth: 0,
            steps: Cell::new(0),
            text: Cell::new(0),
        };
        board.map(statements, ROOT, 0)?;
        board.drop_suspended();
        board.settle_branches()?;
        // Globs first, as they may give a class; a class's settings still go over theirs.
        let from_globs = board.apply_globs()?;
        board.apply_classes(&from_globs)?;
        Ok(board)
    }

    fn next(&mut self) -> usize {
        self.seq += 1;
        self.seq - 1
    }

    /// Counts steps, so that a text that spreads or matches without end stops.
    fn spend(&self, steps: usize) -> Result<(), Stop> {
        self.steps.set(self.steps.get() + steps);
        if self.steps.get() > MOST_STEPS {
            return Err(Stop::Unported("D2 that takes too long to evaluate".into()));
        }
        Ok(())
    }

    fn deeper(&mut self) -> Result<(), Stop> {
        self.depth += 1;
        if self.depth > DEEPEST {
            return Err(Stop::Unported("maps of D2 too deep in one another".into()));
        }
        self.spend(30)
    }

    fn fields_mut(&mut self, target: Target) -> &mut FieldsSaid {
        match target {
            Target::Obj(at) => &mut self.objs[at].fields,
            Target::Edge(at) => &mut self.edges[at].fields,
            Target::Branch(at) => &mut self.branches[at].fields,
            Target::Given => &mut self.given,
        }
    }

    fn fields(&self, target: Target) -> &FieldsSaid {
        match target {
            Target::Obj(at) => &self.objs[at].fields,
            Target::Edge(at) => &self.edges[at].fields,
            Target::Branch(at) => &self.branches[at].fields,
            Target::Given => &self.given,
        }
    }

    fn map(
        &mut self,
        statements: &[Rc<Statement>],
        scope: usize,
        outer: usize,
    ) -> Result<(), Stop> {
        self.deeper()?;
        let declares = |statement: &Statement| matches!(&statement.what, What::Key(path) if !path[0].quoted && js::lower(&path[0].text) == "vars");
        let mut vars = outer;
        if statements.iter().any(|one| declares(one)) {
            vars = self.vars.len();
            self.vars.push(Vars {
                parent: Some(outer),
                ..Vars::default()
            });
        }
        for statement in statements.iter().filter(|one| declares(one)) {
            let What::Key(path) = &statement.what else {
                continue;
            };
            if path.len() == 1 {
                self.define_vars(maps_of(statement), "", vars)?;
            } else {
                let inside = Statement {
                    what: What::Key(path[1..].to_vec()),
                    ..(**statement).clone()
                };
                self.define_vars(&[Rc::new(inside)], "", vars)?;
            }
        }
        let (globs, lazy) = (self.globs.len(), self.lazy.len());
        for statement in statements.iter().filter(|one| !declares(one)) {
            self.statement(statement, scope, vars)?;
        }
        // The block is read: its globs reach nothing made later.
        self.lazy.truncate(lazy);
        let until = self.seq;
        for glob in &mut self.globs[globs..] {
            glob.until.get_or_insert(until);
        }
        self.depth -= 1;
        Ok(())
    }

    fn define_vars(
        &mut self,
        statements: &[Rc<Statement>],
        prefix: &str,
        vars: usize,
    ) -> Result<(), Stop> {
        for statement in statements {
            self.spend(10)?;
            let What::Key(path) = &statement.what else {
                continue;
            };
            let name = format!("{prefix}{}", texts(path));
            // D2's own settings (`d2-config`, `d2-legend`): not drawn by us.
            if prefix.is_empty() && name.starts_with("d2-") {
                self.settings.insert(name);
                continue;
            }
            if let Some(map) = &statement.map {
                self.vars[vars].maps.insert(name.clone(), map.clone());
                self.define_vars(map, &format!("{name}."), vars)?;
            }
            if let Some(value @ (Value::Text { .. } | Value::Block { .. } | Value::Array(_))) =
                &statement.value
            {
                let said = self.said(value, vars, statement.line)?.text;
                self.vars[vars].values.insert(name, said);
            }
        }
        Ok(())
    }

    /// The scopes from one outwards.
    fn scopes(&self, vars: usize) -> impl Iterator<Item = &Vars> {
        std::iter::successors(Some(&self.vars[vars]), |at| {
            at.parent.map(|parent| &self.vars[parent])
        })
    }

    fn lookup(&self, vars: usize, name: &str) -> Option<&str> {
        let found = self.scopes(vars).find_map(|at| at.values.get(name));
        found.map(String::as_str)
    }

    fn lookup_map(&self, vars: usize, name: &str) -> Option<&Statements> {
        self.scopes(vars).find_map(|at| at.maps.get(name))
    }

    /// A text with its vars put in; in a block string a `${…}` that names none, or is escaped, stays
    /// as written. `(\\?)\$\{([^{}]*)\}`, each.
    fn substitute(
        &self,
        text: &str,
        vars: usize,
        line: usize,
        block: bool,
    ) -> Result<String, Stop> {
        let mut made = String::new();
        let mut rest = text;
        while let Some(at) = rest.find("${") {
            let inside = &rest[at + 2..];
            let end = inside.find(['{', '}']).unwrap_or(inside.len());
            if !inside[end..].starts_with('}') {
                // No name in brackets.
                made.push_str(&rest[..at + 2]);
                rest = inside;
                continue;
            }
            let name = trim(&inside[..end]);
            let escaped = rest[..at].ends_with('\\');
            made.push_str(&rest[..at]);
            let as_written = &rest[at..at + 2 + end + 1];
            match self.lookup(vars, name) {
                _ if block && escaped => made.push_str(as_written),
                Some(value) => made.push_str(value),
                None if block => made.push_str(as_written),
                None if self.lookup_map(vars, name).is_some() => {
                    return Err(Stop::at(
                        format!(
                            "The variable {name} is a map: it stands alone as a value, not in a text"
                        ),
                        line,
                    ));
                }
                None => {
                    return Err(Stop::at(
                        format!("No variable {name} is declared in vars"),
                        line,
                    ));
                }
            }
            if self.text.get() + made.len() > MOST_TEXT {
                return Err(Stop::Unported(
                    "vars of D2 that make too long a text".into(),
                ));
            }
            rest = &inside[end + 1..];
        }
        made.push_str(rest);
        self.text.set(self.text.get() + made.len());
        Ok(made)
    }

    /// The map of a variable given alone as a value, `jar: ${pot}`: read as a spread of it.
    fn spread_of(&self, value: Option<&Value>, vars: usize) -> Option<Statements> {
        let name = variable_alone(value)?;
        if self.lookup(vars, name).is_some() {
            return None;
        }
        self.lookup_map(vars, name).cloned()
    }

    fn said(&self, value: &Value, vars: usize, line: usize) -> Result<Said, Stop> {
        Ok(match value {
            Value::Text { text, vars: true } => {
                Said::text(self.substitute(text, vars, line, false)?)
            }
            Value::Text { text, .. } => Said::text(text.clone()),
            Value::Block { text, tag } => Said {
                text: self.substitute(&dedent(text), vars, line, true)?,
                tag: Some(tag.clone()),
                list: None,
            },
            Value::Array(items) => {
                let list: Vec<String> = items
                    .iter()
                    .map(|item| Ok(self.said(item, vars, line)?.text))
                    .collect::<Result<_, Stop>>()?;
                Said {
                    text: list.join("; "),
                    tag: None,
                    list: Some(list),
                }
            }
            _ => Said::text(String::new()),
        })
    }

    fn statement(
        &mut self,
        statement: &Rc<Statement>,
        scope: usize,
        vars: usize,
    ) -> Result<(), Stop> {
        self.spend(30)?;
        let (value, line) = (statement.value.as_ref(), statement.line);
        let path = match &statement.what {
            What::Spread(Value::Import(path)) => {
                self.imports.push(path.clone());
                return Ok(());
            }
            What::Spread(Value::Spread(name)) => {
                let Some(found) = self.lookup_map(vars, name).cloned() else {
                    return Err(Stop::at(format!("No map {name} is declared in vars"), line));
                };
                return self.map(&found, scope, vars);
            }
            // A filter says what a glob applies to; elsewhere it says nothing.
            What::Spread(_) | What::Filter { .. } => return Ok(()),
            What::Edges { ends, arrows } => {
                return self.connect(ends, arrows, scope, statement, vars);
            }
            What::Ref(what) => return self.refer(what, scope, statement, vars),
            What::Key(path) => path,
        };
        let head = &path[0];
        let word = if head.quoted {
            String::new()
        } else {
            js::lower(&head.text)
        };
        // `classes: { name: {…} }`, `classes.name: {…}`, `classes.name.style.fill: red`: the class
        // is the first key, the rest a setting of it.
        if word == "classes" {
            if path.len() > 1 {
                self.define_class(&path[1..], statement, vars);
            } else {
                for one in maps_of(statement) {
                    if let What::Key(path) = &one.what {
                        self.define_class(path, one, vars);
                    }
                }
            }
            return Ok(());
        }
        if let Some(board) = BOARDS.iter().position(|name| *name == word) {
            if let Some(named) = path.get(1) {
                self.boards[board].push(named.text.clone());
            } else {
                for one in maps_of(statement) {
                    if let What::Key(path) = &one.what {
                        self.boards[board].push(path[0].text.clone());
                    }
                }
            }
            return Ok(());
        }
        let keyword = setting_at(path, value);
        let keys = &path[..keyword.unwrap_or(path.len())];
        if let (Some(Value::Suspend(on)), None) = (value, keyword) {
            return self.suspend(scope, statement, keys, *on, vars);
        }
        if keys.iter().any(is_glob) {
            self.globs.push(Glob {
                scope,
                statement: statement.clone(),
                vars,
                until: None,
            });
            return Ok(());
        }
        let Some(keyword) = keyword else {
            if let Some(Value::Null) = value {
                if let Some(obj) = self.find(scope, keys, line)? {
                    self.drop(obj);
                }
                return Ok(());
            }
            let obj = self.resolve(scope, keys, line)?;
            if let Some(spread) = self.spread_of(value, vars) {
                self.map(&spread, obj, vars)?;
            } else if value.is_some() {
                self.setting(Target::Obj(obj), "label", value, &[], vars, line)?;
            }
            if let Some(map) = &statement.map {
                self.map(map, obj, vars)?;
            }
            return Ok(());
        };
        let target = if keyword == 0 {
            scope
        } else {
            self.resolve(scope, keys, line)?
        };
        let name = setting_name(&path[keyword..]);
        self.setting(
            Target::Obj(target),
            &name,
            value,
            maps_of(statement),
            vars,
            line,
        )
    }

    fn define_class(&mut self, path: &[Segment], statement: &Statement, vars: usize) {
        let class = Class {
            statements: statement.map.clone().unwrap_or_default(),
            value: statement.value.clone(),
            vars,
            rest: (path.len() > 1).then(|| setting_name(&path[1..])),
            line: statement.line,
        };
        self.classes
            .entry(js::lower(&path[0].text))
            .or_default()
            .push(Rc::new(class));
    }

    /// A setting of a box or a connection, by its path from its keyword on; a map below it adds to
    /// that path.
    fn setting(
        &mut self,
        target: Target,
        name: &str,
        value: Option<&Value>,
        map: &[Rc<Statement>],
        vars: usize,
        line: usize,
    ) -> Result<(), Stop> {
        self.deeper()?;
        let spread = self.spread_of(value, vars);
        let value = if spread.is_some() { None } else { value };
        match value {
            Some(Value::Null) => {
                let is_of_it = |key: &str| {
                    key.strip_prefix(name)
                        .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
                };
                self.fields_mut(target).retain(|key, _| !is_of_it(key));
                self.depth -= 1;
                return Ok(());
            }
            None => {}
            Some(Value::Import(path)) => self.imports.push(path.clone()),
            Some(Value::Spread(_)) => {
                return Err(Stop::at("A spread stands alone, not as a value", line));
            }
            Some(Value::Suspend(_)) => {
                return Err(Stop::at(
                    "suspend and unsuspend are said of a box or of a connection referred to, not of a setting",
                    line,
                ));
            }
            Some(value) => {
                let said = self.said(value, vars, line)?;
                // A grid map names the boxes in it: each is made where the map is written, as D2 does.
                let cells = match (value, name, target) {
                    (Value::Block { .. }, "grid-map" | "layout.map", Target::Obj(obj)) => {
                        Some((obj, grid_cells(&said.text)))
                    }
                    _ => None,
                };
                self.fields_mut(target).insert(name.to_owned(), said);
                if let Some((obj, cells)) = cells {
                    self.spend(cells.len())?;
                    for cell in cells {
                        self.resolve(obj, &[cell], line)?;
                    }
                }
            }
        }
        for one in spread.iter().flat_map(|spread| spread.iter()).chain(map) {
            match &one.what {
                What::Filter { .. } => {}
                What::Key(path) => {
                    let name = format!("{name}.{}", setting_name(path));
                    self.spend(name.len() / 10)?;
                    self.setting(
                        target,
                        &name,
                        one.value.as_ref(),
                        maps_of(one),
                        vars,
                        one.line,
                    )?;
                }
                _ => return Err(Stop::at(format!("Expected a setting of {name}"), one.line)),
            }
        }
        self.depth -= 1;
        Ok(())
    }

    /// One key further down from a box: the box around it, the one there is, or none yet.
    fn step(&self, at: usize, segment: &Segment, line: usize) -> Result<Option<usize>, Stop> {
        if is_around(segment) {
            let Some(parent) = self.objs[at].parent else {
                return Err(Stop::at(
                    "Nothing is around the top to refer to with _",
                    line,
                ));
            };
            return Ok(Some(parent));
        }
        if is_keyword(segment) && !is_layout_name(segment) {
            return Err(Stop::at(
                format!("\"{}\" is a setting of D2, not a box", segment.text),
                line,
            ));
        }
        let lower = js::lower(&segment.text);
        Ok(self.objs[at].children.get(&lower).copied())
    }

    /// The box at a path from a container, made when it is not there.
    fn resolve(&mut self, scope: usize, path: &[Segment], line: usize) -> Result<usize, Stop> {
        let mut at = scope;
        for segment in path {
            if let Some(found) = self.step(at, segment, line)? {
                at = found;
                continue;
            }
            let depth = self.objs[at].depth + 1;
            if depth > DEEPEST_BOX {
                return Err(Stop::Unported("boxes of D2 too deep in one another".into()));
            }
            let lower = js::lower(&segment.text);
            let made = self.objs.len();
            let seq = self.next();
            self.objs.push(Obj {
                key: segment.text.clone(),
                lower: lower.clone(),
                parent: Some(at),
                children: IndexMap::new(),
                fields: IndexMap::new(),
                seq,
                deleted: false,
                suspended: false,
                depth,
            });
            self.objs[at].children.insert(lower, made);
            self.connect_lazily(made)?;
            at = made;
        }
        Ok(at)
    }

    /// The box at a path from a container, if it is there.
    fn find(&self, scope: usize, path: &[Segment], line: usize) -> Result<Option<usize>, Stop> {
        let mut at = scope;
        for segment in path {
            match self.step(at, segment, line)? {
                Some(found) => at = found,
                None => return Ok(None),
            }
        }
        Ok(Some(at))
    }

    /// A box taken away, with all inside it.
    fn drop(&mut self, obj: usize) {
        let Some(parent) = self.objs[obj].parent else {
            return;
        };
        let lower = self.objs[obj].lower.clone();
        self.objs[parent].children.shift_remove(&lower);
        let mut gone = vec![obj];
        while let Some(at) = gone.pop() {
            self.objs[at].deleted = true;
            gone.extend(self.objs[at].children.values());
        }
    }

    /// The boxes under a container that a path with globs matches.
    fn matched(&self, scope: usize, path: &[Segment]) -> Result<Vec<usize>, Stop> {
        let (found, seen) = Way::new(path).found(&self.objs, scope);
        self.spend(seen)?;
        Ok(found)
    }

    /// The boxes at the ends of a connection: each of them for a glob, and for one with `**` each
    /// without boxes inside.
    fn ends(
        &mut self,
        scope: usize,
        path: &Path,
        line: usize,
        make: bool,
    ) -> Result<Vec<usize>, Stop> {
        if !path.iter().any(is_glob) {
            return Ok(if make {
                vec![self.resolve(scope, path, line)?]
            } else {
                self.find(scope, path, line)?.into_iter().collect()
            });
        }
        let deep = path.iter().any(is_deep);
        let mut found = self.matched(scope, path)?;
        found.retain(|obj| !deep || self.objs[*obj].children.is_empty());
        Ok(found)
    }

    fn connect(
        &mut self,
        given: &[End],
        arrows: &[Arrow],
        scope: usize,
        statement: &Rc<Statement>,
        vars: usize,
    ) -> Result<(), Stop> {
        let Some(paths) = given.iter().map(is_plain).collect::<Option<Vec<_>>>() else {
            return self.branch(given, arrows, scope, statement, vars);
        };
        let ends = paths
            .iter()
            .map(|path| self.ends(scope, path, statement.line, true))
            .collect::<Result<Vec<_>, _>>()?;
        let glob = given.iter().any(has_glob);
        for (i, arrow) in arrows.iter().enumerate() {
            for a in &ends[i] {
                for b in &ends[i + 1] {
                    self.join(*a, *b, *arrow, glob, scope, statement, vars)?;
                }
            }
        }
        if glob {
            self.lazy.push(Rc::new(LazyEdges {
                scope,
                paths: paths.into_iter().cloned().collect(),
                arrows: arrows.to_vec(),
                statement: statement.clone(),
                vars,
            }));
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn join(
        &mut self,
        a: usize,
        b: usize,
        arrow: Arrow,
        glob: bool,
        scope: usize,
        statement: &Statement,
        vars: usize,
    ) -> Result<(), Stop> {
        if glob && a == b {
            return Ok(());
        }
        if self.edges.len() >= MOST_EDGES {
            return Err(Stop::Unported(
                "more connections than the core makes".into(),
            ));
        }
        let (arrow, over) = kept(arrow);
        let (from, to) = if over { (b, a) } else { (a, b) };
        let seq = self.next();
        self.edges.push(Edge {
            scope,
            from,
            to,
            arrow,
            fields: IndexMap::new(),
            seq,
            deleted: false,
            suspended: false,
        });
        let edge = Target::Edge(self.edges.len() - 1);
        let (value, map) = (statement.value.as_ref(), maps_of(statement));
        self.on_edge(edge, value, map, statement.line, vars, None)
    }

    /// A chain with a connection at an end: between two boxes a connection, at a connection a branch
    /// of D2 master.
    fn branch(
        &mut self,
        given: &[End],
        arrows: &[Arrow],
        scope: usize,
        statement: &Statement,
        vars: usize,
    ) -> Result<(), Stop> {
        let line = statement.line;
        if given.iter().any(has_glob) {
            return Err(Stop::at(
                "A connection to a connection names its boxes, without globs",
                line,
            ));
        }
        let ends = given
            .iter()
            .map(|end| {
                Ok(match end {
                    End::Path(path) => BranchEnd::Obj(self.resolve(scope, path, line)?),
                    End::Edge(named) => BranchEnd::Edge {
                        scope,
                        named: named.clone(),
                    },
                })
            })
            .collect::<Result<Vec<_>, Stop>>()?;
        for (i, arrow) in arrows.iter().enumerate() {
            let (a, b) = (&ends[i], &ends[i + 1]);
            if let (BranchEnd::Obj(a), BranchEnd::Obj(b)) = (a, b) {
                self.join(*a, *b, *arrow, false, scope, statement, vars)?;
                continue;
            }
            let (arrow, over) = kept(*arrow);
            let (from, to) = if over { (b, a) } else { (a, b) };
            self.branches.push(Branch {
                from: from.clone(),
                to: to.clone(),
                arrow,
                fields: IndexMap::new(),
                line,
                deleted: false,
                suspended: false,
            });
            let branch = Target::Branch(self.branches.len() - 1);
            let (value, map) = (statement.value.as_ref(), maps_of(statement));
            self.on_edge(branch, value, map, line, vars, None)?;
        }
        Ok(())
    }

    /// The connections to connections still there once the board is read, each connection named
    /// found as D2 does then.
    fn settle_branches(&mut self) -> Result<(), Stop> {
        let is_there =
            |end: &BranchEnd| !matches!(end, BranchEnd::Obj(obj) if self.objs[*obj].deleted);
        for branch in &self.branches {
            if branch.deleted
                || branch.suspended
                || !is_there(&branch.from)
                || !is_there(&branch.to)
            {
                continue;
            }
            let found = |end: &BranchEnd| {
                Ok::<_, Stop>(match end {
                    BranchEnd::Obj(_) => None,
                    BranchEnd::Edge { scope, named } => {
                        Some(self.referred(&Plain::named(named), *scope, branch.line)?[0])
                    }
                })
            };
            let (from, to) = (found(&branch.from)?, found(&branch.to)?);
            if from == to {
                return Err(Stop::at(
                    "A connection to a connection joins two different connections",
                    branch.line,
                ));
            }
            self.branched += 1;
        }
        Ok(())
    }

    /// The keys from the top down to where a path from a container leads: a box not made yet has its
    /// place too.
    fn place_of(&self, scope: usize, paths: [&Path; 2]) -> Vec<String> {
        let mut keys = Vec::new();
        let mut at = scope;
        while let Some(parent) = self.objs[at].parent {
            keys.push(self.objs[at].lower.clone());
            at = parent;
        }
        keys.reverse();
        for segment in paths.into_iter().flatten() {
            if is_around(segment) {
                keys.pop();
            } else {
                keys.push(js::lower(&segment.text));
            }
        }
        keys
    }

    /// Whether two ends of connections to connections are the same: the same box, or the same
    /// connection named.
    fn same_end(&self, a: &BranchEnd, b: &BranchEnd) -> bool {
        let (a, b) = match (a, b) {
            (BranchEnd::Obj(a), BranchEnd::Obj(b)) => return a == b,
            (
                BranchEnd::Edge { scope, named },
                BranchEnd::Edge {
                    scope: other,
                    named: name,
                },
            ) => ((*scope, named), (*other, name)),
            _ => return false,
        };
        let ends = |(scope, named): (usize, &Rc<Named>)| {
            let from = self.place_of(scope, [&named.scope, &named.from]);
            let to = self.place_of(scope, [&named.scope, &named.to]);
            match kept(named.arrow) {
                (kind, true) => (kind, to, from),
                (kind, false) => (kind, from, to),
            }
        };
        let ((x, from, to), (y, start, end)) = (ends(a), ends(b));
        a.1.index == b.1.index
            && x == y
            && (from == start && to == end || x != Arrow::On && from == end && to == start)
    }

    /// The connections to connections between two ends, as a reference names them.
    fn branches_between(&self, a: &BranchEnd, b: &BranchEnd, arrow: Arrow) -> Vec<usize> {
        let (kind, over) = kept(arrow);
        let (from, to) = if over { (b, a) } else { (a, b) };
        (0..self.branches.len())
            .filter(|at| {
                let branch = &self.branches[*at];
                !branch.deleted
                    && branch.arrow == kind
                    && (self.same_end(&branch.from, from) && self.same_end(&branch.to, to)
                        || kind != Arrow::On
                            && self.same_end(&branch.from, to)
                            && self.same_end(&branch.to, from))
            })
            .collect()
    }

    /// A box just made, connected by the globs of connections whose blocks are being read, as D2 does.
    fn connect_lazily(&mut self, made: usize) -> Result<(), Stop> {
        for at in 0..self.lazy.len() {
            let lazy = self.lazy[at].clone();
            let line = lazy.statement.line;
            let fits = |board: &Board, path: &Path| {
                path.iter().any(is_glob)
                    && Way::new(path).matches_end(&board.objs, lazy.scope, made)
            };
            for (i, arrow) in lazy.arrows.iter().enumerate() {
                self.spend(1)?;
                let (here, there) = (&lazy.paths[i], &lazy.paths[i + 1]);
                if fits(self, here) {
                    for b in self.ends(lazy.scope, there, line, false)? {
                        self.join(
                            made,
                            b,
                            *arrow,
                            true,
                            lazy.scope,
                            &lazy.statement,
                            lazy.vars,
                        )?;
                    }
                }
                if fits(self, there) {
                    for a in self.ends(lazy.scope, here, line, false)? {
                        self.join(
                            a,
                            made,
                            *arrow,
                            true,
                            lazy.scope,
                            &lazy.statement,
                            lazy.vars,
                        )?;
                    }
                }
            }
        }
        Ok(())
    }

    /// What a statement says of a connection: its label, its settings; `rest` the setting it is about.
    fn on_edge(
        &mut self,
        edge: Target,
        value: Option<&Value>,
        map: &[Rc<Statement>],
        line: usize,
        vars: usize,
        rest: Option<&str>,
    ) -> Result<(), Stop> {
        if let Some(rest) = rest {
            return self.setting(edge, rest, value, map, vars, line);
        }
        match value {
            Some(Value::Null) => {
                match edge {
                    Target::Edge(at) => self.edges[at].deleted = true,
                    Target::Branch(at) => self.branches[at].deleted = true,
                    _ => {}
                }
                return Ok(());
            }
            Some(Value::Suspend(_)) => {
                return Err(Stop::at(
                    "A connection is suspended where it is referred to: (a -> b)[0]: suspend",
                    line,
                ));
            }
            _ => {}
        }
        let spread = self.spread_of(value, vars);
        if value.is_some() && spread.is_none() {
            self.setting(edge, "label", value, &[], vars, line)?;
        }
        for one in spread.iter().flat_map(|spread| spread.iter()).chain(map) {
            match &one.what {
                What::Filter { .. } => {}
                What::Key(path) if is_keyword(&path[0]) => {
                    let (name, value) = (setting_name(path), one.value.as_ref());
                    self.setting(edge, &name, value, maps_of(one), vars, one.line)?;
                }
                _ => {
                    return Err(Stop::at(
                        "A connection holds settings only, no boxes",
                        one.line,
                    ));
                }
            }
        }
        Ok(())
    }

    fn refer(
        &mut self,
        said: &Reference,
        scope: usize,
        statement: &Rc<Statement>,
        vars: usize,
    ) -> Result<(), Stop> {
        let line = statement.line;
        if said.rest.first().is_some_and(|first| !is_keyword(first)) {
            return Err(Stop::at("A connection holds settings only, no boxes", line));
        }
        let Some(what) = Plain::of(said) else {
            return self.refer_branch(said, scope, statement, vars);
        };
        if let (Some(Value::Suspend(on)), true) = (&statement.value, said.rest.is_empty()) {
            let mut found = Vec::new();
            let filters = filters_of(statement);
            let named = if what.has_glob() {
                self.match_edges(scope, &what, line)?
            } else {
                self.referred(&what, scope, line)?
            };
            for edge in named {
                if self.passes(Target::Edge(edge), &filters, vars, scope, None)? {
                    found.push(edge);
                }
            }
            for edge in &found {
                self.edges[*edge].suspended = *on;
                // An edge brought back brings back its ends and what they are in.
                if !on {
                    for end in [self.edges[*edge].from, self.edges[*edge].to] {
                        let mut at = end;
                        while let Some(parent) = self.objs[at].parent {
                            self.objs[at].suspended = false;
                            at = parent;
                        }
                    }
                }
            }
            if let Some(map) = &statement.map {
                for edge in found {
                    self.on_edge(Target::Edge(edge), None, map, line, vars, None)?;
                }
            }
            return Ok(());
        }
        if what.has_glob() {
            self.globs.push(Glob {
                scope,
                statement: statement.clone(),
                vars,
                until: None,
            });
            return Ok(());
        }
        let rest = (!said.rest.is_empty()).then(|| setting_name(&said.rest));
        for edge in self.referred(&what, scope, line)? {
            let (value, map) = (statement.value.as_ref(), maps_of(statement));
            self.on_edge(Target::Edge(edge), value, map, line, vars, rest.as_deref())?;
        }
        Ok(())
    }

    /// A connection to a connection referred to, `((a -> b)[0] -> c)[0]`: what is said of it goes
    /// with it.
    fn refer_branch(
        &mut self,
        what: &Reference,
        scope: usize,
        statement: &Statement,
        vars: usize,
    ) -> Result<(), Stop> {
        let line = statement.line;
        if what.scope.iter().any(is_glob) || has_glob(&what.from) || has_glob(&what.to) {
            return Err(Stop::at(
                "A connection to a connection names its boxes, without globs",
                line,
            ));
        }
        let found = match self.find(scope, &what.scope, line)? {
            None => Vec::new(),
            Some(at) => {
                let end = |end: &End| {
                    Ok::<_, Stop>(match end {
                        End::Path(path) => self.find(at, path, line)?.map(BranchEnd::Obj),
                        End::Edge(named) => Some(BranchEnd::Edge {
                            scope: at,
                            named: named.clone(),
                        }),
                    })
                };
                let (from, to) = (end(&what.from)?, end(&what.to)?);
                match (from, to) {
                    (Some(from), Some(to)) => self.branches_between(&from, &to, what.arrow),
                    _ => Vec::new(),
                }
            }
        };
        let chosen = chosen(found, what.index);
        if what.index != Index::All && chosen.is_empty() {
            return Err(Stop::at(
                format!(
                    "No connection ({} {} {})[{}] to refer to",
                    end_text(&what.from),
                    what.arrow.said(),
                    end_text(&what.to),
                    index_text(what.index)
                ),
                line,
            ));
        }
        let rest = (!what.rest.is_empty()).then(|| setting_name(&what.rest));
        for branch in chosen {
            let target = Target::Branch(branch);
            match (&statement.value, &rest) {
                (Some(Value::Suspend(on)), None) => {
                    self.branches[branch].suspended = *on;
                    if let Some(map) = &statement.map {
                        self.on_edge(target, None, map, line, vars, None)?;
                    }
                }
                (value, rest) => {
                    let (value, map) = (value.as_ref(), maps_of(statement));
                    self.on_edge(target, value, map, line, vars, rest.as_deref())?;
                }
            }
        }
        Ok(())
    }

    /// The connections a reference without globs names.
    fn referred(&self, what: &Plain, scope: usize, line: usize) -> Result<Vec<usize>, Stop> {
        let mut ends = (None, None);
        if let Some(at) = self.find(scope, what.scope, line)? {
            ends = (
                self.find(at, what.from, line)?,
                self.find(at, what.to, line)?,
            );
        }
        let found = match ends {
            (Some(from), Some(to)) => {
                self.spend(self.edges.len())?;
                Some(chosen(self.edges_between(from, to, what.arrow), what.index))
            }
            _ => None,
        };
        match found {
            Some(found) if !found.is_empty() || what.index == Index::All => Ok(found),
            _ => Err(Stop::at(
                format!(
                    "No connection ({} {} {})[{}] to refer to",
                    texts(what.from),
                    what.arrow.said(),
                    texts(what.to),
                    index_text(what.index)
                ),
                line,
            )),
        }
    }

    /// The connections a reference with globs names, as they are now.
    fn match_edges(&self, scope: usize, what: &Plain, line: usize) -> Result<Vec<usize>, Stop> {
        let (from, to) = (Way::new(what.from), Way::new(what.to));
        let kind = kept(what.arrow).0;
        let mut all = Vec::new();
        for container in self.match_scope(scope, what.scope, line)? {
            self.spend(self.edges.len())?;
            let found = (0..self.edges.len())
                .filter(|at| {
                    let edge = &self.edges[*at];
                    !edge.deleted
                        && edge.arrow == kind
                        && from.matches_end(&self.objs, container, edge.from)
                        && to.matches_end(&self.objs, container, edge.to)
                })
                .collect();
            all.extend(chosen(found, what.index));
        }
        Ok(all)
    }

    /// `suspend` or `unsuspend` said of boxes: of those a glob finds now, not of boxes made later.
    fn suspend(
        &mut self,
        scope: usize,
        statement: &Statement,
        keys: &[Segment],
        on: bool,
        vars: usize,
    ) -> Result<(), Stop> {
        let line = statement.line;
        if !keys.iter().any(is_glob) {
            let obj = self.resolve(scope, keys, line)?;
            self.objs[obj].suspended = on;
            return match &statement.map {
                Some(map) => self.map(map, obj, vars),
                None => Ok(()),
            };
        }
        let filters = filters_of(statement);
        let mut found = Vec::new();
        for obj in self.matched(scope, keys)? {
            if self.passes(Target::Obj(obj), &filters, vars, scope, None)? {
                found.push(obj);
            }
        }
        for obj in found {
            self.objs[obj].suspended = on;
        }
        if statement.map.is_some() {
            self.globs.push(Glob {
                scope,
                statement: Rc::new(Statement {
                    value: None,
                    ..statement.clone()
                }),
                vars,
                until: None,
            });
        }
        Ok(())
    }

    /// Whether a box or a connection passes a glob's filters, by what it says now and, under that,
    /// what earlier globs gave.
    fn passes(
        &self,
        target: Target,
        filters: &[Filter],
        vars: usize,
        scope: usize,
        given: Option<&GivenByGlobs>,
    ) -> Result<bool, Stop> {
        for filter in filters {
            self.spend(5)?;
            let said = match &filter.value {
                Some(value) => self.said(value, vars, filter.line)?,
                None => Said::text("true".to_owned()),
            };
            let wanted: Vec<String> = said.each().iter().map(|one| js::lower(trim(one))).collect();
            let head = &filter.path[0];
            // The filters of D2 that are no keywords: a box without boxes, its depth, whether a
            // connection names it, a connection's ends.
            let is_setting = is_keyword(head)
                || !head.quoted
                    && matches!(
                        js::lower(&head.text).as_str(),
                        "leaf" | "level" | "connected" | "src" | "dst"
                    );
            let holds = if is_setting {
                let key = setting_name(&filter.path);
                self.holds(target, &key, &wanted, scope, given)?
            } else if let Target::Obj(obj) = target {
                // A key that is no setting names a box inside: the filter is about its label.
                match self.find(obj, &filter.path, filter.line)? {
                    Some(inside) => {
                        self.holds(Target::Obj(inside), "label", &wanted, scope, given)?
                    }
                    None => false,
                }
            } else {
                false
            };
            if holds == filter.not {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Whether a filter of a glob holds for a box or a connection: a setting said so (one of a list,
    /// as of classes), or a box without boxes (`leaf`).
    fn holds(
        &self,
        target: Target,
        key: &str,
        wanted: &[String],
        scope: usize,
        given: Option<&GivenByGlobs>,
    ) -> Result<bool, Stop> {
        let wants = |one: &str| wanted.iter().any(|want| want == one);
        let field = |target: Target, key: &str| {
            self.fields(target)
                .get(key)
                .or_else(|| given?.get(&target)?.get(key))
        };
        if let Target::Obj(at) = target {
            let obj = &self.objs[at];
            match key {
                "leaf" => {
                    return Ok(wants(if obj.children.is_empty() {
                        "true"
                    } else {
                        "false"
                    }));
                }
                "level" => return Ok(wants(&obj.depth.saturating_sub(1).to_string())),
                "connected" => {
                    self.spend(self.edges.len())?;
                    let is_named = self
                        .edges
                        .iter()
                        .any(|edge| edge.from == at || edge.to == at);
                    return Ok(wants(if is_named { "true" } else { "false" }));
                }
                // A box without a label is filtered by its key, as D2 names it.
                "label" if field(target, "label").is_none() => return Ok(wants(&obj.lower)),
                _ => {}
            }
        }
        // A connection's end: the box at a path from the glob's container, or what the box says.
        if let Target::Edge(at) = target {
            let (head, rest) = key.split_once('.').unwrap_or((key, ""));
            let edge = &self.edges[at];
            let end = match head {
                "src" => Some(edge.from),
                "dst" => Some(edge.to),
                _ => None,
            };
            if let Some(end) = end {
                if key.len() > head.len() {
                    return self.holds(Target::Obj(end), rest, wanted, scope, given);
                }
                let mut keys = Vec::new();
                let mut at = Some(end);
                while let Some(obj) = at.filter(|obj| *obj != scope) {
                    keys.push(self.objs[obj].lower.as_str());
                    at = self.objs[obj].parent;
                }
                keys.reverse();
                let place = keys.join(".");
                return Ok(wanted.iter().any(|one| {
                    let parts: Vec<&str> = one.split('.').map(trim).collect();
                    parts.join(".") == place
                }));
            }
        }
        Ok(field(target, key)
            .is_some_and(|has| has.each().iter().any(|one| wants(&js::lower(trim(one))))))
    }

    /// Every box made under one, in the order made: a container before what is in it.
    pub(super) fn all_under(&self, obj: usize) -> Vec<usize> {
        let mut all: Vec<usize> = Vec::new();
        let mut open = vec![obj];
        while let Some(at) = open.pop() {
            all.extend(self.objs[at].children.values());
            open.extend(self.objs[at].children.values());
        }
        all.sort_by_key(|obj| self.objs[*obj].seq);
        all
    }

    /// What `suspend` left suspended, taken away: a box with all inside it, a connection.
    fn drop_suspended(&mut self) {
        for obj in self.all_under(ROOT) {
            if self.objs[obj].suspended && !self.objs[obj].deleted {
                self.drop(obj);
            }
        }
        for edge in &mut self.edges {
            edge.deleted |= edge.suspended;
        }
    }

    fn edges_between(&self, a: usize, b: usize, arrow: Arrow) -> Vec<usize> {
        let (kind, over) = kept(arrow);
        let (from, to) = if over { (b, a) } else { (a, b) };
        (0..self.edges.len())
            .filter(|at| {
                let edge = &self.edges[*at];
                !edge.deleted
                    && edge.arrow == kind
                    && (edge.from == from && edge.to == to
                        || kind != Arrow::On && edge.from == to && edge.to == from)
            })
            .collect()
    }

    /// The settings a statement of a class or a glob gives, in a map of their own.
    fn given(
        &mut self,
        statements: &[Rc<Statement>],
        value: Option<&Value>,
        vars: usize,
        line: usize,
        rest: Option<&str>,
    ) -> Result<FieldsSaid, Stop> {
        if let Some(rest) = rest {
            self.setting(Target::Given, rest, value, statements, vars, line)?;
            return Ok(std::mem::take(&mut self.given));
        }
        let spread = self.spread_of(value, vars);
        if spread.is_none() && !matches!(value, None | Some(Value::Null)) {
            self.setting(Target::Given, "label", value, &[], vars, line)?;
        }
        for one in spread
            .iter()
            .flat_map(|spread| spread.iter())
            .chain(statements)
        {
            self.spend(5)?;
            if let What::Key(path) = &one.what
                && is_keyword(&path[0])
            {
                let (name, value) = (setting_name(path), one.value.as_ref());
                self.setting(Target::Given, &name, value, maps_of(one), vars, one.line)?;
            }
        }
        Ok(std::mem::take(&mut self.given))
    }

    /// D2's classes: their settings under a box's own and over what globs gave, a later class over an
    /// earlier one.
    fn apply_classes(&mut self, from_globs: &HashMap<Target, HashSet<String>>) -> Result<(), Stop> {
        let targets: Vec<Target> = self
            .all_under(ROOT)
            .into_iter()
            .map(Target::Obj)
            .chain((0..self.edges.len()).map(Target::Edge))
            .collect();
        for target in targets {
            let Some(said) = self.fields(target).get("class") else {
                continue;
            };
            let mut from_classes = FieldsSaid::new();
            for name in said.each().to_vec() {
                let class = self.classes.get(&js::lower(trim(&name)));
                for part in class.cloned().unwrap_or_default() {
                    let (value, rest) = (part.value.as_ref(), part.rest.as_deref());
                    from_classes.extend(self.given(
                        &part.statements,
                        value,
                        part.vars,
                        part.line,
                        rest,
                    )?);
                }
            }
            let globs = from_globs.get(&target);
            let fields = self.fields_mut(target);
            for (key, value) in from_classes {
                if !fields.contains_key(&key) || globs.is_some_and(|keys| keys.contains(&key)) {
                    fields.insert(key, value);
                }
            }
        }
        Ok(())
    }

    /// Globs: their settings under what a box or a connection says itself, a later glob over an
    /// earlier one; the keys each gave.
    fn apply_globs(&mut self) -> Result<HashMap<Target, HashSet<String>>, Stop> {
        let mut given = GivenByGlobs::new();
        for glob in std::mem::take(&mut self.globs) {
            let (scope, statement, vars) = (glob.scope, &glob.statement, glob.vars);
            let filters = filters_of(statement);
            let supported = filters.iter().all(|filter| {
                matches!(
                    filter.value,
                    None | Some(Value::Text { .. } | Value::Array(_) | Value::Block { .. })
                )
            });
            let value = statement.value.as_ref();
            let (path, keyword) = match &statement.what {
                What::Ref(what) => (&what.rest, 0),
                What::Key(path) => (path, setting_at(path, value).unwrap_or(path.len())),
                _ => continue,
            };
            let rest = (keyword < path.len()).then(|| setting_name(&path[keyword..]));
            let (map, line) = (maps_of(statement), statement.line);
            if !supported {
                self.globs_not_applied += 1;
                let gives = self.given(map, value, vars, line, rest.as_deref())?;
                self.glob_settings_not_applied.extend(gives.into_keys());
                continue;
            }
            let until = glob.until.unwrap_or(usize::MAX);
            let targets: Vec<Target> = match &statement.what {
                What::Ref(what) => {
                    let what = Plain::of(what).expect("a glob refers to connections between boxes");
                    let mut found = self.match_edges(scope, &what, line)?;
                    found.retain(|edge| self.edges[*edge].seq < until);
                    found.into_iter().map(Target::Edge).collect()
                }
                _ => {
                    let mut found = self.matched(scope, &path[..keyword])?;
                    found.retain(|obj| self.objs[*obj].seq < until);
                    found.into_iter().map(Target::Obj).collect()
                }
            };
            for target in targets {
                if self.passes(target, &filters, vars, scope, Some(&given))? {
                    let gives = self.given(map, value, vars, line, rest.as_deref())?;
                    given.entry(target).or_default().extend(gives);
                }
            }
        }
        let mut gave = HashMap::new();
        for (target, said) in given {
            let fields = self.fields_mut(target);
            let mut keys = HashSet::new();
            for (key, value) in said {
                if !fields.contains_key(&key) {
                    fields.insert(key.clone(), value);
                    keys.insert(key);
                }
            }
            gave.insert(target, keys);
        }
        Ok(gave)
    }

    fn match_scope(&self, scope: usize, path: &Path, line: usize) -> Result<Vec<usize>, Stop> {
        if path.is_empty() {
            return Ok(vec![scope]);
        }
        if path.iter().any(is_glob) {
            return self.matched(scope, path);
        }
        Ok(self.find(scope, path, line)?.into_iter().collect())
    }
}
