//! An event of the change log, as JSON. The TypeScript reducer reads an event's fields as they
//! come and checks some of them itself, so the core reads them the same way: from the JSON, not
//! through a type that would refuse an event the reference takes.

use serde_json::Value;

/// Why the core does not apply an event the way the reference does.
#[derive(Debug, Clone, PartialEq)]
pub enum NotApplied {
    /// A change of this kind is not ported yet: the ratchet lists it.
    Unported(String),
    /// A field has a type the core does not read yet (the reference may take it).
    Odd(String),
}

pub type Applied<T> = Result<T, NotApplied>;

/// The kind of an event: its `type`.
pub fn kind(event: &Value) -> Applied<&str> {
    event
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| NotApplied::Odd("an event without a type".into()))
}

/// A field that must be text.
pub fn text<'a>(event: &'a Value, field: &str) -> Applied<&'a str> {
    event
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| NotApplied::Odd(format!("{field} is no text")))
}

/// A field that may be absent (`undefined`); present, it is the value as it is, `null` too.
pub fn optional<'a>(event: &'a Value, field: &str) -> Option<&'a Value> {
    event.get(field)
}

/// A field that must be a number.
pub fn number(event: &Value, field: &str) -> Applied<f64> {
    event
        .get(field)
        .and_then(Value::as_f64)
        .ok_or_else(|| NotApplied::Odd(format!("{field} is no number")))
}

/// Whether a value is truthy as JavaScript says: `if (value)`.
pub fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|n| n != 0.0 && !n.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}
