// SysML v2's interconnection view (SysML 4/10, #96), based on OMG SysML 2.0: connection, interface
// and flow definitions as boxes; connections, interfaces, bindings, flows and succession flows as
// lines between parts and ports. A line's end may name a nested feature, `vehicle.engine.fuelIn`:
// the line runs to the innermost box of that chain, and the chain is kept as written (`sourceChain`,
// `targetChain`), which UML 2.5.1 could not say (#44). The lists and tables of `model.ts` take what
// is here by one line each. Only types are imported from `model.ts`: it imports this file's values.
//
// Our own code, written from the specification's grammar and notation clauses (docs/agents/sysml.md).

import type { Size } from '../diagram/workspace'
import type { SysmlConnectionMetaclass, SysmlConnectionPart, SysmlElementPart } from './model'

/** The definitions of the interconnection view: drawn with square corners, as every definition. */
export const INTERCONNECTION_DEFINITIONS = ['ConnectionDefinition', 'InterfaceDefinition', 'FlowDefinition'] as const
export type InterconnectionDefinition = (typeof INTERCONNECTION_DEFINITIONS)[number]

/**
 * The lines of the interconnection view: `connect a.p to b.q`, `interface a.p to b.q`, `bind a = b`,
 * `flow of Fuel from a to b`, `succession flow of Fuel from a to b`. Each runs from the end written
 * first to the one written second; a flow's is the way its item flows.
 */
export const INTERCONNECTION_LINES = ['ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage', 'FlowUsage', 'SuccessionFlowUsage'] as const
export type InterconnectionLine = (typeof INTERCONNECTION_LINES)[number]

/** The flows among them: drawn with an arrow the way the item flows, the item said on the line. */
export const INTERCONNECTION_FLOWS: readonly InterconnectionLine[] = ['FlowUsage', 'SuccessionFlowUsage']

/** The keyword SysML v2 writes for each definition. */
export const INTERCONNECTION_KEYWORD: Readonly<Record<InterconnectionDefinition, string>> = {
  ConnectionDefinition: 'connection def',
  InterfaceDefinition: 'interface def',
  FlowDefinition: 'flow def',
}

/**
 * A connection or an interface of more than two ends, `connect (a.p, b.q, c.r)`, drawn as UML draws
 * an n-ary association: a small diamond, its junction, with a line to each end
 * (`EndFeatureMembership`). The junction is a box of the connection's metaclass, a usage, in its
 * context; its name and type are the connection's. A connection of two ends stays a line.
 */
const among = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

export const INTERCONNECTION_JUNCTIONS = ['ConnectionUsage', 'InterfaceUsage'] as const
export type InterconnectionJunction = (typeof INTERCONNECTION_JUNCTIONS)[number]

/** The keyword of a junction, which also names one that has no name of its own. */
export const JUNCTION_KEYWORD: Readonly<Record<InterconnectionJunction, string>> = {
  ConnectionUsage: 'connection',
  InterfaceUsage: 'interface',
}

/** What a junction keeps: its type, its multiplicity, the flows it carries, and where it was read from. */
export const JUNCTION_PARTS: Readonly<Record<InterconnectionJunction, readonly SysmlElementPart[]>> = {
  ConnectionUsage: ['type', 'multiplicity', 'flows', 'origin', 'unmapped', 'inherited'],
  InterfaceUsage: ['type', 'multiplicity', 'flows', 'origin', 'unmapped', 'inherited'],
}

/**
 * A flow an n-ary connection carries in its body, between two of its ends, which it names by their
 * names (`flow of Fuel from s.self to d.self;`, the ends `s ::> a.x` and `d ::> b.y`): an end's name
 * is the label of the junction's line to it. Drawn on the lines to those two ends. Never a message:
 * a named end is a reference, no occurrence, and the pilot refuses a message between two ("Must
 * reference an occurrence", tried 2026-12-12).
 */
export interface SysmlJunctionFlow extends Omit<SysmlLineFlow, 'isReversed' | 'kind'> {
  kind: 'flow'
  /** The name of the end it runs from. */
  from: string
  /** The name of the end it runs to. */
  to: string
}

/** What a junction says beyond its metaclass and what every usage says. */
export interface SysmlJunctionParts {
  /** The flows and messages it carries, in order. Absent when it carries none. */
  flows?: SysmlJunctionFlow[]
}

/** The size of a junction's card on any view: its diamond. */
export const JUNCTION_SIZE: Size = { width: 32, height: 32 }

/** Whether a box's metaclass is a junction of an n-ary connection. */
export function isInterconnectionJunction(metaclass: unknown): metaclass is InterconnectionJunction {
  return among(INTERCONNECTION_JUNCTIONS, metaclass)
}

/** The line from a junction to one of its ends: SysML 2.0's membership of an end feature, its chain as written in `targetChain`. */
export const JUNCTION_END = 'EndFeatureMembership' as const

/** What a definition of the interconnection view keeps: as a part def, its ends among its ports. */
const DEFINITION_PARTS = ['isAbstract', 'shortName', 'doc', 'attributes', 'ports', 'origin', 'unmapped'] as const satisfies readonly SysmlElementPart[]

export const INTERCONNECTION_ELEMENT_PARTS: Readonly<Record<InterconnectionDefinition, readonly SysmlElementPart[]>> = {
  ConnectionDefinition: DEFINITION_PARTS,
  InterfaceDefinition: DEFINITION_PARTS,
  FlowDefinition: DEFINITION_PARTS,
}

/** What a line of the interconnection view says beyond its metaclass. Its name is the line's label. */
export interface SysmlInterconnectionParts {
  /**
   * Its first end as written, a feature chain from where the line is written (its context):
   * `vehicle.engine.fuelIn`. The line runs from the innermost box of the chain; the rest of the
   * chain (a feature its type has, not a box) is kept here. Absent: the export names the box.
   */
  sourceChain?: string
  /** Its second end as written, the same way. */
  targetChain?: string
  /** What it is typed by, as written: a connection def, an interface def, a flow def (`: FuelLine`). */
  type?: string
  /** Of a flow: what flows, as written after `of`: `Fuel`, `fuel : Fuel`. */
  item?: string
  /** Of a junction's line to an end: the end's multiplicity, as written in its brackets (`[1] s ::> a.x`): `1`. Its name is the line's label. */
  multiplicity?: string
  /**
   * Of a connection or an interface: the flows and messages in its body, in order (`flow of Fuel
   * from a.x to b.y;`), each drawn on the line the way it runs. Absent when it carries none.
   */
  flows?: SysmlLineFlow[]
  /**
   * The id of the line of its owner's definition it stands for (`inherited.ts`): a line between the
   * parts a usage inherits, kept by the model, never written into the text. Absent on a line of its own.
   */
  inherited?: string
}

/** A flow or a message a connection or an interface carries, in its body: on its line, the way it runs. */
export interface SysmlLineFlow {
  /** `flow of Fuel from a to b`, or `message of Ping from a to b`. */
  kind: 'flow' | 'message'
  /** Its name, as written: `fuel`. */
  name?: string
  /** What it is typed by, as written: a flow def. */
  type?: string
  /** What it carries, as written after `of`: `Fuel`, `fuel : Fuel`. */
  item?: string
  /** It runs from the line's target to its source. `true` only when set. */
  isReversed?: true
  /**
   * Its statement as the text it was read from writes it (`flow of Fuel from a.x.fuel to b.y.fuel;`):
   * the export writes it so again where it writes the line anew. Absent for one drawn: written from
   * its parts, between the ends of its line.
   */
  text?: string
}

/** What a line carries: a flow or a message. */
export const LINE_FLOW_KINDS = ['flow', 'message'] as const

const ENDS = ['sourceChain', 'targetChain'] as const satisfies readonly SysmlConnectionPart[]

/** Every connection metaclass of the interconnection view: its lines, and the line from a junction to an end. */
export const INTERCONNECTION_CONNECTIONS = [...INTERCONNECTION_LINES, JUNCTION_END] as const
export type InterconnectionConnection = (typeof INTERCONNECTION_CONNECTIONS)[number]

/** The parts each line keeps, as UML's `CONNECTION_PARTS`. A binding is typed by nothing and carries nothing; a junction's end keeps its chain. */
export const INTERCONNECTION_CONNECTION_PARTS: Readonly<Record<InterconnectionConnection, readonly SysmlConnectionPart[]>> = {
  ConnectionUsage: [...ENDS, 'type', 'flows', 'inherited'],
  InterfaceUsage: [...ENDS, 'type', 'flows', 'inherited'],
  BindingConnectorAsUsage: [...ENDS, 'inherited'],
  FlowUsage: [...ENDS, 'type', 'item', 'inherited'],
  SuccessionFlowUsage: [...ENDS, 'type', 'item', 'inherited'],
  EndFeatureMembership: ['targetChain', 'multiplicity', 'inherited'],
}

export function isInterconnectionLine(metaclass: unknown): metaclass is InterconnectionLine {
  return among(INTERCONNECTION_LINES, metaclass)
}

export function isInterconnectionFlow(metaclass: unknown): boolean {
  return among(INTERCONNECTION_FLOWS, metaclass)
}

const PART_SAID: Record<keyof SysmlInterconnectionParts, string> = {
  sourceChain: 'has a source chain',
  targetChain: 'has a target chain',
  type: 'has a type',
  item: 'has an item',
  multiplicity: 'has a multiplicity',
  flows: 'carries flows',
  inherited: 'is inherited',
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What is wrong with the flows a line carries, in words; nothing when they are well formed. */
function flowsProblem(flows: unknown): string | undefined {
  if (!Array.isArray(flows)) return 'its flows are no list'
  for (const flow of flows) {
    if (!isObject(flow) || !among(LINE_FLOW_KINDS, flow.kind)) return 'a flow it carries is no flow and no message'
    for (const part of ['name', 'type', 'item'] as const) if (flow[part] !== undefined && !said(flow[part])) return `a flow it carries has an empty ${part}`
    if (flow.isReversed !== undefined && flow.isReversed !== true) return 'a flow it carries has an isReversed that is not true'
    if (flow.text !== undefined && (typeof flow.text !== 'string' || flow.text.trim() === '')) return 'a flow it carries has an empty text'
  }
  return undefined
}

/** The flows a line carries as the model keeps them: each a flow or a message, its texts trimmed, an empty one none; none at all absent. */
function tidyLineFlows(value: unknown): SysmlLineFlow[] | undefined {
  if (!Array.isArray(value)) return undefined
  const one = (text: unknown) => (typeof text === 'string' && text.replace(/\s*[\r\n]+\s*/g, ' ').trim() !== '' ? text.replace(/\s*[\r\n]+\s*/g, ' ').trim() : undefined)
  const flows = value.flatMap((flow): SysmlLineFlow[] => {
    if (!isObject(flow) || !among(LINE_FLOW_KINDS, flow.kind)) return []
    const [name, type, item] = [one(flow.name), one(flow.type), one(flow.item)]
    const text = typeof flow.text === 'string' && flow.text.trim() !== '' ? flow.text : undefined
    return [{ kind: flow.kind, ...(name !== undefined && { name }), ...(type !== undefined && { type }), ...(item !== undefined && { item }), ...(flow.isReversed === true && { isReversed: true as const }), ...(text !== undefined && { text }) }]
  })
  return flows.length > 0 ? flows : undefined
}

const isConnection = (metaclass: unknown): metaclass is InterconnectionConnection => among(INTERCONNECTION_CONNECTIONS, metaclass)
const partsOf = (metaclass: string): readonly SysmlConnectionPart[] => (isConnection(metaclass) ? INTERCONNECTION_CONNECTION_PARTS[metaclass] : [])

const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)

/** What is wrong with the parts of a line's SysML data, in words; nothing when they are well formed. Only their form. */
export function interconnectionPartsProblem(sysml: Record<string, unknown>): string | undefined {
  const metaclass = String(sysml.metaclass)
  for (const part of Object.keys(PART_SAID) as (keyof SysmlInterconnectionParts)[]) {
    if (sysml[part] === undefined) continue
    if (!partsOf(metaclass).includes(part)) {
      const owners = INTERCONNECTION_CONNECTIONS.filter((line) => INTERCONNECTION_CONNECTION_PARTS[line].includes(part))
      const words = (line: InterconnectionConnection) => (line === JUNCTION_END ? 'connection end' : lineWords(line))
      return `only ${owners.map((line) => `${/^[aeiou]/.test(words(line)) ? 'an' : 'a'} ${words(line)}`).join(' or ')} ${PART_SAID[part]}`
    }
    if (part === 'flows') {
      const problem = flowsProblem(sysml.flows)
      if (problem !== undefined) return problem
    } else if (!said(sysml[part])) return `its ${part} is empty`
  }
  return undefined
}

/** A line's parts as the model keeps them: trimmed texts on one line, none empty, only those its metaclass has. */
export function tidyInterconnectionParts(metaclass: SysmlConnectionMetaclass, value: Record<string, unknown>): SysmlInterconnectionParts {
  const kept: SysmlInterconnectionParts = {}
  for (const part of partsOf(metaclass) as (keyof SysmlInterconnectionParts)[]) {
    if (part === 'flows') {
      const flows = tidyLineFlows(value.flows)
      if (flows !== undefined) kept.flows = flows
      continue
    }
    const given = value[part]
    if (typeof given !== 'string') continue
    let trimmed = given.replace(/\s*[\r\n]+\s*/g, ' ').trim()
    // A multiplicity as the model keeps a usage's: without its brackets, `0..1`.
    if (part === 'multiplicity') trimmed = (/^\[(.*)\]$/.exec(trimmed)?.[1] ?? trimmed).trim().replace(/\s*\.\.\s*/g, '..')
    if (trimmed !== '') kept[part] = trimmed
  }
  return kept
}

/** A line's metaclass in words: "connection", "binding", "succession flow". */
export function lineWords(metaclass: InterconnectionLine): string {
  return LINE_WORDS[metaclass]
}

const LINE_WORDS: Readonly<Record<InterconnectionLine, string>> = {
  ConnectionUsage: 'connection',
  InterfaceUsage: 'interface',
  BindingConnectorAsUsage: 'binding',
  FlowUsage: 'flow',
  SuccessionFlowUsage: 'succession flow',
}

/**
 * What a line of the interconnection view says on the canvas and in the picture, its name (the
 * line's label) among it, as SysML's notation labels it: an interface or a succession flow its
 * keyword, a binding `=`, then its declaration `fuelLine : FuelLine`, then a flow's item `of Fuel`.
 * Undefined for a plain connection with no name, and for a line of another metaclass.
 */
export function interconnectionLabel(label: string | undefined, sysml: ({ metaclass: string } & SysmlInterconnectionParts) | undefined): string | undefined {
  // A junction's line to an end: the end's multiplicity, then its name, as written: `[1] s`.
  if (sysml?.metaclass === JUNCTION_END) return [sysml.multiplicity === undefined ? undefined : `[${sysml.multiplicity}]`, label].filter((word) => word !== undefined).join(' ') || undefined
  if (sysml === undefined || !isInterconnectionLine(sysml.metaclass)) return undefined
  const declaration = [label, sysml.type !== undefined ? `: ${sysml.type}` : undefined].filter((word) => word !== undefined).join(' ')
  const words = [
    sysml.metaclass === 'InterfaceUsage' ? '«interface»' : sysml.metaclass === 'SuccessionFlowUsage' ? '«succession flow»' : undefined,
    sysml.metaclass === 'BindingConnectorAsUsage' ? '=' : undefined,
    declaration === '' ? undefined : declaration,
    sysml.item !== undefined ? `of ${sysml.item}` : undefined,
  ].filter((word) => word !== undefined)
  // The flows and messages it carries, after it: `hose; flow of Fuel; message of Ping`.
  const carried = (sysml.flows ?? []).map(flowWords)
  const parts = [words.length > 0 ? words.join(' ') : undefined, ...carried].filter((word) => word !== undefined)
  return parts.length > 0 ? parts.join('; ') : undefined
}

/** A flow a line carries in words, as SysML declares it: `flow fuel : FuelFlow of Fuel`, `message of Ping`. */
export function flowWords(flow: SysmlLineFlow): string {
  const declaration = [flow.name, flow.type !== undefined ? `: ${flow.type}` : undefined].filter((word) => word !== undefined).join(' ')
  return [flow.kind, declaration === '' ? undefined : declaration, flow.item !== undefined ? `of ${flow.item}` : undefined].filter((word) => word !== undefined).join(' ')
}

/**
 * What a junction says beside its diamond (SysML 4/10): an interface its keyword, then its name
 * where it has one of its own and its type, `hub : Hub`. Empty for a connection of neither.
 */
export function junctionTitle(name: string, sysml: { metaclass: string; type?: string; multiplicity?: string } & SysmlJunctionParts): string {
  if (!isInterconnectionJunction(sysml.metaclass)) return name
  const own = name !== JUNCTION_KEYWORD[sysml.metaclass] ? name : undefined
  const declaration = [own, sysml.type !== undefined ? `: ${sysml.type}` : undefined].filter((word) => word !== undefined).join(' ') + (sysml.multiplicity !== undefined ? `[${sysml.multiplicity}]` : '')
  const title = [sysml.metaclass === 'InterfaceUsage' ? '«interface»' : undefined, declaration === '' ? undefined : declaration].filter((word) => word !== undefined).join(' ')
  // The flows and messages it carries, after it, as a line says its own: `hub : Hub; flow of Fuel`.
  return [title === '' ? undefined : title, ...(sysml.flows ?? []).map(flowWords)].filter((word) => word !== undefined).join('; ')
}

/**
 * The flows a junction carries as drawn on its line to one end, named as the line is labelled: a
 * flow from that end runs toward the diamond (`isReversed`, the line running from the junction to
 * the end), one to it away from it. None for an end of no name.
 */
export function junctionEndFlows(junction: { metaclass: string } & SysmlJunctionParts | undefined, end: string | undefined): SysmlLineFlow[] {
  if (junction === undefined || end === undefined || !isInterconnectionJunction(junction.metaclass)) return []
  return (junction.flows ?? []).flatMap(({ from, to, text: _text, ...flow }): SysmlLineFlow[] => (from === end ? [{ ...flow, isReversed: true }] : to === end ? [flow] : []))
}

/** What is wrong with the flows a junction carries, in words; nothing when they are well formed. */
export function junctionFlowsProblem(flows: unknown): string | undefined {
  if (flows === undefined) return undefined
  const problem = flowsProblem(Array.isArray(flows) ? flows.map((flow) => (isObject(flow) ? { ...flow, from: undefined, to: undefined } : flow)) : flows)
  if (problem !== undefined) return problem
  if ((flows as Record<string, unknown>[]).some((flow) => flow.kind !== 'flow')) return 'a message is no flow a junction carries'
  return (flows as Record<string, unknown>[]).some((flow) => !said(flow.from) || !said(flow.to)) ? 'a flow it carries names no end it runs to' : undefined
}

/** The flows a junction carries as the model keeps them: each a flow (of no kind said, a flow; a message none) between two ends it names; none at all absent. */
export function tidyJunctionFlows(value: unknown): SysmlJunctionFlow[] | undefined {
  if (!Array.isArray(value)) return undefined
  const flows = value.flatMap((flow): SysmlJunctionFlow[] => {
    if (!isObject(flow) || (flow.kind !== undefined && flow.kind !== 'flow') || typeof flow.from !== 'string' || typeof flow.to !== 'string' || flow.from.trim() === '' || flow.to.trim() === '') return []
    const [line] = tidyLineFlows([{ ...flow, kind: 'flow' }]) ?? []
    if (line === undefined) return []
    const { isReversed: _way, kind: _kind, ...rest } = line
    return [{ kind: 'flow', ...rest, from: flow.from.trim(), to: flow.to.trim() }]
  })
  return flows.length > 0 ? flows : undefined
}
