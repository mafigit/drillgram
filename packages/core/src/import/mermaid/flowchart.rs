//! A flowchart of Mermaid's (`diagram/flowchart.ts`): every node a box, every subgraph a box with
//! its nodes inside it, every arrow a connection; shapes, fills, colours and dashes where Drillgram
//! has them, the rest counted. The reference holds this diagram against no rules at its end.

use std::collections::HashMap;

use indexmap::{IndexMap, IndexSet};
use serde_json::Value;

use super::text::{Properties, ends_in_code, label as plain, without_directives};
use super::{DEEPEST, Made, front_matter, no_deeper, other_way};
use crate::import::colours::{nearest_fill_colour, nearest_line_colour};
use crate::import::pattern::{give_up, pattern};
use crate::import::report::{Accessible, became, left_out};
use crate::import::{Fields, Stop, Taken, id_from, quoted_start};
use crate::js::{collapse_spaces, is_space, lower, trim};

/// `LINE_STATEMENT`: what ends at the end of its line only, for what it says may hold a `;`.
fn is_line_statement(text: &str) -> bool {
    pattern!(r"^(?:style|classDef|linkStyle|click|accTitle|accDescr)\b").test(text)
}

/// `statements`: each statement with the line it starts on.
fn statements(text: &str) -> Result<Vec<(String, usize)>, Stop> {
    let mut found: Vec<(String, usize)> = Vec::new();
    let mut current = String::new();
    // Whether the statement so far says anything: `current.trim() !== ''`.
    let mut says = false;
    let mut start = 1;
    let mut line = 1;
    let mut quote: Option<char> = None;
    let mut quote_line = 1;
    let mut braces = 0_usize;
    let mut at = 0;
    let mut close = |current: &mut String, says: &mut bool, start: usize| {
        if *says {
            found.push((trim(current).to_owned(), start));
        }
        current.clear();
        *says = false;
    };
    while let Some(c) = text[at..].chars().next() {
        let here = at;
        at += c.len_utf8();
        if !says && quote.is_none() && braces == 0 {
            start = line;
            // A statement of a line: to its end, an `accDescr { … }` to its brace.
            let rest = &text[here..];
            if !is_space(c) && is_line_statement(rest) {
                let block = if pattern!(r"^accDescr\s*\{").test(rest) {
                    rest.find('}')
                } else {
                    None
                };
                let end = block
                    .map(|at| at + 1)
                    .or_else(|| rest.find('\n'))
                    .unwrap_or(rest.len());
                let mut said = &rest[..end];
                line += said.matches('\n').count();
                at = here + end;
                if block.is_none() {
                    said = pattern!(r"\s%%.*$")
                        .exec(said)
                        .map_or(said, |comment| &said[..comment.start()]);
                }
                let said = trim(said);
                current.push_str(trim(said.strip_suffix(';').unwrap_or(said)));
                // The reference keeps it even when it says nothing.
                says = true;
                close(&mut current, &mut says, start);
                continue;
            }
        }
        if quote.is_some() {
            line += usize::from(c == '\n');
            if quote == Some(c) {
                quote = None;
            }
            current.push(c);
            says |= !is_space(c);
            continue;
        }
        if c == '"' || (c == '\'' && braces > 0) {
            quote = Some(c);
            quote_line = line;
            current.push(c);
            says = true;
            continue;
        }
        if c == '%' && text[at..].starts_with('%') {
            at += text[at..].find('\n').unwrap_or(text.len() - at);
            continue;
        }
        if c == '@' && text[at..].starts_with('{') {
            braces += 1;
        } else if c == '}' && braces > 0 {
            braces -= 1;
        }
        if c == '\n' {
            line += 1;
            if braces > 0 {
                current.push(c);
                continue;
            }
            // A chain goes on on the next line when that line starts with an arrow.
            let next = trim(text[at..].split('\n').next().unwrap_or(""));
            if says
                && pattern!(r"^(?:[<ox]?(?:--|==|-\.|~~~)|&)").test(next)
                && !is_line_statement(trim(&current))
            {
                current.push(' ');
                continue;
            }
            close(&mut current, &mut says, start);
            continue;
        }
        if c == ';' && braces == 0 && !ends_in_code(&current) {
            close(&mut current, &mut says, start);
            continue;
        }
        current.push(c);
        says |= !is_space(c);
    }
    if quote.is_some() {
        return Err(Stop::at("A text in quotes is not closed", quote_line));
    }
    close(&mut current, &mut says, start);
    Ok(found)
}

/// `SHAPES`: how a node's label is wrapped, the longest opening first, and the shape each closing
/// gives the node.
type Closing = (&'static str, Option<&'static str>);
const SHAPES: &[(&str, &[Closing])] = &[
    ("(((", &[(")))", Some("doubleCircle"))]),
    ("([", &[("])", Some("stadium"))]),
    ("[[", &[("]]", Some("subroutine"))]),
    ("[(", &[(")]", Some("cylinder"))]),
    ("((", &[("))", Some("circle"))]),
    ("{{", &[("}}", Some("hexagon"))]),
    (
        "[/",
        &[("/]", Some("parallelogram")), ("\\]", Some("trapezoid"))],
    ),
    (
        "[\\",
        &[("\\]", Some("leanLeft")), ("/]", Some("invTrapezoid"))],
    ),
    (">", &[("]", Some("odd"))]),
    ("[", &[("]", None)]),
    ("(", &[(")", None)]),
    ("{", &[("}", Some("diamond"))]),
];

/// `NAMED`: the shapes a node is given by name (`a@{ shape: cyl }`), under every name Mermaid has
/// for each. `plain`: a box without a shape.
const NAMED: &[(&str, &str)] = &[
    (
        "plain",
        "rect proc process rectangle rounded event fork join",
    ),
    ("hourglass", "hourglass collate"),
    ("bolt", "bolt com-link lightning-bolt"),
    ("person", "person"),
    ("stadium", "stadium pill terminal"),
    (
        "subroutine",
        "fr-rect framed-rectangle subproc subprocess subroutine",
    ),
    ("cylinder", "cyl cylinder database db"),
    ("queue", "h-cyl das horizontal-cylinder"),
    ("disk", "lin-cyl disk lined-cylinder"),
    ("circle", "circle circ sm-circ small-circle start"),
    ("filledCircle", "f-circ filled-circle junction"),
    ("circleCross", "cross-circ crossed-circle summary"),
    (
        "doubleCircle",
        "dbl-circ double-circle fr-circ framed-circle stop",
    ),
    ("diamond", "diam decision diamond question"),
    ("hexagon", "hex hexagon prepare"),
    ("parallelogram", "lean-r in-out lean-right"),
    ("leanLeft", "lean-l lean-left out-in"),
    ("trapezoid", "trap-b priority trapezoid trapezoid-bottom"),
    ("invTrapezoid", "trap-t inv-trapezoid manual trapezoid-top"),
    ("odd", "odd"),
    ("card", "notch-rect card notched-rectangle"),
    ("delay", "delay half-rounded-rectangle"),
    ("display", "curv-trap curved-trapezoid display"),
    (
        "divided",
        "div-rect div-proc divided-process divided-rectangle",
    ),
    ("document", "doc document"),
    ("linedDocument", "lin-doc lined-document"),
    ("taggedDocument", "tag-doc tagged-document"),
    ("documents", "docs documents st-doc stacked-document"),
    ("processes", "st-rect processes procs stacked-rectangle"),
    (
        "linedProcess",
        "lin-rect lin-proc lined-process lined-rectangle shaded-process",
    ),
    (
        "taggedProcess",
        "tag-rect tag-proc tagged-process tagged-rectangle",
    ),
    ("triangle", "tri extract triangle"),
    ("flippedTriangle", "flip-tri flipped-triangle manual-file"),
    ("internalStorage", "win-pane internal-storage window-pane"),
    ("loopLimit", "notch-pent loop-limit notched-pentagon"),
    ("manualInput", "sl-rect manual-input sloped-rectangle"),
    ("paperTape", "flag paper-tape"),
    ("storedData", "bow-rect bow-tie-rectangle stored-data"),
    ("text", "text"),
    ("brace", "brace brace-l comment"),
    ("braceRight", "brace-r"),
    ("braces", "braces"),
    ("bang", "bang"),
    ("browser", "browser"),
    ("bucket", "bucket"),
    ("console", "console"),
    ("dataStore", "datastore data-store"),
    ("folder", "folder directory"),
    ("cloud", "cloud"),
];

/// `said`: what a `@{ … }` says, its keys and values.
fn said_of(block: &str) -> HashMap<&str, &str> {
    pattern!(r#"([\w-]+)\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,\n]*))"#)
        .find_all(block)
        .into_iter()
        .map(|found| {
            (
                found.get(1).unwrap_or(""),
                trim(found.get(2).or(found.get(3)).or(found.get(4)).unwrap_or("")),
            )
        })
        .collect()
}

/// `block`: what stands in the `@{ … }` a text starts with, and what follows it.
fn block(rest: &str) -> Option<(&str, &str)> {
    let inner = rest.strip_prefix("@{")?;
    let mut quote: Option<char> = None;
    let mut chars = inner.char_indices();
    while let Some((at, c)) = chars.next() {
        match c {
            '\\' if quote.is_some() => {
                chars.next();
            }
            '"' | '\'' if quote.is_none() => quote = Some(c),
            c if quote == Some(c) => quote = None,
            '}' if quote.is_none() => return Some((&inner[..at], &inner[at + 1..])),
            _ => {}
        }
    }
    None
}

/// `words`: a label as plain words, its lines each with its spaces run together; and how many icons
/// of Font Awesome it had.
fn words(label: &str) -> (String, usize) {
    let unquoted =
        pattern!(r#"^"([\s\S]*)"$"#).replace(trim(label), |found| found.or(1).to_owned());
    let unquoted =
        pattern!(r"^`([\s\S]*)`$").replace(trim(&unquoted), |found| found.or(1).to_owned());
    let icon = pattern!(r"\bfa[bklrs]?:fa-[\w-]+");
    let icons = icon.find_all(&unquoted).len();
    let text = plain(&icon.replace_all(&unquoted, |_| String::new()));
    let lines: Vec<String> = text
        .split('\n')
        .map(|line| trim(&collapse_spaces(line)).to_owned())
        .collect();
    let last = lines.len() - 1;
    let kept: Vec<&str> = lines
        .iter()
        .enumerate()
        .filter(|(at, line)| !line.is_empty() || (*at > 0 && *at < last))
        .map(|(_, line)| line.as_str())
        .collect();
    (trim(&kept.join("\n")).to_owned(), icons)
}

#[derive(Default)]
struct Node {
    name: String,
    /// Its classes, in the order given: the last that fills it does.
    classes: Vec<String>,
    /// The fill its own `style` gives.
    fill: Option<String>,
    /// The subgraph it stands in: the first to close that mentions it.
    inside: Option<usize>,
    /// A subgraph without a name: it only lays out, and is no box.
    unseen: bool,
    shape: Option<&'static str>,
    person: bool,
    /// The class `default` fills no subgraph.
    subgraph: bool,
}

/// How a link is drawn: its line, and its ends (`<` `>` an arrowhead, `o` a circle, `x` a cross).
#[derive(Clone)]
struct Look {
    drawn: bool,
    dotted: bool,
    thick: bool,
    start: String,
    end: String,
}

/// What `linkStyle` says of a line.
#[derive(Clone, Copy, Default)]
struct LineLook {
    colour: Option<&'static str>,
    dashed: bool,
}

struct Link {
    from: usize,
    to: usize,
    label: Option<String>,
    look: Look,
}

#[derive(Default)]
struct Left {
    direction: Option<String>,
    elk: bool,
    shapes: usize,
    subgraph_directions: usize,
    styles: usize,
    icons: usize,
    pictures: usize,
    animations: usize,
    curves: usize,
    clicks: usize,
    accessible: Accessible,
}

#[derive(Default)]
struct Reader {
    /// The nodes by their ids in the file, in the order they first come.
    nodes: IndexMap<String, Node>,
    /// Every link of the file, the ones not drawn too: `linkStyle` counts them all.
    links: Vec<Link>,
    line_looks: HashMap<u64, LineLook>,
    /// What `linkStyle default` gives all the others.
    usual: LineLook,
    class_fills: HashMap<String, String>,
    left: Left,
    /// The open subgraphs, the innermost last, each with the nodes mentioned in it.
    open: Vec<(usize, IndexSet<usize>)>,
    made: usize,
}

impl Reader {
    /// A label as plain words, its icons counted.
    fn text(&mut self, label: &str) -> String {
        let (said, icons) = words(label);
        self.left.icons += icons;
        said
    }

    fn mention(&mut self, file: &str, label: Option<&str>) -> usize {
        let said = label
            .map(|label| self.text(label))
            .filter(|said| !said.is_empty());
        let at = match self.nodes.get_index_of(file) {
            Some(at) => at,
            None => {
                self.nodes
                    .insert_full(
                        file.to_owned(),
                        Node {
                            name: file.to_owned(),
                            ..Node::default()
                        },
                    )
                    .0
            }
        };
        if let Some(said) = said {
            self.nodes[at].name = said;
        }
        at
    }

    /// Whether a node stands, at any depth, in another.
    fn within(&self, node: usize, around: usize) -> bool {
        std::iter::successors(self.nodes[node].inside, |at| self.nodes[*at].inside)
            .any(|at| at == around)
    }

    /// A subgraph closed: the nodes mentioned in it that stand in none yet stand in it.
    fn close_subgraph(&mut self) {
        let Some((subgraph, mentioned)) = self.open.pop() else {
            return;
        };
        for node in mentioned {
            if self.nodes[node].inside.is_none() && node != subgraph && !self.within(subgraph, node)
            {
                self.nodes[node].inside = Some(subgraph);
            }
        }
        if let Some((_, around)) = self.open.last_mut() {
            around.insert(subgraph);
        }
    }

    /// The class after a node (`a:::warn`), given to it: the rest after it.
    fn classed<'t>(&mut self, node: usize, rest: &'t str) -> &'t str {
        let Some(found) = pattern!(r"^:::([\p{L}\p{N}_-]+)", "u").exec(rest) else {
            return rest;
        };
        self.nodes[node].classes.push(found.or(1).to_owned());
        &rest[found.end()..]
    }

    /// `readNode`: a node at the start of a text: its id, its label in whatever shape, its class.
    fn node<'t>(&mut self, rest: &'t str, line: usize) -> Result<(usize, &'t str), Stop> {
        let Some(id) = pattern!(r"^[\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![->.]))*", "u").exec(rest)
        else {
            return Err(Stop::at(
                format!("Expected a node, found: {}", quoted_start(rest)),
                line,
            ));
        };
        let mut after = &rest[id.end()..];
        let id = id.whole();
        // By name: `a@{ shape: cyl, label: "Orders DB" }`.
        if after.starts_with("@{") {
            let Some((inner, after)) = block(after) else {
                return Err(Stop::at(
                    format!("What is said about {id} is not closed: }} is missing"),
                    line,
                ));
            };
            let keys = said_of(inner);
            let node = self.mention(id, keys.get("label").copied());
            if let Some(name) = keys.get("shape") {
                let name = lower(name);
                match NAMED
                    .iter()
                    .find(|(_, names)| names.split(' ').any(|one| one == name))
                {
                    None => self.left.shapes += 1,
                    Some(("person", _)) => self.nodes[node].person = true,
                    Some(("plain", _)) => {}
                    Some((shape, _)) => self.nodes[node].shape = Some(shape),
                }
            }
            self.left.icons += usize::from(keys.contains_key("icon"));
            self.left.pictures += usize::from(keys.contains_key("img"));
            return Ok((node, self.classed(node, after)));
        }
        let mut label = None;
        let mut shape = None;
        if let Some((opening, closings)) = SHAPES
            .iter()
            .find(|(opening, _)| after.starts_with(opening))
        {
            let body = &after[opening.len()..];
            // A label in quotes may hold any bracket: it ends at its closing quote.
            let quoted = pattern!(r#"^\s*"((?:[^"\\]|\\.)*)"\s*"#).exec(body);
            let from = quoted.as_ref().map_or(0, |quoted| quoted.end());
            let end = closings
                .iter()
                .filter_map(|(closing, gives)| {
                    Some((body[from..].find(closing)? + from, closing, gives))
                })
                .min_by_key(|(at, _, _)| *at);
            let Some((at, closing, gives)) = end else {
                return Err(Stop::at(format!("The label of {id} is not closed"), line));
            };
            label = Some(quoted.map_or(&body[..at], |quoted| quoted.or(1)));
            shape = *gives;
            after = &body[at + closing.len()..];
        }
        let node = self.mention(id, label);
        if shape.is_some() {
            self.nodes[node].shape = shape;
        }
        Ok((node, self.classed(node, after)))
    }

    /// `readLink`: a link at the start of a text: how it is drawn, the text on it, and what follows.
    fn link<'t>(&mut self, from: &'t str) -> Option<(Look, Option<String>, &'t str)> {
        // An arrow may have an id before it (`a e1@--> b`): it says nothing here.
        let rest = pattern!(r"^\s*[\w-]+@(?=[-=.~<ox])")
            .exec(from)
            .map_or(from, |id| &from[id.end()..]);
        let look = |start: &str, body: &str, end: &str| Look {
            drawn: !body.starts_with('~'),
            dotted: body.contains('.'),
            thick: body.starts_with('='),
            start: start.to_owned(),
            end: end.to_owned(),
        };
        // An arrow as Mermaid's lexer takes it, the longest first; then --> |text| after an arrow
        // Mermaid would not take alone.
        let whole = pattern!(
            r"^\s*([<ox]?)(-{3,}|-{2}(?=[>ox])|={3,}|={2}(?=[>ox])|-?\.+-|~{3,})([>ox]?)\s*(?:\|([^|]*)\|\s*)?"
        );
        let labelled = pattern!(r"^\s*([<ox]?)(-{2,}|={2,}|-\.+-?|~{3,})([>ox]?)\s*\|([^|]*)\|\s*");
        // -- text -->, -. text .->, == text ==>
        let around = pattern!(
            r#"^\s*([<ox]?)(--|==|-\.)\s*((?:"[^"]*"|[^-=.|>\s][^|]*?))\s*(-{2,}|={2,}|\.+-)([>ox]?)\s*"#
        );
        let short = pattern!(r"^\s*([<ox]?)(-{2,}|={2,}|-\.+-|~{3,})([>ox]?)\s*");
        let (found, label, end) =
            if let Some(found) = whole.exec(rest).or_else(|| labelled.exec(rest)) {
                let (label, end) = (found.get(4), found.or(3));
                (found, label, end)
            } else if let Some(found) = around
                .exec(rest)
                .filter(|found| !trim(found.or(3)).is_empty())
            {
                let (label, end) = (found.get(3), found.or(5));
                (found, label, end)
            } else {
                let found = short.exec(rest)?;
                let end = found.or(3);
                (found, None, end)
            };
        let label = label
            .map(|label| self.text(label))
            .filter(|said| !said.is_empty());
        Some((
            look(found.or(1), found.or(2), end),
            label,
            &rest[found.end()..],
        ))
    }

    /// A style's properties that are not kept, counted once a statement.
    fn styled(&mut self, said: &Properties, kept: &[&str]) {
        self.left.styles += usize::from(said.says_more(kept));
    }

    /// A statement that says how the diagram looks, or opens or closes a subgraph; whether it is one.
    fn about(&mut self, content: &str, line: usize) -> Result<bool, Stop> {
        if let Some(direction) = pattern!(r"^direction\s+(\w+)$").exec(content) {
            self.left.subgraph_directions += usize::from(other_way(direction.or(1)).is_some());
        } else if let Some(defined) = pattern!(r"^classDef\s+([\w,-]+)\s+(.*)$").exec(content) {
            let said = Properties::read(defined.or(2));
            if let Some(fill) = said.get("fill") {
                for name in defined.or(1).split(',') {
                    self.class_fills
                        .insert(trim(name).to_owned(), fill.to_owned());
                }
            }
            self.styled(&said, &["fill"]);
        } else if let Some(class) =
            pattern!(r"^class\s+([\p{L}\p{N}_.,\s-]+?)\s+([\p{L}\p{N}_-]+)$", "u").exec(content)
        {
            for file in class.or(1).split(',') {
                let node = self.mention(trim(file), None);
                self.nodes[node].classes.push(class.or(2).to_owned());
            }
        } else if let Some(style) = pattern!(r"^style\s+(\S+)\s+(.*)$").exec(content) {
            let said = Properties::read(style.or(2));
            if let Some(fill) = said.get("fill") {
                let node = self.mention(style.or(1), None);
                self.nodes[node].fill = Some(fill.to_owned());
            }
            self.styled(&said, &["fill"]);
        } else if pattern!(r"^click\s").test(content) {
            self.left.clicks += 1;
        } else if content.starts_with("accTitle") {
            self.left.accessible.title = true;
        } else if content.starts_with("accDescr") {
            self.left.accessible.description = true;
        } else if pattern!(r"^linkStyle\b").test(content) {
            if let Some(styled) =
                pattern!(r"^linkStyle\s+(default|[\d\s,]+?)\s+(.*)$").exec(content)
            {
                self.line_styled(styled.or(1), styled.or(2));
            }
        } else if content == "end" {
            if self.open.is_empty() {
                return Err(Stop::at("\"end\" without a subgraph", line));
            }
            self.close_subgraph();
        } else if let Some(subgraph) = pattern!(r"^subgraph\s+(.*)$").exec(content) {
            self.subgraph(trim(subgraph.or(1)))?;
        } else {
            return Ok(self.about_an_arrow(content));
        }
        Ok(true)
    }

    /// `linkStyle 1,2 stroke:red`: its colour and dashes are kept; a fill of none says nothing.
    fn line_styled(&mut self, which: &str, said: &str) {
        let curve = pattern!(r"^interpolate\s+\S+\s*").exec(said);
        self.left.curves += usize::from(curve.is_some());
        let mut said = Properties::read(&said[curve.map_or(0, |curve| curve.end())..]);
        if said.get("fill") == Some("none") {
            said.remove("fill");
        }
        self.styled(&said, &["stroke", "stroke-dasharray"]);
        let look = LineLook {
            colour: said.get("stroke").and_then(nearest_line_colour),
            dashed: said
                .get("stroke-dasharray")
                .is_some_and(|dashes| dashes != "0" && dashes != "none"),
        };
        if which == "default" {
            self.usual = look;
            return;
        }
        for number in which.split(',').map(trim) {
            // `Number('')` is 0, and `Number('1 2')` no number, as no link has.
            let number = if number.is_empty() {
                Some(0)
            } else {
                number.parse().ok()
            };
            if let Some(number) = number {
                self.line_looks.insert(number, look);
            }
        }
    }

    fn subgraph(&mut self, rest: &str) -> Result<(), Stop> {
        let labelled =
            pattern!(r"^([\p{L}\p{N}_][\p{L}\p{N}_.-]*)\s*\[([\s\S]*)\]$", "u").exec(rest);
        let (file, label) = match labelled {
            Some(found) => (found.or(1).to_owned(), found.or(2)),
            None if pattern!(r"^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$", "u").test(rest) => {
                (rest.to_owned(), rest)
            }
            None => {
                self.made += 1;
                (format!("subgraph_{}", self.made), rest)
            }
        };
        let at = self.mention(&file, Some(label));
        let node = &mut self.nodes[at];
        node.subgraph = true;
        // Without a name it is there for the layout only.
        if words(label).0.is_empty() {
            node.unseen = true;
        }
        self.open.push((at, IndexSet::new()));
        no_deeper(self.open.len(), DEEPEST, "subgraphs")
    }

    /// What is said about an arrow by its id (`e1@{ animate: true }`): looks, not a node.
    fn about_an_arrow(&mut self, content: &str) -> bool {
        let Some(about) = pattern!(r"^([\p{L}\p{N}_-]+)(@\{[\s\S]*\})$", "u").exec(content) else {
            return false;
        };
        if self.nodes.contains_key(about.or(1)) {
            return false;
        }
        let keys = said_of(block(about.or(2)).map_or("", |(inner, _)| inner));
        if ["shape", "label", "icon", "img"]
            .iter()
            .any(|key| keys.contains_key(key))
        {
            return false;
        }
        self.left.animations +=
            usize::from(keys.contains_key("animate") || keys.contains_key("animation"));
        self.left.curves += usize::from(keys.contains_key("curve"));
        true
    }

    /// Nodes and the links between them: `a --> b --> c`, `a & b --> c`.
    fn chain(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        let mut left = content;
        let mut before: Vec<usize> = Vec::new();
        let mut link: Option<(Look, Option<String>)> = None;
        loop {
            let mut group = Vec::new();
            loop {
                let (node, after) = self.node(left, line)?;
                group.push(node);
                if let Some((_, mentioned)) = self.open.last_mut() {
                    mentioned.insert(node);
                }
                left = after;
                let Some(more) = pattern!(r"^\s*&\s*").exec(left) else {
                    break;
                };
                left = &left[more.end()..];
            }
            if let Some((look, label)) = &link {
                if self.links.len() + before.len() * group.len() > 1 << 20 {
                    give_up("more links than the core follows");
                    return Ok(());
                }
                for &from in &before {
                    self.links.extend(group.iter().map(|to| Link {
                        from,
                        to: *to,
                        label: label.clone(),
                        look: look.clone(),
                    }));
                }
            }
            if trim(left).is_empty() {
                return Ok(());
            }
            let Some((look, label, after)) = self.link(left) else {
                return Err(Stop::at(
                    format!("Expected an arrow, found: {}", quoted_start(trim(left))),
                    line,
                ));
            };
            before = group;
            link = Some((look, label));
            left = after;
        }
    }

    /// The box a node stands in: the nearest subgraph around it that has a name.
    fn box_around(&self, node: &Node) -> Option<usize> {
        std::iter::successors(node.inside, |at| self.nodes[*at].inside)
            .find(|at| !self.nodes[*at].unseen)
    }

    /// A node's fill: its style's, else its last class's that has one, else the class `default`'s.
    fn fill_of(&self, node: &Node) -> Option<&'static str> {
        let by_class = || {
            node.classes
                .iter()
                .rev()
                .find_map(|name| self.class_fills.get(name))
        };
        let usual = || self.class_fills.get("default").filter(|_| !node.subgraph);
        node.fill
            .as_ref()
            .or_else(by_class)
            .or_else(usual)
            .and_then(|said| nearest_fill_colour(said))
    }
}

/// `readFlowchart`.
pub(super) fn read(source: &str) -> Result<Made, Stop> {
    let front = front_matter::read(source);
    let (body, directives) = without_directives(&front.body);
    let mut reader = Reader::default();
    let mut started = false;
    for (content, line) in statements(&body)? {
        if content.starts_with("```") {
            continue;
        }
        if !started {
            let Some(header) =
                pattern!(r"^(?:flowchart|graph|flowchart-(elk))(?:\s+(\w+))?$").exec(&content)
            else {
                return Err(Stop::at(
                    "A flowchart starts with \"flowchart\" or \"graph\"",
                    line,
                ));
            };
            // Top to bottom is how the import lays it out; any other way is said.
            reader.left.direction = header.get(2).and_then(other_way);
            reader.left.elk = header.get(1).is_some();
            started = true;
            continue;
        }
        if !reader.about(&content, line)? {
            reader.chain(&content, line)?;
        }
    }
    if !started {
        return Err(Stop::at(
            "A flowchart starts with \"flowchart\" or \"graph\"",
            1,
        ));
    }
    if !reader.open.is_empty() {
        return Err(Stop::whole("A subgraph is not closed: \"end\" is missing"));
    }

    // Ids of ours: a file's id that is none gets one made from it.
    let mut taken = Taken::default();
    let ids: Vec<Option<String>> = reader
        .nodes
        .iter()
        .map(|(file, node)| (!node.unseen).then(|| taken.free(&id_from(file, "n_"), "_")))
        .collect();
    let mut elements: Vec<Value> = Vec::with_capacity(ids.len());
    for (node, id) in reader.nodes.values().zip(&ids) {
        let Some(id) = id else {
            continue;
        };
        let inside = reader.box_around(node).and_then(|at| ids[at].as_deref());
        let fields = Fields::default()
            .set("id", id.as_str())
            .set("kind", if node.person { "person" } else { "box" })
            .set("name", node.name.as_str());
        let fields = if node.person {
            fields
        } else {
            fields
                .maybe("shape", node.shape)
                .maybe("fill", reader.fill_of(node))
        };
        elements.push(fields.maybe("inside", inside).done());
    }

    /// The connections between two boxes with one text and line, by their places among all.
    type Key<'l> = (&'l str, &'l str, Option<&'l str>, Option<&'static str>);
    struct Made<'l> {
        key: Key<'l>,
        colour: Option<&'static str>,
        /// Its colour came after it was made, and so stands last.
        recoloured: bool,
    }
    let mut relationships: Vec<Made> = Vec::new();
    let mut alike: HashMap<Key, Vec<usize>> = HashMap::new();
    let (mut hidden, mut thick, mut open, mut both, mut marked, mut to_itself, mut again) =
        (0, 0, 0, 0, 0, 0, 0);
    for (number, link) in reader.links.iter().enumerate() {
        if !link.look.drawn {
            hidden += 1;
            continue;
        }
        let (Some(from), Some(to)) = (&ids[link.from], &ids[link.to]) else {
            continue;
        };
        if from == to {
            to_itself += 1;
            continue;
        }
        let (start, end) = (link.look.start.as_str(), link.look.end.as_str());
        let mark = |end: &str| end == "o" || end == "x";
        thick += usize::from(link.look.thick);
        if start.is_empty() && end.is_empty() {
            open += 1;
        } else if start == "<" {
            both += 1;
        } else if mark(start) || mark(end) {
            marked += 1;
        }
        let look = reader
            .line_looks
            .get(&(number as u64))
            .copied()
            .unwrap_or(reader.usual);
        let line = if look.dashed {
            Some("dashed")
        } else {
            link.look.dotted.then_some("dotted")
        };
        // The same arrow twice is one connection; in two colours it is two (a call and a message).
        let key: Key = (from, to, link.label.as_deref(), line);
        let same = alike.entry(key).or_default();
        if same
            .iter()
            .any(|at| relationships[*at].colour == look.colour)
            || (look.colour.is_none() && !same.is_empty())
        {
            again += 1;
            continue;
        }
        if let Some(plain) = same.iter().find(|at| relationships[**at].colour.is_none()) {
            relationships[*plain].colour = look.colour;
            relationships[*plain].recoloured = true;
            again += 1;
            continue;
        }
        same.push(relationships.len());
        relationships.push(Made {
            key,
            colour: look.colour,
            recoloured: false,
        });
    }
    let relationships: Vec<Value> = relationships
        .into_iter()
        .map(
            |Made {
                 key: (from, to, label, line),
                 colour,
                 recoloured,
             }| {
                Fields::default()
                    .set("from", from)
                    .set("to", to)
                    .maybe("label", label)
                    .maybe("colour", colour.filter(|_| !recoloured))
                    .maybe("line", line)
                    .maybe("colour", colour.filter(|_| recoloured))
                    .done()
            },
        )
        .collect();

    let unseen = reader.nodes.values().filter(|node| node.unseen).count();
    let left = reader.left;
    let said = vec![
        left.direction.map(|way| format!("the direction \"{way}\"")),
        left.elk.then(|| "the layout ELK".to_owned()),
        left_out(
            left.subgraph_directions,
            "subgraph laid out in another direction",
            "subgraphs laid out in other directions",
        ),
        became(thick, "thick arrow", "thick arrows", "drawn plain"),
        became(
            open,
            "line without an arrowhead",
            "lines without an arrowhead",
            "drawn with one",
        ),
        became(
            both,
            "arrow with a head at both ends",
            "arrows with a head at both ends",
            "drawn with one",
        ),
        became(
            marked,
            "arrow ending in a circle or a cross",
            "arrows ending in a circle or a cross",
            "drawn with an arrowhead",
        ),
        left_out(
            to_itself,
            "arrow from a node to itself",
            "arrows from a node to itself",
        ),
        became(
            again,
            "arrow drawn again",
            "arrows drawn again",
            "kept once",
        ),
        left_out(hidden, "link that only lays out", "links that only lay out"),
        left_out(
            unseen,
            "subgraph without a name, which only lays out",
            "subgraphs without a name, which only lay out",
        ),
        left_out(
            left.styles,
            "style of outlines or text",
            "styles of outlines or text",
        ),
        left_out(
            left.shapes,
            "shape it has no place for",
            "shapes it has no place for",
        ),
        left_out(left.icons, "icon", "icons"),
        left_out(left.pictures, "picture", "pictures"),
        left_out(
            left.animations,
            "animation of an arrow",
            "animations of arrows",
        ),
        left_out(left.curves, "curve of an arrow", "curves of arrows"),
        left_out(left.clicks, "click action", "click actions"),
        left.accessible.said(),
        left_out(directives, "setting of Mermaid's", "settings of Mermaid's"),
        front
            .settings
            .then(|| "the settings of its front matter".to_owned()),
    ];
    let diagram = Fields::default()
        .set("level", "context")
        .maybe("title", front.title)
        .set("elements", elements)
        .set("relationships", relationships);
    Ok((diagram.done(), said.into_iter().flatten().collect()))
}
