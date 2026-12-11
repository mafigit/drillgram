// SysML v2 as a typed layer on the box model, based on OMG SysML 2.0 (issue "SysML 1/10"). SysML v2
// is not built on UML, so this is a layer of its own beside `uml`: a SysML element stays a box or a
// connection, with optional `sysml` data, independent of `kind` and `uml`. Nothing here says where a
// box may stand or what it may be connected to: `validateWorkspace` checks only that the data is
// well formed, and SysML's rules become hints (SysML 9/10). Our own code, written from the
// specification's grammar and notation clauses; nothing of the pilot implementation or the Release
// repository is copied (docs/agents/sysml.md).

import type { BoxShape } from '../diagram/model'

/**
 * The definitions of the general view (SysML 1/10). A later slice adds its own (an action def, a
 * state def) from a file of its own; drawn with square corners.
 */
export const SYSML_DEFINITIONS = ['PartDefinition', 'PortDefinition', 'AttributeDefinition', 'ItemDefinition'] as const
export type SysmlDefinition = (typeof SYSML_DEFINITIONS)[number]

/** The usages of the general view, each of a definition above; drawn with rounded corners. */
export const SYSML_USAGES = ['PartUsage', 'PortUsage', 'AttributeUsage', 'ItemUsage'] as const
export type SysmlUsage = (typeof SYSML_USAGES)[number]

/** What is neither: a package, drawn as a folder. */
export const SYSML_OTHER_ELEMENTS = ['Package'] as const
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
export interface SysmlElement {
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
}

/** A part of a box's `sysml` data besides its metaclass. */
export type SysmlElementPart = Exclude<keyof SysmlElement, 'metaclass'>

const DEFINITION_PARTS = ['isAbstract', 'shortName', 'doc', 'attributes', 'ports'] as const satisfies readonly SysmlElementPart[]
const USAGE_PARTS = ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes', 'ports'] as const satisfies readonly SysmlElementPart[]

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
  AttributeDefinition: ['isAbstract', 'shortName', 'doc', 'attributes'],
  ItemDefinition: ['isAbstract', 'shortName', 'doc', 'attributes'],
  PartUsage: USAGE_PARTS,
  PortUsage: [...USAGE_PARTS, 'isConjugated'],
  AttributeUsage: ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes'],
  ItemUsage: ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes'],
  Package: ['shortName', 'doc'],
}

/** Whether a box of this metaclass has that part of `sysml` data (`SYSML_ELEMENT_PARTS`). */
export function sysmlElementHas(metaclass: unknown, part: SysmlElementPart): boolean {
  return isSysmlMetaclass(metaclass) && SYSML_ELEMENT_PARTS[metaclass].includes(part)
}

/**
 * The outline a box is drawn with by its SysML metaclass, unless another was asked for: a package a
 * folder. Definitions and usages are told apart by their corners, not by an outline.
 */
export const SYSML_SHAPE: Readonly<Partial<Record<SysmlMetaclass, BoxShape>>> = { Package: 'folder' }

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
export const SYSML_CONNECTION_METACLASSES = ['Specialization', 'FeatureTyping', 'Subsetting', 'Redefinition', 'Dependency', 'FeatureMembership'] as const
export type SysmlConnectionMetaclass = (typeof SYSML_CONNECTION_METACLASSES)[number]

export function isSysmlConnectionMetaclass(value: unknown): value is SysmlConnectionMetaclass {
  return among(SYSML_CONNECTION_METACLASSES, value)
}

/**
 * What a connection is in SysML v2. Its line runs from the specific to the general, the typed to
 * its type, the subsetting to the subsetted, the redefining to the redefined, the client to the
 * supplier, and from the owner to what it owns.
 */
export interface SysmlConnection {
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
  return `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`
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
  if (sysml.direction !== undefined && !among(SYSML_DIRECTIONS, sysml.direction)) return `it has an unknown direction: ${String(sysml.direction)}`
  if (sysml.doc !== undefined && (typeof sysml.doc !== 'string' || sysml.doc.trim() === '')) return 'its doc is empty'
  return listProblem(sysml.attributes, 'attributes', (feature) => featureProblem(feature, 'attribute')) ?? listProblem(sysml.ports, 'ports', (feature) => featureProblem(feature, 'port'))
}

/** What is wrong with the `sysml` data of a connection, in words; nothing when it is well formed. */
export function sysmlConnectionProblem(sysml: unknown): string | undefined {
  if (!isObject(sysml)) return 'its SysML data is no object'
  if (!isSysmlConnectionMetaclass(sysml.metaclass)) return `it has an unknown SysML metaclass: ${String(sysml.metaclass)}`
  return undefined
}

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

/** A type as kept: trimmed, a `~` before it taken as conjugation (`isConjugated`), not as part of its name. */
function tidyType(value: unknown): { type?: string; conjugated?: true } {
  const trimmed = text(value)
  if (trimmed === undefined) return {}
  const conjugated = trimmed.startsWith('~')
  const type = text(conjugated ? trimmed.slice(1) : trimmed)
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
  })
}

/** The `sysml` data of a connection as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidySysmlConnection(value: unknown): SysmlConnection | undefined {
  if (!isObject(value) || !isSysmlConnectionMetaclass(value.metaclass)) return undefined
  return { metaclass: value.metaclass }
}

/** Whether two pieces of SysML data say the same. Both are tidy (or absent). */
export function sameSysml(a: object | undefined, b: object | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** A metaclass as the card, the form and the key say it: "part def", "port". */
export function sysmlKeyword(metaclass: SysmlMetaclass): string {
  return SYSML_KEYWORD[metaclass]
}
