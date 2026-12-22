//! A class or a table that draw.io draws as a stack of rows: a UML class (its rows members), an ER
//! table (its rows columns), else a box with its rows as a description.

use serde_json::{Value, json};

use super::style::{Style, fill_of};
use crate::import::Fields;
use crate::import::members::{is_operation_text, parse_attribute, parse_operation};
use crate::import::pattern::{Found, pattern};
use crate::js::{inherited, is_letter_or_number, lower, trim};
use crate::uml_data::tidy_uml_element;

/// A key of a column as an ER table marks it in a cell of its own: `PK`, `FK`, `PK,FK`.
fn is_key_mark(text: &str) -> bool {
    pattern!(r"^(?:PK|FK|UK|PK\s*,\s*FK|FK\s*,\s*PK)$", "i").test(trim(text))
}

/// `columnOf`: a row of an ER table as a column: its key where a cell marks one, its name, its type.
fn column(texts: &[String]) -> Option<Value> {
    let keyed = texts.iter().find(|text| is_key_mark(text));
    let mut rest: Vec<&str> = texts
        .iter()
        .filter(|text| Some(*text) != keyed && !trim(text).is_empty())
        .map(String::as_str)
        .collect();
    if let [one] = rest[..] {
        // One text for both: `id: int`, `id int`.
        if let Some(both) = pattern!(r"^(\S+?)\s*(?::\s*|\s+)(.+)$").exec(trim(one)) {
            rest = [1, 2].iter().filter_map(|part| both.get(*part)).collect();
        }
    }
    let (name, kind) = rest.split_first()?;
    let key = keyed.and_then(|marks| {
        let marks = marks.to_ascii_uppercase();
        [("PK", "primary"), ("FK", "foreign"), ("UK", "unique")]
            .into_iter()
            .find_map(|(mark, key)| marks.contains(mark).then_some(key))
    });
    let column = Fields::default()
        .set("name", trim(name))
        .maybe(
            "type",
            (!kind.is_empty()).then(|| trim(&kind.join(" ")).to_owned()),
        )
        .maybe("key", key);
    Some(column.done())
}

/// The metaclass a keyword over a classifier's name says. The reference looks it up in an object of
/// JavaScript's, where `constructor` finds a function: that is taken for a metaclass, and is none.
fn metaclass_of(keyword: &str) -> Option<&'static str> {
    let keyword = lower(keyword);
    match keyword.as_str() {
        "interface" => Some("Interface"),
        "enumeration" | "enum" => Some("Enumeration"),
        "datatype" => Some("DataType"),
        name if inherited(name) => Some("function"),
        _ => None,
    }
}

/// `/^[\p{L}_$][\p{L}\p{N}_$]*$/u`.
fn is_literal(text: &str) -> bool {
    let is_first = |c: char| matches!(c, '_' | '$') || is_letter_or_number(c) && !c.is_numeric();
    text.starts_with(is_first)
        && text
            .chars()
            .all(|c| matches!(c, '_' | '$') || is_letter_or_number(c))
}

/// The rows of a classifier as its attributes, operations and literals; none where one is no member.
fn members(rows: &[String], metaclass: &str) -> Option<[Vec<Value>; 3]> {
    let [mut attributes, mut operations, mut literals] = [const { Vec::new() }; 3];
    for text in rows {
        if is_operation_text(text) {
            operations.push(parse_operation(text, false)?);
        } else if metaclass == "Enumeration" && is_literal(text) {
            literals.push(Value::from(text.as_str()));
        } else {
            attributes.push(parse_attribute(text, false)?);
        }
    }
    Some([attributes, operations, literals])
}

/// `stackElement`: a stack of rows as a box of ours, but for its id.
pub(super) fn element(lines: &[String], style: &Style, rows: &[Vec<String>]) -> Fields {
    let mut stereotypes: Vec<&str> = Vec::new();
    let mut name = None;
    for line in lines {
        let keyword = pattern!(r"^(?:«|<<)\s*(.+?)\s*(?:»|>>)$").exec(line);
        match keyword.as_ref().and_then(|found: &Found| found.get(1)) {
            Some(keyword) if name.is_none() => stereotypes.push(keyword),
            _ => name = name.or(Some(line.as_str())),
        }
    }
    let made = Fields::default()
        .set("kind", "box")
        .set("name", name.unwrap_or("Box"))
        .maybe("fill", fill_of(style.get("fillColor")));
    if style.is("shape", "table")
        || style.is("childLayout", "tableLayout")
        || rows.iter().flatten().any(|text| is_key_mark(text))
    {
        let columns: Vec<Value> = rows.iter().filter_map(|row| column(row)).collect();
        return made
            .set("shape", "table")
            .maybe("columns", (!columns.is_empty()).then_some(columns));
    }
    let said: Vec<String> = rows
        .iter()
        .map(|row| {
            let texts = row.iter().filter(|text| !text.is_empty());
            texts.map(String::as_str).collect::<Vec<_>>().join(" ")
        })
        .filter(|text| !text.is_empty())
        .collect();
    let metaclass = stereotypes.iter().find_map(|one| metaclass_of(one));
    let metaclass = metaclass.unwrap_or("Class");
    let is_plain = said.is_empty() && stereotypes.is_empty();
    let Some([attributes, operations, literals]) = members(&said, metaclass).filter(|_| !is_plain)
    else {
        return made.maybe("description", (!said.is_empty()).then(|| said.join("\n")));
    };
    stereotypes.retain(|one| metaclass_of(one).is_none());
    // `(fontStyle & 2) !== 0`, italic: JavaScript takes the number whole, by its lowest 32 bits.
    let is_abstract = style.number("fontStyle").trunc().rem_euclid(4.0) >= 2.0;
    let uml = json!({
        "metaclass": metaclass,
        "isAbstract": is_abstract,
        "stereotypes": stereotypes,
        "attributes": attributes,
        "operations": operations,
        "literals": literals,
    });
    made.maybe("uml", tidy_uml_element(Some(&uml)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(lines: &[&str], style: &str, rows: &[&[&str]]) -> String {
        let own = |texts: &[&str]| texts.iter().map(|t| (*t).to_owned()).collect::<Vec<_>>();
        let rows: Vec<Vec<String>> = rows.iter().map(|row| own(row)).collect();
        element(&own(lines), &Style::new(style), &rows)
            .done()
            .to_string()
    }

    #[test]
    fn makes_a_table_of_its_rows() {
        assert_eq!(
            of(
                &["T"],
                "",
                &[
                    &["PK, FK", "id", "int"],
                    &["name: text"],
                    &["fk", "at"],
                    &[""]
                ]
            ),
            r#"{"kind":"box","name":"T","shape":"table","columns":[{"name":"id","type":"int","key":"primary"},{"name":"name","type":"text"},{"name":"at","key":"foreign"}]}"#
        );
        assert_eq!(
            of(&[], "shape=table", &[]),
            r#"{"kind":"box","name":"Box","shape":"table"}"#
        );
    }

    #[test]
    fn makes_a_class_of_its_members_else_a_description() {
        let made = of(
            &["«enum»", "<<draft>>", "Kind"],
            "fontStyle=3",
            &[&["A"], &["+ of(): Kind"]],
        );
        assert!(made.contains(r#""metaclass":"Enumeration""#), "{made}");
        assert!(
            made.contains(r#""isAbstract":true"#) && made.contains("draft"),
            "{made}"
        );
        assert_eq!(
            of(&["Box"], "", &[&["a", "", "b"], &["1. not a member!"]]),
            r#"{"kind":"box","name":"Box","description":"a b\n1. not a member!"}"#
        );
        assert_eq!(
            of(&["«constructor»", "X"], "", &[&["a"]]),
            r#"{"kind":"box","name":"X"}"#
        );
        assert_eq!(of(&["Plain"], "", &[]), r#"{"kind":"box","name":"Plain"}"#);
    }
}
