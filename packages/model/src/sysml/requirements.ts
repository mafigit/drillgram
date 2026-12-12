import { ALLOCATION_LINE_KEYWORD } from './allocation'
import type { SysmlConnection, SysmlFeature } from './model'
import { CASE_LINE_KEYWORD } from './cases'

// Requirements and constraints of SysML v2 (SysML 5/10), based on OMG SysML 2.0: their metaclasses,
// the parts each keeps, their lines and how the card says them. The lists and tables of `model.ts`
// take these in with one line each; nothing here imports a value of `model.ts`, so that either
// file may be read first. Our own code, from the specification's grammar and notation clauses.

/**
 * The definitions of requirements, drawn with square corners. A concern def and a viewpoint def are
 * requirement defs in SysML 2.0 (#103): boxes that keep a requirement's rows, their stakeholders,
 * concerns and frames.
 */
export const REQUIREMENT_DEFINITIONS = ['RequirementDefinition', 'ConstraintDefinition', 'ConcernDefinition', 'ViewpointDefinition'] as const
/** The usages of requirements, drawn with rounded corners; a concern and a viewpoint are requirements. */
export const REQUIREMENT_USAGES = ['RequirementUsage', 'ConstraintUsage', 'ConcernUsage', 'ViewpointUsage'] as const
export type RequirementMetaclass = (typeof REQUIREMENT_DEFINITIONS)[number] | (typeof REQUIREMENT_USAGES)[number]

/** Whether a box of this metaclass is a requirement, a definition or a usage. */
export const isSysmlRequirement = (metaclass: unknown): boolean => metaclass === 'RequirementDefinition' || metaclass === 'RequirementUsage'
const CONCERNS: readonly unknown[] = ['ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage']
/** Whether a box of this metaclass is a concern or a viewpoint, a definition or a usage: a requirement of SysML 2.0's, not in the grid. */
export const isSysmlConcern = (metaclass: unknown): boolean => CONCERNS.includes(metaclass)
/** Whether a box of this metaclass is a requirement in SysML 2.0's sense: a requirement, a concern or a viewpoint (a satisfy may end at each). */
export const isSysmlRequirementKind = (metaclass: unknown): boolean => isSysmlRequirement(metaclass) || isSysmlConcern(metaclass)
/** Whether a box of this metaclass is a requirement or a constraint: its card says its id before its name. */
export const isRequirementMetaclass = (metaclass: unknown): metaclass is RequirementMetaclass =>
  (REQUIREMENT_DEFINITIONS as readonly unknown[]).includes(metaclass) || (REQUIREMENT_USAGES as readonly unknown[]).includes(metaclass)

/** The keyword SysML v2 writes for each, in the text and in guillemets on the card. */
export const REQUIREMENT_KEYWORD: Readonly<Record<RequirementMetaclass, string>> = {
  RequirementDefinition: 'requirement def',
  RequirementUsage: 'requirement',
  ConstraintDefinition: 'constraint def',
  ConstraintUsage: 'constraint',
  ConcernDefinition: 'concern def',
  ConcernUsage: 'concern',
  ViewpointDefinition: 'viewpoint def',
  ViewpointUsage: 'viewpoint',
}

/**
 * A constraint of a requirement, `require constraint fuelled : Fuelled { fuel > 0 }`: its name and
 * type as written, its expression as written, each when said. Listed in the compartment "require
 * constraints" or "assume constraints".
 */
export interface SysmlConstraint {
  name?: string
  type?: string
  /** The Boolean expression, as written, without the braces around it. */
  expression?: string
  /**
   * One that says more than a name, a type and an expression (#103: `require #goal g;`, `require
   * constraint c5 :>> c;`): its member as written, its lines after the first as deep as they are
   * below the line it starts on. Its row says what follows the keyword.
   */
  written?: string
}

/**
 * A stakeholder or a concern as a row: its name, type and multiplicity; one that says more than
 * those (`stakeholder :>> owner;`, `concern c { … }`) keeps its member as written (`written`, its
 * lines after the first as deep as they are below the line it starts on), named by what it is
 * named by (its name, else the feature it redefines).
 */
export type SysmlStakeholderRow = SysmlFeature & { written?: string }

/** A concern a requirement frames: by its name as written (`c3[0..*]`); one that says more (`frame concern c { … }`) keeps its member as written. */
export type SysmlFrame = string | { name: string; written: string }

/** The parts of `SysmlElement` that requirements and constraints bring. */
export interface SysmlRequirementParts {
  /** Of a requirement: what it is about, `subject v : Vehicle`. */
  subject?: SysmlFeature
  /** Of a requirement: what it requires, `require constraint { … }`. */
  require?: SysmlConstraint[]
  /** Of a requirement: what it assumes, `assume constraint { … }`. */
  assume?: SysmlConstraint[]
  /** Of a constraint: its Boolean expression, as written, without the braces around it. */
  expression?: string
  /** Of a requirement: who has a stake in it, `stakeholder se : 'Systems Engineer'`; listed in the compartment "stakeholders". */
  stakeholders?: SysmlStakeholderRow[]
  /** Of a requirement: concerns of its own, `concern noise : Noise`; listed in the compartment "concerns". */
  concerns?: SysmlStakeholderRow[]
  /** Of a requirement: the concerns it frames, by name as written, `frame 'system breakdown'`; listed in the compartment "frames". */
  frames?: SysmlFrame[]
}

const COMMON = ['isAbstract', 'shortName', 'doc', 'attributes', 'origin', 'unmapped'] as const
const REQUIREMENT = [...COMMON, 'subject', 'require', 'assume', 'stakeholders', 'concerns', 'frames'] as const
const CONSTRAINT = [...COMMON, 'expression'] as const
const USED = ['type', 'multiplicity'] as const

/** The parts each keeps, for `SYSML_ELEMENT_PARTS`. */
export const REQUIREMENT_PARTS = {
  RequirementDefinition: REQUIREMENT,
  RequirementUsage: [...REQUIREMENT, ...USED],
  ConstraintDefinition: CONSTRAINT,
  ConstraintUsage: [...CONSTRAINT, ...USED],
  ConcernDefinition: REQUIREMENT,
  ConcernUsage: [...REQUIREMENT, ...USED],
  ViewpointDefinition: REQUIREMENT,
  ViewpointUsage: [...REQUIREMENT, ...USED],
} as const

/** What a box says it has when it has one of these parts its metaclass has not, after "only a …". */
export const REQUIREMENT_PART_SAID = {
  subject: 'has a subject',
  require: 'has require constraints',
  assume: 'has assume constraints',
  expression: 'has an expression',
  stakeholders: 'has stakeholders',
  concerns: 'has concerns',
  frames: 'frames concerns',
} as const

/**
 * The lines of requirements, each from the element that does it to the requirement: a satisfy
 * (`satisfy R by x`) from what satisfies, a verify (`verify R`) from what verifies, a derivation
 * (the Requirement Derivation library's connection) from the derived requirement to the original
 * one, a refinement (`#refinement dependency`) from what refines to what is refined; a require that
 * names a requirement (`require r1;`, SysML 7/10) from the requirement that requires it to the one it
 * names. A trace is a dependency, as SysML v2 writes it: the general view's `Dependency`.
 */
export const REQUIREMENT_CONNECTION_METACLASSES = ['Satisfy', 'Verify', 'Derivation', 'Refinement', 'Require', 'Assume'] as const
export type RequirementConnectionMetaclass = (typeof REQUIREMENT_CONNECTION_METACLASSES)[number]

/**
 * What a require or an assume that names what it requires keeps (#103): its multiplicity as written
 * (`require c2 [0..*];`), without the brackets. An assume (`assume r1;`) is a line as a require is,
 * «assume».
 */
export interface SysmlRequirementLineParts {
  multiplicity?: string
}

/** Their parts, for `SYSML_CONNECTION_PARTS`: a require's and an assume's multiplicity. */
export const REQUIREMENT_CONNECTION_PARTS: Readonly<Record<RequirementConnectionMetaclass, readonly (keyof SysmlRequirementLineParts)[]>> = {
  Satisfy: [],
  Verify: [],
  Derivation: [],
  Refinement: [],
  Require: ['multiplicity'],
  Assume: ['multiplicity'],
}

const takesMultiplicity = (metaclass: unknown) => metaclass === 'Require' || metaclass === 'Assume'

/** What is wrong with the form of a require's or an assume's multiplicity; nothing when it is well formed or absent. */
export function requirementLinePartsProblem(sysml: Record<string, unknown>): string | undefined {
  // Which lines may have one at all is said in model.ts (a connection end has one too).
  if (sysml.multiplicity === undefined || !takesMultiplicity(sysml.metaclass)) return undefined
  return said(sysml.multiplicity) ? undefined : 'its multiplicity is empty'
}

/** A require's or an assume's multiplicity as kept: trimmed, without its brackets; none for another line or an empty one. */
export function tidyRequirementLineParts(value: Record<string, unknown>): SysmlRequirementLineParts {
  if (!takesMultiplicity(value.metaclass) || typeof value.multiplicity !== 'string') return {}
  const trimmed = value.multiplicity.replace(/\s+/g, ' ').trim()
  const bare = /^\[(.*)\]$/.exec(trimmed)?.[1]?.trim() ?? trimmed
  return bare === '' ? {} : { multiplicity: bare }
}

/** The keyword each says on its line, as the graphical notation writes `«satisfy»`. */
const LINE_KEYWORD: Readonly<Record<string, string>> = {
  Satisfy: '«satisfy»',
  Verify: '«verify»',
  Derivation: '«derivation»',
  Refinement: '«refinement»',
  Require: '«require»',
  Assume: '«assume»',
  // SysML 8/10: «allocate», «allocation def» (allocation.ts).
  ...ALLOCATION_LINE_KEYWORD,
  ...CASE_LINE_KEYWORD,
}

/** The keyword a SysML line says over its label: `«satisfy»`; none for the general view's lines. */
export function sysmlLineKeyword(sysml: SysmlConnection | { metaclass: string; multiplicity?: string } | undefined): string | undefined {
  if (sysml === undefined) return undefined
  const keyword = LINE_KEYWORD[sysml.metaclass]
  // A require's or an assume's multiplicity after it (#103): «require» [0..*].
  const multiplicity = takesMultiplicity(sysml.metaclass) && 'multiplicity' in sysml ? sysml.multiplicity : undefined
  return keyword === undefined || multiplicity === undefined ? keyword : `${keyword} [${multiplicity}]`
}

// --- the form of the parts: what `sysmlElementProblem` checks

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
const optional = (value: unknown) => value === undefined || said(value)
const expressed = (value: unknown) => value === undefined || (typeof value === 'string' && value.trim() !== '')

function constraintProblem(row: unknown, kind: 'require' | 'assume'): string | undefined {
  const one = `a ${kind} constraint`
  if (!isObject(row)) return `${one} is no constraint`
  if (row.name === undefined && row.type === undefined && row.expression === undefined && row.written === undefined) return `${one} says nothing`
  if (!optional(row.name)) return `${one} has an empty name`
  if (!optional(row.type)) return `${one} has an empty type`
  if (!expressed(row.expression)) return `${one} has an empty expression`
  if (row.written !== undefined && !expressed(row.written)) return `${one} is written as nothing`
  return undefined
}

/** What is wrong with the form of the parts of requirements on a box's SysML data; nothing when they are well formed. */
export function requirementPartsProblem(sysml: Record<string, unknown>): string | undefined {
  const subject = sysml.subject
  if (subject !== undefined) {
    if (!isObject(subject)) return 'its subject is no feature'
    if (!said(subject.name)) return 'its subject has no name'
    if (!optional(subject.type)) return 'its subject has an empty type'
  }
  for (const kind of ['require', 'assume'] as const) {
    const rows = sysml[kind]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) return `its ${kind} constraints are no list`
    for (const row of rows) {
      const problem = constraintProblem(row, kind)
      if (problem) return problem
    }
  }
  if (sysml.expression !== undefined && (typeof sysml.expression !== 'string' || sysml.expression.trim() === '')) return 'its expression is empty'
  for (const [part, one] of [['stakeholders', 'a stakeholder'], ['concerns', 'a concern']] as const) {
    const rows = sysml[part]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) return `its ${part} are no list`
    for (const row of rows) {
      if (!isObject(row)) return `${one} is no feature`
      if (!said(row.name)) return `${one} has no name`
      if (!optional(row.type)) return `${one} has an empty type`
      if (!optional(row.multiplicity)) return `${one} has an empty multiplicity`
      if (row.written !== undefined && !expressed(row.written)) return `${one} is written as nothing`
    }
  }
  if (sysml.frames !== undefined) {
    if (!Array.isArray(sysml.frames)) return 'its frames are no list'
    if (!sysml.frames.every((frame) => said(frame) || (isObject(frame) && said(frame.name) && expressed(frame.written)))) return 'a frame is empty'
  }
  return undefined
}

// --- tidying: what a form or an agent gives, as the model keeps it

const line = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}

/** An expression as kept: trimmed, its lines kept, the braces around it taken off; none when empty. */
export function tidySysmlExpression(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  let trimmed = value.replace(/\r\n?/g, '\n').trim()
  if (/^\{[\s\S]*\}$/.test(trimmed) && balanced(trimmed.slice(1, -1))) trimmed = trimmed.slice(1, -1).trim()
  return trimmed === '' ? undefined : trimmed
}

/** Whether the braces in a text close as they open. */
function balanced(text: string): boolean {
  let depth = 0
  for (const c of text) {
    if (c === '{') depth++
    else if (c === '}' && --depth < 0) return false
  }
  return depth === 0
}

/** A constraint of a requirement as kept; `undefined` for one that says nothing. */
export function tidySysmlConstraint(value: unknown): SysmlConstraint | undefined {
  if (!isObject(value)) return undefined
  const tidy: SysmlConstraint = {}
  const name = line(value.name)
  const type = line(value.type)
  const expression = tidySysmlExpression(value.expression)
  if (name !== undefined) tidy.name = name
  if (type !== undefined) tidy.type = type
  if (expression !== undefined) tidy.expression = expression
  const said = written(value.written)
  if (said !== undefined) tidy.written = said
  return Object.keys(tidy).length === 0 ? undefined : tidy
}

/** A member as written, kept: its line ends `\n`, trimmed; none when empty. */
const written = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\r\n?/g, '\n').trim()
  return trimmed === '' ? undefined : trimmed
}

/** The concerns a requirement frames as kept: each name on one line, trimmed, or a frame as written; none empty. */
export function tidySysmlFrames(value: unknown): SysmlFrame[] | undefined {
  if (!Array.isArray(value)) return undefined
  const rows = value.flatMap((row): SysmlFrame[] => {
    if (!isObject(row)) return line(row) === undefined ? [] : [line(row)!]
    const [name, said] = [line(row.name), written(row.written)]
    return name === undefined ? [] : [said === undefined ? name : { name, written: said }]
  })
  return rows.length === 0 ? undefined : rows
}

/** A stakeholder's or a concern's row as kept: its feature, and its member as written where it says more. */
export function tidySysmlRequirementRow(feature: SysmlFeature | undefined, value: unknown): SysmlStakeholderRow | undefined {
  if (feature === undefined) return undefined
  const said = isObject(value) ? written(value.written) : undefined
  return said === undefined ? feature : { ...feature, written: said }
}

/** The constraints of a requirement as kept: those that say something. */
export function tidySysmlConstraints(value: unknown): SysmlConstraint[] | undefined {
  if (!Array.isArray(value)) return undefined
  const rows = value.flatMap((row) => tidySysmlConstraint(row) ?? [])
  return rows.length === 0 ? undefined : rows
}

// --- a constraint as a row of the card and the form

/** A constraint of a requirement as its row says it: `fuelled : Fuelled { fuel > 0 }`, `{ mass <= 2000 }`; one that says more as it is written (`#goal g`). */
export function printSysmlConstraint(constraint: SysmlConstraint): string {
  if (constraint.written !== undefined) return printWritten(constraint.written)
  const head = [constraint.name, constraint.type !== undefined ? `: ${constraint.type}` : undefined].filter((piece) => piece !== undefined).join(' ')
  const body = constraint.expression !== undefined ? `{ ${constraint.expression} }` : ''
  return [head, body].filter((piece) => piece !== '').join(' ')
}

/**
 * A row as typed, read as a constraint: `name : Type { expression }`, each piece optional; a row
 * that is no name and type is taken as the expression alone (`mass <= 2000`).
 */
export function parseSysmlConstraint(row: string): SysmlConstraint | undefined {
  const trimmed = row.trim()
  if (trimmed === '') return undefined
  const brace = trimmed.indexOf('{')
  const [head, body] = brace >= 0 && trimmed.endsWith('}') ? [trimmed.slice(0, brace).trim(), trimmed.slice(brace)] : [trimmed, undefined]
  const named = /^(?:('(?:[^'\\]|\\.)*'|[A-Za-z_][A-Za-z0-9_]*)\s*)?(?::\s*([^{}]+?))?$/.exec(head)
  if (named === null || (head !== '' && named[1] === undefined && named[2] === undefined)) return tidySysmlConstraint({ expression: trimmed })
  return tidySysmlConstraint({ name: named[1], type: named[2], expression: body })
}

// --- the compartments of the card

/**
 * A member written whole as its row says it: what follows its keyword, its body (if any) as `{ … }`:
 * `:>> owner` of `stakeholder :>> owner;`, `concern c { … }` of `frame concern c { … }` with a doc in its body.
 */
function printWritten(text: string): string {
  const body = text.search(/[{;]/)
  const head = (body < 0 ? text : text.slice(0, body)).replace(/^\s*(?:stakeholder|concern|frame|(?:require|assume)(?:\s+constraint\b)?)\b\s*/, '').replace(/\s+/g, ' ').trim()
  return body >= 0 && text[body] === '{' ? `${head} { … }` : head
}

/** A stakeholder or a concern as its row says it: `se : 'Systems Engineer'`, `noise : Noise[0..1]`; one that says more as it is written. */
export function printSysmlRequirementRow(row: SysmlStakeholderRow): string {
  if (row.written !== undefined) return printWritten(row.written)
  return `${row.name}${row.type !== undefined ? ` : ${row.type}` : ''}${row.multiplicity !== undefined ? `[${row.multiplicity}]` : ''}`
}
const printRow = printSysmlRequirementRow

/** A concern framed as its row says it: its name as written; one that says more as it is written (`concern c { … }`). */
export function printSysmlFrame(frame: SysmlFrame): string {
  return typeof frame === 'string' ? frame : printWritten(frame.written)
}

/** The compartments "stakeholders", "concerns" and "frames" of a requirement or a case, those it has rows in. */
export function stakeholderCompartments(sysml: Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'>): { stakeholders: { name: string; rows: string[] }[]; concerns: { name: string; rows: string[] }[] } {
  return {
    stakeholders: sysml.stakeholders?.length ? [{ name: 'stakeholders', rows: sysml.stakeholders.map(printRow) }] : [],
    concerns: [
      ...(sysml.concerns?.length ? [{ name: 'concerns', rows: sysml.concerns.map(printRow) }] : []),
      ...(sysml.frames?.length ? [{ name: 'frames', rows: sysml.frames.map(printSysmlFrame) }] : []),
    ],
  }
}

/** The compartments a requirement or a constraint shows besides its attributes: its doc first, then the rest after them. */
export function requirementCompartments(sysml: SysmlRequirementParts & { metaclass: string; doc?: string }): { before: { name: string; rows: string[] }[]; after: { name: string; rows: string[] }[] } {
  if (!isRequirementMetaclass(sysml.metaclass)) return { before: [], after: [] }
  const before = [
    ...(sysml.doc !== undefined ? [{ name: 'doc', rows: [sysml.doc] }] : []),
    ...(sysml.subject !== undefined ? [{ name: 'subject', rows: [`${sysml.subject.name}${sysml.subject.type !== undefined ? ` : ${sysml.subject.type}` : ''}`] }] : []),
  ]
  const rows = stakeholderCompartments(sysml)
  const after = [
    ...rows.stakeholders,
    ...(sysml.require?.length ? [{ name: 'require constraints', rows: sysml.require.map(printSysmlConstraint) }] : []),
    ...(sysml.assume?.length ? [{ name: 'assume constraints', rows: sysml.assume.map(printSysmlConstraint) }] : []),
    ...rows.concerns,
    ...(sysml.expression !== undefined ? [{ name: 'expression', rows: [`{ ${sysml.expression} }`] }] : []),
  ]
  return { before, after }
}
