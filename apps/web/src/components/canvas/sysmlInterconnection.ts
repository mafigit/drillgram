import type { InterconnectionConnection, InterconnectionDefinition, InterconnectionJunction, SysmlDirection } from '@drillgram/model'

// SysML v2's interconnection view on the canvas (SysML 4/10, #96): the names the library, the forms
// and the key give its definitions and lines, and how a port shows its direction. The tables of
// `sysmlForm.ts`, `sysmlEnds.ts` and `export/key.ts` take these by one line each.

/** The names the library and the form give each definition. */
export const INTERCONNECTION_LABEL: Readonly<Record<InterconnectionDefinition, string>> = {
  ConnectionDefinition: 'Connection def',
  InterfaceDefinition: 'Interface def',
  FlowDefinition: 'Flow def',
}

/** What each definition is for, in one line. */
export const INTERCONNECTION_ABOUT: Readonly<Record<InterconnectionDefinition, string>> = {
  ConnectionDefinition: 'A kind of connection between parts: its ends, what it carries',
  InterfaceDefinition: 'A kind of connection between ports: its ends are ports',
  FlowDefinition: 'A kind of flow: what passes from one end to the other',
}

/** The names the form of a line gives each line of the interconnection view. */
export const INTERCONNECTION_RELATIONSHIP_LABEL: Readonly<Record<InterconnectionConnection, string>> = {
  ConnectionUsage: 'Connection',
  InterfaceUsage: 'Interface',
  BindingConnectorAsUsage: 'Binding',
  FlowUsage: 'Flow',
  SuccessionFlowUsage: 'Succession flow',
  EndFeatureMembership: 'Connection end',
}

/** What the key says each line is, with the text SysML v2 writes for it. */
export const INTERCONNECTION_KEY_WORDS: Readonly<Record<InterconnectionConnection, string>> = {
  ConnectionUsage: 'Connection: connect a.p to b.q',
  InterfaceUsage: 'Interface: «interface» between ports',
  BindingConnectorAsUsage: 'Binding: = , both ends the same',
  FlowUsage: 'Flow: of Item, the arrow the way it flows',
  SuccessionFlowUsage: 'Succession flow: dashed, after its source is done',
  EndFeatureMembership: 'Connection end: from the diamond of an n-ary connection to one of its ends',
}

/** The names the form gives the junction of an n-ary connection, a usage (SysML 4/10). */
export const JUNCTION_LABEL: Readonly<Record<InterconnectionJunction, string>> = {
  ConnectionUsage: 'Connection (n-ary)',
  InterfaceUsage: 'Interface (n-ary)',
}

/** What each junction is for, in one line. */
export const JUNCTION_ABOUT: Readonly<Record<InterconnectionJunction, string>> = {
  ConnectionUsage: 'A connection of more than two ends: a diamond, a line to each end',
  InterfaceUsage: 'An interface of more than two ends: a diamond, a line to each port',
}

/** What the key says the arrow of a flow or a message a connection carries is. */
export const CARRIED_KEY = 'Flow on a connection: its item on the line, a small arrow the way it flows'

/** What the key says the diamond of an n-ary connection is. */
export const JUNCTION_KEY = 'N-ary connection: a diamond, a line to each of its ends'

/** What the key says a port's arrow is. */
export const PORT_DIRECTION_KEY = 'Port direction: the arrow in its square, into its owner or out of it'

/** Where an arrow points, on the screen. */
export type Heading = 'left' | 'right' | 'up' | 'down'

const INWARD: Readonly<Record<'left' | 'right' | 'top' | 'bottom', Heading>> = { left: 'right', right: 'left', top: 'down', bottom: 'up' }
const TURNED: Readonly<Record<Heading, Heading>> = { left: 'right', right: 'left', up: 'down', down: 'up' }

/**
 * The arrows in a port's square, as SysML's notation draws its direction: `in` one pointing into its
 * owner, `out` one pointing out of it, `inout` both. A port of no side (not on a border) points as
 * one on the left. None for a port of no direction.
 */
export function portArrows(direction: SysmlDirection | undefined, side: 'left' | 'right' | 'top' | 'bottom' | undefined): Heading[] {
  if (direction === undefined) return []
  const inward = INWARD[side ?? 'left']
  if (direction === 'in') return [inward]
  if (direction === 'out') return [TURNED[inward]]
  return [inward, TURNED[inward]]
}

/** An arrow head in a square `size` wide, as a path: a small filled triangle pointing that way (two for inout, side by side). */
export function portArrowPath(heading: Heading, size: number, offset = 0): string {
  const r = (n: number) => Math.round(n * 10) / 10
  const [c, h] = [size / 2, size * 0.28]
  const tip = { right: [c + h, c], left: [c - h, c], down: [c, c + h], up: [c, c - h] }[heading]
  const back = { right: [c - h, c - h], left: [c + h, c - h], down: [c - h, c - h], up: [c - h, c + h] }[heading]
  const back2 = { right: [c - h, c + h], left: [c + h, c + h], down: [c + h, c - h], up: [c + h, c + h] }[heading]
  const across = heading === 'left' || heading === 'right' ? [0, offset] : [offset, 0]
  const at = ([x, y]: number[]) => `${r(x! + across[0]!)} ${r(y! + across[1]!)}`
  return `M ${at(tip)} L ${at(back)} L ${at(back2)} Z`
}
