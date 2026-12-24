import { isSysmlToken, printSysml } from './cst'
import { JUNCTION_END, isInterconnectionFlow, isInterconnectionJunction, isInterconnectionLine, tidyInterconnectionParts } from '../interconnection'
import type { InterconnectionDefinition, SysmlInterconnectionParts, SysmlJunctionFlow, SysmlLineFlow } from '../interconnection'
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
// - The flows and messages in the body of a connection or an interface (`flow of Fuel from a.x to
//   b.y;`) are the line's (`flows`), each the way it runs: its ends the line's, or features of them
//   (`a.x.fuel`), forwards or back. Each keeps its text, which the export writes again. A body with
//   anything else, or a flow between other ends, keeps the statement as text.
// - A connection or an interface of more than two ends, `connect (a.p, b.q, c.r)`, that says no more
//   than its name, its type, its multiplicity and its ends is a box, its junction
//   (`isJunctionStatement`), with a line to each end (`junctionEnds`), each keeping its chain, and
//   the end's name (`s ::> a.p`, the line's label) and multiplicity (`[1] s ::> a.p`). Its body may
//   carry flows between ends it names by their names (`flow of Fuel from s.self to d.self;`, also
//   after its own name, `hub.s.fuel`): the junction's (`junctionFlows`); a message keeps it text.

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

/** Whether a statement says no more than a line keeps: its name, its type, a flow's item, two ends; a connection's or an interface's body the flows and messages it carries. */
function isLineStatement(element: SysmlTextElement): boolean {
  const carries = element.metaclass === 'ConnectionUsage' || element.metaclass === 'InterfaceUsage'
  return isInterconnectionLine(element.metaclass) && saysOnly(element, 2, carries ? element.members.every(isCarried) : element.members.length === 0)
}

/** Whether a member of a connection's body is a flow or a message that says no more than a flow it carries keeps: its name, its type, its item, two ends. */
function isCarried(member: SysmlTextElement): boolean {
  return member.metaclass === 'FlowUsage' && saysOnly(member, 2, member.members.length === 0, true)
}

/** An end of a connection as written: its chain, and the name and multiplicity of its own, `[1] s ::> a.x`. */
export interface WrittenEnd {
  chain: string
  name?: string
  multiplicity?: string
}

const significant = (node: SysmlNode) => node.children.filter((child) => !isSysmlToken(child) || (child.kind !== 'whitespace' && child.kind !== 'comment'))

/** Whether an end says its chain, with at most a multiplicity and a name of its own before it: `[1] s ::> a.x`. */
function namedEnd(end: SysmlNode): boolean {
  const parts = significant(end)
  let at = 0
  if (!isSysmlToken(parts[at]!) && (parts[at] as SysmlNode).kind === 'Multiplicity') at++
  const [name, sign] = [parts[at], parts[at + 1]]
  if (name !== undefined && isSysmlToken(name) && name.kind === 'name' && sign !== undefined && isSysmlToken(sign) && sign.text === '::>') at += 2
  return parts.length === at + 1 && !(isSysmlToken(parts[at]!) && parts[at]!.kind !== 'name')
}

/** The ends of a connection written in brackets, in order, with their names and multiplicities. */
export function writtenEnds(element: SysmlTextElement): WrittenEnd[] {
  const chains = element.references.filter((reference) => reference.role === 'end').map((reference) => reference.text)
  return nodesOf(element.node, (kind) => kind === 'ConnectorEnd').map((end, at) => {
    const parts = significant(end)
    const multiplicity = parts.find((part): part is SysmlNode => !isSysmlToken(part) && part.kind === 'Multiplicity')
    const sign = parts.findIndex((part) => isSysmlToken(part) && part.text === '::>')
    const name = sign > 0 ? parts[sign - 1] : undefined
    const bare = multiplicity === undefined ? undefined : printSysml(multiplicity).trim().replace(/^\[(.*)\]$/, '$1').trim().replace(/\s*\.\.\s*/g, '..')
    return {
      chain: chains[at] ?? '',
      ...(name !== undefined && isSysmlToken(name) && { name: name.text.replace(/^'(.*)'$/, '$1') }),
      ...(bare !== undefined && bare !== '' && { multiplicity: bare }),
    }
  })
}

/**
 * Whether a statement is a connection or an interface of more than two ends, `connect (a, b, c)`,
 * that says no more than its junction keeps: its name, its type, its multiplicity, its ends with
 * their names and multiplicities, and in its body the flows and messages it carries between them.
 */
export function isJunctionStatement(element: SysmlTextElement): boolean {
  const ends = nodesOf(element.node, (kind) => kind === 'ConnectorEnd')
  return isInterconnectionJunction(element.metaclass) && ends.length > 2 && ends.every(namedEnd) && junctionFlows(element) !== undefined && saysOnly(element, undefined, true, false, true)
}

/**
 * The flows in the body of an n-ary connection, each between two of its ends by their names:
 * `s.self`, `s`, or after its own name, `hub.s.fuel`. Undefined where a member is anything else (a
 * message too), or names no end by its name: then the statement is kept as its text.
 */
export function junctionFlows(element: SysmlTextElement): SysmlJunctionFlow[] | undefined {
  const names = writtenEnds(element).flatMap((end) => end.name ?? [])
  const flows: SysmlJunctionFlow[] = []
  for (const member of element.members) {
    // A message between named ends: the pilot wants an occurrence there, kept as text.
    if (!isCarried(member) || nodesOf(member.node, (kind) => kind === 'MessageEvent').length > 0) return undefined
    const [from, to] = member.references.filter((reference) => reference.role === 'end').map((reference) => {
      const steps = stepsOf(reference.text).map((step) => step.replace(/^'(.*)'$/, '$1'))
      const own = element.name !== undefined && steps.length > 1 && steps[0] === element.name ? steps.slice(1) : steps
      return names.includes(own[0]!) ? own[0]! : undefined
    })
    if (from === undefined || to === undefined || from === to) return undefined
    const { isReversed: _way, kind: _kind, ...flow } = flowParts(member)
    flows.push({ kind: 'flow', ...flow, from, to })
  }
  return flows
}

/**
 * Whether a statement says no more than its name, its type, a flow's item and ends that are chains
 * alone: two, or (undefined) any number; its body as `body` says; a message (`message`) its ends.
 */
function saysOnly(element: SysmlTextElement, count: number | undefined, body: boolean, message = false, junction = false): boolean {
  const { modifiers } = element
  const ends = nodesOf(element.node, (kind) => END_KINDS.has(kind) || (message && kind === 'MessageEvent'))
  const flow = isInterconnectionFlow(element.metaclass)
  const endCount = count ?? ends.length
  return (
    (message || !nodesOf(element.node, (kind) => kind === 'MessageEvent').length) &&
    ends.length === endCount &&
    // A junction's ends may have names and multiplicities of their own, and it a multiplicity.
    (junction || ends.every(bareEnd)) &&
    body &&
    element.shortName === undefined &&
    element.visibility === undefined &&
    element.membership === undefined &&
    !element.afterThen &&
    (junction || element.multiplicity === undefined) &&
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
  for (const step of document.stepsTo(reference, (one) => idOf(one) !== undefined)) {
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
  const names = connectionEndNames(element, document)
  const flows = element.members.map((member) => carried(member, [source.text, names[0]], [target.text, names[1]], element.name))
  if (flows.some((flow) => flow === undefined)) return undefined
  const parts: SysmlInterconnectionParts = {
    sourceChain: source.text,
    targetChain: target.text,
    type: element.references.find((reference) => reference.role === 'typing')?.text,
    item: itemOf(element),
    ...(flows.length > 0 && { flows: flows as SysmlLineFlow[] }),
  }
  const metaclass = element.metaclass as SysmlConnection['metaclass']
  return { from, to, ...(element.name !== undefined && { label: element.name }), sysml: { metaclass, ...tidyInterconnectionParts(metaclass, parts as Record<string, unknown>) } }
}

/** What a flow carries, as written after `of`. */
function itemOf(element: SysmlTextElement): string | undefined {
  const payload = nodesOf(element.node, (kind) => kind === 'Payload')[0]
  return payload === undefined ? undefined : printSysml(payload).replace(/^\s*of\b/, '')
}

/** A chain's steps as written, `a.'b c'.d`: what tells one end from another, the way it is written. */
export const stepsOf = (chain: string) => chain.match(/'(?:[^'\\]|\\.)*'|[^.'\s]+/g) ?? []

/** Whether two ends written in one context are on one chain: the same, or one a feature of the other (`a.x` and `a.x.fuel`, `a` and `a.x`). */
export function sameEnd(a: string, b: string): boolean {
  const [one, other] = [stepsOf(a), stepsOf(b)]
  const shorter = Math.min(one.length, other.length)
  return shorter > 0 && one.slice(0, shorter).every((step, at) => step === other[at])
}

/**
 * The names of a connection's own two ends, which a flow in its body names its ends by: those of
 * the connection def or interface def it is typed by, where that is in the file and has two ends;
 * else `source` and `target`, those of SysML 2.0's binary connections and interfaces.
 */
export function connectionEndNames(element: SysmlTextElement, document: SysmlTextDocument): [string, string] {
  const typing = element.references.find((reference) => reference.role === 'typing')
  const definition = typing === undefined ? undefined : document.resolve(typing)
  const ends = (definition?.members ?? []).filter((member) => member.modifiers.isEnd && member.name !== undefined).map((member) => member.name!)
  return ends.length === 2 ? [ends[0]!, ends[1]!] : ['source', 'target']
}

/**
 * A flow or a message in a connection's body as the line keeps it: its ends the line's, as the
 * line writes them or by the connection's own ends' names (`source`, `target`), or features of
 * them, forwards or back. Undefined for one that runs between other ends.
 */
function carried(member: SysmlTextElement, source: [chain: string, name: string], target: [chain: string, name: string], connection: string | undefined): SysmlLineFlow | undefined {
  const [from, to] = member.references.filter((reference) => reference.role === 'end').map((reference) => reference.text) as [string, string]
  // An end by the connection's own name first, `hose.source.fuel`, is one of its ends too.
  const own = (end: string) => {
    const steps = stepsOf(end)
    return connection !== undefined && steps.length > 1 && steps[0]!.replace(/^'(.*)'$/, '$1') === connection ? steps.slice(1) : steps
  }
  const at = (end: string, [chain, name]: [string, string]) => sameEnd(end, chain) || own(end)[0] === name
  const isReversed = !(at(from, source) && at(to, target))
  if (isReversed && !(at(from, target) && at(to, source))) return undefined
  return { ...flowParts(member), ...(isReversed && { isReversed: true as const }), text: member.text }
}

/** What a flow or a message in a body says: its kind, name, type and item, and its text. */
function flowParts(member: SysmlTextElement): SysmlLineFlow {
  const type = member.references.find((reference) => reference.role === 'typing')?.text
  const item = itemOf(member)
  return {
    kind: nodesOf(member.node, (kind) => kind === 'MessageEvent').length > 0 ? 'message' : 'flow',
    ...(member.name !== undefined && { name: member.name }),
    ...(type !== undefined && { type }),
    ...(item !== undefined && { item: item.trim() }),
    text: member.text,
  }
}

/** The ends of a junction as read: the box each runs to, its chain as written, its name and multiplicity. Undefined where an end is no box: then the statement is kept as its text. */
export function junctionEnds(element: SysmlTextElement, document: SysmlTextDocument, idOf: (element: SysmlTextElement) => string | undefined): ({ to: string } & WrittenEnd)[] | undefined {
  const written = writtenEnds(element)
  const ends = element.references.filter((reference) => reference.role === 'end').map((reference, at) => ({ ...written[at], to: endBox(document, reference, idOf), chain: reference.text }))
  return ends.every((end) => end.to !== undefined) ? (ends as ({ to: string } & WrittenEnd)[]) : undefined
}

/** The lines from a junction to its ends, in the order of the text: each its end's name as its label. */
export function junctionLines(junction: string, ends: readonly ({ to: string } & WrittenEnd)[]): InterconnectionRead[] {
  return ends.map((end) => ({
    from: junction,
    to: end.to,
    ...(end.name !== undefined && { label: end.name }),
    sysml: { metaclass: JUNCTION_END, targetChain: end.chain, ...(end.multiplicity !== undefined && { multiplicity: end.multiplicity }) },
  }))
}
