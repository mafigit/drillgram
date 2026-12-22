//! A C4 diagram of Mermaid's as anyone writes it (`diagram/mermaidC4Read.ts`): every element macro
//! with its database and queue forms and `_Ext`, arguments by place and by name, every relationship
//! macro, boundaries of every kind, styles and tags. What has no place in Drillgram is counted.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::text::{c4_text, without_comment, without_directives};
use super::{DEEPEST, Made, checked, no_deeper};
use crate::boxes::{can_have_shape, tidy_instances};
use crate::import::colours::{colour_as_hex, nearest_fill_colour, nearest_line_colour};
use crate::import::pattern::{give_up, pattern};
use crate::import::report::left_out;
use crate::import::{Fields, Stop, is_element_id};
use crate::js::{inherited, is_space, lower, trim};

pub(super) const HEADERS: &[&str] = &[
    "C4Context",
    "C4Container",
    "C4Component",
    "C4Dynamic",
    "C4Deployment",
];

type Params = &'static [&'static str];
const ELEMENT: Params = &["alias", "label", "descr", "sprite", "tags", "link"];
const TECHNICAL: Params = &["alias", "label", "techn", "descr", "sprite", "tags", "link"];
const NODE: Params = &["alias", "label", "type", "descr", "sprite", "tags", "link"];
const BOUNDARY: Params = &["alias", "label", "tags", "link"];
const TYPED_BOUNDARY: Params = &["alias", "label", "type", "tags", "link"];
const REL: Params = &[
    "from", "to", "label", "techn", "descr", "sprite", "tags", "link",
];
const INDEXED_REL: Params = &[
    "index", "from", "to", "label", "techn", "descr", "sprite", "tags", "link",
];
const ELEMENT_STYLE: Params = &[
    "elementName",
    "bgColor",
    "fontColor",
    "borderColor",
    "shadowing",
    "shape",
    "sprite",
    "techn",
    "legendText",
    "legendSprite",
];
const ELEMENT_TAG: Params = &[
    "tagStereo",
    "bgColor",
    "fontColor",
    "borderColor",
    "shadowing",
    "shape",
    "sprite",
    "techn",
    "legendText",
    "legendSprite",
];
const REL_STYLE: Params = &["from", "to", "textColor", "lineColor", "offsetX", "offsetY"];
const REL_TAG: Params = &[
    "tagStereo",
    "textColor",
    "lineColor",
    "lineStyle",
    "sprite",
    "techn",
    "legendText",
    "legendSprite",
];
const LAYOUT_CONFIG: Params = &["c4ShapeInRow", "c4BoundaryInRow"];

/// The arguments that are texts to read, without their markup (`TEXTS`).
const TEXTS: Params = &["label", "descr", "techn", "type"];
const COLOURS: Params = &[
    "bgColor",
    "fontColor",
    "borderColor",
    "textColor",
    "lineColor",
];
const LAYOUT_SETTINGS: Params = &[
    "LAYOUT_TOP_DOWN",
    "LAYOUT_LEFT_RIGHT",
    "LAYOUT_LANDSCAPE",
    "LAYOUT_AS_SKETCH",
    "HIDE_STEREOTYPE",
    "SHOW_PERSON_OUTLINE",
    "SHOW_PERSON_PORTRAIT",
    "SHOW_PERSON_SPRITE",
    "HIDE_PERSON_SPRITE",
];

/// `ELEMENT_MACROS`: the kind of an element macro, its shape, whether external, its parameters.
fn element_macro(name: &str) -> Option<(&'static str, Option<&'static str>, bool, Params)> {
    let (base, external) = name
        .strip_suffix("_Ext")
        .map_or((name, false), |base| (base, true));
    let (kind, params, rest) = [
        ("Person", "person", ELEMENT),
        ("System", "softwareSystem", ELEMENT),
        ("Container", "container", TECHNICAL),
        ("Component", "component", TECHNICAL),
    ]
    .into_iter()
    .find_map(|(word, kind, params)| Some((kind, params, base.strip_prefix(word)?)))?;
    let shape = match rest {
        "" => None,
        "Db" if kind != "person" => Some("cylinder"),
        "Queue" if kind != "person" => Some("queue"),
        _ => return None,
    };
    Some((kind, shape, external, params))
}

const DIRECTIONS: Params = &[
    "U", "Up", "D", "Down", "L", "Left", "R", "Right", "Neighbor",
];

struct Rel {
    back: bool,
    both: bool,
    directed: bool,
    indexed: bool,
}

/// `REL_MACROS`.
fn rel_macro(name: &str) -> Option<Rel> {
    let (base, way) = name
        .split_once('_')
        .map_or((name, None), |(base, way)| (base, Some(way)));
    let (both, indexed) = match base {
        "Rel" => (false, false),
        "BiRel" => (true, false),
        "RelIndex" => (false, true),
        _ => return None,
    };
    let (back, directed) = match way {
        None => (false, false),
        Some("Back") if !both => (true, false),
        Some("Back_Neighbor") if !both => (true, true),
        Some(way) if DIRECTIONS.contains(&way) => (false, true),
        Some(_) => return None,
    };
    Some(Rel {
        back,
        both,
        directed,
        indexed,
    })
}

/// `BOUNDARY_MACROS`.
fn boundary_macro(name: &str) -> Option<(&'static str, Params)> {
    Some(match name {
        "System_Boundary" => ("softwareSystem", BOUNDARY),
        "Container_Boundary" => ("container", BOUNDARY),
        "Enterprise_Boundary" => ("enterprise", BOUNDARY),
        "Boundary" => ("plain", TYPED_BOUNDARY),
        _ => return None,
    })
}

/// An argument as written: by its place, or by its name; `""` and nothing are none.
struct Argument<'t> {
    name: Option<&'t str>,
    value: Option<String>,
}

/// `splitArguments`.
fn split_arguments(text: &str, line: usize) -> Result<Vec<Argument<'_>>, Stop> {
    let mut args = Vec::new();
    if trim(text).is_empty() {
        return Ok(args);
    }
    let mut rest = text;
    loop {
        rest = rest.trim_start_matches(is_space);
        let named = pattern!(r"^\$([A-Za-z_][A-Za-z0-9_]*)\s*=\s*").exec(rest);
        let name = named.as_ref().and_then(|named| named.get(1));
        rest = &rest[named.map_or(0, |named| named.end())..];
        let value = if rest.starts_with('"') {
            // A `\"` is a quote in the text, as on Mermaid's develop branch.
            let Some(quoted) = pattern!(r#"^"((?:[^"\\]|\\(?!")|\\")*)""#).exec(rest) else {
                return Err(Stop::at("Unterminated string", line));
            };
            rest = rest[quoted.end()..].trim_start_matches(is_space);
            quoted.or(1).replace("\\\"", "\"")
        } else {
            let comma = rest.find(',').unwrap_or(rest.len());
            let value = trim(&rest[..comma]).to_owned();
            rest = &rest[comma..];
            if value.contains('"') {
                return Err(Stop::at("Misplaced double quote", line));
            }
            value
        };
        args.push(Argument {
            name,
            value: Some(value).filter(|value| !value.is_empty()),
        });
        if rest.is_empty() {
            return Ok(args);
        }
        rest = rest
            .strip_prefix(',')
            .ok_or_else(|| Stop::at("Expected a comma", line))?;
    }
}

/// The arguments by the names of a macro's parameters.
struct Bound(HashMap<&'static str, String>);

impl Bound {
    fn get(&self, name: &str) -> Option<&str> {
        self.0.get(name).map(String::as_str)
    }

    fn or(&self, name: &str) -> &str {
        self.get(name).unwrap_or("")
    }

    fn has(&self, name: &str) -> bool {
        self.0.contains_key(name)
    }

    /// `parseId`.
    fn id(&self, name: &str, line: usize) -> Result<String, Stop> {
        let id = self.or(name);
        if is_element_id(id) {
            return Ok(id.to_owned());
        }
        Err(Stop::at(
            format!("Invalid element id: {}", Value::from(id)),
            line,
        ))
    }

    /// `tagsOf`.
    fn tags(&self) -> Vec<String> {
        self.or("tags")
            .split('+')
            .map(trim)
            .filter(|tag| !tag.is_empty())
            .map(str::to_owned)
            .collect()
    }
}

/// `bind`: arguments of other names are noted in `unknown`; one said twice is what it is said last,
/// nothing included.
fn bind(
    name: &str,
    args: Vec<Argument>,
    params: Params,
    least: usize,
    line: usize,
    unknown: &mut Vec<String>,
) -> Result<Bound, Stop> {
    let mut bound = Bound(HashMap::new());
    let mut place = 0;
    for arg in args {
        let param = match arg.name {
            None => {
                let Some(param) = params.get(place) else {
                    return Err(Stop::at(
                        format!("{name} takes at most {} arguments", params.len()),
                        line,
                    ));
                };
                place += 1;
                param
            }
            Some(said) => match params.iter().find(|param| **param == said) {
                Some(param) => param,
                None => {
                    unknown.push(format!("${said}"));
                    continue;
                }
            },
        };
        match arg.value {
            Some(value) => bound.0.insert(param, value),
            None => bound.0.remove(param),
        };
    }
    if params[..least].iter().any(|param| !bound.has(param)) {
        return Err(Stop::at(
            format!("{name} needs {}", params[..least].join(", ")),
            line,
        ));
    }
    for (param, value) in &mut bound.0 {
        if TEXTS.contains(param) {
            *value = c4_text(value);
        }
    }
    Ok(bound)
}

/// `readsAsColour`: a value, a name of CSS, `rgb()`, or none at all.
fn reads_as_colour(value: &str) -> bool {
    let said = lower(trim(value));
    let hex = colour_as_hex(&said);
    said == "transparent"
        || said == "none"
        || hex.strip_prefix('#').is_some_and(|digits| {
            matches!(digits.len(), 3 | 4 | 6 | 8)
                && digits
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
}

type Style = HashMap<&'static str, String>;

/// A boundary as the text has it, before it is told which it becomes.
struct Box {
    id: String,
    kind: &'static str,
    name: String,
    /// A plain `Boundary` that says its type.
    typed: bool,
    parent: Option<usize>,
    /// Whether it stands in a deployment node.
    in_node: bool,
    members: Vec<String>,
    boxes: Vec<usize>,
    tags: Vec<String>,
    link: bool,
}

struct Element {
    id: String,
    kind: &'static str,
    fields: Fields,
    shape: Option<&'static str>,
    tags: Vec<String>,
    sprite: bool,
    link: bool,
}

struct Relationship {
    from: String,
    to: String,
    label: Option<String>,
    technology: Option<String>,
    /// Its ends as the statement writes them, which `UpdateRelStyle` names.
    written: (String, String),
    tags: Vec<String>,
    sprite: bool,
    link: bool,
    line: usize,
}

/// A `{` the lines stand in: a boundary, or a deployment node.
#[derive(Clone)]
enum Opened {
    Box(usize),
    Node(String),
}

/// `LEFT`: what is counted as left out, in the order it is said.
const LEFT: &[(&str, &str, &str)] = &[
    (
        "directions",
        "direction of a relationship",
        "directions of relationships",
    ),
    (
        "twoWay",
        "two-way relationship drawn one way",
        "two-way relationships drawn one way",
    ),
    (
        "relDescriptions",
        "description of a relationship",
        "descriptions of relationships",
    ),
    (
        "toFrames",
        "relationship to or from a frame",
        "relationships to or from a frame",
    ),
    (
        "boundaryKinds",
        "kind of boundary drawn as a frame",
        "kinds of boundaries drawn as frames",
    ),
    (
        "deploymentBoundaries",
        "boundary in a deployment diagram",
        "boundaries in a deployment diagram",
    ),
    ("emptyBoundaries", "empty boundary", "empty boundaries"),
    ("borderColours", "border colour", "border colours"),
    (
        "boundaryColours",
        "colour of a boundary",
        "colours of boundaries",
    ),
    ("fontColours", "font colour", "font colours"),
    ("shadows", "shadow", "shadows"),
    (
        "shapes",
        "shape it has no place for",
        "shapes it has no place for",
    ),
    ("boldLines", "bold line", "bold lines"),
    (
        "lineStyles",
        "line style it has no place for",
        "line styles it has no place for",
    ),
    (
        "unreadColours",
        "colour it could not read",
        "colours it could not read",
    ),
    (
        "styleTechnologies",
        "technology of a style",
        "technologies of styles",
    ),
    ("legendTexts", "legend text", "legend texts"),
    ("sprites", "sprite", "sprites"),
    ("links", "link", "links"),
    ("unstyledTags", "tag with no style", "tags with no style"),
    (
        "missingStyles",
        "style for what the diagram does not have",
        "styles for what the diagram does not have",
    ),
    ("offsets", "offset of a label", "offsets of labels"),
    ("layoutSettings", "layout setting", "layout settings"),
    ("layoutHints", "layout hint", "layout hints"),
];

#[derive(Default)]
struct Counts(HashMap<&'static str, usize>);

impl Counts {
    fn add(&mut self, what: &'static str) {
        self.more(what, 1);
    }

    fn more(&mut self, what: &'static str, n: usize) {
        *self.0.entry(what).or_default() += n;
    }

    /// `style`: what a macro says of a look, without the colours that are none.
    fn style(&mut self, bound: &Bound, params: &[&'static str]) -> Style {
        let mut found = Style::new();
        for param in params {
            let Some(value) = bound.get(param) else {
                continue;
            };
            if COLOURS.contains(param) && !reads_as_colour(value) {
                self.add("unreadColours");
                continue;
            }
            found.insert(param, value.to_owned());
        }
        found
    }

    /// `styled`: the styles by tag, in the order of the tags, then those by name.
    fn styled(
        &mut self,
        tags: &[String],
        by_tag: &HashMap<String, Style>,
        own: &[&Style],
    ) -> Style {
        let mut merged = Style::new();
        for tag in tags {
            match by_tag.get(tag) {
                Some(found) => merged.extend(found.clone()),
                None => self.add("unstyledTags"),
            }
        }
        for style in own {
            merged.extend((*style).clone());
        }
        merged
    }

    /// `sayStyled`.
    fn say(&mut self, style: &Style, sprite: bool, link: bool) {
        if style.contains_key("fontColor") || style.contains_key("textColor") {
            self.add("fontColours");
        }
        if style
            .get("shadowing")
            .is_some_and(|said| lower(trim(said)) != "false")
        {
            self.add("shadows");
        }
        if sprite || style.contains_key("sprite") {
            self.add("sprites");
        }
        if style.contains_key("techn") {
            self.add("styleTechnologies");
        }
        if style.contains_key("legendText") || style.contains_key("legendSprite") {
            self.add("legendTexts");
        }
        if link {
            self.add("links");
        }
    }
}

/// `style.replace(/\s/g, '').replace(/\(\)$/, '')`: the name of a shape or a line style.
fn look(said: &str) -> String {
    let mut said: String = said.chars().filter(|c| !is_space(*c)).collect();
    if said.ends_with("()") {
        said.truncate(said.len() - 2);
    }
    said
}

/// What the lines of a text say, as they are read.
#[derive(Default)]
struct Reader {
    counts: Counts,
    unknown: Vec<String>,
    elements: Vec<Element>,
    relationships: Vec<Relationship>,
    boxes: Vec<Box>,
    ids: HashSet<String>,
    opened: Vec<Opened>,
    /// A boundary or a node written without its `{`: the next line may open it.
    pending: Option<Opened>,
    /// The styles by name, each with what it names.
    element_styles: Vec<(String, Style)>,
    element_tags: HashMap<String, Style>,
    rel_styles: Vec<((String, String), Style)>,
    rel_tags: HashMap<String, Style>,
    legend: bool,
}

impl Reader {
    fn claim(&mut self, id: &str, line: usize) -> Result<(), Stop> {
        if self.ids.insert(id.to_owned()) {
            return Ok(());
        }
        Err(Stop::at(format!("Duplicate id: {id}"), line))
    }

    /// `innermostNode`.
    fn node_around(&self) -> Option<&str> {
        self.opened.iter().rev().find_map(|entry| match entry {
            Opened::Node(id) => Some(id.as_str()),
            Opened::Box(_) => None,
        })
    }

    fn open(&mut self, entry: Opened, now: bool) -> Result<(), Stop> {
        if now {
            self.opened.push(entry);
        } else {
            self.pending = Some(entry);
        }
        no_deeper(self.opened.len(), DEEPEST, "boundaries or nodes")
    }

    fn add_element(&mut self, element: Element) {
        if let Some(Opened::Box(at)) = self.opened.last() {
            self.boxes[*at].members.push(element.id.clone());
        }
        self.elements.push(element);
    }

    /// A statement of the diagram, after its header, titles and braces.
    fn statement(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        let unsupported =
            |said: &str| Err(Stop::at(format!("Unsupported statement: {said}"), line));
        let with_arguments =
            pattern!(r"^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(\{)?$").exec(content);
        let bare = || pattern!(r"^([A-Za-z_][A-Za-z0-9_]*)\s*(\{)?$").exec(content);
        let (name, said, opens) = match &with_arguments {
            Some(found) => (found.or(1), found.get(2), found.get(3).is_some()),
            None => match bare() {
                Some(found) => (found.or(1), None, found.get(2).is_some()),
                None => return unsupported(content),
            },
        };
        if matches!(
            name,
            "SHOW_LEGEND" | "SHOW_FLOATING_LEGEND" | "LAYOUT_WITH_LEGEND"
        ) {
            self.legend = true;
            return Ok(());
        }
        if LAYOUT_SETTINGS.contains(&name) {
            self.counts.add("layoutSettings");
            return Ok(());
        }
        if name
            .strip_prefix("Lay_")
            .is_some_and(|way| way == "Distance" || DIRECTIONS.contains(&way))
        {
            self.counts.add("layoutHints");
            return Ok(());
        }
        let Some(said) = said else {
            return unsupported(content);
        };
        let args = split_arguments(said, line)?;

        if let Some((kind, shape, external, params)) = element_macro(name) {
            if opens {
                return Err(Stop::at(
                    format!(
                        "Only a boundary or a deployment node holds what stands in braces: {name}"
                    ),
                    line,
                ));
            }
            let bound = bind(name, args, params, 2, line, &mut self.unknown)?;
            let id = bound.id("alias", line)?;
            self.claim(&id, line)?;
            let fields = Fields::default()
                .set("id", id.as_str())
                .set("kind", kind)
                .set("name", bound.or("label"))
                .maybe("description", bound.get("descr"))
                .maybe("technology", bound.get("techn"))
                .maybe("external", external.then_some(true))
                .maybe("inside", self.node_around());
            self.add_element(Element {
                id,
                kind,
                fields,
                shape,
                tags: bound.tags(),
                sprite: bound.has("sprite"),
                link: bound.has("link"),
            });
            return Ok(());
        }

        if matches!(name, "Deployment_Node" | "Node" | "Node_L" | "Node_R") {
            let bound = bind(name, args, NODE, 2, line, &mut self.unknown)?;
            let id = bound.id("alias", line)?;
            self.claim(&id, line)?;
            let said = bound.get("descr");
            // The instance count at the end of the description, as the export writes it: "Runs it [x1..10]".
            let counted =
                said.and_then(|said| pattern!(r"^(.*?)\s*\[x([^[\]]+)\]$", "s").exec(said));
            let instances = counted
                .as_ref()
                .and_then(|counted| tidy_instances(Some(&counted.or(2).into())));
            let description = match &counted {
                Some(counted) if instances.is_some() => {
                    counted.get(1).filter(|said| !said.is_empty())
                }
                _ => said,
            };
            let fields = Fields::default()
                .set("id", id.as_str())
                .set("kind", "deploymentNode")
                .set("name", bound.or("label"))
                .maybe("technology", bound.get("type"))
                .maybe("description", description)
                .maybe("instances", instances)
                .maybe("inside", self.node_around());
            self.add_element(Element {
                id: id.clone(),
                kind: "deploymentNode",
                fields,
                shape: None,
                tags: bound.tags(),
                sprite: bound.has("sprite"),
                link: bound.has("link"),
            });
            self.open(Opened::Node(id), opens)?;
            return Ok(());
        }

        if inherited(name) {
            give_up("a macro by the name of what every object of JavaScript has");
        }
        if let Some((kind, params)) = boundary_macro(name) {
            let bound = bind(name, args, params, 2, line, &mut self.unknown)?;
            let id = bound.id("alias", line)?;
            self.claim(&id, line)?;
            let parent = match self.opened.last() {
                Some(Opened::Box(at)) => Some(*at),
                _ => None,
            };
            let at = self.boxes.len();
            if let Some(parent) = parent {
                self.boxes[parent].boxes.push(at);
            }
            self.boxes.push(Box {
                id,
                kind,
                name: bound.or("label").to_owned(),
                typed: bound.has("type"),
                parent,
                in_node: self.node_around().is_some(),
                members: Vec::new(),
                boxes: Vec::new(),
                tags: bound.tags(),
                link: bound.has("link"),
            });
            self.open(Opened::Box(at), opens)?;
            return Ok(());
        }

        if let Some(rel) = rel_macro(name) {
            let (params, least) = if rel.indexed {
                (INDEXED_REL, 3)
            } else {
                (REL, 2)
            };
            let bound = bind(name, args, params, least, line, &mut self.unknown)?;
            let written = (bound.id("from", line)?, bound.id("to", line)?);
            let label = match (bound.get("index"), bound.get("label")) {
                (Some(step), Some(label)) => Some(format!("{step}: {label}")),
                (step, label) => step.or(label).map(str::to_owned),
            };
            if rel.directed {
                self.counts.add("directions");
            }
            if rel.both {
                self.counts.add("twoWay");
            }
            if bound.has("descr") {
                self.counts.add("relDescriptions");
            }
            let (from, to) = written.clone();
            let (from, to) = if rel.back { (to, from) } else { (from, to) };
            self.relationships.push(Relationship {
                from,
                to,
                label,
                technology: bound.get("techn").map(str::to_owned),
                written,
                tags: bound.tags(),
                sprite: bound.has("sprite"),
                link: bound.has("link"),
                line,
            });
            return Ok(());
        }

        let bound =
            |params: Params, least: usize| bind(name, args, params, least, line, &mut self.unknown);
        match name {
            "UpdateElementStyle" => {
                let bound = bound(ELEMENT_STYLE, 1)?;
                let style = self.counts.style(&bound, &ELEMENT_STYLE[1..]);
                self.element_styles
                    .push((bound.or("elementName").to_owned(), style));
            }
            "AddElementTag" => {
                let bound = bound(ELEMENT_TAG, 1)?;
                let style = self.counts.style(&bound, &ELEMENT_TAG[1..]);
                self.element_tags
                    .entry(bound.or("tagStereo").to_owned())
                    .or_default()
                    .extend(style);
            }
            "UpdateRelStyle" => {
                let bound = bound(REL_STYLE, 2)?;
                let style = self.counts.style(&bound, &REL_STYLE[2..]);
                self.rel_styles.push((
                    (bound.or("from").to_owned(), bound.or("to").to_owned()),
                    style,
                ));
            }
            "AddRelTag" => {
                let bound = bound(REL_TAG, 1)?;
                let style = self.counts.style(&bound, &REL_TAG[1..]);
                self.rel_tags
                    .entry(bound.or("tagStereo").to_owned())
                    .or_default()
                    .extend(style);
            }
            "UpdateLayoutConfig" => {
                bound(LAYOUT_CONFIG, 0)?;
                self.counts.add("layoutSettings");
            }
            _ => return unsupported(name),
        }
        Ok(())
    }
}

/// `readMermaidC4`.
pub(super) fn read(source: &str) -> Result<Made, Stop> {
    let (text, directives) = without_directives(source);
    let lines: Vec<&str> = text.split('\n').collect();
    let mut reader = Reader::default();
    let mut header: Option<&str> = None;
    let mut title: Option<String> = None;
    let mut front_title: Option<String> = None;
    let mut more_titles = 0;
    let (mut accessible_title, mut accessible_description) = (false, false);
    let mut settings = directives;
    // Inside `accDescr { … }`.
    let mut describing = false;
    let mut index = 0;

    // A front matter at the top: its title is the diagram's, anything else Mermaid's settings.
    if trim(lines[0]) == "---" {
        let Some(end) = lines
            .iter()
            .skip(1)
            .position(|line| trim(line) == "---")
            .map(|at| at + 1)
        else {
            return Err(Stop::at(
                "The front matter is not closed with ---",
                lines.len(),
            ));
        };
        let mut other = false;
        for raw in &lines[1..end] {
            if let Some(titled) = pattern!(r"^title:\s*(.*)$").exec(raw) {
                let said = trim(titled.or(1));
                let value = pattern!(r#"^(["'])(.*)\1$"#)
                    .exec(said)
                    .map_or(said, |quoted| trim(quoted.or(2)));
                if !value.is_empty() {
                    front_title = Some(value.to_owned());
                }
            } else if !trim(raw).is_empty() && !trim(raw).starts_with('#') {
                other = true;
            }
        }
        settings += usize::from(other);
        index = end + 1;
    }

    for (index, raw) in lines.iter().enumerate().skip(index) {
        let line = index + 1;
        // A comment may follow a statement; a title and the accessible texts take their whole line.
        let whole = describing || pattern!(r"^\s*(?:title|acc)").test(raw);
        let content = trim(if whole {
            raw
        } else {
            without_comment(raw, true)
        });
        if describing {
            describing = !content.contains('}');
            continue;
        }
        if content.is_empty() || content.starts_with("%%") {
            continue;
        }
        if header.is_none() {
            if inherited(content) {
                give_up("a header by the name of what every object of JavaScript has");
            }
            header = HEADERS.iter().find(|known| **known == content).copied();
            if header.is_none() {
                return Err(Stop::at(
                    format!(
                        "A Mermaid diagram starts with its type, such as C4Container, flowchart TD, classDiagram, sequenceDiagram or stateDiagram-v2. This one starts with \"{content}\"."
                    ),
                    line,
                ));
            }
            continue;
        }
        let pending = reader.pending.take();
        if content == "{"
            && let Some(pending) = pending
        {
            reader.open(pending, true)?;
            continue;
        }
        if let Some(titled) = pattern!(r"^title(?:\s+(.*))?$").exec(content) {
            let said = c4_text(titled.or(1));
            let value = trim(&said);
            if !value.is_empty() {
                if title.is_none() {
                    title = Some(value.to_owned());
                } else {
                    more_titles += 1;
                }
            }
            continue;
        }
        if pattern!(r"^accTitle\s*:").test(content) {
            accessible_title = true;
            continue;
        }
        if let Some(described) = pattern!(r"^accDescr\s*([:{])").exec(content) {
            accessible_description = true;
            describing = described.or(1) == "{" && !content.contains('}');
            continue;
        }
        if content == "}" {
            if reader.opened.pop().is_none() {
                return Err(Stop::at("Unexpected }", line));
            }
            continue;
        }
        reader.statement(content, line)?;
    }

    let Some(header) = header else {
        return Err(Stop::at("Missing C4 diagram header", lines.len()));
    };
    if describing {
        return Err(Stop::at(
            "The accessible description is not closed with }",
            lines.len(),
        ));
    }
    if !reader.opened.is_empty() {
        return Err(Stop::at(
            "A boundary or deployment node is not closed with }",
            lines.len(),
        ));
    }
    let Reader {
        mut counts,
        unknown,
        elements,
        relationships,
        boxes,
        ids,
        element_styles,
        element_tags,
        rel_styles,
        rel_tags,
        legend,
        ..
    } = reader;

    let has = |kind: &str| elements.iter().any(|element| element.kind == kind);
    let level = match header {
        "C4Context" => "context",
        "C4Container" => "container",
        "C4Component" => "component",
        "C4Deployment" => "deployment",
        _ if has("component") => "component",
        _ if has("container") => "container",
        _ => "context",
    };

    // The boundary: the first System_ or Container_Boundary on the diagram itself that holds no other
    // boundary, or one such inside it (J96), which is then the boundary and it the one around.
    let framable = |b: &Box| matches!(b.kind, "softwareSystem" | "container");
    let holds_one = |b: &Box| match b.boxes[..] {
        [] => true,
        [inner] => framable(&boxes[inner]) && boxes[inner].boxes.is_empty(),
        _ => false,
    };
    let chosen = boxes.iter().position(|b| {
        level != "deployment" && b.parent.is_none() && !b.in_node && framable(b) && holds_one(b)
    });
    let inner = chosen.and_then(|at| boxes[at].boxes.first().copied());
    let as_boundary = |at: usize| json!({ "id": boxes[at].id, "kind": boxes[at].kind, "name": boxes[at].name, "members": boxes[at].members });
    let boundary = inner.or(chosen);
    let others: Vec<usize> = (0..boxes.len())
        .filter(|at| Some(*at) != chosen && Some(*at) != inner)
        .collect();
    // The boxes a boundary holds at any depth: it is read before those it holds.
    let mut deep: Vec<usize> = boxes.iter().map(|b| b.members.len()).collect();
    for (at, b) in boxes.iter().enumerate().rev() {
        if let Some(parent) = b.parent {
            deep[parent] += deep[at];
        }
    }
    let mut frames: HashMap<usize, Fields> = HashMap::new();
    if level == "deployment" {
        counts.more("deploymentBoundaries", others.len());
    } else {
        for &at in &others {
            let b = &boxes[at];
            let frame = Fields::default()
                .set("id", b.id.as_str())
                .set("name", b.name.as_str())
                .maybe("parent", b.parent.map(|parent| boxes[parent].id.as_str()))
                .set("members", b.members.clone());
            frames.insert(at, frame);
            if b.kind != "plain" || b.typed {
                counts.add("boundaryKinds");
            }
            if deep[at] == 0 {
                counts.add("emptyBoundaries");
            }
        }
    }
    let mut ends: HashSet<&str> = elements.iter().map(|element| element.id.as_str()).collect();
    ends.extend(boundary.map(|at| boxes[at].id.as_str()));

    // Relationships, each to known ends; those to a frame have no place.
    let mut kept: Vec<bool> = Vec::with_capacity(relationships.len());
    for read in &relationships {
        if let Some(end) = [&read.from, &read.to]
            .into_iter()
            .find(|end| !ids.contains(*end))
        {
            return Err(Stop::at(
                format!(
                    "Relationship {} -> {} refers to an unknown element: {end}",
                    read.from, read.to
                ),
                read.line,
            ));
        }
        kept.push(ends.contains(read.from.as_str()) && ends.contains(read.to.as_str()));
        if kept.last() == Some(&false) {
            counts.add("toFrames");
        }
    }

    // The styles by name, by what they name; those that name nothing the diagram has are counted.
    let mut by_name: HashMap<&str, Vec<&Style>> = HashMap::new();
    for (target, style) in &element_styles {
        by_name.entry(target).or_default().push(style);
    }
    let own = |id: &str| by_name.get(id).cloned().unwrap_or_default();

    let mut made_elements = Vec::with_capacity(elements.len());
    for element in elements {
        let style = counts.styled(&element.tags, &element_tags, &own(&element.id));
        counts.say(&style, element.sprite, element.link);
        let border = style.get("borderColor");
        let fill = match style.get("bgColor") {
            Some(background) => {
                if border.is_some() {
                    counts.add("borderColours");
                }
                nearest_fill_colour(background)
            }
            None => border.and_then(|border| nearest_fill_colour(border)),
        };
        let mut shape = element.shape;
        if let Some(said) = style.get("shape") {
            if look(said) == "EightSidedShape" && can_have_shape(element.kind) {
                shape = Some("octagon");
            } else {
                counts.add("shapes");
            }
        }
        made_elements.push(
            element
                .fields
                .maybe("shape", shape)
                .maybe("fill", fill)
                .done(),
        );
    }

    for (at, b) in boxes.iter().enumerate() {
        let style = counts.styled(&b.tags, &element_tags, &own(&b.id));
        counts.say(&style, false, b.link);
        if style.contains_key("shape") {
            counts.add("shapes");
        }
        let given: Vec<&String> = [style.get("borderColor"), style.get("bgColor")]
            .into_iter()
            .flatten()
            .collect();
        let Some(first) = given.first() else {
            continue;
        };
        if let Some(frame) = frames.remove(&at) {
            frames.insert(at, frame.maybe("colour", nearest_line_colour(first)));
            if given.len() > 1 {
                counts.add("boundaryColours");
            }
        } else {
            counts.more("boundaryColours", given.len());
        }
    }

    let mut by_ends: HashMap<&(String, String), Vec<&Style>> = HashMap::new();
    for (written, style) in &rel_styles {
        by_ends.entry(written).or_default().push(style);
    }
    let mut made_relationships = Vec::new();
    for (read, _) in relationships.iter().zip(&kept).filter(|(_, kept)| **kept) {
        let own = by_ends.get(&read.written).cloned().unwrap_or_default();
        let style = counts.styled(&read.tags, &rel_tags, &own);
        counts.say(&style, read.sprite, read.link);
        let line = match style.get("lineStyle").map(|said| look(said)).as_deref() {
            Some("DashedLine") => Some("dashed"),
            Some("DottedLine") => Some("dotted"),
            Some("BoldLine") => {
                counts.add("boldLines");
                None
            }
            Some("SolidLine") | None => None,
            Some(_) => {
                counts.add("lineStyles");
                None
            }
        };
        let relationship = Fields::default()
            .set("from", read.from.as_str())
            .set("to", read.to.as_str())
            .maybe("label", read.label.as_deref())
            .maybe("technology", read.technology.as_deref())
            .maybe(
                "colour",
                style
                    .get("lineColor")
                    .and_then(|colour| nearest_line_colour(colour)),
            )
            .maybe("line", line);
        made_relationships.push(relationship.done());
    }
    // A relationship to a frame is left out, not its style: it is said once, as the relationship.
    let written: HashSet<&(String, String)> =
        relationships.iter().map(|read| &read.written).collect();
    for (named, style) in &rel_styles {
        if !written.contains(named) {
            counts.add("missingStyles");
        } else if style.contains_key("offsetX") || style.contains_key("offsetY") {
            counts.add("offsets");
        }
    }
    counts.more(
        "missingStyles",
        element_styles
            .iter()
            .filter(|(target, _)| !ids.contains(target))
            .count(),
    );

    more_titles += usize::from(title.is_some() && front_title.is_some());
    let frames: Vec<Value> = others
        .iter()
        .filter_map(|at| frames.remove(at))
        .map(Fields::done)
        .collect();
    let diagram = Fields::default()
        .set("level", level)
        .maybe("title", title.or(front_title))
        .set("elements", made_elements)
        .set("relationships", made_relationships)
        .maybe("boundary", boundary.map(as_boundary))
        .maybe("enclosing", inner.and(chosen).map(as_boundary))
        .maybe("frames", (!frames.is_empty()).then_some(frames));

    let mut left = vec![
        (header == "C4Dynamic")
            .then(|| format!("that it is a dynamic diagram (read as a {level} diagram)")),
    ];
    left.extend(
        LEFT.iter()
            .map(|(what, one, many)| left_out(counts.0.get(what).copied().unwrap_or(0), one, many)),
    );
    let mut names: Vec<String> = Vec::new();
    for name in &unknown {
        if !names.contains(name) {
            names.push(name.clone());
        }
    }
    left.extend([
        legend.then(|| "the legend".to_owned()),
        left_out(more_titles, "more title", "more titles"),
        accessible_title.then(|| "the accessible title".to_owned()),
        accessible_description.then(|| "the accessible description".to_owned()),
        left_out(settings, "setting of Mermaid's", "settings of Mermaid's"),
        left_out(
            unknown.len(),
            "argument it has no place for",
            "arguments it has no place for",
        )
        .map(|said| format!("{said} ({})", names.join(", "))),
    ]);
    checked(diagram.done(), left)
}
