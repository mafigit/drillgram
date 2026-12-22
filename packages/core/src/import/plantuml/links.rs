//! A line between two things as PlantUML writes it in its class, description and state diagrams
//! (`uml/plantumlReadLinks.ts`): how it is written. What its decorations mean is each reader's to say.

use serde_json::{Value, json};

use super::parts::{LinkStyle, link_style_of};
use crate::import::pattern::Pattern;
use crate::js::trim;

/// `ReadLink`: a line as written, its ends by the names the file gives them.
pub(super) struct Link {
    pub(super) from: String,
    pub(super) to: String,
    /// The texts in quotes at the start and the end of the line.
    pub(super) from_end: Option<String>,
    pub(super) to_end: Option<String>,
    /// What stands at its start, at its end and in its middle, as written; nothing for nothing.
    pub(super) head: String,
    pub(super) tail: String,
    pub(super) middle: String,
    /// A line of dots, not of dashes.
    pub(super) dotted: bool,
    pub(super) style: LinkStyle,
    /// How many qualifiers in brackets stand beside its ends: UML's data has no place for them.
    pub(super) qualifiers: usize,
    /// What follows the colon, as written.
    pub(super) said: Option<String>,
}

const HEAD: &str = r"<\|\||<\||<<|\|o|\|\||\}o|\}\||<|\*|o|#|x|\}|\+|\^|\(0\)|\(0|0\)|0|\(\)|\(|\)";
const TAIL: &str =
    r"\|\|>|\|>|>>|o\||\|\||o\{|\|\{|>|\*|o|#|x|\{|\+|\^|\(0\)|0\(|\(0|0\)|0|\(\)|\(|\)";
const MIDDLE: &str = r"\(0\)|0\)|\(0|0|\(\)|\(|\)";
const DIRECTION: &str = r"up|down|left|right|le|ri|do|u|d|l|r";
const STYLE: &str = r"\[[^\]]*\]";
/// A style after the end of a line: `#red`, `#red;line.dashed`, `#line:red;text:blue`.
const AFTER_STYLE: &str = r"#[\w.#]*(?::[\w#]+)?(?:;[\w.#]+(?::[\w#]+)?)*";

/// The ends a class diagram's lines join: a name in quotes, or a name of its own.
pub(super) const CLASS_END: &str =
    r#""[^"]+"|[\p{L}\p{N}_.$][\p{L}\p{N}_.$]*(?:<[^<>]*>)?(?:::[\p{L}\p{N}_$]+)?"#;

/// `linkReader`: a reader of the lines whose ends are written as `end` says.
pub(super) struct Links(Pattern);

impl Links {
    pub(super) fn new(end: &str) -> Links {
        let arrow = format!(
            r"({HEAD})?([-.=~]+)({STYLE})?(?:{DIRECTION})?({STYLE})?(?:({MIDDLE})([-.=~]+))?([-.=~]*)({TAIL})?"
        );
        let source = format!(
            r#"^({end})(?:\s*\[([^\]]*)\])?\s*(?:"([^"]*)"\s*)?{arrow}\s*(?:"([^"]*)"\s*)?(?:\[([^\]]*)\]\s*)?({end})(?:\s+({AFTER_STYLE}))?\s*(?::\s*(.*))?$"#
        );
        Links(Pattern::new(&source, "u"))
    }

    pub(super) fn read(&self, text: &str) -> Option<Link> {
        let found = self.0.exec(trim(text))?;
        let own = |group: usize| found.get(group).map(str::to_owned);
        let line = [found.or(5), found.or(9), found.or(10)].concat();
        let bracketed = |group: usize| {
            let style = found.get(group)?;
            Some(&style[1..style.len() - 1])
        };
        let styles: Vec<&str> = [bracketed(6), bracketed(7), found.get(15)]
            .into_iter()
            .flatten()
            .collect();
        let mut style = link_style_of(&styles.join(","));
        style.bold |= line.contains('=');
        if line.contains('~') {
            style.line = style.line.or(Some("dotted"));
        }
        Some(Link {
            from: found.or(1).to_owned(),
            to: found.or(14).to_owned(),
            from_end: own(3),
            to_end: own(12),
            head: found.or(4).to_owned(),
            tail: found.or(11).to_owned(),
            middle: found.or(8).to_owned(),
            dotted: line.contains('.'),
            style,
            qualifiers: [2, 13]
                .iter()
                .filter(|group| found.get(**group).is_some())
                .count(),
            said: own(16),
        })
    }
}

/// `LINE_KEYWORD`: the keyword of a line, in lower case, and what it says the line is.
pub(super) fn line_keyword(keyword: &str) -> Option<Value> {
    Some(match keyword {
        "include" => json!({ "metaclass": "Include" }),
        "extend" | "extends" => json!({ "metaclass": "Extend" }),
        "import" => json!({ "metaclass": "PackageImport" }),
        "access" => json!({ "metaclass": "PackageImport", "visibility": "private" }),
        "merge" => json!({ "metaclass": "PackageMerge" }),
        "manifest" => json!({ "metaclass": "Manifestation" }),
        "deploy" => json!({ "metaclass": "Deployment" }),
        "apply" => json!({ "metaclass": "ProfileApplication" }),
        "delegate" => json!({ "metaclass": "Connector", "kind": "delegation" }),
        // A fault of the reference kept: these name what every object of JavaScript has, so they
        // are taken for keywords that say nothing of the line.
        "constructor" | "__proto__" => json!({}),
        _ => return None,
    })
}

/// `ENTITY_MARKS`: what a mark at the end of an entity relation says of how many.
pub(super) fn entity_mark(mark: &str) -> Option<&'static str> {
    Some(match mark {
        "||" => "1",
        "|o" | "o|" => "0..1",
        "}|" | "|{" => "1..*",
        "}o" | "o{" => "0..*",
        _ => return None,
    })
}

/// `labelWithKeyword`: a label with an unknown keyword kept in it, as written: `<<use>> later`.
pub(super) fn label_with_keyword(keyword: Option<&str>, label: Option<&str>) -> Option<String> {
    let keyword = keyword.map(|keyword| format!("<<{keyword}>>"));
    let parts = [keyword.as_deref(), label].into_iter().flatten();
    let parts: Vec<&str> = parts.filter(|part| !part.is_empty()).collect();
    (!parts.is_empty()).then(|| parts.join(" "))
}
