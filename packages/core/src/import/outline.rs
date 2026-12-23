//! The interaction of a communication diagram as its export keeps it in a comment
//! (`uml/communicationText.ts`, #44): its lifelines in order and what happens, each message by the
//! number the line of the diagram has that carries it.

use serde_json::{Map, Value, json};

use super::pattern::{give_up, pattern};
use super::validate::interaction_problem;
use super::{Stop, js_string, parse_json};
use crate::js::trim;
use crate::quick::{HashMap, HashSet};
use crate::valid::MESSAGE_KINDS;

/// `outlineOfComment`: the outline in a comment's text after its mark, `UML interaction {…}`.
pub(crate) fn of_comment(comment: &str) -> Option<&str> {
    let rest = trim(comment).strip_prefix("UML interaction")?;
    // `\s+(\{.*\})\s*$`, the comment trimmed: on one line, from a brace to a brace.
    let json = trim(rest);
    let spaced = rest.len() > json.len();
    (spaced
        && json.len() > 1
        && json.starts_with('{')
        && json.ends_with('}')
        && !json.contains(['\n', '\r', '\u{2028}', '\u{2029}']))
    .then_some(json)
}

/// A line of a communication diagram: its ends, and the rows of its label.
pub(crate) struct Link {
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) rows: Vec<String>,
}

const OPERATORS: &[&str] = &["alt", "opt", "loop", "par", "break", "critical", "ref"];

struct Reader<'l> {
    boxes: &'l HashSet<&'l str>,
    /// Each message by its number: from, to, and its text.
    said: HashMap<String, (&'l str, &'l str, String)>,
    used: HashSet<String>,
    messages: usize,
    fragments: usize,
}

type Read<T> = Result<T, String>;

impl Reader<'_> {
    fn one_of_ours(&self, id: &Value) -> Read<Value> {
        match id.as_str().filter(|id| self.boxes.contains(id)) {
            Some(id) => Ok(id.into()),
            None => Err(format!(
                "names a lifeline that is no box: {}",
                js_string(Some(id))
            )),
        }
    }

    fn items(&mut self, value: Option<&Value>) -> Read<Value> {
        let Some(Value::Array(items)) = value else {
            return Err("has fragments that are no list".into());
        };
        items
            .iter()
            .map(|item| self.item(item))
            .collect::<Read<Vec<Value>>>()
            .map(Value::Array)
    }

    fn item(&mut self, item: &Value) -> Read<Value> {
        let Value::Object(item) = item else {
            return Err("has a fragment that is none".into());
        };
        if let Some(message) = item.get("message") {
            return self.message(item, js_string(Some(message)));
        }
        let Some(operator) = item
            .get("operator")
            .and_then(Value::as_str)
            .filter(|one| OPERATORS.contains(one))
        else {
            return Err(format!(
                "has a fragment of an unknown operator: {}",
                js_string(item.get("operator"))
            ));
        };
        let Some(Value::Array(operands)) = item.get("operands") else {
            return Err("has a fragment without operands".into());
        };
        self.fragments += 1;
        let mut made = Map::new();
        made.insert("id".into(), format!("f{}", self.fragments).into());
        made.insert("operator".into(), operator.into());
        let operands = operands
            .iter()
            .map(|operand| self.operand(operand))
            .collect::<Read<Vec<Value>>>()?;
        made.insert("operands".into(), operands.into());
        if let Some(text) = item.get("text") {
            if !text.is_string() {
                return Err("has a fragment whose text is none".into());
            }
            made.insert("text".into(), text.clone());
        }
        if let Some(covers) = item.get("covers") {
            let Value::Array(covers) = covers else {
                return Err("has a fragment whose lifelines are no list".into());
            };
            let covers = covers
                .iter()
                .map(|id| self.one_of_ours(id))
                .collect::<Read<Vec<Value>>>()?;
            made.insert("covers".into(), covers.into());
        }
        Ok(Value::Object(made))
    }

    fn operand(&mut self, operand: &Value) -> Read<Value> {
        let Value::Object(operand) = operand else {
            return Err("has an operand that is none".into());
        };
        let mut made = Map::new();
        if let Some(guard) = operand.get("guard") {
            if !guard.is_string() {
                return Err("has a guard that is no text".into());
            }
            made.insert("guard".into(), guard.clone());
        }
        made.insert("fragments".into(), self.items(operand.get("fragments"))?);
        Ok(Value::Object(made))
    }

    fn message(&mut self, item: &Map<String, Value>, number: String) -> Read<Value> {
        let Some((from, to, text)) = self.said.get(&number) else {
            return Err(format!("has message {number}, which no line carries"));
        };
        if !self.used.insert(number.clone()) {
            return Err(format!("has message {number} twice"));
        }
        let Some(kind) = item
            .get("kind")
            .and_then(Value::as_str)
            .filter(|kind| MESSAGE_KINDS.contains(kind))
        else {
            return Err(format!(
                "has message {number} of an unknown kind: {}",
                js_string(item.get("kind"))
            ));
        };
        let operation = item.get("operation");
        if operation.is_some_and(|operation| !operation.is_string()) {
            return Err(format!(
                "has message {number} with an operation that is no name"
            ));
        }
        self.messages += 1;
        let mut made = json!({ "id": format!("m{}", self.messages), "kind": kind, "from": from, "to": to, "text": text });
        if let Some(operation) = operation {
            made["operation"] = operation.clone();
        }
        Ok(made)
    }
}

/// `interactionOfOutline`: the interaction the comment and the lines say together.
pub(crate) fn interaction(
    json: &str,
    links: &[Link],
    boxes: &HashSet<&str>,
    line: usize,
) -> Result<Value, Stop> {
    let fail = |problem: String| {
        Stop::at(
            format!("The interaction of the communication diagram {problem}"),
            line,
        )
    };
    let Some(outline) = parse_json(json) else {
        return Err(fail("is no JSON".into()));
    };
    let (Some(Value::Array(lifelines)), Some(fragments @ Value::Array(_))) =
        (outline.get("lifelines"), outline.get("fragments"))
    else {
        return Err(fail("has no lifelines or fragments".into()));
    };
    let mut said = HashMap::default();
    for link in links {
        for row in &link.rows {
            if let Some(numbered) = pattern!(r"^(\d+(?:\.\d+)*): (.*)$").exec(row) {
                said.insert(
                    numbered.or(1).to_owned(),
                    (
                        link.from.as_str(),
                        link.to.as_str(),
                        numbered.or(2).to_owned(),
                    ),
                );
            }
        }
    }
    let mut reader = Reader {
        boxes,
        said,
        used: HashSet::default(),
        messages: 0,
        fragments: 0,
    };
    let lifelines = lifelines
        .iter()
        .map(|object| Ok(json!({ "object": reader.one_of_ours(object)? })))
        .collect::<Read<Vec<Value>>>()
        .map_err(fail)?;
    let fragments = reader.items(Some(fragments)).map_err(fail)?;
    let interaction = json!({ "lifelines": lifelines, "fragments": fragments });
    if let Some(problem) = interaction_problem(&interaction, boxes) {
        return Err(fail(problem));
    }
    if !crate::valid::interaction_ok(&interaction, boxes) {
        give_up("an interaction the reference would refuse in words the core does not have yet");
    }
    Ok(interaction)
}
