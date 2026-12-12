import { isSysmlToken, printSysml } from './cst'
import { JUNCTION_END, isInterconnectionFlow, isInterconnectionJunction, isInterconnectionLine, tidyInterconnectionParts } from '../interconnection'
import type { InterconnectionDefinition, SysmlInterconnectionParts } from '../interconnection'
import type { SysmlNode } from './cst'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlConnection } from '../model'

// The interconnection view read from SysML v2 text (SysML 4/10, #96), for the import and for the
// export's comparison of a text with its diagram (`exportInterconnection.ts`):
//
// - A connection, interface or flow definition is a box, as a part def is (`INTERCONNECTION_BOXES`).
// - `connect a.p to b.q;`, `interface a.p to b.q;`, `bind a = b;`, `flow of Fuel from a to b;` and
//   `succession flow …` are lines, each from the box of its first end to the box of its second, with
//   its name as the line's label, its type and a flow's item. An end's box is the innermost box of
//   its feature chain, each step a box inside the one before; the chain is kept as written
//   (`sourceChain`, `targetChain`), so a step that goes on into a part's type (`engine.fuelIn`, where
//   `fuelIn` is a port of the part def `Engine`) stays in the text and the line runs to `engine`.
// - What a line has no place for stays kept text: a statement with members, a name of its own on
//   an end (`[1] a ::> x`), a multiplicity, a value, a modifier, a short name, a message, and an end
//   whose first step is no box (the standard library's, an action).
// - A connection or an interface of more than two ends, `connect (a.p, b.q, c.r)`, that says no more
//   than its name, its type and its ends is a box, its junction (`isJunctionStatement`), with a line
//   to each end (`junctionEnds`), each keeping its chain.

/** The definitions of the interconnection view, each a box of its metaclass (`import.ts` `BOXES`). */
export const INTERCONNECTION_BOXES: Readonly<Record<InterconnectionDefinition, InterconnectionDefinition>> = {
  ConnectionDefinition: 'ConnectionDefinition',
  InterfaceDefinition: 'InterfaceDefinition',
  FlowDefinition: 'FlowDefinition',
}

/** A line of the interconnection view as read: between the ids of two boxes. */
export interface InterconnectionRead {
  from: string
  to: string
  label?: string
  sysml: SysmlConnection
}

const END_KINDS = new Set(['ConnectorEnd', 'FlowEnd'])

const nodesOf = (node: SysmlNode, kind: (kind: string) => boolean): SysmlNode[] => node.children.filter((child): child is SysmlNode => !isSysmlToken(child) && kind(child.kind))

/** Whether an end says its chain alone: no multiplicity, no name of its own before `::>`. */
function bareEnd(end: SysmlNode): boolean {
  const parts = end.children.filter((child) => !isSysmlToken(child) || child.kind !== 'whitespace')
  return parts.length === 1 && !isSysmlToken(parts[0]!)
}

/** Whether a statement says no more than a line keeps: its name, its type, a flow's item, two ends. */
function isLineStatement(element: SysmlTextElement): boolean {
  return isInterconnectionLine(element.metaclass) && saysOnly(element, 2)
}

/**
 * Whether a statement is a connection or an interface of more than two ends, `connect (a, b, c)`,
 * that says no more than its junction keeps: its name, its type, its ends.
 */
export function isJunctionStatement(element: SysmlTextElement): boolean {
  return isInterconnectionJunction(element.metaclass) && nodesOf(element.node, (kind) => kind === 'ConnectorEnd').length > 2 && saysOnly(element, undefined)
}

/** Whether a statement says no more than its name, its type, a flow's item and ends that are chains alone: two, or (undefined) any number. */
function saysOnly(element: SysmlTextElement, count: number | undefined): boolean {
  const { modifiers } = element
  const ends = nodesOf(element.node, (kind) => END_KINDS.has(kind))
  const flow = isInterconnectionFlow(element.metaclass)
  const endCount = count ?? ends.length
  return (
    !nodesOf(element.node, (kind) => kind === 'MessageEvent').length &&
    ends.length === endCount &&
    ends.every(bareEnd) &&
    element.members.length === 0 &&
    element.shortName === undefined &&
    element.visibility === undefined &&
    element.membership === undefined &&
    !element.afterThen &&
    element.multiplicity === undefined &&
    element.value === undefined &&
    modifiers.direction === undefined &&
    !Object.entries(modifiers).some(([flag, set]) => flag !== 'direction' && set === true) &&
    element.references.filter((reference) => reference.role === 'end').length === endCount &&
    element.references.filter((reference) => reference.role === 'typing').length <= 1 &&
    element.references.every(
      (reference) => reference.role === 'end' || (reference.role === 'typing' && !reference.conjugated) || (flow && reference.role === 'payload'),
    )
  )
}

/** Whether an element stands in another, however deep: a step `Engine::fuelIn` of a chain stands in the step before it. */
function within(element: SysmlTextElement, owner: SysmlTextElement): boolean {
  for (let at = element.owner; at !== undefined; at = at.owner) if (at === owner) return true
  return false
}

/**
 * The box an end runs to: the innermost box of its chain, each step a box that stands in the step
 * before. Undefined when its first step is no box.
 */
function endBox(document: SysmlTextDocument, reference: SysmlTextReference, idOf: (element: SysmlTextElement) => string | undefined): string | undefined {
  let box: string | undefined
  let before: SysmlTextElement | undefined
  for (const step of document.resolveSteps(reference)) {
    const id = step === undefined ? undefined : idOf(step)
    if (step === undefined || id === undefined || (before !== undefined && !within(step, before))) break
    box = id
    before = step
  }
  return box
}

/**
 * A statement of the text as the line it is, between the boxes `idOf` gives the elements; undefined
 * where the text says more than a line keeps, or an end is no box: then it is kept as its text.
 */
export function readInterconnection(element: SysmlTextElement, document: SysmlTextDocument, idOf: (element: SysmlTextElement) => string | undefined): InterconnectionRead | undefined {
  if (!isLineStatement(element)) return undefined
  const [source, target] = element.references.filter((reference) => reference.role === 'end') as [SysmlTextReference, SysmlTextReference]
  const [from, to] = [endBox(document, source, idOf), endBox(document, target, idOf)]
  if (from === undefined || to === undefined) return undefined
  const payload = nodesOf(element.node, (kind) => kind === 'Payload')[0]
  const parts: SysmlInterconnectionParts = {
    sourceChain: source.text,
    targetChain: target.text,
    type: element.references.find((reference) => reference.role === 'typing')?.text,
    item: payload === undefined ? undefined : printSysml(payload).replace(/^\s*of\b/, ''),
  }
  const metaclass = element.metaclass as SysmlConnection['metaclass']
  return { from, to, ...(element.name !== undefined && { label: element.name }), sysml: { metaclass, ...tidyInterconnectionParts(metaclass, parts as Record<string, unknown>) } }
}

/** The ends of a junction as read: the box each runs to, and its chain as written. Undefined where an end is no box: then the statement is kept as its text. */
export function junctionEnds(element: SysmlTextElement, document: SysmlTextDocument, idOf: (element: SysmlTextElement) => string | undefined): { to: string; chain: string }[] | undefined {
  const ends = element.references.filter((reference) => reference.role === 'end').map((reference) => ({ to: endBox(document, reference, idOf), chain: reference.text }))
  return ends.every((end) => end.to !== undefined) ? (ends as { to: string; chain: string }[]) : undefined
}

/** The lines from a junction to its ends, in the order of the text. */
export function junctionLines(junction: string, ends: readonly { to: string; chain: string }[]): InterconnectionRead[] {
  return ends.map((end) => ({ from: junction, to: end.to, sysml: { metaclass: JUNCTION_END, targetChain: end.chain } }))
}
