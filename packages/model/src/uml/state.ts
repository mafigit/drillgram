// UML 4/15 (J105): the state machine diagram on the box model. A state, a final state and a
// pseudostate are boxes with `uml` data, as a class is; a transition is a connection with `uml`
// data, its trigger, guard and effect each a part of its own, said on its line as UML writes them
// (`tick [ready] / count()`). A composite state is a state with states inside it: it opens like
// any box, and its regions are the frames on the view inside it. Nothing here says what may be
// connected to what: that is for the hints.

import type { BoxShape } from '../diagram/model'

/** What a box of a state machine can be in UML: the vertices of its regions. */
export const UML_STATE_VERTICES = ['State', 'FinalState', 'Pseudostate'] as const
export type UmlStateVertex = (typeof UML_STATE_VERTICES)[number]

/** What a connection of a state machine can be in UML: a transition from one vertex to another. */
export const UML_TRANSITIONS = ['Transition'] as const
export type UmlTransition = (typeof UML_TRANSITIONS)[number]

/**
 * The kinds of pseudostate UML has, but junction (drawn as an initial one is, a filled circle):
 * `PseudostateKind` of UML 2.5.1.
 */
export const PSEUDOSTATE_KINDS = ['initial', 'choice', 'fork', 'join', 'shallowHistory', 'deepHistory', 'entryPoint', 'exitPoint', 'terminate'] as const
export type PseudostateKind = (typeof PSEUDOSTATE_KINDS)[number]

export function isStateVertex(metaclass: unknown): metaclass is UmlStateVertex {
  return typeof metaclass === 'string' && (UML_STATE_VERTICES as readonly string[]).includes(metaclass)
}

export function isPseudostateKind(kind: unknown): kind is PseudostateKind {
  return typeof kind === 'string' && (PSEUDOSTATE_KINDS as readonly string[]).includes(kind)
}

/**
 * The outline UML draws each pseudostate with: the initial one a filled circle and a choice a
 * diamond (the shapes a flowchart has), fork and join a bar, a final state a bull's eye.
 */
export const PSEUDOSTATE_SHAPE: Record<PseudostateKind, BoxShape> = {
  initial: 'filledCircle',
  choice: 'diamond',
  fork: 'bar',
  join: 'bar',
  shallowHistory: 'shallowHistory',
  deepHistory: 'deepHistory',
  entryPoint: 'entryPoint',
  exitPoint: 'exitPoint',
  terminate: 'terminate',
}

/** The outline a vertex of a state machine is drawn with; none for a state or what is no vertex. */
export function vertexShape(uml: { metaclass: string; kind?: string } | undefined): BoxShape | undefined {
  if (uml?.metaclass === 'FinalState') return 'finalState'
  if (uml?.metaclass === 'Pseudostate' && isPseudostateKind(uml.kind)) return PSEUDOSTATE_SHAPE[uml.kind]
  return undefined
}

/** The parts of a transition, each said on its own. */
export interface TransitionParts {
  /** The event that fires it: `tick`, `after(5 s)`. */
  trigger?: string
  /** What must hold for it to fire, without its brackets: `ready`. */
  guard?: string
  /** What it does when it fires, without its slash: `count()`. */
  effect?: string
}

/** A transition as UML writes it on its line: `trigger [guard] / effect`; `undefined` when it says nothing. */
export function transitionLabel(parts: TransitionParts & { metaclass?: string }): string | undefined {
  const said = [parts.trigger, parts.guard !== undefined ? `[${parts.guard}]` : undefined, parts.effect !== undefined ? `/ ${parts.effect}` : undefined]
    .filter((part) => part !== undefined)
    .join(' ')
  return said === '' ? undefined : said
}

/**
 * The parts of a transition from what UML writes on its line, each trimmed; the absent ones left
 * out. The slash of a line break (`<br/>`) is none that starts the effect.
 */
export function parseTransitionLabel(text: string): TransitionParts {
  const found = /^((?:[^[/<]|<br\s*\/>|<)*?)\s*(?:\[([^\]]*)\])?\s*(?:\/(.*))?$/is.exec(text.trim())
  if (!found) return { trigger: text.trim() }
  const [, trigger, guard, effect] = found.map((part) => part?.trim())
  return { ...(trigger && { trigger }), ...(guard && { guard }), ...(effect && { effect }) }
}

/**
 * The size of the card of a pseudostate or a final state, which is its sign alone (its name is
 * not shown): two steps of the grid across, the bar of a fork or a join six steps long. `undefined`
 * for what is neither: its card is as large as its text needs.
 */
export function vertexSize(uml: { metaclass: string; kind?: string } | undefined): { width: number; height: number } | undefined {
  if (uml?.metaclass !== 'Pseudostate' && uml?.metaclass !== 'FinalState') return undefined
  return vertexShape(uml) === 'bar' ? { width: 120, height: 20 } : { width: 40, height: 40 }
}
