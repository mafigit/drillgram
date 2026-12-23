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

#[cfg(test)]
mod tests {
    use crate::work::tests::{assert_grows_along, work_of};

    fn times(count: usize, part: impl Fn(usize) -> String) -> String {
        (0..count).map(part).collect()
    }

    /// A model of another tool, with the interaction it is about or without.
    fn grows_along(small: usize, interaction: bool, model: impl Fn(usize) -> String) {
        assert_grows_along(small, |count| {
            let text = format!(
                r#"<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001"><uml:Model xmi:id="m" name="M">{}</uml:Model></xmi:XMI>"#,
                model(count)
            );
            work_of(|| assert!(super::read(&text, interaction).is_ok()))
        });
    }

    /// Whether a rule is a guard is asked of its owner, which has them all.
    #[test]
    fn more_rules_of_one_class_are_no_more_work_each() {
        grows_along(100, false, |count| {
            let rule = |i| {
                format!(
                    r#"<ownedRule xmi:type="uml:Constraint" xmi:id="r{i}" constrainedElement="d"/>"#
                )
            };
            format!(
                r#"<packagedElement xmi:type="uml:Class" xmi:id="a" name="a">{}</packagedElement><packagedElement xmi:type="uml:Dependency" xmi:id="d" client="a" supplier="a"/>"#,
                times(count, rule)
            )
        });
    }

    /// Each message on a gate of a use goes on to the gate of that name in the interaction it
    /// refers to, and the message there: both found among all of them.
    #[test]
    fn more_messages_through_the_gates_of_a_use_are_no_more_work_each() {
        grows_along(100, true, |count| {
            let within = |i| {
                format!(
                    r#"<formalGate xmi:id="f{i}" name="g{i}"/><message xmi:id="n{i}" sendEvent="f{i}" receiveEvent="o{i}"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="o{i}" covered="in" message="n{i}"/>"#
                )
            };
            let without = |i| {
                format!(
                    r#"<message xmi:id="m{i}" sendEvent="s{i}" receiveEvent="a{i}"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s{i}" covered="out" message="m{i}"/>"#
                )
            };
            format!(
                r#"<packagedElement xmi:type="uml:Interaction" xmi:id="within"><lifeline xmi:id="in" name="In"/>{}</packagedElement><packagedElement xmi:type="uml:Interaction" xmi:id="without"><lifeline xmi:id="out" name="Out"/>{}<fragment xmi:type="uml:InteractionUse" covered="out">{}<refersTo xmi:idref="within"/></fragment></packagedElement>"#,
                times(count, within),
                times(count, without),
                times(count, |i| format!(
                    r#"<actualGate xmi:id="a{i}" name="g{i}"/>"#
                )),
            )
        });
    }
}
