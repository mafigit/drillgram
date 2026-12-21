//! A tool's arguments as its schema takes them (apps/web lib/agentTools.ts, zod 4), and what is
//! wrong with them in zod's words, as `parseAgentTool` says it: "Input validation error: Invalid
//! arguments for tool open_view: view_id: Too small: …". The checks of the tools the core runs,
//! written out by hand as zod makes them: the issues of the fields in the order of the schema,
//! then the object's refinement, run only where no field's issue stops the parse (a wrong type, an
//! option that is none); a size out of range does not.

use serde_json::{Map, Value};

use super::Fault;
use crate::js;

/// One thing wrong: where (the field, none at the top), what, and whether it stops the refinement.
struct Issue {
    path: Option<&'static str>,
    message: String,
    aborts: bool,
}

/// The arguments of one call, checked field by field.
pub(crate) struct Args {
    tool: &'static str,
    given: Map<String, Value>,
    issues: Vec<Issue>,
}

/// zod's name of a value's type: "received string".
fn type_of(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

/// A number as JavaScript writes it in a message.
fn said(number: f64) -> String {
    js::number_string(number)
}

const SAFE: f64 = 9_007_199_254_740_991.0;

impl Args {
    /// `tool.args ?? {}` as an object: anything else is the one issue there is.
    pub(crate) fn of(tool: &'static str, args: Option<&Value>) -> Args {
        let mut checked = Args {
            tool,
            given: Map::new(),
            issues: Vec::new(),
        };
        match args {
            None | Some(Value::Null) => {}
            Some(Value::Object(given)) => checked.given = given.clone(),
            Some(other) => checked.issues.push(Issue {
                path: None,
                message: format!(
                    "Invalid input: expected object, received {}",
                    type_of(Some(other))
                ),
                aborts: true,
            }),
        }
        checked
    }

    fn issue(&mut self, path: &'static str, message: String, aborts: bool) {
        self.issues.push(Issue {
            path: Some(path),
            message,
            aborts,
        });
    }

    fn top_level_failed(&self) -> bool {
        self.issues.iter().any(|issue| issue.path.is_none())
    }

    /// `id` (`z.string().min(1).max(500)`), optional or not: the text, where it is one.
    pub(crate) fn id(
        &mut self,
        key: &'static str,
        optional: bool,
    ) -> Result<Option<String>, Fault> {
        if self.top_level_failed() {
            return Ok(None);
        }
        let value = self.given.get(key).cloned();
        if value.is_none() && optional {
            return Ok(None);
        }
        if !matches!(value, Some(Value::String(_))) {
            self.issue(
                key,
                format!(
                    "Invalid input: expected string, received {}",
                    type_of(value.as_ref())
                ),
                true,
            );
        }
        // zod's checks of a length run on whatever has one: an array's items too; a text measured
        // in code points, not in UTF-16 units.
        let (length, origin) = match &value {
            Some(Value::String(text)) => (text.chars().count() as f64, "string"),
            Some(Value::Array(items)) => (items.len() as f64, "array"),
            Some(Value::Object(fields)) => match fields.get("length") {
                None => return Ok(None),
                Some(Value::Number(n)) => (n.as_f64().unwrap_or(f64::NAN), "unknown"),
                Some(_) => {
                    return Err(Fault::Unported(format!(
                        "an argument {key} whose length is no number"
                    )));
                }
            },
            _ => return Ok(None),
        };
        let unit = |origin: &str| match origin {
            "string" => Some("characters"),
            "array" => Some("items"),
            _ => None,
        };
        let sized = |relation: &str, limit: f64| match unit(origin) {
            Some(unit) => format!("expected {origin} to have {relation}{} {unit}", said(limit)),
            None => format!("expected {origin} to be {relation}{}", said(limit)),
        };
        if length < 1.0 {
            let message = format!("Too small: {}", sized(">=", 1.0));
            self.issue(key, message, false);
        }
        if length > 500.0 {
            let message = format!("Too big: {}", sized("<=", 500.0));
            self.issue(key, message, false);
        }
        Ok(match value {
            Some(Value::String(text)) => Some(text),
            _ => None,
        })
    }

    /// `z.enum(options)`: one of them.
    pub(crate) fn option(
        &mut self,
        key: &'static str,
        options: &[&'static str],
    ) -> Option<&'static str> {
        if self.top_level_failed() {
            return None;
        }
        let value = self.given.get(key);
        let found = value
            .and_then(Value::as_str)
            .and_then(|text| options.iter().find(|one| **one == text).copied());
        if found.is_none() {
            let listed: Vec<String> = options.iter().map(|one| format!("\"{one}\"")).collect();
            self.issue(
                key,
                format!("Invalid option: expected one of {}", listed.join("|")),
                true,
            );
        }
        found
    }

    /// `z.number().int().min(min).max(max)`, with a default or optional: the number, where it is one.
    pub(crate) fn int(
        &mut self,
        key: &'static str,
        min: f64,
        max: Option<f64>,
        default: Option<f64>,
    ) -> Option<f64> {
        if self.top_level_failed() {
            return None;
        }
        let value = self.given.get(key);
        let Some(Value::Number(number)) = value else {
            if value.is_none() {
                return default;
            }
            self.issue(
                key,
                format!(
                    "Invalid input: expected number, received {}",
                    type_of(value)
                ),
                true,
            );
            return None;
        };
        let n = number.as_f64().unwrap_or(f64::NAN);
        if !(n.is_finite() && n.fract() == 0.0) {
            self.issue(
                key,
                "Invalid input: expected int, received number".into(),
                true,
            );
            return None;
        }
        if n > SAFE {
            self.issue(
                key,
                format!("Too big: expected int to be <={}", said(SAFE)),
                false,
            );
        }
        if n < -SAFE {
            self.issue(
                key,
                format!("Too small: expected int to be >={}", said(-SAFE)),
                false,
            );
        }
        if n < min {
            self.issue(
                key,
                format!("Too small: expected number to be >={}", said(min)),
                false,
            );
        }
        if let Some(max) = max
            && n > max
        {
            self.issue(
                key,
                format!("Too big: expected number to be <={}", said(max)),
                false,
            );
        }
        Some(n)
    }

    /// The object's refinement (`.refine`): run where no issue stopped the parse.
    pub(crate) fn refine(&mut self, holds: bool, message: &str) {
        if self.issues.iter().any(|issue| issue.aborts) {
            return;
        }
        if !holds {
            self.issues.push(Issue {
                path: None,
                message: message.to_string(),
                aborts: false,
            });
        }
    }

    /// Done: nothing wrong, or what is, in `parseAgentTool`'s words.
    pub(crate) fn done(self) -> Result<(), Fault> {
        if self.issues.is_empty() {
            return Ok(());
        }
        let said: Vec<String> = self
            .issues
            .iter()
            .map(|issue| match issue.path {
                Some(path) => format!("{path}: {}", issue.message),
                None => issue.message.clone(),
            })
            .collect();
        Err(Fault::Refused(format!(
            "Input validation error: Invalid arguments for tool {}: {}",
            self.tool,
            said.join(", ")
        )))
    }
}
