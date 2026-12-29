//! The members of a classifier as a format writes them (`uml/members.ts` of the model): a name that would not
//! read back plain in double quotes.

use serde_json::Value;

use super::words::{filled, is, list, text};
use crate::js::is_space;

/// `VISIBILITY_SIGN` of a member.
pub(super) fn sign(of: &Value) -> &'static str {
    crate::display::notation::sign(text(of, "visibility"))
}

/// `quotedName`: `/^(?![+\-#~/])[^\s"()[\]{}<>:=,]+(?<![$*])$/u` is plain.
pub(super) fn quoted_name(name: &str) -> String {
    let odd = |c: char| is_space(c) || "\"()[]{}<>:=,".contains(c);
    let plain = !name.is_empty()
        && !name.starts_with(['+', '-', '#', '~', '/'])
        && !name.contains(odd)
        && !name.ends_with(['$', '*']);
    if plain {
        return name.to_string();
    }
    format!("\"{}\"", name.replace('\\', "\\\\").replace('"', "\\\""))
}

/// `printTyped(feature, true)`: `name: Type [0..1] = default`.
fn typed(feature: &Value, with_type: bool) -> String {
    let part = |key: &str, before: &str, after: &str| {
        let said = text(feature, key).filter(|_| with_type || key != "type");
        said.map_or(String::new(), |said| format!("{before}{said}{after}"))
    };
    format!(
        "{}{}{}{}",
        quoted_name(text(feature, "name").unwrap_or_default()),
        part("type", ": ", ""),
        part("multiplicity", " [", "]"),
        part("defaultValue", " = ", ""),
    )
}

/// `printAttribute` with its name quoted, without its type and what is said of it in braces.
pub(super) fn attribute(of: &Value) -> String {
    let derived = if is(of, "isDerived") { "/" } else { "" };
    format!("{}{derived}{}", sign(of), typed(of, false))
}

/// `printOperation` with its names quoted, without what it returns and what is said of it in braces.
pub(super) fn operation(of: &Value) -> String {
    let parameter = |p: &Value| {
        let direction = filled(p, "direction").map_or(String::new(), |d| format!("{d} "));
        format!("{direction}{}", typed(p, true))
    };
    let parameters: Vec<String> = list(of, "parameters").iter().map(parameter).collect();
    let name = quoted_name(text(of, "name").unwrap_or_default());
    format!("{}{name}({})", sign(of), parameters.join(", "))
}
