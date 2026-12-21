//! The values of OCL, and what JavaScript makes of its numbers and texts where the reference leaves
//! that to it.

use std::cmp::Ordering;
use std::rc::Rc;

use indexmap::IndexMap;

use super::limits::{self, Stop};
use super::parse::CollectionKind;
use crate::js;

/// A value. What JavaScript tells apart by which object it is (`===`), a collection, a tuple and an
/// invalid, is one behind its `Rc`.
#[derive(Clone, Debug)]
pub(crate) enum Value {
    /// JavaScript's `undefined`: a property an object does not have, an operation it does not
    /// know, the variable of an iterator no item is given to (`select(a, b | …)`).
    Undefined,
    Null,
    Number(f64),
    Text(Rc<str>),
    Boolean(bool),
    Invalid(Rc<str>),
    Collection(Rc<Collection>),
    Tuple(Rc<Tuple>),
    /// Of an enumeration, a literal.
    Enum(Rc<str>, Rc<str>),
    Type(Rc<str>),
    Object(Object),
}

#[derive(Debug)]
pub(crate) struct Collection {
    pub kind: CollectionKind,
    pub items: Vec<Value>,
    depth: u16,
}

#[derive(Debug)]
pub(crate) struct Tuple {
    pub parts: IndexMap<Rc<str>, Value>,
    depth: u16,
}

/// An object of the host, by where it is in the worlds of `objects::Host`.
#[derive(Clone, Debug)]
pub(crate) enum Object {
    /// An object of the object diagrams as they have it.
    Instance(usize),
    /// A box or a connection of the model.
    Element(usize),
    /// A part of a box: an attribute, an operation, a slot.
    Feature(Rc<Feature>),
    /// An object of a world with definitions and a state over it: which world, which object.
    Layer(usize, usize),
    /// The instance of a stereotype on a box.
    Stereotype(usize),
    /// An object after a call that knows nothing of itself (`afterCall`).
    After(Rc<Object>),
    /// The receiver of a call, as what determines its state after it may read it: only as it was.
    Receiver(Rc<Object>),
    /// An object being created, none of its properties with a value yet.
    Fresh(Rc<Object>),
}

#[derive(Debug)]
pub(crate) struct Feature {
    pub of_type: &'static str,
    pub parts: Vec<(&'static str, Value)>,
}

fn depth_of<'v>(values: impl Iterator<Item = &'v Value>) -> Result<u16, Stop> {
    let deepest = values
        .map(|value| match value {
            Value::Collection(c) => c.depth,
            Value::Tuple(t) => t.depth,
            _ => 0,
        })
        .max()
        .unwrap_or(0);
    if deepest >= limits::VALUES {
        return Err(limits::TOO_LARGE);
    }
    Ok(deepest + 1)
}

impl Value {
    pub fn text(said: &str) -> Value {
        Value::Text(said.into())
    }

    pub fn invalid(reason: impl Into<Rc<str>>) -> Value {
        Value::Invalid(reason.into())
    }

    /// `new OclCollection(kind, items)`: the items as they are.
    pub fn collection(kind: CollectionKind, items: Vec<Value>) -> Result<Value, Stop> {
        if items.len() > limits::ITEMS {
            return Err(limits::TOO_LARGE);
        }
        let depth = depth_of(items.iter())?;
        Ok(Value::Collection(Rc::new(Collection {
            kind,
            items,
            depth,
        })))
    }

    pub fn tuple(parts: IndexMap<Rc<str>, Value>) -> Result<Value, Stop> {
        let depth = depth_of(parts.values())?;
        Ok(Value::Tuple(Rc::new(Tuple { parts, depth })))
    }

    pub fn or_null(self) -> Value {
        match self {
            Value::Undefined => Value::Null,
            value => value,
        }
    }

    pub fn is_undefined(&self) -> bool {
        matches!(self, Value::Undefined)
    }

    /// `Number.isInteger(value)`.
    pub fn integer(&self) -> Option<f64> {
        match self {
            Value::Number(n) if is_integer(*n) => Some(*n),
            _ => None,
        }
    }
}

pub(crate) fn is_integer(n: f64) -> bool {
    n.is_finite() && n.trunc() == n
}

/// `String(value)`, of what is given to `'text'.at(…)`.
pub(crate) fn string_of(value: &Value) -> Result<String, Stop> {
    Ok(match value {
        Value::Undefined => "undefined".into(),
        Value::Null => "null".into(),
        Value::Number(n) => js::number_string(*n),
        Value::Text(said) => said.to_string(),
        Value::Boolean(b) => b.to_string(),
        Value::Invalid(_)
        | Value::Collection(_)
        | Value::Tuple(_)
        | Value::Enum(..)
        | Value::Type(_)
        | Value::Object(_) => "[object Object]".into(),
    })
}

/// The digits of a whole number to a base that is a power of two, as the nearest number, a tie to
/// the even one.
fn whole(digits: &str, bits: u32) -> Option<f64> {
    if digits.is_empty() {
        return None;
    }
    let mut mantissa: u64 = 0;
    let mut exponent: i32 = 0;
    let mut rest = false;
    for c in digits.chars() {
        let digit = c.to_digit(1 << bits)?;
        for at in (0..bits).rev() {
            let bit = u64::from(digit >> at & 1);
            // Two bits more than a number keeps, and whether anything but 0 came after them.
            if mantissa < 1 << 54 {
                mantissa = mantissa << 1 | bit;
            } else {
                exponent = exponent.saturating_add(1);
                rest |= bit == 1;
            }
        }
    }
    // The last bit says whether there is a rest, so that a tie is none when there is one.
    let kept = (mantissa << 1 | u64::from(rest)) as f64;
    Some(kept * 2_f64.powi(exponent.min(2_000) - 1))
}

/// `Number(text)`.
pub(crate) fn number_of(text: &str) -> f64 {
    let said = js::trim(text);
    if said.is_empty() {
        return 0.0;
    }
    for (prefix, bits) in [
        ("0x", 4),
        ("0X", 4),
        ("0o", 3),
        ("0O", 3),
        ("0b", 1),
        ("0B", 1),
    ] {
        if let Some(digits) = said.strip_prefix(prefix) {
            return whole(digits, bits).unwrap_or(f64::NAN);
        }
    }
    match said.strip_prefix(['+', '-']).unwrap_or(said) {
        "Infinity" if said.starts_with('-') => return f64::NEG_INFINITY,
        "Infinity" => return f64::INFINITY,
        // What Rust reads as a number and JavaScript does not is a word: `inf`, `nan`.
        bare if !bare.starts_with(|c: char| c.is_ascii_digit() || c == '.') => return f64::NAN,
        _ => {}
    }
    said.parse().unwrap_or(f64::NAN)
}

/// How two keys of `sortedBy` stand (`a < b ? -1 : a > b ? 1 : 0`): numbers and texts among
/// themselves, a text beside a number as the number it says, what is none beside anything alike.
pub(crate) fn key_order(a: &Value, b: &Value) -> Ordering {
    let number = |value: &Value| match value {
        Value::Number(n) => *n,
        Value::Text(said) => number_of(said),
        _ => f64::NAN,
    };
    match (a, b) {
        (Value::Text(a), Value::Text(b)) => js::utf16_cmp(a, b),
        _ => number(a).partial_cmp(&number(b)).unwrap_or(Ordering::Equal),
    }
}

/// The items by their keys, as any stable sort puts them. Where the keys have no order among them
/// (`NaN`, or texts that are no numbers among numbers) what comes out is up to the engine's sort.
pub(crate) fn sorted(mut keyed: Vec<(Value, Value)>) -> Result<Vec<Value>, Stop> {
    let numbers = keyed
        .iter()
        .all(|(key, _)| matches!(key, Value::Number(n) if !n.is_nan()));
    let texts = keyed.iter().all(|(key, _)| matches!(key, Value::Text(_)));
    if numbers || texts {
        keyed.sort_by(|(a, _), (b, _)| key_order(a, b));
    } else {
        if keyed.len() > 1_000 {
            return Err(limits::ANY_ORDER);
        }
        let mut placed: Vec<(Value, Value)> = Vec::with_capacity(keyed.len());
        for one in keyed {
            let at = placed
                .iter()
                .rposition(|(key, _)| key_order(key, &one.0) != Ordering::Greater)
                .map_or(0, |at| at + 1);
            placed.insert(at, one);
        }
        // An order when each stands to every other as its rank says.
        let mut rank = 0;
        let mut ranks = Vec::with_capacity(placed.len());
        for (at, (key, _)) in placed.iter().enumerate() {
            if at > 0 && key_order(&placed[at - 1].0, key) != Ordering::Equal {
                rank += 1;
            }
            ranks.push(rank);
        }
        for (i, (a, _)) in placed.iter().enumerate() {
            for (j, (b, _)) in placed.iter().enumerate().skip(i + 1) {
                if key_order(a, b) != ranks[i].cmp(&ranks[j])
                    || key_order(b, a) != ranks[j].cmp(&ranks[i])
                {
                    return Err(limits::ANY_ORDER);
                }
            }
        }
        keyed = placed;
    }
    Ok(keyed.into_iter().map(|(_, item)| item).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_numbers_as_javascript_does() {
        for (said, n) in [
            ("", 0.0),
            (" 12 ", 12.0),
            ("0x1F", 31.0),
            ("0b101", 5.0),
            ("0o17", 15.0),
            ("+.5e1", 5.0),
            ("5.", 5.0),
            ("-Infinity", f64::NEG_INFINITY),
            ("0x20000000000001", 9007199254740992.0),
            ("0x20000000000003", 9007199254740996.0),
            // As Node says them: a tie to the even one, beyond a tie up.
            ("0x200000000000010", 144115188075855872.0),
            ("0x200000000000011", 144115188075855904.0),
            ("0x200000000000030", 144115188075855936.0),
        ] {
            assert_eq!(number_of(said), n, "{said}");
        }
        for said in [
            "inf", "nan", "infinity", "0x", "-0x1", "1_0", ".", "1e", "0xg", "a",
        ] {
            assert!(number_of(said).is_nan(), "{said}");
        }
    }

    #[test]
    fn sorts_mixed_keys_where_they_have_an_order() {
        let keyed = |keys: &[Value]| keys.iter().map(|k| (k.clone(), k.clone())).collect();
        let said = |values: Vec<Value>| {
            values
                .iter()
                .map(|v| string_of(v).unwrap())
                .collect::<Vec<_>>()
        };
        let (n, t) = (Value::Number, Value::text);
        assert_eq!(
            said(sorted(keyed(&[n(3.0), t("2"), n(1.0)])).unwrap()),
            ["1", "2", "3"]
        );
        // As texts "10" comes before "9", as numbers after it.
        assert!(sorted(keyed(&[n(9.5), t("10"), t("9")])).is_err());
        assert!(sorted(keyed(&[n(1.0), t("a"), n(2.0)])).is_err());
    }
}
