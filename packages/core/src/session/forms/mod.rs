//! What the forms of a native editor ask, as those of the web do (#105, #119): the fields with their
//! words and what each offers, what a pick in one changes in the others, and what the form saves. A
//! client shows the `fields` in their order, keeps `form`, what each says by its id, and gives the whole
//! of it back. `boxes.rs` is the form of a box (apps/web `session/boxFormMenu.ts`), `choices.rs` its lists,
//! `uml.rs` what a box says in it in UML and `sysml.rs` what it says in SysML, `lines.rs` the form of a line (`session/lineFormMenu.ts`),
//! `line_parts.rs` what its kind asks beside its label and its ends.

mod boxes;
mod choices;
mod line_parts;
mod lines;
mod sysml;
mod sysml_rows;
mod uml;

pub(super) use boxes::{form, saved};
pub(super) use lines::{form as line_form, saved as line_saved};
pub(super) use uml::rows_pasted;

use serde_json::{Map, Value, json};

/// The part of a form that waits folded: how a thing looks and what it is in UML (J127).
const STYLE: &str = "Style";

/// A field: its `id`, what it is shown `as`, its `label`, and what else it says (`FormField`).
fn field(id: &str, shown: &str, label: &str, more: Value) -> Value {
    let mut said = json!({ "id": id, "as": shown, "label": label });
    if let (Some(said), Value::Object(more)) = (said.as_object_mut(), more) {
        said.extend(more);
    }
    said
}

/// What a form says in a field of text, `''` where it says none.
fn text_in(form: &Map<String, Value>, id: &str) -> Option<String> {
    form.get(id)
        .map(|said| said.as_str().unwrap_or_default().to_string())
}
