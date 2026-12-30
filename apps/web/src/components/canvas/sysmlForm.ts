import { SYSML_BEHAVIOUR_SHAPE, SYSML_CONNECTION_METACLASSES, isInterconnectionJunction, isSysmlDefinition, isSysmlUsage, parseSysmlConstraint, parseSysmlFeature, printSysmlConstraint, printSysmlFeature, printSysmlFrame, printSysmlRequirementRow, sysmlElementHas, sysmlSign, tidySysmlElement } from '@drillgram/model'
import type { BoxShape, ElementKind, SysmlConnectionMetaclass, SysmlConstraint, SysmlDirection, SysmlElement, SysmlFeature, SysmlMetaclass, SysmlStakeholderRow, UmlElement } from '@drillgram/model'
import { drawnAsClassifier } from './umlForm'
import { INTERCONNECTION_ABOUT, INTERCONNECTION_LABEL, INTERCONNECTION_RELATIONSHIP_LABEL, JUNCTION_ABOUT, JUNCTION_LABEL } from './sysmlInterconnection'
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
  /** A requirement's stakeholders and concerns, a row each as SysML writes them (`se : Engineer`), and the concerns it frames by name. */
  stakeholders: string[]
  concerns: string[]
  frames: string[]
  /** Behaviour (SysML 6/10): an action's parameters, a row each (`in fuel : Fuel`). */
  parameters: string[]
  /** An item's or attribute's: a parameter of the action it stands in, drawn as a pin on its border (#103). */
  isParameter: boolean
  isParallel: boolean
  /** A state's entry, do and exit actions, as written after the keyword. */
  entry: string
  do: string
  exit: string
  /** What a send sends or an accept accepts, the port it goes through, whom a send sends to. */
  payload: string
  via: string
  receiver: string
  /** The action a perform performs, as written after `perform`: `steer`. */
  performs: string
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
  ...INTERCONNECTION_LABEL,
  ...JUNCTION_LABEL,
  ...REQUIREMENT_LABEL,
  // Behaviour (SysML 6/10).
  ActionDefinition: 'Action def',
  ActionUsage: 'Action',
  PerformActionUsage: 'Perform action',
  SendActionUsage: 'Send action',
  AcceptActionUsage: 'Accept action',
  StateDefinition: 'State def',
  StateUsage: 'State',
  StartNode: 'Start',
  DoneNode: 'Done',
  ForkNode: 'Fork',
  JoinNode: 'Join',
  DecisionNode: 'Decide',
  MergeNode: 'Merge',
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
  ...INTERCONNECTION_ABOUT,
  ...JUNCTION_ABOUT,
  ...REQUIREMENT_ABOUT,
  ActionDefinition: 'A kind of action: opens onto its action flow; its parameters are pins on its border',
  ActionUsage: 'A step of a flow, typed by an action def: rounded, «action»',
  PerformActionUsage: 'An action its owner performs, done elsewhere',
  SendActionUsage: 'Sends something to somebody: send Signal() to x',
  AcceptActionUsage: 'Waits for something to come: accept sig : Signal',
  StateDefinition: 'A kind of state machine: opens onto its states and transitions',
  StateUsage: 'A state it can be in: its entry, do and exit actions',
  StartNode: 'A filled circle: where the flow, or the state machine, starts',
  DoneNode: "A bull's eye: where the action is done",
  ForkNode: 'A bar: the flow splits into steps side by side',
  JoinNode: 'A bar: the steps side by side come together',
  DecisionNode: 'A diamond: the guards on its way out pick one',
  MergeNode: 'A diamond: ways come together again',
  ...CASE_ABOUT,
}

/** The metaclasses the library "SysML" offers, in its order, and the form too. */
export const SYSML_LIBRARY_METACLASSES = [
  'PartDefinition', 'PartUsage', 'PortDefinition', 'PortUsage', 'AttributeDefinition', 'ItemDefinition', 'ItemUsage', 'Package',
  // SysML 4/10: the interconnection view's definitions.
  'ConnectionDefinition', 'InterfaceDefinition', 'FlowDefinition',
  ...REQUIREMENT_LIBRARY,
  // SysML 7/10: cases, actors and occurrences.
  ...CASE_LIBRARY,
] as const satisfies readonly SysmlMetaclass[]

/**
 * The pins the library "SysML action" offers after its metaclasses (#103): a parameter of the action
 * the view is inside, an item usage, in or out, on the side SysML draws it.
 */
export const SYSML_ACTION_PINS = [
  { direction: 'in', label: 'In pin', about: 'A parameter coming into the action this view is inside: a pin on the left of its frame' },
  { direction: 'out', label: 'Out pin', about: 'A parameter going out of the action this view is inside: a pin on the right of its frame' },
] as const

/** The library "SysML action" (SysML 6/10): an action flow's actions and control nodes. */
export const SYSML_ACTION_METACLASSES = [
  'ActionDefinition', 'ActionUsage', 'PerformActionUsage', 'SendActionUsage', 'AcceptActionUsage', 'StartNode', 'DoneNode', 'ForkNode', 'JoinNode', 'DecisionNode', 'MergeNode',
] as const satisfies readonly SysmlMetaclass[]

/** The library "SysML state" (SysML 6/10): a state machine's states and its start. */
export const SYSML_STATE_METACLASSES = ['StateDefinition', 'StateUsage', 'StartNode'] as const satisfies readonly SysmlMetaclass[]

/** What the form of a box offers to make it in SysML: the libraries', then an attribute usage, which the form alone offers. */
export const SYSML_FORM_METACLASSES: readonly SysmlMetaclass[] = [...new Set<SysmlMetaclass>([...SYSML_LIBRARY_METACLASSES, 'AttributeUsage', ...SYSML_ACTION_METACLASSES, ...SYSML_STATE_METACLASSES])]

/**
 * `SYSML_FORM_METACLASSES` in groups, as the form's "SysML kind" offers them (J176): 43 in one list
 * under "Style" were a long way to a part (the critique of 2026-12-14). Each once, all of them.
 */
export const SYSML_FORM_GROUPS: readonly { label: string; metaclasses: readonly SysmlMetaclass[] }[] = [
  { label: 'Structure', metaclasses: ['PartDefinition', 'PartUsage', 'PortDefinition', 'PortUsage', 'AttributeDefinition', 'AttributeUsage', 'ItemDefinition', 'ItemUsage', 'Package'] },
  { label: 'Interconnection', metaclasses: ['ConnectionDefinition', 'InterfaceDefinition', 'FlowDefinition'] },
  { label: 'Requirements', metaclasses: REQUIREMENT_LIBRARY },
  { label: 'Cases and occurrences', metaclasses: CASE_LIBRARY },
  { label: 'Behaviour', metaclasses: [...new Set<SysmlMetaclass>([...SYSML_ACTION_METACLASSES, ...SYSML_STATE_METACLASSES])] },
]

/**
 * The groups the form of a box offers that was `was` when it opened. A connection of three ends or more
 * (`INTERCONNECTION_JUNCTIONS`) comes from an import or an agent and no library offers it: its own form
 * names it, and lets it be picked again, no other box's does.
 */
export function sysmlFormGroups(was: SysmlMetaclass | ''): typeof SYSML_FORM_GROUPS {
  if (!isInterconnectionJunction(was)) return SYSML_FORM_GROUPS
  return SYSML_FORM_GROUPS.map((group) => (group.label === 'Interconnection' ? { ...group, metaclasses: [...group.metaclasses, was] } : group))
}

/** The names the form of a line gives each SysML relationship. */
export const SYSML_RELATIONSHIP_LABEL: Record<SysmlConnectionMetaclass, string> = {
  Specialization: 'Specialization',
  FeatureTyping: 'Feature typing',
  Subsetting: 'Subsetting',
  Redefinition: 'Redefinition',
  Dependency: 'Dependency',
  FeatureMembership: 'Composite membership',
  ...INTERCONNECTION_RELATIONSHIP_LABEL,
  ...REQUIREMENT_RELATIONSHIP_LABEL,
  Succession: 'Succession',
  Transition: 'Transition',
  ...CASE_RELATIONSHIP_LABEL,
  AllocationUsage: 'Allocation',
  AllocationDefinition: 'Allocation def',
}

export const SYSML_RELATIONSHIP_KINDS = SYSML_CONNECTION_METACLASSES

export function emptySysmlForm(metaclass: SysmlMetaclass | '' = ''): SysmlForm {
  return { metaclass, isAbstract: false, shortName: '', type: '', multiplicity: '', direction: '', doc: '', attributes: [], ports: [], subject: '', require: [], assume: [], expression: '', stakeholders: [], concerns: [], frames: [], parameters: [], isParameter: false, isParallel: false, entry: '', do: '', exit: '', payload: '', via: '', receiver: '', performs: '', objective: '' }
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
    isParameter: sysml.isParameter === true,
    stakeholders: (sysml.stakeholders ?? []).map(formRow),
    concerns: (sysml.concerns ?? []).map(formRow),
    frames: (sysml.frames ?? []).map(printSysmlFrame),
    parameters: (sysml.parameters ?? []).map((feature) => printSysmlFeature(feature)),
    isParallel: sysml.isParallel === true,
    entry: sysml.entry ?? '',
    do: sysml.do ?? '',
    exit: sysml.exit ?? '',
    payload: sysml.payload ?? '',
    via: sysml.via ?? '',
    receiver: sysml.receiver ?? '',
    performs: sysml.performs ?? '',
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
      // A row that says more (#103) is kept as written while it is as it was.
      require: constraintRows(form.require, before?.require),
      assume: constraintRows(form.assume, before?.assume),
      expression: form.expression,
      // A stakeholder or a concern is a name, a type and a multiplicity, as SysML writes them in a
      // requirement; a row as it was keeps what it was, one that says more its member as written.
      stakeholders: requirementRows(form.stakeholders, before?.stakeholders),
      concerns: requirementRows(form.concerns, before?.concerns),
      frames: form.frames.map((row) => (before?.frames ?? []).find((frame) => typeof frame !== 'string' && printSysmlFrame(frame) === row.trim()) ?? row),
      parameters: rows(form.parameters, kept(before?.parameters)),
      isParameter: form.isParameter,
      isParallel: form.isParallel,
      entry: form.entry,
      do: form.do,
      exit: form.exit,
      payload: form.payload,
      via: form.via,
      receiver: form.receiver,
      performs: form.performs,
      objective: form.objective,
      // No field shows the flows of a connection of three ends: they stay while it is one.
      ...(before?.metaclass === form.metaclass && { flows: before.flows }),
    }) ?? null
  )
}

/** Require or assume constraints as the form's rows say them: a row as it was keeps the constraint it was made from, else what it reads as. */
function constraintRows(lines: string[], before: readonly SysmlConstraint[] | undefined): (SysmlConstraint | undefined)[] {
  const was = new Map((before ?? []).map((row) => [printSysmlConstraint(row), row]))
  return lines.map((line) => was.get(line.trim()) ?? parseSysmlConstraint(line))
}

/** A stakeholder's or a concern's row: its name, type and multiplicity. */
const asRow = ({ name, type, multiplicity }: SysmlFeature): SysmlFeature => ({ name, ...(type !== undefined && { type }), ...(multiplicity !== undefined && { multiplicity }) })

/** A stakeholder's or a concern's row in the form: as SysML writes the feature, one that says more as its card says it. */
const formRow = (row: SysmlStakeholderRow) => (row.written === undefined ? printSysmlFeature(row) : printSysmlRequirementRow(row))

/** Stakeholders or concerns as the form's rows say them: a row as it was keeps the row it was made from, else its name, type and multiplicity. */
function requirementRows(lines: string[], before: readonly SysmlStakeholderRow[] | undefined): SysmlStakeholderRow[] {
  const was = new Map((before ?? []).map((row) => [formRow(row), row]))
  return lines.map((line) => line.trim()).filter((line) => line !== '').map((line) => was.get(line) ?? asRow(parseSysmlFeature(line) ?? { name: line }))
}

/** Whether a form's metaclass offers this part (`SYSML_ELEMENT_PARTS`). */
export const sysmlFormHas = sysmlElementHas

/**
 * Whether a card is drawn the SysML way, with its keyword and compartments: a box with `sysml`
 * data and no outline of its own (a package is its folder), unless it is drawn as a UML
 * classifier, which came first.
 */
export function drawnAsSysml(card: { kind: ElementKind; shape?: BoxShape | ''; uml?: UmlElement; sysml?: SysmlElement }): boolean {
  // A control node (SysML 6/10) is its sign alone, as UML's are; so is a junction (SysML 4/10), a diamond.
  if (!card.sysml || card.shape || sysmlSign(card.sysml.metaclass) !== undefined) return false
  return !drawnAsClassifier(card)
}

/**
 * Whether a card is drawn in the outline SysML gives its metaclass, with its keyword and title in
 * it (SysML 6/10): a send pointed at its right, an accept with a notch at its left, as UML draws
 * them. Another outline, a package's folder, or none: no.
 */
export function drawnInSysmlOutline(card: { shape?: BoxShape | ''; uml?: UmlElement; sysml?: SysmlElement }): boolean {
  if (!card.sysml || card.uml || !card.shape) return false
  return (SYSML_BEHAVIOUR_SHAPE as Partial<Record<string, BoxShape>>)[card.sysml.metaclass] === card.shape
}

/** How a card's corners say what it is: a definition square, a usage rounded; none for what is neither. */
export function sysmlCorners(sysml: SysmlElement | undefined): 'definition' | 'usage' | undefined {
  if (isSysmlDefinition(sysml?.metaclass)) return 'definition'
  if (isSysmlUsage(sysml?.metaclass)) return 'usage'
  return undefined
}

/** The keyword over a card's name: «part def», «abstract part»; the text formats write it too (`sysml/plain.ts`). */
export { sysmlKeywordOf } from '@drillgram/model'


