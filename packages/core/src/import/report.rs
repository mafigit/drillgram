//! What an import of a text brought and what it left out, in words (`diagram/importReport.ts`): the
//! dialog "Imported from …" and the answer of the tool `import_diagram` say the same.

use serde_json::Value;

/// `counted`: "1 note", "3 notes".
pub(crate) fn counted(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// `leftOutCounted`: nothing when there is none of it.
pub(crate) fn left_out(n: usize, one: &str, many: &str) -> Option<String> {
    (n > 0).then(|| counted(n, one, many))
}

/// "3 thick arrows, drawn plain": what is counted, and what became of it.
pub(crate) fn became(n: usize, one: &str, many: &str, what: &str) -> Option<String> {
    left_out(n, one, many).map(|said| format!("{said}, {what}"))
}

/// The accessible texts of a diagram of Mermaid's, as its readers say that they left them out.
#[derive(Default)]
pub(crate) struct Accessible {
    pub(crate) title: bool,
    pub(crate) description: bool,
}

impl Accessible {
    pub(crate) fn said(&self) -> Option<String> {
        let said = match (self.title, self.description) {
            (true, true) => "the accessible title and description",
            (true, false) => "the accessible title",
            (false, true) => "the accessible description",
            (false, false) => return None,
        };
        Some(said.to_owned())
    }
}

/// `listed`: "a, b and c"; with semicolons when one of them holds a comma.
pub(crate) fn listed(parts: &[String]) -> String {
    let Some((last, others)) = parts.split_last() else {
        return String::new();
    };
    if others.is_empty() {
        return last.clone();
    }
    let commas = parts.iter().any(|part| part.contains(','));
    format!(
        "{}{} and {last}",
        others.join(if commas { "; " } else { ", " }),
        if commas { ";" } else { "" }
    )
}

/// `messagesIn`: the messages among fragments, those in their operands too.
fn messages_in(fragments: &Value) -> usize {
    let each = |fragment: &Value| {
        if fragment.get("kind").is_some() {
            return 1;
        }
        let operands = fragment.get("operands").and_then(Value::as_array);
        operands
            .into_iter()
            .flatten()
            .filter_map(|operand| operand.get("fragments"))
            .map(messages_in)
            .sum()
    };
    fragments.as_array().into_iter().flatten().map(each).sum()
}

/// `cameText`: "3 boxes, 2 connections and 1 frame".
fn came_text(diagram: &Value) -> String {
    let count = |key: &str| {
        diagram
            .get(key)
            .and_then(Value::as_array)
            .map_or(0, Vec::len)
    };
    let messages = diagram
        .get("interaction")
        .and_then(|interaction| interaction.get("fragments"))
        .map_or(0, messages_in);
    let mut parts = vec![counted(count("elements"), "box", "boxes")];
    parts.extend(left_out(
        count("relationships"),
        "connection",
        "connections",
    ));
    parts.extend(left_out(messages, "message", "messages"));
    parts.extend(left_out(count("frames"), "frame", "frames"));
    listed(&parts)
}

/// `keptAsDrawnText` (svgDrawing.ts).
pub(crate) fn kept_as_drawn(drawn: usize) -> String {
    match drawn {
        0 => String::new(),
        1 => {
            "1 box is kept as drawn, marked red until it is converted to a Drillgram shape. ".into()
        }
        _ => format!(
            "{drawn} boxes are kept as drawn, marked red until they are converted to Drillgram shapes. "
        ),
    }
}

/// `textReportText`: what an import of a text brought and what it left out, in words.
pub(crate) fn text_report(diagram: &Value, left: &[String]) -> String {
    let place = if diagram.get("layout").is_some() {
        "each where the file has it"
    } else {
        "laid out by Drillgram"
    };
    let drawn = diagram
        .get("elements")
        .and_then(Value::as_array)
        .map_or(0, |all| {
            all.iter().filter(|one| one.get("svg").is_some()).count()
        });
    format!(
        "{} came in, {place}. {}{}",
        came_text(diagram),
        kept_as_drawn(drawn),
        if left.is_empty() {
            "Nothing was left out.".to_owned()
        } else {
            format!("Left out: {}.", listed(left))
        }
    )
}
