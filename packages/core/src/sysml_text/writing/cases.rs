//! Cases and sequences written as SysML v2 text (`exportCases.ts`, SysML 7/10): a case's objective, with the
//! verifies of a verification case in it; an include in the use case that includes; the messages of a sequence view
//! in their order, in the box all their lifelines stand in, and the successions between them.

use serde_json::{Map, Value};

use super::names::{name_end, qualified_end, unquoted};
use super::requirements::{is_case, part};
use super::words::{doc, spaced, text, texts};
use super::{Line, Owner, Writer};
use crate::js::{collapse_spaces, is_space, trim};
use crate::sysml::sysml_name;
use crate::sysml_data::is_usage;

/// `SysmlMessageText`: a message's name and its payload, each when said.
#[derive(Default)]
struct Said {
    name: Option<String>,
    payload: Option<String>,
}

/// `of StartCmd[1]`: the payload after its keyword; none for anything else.
fn payload(said: &str) -> Option<String> {
    let after = said.strip_prefix("of")?;
    let payload = after.trim_start_matches(is_space);
    let rest = &payload[qualified_end(payload)?..];
    let many = rest.trim_start_matches(is_space);
    let many = many
        .strip_prefix('[')
        .and_then(|many| many.strip_suffix(']'));
    let is_whole = rest.is_empty() || many.is_some_and(|many| !many.contains(['[', ']']));
    (payload.len() < after.len() && is_whole).then(|| payload.to_string())
}

/// `parseSysmlMessage`: a message's text read as SysML writes it; other text is its name.
fn message_said(written: &str) -> Said {
    let trimmed = trim(written);
    if trimmed.is_empty() {
        return Said::default();
    }
    let named = name_end(trimmed).and_then(|end| {
        let (name, rest) = trimmed.split_at(end);
        let rest = rest.trim_start_matches(is_space);
        let payload = payload(rest);
        (rest.is_empty() || payload.is_some()).then_some((name, payload))
    });
    match (named, payload(trimmed)) {
        (Some((name, payload)), _) if name != "of" => Said {
            name: Some(unquoted(name)),
            payload,
        },
        (None, payload @ Some(_)) => Said {
            name: None,
            payload,
        },
        _ => Said {
            name: Some(trimmed.to_string()),
            payload: None,
        },
    }
}

/// `messageText`: its name quoted where needed.
fn message_text(written: &str) -> String {
    let said = message_said(written);
    spaced(&[
        said.name.as_deref().map(sysml_name),
        said.payload.map(|payload| format!("of {payload}")),
    ])
}

/// A message as the export writes it.
pub(super) struct Message<'d> {
    pub from: usize,
    pub to: usize,
    pub text: String,
    pub sysml: Option<&'d Value>,
}

/// A succession the order of messages keeps, between two of them by their names, as its statement.
pub(super) struct Kept {
    pub first: String,
    pub then: String,
    pub text: String,
}

/// `successionsKept`: `first pong then ping;`, of each message after one it follows.
pub(super) fn successions_kept(messages: &[Message]) -> Vec<Kept> {
    let names: Vec<Option<String>> = messages
        .iter()
        .map(|one| message_said(&one.text).name)
        .collect();
    let mut kept = Vec::new();
    for (at, message) in messages.iter().enumerate() {
        for follows in texts(message.sysml, "follows") {
            let first = names
                .iter()
                .position(|name| name.as_deref() == Some(follows));
            if let (Some(_), Some(then)) = (first.filter(|first| *first < at), &names[at]) {
                kept.push(Kept {
                    first: follows.to_string(),
                    then: then.clone(),
                    text: format!("first {} then {};", sysml_name(follows), sysml_name(then)),
                });
            }
        }
    }
    kept
}

impl<'d> Writer<'d> {
    /// `objectiveText`: a case's objective, its doc, its concerns and frames, its verifies; none when it says nothing.
    pub(super) fn objective(&self, at: usize) -> Option<String> {
        let sysml = self.names.sysml(at);
        let mut lines = text(sysml, "objective").map(doc).unwrap_or_default();
        if is_case(self.names.metaclass(at)) {
            let rows = ["concerns", "frames"].into_iter();
            let rows = rows.flat_map(|each| part(sysml, each));
            lines.extend(
                rows.flat_map(|row| row.split('\n').map(str::to_string).collect::<Vec<_>>()),
            );
        }
        if self.is_verification(at) {
            let verifies = self
                .lines_from(at)
                .filter(|line| line.metaclass() == Some("Verify"));
            lines.extend(
                verifies.map(|line| format!("verify {};", self.feature_in(Some(at), line.to))),
            );
        }
        if lines.is_empty() {
            return None;
        }
        let lines: Vec<String> = lines.iter().map(|line| format!("    {line}")).collect();
        Some(format!("objective {{\n{}\n}}", lines.join("\n")))
    }

    /// `includeText`: an include as its use case writes it.
    pub(super) fn include(&self, owner: usize, line: &Line) -> String {
        let label = line.label().map(sysml_name);
        if !is_usage(self.names.metaclass(line.to)) {
            let label = label.map_or(String::new(), |label| format!("{label} "));
            return format!(
                "include use case {label}: {};",
                self.name_in(Some(owner), line.to)
            );
        }
        let to = self.feature_in(Some(owner), line.to);
        match label {
            None => format!("include {to};"),
            Some(label) => format!("include use case {label} :> {to};"),
        }
    }

    /// `saysEnd`: whether a lifeline's box says, in its kept text, where a message starts or ends.
    fn says_end(&self, lifeline: usize, message: &str, end: &str) -> bool {
        let Some(name) = message_said(message).name else {
            return false;
        };
        let event = format!("event {}.{end};", sysml_name(&name));
        let mut kept = texts(self.names.sysml(lifeline), "unmapped");
        kept.any(|one| trim(&collapse_spaces(one)) == event)
    }

    /// `messageStatement`: `then message start of StartCmd from driver to car;`; one whose lifelines say where it
    /// starts and ends with no ends.
    pub(super) fn message(&self, owner: Owner, message: &Message, then: bool) -> String {
        let Message {
            from,
            to,
            text: said,
            sysml,
        } = message;
        let then = if then { "then " } else { "" };
        if super::is(*sysml, "byEvents")
            && self.says_end(*from, said, "sourceEvent")
            && self.says_end(*to, said, "targetEvent")
        {
            return format!("{then}message {said};");
        }
        // An end at an event occurrence names it after its lifeline: `driver.turnKey`.
        let end = |at: usize, key: &str| {
            let mut end = self.feature_in(owner, at);
            for step in text(*sysml, key)
                .into_iter()
                .flat_map(|event| event.split('.'))
            {
                end += &format!(".{}", sysml_name(step));
            }
            end
        };
        let (from, to) = (end(*from, "fromEvent"), end(*to, "toEvent"));
        let said = match said.as_str() {
            "" => String::new(),
            _ => format!("{said} "),
        };
        format!("{then}message {said}from {from} to {to};")
    }

    /// `caseStatements`: the includes, the messages and the successions between them that stand in an owner.
    pub(super) fn includes_and_messages(&self, owner: Owner) -> Vec<String> {
        let mut said = Vec::new();
        if let Some(owner) = owner {
            let includes = self.lines_from(owner);
            let includes = includes.filter(|line| line.metaclass() == Some("Include"));
            said.extend(includes.map(|line| self.include(owner, line)));
        }
        let messages = self.messages_in(owner);
        let takes_then = self.takes_then(owner);
        let written = messages.iter().enumerate();
        said.extend(written.map(|(at, one)| self.message(owner, one, at > 0 && takes_then)));
        said.extend(successions_kept(&messages).into_iter().map(|one| one.text));
        said
    }

    /// `takesThen`: whether `then` may stand before a message: in a definition's or a usage's body, not in a
    /// package's, nor the file's.
    pub(super) fn takes_then(&self, owner: Owner) -> bool {
        owner.is_some_and(|at| self.names.metaclass(at) != Some("Package"))
    }

    /// The messages that stand in an owner, in their order.
    pub(super) fn messages_in(&self, owner: Owner) -> Vec<Message<'d>> {
        let node = |message: &Map<String, Value>, end| {
            let id = message.get(end)?.as_str()?;
            self.names.tree.nodes.get(id).copied()
        };
        let read = |message: &&'d Map<String, Value>| {
            Some(Message {
                from: node(message, "from")?,
                to: node(message, "to")?,
                text: message_text(message.get("text")?.as_str()?),
                sysml: message.get("sysml"),
            })
        };
        let here = self.messages.iter().filter(|(at, _)| *at == owner);
        here.flat_map(|(_, messages)| messages.iter().filter_map(read))
            .collect()
    }
}
