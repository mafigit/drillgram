// The names of SysML v2's standard library (SysML 9/10), as the hints know it: by the names of its
// packages alone, read off the Release repository's `sysml.library` folders (one package per file,
// named as the file). None of the library's files is in this repository, and nothing in them is
// checked: a name of the library gets a quiet hint that says so, never "not found"
// (docs/agents/sysml.md). Based on OMG SysML 2.0; the library is EPL-2.0 (licences.md).

/** The packages of the standard library: kernel, systems and domain libraries. */
export const SYSML_LIBRARY_PACKAGES: readonly string[] = [
  // Kernel semantic library.
  'Base', 'Clocks', 'ControlPerformances', 'FeatureReferencingPerformances', 'KerML', 'Links', 'Metaobjects', 'Objects', 'Observation',
  'Occurrences', 'Performances', 'SpatialFrames', 'StatePerformances', 'Transfers', 'TransitionPerformances', 'Triggers',
  // Kernel data type library.
  'Collections', 'ScalarValues', 'VectorValues',
  // Kernel function library.
  'BaseFunctions', 'BooleanFunctions', 'CollectionFunctions', 'ComplexFunctions', 'ControlFunctions', 'DataFunctions', 'IntegerFunctions',
  'NaturalFunctions', 'NumericalFunctions', 'OccurrenceFunctions', 'RationalFunctions', 'RealFunctions', 'ScalarFunctions', 'SequenceFunctions',
  'StringFunctions', 'TrigFunctions', 'VectorFunctions',
  // Systems library.
  'Actions', 'Allocations', 'AnalysisCases', 'Attributes', 'Calculations', 'Cases', 'Connections', 'Constraints', 'Flows', 'Interfaces',
  'Items', 'Metadata', 'Parts', 'Ports', 'Requirements', 'StandardViewDefinitions', 'States', 'SysML', 'UseCases', 'VerificationCases', 'Views',
  // Domain libraries: analysis, cause and effect, geometry, metadata, quantities and units, requirement derivation.
  'AnalysisTooling', 'SampledFunctions', 'StateSpaceRepresentation', 'TradeStudies',
  'CausationConnections', 'CauseAndEffect',
  'ShapeItems', 'SpatialItems',
  'ImageMetadata', 'ModelingMetadata', 'ParametersOfInterestMetadata', 'RiskMetadata',
  'ISQ', 'ISQAcoustics', 'ISQAtomicNuclear', 'ISQBase', 'ISQCharacteristicNumbers', 'ISQChemistryMolecular', 'ISQCondensedMatter',
  'ISQElectromagnetism', 'ISQInformation', 'ISQLight', 'ISQMechanics', 'ISQSpaceTime', 'ISQThermodynamics', 'MeasurementRefCalculations',
  'MeasurementReferences', 'Quantities', 'QuantityCalculations', 'SI', 'SIPrefixes', 'TensorCalculations', 'Time', 'USCustomaryUnits',
  'VectorCalculations',
  'DerivationConnections', 'RequirementDerivation',
]

/**
 * The data types of `ScalarValues`, which a model names without the package (`mass : Real`): a box
 * has no `import` to say where they come from, so these few are taken as the library's.
 */
export const SYSML_SCALAR_VALUES: readonly string[] = ['ScalarValue', 'Boolean', 'String', 'NumericalValue', 'Number', 'Complex', 'Real', 'Rational', 'Integer', 'Natural', 'Positive']

const PACKAGES = new Set(SYSML_LIBRARY_PACKAGES)
const SCALARS = new Set(SYSML_SCALAR_VALUES)

/**
 * The package of the standard library a name comes from, its segments unquoted (`ISQ::MassValue`:
 * ISQ; `Real`: ScalarValues); none for a name of no package of it.
 */
export function libraryPackageOf(segments: readonly string[]): string | undefined {
  const [first] = segments
  if (first === undefined) return undefined
  if (PACKAGES.has(first)) return first
  return segments.length === 1 && SCALARS.has(first) ? 'ScalarValues' : undefined
}
