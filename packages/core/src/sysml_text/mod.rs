//! SysML v2's textual notation read in the core (#119): the port of `packages/model/src/sysml/text/`,
//! based on OMG SysML 2.0 and KerML 1.0, our own code. The lexer, the parser with its lossless
//! tree, what is wrong with a text that does not read and where, the typed elements and what their
//! names resolve to, the filters of views and imports evaluated, what an edit of a SysML view
//! says of its boxes, and a text read for the import (`reading`).
//!
//! Places are bytes in here and UTF-16 code units, as the reference counts, at the boundary. Where
//! the reference's answer depends on how deep its engine's stack goes, the core says it is not
//! ported instead (`errors::Fault::Unported`), long before its own stack ends.

pub mod cst;
pub mod document;
pub mod errors;
pub mod filters;
pub mod lexer;
pub mod parser;
pub mod reading;
pub mod views;
#[cfg(feature = "full")]
pub(crate) mod writing;

use std::rc::Rc;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::from_text::from_text;
use crate::model::Workspace;
use cst::{Child, Offsets, ROOT};
use document::{Document, parse};
use errors::{Fault, TOO_DEEP, error_json};
use filters::{At, Judged, Names, Verdict, condition_of, evaluate, parse_filter};
use parser::Language;

#[derive(Deserialize)]
struct ReadRequest {
    text: String,
    /// `sysml` (none: this one) or `kerml`.
    #[serde(default)]
    kerml: bool,
    /// Filters written apart from the text, each as after `filter`.
    #[serde(default)]
    filters: Vec<String>,
}

fn language(kerml: bool) -> Language {
    if kerml {
        Language::Kerml
    } else {
        Language::Sysml
    }
}

fn answer(said: Result<Value, Fault>, text: &str) -> String {
    let unported = |why: &str| json!({ "unported": why });
    match said {
        Ok(value) => value,
        Err(Fault::Unported(why)) => unported(why),
        Err(Fault::Unread(unread)) => error_json(text, &unread).map_or_else(
            || unported("an error that names half a character"),
            |error| json!({ "refused": error }),
        ),
    }
    .to_string()
}

fn no_text(error: &serde_json::Error) -> String {
    json!({ "error": format!("the request is no text: {error}") }).to_string()
}

/// `{text, kerml?}` → `{tree, printed, elements}` (`parseSysml`), `{refused: {message, line, column,
/// offset}}` (`SysmlSyntaxError`) or `{unported: why}`.
pub fn read_json(input: &str) -> String {
    let request: ReadRequest = match from_text(input) {
        Ok(request) => request,
        Err(error) => return no_text(&error),
    };
    let read = parse(&request.text, language(request.kerml)).and_then(|document| {
        let root = Child::Node(ROOT);
        let elements = document.json();
        if document.too_deep() {
            return Err(TOO_DEEP);
        }
        Ok(json!({
            "tree": document.tree.json(root, &Offsets::of(&request.text)),
            "printed": document.tree.print(root),
            "elements": elements,
        }))
    });
    answer(read, &request.text)
}

fn verdict_json(verdict: &Verdict) -> Value {
    match verdict {
        Verdict::Kept(kept) => json!(kept),
        Verdict::Undecided(why) => json!(why),
    }
}

/// `{text, kerml?, filters}` → what filters say of every element of a text: `{apart, own}`, a list
/// for each filter given apart (null for one that does not read) and for each written in the text,
/// each a verdict an element, in the order of the text: kept or not, or why it is undecided.
pub fn judge_json(input: &str) -> String {
    let request: ReadRequest = match from_text(input) {
        Ok(request) => request,
        Err(error) => return no_text(&error),
    };
    let judged = parse(&request.text, language(request.kerml)).and_then(|document| {
        let all = |condition: &At, names: Names| -> Vec<Value> {
            (0..document.all.len())
                .map(|id| verdict_json(&evaluate(&document, condition, Judged::Read(id), names)))
                .collect()
        };
        let mut apart = Vec::new();
        for filter in &request.filters {
            let condition = parse_filter(filter)?;
            apart.push(condition.map(|condition| all(&condition, Names::ByName)));
        }
        let own: Vec<Vec<Value>> = conditions(&document)
            .into_iter()
            .map(|(owner, node)| {
                let document = Rc::clone(&document);
                all(&At { document, node }, Names::In(owner))
            })
            .collect();
        if document.too_deep() {
            return Err(TOO_DEEP);
        }
        Ok(json!({ "apart": apart, "own": own }))
    });
    answer(judged, &request.text)
}

/// Every filter written in a text, with the element it is written in: `filter …;` and `[…]` after
/// an import or an expose.
fn conditions(document: &Document) -> Vec<(document::ElementId, cst::NodeId)> {
    let mut found = Vec::new();
    for (id, element) in document.all.iter().enumerate() {
        if element.metaclass == "ElementFilter" {
            found.extend(condition_of(document, element.node).map(|node| (id, node)));
        }
        if let Some(import) = &element.import {
            found.extend(import.filters.iter().map(|node| (id, *node)));
        }
    }
    found
}

/// `{workspace, view, change}` → `{problem?, filtered?}`: what an edit of a SysML view says, as the
/// web app's worker of SysML text answers it (`sysmlViewChangeProblem`, `sysmlViewFiltered`).
pub fn view_edit_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        workspace: Workspace,
        view: String,
        change: Value,
    }
    match from_text::<Asked>(input) {
        Ok(asked) => match views::edit(&asked.workspace, &asked.view, &asked.change) {
            Ok(edit) => edit.json().to_string(),
            Err(why) => json!({ "unported": why }).to_string(),
        },
        Err(error) => {
            json!({ "error": format!("the request is no workspace, view and change: {error}") })
                .to_string()
        }
    }
}

/// `{text | files, context}` → `{read: {diagram, places, kept}}`, `{refused: words}` or `{unported:
/// why}`: SysML v2 text, or a folder's files as one model, read for the import, as the web app's
/// worker answers it (`readSysmlDiagram`, `readSysmlFiles`).
pub fn diagram_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        #[serde(default)]
        text: String,
        files: Option<Vec<reading::File>>,
        #[serde(default)]
        context: Vec<String>,
    }
    let asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(error) => return no_text(&error),
    };
    let context: Vec<&str> = asked.context.iter().map(String::as_str).collect();
    let read = match &asked.files {
        Some(files) => reading::read_files(files, &context),
        None => reading::read_text(&asked.text, &context),
    };
    match read {
        Ok(read) => json!({ "read": {
            "diagram": read.diagram,
            "places": read.places,
            "kept": read.kept,
            "leftOut": read.left_out,
        } }),
        Err(reading::Refusal::Words(words)) => json!({ "refused": words }),
        Err(reading::Refusal::Unported(why)) => json!({ "unported": why }),
    }
    .to_string()
}
