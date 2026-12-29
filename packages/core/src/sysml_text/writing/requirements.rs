//! Requirements and allocations written as SysML v2 text (`exportRequirements.ts`, `exportAllocation.ts`; SysML
//! 5/10, 8/10): a box's subject, constraints, stakeholders, concerns and frames as its members; satisfy, verify,
//! require, derivation, refinement and allocate as statements in the innermost box that holds both ends.

use serde_json::Value;

use super::words::{Lines, list, member, spaced, text};
use super::{Line, Owner, Writer};
use crate::sysml::sysml_name;
use crate::sysml_data::is_usage;

/// The rows written before the attributes, and those after them.
pub(super) const FIRST: &[&str] = &["subject", "stakeholders"];
pub(super) const ROWS: &[&str] = &["require", "assume", "concerns", "frames"];
/// Those of a case are its objective's.
const OBJECTIVE: [&str; 3] = ["stakeholders", "concerns", "frames"];

/// `isSysmlCase`.
pub(super) fn is_case(metaclass: Option<&str>) -> bool {
    let kind = metaclass.and_then(|m| {
        m.strip_suffix("Definition")
            .or_else(|| m.strip_suffix("Usage"))
    });
    matches!(kind, Some("UseCase" | "AnalysisCase" | "VerificationCase"))
}

/// `partTexts`: the members a part of a requirement's rows writes; a row that says more as it was written.
pub(super) fn part(sysml: Option<&Value>, part: &str) -> Vec<String> {
    let typed = |row: &Value| text(Some(row), "type").map_or(String::new(), |t| format!(" : {t}"));
    let name = |row: &Value| sysml_name(text(Some(row), "name").unwrap_or_default());
    if part == "subject" {
        let subject = sysml.and_then(|sysml| sysml.get("subject"));
        let said = subject.map(|row| format!("subject {}{};", name(row), typed(row)));
        return said.into_iter().collect();
    }
    let row = |row: &Value| {
        let said = Some(row);
        if let Some(written) = text(said, "written") {
            return written.to_string();
        }
        match part {
            "require" | "assume" => {
                let head = spaced(&[
                    Some(format!("{part} constraint")),
                    text(said, "name").map(sysml_name),
                    text(said, "type").map(|typed| format!(": {typed}")),
                ]);
                match text(said, "expression") {
                    None => format!("{head};"),
                    Some(expression) => format!("{head} {{ {expression} }}"),
                }
            }
            "frames" => format!("frame {};", row.as_str().unwrap_or_default()),
            _ => {
                let many = text(said, "multiplicity").map_or(String::new(), |m| format!("[{m}]"));
                let keyword = part.strip_suffix('s').unwrap_or(part);
                format!("{keyword} {}{}{many};", name(row), typed(row))
            }
        }
    };
    list(sysml, part).iter().map(row).collect()
}

/// `requirementMembers`: the rows a box writes as its own members.
pub(super) fn rows(sysml: Option<&Value>, parts: &[&str]) -> Vec<Lines> {
    let rows = own_parts(sysml, parts).into_iter();
    let rows = rows.flat_map(|each| part(sysml, each));
    rows.map(|row| member(&row)).collect()
}

/// `ownParts`: the parts a box writes as its own members: some of a case's are its objective's.
pub(super) fn own_parts<'p>(sysml: Option<&Value>, parts: &[&'p str]) -> Vec<&'p str> {
    let is_case = is_case(text(sysml, "metaclass"));
    let parts = parts.iter().copied();
    parts
        .filter(|part| !is_case || !OBJECTIVE.contains(part))
        .collect()
}

impl<'d> Writer<'d> {
    /// `isVerificationCase`: a verify from one is its objective's.
    pub(super) fn is_verification(&self, at: usize) -> bool {
        let metaclass = self.names.metaclass(at);
        matches!(
            metaclass,
            Some("VerificationCaseDefinition" | "VerificationCaseUsage")
        )
    }

    /// `featureIn`: a feature as a statement names it where SysML wants an accessible one: through the usages it is
    /// nested in with dots (`vehicle.engine`), the rest as a qualified name.
    pub(super) fn feature_in(&self, owner: Owner, target: usize) -> String {
        let names = &self.names;
        let is_feature = |at: usize| names.sysml(at).is_none() || is_usage(names.metaclass(at));
        let (mut first, mut rest) = (target, Vec::new());
        while let Some(parent) = names.parent(first) {
            if !is_feature(parent) || names.outward(owner).any(|at| at == parent) {
                break;
            }
            rest.push(sysml_name(names.name(first)));
            first = parent;
        }
        rest.push(self.name_in(owner, first));
        rest.reverse();
        rest.join(".")
    }

    /// `statements`: the lines of requirements that stand in an owner, a derivation's ends with one original in one
    /// statement, the verifies of a box in one objective.
    pub(super) fn requirements<'l>(
        &'l self,
        owner: Owner,
        lines: impl Iterator<Item = &'l Line<'d>>,
    ) -> Vec<String>
    where
        'd: 'l,
    {
        /// A statement written once for all of its lines.
        enum Said {
            Alone(String),
            Verified,
            Derived(usize),
        }
        let feature = |at: usize| self.feature_in(owner, at);
        let mut said: Vec<Said> = Vec::new();
        let (mut verified, mut derived) = (Vec::new(), Vec::<(usize, Vec<usize>)>::new());
        for line in lines {
            let alone = match line.metaclass().unwrap_or_default() {
                "Satisfy" => format!("satisfy {} by {};", feature(line.to), feature(line.from)),
                "Verify" => {
                    if verified.is_empty() {
                        said.push(Said::Verified);
                    }
                    verified.push(format!("        verify {};", feature(line.to)));
                    continue;
                }
                "Refinement" => {
                    let label = line.label().map(|label| format!("{} ", sysml_name(label)));
                    let [from, to] = [line.from, line.to].map(|end| self.name_in(owner, end));
                    let label = label.unwrap_or_default();
                    format!("#ModelingMetadata::refinement dependency {label}from {from} to {to};")
                }
                "Derivation" => {
                    match derived
                        .iter_mut()
                        .find(|(original, _)| *original == line.to)
                    {
                        Some((_, from)) => from.push(line.from),
                        None => {
                            derived.push((line.to, vec![line.from]));
                            said.push(Said::Derived(derived.len() - 1));
                        }
                    }
                    continue;
                }
                metaclass => {
                    let keyword = if metaclass == "Assume" {
                        "assume"
                    } else {
                        "require"
                    };
                    let many = line.text("multiplicity").map(|many| format!(" [{many}]"));
                    format!(
                        "{keyword} {}{};",
                        feature(line.to),
                        many.unwrap_or_default()
                    )
                }
            };
            said.push(Said::Alone(alone));
        }
        let written = said.into_iter().map(|said| match said {
            Said::Alone(text) => text,
            Said::Verified => format!(
                "verification {{\n    objective {{\n{}\n    }}\n}}",
                verified.join("\n")
            ),
            Said::Derived(at) => {
                let (original, from) = &derived[at];
                let end = |role: &str, at: usize| {
                    format!(
                        "    end #RequirementDerivation::{role} ::> {};",
                        feature(at)
                    )
                };
                let mut lines = vec!["#RequirementDerivation::derivation connection {".to_string()];
                lines.push(end("original", *original));
                lines.extend(from.iter().map(|from| end("derive", *from)));
                lines.push("}".into());
                lines.join("\n")
            }
        });
        written.collect()
    }

    /// `statementText` of exportAllocation.ts: `allocate a to b;`, or an allocation def with its two ends.
    pub(super) fn allocation(&self, line: &Line, owner: Owner) -> String {
        if line.metaclass() == Some("AllocationDefinition") {
            // An end of no name, as SysML writes one: it redefines `source` or `target` by its place.
            let end = |key: &str, at: usize| {
                let name = line.text(key).map(|name| format!("{} ", sysml_name(name)));
                format!(
                    "    end {}: {};",
                    name.unwrap_or_default(),
                    self.name_in(owner, at)
                )
            };
            let [source, target] = [end("sourceEnd", line.from), end("targetEnd", line.to)];
            let name = sysml_name(line.label().unwrap_or("Allocation"));
            return format!("allocation def {name} {{\n{source}\n{target}\n}}");
        }
        let end = |key: &str, at: usize| {
            let chain = line.text(key).map(str::to_string);
            chain.unwrap_or_else(|| self.feature_in(owner, at))
        };
        let [source, target] = [end("sourceChain", line.from), end("targetChain", line.to)];
        let declared = spaced(&[
            line.label().map(sysml_name),
            line.text("type").map(|typed| format!(": {typed}")),
        ]);
        let declared = match declared.as_str() {
            "" => declared,
            _ => format!("allocation {declared} "),
        };
        format!("{declared}allocate {source} to {target};")
    }
}
