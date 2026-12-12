// SysML v2's interconnection view (SysML 4/10, #96), based on OMG SysML 2.0: connection, interface
// and flow definitions as boxes; connections, interfaces, bindings, flows and succession flows as
// lines between parts and ports. A line's end may name a nested feature, `vehicle.engine.fuelIn`:
// the line runs to the innermost box of that chain, and the chain is kept as written (`sourceChain`,
// `targetChain`), which UML 2.5.1 could not say (#44). The lists and tables of `model.ts` take what
// is here by one line each. Only types are imported from `model.ts`: it imports this file's values.
//
// Our own code, written from the specification's grammar and notation clauses (docs/agents/sysml.md).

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
}

const ENDS = ['sourceChain', 'targetChain'] as const satisfies readonly SysmlConnectionPart[]

/** The parts each line keeps, as UML's `CONNECTION_PARTS`. A binding is typed by nothing and carries nothing. */
export const INTERCONNECTION_CONNECTION_PARTS: Readonly<Record<InterconnectionLine, readonly SysmlConnectionPart[]>> = {
  ConnectionUsage: [...ENDS, 'type'],
  InterfaceUsage: [...ENDS, 'type'],
  BindingConnectorAsUsage: [...ENDS],
  FlowUsage: [...ENDS, 'type', 'item'],
  SuccessionFlowUsage: [...ENDS, 'type', 'item'],
}

const among = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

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
}

const partsOf = (metaclass: string): readonly SysmlConnectionPart[] => (isInterconnectionLine(metaclass) ? INTERCONNECTION_CONNECTION_PARTS[metaclass] : [])

const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)

/** What is wrong with the parts of a line's SysML data, in words; nothing when they are well formed. Only their form. */
export function interconnectionPartsProblem(sysml: Record<string, unknown>): string | undefined {
  const metaclass = String(sysml.metaclass)
  for (const part of Object.keys(PART_SAID) as (keyof SysmlInterconnectionParts)[]) {
    if (sysml[part] === undefined) continue
    if (!partsOf(metaclass).includes(part)) {
      const owners = INTERCONNECTION_LINES.filter((line) => INTERCONNECTION_CONNECTION_PARTS[line].includes(part))
      return `only ${owners.map((line) => `a ${lineWords(line)}`).join(' or ')} ${PART_SAID[part]}`
    }
    if (!said(sysml[part])) return `its ${part} is empty`
  }
  return undefined
}

/** A line's parts as the model keeps them: trimmed texts on one line, none empty, only those its metaclass has. */
export function tidyInterconnectionParts(metaclass: SysmlConnectionMetaclass, value: Record<string, unknown>): SysmlInterconnectionParts {
  const kept: SysmlInterconnectionParts = {}
  for (const part of partsOf(metaclass) as (keyof SysmlInterconnectionParts)[]) {
    const given = value[part]
    if (typeof given !== 'string') continue
    const trimmed = given.replace(/\s*[\r\n]+\s*/g, ' ').trim()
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
  if (sysml === undefined || !isInterconnectionLine(sysml.metaclass)) return undefined
  const declaration = [label, sysml.type !== undefined ? `: ${sysml.type}` : undefined].filter((word) => word !== undefined).join(' ')
  const words = [
    sysml.metaclass === 'InterfaceUsage' ? '«interface»' : sysml.metaclass === 'SuccessionFlowUsage' ? '«succession flow»' : undefined,
    sysml.metaclass === 'BindingConnectorAsUsage' ? '=' : undefined,
    declaration === '' ? undefined : declaration,
    sysml.item !== undefined ? `of ${sysml.item}` : undefined,
  ].filter((word) => word !== undefined)
  return words.length > 0 ? words.join(' ') : undefined
}
