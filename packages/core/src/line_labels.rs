//! What a line says of what it is in UML or SysML, as the model writes it for the canvas and every
//! export: UML's keyword (`umlLineKeyword`, `uml/useCase.ts`), SysML's (`sysmlLineKeyword`,
//! `sysml/requirements.ts`), the label of an interconnection line (`interconnectionLabel`,
//! `flowWords`, `sysml/interconnection.ts`) and of an allocation (`allocationLabel`,
//! `sysml/allocation.ts`), and the flows a junction carries on its line to an end
//! (`junctionEndFlows`).
//!
//! The data stays JSON (`Value`); a value that is no text is written as a template literal writes
//! it (`template`), as JavaScript would. A metaclass the model's tables do not name says nothing;
//! one that names a property every JavaScript object has (`constructor`) is no metaclass the
//! model keeps, so it says nothing here either.

use serde_json::{Map, Value};

use crate::event::truthy;
use crate::js;
use crate::sysml_data::{is_interconnection_line, is_junction};

/// `JUNCTION_END`: the line from a junction to one of its ends (SysML 2.0's membership of an end feature).
pub const JUNCTION_END: &str = "EndFeatureMembership";

/// A value as a template literal writes it: `${value}`. `undefined` for none.
pub fn template(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(value) => js::value_string(value),
    }
}

/// What a value given to `filter(Boolean)` and then `join` keeps of it: nothing when it is falsy.
fn truthy_text(value: Option<&Value>) -> Option<String> {
    truthy(value).then(|| js::value_string(value.expect("a truthy value is there")))
}

fn metaclass(data: &Value) -> Option<&str> {
    data.get("metaclass").and_then(Value::as_str)
}

/// `CONNECTION_KEYWORD` (`uml/model.ts`): the keyword of a UML relationship, the one table of them,
/// looked up by the key JavaScript makes of the metaclass.
fn connection_keyword(metaclass: Option<&Value>) -> Option<&'static str> {
    Some(match js::value_string(metaclass?).as_str() {
        "Include" => "include",
        "Extend" => "extend",
        "Manifestation" => "manifest",
        "Deployment" => "deploy",
        "PackageImport" => "import",
        "PackageMerge" => "merge",
        "ProfileApplication" => "apply",
        _ => return None,
    })
}

/// `umlLineKeyword` with its guillemets: what a relationship says on its line before its label,
/// "«extend» (Discount)"; a link its association's name; nothing for any other relationship.
pub fn uml_line_keyword(uml: Option<&Value>) -> Option<String> {
    marked_line_keyword(uml, ["«", "»"])
}

/// `umlLineKeyword` with other marks around the keyword.
pub(crate) fn marked_line_keyword(uml: Option<&Value>, [open, close]: [&str; 2]) -> Option<String> {
    let uml = uml?;
    let kind = metaclass(uml);
    if kind == Some("Link") {
        // `return uml.association`: whatever it holds, read by `filter(Boolean)` after.
        return truthy_text(uml.get("association"));
    }
    let word = if kind == Some("PackageImport")
        && uml.get("visibility").and_then(Value::as_str) == Some("private")
    {
        "access"
    } else if kind == Some("Connector")
        && uml.get("kind").and_then(Value::as_str) == Some("delegation")
    {
        "delegate"
    } else {
        connection_keyword(uml.get("metaclass"))?
    };
    let keyword = format!("{open}{word}{close}");
    match uml.get("extensionPoint") {
        Some(point) if kind == Some("Extend") => {
            Some(format!("{keyword} ({})", template(Some(point))))
        }
        _ => Some(keyword),
    }
}

/// `LINE_KEYWORD` of `sysml/requirements.ts`, with allocation's and cases' keywords in it.
fn sysml_keyword(metaclass: &str) -> Option<&'static str> {
    Some(match metaclass {
        "Satisfy" => "«satisfy»",
        "Verify" => "«verify»",
        "Derivation" => "«derivation»",
        "Refinement" => "«refinement»",
        "Require" => "«require»",
        "Assume" => "«assume»",
        "AllocationUsage" => "«allocate»",
        "AllocationDefinition" => "«allocation def»",
        "Include" => "«include»",
        _ => return None,
    })
}

/// `sysmlLineKeyword`: the keyword a SysML line says over its label, `«satisfy»`; a require's or an
/// assume's multiplicity after it, `«require» [0..*]`.
pub fn sysml_line_keyword(sysml: Option<&Value>) -> Option<String> {
    let sysml = sysml?;
    // `LINE_KEYWORD[sysml.metaclass]`: the key as JavaScript makes it of what is there.
    let keyword = sysml_keyword(&js::value_string(sysml.get("metaclass")?))?;
    let takes = matches!(metaclass(sysml), Some("Require" | "Assume"));
    match sysml.get("multiplicity") {
        Some(multiplicity) if takes => {
            Some(format!("{keyword} [{}]", template(Some(multiplicity))))
        }
        _ => Some(keyword.into()),
    }
}

/// `[name, type !== undefined ? `: ${type}` : undefined].filter((w) => w !== undefined).join(' ')`.
fn declaration(name: Option<String>, kind: Option<&Value>) -> String {
    [name, kind.map(|t| format!(": {}", template(Some(t))))]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ")
}

/// `flowWords`: a flow a line carries in words, as SysML declares it: `flow fuel : FuelFlow of Fuel`.
pub fn flow_words(flow: &Value) -> String {
    // `join` writes null as nothing: `js::value_string`.
    let name = flow.get("name").map(js::value_string);
    let declared = declaration(name, flow.get("type"));
    [
        flow.get("kind").map(js::value_string),
        (!declared.is_empty()).then_some(declared),
        flow.get("item")
            .map(|item| format!("of {}", template(Some(item)))),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" ")
}

/// `interconnectionLabel`: what a line of the interconnection view says, its name (`label`) among
/// it: `«interface» fuelLine : FuelLine of Fuel; flow of Fuel`; a junction's line to an end its
/// multiplicity and name, `[1] s`. None for a plain connection with no name and another line.
pub fn interconnection_label(label: Option<&str>, sysml: Option<&Value>) -> Option<String> {
    let sysml = sysml?;
    let kind = metaclass(sysml);
    if kind == Some(JUNCTION_END) {
        let said = [
            sysml
                .get("multiplicity")
                .map(|m| format!("[{}]", template(Some(m)))),
            label.map(str::to_string),
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
        return (!said.is_empty()).then_some(said);
    }
    if !is_interconnection_line(kind) {
        return None;
    }
    let declared = declaration(label.map(str::to_string), sysml.get("type"));
    let words: Vec<String> = [
        match kind {
            Some("InterfaceUsage") => Some("«interface»".to_string()),
            Some("SuccessionFlowUsage") => Some("«succession flow»".to_string()),
            _ => None,
        },
        (kind == Some("BindingConnectorAsUsage")).then(|| "=".to_string()),
        (!declared.is_empty()).then_some(declared),
        sysml
            .get("item")
            .map(|item| format!("of {}", template(Some(item)))),
    ]
    .into_iter()
    .flatten()
    .collect();
    // `(sysml.flows ?? []).map(flowWords)`: what is no list carries nothing here.
    let carried = sysml
        .get("flows")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(flow_words);
    let parts: Vec<String> = (!words.is_empty())
        .then(|| words.join(" "))
        .into_iter()
        .chain(carried)
        .collect();
    (!parts.is_empty()).then(|| parts.join("; "))
}

/// `allocationLabel`: what an allocation usage says after «allocate», its name and the allocation
/// def it is typed by, `torque : LogicalToPhysical`; none for another line or one that says neither.
pub fn allocation_label(label: Option<&str>, sysml: Option<&Value>) -> Option<String> {
    let sysml = sysml?;
    if metaclass(sysml) != Some("AllocationUsage") {
        return None;
    }
    let words: Vec<String> = [
        label.map(str::to_string),
        sysml
            .get("type")
            .map(|t| format!(": {}", template(Some(t)))),
    ]
    .into_iter()
    .flatten()
    .filter(|word| !word.is_empty())
    .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

/// `junctionEndFlows`: the flows a junction carries as drawn on its line to the end named `end`:
/// one from that end reversed (`isReversed`), one to it as it is, without their ends and text.
pub fn junction_end_flows(junction: Option<&Value>, end: Option<&str>) -> Vec<Value> {
    let (Some(junction), Some(end)) = (junction, end) else {
        return Vec::new();
    };
    if !is_junction(metaclass(junction)) {
        return Vec::new();
    }
    let flows = junction
        .get("flows")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    flows
        .iter()
        .filter_map(|flow| {
            let fields = flow.as_object()?;
            let is = |key: &str| fields.get(key).and_then(Value::as_str) == Some(end);
            let (from, to) = (is("from"), is("to"));
            if !from && !to {
                return None;
            }
            let mut rest: Map<String, Value> = fields
                .iter()
                .filter(|(key, _)| !matches!(key.as_str(), "from" | "to" | "text"))
                .map(|(key, value)| (key.clone(), value.clone()))
                .collect();
            if from {
                rest.insert("isReversed".into(), Value::Bool(true));
            }
            Some(Value::Object(rest))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn says_uml_keywords() {
        assert_eq!(
            uml_line_keyword(Some(
                &json!({"metaclass": "Extend", "extensionPoint": "Discount"})
            )),
            Some("«extend» (Discount)".into())
        );
        assert_eq!(
            uml_line_keyword(Some(
                &json!({"metaclass": "PackageImport", "visibility": "private"})
            )),
            Some("«access»".into())
        );
        assert_eq!(
            uml_line_keyword(Some(&json!({"metaclass": "Association"}))),
            None
        );
    }

    #[test]
    fn says_interconnection_labels() {
        let line = json!({"metaclass": "InterfaceUsage", "type": "FuelLine", "item": "Fuel", "flows": [{"kind": "flow", "item": "Fuel"}]});
        assert_eq!(
            interconnection_label(Some("hose"), Some(&line)),
            Some("«interface» hose : FuelLine of Fuel; flow of Fuel".into())
        );
        let end = json!({"metaclass": JUNCTION_END, "multiplicity": "1"});
        assert_eq!(
            interconnection_label(Some("s"), Some(&end)),
            Some("[1] s".into())
        );
        assert_eq!(
            interconnection_label(Some(""), Some(&json!({"metaclass": JUNCTION_END}))),
            None
        );
    }
}
