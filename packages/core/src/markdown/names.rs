//! The characters HTML has names for (`&amp;`, `&hearts;`): `names.txt`, each with its code points.
//! The list is the table of the crate `pulldown-cmark`, which gives it to nobody: to ask the crate
//! for a name takes its whole reader of Markdown into the program, three times the list.

const NAMES: &str = include_str!("names.txt");

/// What `&name;` says; none for a name HTML does not have.
pub(super) fn said(name: &str) -> Option<String> {
    let codes = NAMES
        .lines()
        .find_map(|line| line.strip_prefix(name)?.strip_prefix(' '))?;
    codes
        .split(' ')
        .map(|code| u32::from_str_radix(code, 16).ok().and_then(char::from_u32))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{NAMES, said};
    use pulldown_cmark::{Event, Parser};

    /// What the crate makes of a text, all of it.
    fn read(text: &str) -> String {
        Parser::new(text)
            .filter_map(|event| match event {
                Event::Text(said) => Some(said.to_string()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn every_name_says_what_the_crate_makes_of_it() {
        assert_eq!(NAMES.lines().count(), 2125);
        for name in NAMES.lines().map(|line| line.split(' ').next().unwrap()) {
            assert_eq!(
                format!("a{}b", said(name).unwrap()),
                read(&format!("a&{name};b")),
                "{name}"
            );
        }
    }

    #[test]
    fn a_part_of_a_line_of_the_list_is_no_name() {
        for name in [
            "",
            "AEli",
            "AElig C6",
            "C6",
            "aelig ",
            "Amp",
            "hearts\nheartsuit",
        ] {
            assert_eq!(said(name), None, "{name}");
        }
    }
}
