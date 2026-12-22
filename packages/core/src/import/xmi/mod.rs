//! XMI read (`readXmiDiagram`, `uml/xmiRead.ts`): Drillgram's own file without loss (`own.rs`), any
//! other tool's as far as it goes (`foreign.rs`), with a report and the file's layout
//! (`layout.rs`). What both stand on is the tree of the file (`tree.rs`), what UML's elements are in
//! Drillgram (`elements.rs`) and an interaction (`interaction.rs`).

mod elements;
mod foreign;
mod ids;
mod interaction;
mod layout;
mod own;
mod report;
mod tree;

use serde_json::{Map, Value};

use super::{Fields, ForTool, Stop, validate, xml};
use crate::js::is_space;
use report::Report;
use tree::Tree;

/// What reading XMI gives (`XmiRead`): another answer than the other readers', for its places and
/// its report.
pub(super) struct Xmi {
    diagram: Value,
    /// Where the boxes on the diagram stood, and those inside another box.
    places: Map<String, Value>,
    inside: Map<String, Value>,
    report: Report,
}

impl Xmi {
    /// `{read, words}`: the whole answer, and its report in words.
    pub(super) fn answer(self) -> Value {
        let words = self.report.words();
        let inside = (!self.inside.is_empty()).then_some(self.inside);
        let read = Fields::default()
            .set("diagram", self.diagram)
            .set("places", self.places)
            .maybe("inside", inside)
            .set("report", self.report.value());
        Fields::default()
            .set("read", read.done())
            .set("words", words)
            .done()
    }

    /// For the tool `import_diagram`.
    pub(super) fn for_tool(self) -> ForTool {
        ForTool {
            report: Some(self.report.words()),
            diagram: self.diagram,
            places: self.places,
            inside: self.inside,
        }
    }
}

/// `validated`: what is no diagram Drillgram can show is refused, with the reason.
fn validated(diagram: &Value) -> Result<(), Stop> {
    match validate::problem(diagram) {
        None => Ok(()),
        Some(problem) => Err(Stop::whole(format!(
            "This file does not give a diagram Drillgram can show: {problem}"
        ))),
    }
}

/// `readXmiDiagram`; `interaction`: the file's interaction, for an open sequence diagram.
pub(super) fn read(text: &str, interaction: bool) -> Result<Xmi, Stop> {
    if text.chars().all(is_space) {
        return Err(Stop::whole(
            "This file is empty: XMI of a UML model was expected.",
        ));
    }
    let document = xml::parse(text)?;
    let tree = Tree::of(&document)?;
    let kept = tree.kept(tree.model);
    if kept.attr("version").is_some() {
        own::read(&tree, kept)
    } else if interaction {
        foreign::read_interaction(&tree, false)
    } else {
        foreign::read(&tree)
    }
}
