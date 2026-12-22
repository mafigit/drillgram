//! A class diagram of Mermaid's (`uml/mermaidClass.ts`): every class a box with its UML data, a
//! namespace a frame round its classes, a note on its own a sticky note, a relationship's ends and
//! marks its metaclass, its multiplicities, diamonds and arrows.

use std::collections::HashSet;

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::front_matter::unquoted;
use super::text::{Fills, Properties, label as plain, without_comment, without_directives};
use super::{DEEPEST, Made, checked, no_deeper, other_way};
use crate::import::members::{is_operation_text, parse_attribute, parse_operation};
use crate::import::pattern::{Found, give_up, pattern};
use crate::import::report::{Accessible, became, left_out};
use crate::import::{Fields, Stop, Taken, id_from, is_element_id};
use crate::js::{inherited, is_space, lower, trim};
use crate::uml_data::tidy_uml_element;

/// `ID` of the reference: a name in backticks, else letters, digits, `_` and a dash that starts no line.
macro_rules! id {
    () => {
        r"(?:`[^`]+`|[\p{L}\p{N}_](?:[\p{L}\p{N}_]|-(?![-.]))*)"
    };
}

/// What the text says of a class.
#[derive(Default)]
struct Class {
    name: String,
    annotations: Vec<String>,
    members: Vec<String>,
    description: Option<String>,
}

/// A namespace: the frame it stands in and the classes made in it, by their places among all.
struct Namespace {
    name: String,
    parent: Option<usize>,
    members: Vec<String>,
}

struct Relationship {
    from: String,
    to: String,
    label: Option<String>,
    technology: Option<String>,
    uml: Value,
}

#[derive(Default)]
struct Left {
    direction: Option<String>,
    styles: usize,
    clicks: usize,
    lollipops: usize,
    other_marks: usize,
    accessible: Accessible,
    settings: bool,
}

/// `unquoted` of the reference: a name as the file writes it, without its backticks. It takes the
/// last character away whatever it is.
fn bare(name: &str) -> &str {
    let Some(rest) = name.strip_prefix('`') else {
        return name;
    };
    let mut chars = rest.chars();
    if chars.next_back().is_some_and(|last| last.len_utf16() > 1) {
        give_up("a name that ends in half a character");
    }
    chars.as_str()
}

/// `noteText`: `\n` and `<br>` new lines, each line trimmed, without its markup.
fn note_text(said: &str) -> String {
    let text = plain(&said.replace("\\n", "\n"));
    trim(&text.split('\n').map(trim).collect::<Vec<_>>().join("\n")).to_owned()
}

/// `umlOf`.
fn uml_of(class: &Class) -> Option<Value> {
    let mut metaclass = None;
    let mut is_abstract = false;
    let mut stereotypes = Vec::new();
    for annotation in &class.annotations {
        let word: String = lower(annotation)
            .chars()
            .filter(|c| !is_space(*c))
            .collect();
        if inherited(&word) {
            give_up("an annotation by the name of what every object of JavaScript has");
        }
        let said = match word.as_str() {
            "interface" => Some("Interface"),
            "enumeration" | "enum" => Some("Enumeration"),
            "datatype" => Some("DataType"),
            _ => None,
        };
        if said.is_some() && metaclass.is_none() {
            metaclass = said;
        } else if word == "abstract" {
            is_abstract = true;
        } else {
            stereotypes.push(Value::from(annotation.as_str()));
        }
    }
    let (mut attributes, mut operations, mut literals) = (Vec::new(), Vec::new(), Vec::new());
    for text in &class.members {
        let named = || json!({ "name": text });
        if is_operation_text(text) {
            operations.push(parse_operation(text, true).unwrap_or_else(named));
        } else if metaclass == Some("Enumeration")
            && pattern!(concat!("^", id!(), "$"), "u").test(text)
        {
            literals.push(Value::from(text.as_str()));
        } else {
            attributes.push(parse_attribute(text, true).unwrap_or_else(named));
        }
    }
    let uml = json!({
        "metaclass": metaclass.unwrap_or("Class"),
        "isAbstract": is_abstract,
        "stereotypes": stereotypes,
        "attributes": attributes,
        "operations": operations,
        "literals": literals,
    });
    tidy_uml_element(Some(&uml))
}

/// `relationshipOf`: one of ours from a relationship line, and the lollipops and marks it leaves out.
fn relationship_of(found: &Found) -> (Relationship, usize, usize) {
    let mark = |group: usize| found.get(group).filter(|mark| *mark != "()");
    let lollipops = [4, 6]
        .into_iter()
        .filter(|group| found.get(*group) == Some("()"))
        .count();
    let (a, b) = (mark(4), mark(6));
    let dashed = found.get(5) == Some("..");
    let triangle = a == Some("<|") || b == Some("|>");
    // The general end, and what a dependency depends on, is the target: drawn on the left, the two swap.
    let swap = a == Some("<|") || (dashed && !triangle && a == Some("<") && b.is_none());
    let metaclass = match (triangle, dashed) {
        (true, true) => "Realization",
        (true, false) => "Generalization",
        (false, true) => "Dependency",
        (false, false) => "Association",
    };
    let association = metaclass == "Association";
    // The end whose mark an inheritance or a dependency keeps: the other end's mark has no place.
    let keeps_a = if triangle {
        a == Some("<|")
    } else {
        b != Some(">") && swap
    };
    let keeps_b = if triangle { !keeps_a } else { b == Some(">") };
    let other_marks = if association {
        0
    } else {
        usize::from(a.is_some() && !keeps_a) + usize::from(b.is_some() && !keeps_b)
    };
    let end = |mark: Option<&str>, cardinality: Option<&str>| {
        let end = Fields::default()
            .maybe(
                "multiplicity",
                cardinality.map(trim).filter(|said| !said.is_empty()),
            )
            .maybe(
                "aggregation",
                mark.filter(|_| association).and_then(|mark| match mark {
                    "*" => Some("composite"),
                    "o" => Some("shared"),
                    _ => None,
                }),
            )
            .maybe(
                "navigable",
                (association && matches!(mark, Some("<" | ">"))).then_some(true),
            );
        (!end.0.is_empty()).then(|| end.done())
    };
    let one = (found.or(1), end(a, found.get(3)));
    let other = (found.or(8), end(b, found.get(7)));
    let (source, target) = if swap { (other, one) } else { (one, other) };
    let uml = Fields::default()
        .set("metaclass", metaclass)
        .maybe("source", source.1)
        .maybe("target", target.1)
        .done();
    let text = trim(found.or(10));
    let bracket = pattern!(r"^(.*?)\s*\[([^\]]*)\]$").exec(text);
    let label = plain(bracket.as_ref().map_or(text, |found| found.or(1)));
    let technology = bracket.map(|found| trim(found.or(2)).to_owned());
    let some = |said: String| (!said.is_empty()).then_some(said);
    let relationship = Relationship {
        from: bare(source.0).to_owned(),
        to: bare(target.0).to_owned(),
        label: some(trim(&label).to_owned()),
        technology: technology.and_then(some),
        uml,
    };
    (relationship, lollipops, other_marks)
}

#[derive(PartialEq)]
enum Front {
    Before,
    Inside,
    After,
}

#[derive(Default)]
struct Reader {
    /// The classes by their names in the file, without backticks; their ids of ours are made of them.
    classes: IndexMap<String, Class>,
    namespaces: Vec<Namespace>,
    /// The namespaces the lines are in, the innermost last.
    inside: Vec<usize>,
    /// The notes on their own, as sticky notes.
    notes: Vec<String>,
    fills: Fills,
    left: Left,
    relationships: Vec<Relationship>,
    title: Option<String>,
    /// The class whose body the lines are in.
    open: Option<String>,
    in_description: bool,
}

impl Reader {
    /// `classNamed`.
    fn class(&mut self, written: &str, generic: Option<&str>) -> &mut Class {
        let id = bare(written);
        if !self.classes.contains_key(id) {
            self.classes.insert(
                id.to_owned(),
                Class {
                    name: id.to_owned(),
                    ..Class::default()
                },
            );
            if let Some(at) = self.inside.last() {
                self.namespaces[*at].members.push(id.to_owned());
            }
        }
        let class = &mut self.classes[id];
        if let Some(generic) = generic.filter(|_| class.name == id) {
            class.name = format!("{id}<{}>", &generic[1..generic.len() - 1]);
        }
        class
    }

    fn styled(&mut self, said: &Properties) {
        self.left.styles += usize::from(said.says_more(&["fill"]));
    }

    /// A statement after the header, outside a class's body.
    fn statement(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        if content == "}" {
            if self.inside.pop().is_none() {
                return Err(Stop::at("Unexpected }", line));
            }
        } else if let Some(found) =
            pattern!(r#"^namespace\s+([^\s[{]+)(?:\s*\["([^"]*)"\])?\s*\{$"#).exec(content)
        {
            let labelled = plain(found.or(2));
            let name = if trim(&labelled).is_empty() {
                bare(found.or(1))
            } else {
                trim(&labelled)
            };
            self.namespaces.push(Namespace {
                name: name.to_owned(),
                parent: self.inside.last().copied(),
                members: Vec::new(),
            });
            self.inside.push(self.namespaces.len() - 1);
            no_deeper(self.inside.len(), DEEPEST, "namespaces")?;
        } else if let Some(direction) = pattern!(r"^direction\s+(\w+)$").exec(content) {
            if let Some(way) = other_way(direction.or(1)) {
                self.left.direction = Some(way);
            }
        } else if let Some(defined) = pattern!(r"^classDef\s+([\w,-]+)\s+(.*)$").exec(content) {
            let said = Properties::read(defined.or(2));
            self.fills.define(defined.or(1), &said);
            self.styled(&said);
        } else if let Some(css) = pattern!(r#"^cssClass\s+"([^"]*)"\s+([\w-]+)$"#).exec(content) {
            for id in css.or(1).split(',').map(trim).filter(|id| !id.is_empty()) {
                self.class(id, None);
                self.fills.give(bare(id), css.or(2));
            }
        } else if let Some(style) = pattern!(r"^style\s+(\S+)\s+(.*)$").exec(content) {
            let said = Properties::read(style.or(2));
            if let Some(fill) = said.get("fill") {
                self.class(style.or(1), None);
                self.fills
                    .own
                    .insert(bare(style.or(1)).to_owned(), fill.to_owned());
            }
            self.styled(&said);
        } else if pattern!(r"^(click|link|callback)\s").test(content) {
            self.left.clicks += 1;
        } else if let Some(found) = pattern!(r"^acc(Title|Descr)\s*(\{)?").exec(content) {
            if found.or(1) == "Title" {
                self.left.accessible.title = true;
            } else {
                self.left.accessible.description = true;
            }
            self.in_description = found.get(2).is_some() && !content.ends_with('}');
        } else if let Some(titled) = pattern!(r"^title\s+(.+)$").exec(content) {
            self.title = Some(trim(titled.or(1)).to_owned());
        } else {
            return self.about_classes(content, line);
        }
        Ok(())
    }

    fn about_classes(&mut self, content: &str, line: usize) -> Result<(), Stop> {
        // `class Id`, `class Id~T~`, `class Id["Label"]`, `class Id:::css`, `class Id <<interface>>`.
        let declared = pattern!(
            concat!(
                r"^class\s+(",
                id!(),
                r#")(~[^~]*~)?(?:\s*\["([^"]*)"\])?(?:\s*<<\s*([^>]+?)\s*>>)?(?::::([\w-]+))?(?:\s*<<\s*([^>]+?)\s*>>)?\s*(\{)?\s*(\})?$"#
            ),
            "u"
        );
        let annotated = pattern!(concat!(r"^<<\s*([^>]+?)\s*>>\s*(", id!(), ")$"), "u");
        let noted = pattern!(
            concat!(r"^note\s+for\s+(", id!(), r#")\s+"([\s\S]*)"$"#),
            "u"
        );
        let related = pattern!(
            concat!(
                "^(",
                id!(),
                r#")(~[^~]*~)?\s*(?:"([^"]*)"\s*)?(<\||\*|o(?=[-.])|<|\(\))?(--|\.\.)(\|>|\*|o(?=\s)|>|\(\))?\s*(?:"([^"]*)"\s*)?("#,
                id!(),
                r")(~[^~]*~)?\s*(?::\s*(.*))?$"
            ),
            "u"
        );
        if let Some(found) = declared.exec(content) {
            let written = found.or(1);
            let class = self.class(written, found.get(2));
            if let Some(said) = found.get(3).filter(|said| !trim(said).is_empty()) {
                let name = plain(said);
                if !trim(&name).is_empty() {
                    class.name = trim(&name).to_owned();
                }
            }
            class.annotations.extend(
                [found.get(4), found.get(6)]
                    .into_iter()
                    .flatten()
                    .map(str::to_owned),
            );
            if let Some(css) = found.get(5) {
                self.fills.give(bare(written), css);
            }
            if found.get(7).is_some() && found.get(8).is_none() {
                self.open = Some(bare(written).to_owned());
            }
        } else if let Some(found) = annotated.exec(content) {
            self.class(found.or(2), None)
                .annotations
                .push(found.or(1).to_owned());
        } else if let Some(found) = noted.exec(content) {
            let said = note_text(found.or(2));
            let class = self.class(found.or(1), None);
            if !said.is_empty() {
                class.description = Some(match class.description.take() {
                    Some(known) => format!("{known}\n{said}"),
                    None => said,
                });
            }
        } else if let Some(found) = pattern!(r#"^note\s+"([\s\S]*)"$"#).exec(content) {
            // A note on its own: a sticky note, as Mermaid draws it.
            let said = note_text(found.or(1));
            if !said.is_empty() {
                self.notes.push(said);
            }
        } else if let Some(found) = related.exec(content) {
            self.class(found.or(1), found.get(2));
            self.class(found.or(8), found.get(9));
            let (relationship, lollipops, other_marks) = relationship_of(&found);
            self.relationships.push(relationship);
            self.left.lollipops += lollipops;
            self.left.other_marks += other_marks;
        } else if let Some(found) =
            pattern!(concat!("^(", id!(), r")\s*:\s*(.+)$"), "u").exec(content)
        {
            let said = trim(found.or(2));
            let annotation = pattern!(r"^<<\s*(.+?)\s*>>$").exec(said);
            let class = self.class(found.or(1), None);
            match annotation {
                Some(annotation) => class.annotations.push(annotation.or(1).to_owned()),
                None => class.members.push(said.to_owned()),
            }
        } else {
            return Err(Stop::at(format!("Unsupported statement: {content}"), line));
        }
        Ok(())
    }
}

/// The lines of a text, a note whose quotes are not closed on its line as one with those it goes
/// on over, which are left empty.
fn noted_lines(body: &str) -> Vec<String> {
    let mut lines: Vec<String> = body.split('\n').map(str::to_owned).collect();
    let odd = |line: &str| line.matches('"').count() % 2 == 1;
    // Where the quotes after a line are next closed, looked for from the end once.
    let mut next_odd = vec![lines.len(); lines.len() + 1];
    for at in (0..lines.len()).rev() {
        next_odd[at] = if odd(&lines[at]) {
            at
        } else {
            next_odd[at + 1]
        };
    }
    let mut at = 0;
    while at < lines.len() {
        if pattern!(r"^\s*note\b").test(&lines[at]) && odd(&lines[at]) {
            let end = next_odd[at + 1];
            if end < lines.len() {
                lines[at] = lines[at..=end].join("\n");
                lines[at + 1..=end].iter_mut().for_each(String::clear);
                at = end;
            }
        }
        at += 1;
    }
    lines
}

/// `readMermaidClass`.
pub(super) fn read(text: &str) -> Result<Made, Stop> {
    let (body, directives) = without_directives(text);
    let mut reader = Reader::default();
    let mut started = false;
    let mut front = Front::Before;
    for (index, raw) in noted_lines(&body).iter().enumerate() {
        let line = index + 1;
        let content = trim(without_comment(raw, false));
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
        if reader.in_description {
            reader.in_description = !content.ends_with('}');
            continue;
        }
        if content.is_empty() || content.starts_with("%%") {
            continue;
        }
        if !started {
            if content != "classDiagram" && content != "classDiagram-v2" {
                return Err(Stop::at(
                    format!("Expected classDiagram, got: {content}"),
                    line,
                ));
            }
            started = true;
            continue;
        }
        if let Some(id) = &reader.open {
            if content == "}" {
                reader.open = None;
                continue;
            }
            let class = &mut reader.classes[id.as_str()];
            match pattern!(r"^<<\s*(.+?)\s*>>$").exec(content) {
                Some(annotation) => class.annotations.push(annotation.or(1).to_owned()),
                None => class.members.push(content.to_owned()),
            }
            continue;
        }
        reader.statement(content, line)?;
    }
    if !started {
        return Err(Stop::whole("Expected classDiagram"));
    }
    if let Some(id) = &reader.open {
        return Err(Stop::whole(format!("The class {id} is not closed")));
    }
    let Reader {
        classes,
        namespaces,
        notes,
        fills,
        left,
        relationships,
        title,
        ..
    } = reader;

    // Ids of ours: a name that is one keeps it, any other gets one made from it, none claimed twice.
    let mut taken = Taken::default();
    classes
        .keys()
        .filter(|name| is_element_id(name))
        .for_each(|name| taken.take(name));
    let ids: IndexMap<&str, String> = classes
        .keys()
        .map(|name| {
            (
                name.as_str(),
                if is_element_id(name) {
                    name.clone()
                } else {
                    taken.free(&id_from(name, "c_"), "_")
                },
            )
        })
        .collect();
    let id_of = |name: &String| ids.get(name.as_str()).cloned().unwrap_or_default();
    let mut elements: Vec<Value> = Vec::with_capacity(classes.len() + notes.len());
    for (name, class) in &classes {
        elements.push(
            Fields::default()
                .set("id", id_of(name))
                .set("kind", "box")
                .set("name", class.name.as_str())
                .maybe("description", class.description.as_deref())
                .maybe("fill", fills.of(name, true))
                .maybe("uml", uml_of(class))
                .done(),
        );
    }
    // A note's id is none of a class's.
    for (at, note) in notes.iter().enumerate() {
        let id = taken.free(&format!("note{}", at + 1), "_");
        elements.push(json!({ "id": id, "kind": "box", "name": note, "shape": "stickyNote" }));
    }
    let holding: HashSet<usize> = namespaces.iter().filter_map(|one| one.parent).collect();
    let id_at = |at: usize| format!("namespace{}", at + 1);
    let frames: Vec<Value> = namespaces
        .iter()
        .enumerate()
        .filter(|(at, one)| !one.members.is_empty() || holding.contains(at))
        .map(|(at, one)| {
            Fields::default()
                .set("id", id_at(at))
                .set("name", one.name.as_str())
                .maybe("parent", one.parent.map(id_at))
                .set("members", one.members.iter().map(id_of).collect::<Vec<_>>())
                .done()
        })
        .collect();
    let relationships: Vec<Value> = relationships
        .into_iter()
        .map(|one| {
            Fields::default()
                .set("from", id_of(&one.from))
                .set("to", id_of(&one.to))
                .maybe("label", one.label)
                .maybe("technology", one.technology)
                .set("uml", one.uml)
                .done()
        })
        .collect();
    let diagram = Fields::default()
        .set("level", "context")
        .maybe("title", title)
        .set("elements", elements)
        .set("relationships", relationships)
        .set("notation", "umlClass")
        .maybe("frames", (!frames.is_empty()).then_some(frames));
    let drawn = if left.lollipops == 1 {
        "drawn as a plain line"
    } else {
        "drawn as plain lines"
    };
    let said = vec![
        left.direction.map(|way| format!("the direction \"{way}\"")),
        left_out(
            left.styles,
            "style of outlines or text",
            "styles of outlines or text",
        ),
        left_out(
            left.clicks,
            "click action or link",
            "click actions and links",
        ),
        became(
            left.lollipops,
            "lollipop interface",
            "lollipop interfaces",
            drawn,
        ),
        left_out(
            left.other_marks,
            "mark at the other end of an inheritance or dependency arrow",
            "marks at the other ends of inheritance or dependency arrows",
        ),
        left.accessible.said(),
        left_out(directives, "setting of Mermaid's", "settings of Mermaid's"),
        left.settings
            .then(|| "the settings of its front matter".to_owned()),
    ];
    checked(diagram.done(), said)
}
