//! The characters HTML has names for (`&amp;`, `&hearts;`): the table of the crate that reads
//! CommonMark, asked for one name.

use pulldown_cmark::{Event, Parser};

/// What `&name;` says; none for a name HTML does not have.
pub(super) fn said(name: &str) -> Option<String> {
    let written = format!("&{name};");
    let said = Parser::new(&written).find_map(|event| match event {
        Event::Text(said) => Some(said.to_string()),
        _ => None,
    })?;
    (said != written && !said.starts_with('&') || name.eq_ignore_ascii_case("amp")).then_some(said)
}
