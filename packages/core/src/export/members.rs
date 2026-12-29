//! The members of a classifier as a format writes them (`uml/members.ts` of the model): a name that would not
//! read back plain in double quotes.

use serde_json::Value;

use super::words::text;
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
