import { SYSML_CONNECTION_METACLASSES, isSysmlDefinition, isSysmlUsage, parseSysmlConstraint, parseSysmlFeature, printSysmlConstraint, printSysmlFeature, sysmlElementHas, tidySysmlElement } from '@drillgram/model'
import type { BoxShape, ElementKind, SysmlConnectionMetaclass, SysmlDirection, SysmlElement, SysmlFeature, SysmlMetaclass, UmlElement } from '@drillgram/model'
import { drawnAsClassifier } from './umlForm'
import { REQUIREMENT_ABOUT, REQUIREMENT_LABEL, REQUIREMENT_LIBRARY, REQUIREMENT_RELATIONSHIP_LABEL } from './sysmlRequirements'
import { CASE_ABOUT, CASE_LABEL, CASE_LIBRARY, CASE_RELATIONSHIP_LABEL } from './sysmlCases'

// What a box is in SysML v2 as its form holds it (AddObjectForm.vue, SysML 1/10): every feature of
// its compartments a line of text as SysML writes it, a row each, as UML's attributes are (J89).

export interface SysmlForm {
  /** `''`: the box is nothing in SysML. */
  metaclass: SysmlMetaclass | ''
  isAbstract: boolean
  /** Its short name, without `<` `>`. */
  shortName: string
  /** A usage's type as typed, a port's conjugated one with its `~`: `~FuelPort`. */
  type: string
  multiplicity: string
  direction: SysmlDirection | ''
  doc: string
  /** The compartments, a row each: `mass : Real`. */
  attributes: string[]
  ports: string[]
  /** A requirement's subject as typed: `v : Vehicle` (SysML 5/10). */
  subject: string
  /** A requirement's constraints, a row each: `{ v.mass <= 2000 }`, `fuelled : Fuelled`. */
  require: string[]
  assume: string[]
  /** A constraint's expression: `mass <= 2000`. */
  expression: string
  /** A case's objective, its doc (SysML 7/10). */
  objective: string
}

/** The names the library and the form give each metaclass, as SysML's keywords say them. */
export const SYSML_LABEL: Record<SysmlMetaclass, string> = {
  PartDefinition: 'Part def',
  PartUsage: 'Part',
  PortDefinition: 'Port def',
  PortUsage: 'Port',
  AttributeDefinition: 'Attribute def',
  AttributeUsage: 'Attribute',
  ItemDefinition: 'Item def',
  ItemUsage: 'Item',
  Package: 'Package',
  ...REQUIREMENT_LABEL,
  ...CASE_LABEL,
}

/** What each shape of the library "SysML" is for, in one line. */
export const SYSML_ABOUT: Record<SysmlMetaclass, string> = {
  PartDefinition: 'A kind of thing a system is built of: square corners, its attributes and ports',
  PartUsage: 'A part of its owner, typed by a part def: rounded corners, engine : Engine',
  PortDefinition: 'What can pass in and out at a port',
  PortUsage: 'A point of its owner where things pass in or out: a small square on its border',
  AttributeDefinition: 'A kind of value: a mass, a speed',
  AttributeUsage: 'A value of its owner, typed by an attribute def',
  ItemDefinition: 'A kind of thing that flows or is stored: fuel, a signal',
  ItemUsage: 'An item of its owner, typed by an item def',
  Package: 'A folder of definitions and usages',
  ...REQUIREMENT_ABOUT,
  ...CASE_ABOUT,
}

/** The metaclasses the library "SysML" offers, in its order, and the form too. */
export const SYSML_LIBRARY_METACLASSES = ['PartDefinition', 'PartUsage', 'PortDefinition', 'PortUsage', 'AttributeDefinition', 'ItemDefinition', 'ItemUsage', 'Package', ...REQUIREMENT_LIBRARY, ...CASE_LIBRARY] as const satisfies readonly SysmlMetaclass[]

/** What the form of a box offers to make it in SysML: the library's, then an attribute usage, which the form alone offers. */
export const SYSML_FORM_METACLASSES: readonly SysmlMetaclass[] = [...SYSML_LIBRARY_METACLASSES, 'AttributeUsage']

/** The names the form of a line gives each SysML relationship. */
export const SYSML_RELATIONSHIP_LABEL: Record<SysmlConnectionMetaclass, string> = {
  Specialization: 'Specialization',
  FeatureTyping: 'Feature typing',
  Subsetting: 'Subsetting',
  Redefinition: 'Redefinition',
  Dependency: 'Dependency',
  FeatureMembership: 'Composite membership',
  ...REQUIREMENT_RELATIONSHIP_LABEL,
  ...CASE_RELATIONSHIP_LABEL,
}

export const SYSML_RELATIONSHIP_KINDS = SYSML_CONNECTION_METACLASSES

export function emptySysmlForm(metaclass: SysmlMetaclass | '' = ''): SysmlForm {
  return { metaclass, isAbstract: false, shortName: '', type: '', multiplicity: '', direction: '', doc: '', attributes: [], ports: [], subject: '', require: [], assume: [], expression: '', objective: '' }
}

/** The form of what a box is in SysML; an empty one for a box that is nothing in SysML. */
export function sysmlFormOf(sysml: SysmlElement | undefined): SysmlForm {
  if (!sysml) return emptySysmlForm()
  return {
    metaclass: sysml.metaclass,
    isAbstract: sysml.isAbstract === true,
    shortName: sysml.shortName ?? '',
    type: sysml.type === undefined ? '' : `${sysml.isConjugated ? '~' : ''}${sysml.type}`,
    multiplicity: sysml.multiplicity ?? '',
    direction: sysml.direction ?? '',
    doc: sysml.doc ?? '',
    attributes: (sysml.attributes ?? []).map((feature) => printSysmlFeature(feature)),
    ports: (sysml.ports ?? []).map((feature) => printSysmlFeature(feature)),
    subject: sysml.subject === undefined ? '' : printSysmlFeature(sysml.subject),
    require: (sysml.require ?? []).map(printSysmlConstraint),
    assume: (sysml.assume ?? []).map(printSysmlConstraint),
    expression: sysml.expression ?? '',
    objective: sysml.objective ?? '',
  }
}

/**
 * What a form says a box is in SysML: `null` for nothing. A row that is as it was keeps the feature
 * it was made from (`before`); one that reads as no feature is kept as its name, what was typed.
 * Each metaclass keeps its own parts (`tidySysmlElement`).
 */
export function sysmlOfForm(form: SysmlForm, before?: SysmlElement): SysmlElement | null {
  if (form.metaclass === '') return null
  const kept = (features: readonly SysmlFeature[] | undefined) => new Map((features ?? []).map((feature) => [printSysmlFeature(feature), feature]))
  const rows = (lines: string[], was: Map<string, SysmlFeature>) =>
    lines.map((line) => line.trim()).filter((line) => line !== '').map((line) => was.get(line) ?? parseSysmlFeature(line) ?? { name: line })
  return (
    tidySysmlElement({
      metaclass: form.metaclass,
      isAbstract: form.isAbstract,
      shortName: form.shortName,
      type: form.type,
      multiplicity: form.multiplicity,
      direction: form.direction,
      doc: form.doc,
      attributes: rows(form.attributes, kept(before?.attributes)),
      ports: rows(form.ports, kept(before?.ports)),
      subject: form.subject.trim() === '' ? undefined : (parseSysmlFeature(form.subject) ?? { name: form.subject }),
      require: form.require.map((row) => parseSysmlConstraint(row)),
      assume: form.assume.map((row) => parseSysmlConstraint(row)),
      expression: form.expression,
      objective: form.objective,
    }) ?? null
  )
}

/** Whether a form's metaclass offers this part (`SYSML_ELEMENT_PARTS`). */
export const sysmlFormHas = sysmlElementHas

/**
 * Whether a card is drawn the SysML way, with its keyword and compartments: a box with `sysml`
 * data and no outline of its own (a package is its folder), unless it is drawn as a UML
 * classifier, which came first.
 */
export function drawnAsSysml(card: { kind: ElementKind; shape?: BoxShape | ''; uml?: UmlElement; sysml?: SysmlElement }): boolean {
  if (!card.sysml || card.shape) return false
  return !drawnAsClassifier(card)
}

/** How a card's corners say what it is: a definition square, a usage rounded; none for what is neither. */
export function sysmlCorners(sysml: SysmlElement | undefined): 'definition' | 'usage' | undefined {
  if (isSysmlDefinition(sysml?.metaclass)) return 'definition'
  if (isSysmlUsage(sysml?.metaclass)) return 'usage'
  return undefined
}

/** The keyword over a card's name: «part def», «abstract part»; the text formats write it too (`sysml/plain.ts`). */
export { sysmlKeywordOf } from '@drillgram/model'
