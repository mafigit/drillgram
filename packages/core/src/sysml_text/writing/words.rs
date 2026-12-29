//! SysML v2 text from a plain description (`packages/model/src/sysml/text/writer.ts`). A member is its lines, not
//! indented; a body has those of its members four spaces deeper.

use serde_json::Value;

use crate::js::{is_space, trim};
use crate::scene::frames::sysml_keyword;
use crate::sysml::sysml_name;

/// A member of a body as its lines.
pub(super) type Lines = Vec<String>;

/// A text of a value; none where it is left out.
pub(super) fn text<'v>(of: Option<&'v Value>, key: &str) -> Option<&'v str> {
    of?.get(key)?.as_str()
}

pub(super) fn list<'v>(of: Option<&'v Value>, key: &str) -> &'v [Value] {
    let list = of.and_then(|of| of.get(key)).and_then(Value::as_array);
    list.map_or(&[], Vec::as_slice)
}

pub(super) fn texts<'v>(of: Option<&'v Value>, key: &str) -> impl Iterator<Item = &'v str> {
    list(of, key).iter().filter_map(Value::as_str)
}

pub(super) fn is(of: Option<&Value>, key: &str) -> bool {
    of.and_then(|of| of.get(key)) == Some(&Value::Bool(true))
}

/// What is said of these, joined by a space.
pub(super) fn spaced(words: &[Option<String>]) -> String {
    let said: Vec<&str> = words.iter().flatten().map(String::as_str).collect();
    said.join(" ")
}

/// `sysmlQualifiedName`.
pub(super) fn qualified(names: &[String]) -> String {
    let names: Vec<String> = names.iter().map(|name| sysml_name(name)).collect();
    names.join("::")
}

/// `split(/\r\n|\r|\n/)`.
fn split(text: &str) -> Vec<String> {
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    text.split('\n').map(str::to_string).collect()
}

fn is_blank(line: &str) -> bool {
    line.chars().all(is_space)
}

/// A text as a member: a line of nothing but space is an empty one.
pub(super) fn member(text: &str) -> Lines {
    let mut lines = split(text);
    for line in lines.iter_mut().filter(|line| is_blank(line)) {
        line.clear();
    }
    lines
}

/// Lines four spaces deeper, an empty one empty.
pub(super) fn deeper(lines: Lines) -> impl Iterator<Item = String> {
    lines.into_iter().map(|line| match line.as_str() {
        "" => line,
        _ => format!("    {line}"),
    })
}

/// `sysmlComment`: on one line, or a line for each of its lines, each starting with ` * `.
pub(super) fn comment(body: &str) -> Lines {
    let lines = split(&trim(body).replace("*/", "* /"));
    if let [line] = &lines[..] {
        return vec![format!("/* {line} */")];
    }
    let line = |line: String| match is_blank(&line) {
        true => " *".to_string(),
        false => format!(" * {}", line.trim_end_matches(is_space)),
    };
    let first = std::iter::once("/*".to_string());
    let lines = first.chain(lines.into_iter().map(line));
    lines.chain([" */".to_string()]).collect()
}

pub(super) fn doc(body: &str) -> Lines {
    let mut lines = comment(body);
    lines[0].insert_str(0, "doc ");
    lines
}

/// `sysmlMultiplicity`: in brackets.
pub(super) fn many(multiplicity: &str) -> String {
    let trimmed = trim(multiplicity);
    match trimmed.starts_with('[') {
        true => trimmed.to_string(),
        false => format!("[{trimmed}]"),
    }
}

/// `SysmlElementDescription`: a package, a definition or a usage, its members as they are written.
#[derive(Default)]
pub(super) struct Described<'d> {
    pub metaclass: &'d str,
    pub name: &'d str,
    pub short_name: Option<&'d str>,
    pub is_abstract: bool,
    pub direction: Option<&'d str>,
    pub typed: Option<String>,
    pub is_conjugated: bool,
    pub multiplicity: Option<&'d str>,
    pub specializes: Vec<String>,
    pub redefines: Vec<String>,
    pub doc: Option<&'d str>,
    pub members: Vec<Lines>,
}

impl<'d> Described<'d> {
    /// A row of a compartment, or a parameter.
    pub fn row(metaclass: &'d str, row: &'d Value) -> Described<'d> {
        let said = Some(row);
        let typed = text(said, "type");
        Described {
            metaclass,
            name: text(said, "name").unwrap_or_default(),
            short_name: text(said, "shortName"),
            direction: text(said, "direction"),
            typed: typed.map(str::to_string),
            is_conjugated: typed.is_some() && is(said, "isConjugated"),
            multiplicity: text(said, "multiplicity"),
            ..Described::default()
        }
    }

    /// `sysmlHeader`: everything before its body.
    fn header(&self) -> String {
        let mut header = spaced(&[
            self.direction.map(str::to_string),
            self.is_abstract.then(|| "abstract".to_string()),
            sysml_keyword(self.metaclass).map(str::to_string),
            self.short_name
                .map(|short| format!("<{}>", sysml_name(short))),
            Some(sysml_name(self.name)),
        ]);
        if let Some(typed) = &self.typed {
            let conjugated = if self.is_conjugated { "~" } else { "" };
            header += &format!(" : {conjugated}{typed}");
        }
        header += &self.multiplicity.map(many).unwrap_or_default();
        if !self.specializes.is_empty() {
            header += &format!(" :> {}", self.specializes.join(", "));
        }
        if !self.redefines.is_empty() {
            header += &format!(" :>> {}", self.redefines.join(", "));
        }
        header
    }

    /// `writeSysmlMember`.
    pub fn written(self) -> Lines {
        let header = self.header();
        self.with_body(header)
    }

    /// Its doc and its members after a header.
    pub fn with_body(self, header: String) -> Lines {
        let doc = self.doc.map(doc);
        if doc.is_none() && self.members.is_empty() {
            return vec![format!("{header};")];
        }
        let mut lines = vec![format!("{header} {{")];
        lines.extend(deeper(
            doc.into_iter().chain(self.members).flatten().collect(),
        ));
        lines.push("}".into());
        lines
    }
}

/// Lines read again as a text: a line break within one ends it.
pub(super) fn again(lines: Lines) -> Lines {
    member(&lines.join("\n"))
}
