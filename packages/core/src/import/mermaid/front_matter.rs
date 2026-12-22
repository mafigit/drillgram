//! The front matter a Mermaid text may start with (`diagram/mermaidFrontMatter.ts`): its title, and
//! whether it says anything else. The reference reads it line by line, not as YAML.

use crate::import::pattern::pattern;
use crate::js::trim;

pub(super) struct FrontMatter {
    /// The text with the front matter's lines left empty: the diagram's lines keep their numbers.
    pub(super) body: String,
    pub(super) title: Option<String>,
    /// Whether it says anything besides the title.
    pub(super) settings: bool,
}

/// `value.replace(/^"(.*)"$/, '$1')`, for either quote.
pub(super) fn unquoted(value: &str, quote: char) -> &str {
    let inner = value
        .strip_prefix(quote)
        .and_then(|rest| rest.strip_suffix(quote));
    // `.` takes no line terminator.
    inner
        .filter(|inner| !inner.contains(['\n', '\r', '\u{2028}', '\u{2029}']))
        .unwrap_or(value)
}

/// `mermaidFrontMatter`.
pub(super) fn read(text: &str) -> FrontMatter {
    let lines: Vec<&str> = text.split('\n').collect();
    let none = || FrontMatter {
        body: text.to_owned(),
        title: None,
        settings: false,
    };
    // It comes first, after empty lines and a Markdown fence.
    let Some(start) = lines
        .iter()
        .position(|line| !trim(line).is_empty() && !trim(line).starts_with("```"))
    else {
        return none();
    };
    if trim(lines[start]) != "---" {
        return none();
    }
    let Some(end) = lines
        .iter()
        .skip(start + 1)
        .position(|line| trim(line) == "---")
        .map(|at| at + start + 1)
    else {
        return none();
    };
    let mut title = None;
    let mut settings = false;
    for line in &lines[start + 1..end] {
        if trim(line).is_empty() || trim(line).starts_with('#') {
            continue;
        }
        // The line as it stands: a `\r` at its end is no part of a title, and so this is a setting.
        if let Some(said) = pattern!(r"^title\s*:\s*(.*)$").exec(line) {
            let value = trim(unquoted(unquoted(trim(said.or(1)), '"'), '\''));
            if !value.is_empty() {
                title = Some(value.to_owned());
            }
        } else {
            settings = true;
        }
    }
    let body: Vec<&str> = lines
        .iter()
        .enumerate()
        .map(|(at, line)| {
            if (start..=end).contains(&at) {
                ""
            } else {
                line
            }
        })
        .collect();
    FrontMatter {
        body: body.join("\n"),
        title,
        settings,
    }
}
