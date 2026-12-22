//! The names of SysML v2's standard library (`sysml/library.ts`), as the hints know it: by the
//! names of its packages alone. None of the library's files is here, and nothing in them is
//! checked: a name of the library gets a quiet hint that says so, never "not found".

use super::parts::{Element, texts};
use super::sysml_names::Names;
use crate::inherited::segments_of;
use crate::js;

/// `SYSML_LIBRARY_PACKAGES`: kernel, systems and domain libraries.
const PACKAGES: &[&str] = &[
    "Base",
    "Clocks",
    "ControlPerformances",
    "FeatureReferencingPerformances",
    "KerML",
    "Links",
    "Metaobjects",
    "Objects",
    "Observation",
    "Occurrences",
    "Performances",
    "SpatialFrames",
    "StatePerformances",
    "Transfers",
    "TransitionPerformances",
    "Triggers",
    "Collections",
    "ScalarValues",
    "VectorValues",
    "BaseFunctions",
    "BooleanFunctions",
    "CollectionFunctions",
    "ComplexFunctions",
    "ControlFunctions",
    "DataFunctions",
    "IntegerFunctions",
    "NaturalFunctions",
    "NumericalFunctions",
    "OccurrenceFunctions",
    "RationalFunctions",
    "RealFunctions",
    "ScalarFunctions",
    "SequenceFunctions",
    "StringFunctions",
    "TrigFunctions",
    "VectorFunctions",
    "Actions",
    "Allocations",
    "AnalysisCases",
    "Attributes",
    "Calculations",
    "Cases",
    "Connections",
    "Constraints",
    "Flows",
    "Interfaces",
    "Items",
    "Metadata",
    "Parts",
    "Ports",
    "Requirements",
    "StandardViewDefinitions",
    "States",
    "SysML",
    "UseCases",
    "VerificationCases",
    "Views",
    "AnalysisTooling",
    "SampledFunctions",
    "StateSpaceRepresentation",
    "TradeStudies",
    "CausationConnections",
    "CauseAndEffect",
    "ShapeItems",
    "SpatialItems",
    "ImageMetadata",
    "ModelingMetadata",
    "ParametersOfInterestMetadata",
    "RiskMetadata",
    "ISQ",
    "ISQAcoustics",
    "ISQAtomicNuclear",
    "ISQBase",
    "ISQCharacteristicNumbers",
    "ISQChemistryMolecular",
    "ISQCondensedMatter",
    "ISQElectromagnetism",
    "ISQInformation",
    "ISQLight",
    "ISQMechanics",
    "ISQSpaceTime",
    "ISQThermodynamics",
    "MeasurementRefCalculations",
    "MeasurementReferences",
    "Quantities",
    "QuantityCalculations",
    "SI",
    "SIPrefixes",
    "TensorCalculations",
    "Time",
    "USCustomaryUnits",
    "VectorCalculations",
    "DerivationConnections",
    "RequirementDerivation",
];

/// `SYSML_SCALAR_VALUES`: the data types of `ScalarValues`, which a model names without the package.
const SCALAR_VALUES: &[&str] = &[
    "ScalarValue",
    "Boolean",
    "String",
    "NumericalValue",
    "Number",
    "Complex",
    "Real",
    "Rational",
    "Integer",
    "Natural",
    "Positive",
];

/// `libraryPackageOf`: the package of the standard library a name comes from, its segments unquoted.
pub(super) fn library_package_of(segments: &[String]) -> Option<&'static str> {
    let first = segments.first()?;
    let package = PACKAGES.iter().find(|one| *one == first).copied();
    let scalar = segments.len() == 1 && SCALAR_VALUES.contains(&first.as_str());
    package.or(scalar.then_some("ScalarValues"))
}

/// What an `import` kept as text brings in from the standard library.
struct Import {
    package: &'static str,
    /// The member it names; none for a package imported whole.
    member: Option<String>,
}

/// The rest of a text after a word and the blanks it needs behind it.
fn after<'t>(text: &'t str, word: &str) -> Option<&'t str> {
    let rest = text.strip_prefix(word)?;
    let left = rest.trim_start_matches(js::is_space);
    (left.len() < rest.len()).then_some(left)
}

/// `libraryImportOf`: what a text imports from the library,
/// `/^(?:(?:public|private|protected)\s+)?import\s+(?:all\s+)?([^;[{]+?)\s*[;[{]/`.
fn library_import_of(text: &str) -> Option<Import> {
    let text = js::trim(text);
    let visible = ["public", "private", "protected"];
    let text = visible
        .iter()
        .find_map(|word| after(text, word))
        .unwrap_or(text);
    let rest = after(text, "import")?;
    let said = &rest[..rest.find([';', '[', '{'])?];
    // An `all` with nothing after it is the name itself, which is none of the library's.
    let said = after(said, "all").unwrap_or(said);
    let mut segments = segments_of(said);
    let whole = |segments: &[String]| matches!(segments.last(), Some(s) if s == "*" || s == "**");
    let imports_all = whole(&segments);
    while whole(&segments) {
        segments.pop();
    }
    let package = library_package_of(&segments)?;
    let member = segments.pop().filter(|_| !imports_all);
    Some(Import { package, member })
}

/// `libraryImportsOf`: the packages of the standard library a plain name may come from, by the
/// imports kept as text in a box, its owners going out and at the top of the text it was read from.
/// `None` where the owners run round: the reference goes out through them without end.
pub(super) fn library_imports_of(
    names: &Names,
    object: &Element,
    name: &str,
) -> Option<Vec<&'static str>> {
    let mut said: Vec<&str> = Vec::new();
    let mut outermost = object.object;
    let mut at = Some(object.object);
    let mut steps = 0;
    while let Some(here) = at {
        if steps > names.layer.by_id.len() {
            return None;
        }
        steps += 1;
        if let Some(sysml) = &here.sysml {
            said.extend(texts(sysml, "unmapped"));
        }
        outermost = here;
        at = names.owner(&here.id);
    }
    let origin = outermost.sysml.as_ref().and_then(|s| s.get("origin"));
    if let Some(source) = origin.and_then(|origin| origin.get("source")) {
        let sources = names.layer.ws.sysml_sources.iter().flatten();
        // Two texts of one id: the last, as a map holds them.
        let read = sources.rev().find(|one| one.get("id") == Some(source));
        said.extend(read.into_iter().flat_map(|one| texts(one, "unmapped")));
    }
    let imports: Vec<Import> = said.into_iter().filter_map(library_import_of).collect();
    let mut by_member = imports.iter().filter(|one| one.member.is_some());
    if let Some(one) = by_member.find(|one| one.member.as_deref() == Some(name)) {
        return Some(vec![one.package]);
    }
    let mut packages = Vec::new();
    for one in imports.iter().filter(|one| one.member.is_none()) {
        if !packages.contains(&one.package) {
            packages.push(one.package);
        }
    }
    Some(packages)
}
