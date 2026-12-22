//! OCL's checks (UML 10/15, `uml/oclRuntime.ts`): its rule set, on while the workspace has a
//! constraint, and a stereotype's constraints among UML's hints. Both need OCL's parser and
//! evaluator, which the core does not have yet: the two functions that answer not ported here are
//! the reference's `OclRuntime`, to be filled in when it has.

use serde_json::Value;

use super::parts::Hint;
use crate::model::Workspace;
use crate::session::Fault;
use crate::session::read::Stereotype;

/// Whether the workspace has a constraint.
pub(super) fn in_use(ws: &Workspace) -> bool {
    let constraint = |uml: Option<&Value>| crate::uml::metaclass(uml) == Some("Constraint");
    ws.model.objects.iter().any(|o| constraint(o.uml.as_ref()))
}

/// `constraintHints`: every hint of the workspace's constraints.
pub(super) fn constraint_hints(_ws: &Workspace) -> Result<Vec<Hint>, Fault> {
    Err(Fault::Unported(
        "check_diagram on a workspace with an OCL constraint: OCL's parser and evaluator are not ported".into(),
    ))
}

/// `stereotypeHints`: the hints of a stereotype's constraint on a box it is applied to.
pub(super) fn stereotype_hints(
    _ws: &Workspace,
    _object: &str,
    _stereotype: &Stereotype,
    _specification: &Value,
) -> Result<Vec<Hint>, Fault> {
    Err(Fault::Unported(
        "check_diagram on a box with a stereotype that has an OCL constraint: OCL's parser and evaluator are not ported".into(),
    ))
}
