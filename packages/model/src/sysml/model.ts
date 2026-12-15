// SysML v2 as a typed layer on the box model, based on OMG SysML 2.0 (issue "SysML 1/10"). SysML v2
// is not built on UML, so this is a layer of its own beside `uml`: a SysML element stays a box or a
// connection, with optional `sysml` data, independent of `kind` and `uml`. Nothing here says where a
// box may stand or what it may be connected to: `validateWorkspace` checks only that the data is
// well formed, and SysML's rules become hints (SysML 9/10). Our own code, written from the
// specification's grammar and notation clauses; nothing of the pilot implementation or the Release
// repository is copied (docs/agents/sysml.md).

import type { BoxShape } from '../diagram/model'
import { INTERCONNECTION_CONNECTION_PARTS, INTERCONNECTION_CONNECTIONS, INTERCONNECTION_DEFINITIONS, INTERCONNECTION_ELEMENT_PARTS, INTERCONNECTION_JUNCTIONS, INTERCONNECTION_KEYWORD, JUNCTION_END, JUNCTION_KEYWORD, JUNCTION_PARTS, interconnectionPartsProblem, junctionFlowsProblem, tidyInterconnectionParts, tidyJunctionFlows } from './interconnection'
import type { SysmlInterconnectionParts, SysmlJunctionParts } from './interconnection'
import { SYSML_BEHAVIOUR_CONNECTIONS, SYSML_BEHAVIOUR_DEFINITIONS, SYSML_BEHAVIOUR_KEYWORD, SYSML_BEHAVIOUR_LINE_PARTS, SYSML_BEHAVIOUR_PARTS, SYSML_BEHAVIOUR_PART_SAID, SYSML_BEHAVIOUR_TEXT_PARTS, SYSML_BEHAVIOUR_SHAPE, SYSML_BEHAVIOUR_USAGES, SYSML_CONTROL_NODES, SYSML_PIN_PARTS, sysmlBehaviourLineProblem, tidySysmlBehaviourLine } from './behaviour'
import type { SysmlBehaviourLineParts, SysmlBehaviourParts } from './behaviour'
import { REQUIREMENT_CONNECTION_METACLASSES, REQUIREMENT_CONNECTION_PARTS, REQUIREMENT_DEFINITIONS, REQUIREMENT_KEYWORD, REQUIREMENT_PARTS, REQUIREMENT_PART_SAID, REQUIREMENT_USAGES, requirementLinePartsProblem, requirementPartsProblem, tidyRequirementLineParts, tidySysmlConstraints, tidySysmlExpression, tidySysmlFrames, tidySysmlRequirementRow } from './requirements'
import type { SysmlStakeholderRow } from './requirements'
import type { SysmlRequirementLineParts, SysmlRequirementParts } from './requirements'
import { ALLOCATION_CONNECTION_PARTS, ALLOCATION_LINES, allocationPartsProblem, isAllocationLine, tidyAllocationParts } from './allocation'
import type { SysmlAllocationParts } from './allocation'
import { CASE_CONNECTION_METACLASSES, CASE_CONNECTION_PARTS, CASE_DEFINITIONS, CASE_KEYWORD, CASE_PARTS, CASE_PART_SAID, CASE_USAGES, casePartsProblem, tidySysmlObjective } from './cases'
import type { SysmlCaseParts } from './cases'
import { OCCURRENCE_DEFINITIONS, OCCURRENCE_KEYWORD, OCCURRENCE_PARTS, OCCURRENCE_USAGES } from './occurrences'

/**
 * The definitions of the general view (SysML 1/10). A later slice adds its own (an action def, a
 * state def) from a file of its own; drawn with square corners.
 */
export const SYSML_DEFINITIONS = ['PartDefinition', 'PortDefinition', 'AttributeDefinition', 'ItemDefinition', ...INTERCONNECTION_DEFINITIONS, ...SYSML_BEHAVIOUR_DEFINITIONS, ...REQUIREMENT_DEFINITIONS, ...CASE_DEFINITIONS, ...OCCURRENCE_DEFINITIONS] as const
export type SysmlDefinition = (typeof SYSML_DEFINITIONS)[number]

/** The usages of the general view, each of a definition above; drawn with rounded corners. */
export const SYSML_USAGES = ['PartUsage', 'PortUsage', 'AttributeUsage', 'ItemUsage', ...INTERCONNECTION_JUNCTIONS, ...SYSML_BEHAVIOUR_USAGES, ...REQUIREMENT_USAGES, ...CASE_USAGES, ...OCCURRENCE_USAGES] as const
export type SysmlUsage = (typeof SYSML_USAGES)[number]

/** What is neither: a package, drawn as a folder; the control nodes of behaviour (SysML 6/10), drawn as their sign. */
export const SYSML_OTHER_ELEMENTS = ['Package', ...SYSML_CONTROL_NODES] as const
export type SysmlOtherElement = (typeof SYSML_OTHER_ELEMENTS)[number]

/**
 * Every metaclass a box can have in SysML, the one list of them. Whether a box is a definition or a
 * usage follows from its metaclass (`isSysmlDefinition`, `isSysmlUsage`).
 */
export const SYSML_METACLASSES = [...SYSML_DEFINITIONS, ...SYSML_USAGES, ...SYSML_OTHER_ELEMENTS] as const
export type SysmlMetaclass = SysmlDefinition | SysmlUsage | SysmlOtherElement

const among = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

export function isSysmlMetaclass(value: unknown): value is SysmlMetaclass {
  return among(SYSML_METACLASSES, value)
}

/** Whether a metaclass is a definition: drawn with square corners, «… def». */
export function isSysmlDefinition(metaclass: unknown): metaclass is SysmlDefinition {
  return among(SYSML_DEFINITIONS, metaclass)
}

/** Whether a metaclass is a usage: drawn with rounded corners, its name `name : Type`. */
export function isSysmlUsage(metaclass: unknown): metaclass is SysmlUsage {
  return among(SYSML_USAGES, metaclass)
}

/** The keyword SysML v2 writes for each metaclass, in the text and in guillemets on the card: «part def». */
export const SYSML_KEYWORD: Readonly<Record<SysmlMetaclass, string>> = {
  PartDefinition: 'part def',
  PortDefinition: 'port def',
  AttributeDefinition: 'attribute def',
  ItemDefinition: 'item def',
  PartUsage: 'part',
  PortUsage: 'port',
  AttributeUsage: 'attribute',
  ItemUsage: 'item',
  Package: 'package',
  ...INTERCONNECTION_KEYWORD,
  ...JUNCTION_KEYWORD,
  ...SYSML_BEHAVIOUR_KEYWORD,
  ...REQUIREMENT_KEYWORD,
  ...CASE_KEYWORD,
  ...OCCURRENCE_KEYWORD,
}

/** The direction of a feature (`FeatureDirectionKind`): in, out, inout. */
export const SYSML_DIRECTIONS = ['in', 'out', 'inout'] as const
export type SysmlDirection = (typeof SYSML_DIRECTIONS)[number]

/**
 * An owned feature listed in a compartment of its owner, as UML lists attributes: an attribute or a
 * port. Written as SysML writes it, `in <m> mass : Real[1]`, a port's conjugated type `~FuelPort`.
 */
export interface SysmlFeature {
  name: string
  /** Its short name, the `<'id'>` before the name, without the brackets and quotes. */
  shortName?: string
  /** The definition it is typed by, as written: `Real`, `ISQ::MassValue`. */
  type?: string
  /** As written, `1`, `0..*`; one that does not parse is kept, and is a hint's to point out. */
  multiplicity?: string
  direction?: SysmlDirection
  /** A port's type conjugated, `~FuelPort`: its directions turned round. `true` only when set. */
  isConjugated?: true
}

/** What a box is in SysML v2: its metaclass, and what the general view shows of it. */
export interface SysmlElement extends SysmlBehaviourParts, SysmlRequirementParts, SysmlCaseParts, SysmlJunctionParts {
  metaclass: SysmlMetaclass
  /** `abstract`: no instance of its own; its name drawn slanted. `true` only when set. */
  isAbstract?: true
  /** Its short name, `<'id'>`, without the brackets and quotes. */
  shortName?: string
  /** Of a usage: the definition it is typed by, as written (`engine : Engine`): a name, not a box. */
  type?: string
  /** Of a usage: how many, as written (`[4]`, `0..*`). */
  multiplicity?: string
  /** Of a usage: in, out or inout. */
  direction?: SysmlDirection
  /** Of a port usage: its type conjugated, `~FuelPort`. `true` only when set. */
  isConjugated?: true
  /** Its documentation, `doc /* … *\/`, as written, over lines if so. */
  doc?: string
  /** Its attributes, listed in the compartment "attributes". */
  attributes?: SysmlFeature[]
  /** Its ports, listed in the compartment "ports"; a port that is a box of its own stands on the border instead. */
  ports?: SysmlFeature[]
  /**
   * Where the box was read from (SysML 2/10): the text it was imported from and the element there.
   * Only an import sets it; an edit of the box's data keeps it (`keptSysmlSource`).
   */
  origin?: SysmlOrigin
  /**
   * What of the element the general view does not draw (SysML 2/10): its members that are no box,
   * row, doc or line (an action, an import, a comment), each as its text, untouched, in order. The
   * text's export (SysML 3/10) puts them back.
   */
  unmapped?: string[]
  /**
   * The id of the member of its owner's definition it stands for (`inherited.ts`): a part or a port
   * a usage has because its definition has it, kept by the model, never written into the text.
   * Absent on a box of its own.
   */
  inherited?: string
}

/** Where an imported box comes from: a text the workspace keeps (`Workspace.sysmlSources`) and the element in it. */
export interface SysmlOrigin {
  /** The id of the text in `Workspace.sysmlSources`. */
  source: string
  /** The element's place in the text: its index among the members of the file, then among its owner's, and so on (`SysmlTextElement.members`). */
  path: number[]
  /** Its qualified name, names unquoted and joined by `::`, when it and every owner around it have a name. */
  qualifiedName?: string
}

/**
 * A SysML v2 text imported (SysML 2/10), as it was read, byte for byte: what the export (SysML 3/10)
 * writes back unchanged when nothing was edited, and edits in place otherwise. The boxes made of it
 * name it by its id (`SysmlElement.origin`).
 */
export interface SysmlSource {
  /** `s1`, `s2`: one of a kind in the workspace. */
  id: string
  /** The text as read. */
  text: string
  /** The view it was imported onto: its top-level boxes stand there. Absent before the import sets it. */
  view?: string
  /** What stands at the top of the file and is no box (an action def, an import), each as its text, in order. */
  unmapped?: string[]
  /**
   * The package the export (SysML 3/10) would write at the end of the text right after the import,
   * where the import placed the boxes, each box named by its element in the text, not by its name
   * (`sysmlDrawingOf(…, true)`); empty when it would write none. While the export would write the
   * same, nothing but names changed: it leaves the text's own end as it was, unless that names a
   * renamed box. An unedited file comes back byte for byte. Absent before the import sets it.
   */
  layout?: string
  /**
   * The other SysML texts of the workspace, where its views' filters find names too (#103): given
   * to the export with the text (`sysmlDiagramOfView`), never kept on the workspace.
   */
  context?: string[]
  /**
   * A folder's files read as one model (J150, `readSysmlFiles`): each by its path, and where it
   * starts in `text`, which is the files one after the other. Absent for a text read alone.
   */
  files?: SysmlSourceFile[]
}

/** One of the files a SysML v2 text was read from (J150): its path in the folder and where it starts in the text. */
export interface SysmlSourceFile {
  name: string
  /** From 0, into `SysmlSource.text`; the next file's start, or the text's end, is where it ends. */
  start: number
}

/** A part of a box's `sysml` data besides its metaclass. */
export type SysmlElementPart = Exclude<keyof SysmlElement, 'metaclass'>

/** What every box keeps of the text it was imported from (SysML 2/10), whatever its metaclass. */
const SOURCE_PARTS = ['origin', 'unmapped'] as const satisfies readonly SysmlElementPart[]
const DEFINITION_PARTS = ['isAbstract', 'shortName', 'doc', 'attributes', 'ports', ...SOURCE_PARTS] as const satisfies readonly SysmlElementPart[]
const USAGE_PARTS = ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes', 'ports', 'inherited', ...SOURCE_PARTS] as const satisfies readonly SysmlElementPart[]

/**
 * The parts of a box's `sysml` data each metaclass has, the one table of them (as UML's
 * `ELEMENT_PARTS`): `tidySysmlElement` keeps these and drops the rest, the form offers them
 * (`sysmlElementHas`), `sysmlElementProblem` says when one stands on a metaclass that has none. A
 * slice adds its metaclasses and their parts here. An attribute holds attributes but no ports; a
 * package only its short name and doc.
 */
export const SYSML_ELEMENT_PARTS: Readonly<Record<SysmlMetaclass, readonly SysmlElementPart[]>> = {
  PartDefinition: DEFINITION_PARTS,
  PortDefinition: DEFINITION_PARTS,
  AttributeDefinition: ['isAbstract', 'shortName', 'doc', 'attributes', ...SOURCE_PARTS],
  ItemDefinition: ['isAbstract', 'shortName', 'doc', 'attributes', ...SOURCE_PARTS],
  PartUsage: USAGE_PARTS,
  PortUsage: [...USAGE_PARTS, 'isConjugated'],
  AttributeUsage: ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes', ...SYSML_PIN_PARTS, ...SOURCE_PARTS],
  ItemUsage: ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes', ...SYSML_PIN_PARTS, ...SOURCE_PARTS],
  Package: ['shortName', 'doc', ...SOURCE_PARTS],
  ...INTERCONNECTION_ELEMENT_PARTS,
  ...JUNCTION_PARTS,
  ...SYSML_BEHAVIOUR_PARTS,
  ...REQUIREMENT_PARTS,
  ...CASE_PARTS,
  ...OCCURRENCE_PARTS,
}

/** Whether a box of this metaclass has that part of `sysml` data (`SYSML_ELEMENT_PARTS`). */
export function sysmlElementHas(metaclass: unknown, part: SysmlElementPart): boolean {
  return isSysmlMetaclass(metaclass) && SYSML_ELEMENT_PARTS[metaclass].includes(part)
}

/**
 * The outline a box is drawn with by its SysML metaclass, unless another was asked for: a package a
 * folder. Definitions and usages are told apart by their corners, not by an outline.
 */
export const SYSML_SHAPE: Readonly<Partial<Record<SysmlMetaclass, BoxShape>>> = { Package: 'folder', ...SYSML_BEHAVIOUR_SHAPE }

/** The outline a box is drawn with by what it is in SysML; none for most. */
export function sysmlShape(sysml: { metaclass: string } | undefined): BoxShape | undefined {
  return sysml && isSysmlMetaclass(sysml.metaclass) ? SYSML_SHAPE[sysml.metaclass] : undefined
}

/**
 * The relationships of the general view, the one list of them: a specialization (`:>`, of a
 * definition by another), a feature typing (`:`, a usage typed by a definition), a subsetting
 * (`:>`, of a usage by another) and a redefinition (`:>>`), a dependency, and a feature membership:
 * a part owned by its owner, drawn as a line where the owner is not drawn around it. Each later
 * slice adds its own (a connection, a flow, a satisfy) from a file of its own.
 */
export const SYSML_CONNECTION_METACLASSES = ['Specialization', 'FeatureTyping', 'Subsetting', 'Redefinition', 'Dependency', 'FeatureMembership', ...INTERCONNECTION_CONNECTIONS, ...SYSML_BEHAVIOUR_CONNECTIONS, ...REQUIREMENT_CONNECTION_METACLASSES, ...CASE_CONNECTION_METACLASSES, ...ALLOCATION_LINES] as const
export type SysmlConnectionMetaclass = (typeof SYSML_CONNECTION_METACLASSES)[number]

export function isSysmlConnectionMetaclass(value: unknown): value is SysmlConnectionMetaclass {
  return among(SYSML_CONNECTION_METACLASSES, value)
}

/**
 * What a connection is in SysML v2. Its line runs from the specific to the general, the typed to
 * its type, the subsetting to the subsetted, the redefining to the redefined, the client to the
 * supplier, and from the owner to what it owns.
 */
export interface SysmlConnection extends SysmlInterconnectionParts, SysmlBehaviourLineParts, SysmlAllocationParts, SysmlRequirementLineParts {
  metaclass: SysmlConnectionMetaclass
}

/** A part of a connection's `sysml` data besides its metaclass. */
export type SysmlConnectionPart = Exclude<keyof SysmlConnection, 'metaclass'>

/**
 * The parts a connection of each metaclass has, as UML's `CONNECTION_PARTS`: none in the general
 * view; a later slice's connections (ends, an item flowing) add theirs here.
 */
export const SYSML_CONNECTION_PARTS: Readonly<Record<SysmlConnectionMetaclass, readonly SysmlConnectionPart[]>> = {
  Specialization: [],
  FeatureTyping: [],
  Subsetting: [],
  Redefinition: [],
  Dependency: [],
  FeatureMembership: [],
  ...INTERCONNECTION_CONNECTION_PARTS,
  ...SYSML_BEHAVIOUR_LINE_PARTS,
  ...REQUIREMENT_CONNECTION_PARTS,
  ...CASE_CONNECTION_PARTS,
  ...ALLOCATION_CONNECTION_PARTS,
}

/** The way SysML v2's text says each relationship (`:>`, `:`, `:>>`, `dependency`); none for a membership, which is nesting. */
export const SYSML_CONNECTION_SIGN: Readonly<Partial<Record<SysmlConnectionMetaclass, string>>> = {
  Specialization: ':>',
  FeatureTyping: ':',
  Subsetting: ':>',
  Redefinition: ':>>',
  Dependency: 'dependency',
}

// The form of the data: what `validateWorkspace` checks. Only its form, never SysML's rules.

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** A text that is said: a string with more than spaces, on one line. */
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
/** An optional text: absent, or said. */
const optional = (value: unknown) => value === undefined || said(value)
/** A flag: absent, or `true`. */
const flag = (value: unknown) => value === undefined || value === true

/** A metaclass in words, with its article: "an attribute definition". */
const metaclassInWords = (metaclass: string) => {
  const words = metaclass.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  // "a use case", as it is said: a "u" said as "you" takes "a".
  return `${/^[aeiou]/.test(words) && !/^u(se|ni)/.test(words) ? 'an' : 'a'} ${words}`
}

/** What a box says it has when it has a part its metaclass does not, after "only a …". */
const PART_SAID: Record<SysmlElementPart, string> = {
  isAbstract: 'is abstract',
  shortName: 'has a short name',
  type: 'has a type',
  multiplicity: 'has a multiplicity',
  direction: 'has a direction',
  isConjugated: 'is conjugated',
  doc: 'has a doc',
  attributes: 'has attributes',
  ports: 'has ports',
  origin: 'has an origin',
  unmapped: 'keeps text',
  inherited: 'is inherited',
  flows: 'carries flows',
  ...SYSML_BEHAVIOUR_PART_SAID,
  ...REQUIREMENT_PART_SAID,
  ...CASE_PART_SAID,
}

function strayPartProblem(sysml: Record<string, unknown>): string | undefined {
  const stray = (Object.keys(PART_SAID) as SysmlElementPart[]).find((part) => sysml[part] !== undefined && !sysmlElementHas(sysml.metaclass, part))
  if (stray === undefined) return undefined
  const owners = SYSML_METACLASSES.filter((metaclass) => sysmlElementHas(metaclass, stray))
  return `only ${owners.map(metaclassInWords).join(' or ')} ${PART_SAID[stray]}`
}

function featureProblem(feature: unknown, what: string): string | undefined {
  const one = `${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what}`
  if (!isObject(feature)) return `${one} is no ${what}`
  if (!said(feature.name)) return `${one} has no name`
  const called = `the ${what} ${String(feature.name)}`
  if (!optional(feature.shortName)) return `${called} has an empty short name`
  if (!optional(feature.type)) return `${called} has an empty type`
  if (!optional(feature.multiplicity)) return `${called} has an empty multiplicity`
  if (feature.direction !== undefined && !among(SYSML_DIRECTIONS, feature.direction)) return `${called} has an unknown direction: ${String(feature.direction)}`
  if (!flag(feature.isConjugated)) return `${called} has an isConjugated that is not true`
  return undefined
}

function listProblem(list: unknown, what: string, each: (item: unknown) => string | undefined): string | undefined {
  if (list === undefined) return undefined
  if (!Array.isArray(list)) return `its ${what} are no list`
  for (const item of list) {
    const problem = each(item)
    if (problem) return problem
  }
  return undefined
}

/**
 * What is wrong with the `sysml` data of a box, in words; nothing when it is well formed. Only its
 * form: whether it follows SysML's rules (a usage typed by a usage, a cycle of specializations) is
 * for the hints.
 */
export function sysmlElementProblem(sysml: unknown): string | undefined {
  if (!isObject(sysml)) return 'its SysML data is no object'
  if (!isSysmlMetaclass(sysml.metaclass)) return `it has an unknown SysML metaclass: ${String(sysml.metaclass)}`
  const stray = strayPartProblem(sysml)
  if (stray) return stray
  if (!flag(sysml.isAbstract)) return 'its isAbstract is not true'
  if (!flag(sysml.isConjugated)) return 'its isConjugated is not true'
  if (!optional(sysml.shortName)) return 'it has an empty short name'
  if (!optional(sysml.type)) return 'it has an empty type'
  if (!optional(sysml.multiplicity)) return 'it has an empty multiplicity'
  if (!optional(sysml.inherited)) return 'it is inherited from nothing'
  if (sysml.direction !== undefined && !among(SYSML_DIRECTIONS, sysml.direction)) return `it has an unknown direction: ${String(sysml.direction)}`
  if (sysml.doc !== undefined && (typeof sysml.doc !== 'string' || sysml.doc.trim() === '')) return 'its doc is empty'
  return (
    listProblem(sysml.attributes, 'attributes', (feature) => featureProblem(feature, 'attribute')) ??
    listProblem(sysml.ports, 'ports', (feature) => featureProblem(feature, 'port')) ??
    listProblem(sysml.parameters, 'parameters', (feature) => featureProblem(feature, 'parameter')) ??
    behaviourProblem(sysml) ??
    originProblem(sysml.origin) ??
    requirementPartsProblem(sysml) ??
    casePartsProblem(sysml) ??
    junctionFlowsProblem(sysml.flows) ??
    keptTextProblem(sysml.unmapped)
  )
}

/** The parts of behaviour (SysML 6/10): a flag that is true, texts that say something on one line. */
function behaviourProblem(sysml: Record<string, unknown>): string | undefined {
  if (!flag(sysml.isParallel)) return 'its isParallel is not true'
  if (!flag(sysml.isParameter)) return 'its isParameter is not true'
  const empty = SYSML_BEHAVIOUR_TEXT_PARTS.find((part) => !optional(sysml[part]))
  return empty === undefined ? undefined : `its ${empty} is empty`
}

function originProblem(origin: unknown): string | undefined {
  if (origin === undefined) return undefined
  if (!isObject(origin) || !said(origin.source)) return 'its origin names no text'
  if (!Array.isArray(origin.path) || origin.path.length === 0 || !origin.path.every((index) => Number.isInteger(index) && (index as number) >= 0)) {
    return 'its origin has no path of member indexes'
  }
  if (origin.qualifiedName !== undefined && (typeof origin.qualifiedName !== 'string' || origin.qualifiedName === '')) return 'its origin has an empty qualified name'
  return undefined
}

/** Kept text (`unmapped`): a list of texts, none empty. */
function keptTextProblem(kept: unknown): string | undefined {
  if (kept === undefined) return undefined
  if (!Array.isArray(kept) || !kept.every((text) => typeof text === 'string' && text.trim() !== '')) return 'its kept text is no list of texts'
  return undefined
}

/** What is wrong with a SysML v2 text the workspace keeps (`Workspace.sysmlSources`), in words; nothing when it is well formed. */
export function sysmlSourceProblem(source: unknown): string | undefined {
  if (!isObject(source)) return 'a SysML text is no object'
  if (!said(source.id)) return 'a SysML text has no id'
  if (typeof source.text !== 'string') return `the SysML text ${String(source.id)} has no text`
  if (source.view !== undefined && !said(source.view)) return `the SysML text ${source.id} names no view`
  if (source.layout !== undefined && typeof source.layout !== 'string') return `the SysML text ${source.id} has a layout that is no text`
  if (source.context !== undefined && (!Array.isArray(source.context) || !source.context.every((text) => typeof text === 'string'))) return `the SysML text ${source.id} has a context that is no list of texts`
  const files = sourceFilesProblem(source.files, source.text.length)
  if (files !== undefined) return `the SysML text ${source.id} has files that ${files}`
  const kept = keptTextProblem(source.unmapped)
  return kept === undefined ? undefined : `the SysML text ${source.id}: ${kept}`
}

/** The files a text was read from (J150): a list of names and starts, the first at 0, one after the other, none past the text's end. */
function sourceFilesProblem(files: unknown, length: number): string | undefined {
  if (files === undefined) return undefined
  if (!Array.isArray(files) || !files.every((file) => isObject(file) && said(file.name) && Number.isInteger(file.start))) return 'are no list of names and starts'
  const starts = files.map((file) => file.start as number)
  if (starts[0] !== 0 || starts.some((start, at) => start > length || (at > 0 && start < starts[at - 1]!))) return 'do not start at its start, one after the other, within it'
  return undefined
}

/** A line of allocation's SysML data without the parts of allocations: its own check (allocation.ts) says those. */
function withoutAllocationParts(sysml: Record<string, unknown>): Record<string, unknown> {
  if (!isAllocationLine(sysml.metaclass)) return sysml
  const own: readonly string[] = [...ALLOCATION_CONNECTION_PARTS.AllocationUsage, ...ALLOCATION_CONNECTION_PARTS.AllocationDefinition]
  return Object.fromEntries(Object.entries(sysml).filter(([part]) => !own.includes(part)))
}

/** What is wrong with the `sysml` data of a connection, in words; nothing when it is well formed. */
export function sysmlConnectionProblem(sysml: unknown): string | undefined {
  if (!isObject(sysml)) return 'its SysML data is no object'
  if (!isSysmlConnectionMetaclass(sysml.metaclass)) return `it has an unknown SysML metaclass: ${String(sysml.metaclass)}`
  // SysML 8/10: an allocation keeps a type and chains as an interconnection line does; its own check (allocation.ts) says what it may have.
  // A multiplicity belongs to a connection end (interconnection.ts) and to a require and an assume
  // (requirements.ts): said here once, so neither check refuses the other's lines.
  if (sysml.multiplicity !== undefined && !LINES_WITH_MULTIPLICITY.includes(String(sysml.metaclass))) return 'only a connection end, a require or an assume has a multiplicity'
  const requirementLine = sysml.metaclass === 'Require' || sysml.metaclass === 'Assume'
  const ofOthers = requirementLine ? Object.fromEntries(Object.entries(sysml).filter(([part]) => part !== 'multiplicity')) : sysml
  return interconnectionPartsProblem(withoutAllocationParts(ofOthers)) ?? sysmlBehaviourLineProblem(sysml) ?? allocationPartsProblem(sysml) ?? requirementLinePartsProblem(sysml)
}

/** The lines that keep a multiplicity of their own. */
const LINES_WITH_MULTIPLICITY: readonly string[] = [JUNCTION_END, 'Require', 'Assume']

// Tidying: what a form or an agent gives, made into what the model keeps. Texts are trimmed, an
// empty one is nothing, a flag is `true` or absent, an empty list is absent, a feature without a
// name is none. What is no SysML data at all gives `undefined`.

const text = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}
const yes = (value: unknown): true | undefined => (value === true ? true : undefined)

/** Leaves out the keys whose value is `undefined`, and the empty lists. */
function compact<T extends object>(object: T): T {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))) as T
}

/** A short name as kept: without the `<` `>` and the quotes around it. */
export function tidyShortName(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  const bare = /^<(.*)>$/.exec(trimmed)?.[1]?.trim() ?? trimmed
  return text(/^'(.*)'$/.exec(bare)?.[1] ?? bare)
}

/** A multiplicity as kept: trimmed, without brackets around it or spaces around the `..`. */
export function tidySysmlMultiplicity(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  const bare = /^\[(.*)\]$/.exec(trimmed)?.[1]?.trim() ?? trimmed
  return bare === '' ? undefined : bare.replace(/\s*\.\.\s*/g, '..')
}

/**
 * A type as kept: trimmed, the `~` before it taken as conjugation (`isConjugated`), not as part of
 * its name: every one of them, so that a name kept never starts with one and tidying it again
 * keeps it (`~~` is no type named `~`).
 */
function tidyType(value: unknown): { type?: string; conjugated?: true } {
  const trimmed = text(value)
  if (trimmed === undefined) return {}
  const conjugated = trimmed.startsWith('~')
  const type = text(trimmed.replace(/^[~\s]+/, ''))
  return { ...(type !== undefined && { type }), ...(conjugated && type !== undefined && { conjugated: true as const }) }
}

/** A feature of a compartment as the model keeps it; `undefined` for one without a name. */
export function tidySysmlFeature(value: unknown, conjugable = true): SysmlFeature | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  const { type, conjugated } = tidyType(value.type)
  return compact({
    name,
    shortName: tidyShortName(value.shortName),
    type,
    multiplicity: tidySysmlMultiplicity(value.multiplicity),
    direction: among(SYSML_DIRECTIONS, value.direction) ? value.direction : undefined,
    isConjugated: conjugable && type !== undefined ? (yes(value.isConjugated) ?? conjugated) : undefined,
  })
}

const features = (value: unknown, conjugable: boolean): SysmlFeature[] =>
  Array.isArray(value) ? value.flatMap((item) => tidySysmlFeature(item, conjugable) ?? []) : []

/** Stakeholders or concerns as kept: features, each with its member as written where it says more. */
const requirementRows = (value: unknown): SysmlStakeholderRow[] => (Array.isArray(value) ? value.flatMap((item) => tidySysmlRequirementRow(tidySysmlFeature(item, false), item) ?? []) : [])

/** A doc as kept: trimmed, its lines kept, an empty one none. */
function tidyDoc(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\r\n?/g, '\n').trim()
  return trimmed === '' ? undefined : trimmed
}

/** The `sysml` data of a box as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidySysmlElement(value: unknown): SysmlElement | undefined {
  if (!isObject(value) || !isSysmlMetaclass(value.metaclass)) return undefined
  const metaclass = value.metaclass
  const has = (part: SysmlElementPart) => sysmlElementHas(metaclass, part)
  const { type, conjugated } = has('type') ? tidyType(value.type) : {}
  return compact({
    metaclass,
    isAbstract: has('isAbstract') ? yes(value.isAbstract) : undefined,
    shortName: has('shortName') ? tidyShortName(value.shortName) : undefined,
    type,
    multiplicity: has('multiplicity') ? tidySysmlMultiplicity(value.multiplicity) : undefined,
    direction: has('direction') && among(SYSML_DIRECTIONS, value.direction) ? value.direction : undefined,
    // A conjugated port is typed: `~FuelPort`, the tilde said in its type or by the flag.
    isConjugated: has('isConjugated') && type !== undefined ? (yes(value.isConjugated) ?? conjugated) : undefined,
    doc: has('doc') ? tidyDoc(value.doc) : undefined,
    attributes: has('attributes') ? features(value.attributes, false) : undefined,
    ports: has('ports') ? features(value.ports, true) : undefined,
    parameters: has('parameters') ? features(value.parameters, false) : undefined,
    isParallel: has('isParallel') ? yes(value.isParallel) : undefined,
    isParameter: has('isParameter') ? yes(value.isParameter) : undefined,
    ...Object.fromEntries(SYSML_BEHAVIOUR_TEXT_PARTS.map((part) => [part, has(part) ? text(value[part]) : undefined])),
    origin: has('origin') ? tidyOrigin(value.origin) : undefined,
    unmapped: has('unmapped') ? keptTexts(value.unmapped) : undefined,
    inherited: has('inherited') ? text(value.inherited) : undefined,
    subject: has('subject') ? tidySysmlFeature(value.subject, false) : undefined,
    require: has('require') ? tidySysmlConstraints(value.require) : undefined,
    assume: has('assume') ? tidySysmlConstraints(value.assume) : undefined,
    expression: has('expression') ? tidySysmlExpression(value.expression) : undefined,
    stakeholders: has('stakeholders') ? requirementRows(value.stakeholders) : undefined,
    concerns: has('concerns') ? requirementRows(value.concerns) : undefined,
    frames: has('frames') ? tidySysmlFrames(value.frames) : undefined,
    objective: has('objective') ? tidySysmlObjective(value.objective) : undefined,
    flows: has('flows') ? tidyJunctionFlows(value.flows) : undefined,
  })
}

/** An origin as kept: whole, or none when it is not well formed. */
function tidyOrigin(value: unknown): SysmlOrigin | undefined {
  if (!isObject(value) || originProblem(value) !== undefined) return undefined
  const { source, path, qualifiedName } = value as unknown as SysmlOrigin
  return { source, path: [...path], ...(qualifiedName !== undefined && { qualifiedName }) }
}

/** Kept text, untouched: every text that says something, as it is. */
function keptTexts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((text): text is string => typeof text === 'string' && text.trim() !== '')
}

/**
 * A box's SysML data after an edit, with what it keeps of its source (its origin, its kept text)
 * from before when the edit says nothing of those: a form or an agent edits what the box shows.
 */
export function keptSysmlSource(next: SysmlElement | undefined, before: SysmlElement | undefined): SysmlElement | undefined {
  if (next === undefined || before === undefined || next.origin !== undefined || next.unmapped !== undefined) return next
  return tidySysmlElement({ ...next, origin: before.origin, unmapped: before.unmapped })
}

/** The `sysml` data of a connection as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidySysmlConnection(value: unknown): SysmlConnection | undefined {
  if (!isObject(value) || !isSysmlConnectionMetaclass(value.metaclass)) return undefined
  return { metaclass: value.metaclass, ...tidyInterconnectionParts(value.metaclass, value), ...tidySysmlBehaviourLine(value), ...tidyAllocationParts(value), ...tidyRequirementLineParts(value) }
}

/** Whether two pieces of SysML data say the same. Both are tidy (or absent). */
export function sameSysml(a: object | undefined, b: object | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** A metaclass as the card, the form and the key say it: "part def", "port". */
export function sysmlKeyword(metaclass: SysmlMetaclass): string {
  return SYSML_KEYWORD[metaclass]
}
