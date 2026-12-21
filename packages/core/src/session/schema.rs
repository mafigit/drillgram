//! A tool's schema as zod 4 (4.6.7) parses it, for the tools of slice 2 (apps/web
//! lib/agentTools.ts): the arguments as the schema gives them back (text trimmed, defaults filled
//! in, keys it does not name left out) or what is wrong with them in zod's words, which
//! `parseAgentTool` joins: "Input validation error: Invalid arguments for tool add_box: name: Too
//! small: …".
//!
//! How zod 4 goes about it, as far as these schemas reach:
//! - an object's fields in the order of its shape, an issue's path the keys and the positions in
//!   lists down to it (`moves.0.box_id`);
//! - a wrong type, an option that is none, a union none of whose options fits: an issue that stops
//!   what comes after it (its refinements, and the object's); a size out of range does not;
//! - a text is measured in code points, not in UTF-16 units;
//! - a list longer than its most is said so alone: its items are not looked at, and the issue
//!   stops the refinements;
//! - a refinement runs where nothing before it stopped the parse, and one that fails does not stop
//!   the next.

use serde_json::{Map, Value};

use super::Fault;
use crate::js;

/// One thing wrong: where, what, and whether the parse goes on after it (zod's `continue`).
#[derive(Debug)]
pub(crate) struct Issue {
    pub path: Vec<String>,
    pub message: String,
    pub goes_on: bool,
}

/// A check of a whole value as the schema gives it back: holds, or says this.
pub(crate) type Refine = (fn(&Value) -> bool, &'static str);

/// A pattern a text must match (`.regex()`): the test, and its source as zod writes it.
pub(crate) type Pattern = (fn(&str) -> bool, &'static str);

/// A schema, as agentTools.ts writes it with zod.
pub(crate) enum Schema {
    /// `z.string()`, `.trim()`, `.min()`, `.max()`.
    Str {
        trim: bool,
        min: Option<f64>,
        max: Option<f64>,
    },
    /// `z.string()`, `.trim()`, `.regex()`, `.max()`, in that order.
    Matching {
        trim: bool,
        pattern: Pattern,
        max: Option<f64>,
    },
    /// `z.record(key, value)`.
    Record(Box<Schema>, Box<Schema>),
    /// `z.number()`, `.int()`, `.min()`, `.max()`.
    Num {
        int: bool,
        min: Option<f64>,
        max: Option<f64>,
    },
    /// `z.boolean()`.
    Bool,
    /// `z.enum([...])`.
    Enum(&'static [&'static str]),
    /// `z.literal(text)`.
    Literal(&'static str),
    /// `.nullable()`.
    Nullable(Box<Schema>),
    /// `.optional()`: a field left out stays out.
    Optional(Box<Schema>),
    /// `.default(value)`: a field left out is that.
    Default(Box<Schema>, Value),
    /// `z.array(item).min().max()`, with its refinements.
    Array {
        item: Box<Schema>,
        min: Option<f64>,
        max: Option<f64>,
        refines: Vec<Refine>,
    },
    /// `z.object({...})`, with its refinements.
    Object {
        fields: Vec<(&'static str, Schema)>,
        refines: Vec<Refine>,
    },
    /// `z.union([...])`.
    Union(Vec<Schema>),
}

/// What a value is to zod, as its words say it: "received string".
pub(crate) fn type_of(value: Option<&Value>) -> &'static str {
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

/// A number as JavaScript writes it.
fn said(n: f64) -> String {
    js::number_string(n)
}

const SAFE: f64 = 9_007_199_254_740_991.0;

/// What a parse gave: the value as the schema gives it back, and the issues.
struct Parsed {
    value: Option<Value>,
    issues: Vec<Issue>,
}

fn issue(message: String, goes_on: bool) -> Issue {
    Issue {
        path: Vec::new(),
        message,
        goes_on,
    }
}

/// Whether an issue among these stops the parse (zod's `aborted`).
fn stopped(issues: &[Issue]) -> bool {
    issues.iter().any(|one| !one.goes_on)
}

/// The issues of a part, with where the part is put before their paths.
fn under(key: String, issues: Vec<Issue>) -> impl Iterator<Item = Issue> {
    issues.into_iter().map(move |mut one| {
        one.path.insert(0, key.clone());
        one
    })
}

/// A value's length as zod's checks of a length read it, and what it is ("string", "array").
/// Something with a length that is neither a text nor a list the core does not take.
fn length_of(value: &Value) -> Result<Option<(f64, &'static str)>, Fault> {
    match value {
        Value::String(text) => Ok(Some((text.chars().count() as f64, "string"))),
        Value::Array(items) => Ok(Some((items.len() as f64, "array"))),
        Value::Object(fields) if fields.contains_key("length") => Err(Fault::Unported(
            "an argument that is an object with a length".into(),
        )),
        _ => Ok(None),
    }
}

fn sized(origin: &str, relation: &str, limit: f64) -> String {
    let unit = match origin {
        "string" => "characters",
        _ => "items",
    };
    format!("expected {origin} to have {relation}{} {unit}", said(limit))
}

/// The checks of a length (`min`, `max`): they run on whatever has a length, stopped or not.
fn lengths(value: &Value, min: Option<f64>, max: Option<f64>) -> Result<Vec<Issue>, Fault> {
    let mut issues = Vec::new();
    let Some((length, origin)) = length_of(value)? else {
        return Ok(issues);
    };
    if let Some(min) = min
        && length < min
    {
        issues.push(issue(
            format!("Too small: {}", sized(origin, ">=", min)),
            true,
        ));
    }
    if let Some(max) = max
        && length > max
    {
        issues.push(issue(
            format!("Too big: {}", sized(origin, "<=", max)),
            true,
        ));
    }
    Ok(issues)
}

impl Schema {
    pub(crate) fn text(min: Option<f64>, max: f64) -> Schema {
        Schema::Str {
            trim: true,
            min,
            max: Some(max),
        }
    }

    pub(crate) fn optional(self) -> Schema {
        Schema::Optional(Box::new(self))
    }

    pub(crate) fn nullable(self) -> Schema {
        Schema::Nullable(Box::new(self))
    }

    /// The value parsed, at the top of a tool's arguments (`tool.args ?? {}`).
    fn parse(&self, value: &Value) -> Result<Parsed, Fault> {
        match self {
            Schema::Optional(inner) | Schema::Default(inner, _) => inner.parse(value),
            Schema::Nullable(inner) => {
                if value.is_null() {
                    Ok(Parsed {
                        value: Some(Value::Null),
                        issues: Vec::new(),
                    })
                } else {
                    inner.parse(value)
                }
            }
            Schema::Str { trim, min, max } => {
                let Value::String(text) = value else {
                    let mut issues = vec![issue(
                        format!(
                            "Invalid input: expected string, received {}",
                            type_of(Some(value))
                        ),
                        false,
                    )];
                    issues.extend(lengths(value, *min, *max)?);
                    return Ok(Parsed {
                        value: None,
                        issues,
                    });
                };
                let text = if *trim {
                    js::trim(text).to_string()
                } else {
                    text.clone()
                };
                let out = Value::String(text);
                let issues = lengths(&out, *min, *max)?;
                Ok(Parsed {
                    value: Some(out),
                    issues,
                })
            }
            Schema::Matching { trim, pattern, max } => {
                let Value::String(text) = value else {
                    // The pattern is no check of a length: it is not run on what is no text.
                    let mut issues = vec![issue(
                        format!(
                            "Invalid input: expected string, received {}",
                            type_of(Some(value))
                        ),
                        false,
                    )];
                    issues.extend(lengths(value, None, *max)?);
                    return Ok(Parsed {
                        value: None,
                        issues,
                    });
                };
                let text = if *trim {
                    js::trim(text).to_string()
                } else {
                    text.clone()
                };
                let (test, source) = pattern;
                let mut issues = Vec::new();
                if !test(&text) {
                    issues.push(issue(
                        format!("Invalid string: must match pattern /{source}/"),
                        true,
                    ));
                }
                let out = Value::String(text);
                issues.extend(lengths(&out, None, *max)?);
                Ok(Parsed {
                    value: Some(out),
                    issues,
                })
            }
            Schema::Record(key, item) => {
                let Value::Object(given) = value else {
                    return Ok(Parsed {
                        value: None,
                        issues: vec![issue(
                            format!(
                                "Invalid input: expected record, received {}",
                                type_of(Some(value))
                            ),
                            false,
                        )],
                    });
                };
                let mut issues = Vec::new();
                let mut out = Vec::new();
                // Its own keys as JavaScript lists them: those that are array indices first.
                for (name, one) in crate::uml_data::js_object(given.clone()) {
                    if name == "__proto__" {
                        continue;
                    }
                    let parsed_key = key.parse(&Value::String(name.clone()))?;
                    if !parsed_key.issues.is_empty() {
                        issues.push(Issue {
                            path: vec![name],
                            message: "Invalid key in record".into(),
                            goes_on: false,
                        });
                        continue;
                    }
                    let Some(Value::String(out_key)) = parsed_key.value else {
                        unreachable!("a key parsed as text")
                    };
                    if out_key == "__proto__" {
                        continue;
                    }
                    let parsed = item.parse(&one)?;
                    issues.extend(under(name, parsed.issues));
                    out.push((out_key, parsed.value.unwrap_or(Value::Null)));
                }
                Ok(Parsed {
                    value: Some(Value::Object(crate::uml_data::js_object(out))),
                    issues,
                })
            }
            Schema::Num { int, min, max } => {
                let Some(n) = value.as_f64().filter(|_| value.is_number()) else {
                    return Ok(Parsed {
                        value: None,
                        issues: vec![issue(
                            format!(
                                "Invalid input: expected number, received {}",
                                type_of(Some(value))
                            ),
                            false,
                        )],
                    });
                };
                let mut issues = Vec::new();
                let kind = if *int { "int" } else { "number" };
                if *int {
                    if !(n.is_finite() && n.fract() == 0.0) {
                        issues.push(issue(
                            "Invalid input: expected int, received number".into(),
                            false,
                        ));
                        return Ok(Parsed {
                            value: Some(value.clone()),
                            issues,
                        });
                    }
                    if n > SAFE {
                        issues.push(issue(
                            format!("Too big: expected int to be <={}", said(SAFE)),
                            true,
                        ));
                    }
                    if n < -SAFE {
                        issues.push(issue(
                            format!("Too small: expected int to be >={}", said(-SAFE)),
                            true,
                        ));
                    }
                }
                let _ = kind;
                if let Some(min) = min
                    && n < *min
                {
                    issues.push(issue(
                        format!("Too small: expected number to be >={}", said(*min)),
                        true,
                    ));
                }
                if let Some(max) = max
                    && n > *max
                {
                    issues.push(issue(
                        format!("Too big: expected number to be <={}", said(*max)),
                        true,
                    ));
                }
                Ok(Parsed {
                    value: Some(value.clone()),
                    issues,
                })
            }
            Schema::Bool => Ok(match value {
                Value::Bool(_) => Parsed {
                    value: Some(value.clone()),
                    issues: Vec::new(),
                },
                other => Parsed {
                    value: None,
                    issues: vec![issue(
                        format!(
                            "Invalid input: expected boolean, received {}",
                            type_of(Some(other))
                        ),
                        false,
                    )],
                },
            }),
            Schema::Enum(options) => {
                if value.as_str().is_some_and(|text| options.contains(&text)) {
                    return Ok(Parsed {
                        value: Some(value.clone()),
                        issues: Vec::new(),
                    });
                }
                let message = if options.len() == 1 {
                    format!("Invalid input: expected \"{}\"", options[0])
                } else {
                    let listed: Vec<String> =
                        options.iter().map(|one| format!("\"{one}\"")).collect();
                    format!("Invalid option: expected one of {}", listed.join("|"))
                };
                Ok(Parsed {
                    value: None,
                    issues: vec![issue(message, false)],
                })
            }
            Schema::Literal(text) => Ok(if value.as_str() == Some(text) {
                Parsed {
                    value: Some(value.clone()),
                    issues: Vec::new(),
                }
            } else {
                Parsed {
                    value: None,
                    issues: vec![issue(format!("Invalid input: expected \"{text}\""), false)],
                }
            }),
            Schema::Union(options) => {
                let mut results = Vec::new();
                for option in options {
                    let parsed = option.parse(value)?;
                    if parsed.issues.is_empty() {
                        return Ok(parsed);
                    }
                    results.push(parsed);
                }
                let mut going_on: Vec<Parsed> = results
                    .into_iter()
                    .filter(|r| !stopped(&r.issues))
                    .collect();
                if going_on.len() == 1 {
                    return Ok(going_on.remove(0));
                }
                Ok(Parsed {
                    value: None,
                    issues: vec![issue("Invalid input".into(), false)],
                })
            }
            Schema::Array {
                item,
                min,
                max,
                refines,
            } => {
                let Value::Array(items) = value else {
                    // Its checks of a length run on what is no list too, as on text.
                    let mut issues = vec![issue(
                        format!(
                            "Invalid input: expected array, received {}",
                            type_of(Some(value))
                        ),
                        false,
                    )];
                    issues.extend(lengths(value, *min, *max)?);
                    return Ok(Parsed {
                        value: None,
                        issues,
                    });
                };
                // Too long: said alone, before any item is looked at, and nothing after it runs.
                if let Some(max) = max
                    && items.len() as f64 > *max
                {
                    return Ok(Parsed {
                        value: None,
                        issues: vec![issue(
                            format!("Too big: {}", sized("array", "<=", *max)),
                            false,
                        )],
                    });
                }
                let mut issues = Vec::new();
                let mut out = Vec::with_capacity(items.len());
                for (at, one) in items.iter().enumerate() {
                    let parsed = item.parse(one)?;
                    issues.extend(under(at.to_string(), parsed.issues));
                    out.push(parsed.value.unwrap_or(Value::Null));
                }
                issues.extend(lengths(value, *min, None)?);
                let out = Value::Array(out);
                for (holds, message) in refines {
                    if !stopped(&issues) && !holds(&out) {
                        issues.push(issue((*message).to_string(), true));
                    }
                }
                Ok(Parsed {
                    value: Some(out),
                    issues,
                })
            }
            Schema::Object { fields, refines } => {
                let Value::Object(given) = value else {
                    return Ok(Parsed {
                        value: None,
                        issues: vec![issue(
                            format!(
                                "Invalid input: expected object, received {}",
                                type_of(Some(value))
                            ),
                            false,
                        )],
                    });
                };
                let mut issues = Vec::new();
                let mut out = Map::new();
                for (key, schema) in fields {
                    match (given.get(*key), schema) {
                        (None, Schema::Optional(_)) => {}
                        (None, Schema::Default(_, default)) => {
                            out.insert((*key).to_string(), default.clone());
                        }
                        (None, _) => issues.extend(under(
                            (*key).to_string(),
                            vec![issue(missing(schema), false)],
                        )),
                        (Some(one), _) => {
                            let parsed = schema.parse(one)?;
                            issues.extend(under((*key).to_string(), parsed.issues));
                            if let Some(value) = parsed.value {
                                out.insert((*key).to_string(), value);
                            }
                        }
                    }
                }
                let out = Value::Object(out);
                for (holds, message) in refines {
                    if !stopped(&issues) && !holds(&out) {
                        issues.push(issue((*message).to_string(), true));
                    }
                }
                Ok(Parsed {
                    value: Some(out),
                    issues,
                })
            }
        }
    }
}

/// What zod says of a field that is not there and must be.
fn missing(schema: &Schema) -> String {
    match schema {
        Schema::Str { .. } | Schema::Matching { .. } => {
            "Invalid input: expected string, received undefined".into()
        }
        Schema::Record(..) => "Invalid input: expected record, received undefined".into(),
        Schema::Num { .. } => "Invalid input: expected number, received undefined".into(),
        Schema::Bool => "Invalid input: expected boolean, received undefined".into(),
        Schema::Array { .. } => "Invalid input: expected array, received undefined".into(),
        Schema::Object { .. } => "Invalid input: expected object, received undefined".into(),
        Schema::Nullable(inner) => missing(inner),
        Schema::Enum(options) => {
            if options.len() == 1 {
                format!("Invalid input: expected \"{}\"", options[0])
            } else {
                let listed: Vec<String> = options.iter().map(|one| format!("\"{one}\"")).collect();
                format!("Invalid option: expected one of {}", listed.join("|"))
            }
        }
        Schema::Literal(text) => format!("Invalid input: expected \"{text}\""),
        Schema::Union(_) => "Invalid input".into(),
        Schema::Optional(_) | Schema::Default(..) => unreachable!("a field that may be left out"),
    }
}

/// A tool's arguments parsed (`parseAgentTool`): as the schema gives them back, or refused in its
/// words.
pub(crate) fn parse_args(
    tool: &str,
    schema: &Schema,
    args: Option<&Value>,
) -> Result<Map<String, Value>, Fault> {
    let empty = Value::Object(Map::new());
    let given = match args {
        None | Some(Value::Null) => &empty,
        Some(other) => other,
    };
    let parsed = schema.parse(given)?;
    if !parsed.issues.is_empty() {
        let said: Vec<String> = parsed
            .issues
            .iter()
            .map(|one| {
                if one.path.is_empty() {
                    one.message.clone()
                } else {
                    format!("{}: {}", one.path.join("."), one.message)
                }
            })
            .collect();
        return Err(Fault::Refused(format!(
            "Input validation error: Invalid arguments for tool {tool}: {}",
            said.join(", ")
        )));
    }
    match parsed.value {
        Some(Value::Object(out)) => Ok(out),
        _ => unreachable!("an object parsed with no issue"),
    }
}

/// `id`: `z.string().min(1).max(500)`.
pub(crate) fn id() -> Schema {
    Schema::Str {
        trim: false,
        min: Some(1.0),
        max: Some(500.0),
    }
}

/// Each once: no two the same (by what `key` reads of an item).
fn unique_by(list: &Value, key: fn(&Value) -> Option<&Value>) -> bool {
    let items = list.as_array().map(Vec::as_slice).unwrap_or_default();
    let mut seen: Vec<&Value> = Vec::new();
    for item in items {
        let Some(one) = key(item) else {
            // `new Set` of undefined counts once.
            if seen.contains(&&Value::Null) {
                return false;
            }
            seen.push(&Value::Null);
            continue;
        };
        if seen.contains(&one) {
            return false;
        }
        seen.push(one);
    }
    true
}

/// `ids`: one to a hundred ids, each once.
pub(crate) fn ids() -> Schema {
    Schema::Array {
        item: Box::new(id()),
        min: Some(1.0),
        max: Some(100.0),
        refines: vec![(
            |list| unique_by(list, |item| Some(item)),
            "Use each ID once.",
        )],
    }
}

/// Moves of boxes, each box once.
pub(crate) fn moves() -> Schema {
    let coordinate = || Schema::Num {
        int: false,
        min: Some(-1_000_000.0),
        max: Some(1_000_000.0),
    };
    Schema::Array {
        item: Box::new(Schema::Object {
            fields: vec![("box_id", id()), ("x", coordinate()), ("y", coordinate())],
            refines: Vec::new(),
        }),
        min: Some(1.0),
        max: Some(100.0),
        refines: vec![(
            |list| unique_by(list, |m| m.get("box_id")),
            "Use each box ID once.",
        )],
    }
}

/// `position`: `{ x, y }` on the canvas, a million at most either way.
pub(crate) fn position() -> Schema {
    let coordinate = || Schema::Num {
        int: false,
        min: Some(-1_000_000.0),
        max: Some(1_000_000.0),
    };
    Schema::Object {
        fields: vec![("x", coordinate()), ("y", coordinate())],
        refines: Vec::new(),
    }
}

/// An object of these fields, with no refinement.
pub(crate) fn object(fields: Vec<(&'static str, Schema)>) -> Schema {
    Schema::Object {
        fields,
        refines: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn said(schema: &Schema, args: Value) -> String {
        match parse_args("t", schema, Some(&args)) {
            Ok(out) => format!("ok {}", Value::Object(out)),
            Err(Fault::Refused(words)) => words,
            Err(Fault::Unported(why)) => format!("unported {why}"),
            Err(Fault::Wants(wants)) => format!("wants {wants:?}"),
        }
    }

    #[test]
    fn lists_too_long_are_said_alone_and_items_otherwise_with_the_refinement() {
        let schema = object(vec![("ids", ids())]);
        let long: Vec<&str> = vec![""; 101];
        assert_eq!(
            said(&schema, json!({ "ids": long })),
            "Input validation error: Invalid arguments for tool t: ids: Too big: expected array to have <=100 items"
        );
        assert_eq!(
            said(&schema, json!({ "ids": ["", ""] })),
            "Input validation error: Invalid arguments for tool t: ids.0: Too small: expected string to have >=1 characters, ids.1: Too small: expected string to have >=1 characters, ids: Use each ID once."
        );
        assert_eq!(
            said(&schema, json!({ "ids": ["a", "a", 5] })),
            "Input validation error: Invalid arguments for tool t: ids.2: Invalid input: expected string, received number"
        );
    }

    #[test]
    fn text_is_measured_in_code_points_and_trimmed() {
        let schema = object(vec![("s", Schema::text(Some(1.0), 3.0))]);
        assert_eq!(said(&schema, json!({ "s": " 𝒳𝒳x " })), "ok {\"s\":\"𝒳𝒳x\"}");
        assert_eq!(
            said(&schema, json!({ "s": "   " })),
            "Input validation error: Invalid arguments for tool t: s: Too small: expected string to have >=1 characters"
        );
    }

    #[test]
    fn a_union_none_fits_is_invalid_input_unless_one_option_goes_on() {
        let schema = object(vec![(
            "p",
            Schema::Union(vec![id(), Schema::Literal("")]).optional(),
        )]);
        assert_eq!(
            said(&schema, json!({ "p": 5 })),
            "Input validation error: Invalid arguments for tool t: p: Invalid input"
        );
        assert_eq!(
            said(&schema, json!({ "p": "x".repeat(501) })),
            "Input validation error: Invalid arguments for tool t: p: Too big: expected string to have <=500 characters"
        );
    }
}
