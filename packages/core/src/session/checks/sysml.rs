//! SysML v2's rules as hints (`sysml/hints.ts` and the files of its rules): what a model breaks,
//! said of the boxes that carry `sysml` data and the connections between two of them that carry it
//! too. Each looks at the model as its texts say it, without what parts have from their
//! definitions (J152), which the text never says and which would be said twice. Based on OMG
//! SysML 2.0; our own code.

use std::borrow::Cow;

use serde_json::Value;

use super::parts::{Element, Hint, Layer, Line, words_apart};
use super::sysml_names::Names;
use super::{sysml_chains, sysml_ends, sysml_flows, sysml_names};
use crate::inherited::is_inherited;
use crate::model::Workspace;
use crate::scene::frames::sysml_keyword;
use crate::session::Fault;

/// The rules, in the reference's order.
pub(super) fn check(ws: &Workspace) -> Result<Vec<Hint>, Fault> {
    let written = as_written(ws);
    let sysml = Layer::of(&written, |o| o.sysml.as_ref(), |c| c.sysml.as_ref())?;
    let names = Names::of(&sysml);
    let mut hints = sysml_names::unresolved_name(&names);
    hints.extend(sysml_names::typing_kind(&names));
    hints.extend(sysml_names::multiplicity(&sysml));
    hints.extend(sysml_names::redefinition(&names));
    hints.extend(sysml_names::specialization_cycle(&sysml));
    hints.extend(sysml_ends::connection_end(&names));
    hints.extend(sysml_chains::connection_chain(&names));
    hints.extend(sysml_flows::flow_item(&names));
    hints.extend(sysml_ends::requirement_ends(&sysml));
    hints.extend(sysml_ends::include_end(&sysml));
    hints.extend(sysml_ends::actor_owner(&sysml));
    hints.extend(sysml_ends::case_typing(&names));
    hints.extend(sysml_ends::transition_end(&sysml));
    hints.extend(sysml_ends::succession_end(&sysml));
    hints.extend(sysml_ends::perform_action(&names));
    hints.extend(sysml_ends::filter_undecided(&sysml));
    Ok(hints)
}

/// `asWritten`: the workspace without what parts inherit, each line that ends on an inherited box
/// from the box of its own it starts from (`ownEnd`).
fn as_written(ws: &Workspace) -> Cow<'_, Workspace> {
    let inherited = |sysml: &Option<Value>| is_inherited(sysml.as_ref());
    let model = &ws.model;
    if !model.objects.iter().any(|o| inherited(&o.sysml))
        && !model.connections.iter().any(|c| inherited(&c.sysml))
    {
        return Cow::Borrowed(ws);
    }
    let by_id = model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let mut written = ws.clone();
    written.model.objects.retain(|o| !inherited(&o.sysml));
    written.model.connections.retain(|c| !inherited(&c.sysml));
    for c in &mut written.model.connections {
        c.from = crate::sysml_layout::own_end(&by_id, &c.from).to_string();
        c.to = crate::sysml_layout::own_end(&by_id, &c.to).to_string();
    }
    Cow::Owned(written)
}

/// `sysmlMetaclassName`: `Part def`, `Port`, `Package`.
fn metaclass_name(metaclass: &str) -> String {
    match sysml_keyword(metaclass) {
        Some(keyword) => capital(keyword),
        None => capital(&words_apart(metaclass).to_lowercase()),
    }
}

/// A word with its first letter in upper case, `Part def`.
pub(super) fn capital(word: &str) -> String {
    let mut letters = word.chars();
    let first = letters.next().map(|c| c.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

/// `called`: `Part def 'Vehicle'`.
pub(super) fn called(one: &Element) -> String {
    format!("{} '{}'", metaclass_name(one.metaclass), one.name())
}

/// `sayOf`, `ownerCalled`: a box as the hints name it, by its name alone where SysML says nothing of it.
pub(super) fn say_of(object: &crate::model::ModelObject) -> String {
    match crate::sysml_data::metaclass(object.sysml.as_ref()) {
        Some(metaclass) => format!("{} '{}'", metaclass_name(metaclass), object.name),
        None => format!("'{}'", object.name),
    }
}

/// A line of the interconnection view as its hints name it: `Flow 'fuelOut' to 'fuelIn'`.
pub(super) fn connection_called(l: &Line) -> String {
    let words = match l.metaclass {
        "ConnectionUsage" => "Connection",
        "InterfaceUsage" => "Interface",
        "BindingConnectorAsUsage" => "Binding",
        "FlowUsage" => "Flow",
        "SuccessionFlowUsage" => "Succession flow",
        other => other,
    };
    format!(
        "{} '{}' to '{}'",
        capital(words),
        l.from.name(),
        l.to.name()
    )
}
