import { SYSML_KEYWORDS } from './lexer'

// Fresh SysML v2 text from a plain description (SysML 3/10): packages, definitions and usages
// with their features, and relationships written as statements. Clean and idiomatic: 4 spaces
// deeper for each body, one element on a line, a blank line between the elements at the top, the
// members in the order given and the parts of a header in the order SysML v2 writes them:
//
//     abstract part def Vehicle :> Base {
//         doc /* A thing that moves. */
//         in attribute mass : Real[1] = 1500;
//     }
//
// What is written as text (a type, a multiplicity, a value, an end) is written as given: it is
// SysML v2 text, quoted where it needs quotes (`sysmlName`). Names of elements are names: the
// writer quotes them. `readSysmlMembers` reads the text back to the same description.

/** The definitions and usages the writer writes from a description, with their keywords. */
export const SYSML_WRITTEN_KEYWORDS = {
  Package: 'package',
  AttributeDefinition: 'attribute def',
  AttributeUsage: 'attribute',
  EnumerationDefinition: 'enum def',
  EnumerationUsage: 'enum',
  OccurrenceDefinition: 'occurrence def',
  OccurrenceUsage: 'occurrence',
  ItemDefinition: 'item def',
  ItemUsage: 'item',
  PartDefinition: 'part def',
  PartUsage: 'part',
  PortDefinition: 'port def',
  PortUsage: 'port',
  ConnectionDefinition: 'connection def',
  ConnectionUsage: 'connection',
  FlowDefinition: 'flow def',
  InterfaceDefinition: 'interface def',
  InterfaceUsage: 'interface',
  AllocationDefinition: 'allocation def',
  AllocationUsage: 'allocation',
  ActionDefinition: 'action def',
  ActionUsage: 'action',
  CalculationDefinition: 'calc def',
  CalculationUsage: 'calc',
  StateDefinition: 'state def',
  StateUsage: 'state',
  ConstraintDefinition: 'constraint def',
  ConstraintUsage: 'constraint',
  RequirementDefinition: 'requirement def',
  RequirementUsage: 'requirement',
  ConcernDefinition: 'concern def',
  ConcernUsage: 'concern',
  CaseDefinition: 'case def',
  CaseUsage: 'case',
  AnalysisCaseDefinition: 'analysis def',
  AnalysisCaseUsage: 'analysis',
  VerificationCaseDefinition: 'verification def',
  VerificationCaseUsage: 'verification',
  UseCaseDefinition: 'use case def',
  UseCaseUsage: 'use case',
  // A part usage owned as an actor of its case (SysML 7/10): the grammar's ActorUsage.
  ActorUsage: 'actor',
  ViewDefinition: 'view def',
  ViewUsage: 'view',
  ViewpointDefinition: 'viewpoint def',
  ViewpointUsage: 'viewpoint',
  RenderingDefinition: 'rendering def',
  RenderingUsage: 'rendering',
  MetadataDefinition: 'metadata def',
} as const satisfies Record<string, string>

export type SysmlWrittenMetaclass = keyof typeof SYSML_WRITTEN_KEYWORDS

/** A package, a definition or a usage. Fields left out are not written. */
export interface SysmlElementDescription {
  kind: 'element'
  metaclass: SysmlWrittenMetaclass
  /** Unquoted: the writer quotes it. */
  name?: string
  /** `<'id'>`, unquoted. */
  shortName?: string
  isAbstract?: boolean
  direction?: 'in' | 'out' | 'inout'
  /** What a usage is typed by (`:`), as written: `Vehicles::Engine`. */
  type?: string
  /** `: ~FuelPort`. */
  isConjugated?: boolean
  /** As written, with or without brackets: `[0..*]`. */
  multiplicity?: string
  /** `:>`, as written: what a definition specializes, what a usage subsets. */
  specializes?: string[]
  /** `:>>`, as written. */
  redefines?: string[]
  /** `= …`, the expression as written: `1500 [kg]`. */
  value?: string
  /** Its documentation, `doc /* … *\/`, written as its first member. */
  doc?: string
  members?: SysmlMemberDescription[]
}

/**
 * A relationship written as a statement, between two ends as written (`engine.fuelIn`):
 * `connect source to target;`, `bind source = target;`, `allocate source to target;`,
 * `flow source to target;`, `first source then target;`, `satisfy target by source;` (the source
 * satisfies the requirement target), `dependency source to target;` (qualified names only, no
 * feature chains).
 */
export interface SysmlRelationshipDescription {
  kind: 'relationship'
  relationship: 'connect' | 'bind' | 'allocate' | 'flow' | 'succession' | 'satisfy' | 'dependency'
  source: string
  target: string
}

/** Anything else, kept as its SysML v2 text: one element, written from the start of its line, its lines after the first indented as they should be relative to it. */
export interface SysmlTextMemberDescription {
  kind: 'text'
  text: string
}

export type SysmlMemberDescription = SysmlElementDescription | SysmlRelationshipDescription | SysmlTextMemberDescription

export interface SysmlWriteOptions {
  /** The line end, `\n` unless said otherwise. */
  eol?: string
}

/** A name as SysML v2 writes it: as it is when it is a basic name, else in single quotes. */
export function sysmlName(name: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !SYSML_KEYWORDS.has(name)) return name
  return `'${escape(name, "'")}'`
}

/** A qualified name as SysML v2 writes it: each name quoted as needed, joined by `::`. */
export function sysmlQualifiedName(names: string[]): string {
  return names.map(sysmlName).join('::')
}

/** A string as SysML v2 writes it, in double quotes. */
export function sysmlString(value: string): string {
  return `"${escape(value, '"')}"`
}

const ESCAPED: Record<string, string> = { '\b': 'b', '\t': 't', '\n': 'n', '\f': 'f', '\r': 'r', '\v': 'v' }

function escape(text: string, quote: string): string {
  let out = ''
  for (const c of text) {
    if (c === '\\' || c === quote) out += `\\${c}`
    else if (ESCAPED[c] !== undefined) out += `\\${ESCAPED[c]}`
    else out += c
  }
  return out
}

/**
 * The text of a comment, `/* … *\/`: on one line, or a line for each of its lines, each starting
 * with ` * `. Its text is trimmed, as SysML v2 reads it, and a `*\/` in it becomes `* /`.
 */
export function sysmlComment(body: string, eol = '\n'): string {
  const lines = body.trim().replace(/\*\//g, '* /').split(/\r\n|\r|\n/)
  if (lines.length === 1) return `/* ${lines[0]} */`
  return ['/*', ...lines.map((line) => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`)), ' */'].join(eol)
}

/** A multiplicity in brackets. */
export function sysmlMultiplicity(multiplicity: string): string {
  const trimmed = multiplicity.trim()
  return trimmed.startsWith('[') ? trimmed : `[${trimmed}]`
}

/** The header of an element: everything before its body. */
export function sysmlHeader(element: SysmlElementDescription): string {
  const words: string[] = []
  if (element.direction !== undefined) words.push(element.direction)
  if (element.isAbstract === true) words.push('abstract')
  words.push(SYSML_WRITTEN_KEYWORDS[element.metaclass])
  if (element.shortName !== undefined) words.push(`<${sysmlName(element.shortName)}>`)
  if (element.name !== undefined) words.push(sysmlName(element.name))
  let header = words.join(' ')
  if (element.type !== undefined) header += ` : ${element.isConjugated === true ? '~' : ''}${element.type}`
  if (element.multiplicity !== undefined) {
    const declared = element.name !== undefined || element.shortName !== undefined || element.type !== undefined
    header += `${declared ? '' : ' '}${sysmlMultiplicity(element.multiplicity)}`
  }
  if (element.specializes !== undefined && element.specializes.length > 0) header += ` :> ${element.specializes.join(', ')}`
  if (element.redefines !== undefined && element.redefines.length > 0) header += ` :>> ${element.redefines.join(', ')}`
  if (element.value !== undefined) header += ` = ${element.value}`
  return header
}

/** A relationship statement, `connect a to b;`. */
export function sysmlStatement(relationship: SysmlRelationshipDescription): string {
  const { source, target } = relationship
  switch (relationship.relationship) {
    case 'connect':
      return `connect ${source} to ${target};`
    case 'bind':
      return `bind ${source} = ${target};`
    case 'allocate':
      return `allocate ${source} to ${target};`
    case 'flow':
      return `flow ${source} to ${target};`
    case 'succession':
      return `first ${source} then ${target};`
    case 'satisfy':
      return `satisfy ${target} by ${source};`
    case 'dependency':
      return `dependency ${source} to ${target};`
  }
}

/** One member as text, its first line not indented, the lines after it 4 spaces deeper for each body. */
export function writeSysmlMember(member: SysmlMemberDescription, options: SysmlWriteOptions = {}): string {
  return lines(member, '').join(options.eol ?? '\n')
}

/** A SysML v2 text of the members, at the top of the file: a blank line between them, a line end after the last. */
export function writeSysml(members: SysmlMemberDescription[], options: SysmlWriteOptions = {}): string {
  const eol = options.eol ?? '\n'
  if (members.length === 0) return ''
  return members.map((member) => lines(member, '').join(eol)).join(eol + eol) + eol
}

const INDENT = '    '

function lines(member: SysmlMemberDescription, indent: string): string[] {
  switch (member.kind) {
    case 'text':
      return member.text.split(/\r\n|\r|\n/).map((line) => (line.trim() === '' ? '' : indent + line))
    case 'relationship':
      return [indent + sysmlStatement(member)]
    case 'element': {
      const header = indent + sysmlHeader(member)
      const inner: string[] = []
      if (member.doc !== undefined) {
        const [first, ...rest] = `doc ${sysmlComment(member.doc)}`.split('\n')
        inner.push(indent + INDENT + first!, ...rest.map((line) => indent + INDENT + line))
      }
      for (const child of member.members ?? []) inner.push(...lines(child, indent + INDENT))
      if (inner.length === 0) return [`${header};`]
      return [`${header} {`, ...inner, `${indent}}`]
    }
  }
}
