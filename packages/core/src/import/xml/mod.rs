//! An XML document as a tree of elements, as the import reads one (`uml/xmiDom.ts`): for draw.io's
//! files and for XMI's. An element says its namespace and local name, its attributes as they are
//! written, its text and what is in it; `xmi:id`, `xmi:type` and `xmi:idref` by their meaning.
//!
//! The reference leaves the grammar to a package (fast-xml-parser 5.12): its check for
//! well-formedness first, then its parser, each with a way of its own with what is not quite XML,
//! and says its words where they refuse. `check` and `read` answer as those two do, in code of our
//! own; what stands before the root element, entities and namespaces are the reference's own.

mod check;
mod read;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{Map, Value, json};

use super::Stop;
use super::pattern::{give_up, pattern};
use crate::js::{inherited, is_space, length};
pub(super) use read::Attributes;
use read::{Child, Raw};

/// The most characters a file's entities may make, all their uses together.
const ENTITY_TEXT_LIMIT: usize = 10_000_000;
/// The most tags a document may have: further, its elements would fill the memory.
const MOST_TAGS: usize = 2_000_000;
/// How deep entities may refer to one another: further, the reference's stack comes to its end.
const DEEPEST_ENTITY: usize = 300;

/// An element: its children by their place among the document's, where the root is the first.
#[derive(Debug, Default)]
pub(super) struct Element {
    /// The namespace of its name, empty for none.
    pub(super) ns: Rc<str>,
    pub(super) local: String,
    pub(super) attributes: Attributes,
    pub(super) children: Vec<usize>,
    pub(super) text: String,
    /// The element it is in.
    pub(super) parent: Option<usize>,
    /// What XMI says of it, in the order it does: `id`, `type` and `idref`.
    xmi: Vec<(&'static str, String)>,
}

impl Element {
    pub(super) fn attr(&self, name: &str) -> Option<&str> {
        self.attributes.get(name).map(String::as_str)
    }

    fn of_xmi(&self, what: &str) -> Option<&str> {
        let mut said = self.xmi.iter();
        said.find(|(one, _)| *one == what)
            .map(|(_, said)| said.as_str())
    }

    /// `xmi:id`, or `xmi:uuid` without one.
    pub(super) fn id(&self) -> Option<&str> {
        self.of_xmi("id")
    }

    /// `xmi:type` without its prefix.
    pub(super) fn said_type(&self) -> Option<&str> {
        self.of_xmi("type")
    }

    pub(super) fn idref(&self) -> Option<&str> {
        self.of_xmi("idref")
    }

    /// `id` is `xmi:id`, or `xmi:uuid` without one; `type` is `xmi:type` without its prefix.
    fn say(&mut self, what: &'static str, value: String) {
        match self.xmi.iter_mut().find(|(one, _)| *one == what) {
            Some((_, said)) => *said = value,
            None => self.xmi.push((what, value)),
        }
    }
}

/// A document read: its elements in the order they start in, the root first.
#[derive(Debug)]
pub(super) struct Document {
    pub(super) elements: Vec<Element>,
}

impl Document {
    pub(super) fn root(&self) -> &Element {
        &self.elements[0]
    }

    /// The elements in one, in order.
    pub(super) fn children<'d>(&'d self, of: &'d Element) -> impl Iterator<Item = &'d Element> {
        of.children.iter().map(|at| &self.elements[*at])
    }

    /// The document as the tests compare it with `parseXml`'s: without the way up.
    pub(super) fn json(&self) -> Value {
        self.json_of(0)
    }

    fn json_of(&self, at: usize) -> Value {
        let one = &self.elements[at];
        let attributes: Map<String, Value> = one
            .attributes
            .iter()
            .map(|(name, value)| (name.clone(), json!(value)))
            .collect();
        let children: Vec<Value> = one.children.iter().map(|at| self.json_of(*at)).collect();
        let mut said = json!({
            "ns": &*one.ns,
            "local": one.local,
            "attributes": attributes,
            "children": children,
            "text": one.text,
        });
        for (what, value) in &one.xmi {
            said[*what] = json!(value);
        }
        said
    }
}

/// How a web page starts (`isWebPage`): a page given in place of the file.
fn is_web_page(text: &str) -> bool {
    let trimmed = |text: &str| text.len() - text.trim_start_matches(is_space).len();
    let starts = |text: &str| pattern!(r"^<(?:!DOCTYPE\s+html\b|html[\s>])", "i").test(text);
    let mut rest = &text[trimmed(text)..];
    if let Some(after) = rest
        .get(..5)
        .filter(|start| start.eq_ignore_ascii_case("<?xml"))
        .and_then(|_| rest[5..].find('>'))
        .filter(|end| rest[5..5 + end].ends_with('?'))
    {
        rest = &rest[5 + after + 1..];
        rest = &rest[trimmed(rest)..];
    }
    while let Some(comment) = rest.strip_prefix("<!--") {
        let Some(end) = comment.find("-->") else {
            return false;
        };
        rest = &comment[end + 3..];
        rest = &rest[trimmed(rest)..];
    }
    starts(rest)
}

/// An entity a file declares: its text, or where outside the file it is.
enum Declared<'t> {
    Text(&'t str),
    Outside(&'t str),
}

/// A file's DOCTYPE (`doctypeOf`): where it stands, and its internal subset.
struct Doctype<'t> {
    from: usize,
    to: usize,
    subset: &'t str,
}

/// The place after `what`, looked for from `at`; the end of the text where it is not.
fn after(text: &str, at: usize, what: &str) -> usize {
    text[at..]
        .find(what)
        .map_or(text.len(), |found| at + found + what.len())
}

/// The DOCTYPE of a file, when it has one before its root element.
fn doctype_of(text: &str) -> Option<Doctype<'_>> {
    // After the XML declaration, comments and processing instructions, if any.
    let spaces = |at: usize| text.len() - text[at..].trim_start_matches(is_space).len();
    let mut from = spaces(0);
    loop {
        let rest = &text[from..];
        let after = [("<?", "?>"), ("<!--", "-->")]
            .into_iter()
            .find_map(|(opens, closes)| Some(rest.strip_prefix(opens)?.split_once(closes)?.1));
        match after {
            Some(after) => from = spaces(text.len() - after.len()),
            None => break,
        }
    }
    if !text[from..].starts_with("<!DOCTYPE") {
        return None;
    }
    let bytes = text.as_bytes();
    let literal = |at: usize| after(text, at + 1, if bytes[at] == b'"' { "\"" } else { "'" });
    let mut at = from + 9;
    let mut subset = "";
    while at < bytes.len() && bytes[at] != b'>' {
        match bytes[at] {
            b'"' | b'\'' => at = literal(at),
            b'[' => {
                // Up to its `]`, past its literals, comments and processing instructions.
                at += 1;
                let start = at;
                while at < bytes.len() && bytes[at] != b']' {
                    at = match bytes[at] {
                        b'"' | b'\'' => literal(at),
                        b'<' if bytes[at..].starts_with(b"<!--") => after(text, at, "-->"),
                        b'<' if bytes[at..].starts_with(b"<?") => after(text, at, "?>"),
                        _ => at + 1,
                    };
                }
                subset = &text[start..at];
                at += 1;
            }
            _ => at += 1,
        }
    }
    Some(Doctype {
        from,
        to: (at + 1).min(text.len()),
        subset,
    })
}

/// The general entities an internal subset declares, without its comments: the first of a name counts.
fn declared(subset: &str) -> HashMap<&str, Declared<'_>> {
    let mut entities = HashMap::new();
    let declaration = pattern!(
        r#"<!ENTITY\s+(%\s+)?([^\s%"'>]+)\s+(?:(?:"([^"]*)"|'([^']*)')|(?:SYSTEM|PUBLIC\s+(?:"[^"]*"|'[^']*'))\s+(?:"([^"]*)"|'([^']*)'))[^>]*>"#
    );
    for found in declaration.find_all(subset) {
        if found.get(1).is_some() {
            continue;
        }
        let said = match found.get(3).or(found.get(4)) {
            Some(text) => Declared::Text(text),
            None => Declared::Outside(found.get(5).unwrap_or(found.or(6))),
        };
        entities.entry(found.or(2)).or_insert(said);
    }
    entities
}

/// A reference `&…;` at the start of a text: its name, with the `#` of a number.
fn reference(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    let end = if bytes.get(1) == Some(&b'#') {
        let hex = bytes.get(2) == Some(&b'x');
        let from = if hex { 3 } else { 2 };
        let digits = |b: &&u8| {
            if hex {
                b.is_ascii_hexdigit()
            } else {
                b.is_ascii_digit()
            }
        };
        let many = bytes[from..].iter().take_while(digits).count();
        (many > 0).then_some(from + many)?
    } else {
        let first = *bytes.get(1)?;
        if !(first.is_ascii_alphabetic() || matches!(first, b'_' | b':')) {
            return None;
        }
        let is_name =
            |b: &&u8| b.is_ascii_alphanumeric() || matches!(**b, b'_' | b'.' | b':' | b'-');
        1 + bytes[1..].iter().take_while(is_name).count()
    };
    (bytes.get(end) == Some(&b';')).then(|| &text[1..end])
}

/// A character by its number, the way `&#…;` writes it.
fn by_number(said: &str) -> Result<char, Stop> {
    let code = match said.strip_prefix("#x") {
        Some(hex) => u32::from_str_radix(hex, 16),
        None => said[1..].parse(),
    };
    // Leading zeros are no larger number; anything else that does not fit is past the last character.
    let code = code.unwrap_or(u32::MAX);
    if code > 0x10ffff {
        return Err(Stop::whole(format!(
            "This is no XML: &{said}; refers to no character."
        )));
    }
    Ok(char::from_u32(code).unwrap_or_else(|| {
        give_up("half of a character by its code");
        '\u{fffd}'
    }))
}

/// The file's own entities (`entityReader`).
struct Entities<'t> {
    declared: HashMap<&'t str, Declared<'t>>,
    read: HashMap<String, Rc<str>>,
    reading: HashSet<String>,
    /// How many characters they made so far.
    made: usize,
}

impl Entities<'_> {
    /// `xmlDecode`: a text with XML's references read: the five entities, characters by number, and
    /// the file's own entities.
    fn decoded(&mut self, text: &str) -> Result<String, Stop> {
        let mut said = String::with_capacity(text.len());
        let mut rest = text;
        while let Some(at) = rest.find('&') {
            said.push_str(&rest[..at]);
            rest = &rest[at..];
            let Some(name) = reference(rest) else {
                said.push('&');
                rest = &rest[1..];
                continue;
            };
            let whole = &rest[..name.len() + 2];
            rest = &rest[whole.len()..];
            match name {
                "amp" => said.push('&'),
                "lt" => said.push('<'),
                "gt" => said.push('>'),
                "quot" => said.push('"'),
                "apos" => said.push('\''),
                _ if name.starts_with('#') => said.push(by_number(name)?),
                _ if inherited(name) => {
                    give_up("an entity with the name of what every object of JavaScript has");
                }
                _ => match self.entity(name)? {
                    Some(text) => said.push_str(&text),
                    None => said.push_str(whole),
                },
            }
        }
        said.push_str(rest);
        Ok(said)
    }

    fn count(&mut self, text: Rc<str>) -> Result<Option<Rc<str>>, Stop> {
        self.made += length(&text);
        if self.made > ENTITY_TEXT_LIMIT {
            return Err(Stop::whole(
                "This is XML Drillgram does not read: its entities make more than 10,000,000 characters.",
            ));
        }
        Ok(Some(text))
    }

    fn entity(&mut self, name: &str) -> Result<Option<Rc<str>>, Stop> {
        if let Some(done) = self.read.get(name) {
            let done = done.clone();
            return self.count(done);
        }
        let text = match self.declared.get(name) {
            None => return Ok(None),
            Some(Declared::Outside(place)) => {
                return Err(Stop::whole(format!(
                    "This is XML Drillgram does not read: the entity {name} is outside the file ({place}), and it is not fetched."
                )));
            }
            Some(Declared::Text(text)) => *text,
        };
        if self.reading.contains(name) {
            return Err(Stop::whole(format!(
                "This is no XML: the entity {name} refers to itself."
            )));
        }
        if self.reading.len() > DEEPEST_ENTITY {
            give_up("entities too deep in one another");
            return Ok(None);
        }
        // The characters by number are read first, then the references.
        let mut replacement = String::with_capacity(text.len());
        let mut rest = text;
        while let Some(at) = rest.find("&#") {
            replacement.push_str(&rest[..at]);
            rest = &rest[at..];
            match reference(rest) {
                Some(number) => {
                    replacement.push(by_number(number)?);
                    rest = &rest[number.len() + 2..];
                }
                None => {
                    replacement.push_str("&#");
                    rest = &rest[2..];
                }
            }
        }
        replacement.push_str(rest);
        if replacement.contains('<') {
            return Err(Stop::whole(format!(
                "This is XML Drillgram does not read: the entity {name} holds markup."
            )));
        }
        self.reading.insert(name.to_owned());
        let text: Rc<str> = self.decoded(&replacement)?.into();
        self.reading.remove(name);
        self.read.insert(name.to_owned(), text.clone());
        self.count(text)
    }
}

/// A namespace a prefix stands for, and whether it is XMI's (`isXmiNamespace`).
#[derive(Clone)]
struct Named {
    prefix: String,
    ns: Rc<str>,
    is_xmi: bool,
}

pub(super) fn is_xmi_namespace(ns: &str) -> bool {
    let ns = ns.to_ascii_lowercase();
    ns.contains("omg.org/spec/xmi/") || ns.contains("schema.omg.org/spec/xmi")
}

/// The namespace of a prefix among those in scope.
fn named<'s>(scope: &'s [Named], prefix: &str) -> Option<&'s Named> {
    let found = scope.iter().rev().find(|one| one.prefix == prefix);
    if found.is_none() && inherited(prefix) {
        give_up("a prefix with the name of what every object of JavaScript has");
    }
    found
}

/// `build`: the element a tag is, with all that is in it.
fn build(
    raw: &mut Raw,
    at: usize,
    scope: &[Named],
    entities: &mut Entities,
    parent: Option<usize>,
    into: &mut Vec<Element>,
) -> Result<usize, Stop> {
    let tag = std::mem::take(&mut raw.nodes[at]);
    let mut attributes = tag.attributes;
    for (_, value) in &mut attributes {
        if value.contains('&') {
            *value = entities.decoded(value)?;
        }
    }
    // The namespaces in scope: the parent's, unless this element declares some of its own.
    let own: Vec<Named> = attributes
        .iter()
        .filter_map(|(name, ns)| {
            let prefix = match name.strip_prefix("xmlns")? {
                "" => "",
                prefix => prefix.strip_prefix(':')?,
            };
            if inherited(prefix) {
                give_up("a prefix with the name of what every object of JavaScript has");
            }
            Some(Named {
                prefix: prefix.to_owned(),
                is_xmi: is_xmi_namespace(ns),
                ns: ns.as_str().into(),
            })
        })
        .collect();
    let wider;
    let scope = if own.is_empty() {
        scope
    } else {
        wider = [scope, &own].concat();
        &wider
    };
    let (prefix, local) = tag.name.split_once(':').unwrap_or(("", &tag.name));
    let local = local.split_once(':').map_or(local, |(local, _)| local);
    let mut element = Element {
        ns: named(scope, prefix).map_or_else(|| "".into(), |one| one.ns.clone()),
        local: local.to_owned(),
        parent,
        ..Element::default()
    };
    // XMI's own attributes, by the namespace of their prefix.
    for (name, value) in &attributes {
        let Some((prefix, what)) = name.split_once(':') else {
            continue;
        };
        if name.starts_with("xmlns") || !named(scope, prefix).is_some_and(|one| one.is_xmi) {
            continue;
        }
        match what {
            "id" => element.say("id", value.clone()),
            "uuid" if !element.xmi.iter().any(|(one, _)| *one == "id") => {
                element.say("id", value.clone());
            }
            "type" => {
                let said = value
                    .split_once(':')
                    .map_or(value.as_str(), |(_, said)| said);
                element.say("type", said.to_owned());
            }
            "idref" => element.say("idref", value.clone()),
            _ => {}
        }
    }
    element.attributes = attributes;
    let here = into.len();
    into.push(element);
    for child in tag.children {
        match child {
            Child::Text(text) if text.contains('&') => {
                let said = entities.decoded(&text)?;
                into[here].text.push_str(&said);
            }
            Child::Text(text) => into[here].text.push_str(&text),
            Child::Node(node) => {
                let built = build(raw, node, scope, entities, Some(here), into)?;
                into[here].children.push(built);
            }
        }
    }
    Ok(here)
}

/// `parseXml`: XML as its tree, or the words it is refused with, at a line where it is no XML.
pub(super) fn parse(given: &str) -> Result<Document, Stop> {
    if is_web_page(given) {
        return Err(Stop::whole(
            "This is a web page (HTML), not the file: a site may have shown a page in place of it. Download the file itself.",
        ));
    }
    // The DOCTYPE goes, its lines kept, so that a mistake is still said at its line.
    let doctype = doctype_of(given);
    let without;
    let text = match &doctype {
        None => given,
        Some(Doctype { from, to, .. }) => {
            let lines = given[*from..*to].matches('\n').count();
            without = [&given[..*from], &"\n".repeat(lines), &given[*to..]].concat();
            &without
        }
    };
    let subset = doctype.as_ref().map_or("", |doctype| doctype.subset);
    let subset = pattern!(r"<!--[\s\S]*?-->").replace_all(subset, |_| String::new());
    let mut entities = Entities {
        declared: declared(&subset),
        read: HashMap::new(),
        reading: HashSet::new(),
        made: 0,
    };
    check::check(text)?;
    if text.bytes().filter(|b| *b == b'<').count() > MOST_TAGS {
        return Err(Stop::Unported(
            "an XML document of more than two million tags".into(),
        ));
    }
    let mut raw = read::read(text)?;
    let mut elements = Vec::with_capacity(raw.nodes.len());
    let roots = std::mem::take(&mut raw.nodes[0].children);
    let mut found = 0;
    for root in roots {
        if let Child::Node(root) = root {
            build(&mut raw, root, &[], &mut entities, None, &mut elements)?;
            found += 1;
        }
    }
    if found != 1 {
        return Err(Stop::whole("This is no XML: not one root element"));
    }
    Ok(Document { elements })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::pattern::{begin, given_up};

    fn read(text: &str) -> String {
        begin();
        let read = parse(text);
        if let Some(why) = given_up() {
            return format!("given up: {why}");
        }
        match read {
            Ok(document) => document.json().to_string(),
            Err(Stop::Refused { words, line }) => format!("{line:?} {words}"),
            Err(Stop::Unported(why)) => why,
        }
    }

    #[test]
    fn reads_names_text_and_what_xmi_says() {
        assert_eq!(
            read(
                r#"<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "&#38;lt;&y;"><!ENTITY y 'z'>]>
<x:a xmlns:x="urn:x" xmlns:i="http://www.omg.org/spec/XMI/20131001" i:type="x:B" i:id="1">p<![CDATA[<q>]]><b t="&x;"/>&amp;</x:a>"#
            ),
            r#"{"ns":"urn:x","local":"a","attributes":{"xmlns:x":"urn:x","xmlns:i":"http://www.omg.org/spec/XMI/20131001","i:type":"x:B","i:id":"1"},"children":[{"ns":"","local":"b","attributes":{"t":"<z"},"children":[],"text":""}],"text":"p<q>&","type":"B","id":"1"}"#
        );
    }

    #[test]
    fn refuses_in_the_words_of_the_reference() {
        for (text, words) in [
            ("", "Some(1) This is no XML: Start tag expected."),
            (
                "<a>\n<b></a>",
                "Some(2) This is no XML: Expected closing tag 'b' (opened in line 2, col 1) instead of closing tag 'a'.",
            ),
            ("<a/><b/>", "None This is no XML: not one root element"),
            (
                "<!-- x --> <HTML>",
                "None This is a web page (HTML), not the file: a site may have shown a page in place of it. Download the file itself.",
            ),
            (
                "<a>&#x110000;</a>",
                "None This is no XML: &#x110000; refers to no character.",
            ),
            (
                "<!DOCTYPE a [<!ENTITY b '&b;'>]><a>&b;</a>",
                "None This is no XML: the entity b refers to itself.",
            ),
            (
                "<!DOCTYPE a [<!ENTITY b SYSTEM 'c'>]><a>&b;</a>",
                "None This is XML Drillgram does not read: the entity b is outside the file (c), and it is not fetched.",
            ),
        ] {
            assert_eq!(read(text), words, "{text}");
        }
    }

    #[test]
    fn stops_where_entities_make_too_much() {
        let doubled: String = (1..40)
            .map(|n| format!("<!ENTITY e{n} \"&e{};&e{};\">", n - 1, n - 1))
            .collect();
        let laughs = format!("<!DOCTYPE a [<!ENTITY e0 \"ha\">{doubled}]><a>&e39;</a>");
        assert!(read(&laughs).contains("more than 10,000,000 characters"));
        let deep: String = (1..5000)
            .map(|n| format!("<!ENTITY e{n} \"&e{};\">", n - 1))
            .collect();
        let deep = format!("<!DOCTYPE a [<!ENTITY e0 \"ha\">{deep}]><a>&e4999;</a>");
        assert_eq!(read(&deep), "given up: entities too deep in one another");
    }

    #[test]
    fn looks_through_many_comments_at_once() {
        let many = format!("{}<a/>", "<!-- c -->".repeat(100_000));
        assert!(read(&many).starts_with("{\"ns\""));
        let page = format!("{}<html>", "<!-- c -->".repeat(1000));
        assert!(read(&page).contains("web page"));
    }
}
