// SysML v2's behaviour (issue "SysML 6/10"), based on OMG SysML 2.0: actions and states as boxes,
// successions and transitions as lines, with the action flow view and the state transition view.
// A layer on the box model as the rest of SysML (model.ts): this file says the metaclasses and the
// parts the slice brings, and model.ts lists them beside the general view's. No values of model.ts
// are imported here: it imports this file's lists.
//
// - An action def, an action, a perform, a send and an accept, a state def and a state are boxes;
//   an action and a state are drawn rounded with their keyword («action»), as a usage is.
// - The control nodes are boxes drawn as their sign alone, as UML's are (`CONTROL_NODE_SIZE`): the
//   start a filled circle, the done a bull's eye, a fork and a join a bar, a decision and a merge a
//   diamond. The start and the done are no metaclasses of SysML: they are the `start` and `done`
//   every action has (`first start;`, `then done;`), and a state's empty `entry;` its start.
// - An action's parameter (`in item fuel : Fuel`) is a pin: an item or attribute usage with
//   `isParameter`, a box stuck on its action's border as a port is on a part's (`isPort`), so that
//   a flow of items runs to it. One drawn as a row of the compartment "parameters" stays a row,
//   drawn with a pin of its own at its row. A state's `entry`, `do` and `exit` actions are its parts,
//   as written after the keyword.
// - A succession (`first a then b`, `then b`, `if guard then b`) and a transition (`transition first
//   A accept Sig if guard do act then B`) are lines: their trigger, guard and effect are kept as
//   written, not evaluated, and the line says them (`sysmlLineLabel`). `else b;` after a decision is
//   a succession whose guard is `else`, drawn `[else]`.
// - A perform names the action it performs (`perform steer;`): `performs`, as written.

import type { BoxShape } from '../diagram/model'
import type { Size } from '../diagram/workspace'
import type { UmlControlNode } from '../uml/activity'
import type { ViewNotation } from '../uml/model'
import type { SysmlFeature } from './model'
import { JUNCTION_SIZE, isInterconnectionJunction } from './interconnection'

/** The definitions of behaviour: drawn with square corners, as every definition. */
export const SYSML_BEHAVIOUR_DEFINITIONS = ['ActionDefinition', 'StateDefinition'] as const

/** The usages of behaviour: drawn rounded, as every usage. */
export const SYSML_BEHAVIOUR_USAGES = ['ActionUsage', 'PerformActionUsage', 'SendActionUsage', 'AcceptActionUsage', 'StateUsage'] as const

/**
 * The control nodes of an action flow, and the start of a state machine: each drawn as its sign.
 * `StartNode` and `DoneNode` stand for an action's `start` and `done` (and a state's `entry;`).
 */
export const SYSML_CONTROL_NODES = ['StartNode', 'DoneNode', 'ForkNode', 'JoinNode', 'DecisionNode', 'MergeNode'] as const
export type SysmlControlNode = (typeof SYSML_CONTROL_NODES)[number]

export type SysmlBehaviourMetaclass = (typeof SYSML_BEHAVIOUR_DEFINITIONS)[number] | (typeof SYSML_BEHAVIOUR_USAGES)[number] | SysmlControlNode

export function isSysmlControlNode(metaclass: unknown): metaclass is SysmlControlNode {
  return typeof metaclass === 'string' && (SYSML_CONTROL_NODES as readonly string[]).includes(metaclass)
}

/** Whether a box is an action (a definition or a usage, a perform, a send or an accept): its view inside is an action flow. */
export function isSysmlAction(metaclass: unknown): boolean {
  return metaclass === 'ActionDefinition' || metaclass === 'ActionUsage' || metaclass === 'PerformActionUsage' || metaclass === 'SendActionUsage' || metaclass === 'AcceptActionUsage'
}

/** Whether a box is a state, a definition or a usage: its view inside is a state transition view. */
export function isSysmlState(metaclass: unknown): boolean {
  return metaclass === 'StateDefinition' || metaclass === 'StateUsage'
}

/** The keyword SysML v2 writes for each, in the text and in guillemets on the card. */
export const SYSML_BEHAVIOUR_KEYWORD: Readonly<Record<SysmlBehaviourMetaclass, string>> = {
  ActionDefinition: 'action def',
  StateDefinition: 'state def',
  ActionUsage: 'action',
  PerformActionUsage: 'perform action',
  SendActionUsage: 'send',
  AcceptActionUsage: 'accept',
  StateUsage: 'state',
  StartNode: 'start',
  DoneNode: 'done',
  ForkNode: 'fork',
  JoinNode: 'join',
  DecisionNode: 'decide',
  MergeNode: 'merge',
}

/** The parts of a box that behaviour brings (`SysmlElement` has them). */
export interface SysmlBehaviourParts {
  /** An action's (or a state's) parameters, `in item fuel : Fuel`, drawn as rows of the compartment "parameters", each with a pin at its row. */
  parameters?: SysmlFeature[]
  /**
   * Of an item or an attribute usage in an action or a state: it is one of its parameters, a pin, a
   * box stuck on its owner's border as a port is (`isPort`). `true` only when set.
   */
  isParameter?: true
  /** `state s parallel`: its states run side by side. `true` only when set. */
  isParallel?: true
  /** A state's entry action as written after `entry`: `action ignite`, `ignite`. */
  entry?: string
  /** A state's do action as written after `do`. */
  do?: string
  /** A state's exit action as written after `exit`. */
  exit?: string
  /** What a send sends or an accept accepts, as written: `Stop()`, `sig : Signal`, `after 5 [s]`. */
  payload?: string
  /** The port it is sent or accepted through, as written after `via`. */
  via?: string
  /** Whom a send sends to, as written after `to`. */
  receiver?: string
  /** The action a perform performs, as written after `perform` (`perform steer;`) or `::>`: `steer`, `providePower.generate`. */
  performs?: string
}

/** The parts of behaviour that are texts as written. */
export const SYSML_BEHAVIOUR_TEXT_PARTS = ['entry', 'do', 'exit', 'payload', 'via', 'receiver', 'performs'] as const

/** What a box says it has when it has a part its metaclass does not, after "only a …". */
export const SYSML_BEHAVIOUR_PART_SAID: Readonly<Record<keyof SysmlBehaviourParts, string>> = {
  parameters: 'has parameters',
  isParameter: 'is a parameter',
  isParallel: 'is parallel',
  entry: 'has an entry action',
  do: 'has a do action',
  exit: 'has an exit action',
  payload: 'has a payload',
  via: 'has a via',
  receiver: 'has a receiver',
  performs: 'performs an action',
}

/** The part an item or an attribute usage gets from behaviour (`SYSML_ELEMENT_PARTS` adds it to theirs): being a parameter, a pin. */
export const SYSML_PIN_PARTS = ['isParameter'] as const

/** Whether a box is a parameter of its action drawn as a pin: a box stuck on its owner's border, as a port is. */
export function isSysmlPin(sysml: { metaclass: string; isParameter?: boolean } | undefined): boolean {
  return (sysml?.metaclass === 'ItemUsage' || sysml?.metaclass === 'AttributeUsage') && sysml.isParameter === true
}

// The parts each metaclass keeps, beside those of the general view (`SYSML_ELEMENT_PARTS`).
const SOURCE = ['origin', 'unmapped'] as const
const ACTION = ['isAbstract', 'shortName', 'type', 'multiplicity', 'doc', 'parameters', ...SOURCE] as const
const STATE = ['isAbstract', 'shortName', 'type', 'multiplicity', 'doc', 'isParallel', 'entry', 'do', 'exit', ...SOURCE] as const

/** The parts of each metaclass of behaviour, a row of `SYSML_ELEMENT_PARTS` each. */
export const SYSML_BEHAVIOUR_PARTS = {
  ActionDefinition: ['isAbstract', 'shortName', 'doc', 'parameters', ...SOURCE],
  StateDefinition: ['isAbstract', 'shortName', 'doc', 'isParallel', 'entry', 'do', 'exit', 'parameters', ...SOURCE],
  ActionUsage: ACTION,
  PerformActionUsage: ['shortName', 'type', 'multiplicity', 'doc', 'parameters', 'performs', ...SOURCE],
  SendActionUsage: ['shortName', 'doc', 'payload', 'via', 'receiver', ...SOURCE],
  AcceptActionUsage: ['shortName', 'doc', 'payload', 'via', ...SOURCE],
  StateUsage: STATE,
  // A start is the element `first start;` (or `entry;`) when there is one; a done is no element.
  StartNode: ['origin'],
  DoneNode: [],
  ForkNode: ['shortName', 'doc', ...SOURCE],
  JoinNode: ['shortName', 'doc', ...SOURCE],
  DecisionNode: ['shortName', 'doc', ...SOURCE],
  MergeNode: ['shortName', 'doc', ...SOURCE],
} as const satisfies Record<SysmlBehaviourMetaclass, readonly string[]>

/** The size of a control node's card on any view: its sign, the size of UML's (uml/activity.ts). */
const NODE_SIZE: Readonly<Record<SysmlControlNode, Size>> = {
  StartNode: { width: 40, height: 40 },
  DoneNode: { width: 40, height: 40 },
  ForkNode: { width: 160, height: 20 },
  JoinNode: { width: 160, height: 20 },
  DecisionNode: { width: 60, height: 60 },
  MergeNode: { width: 60, height: 60 },
}

/** The size the card of a box has by what it is in SysML: a control node's, a junction's (SysML 4/10); `undefined` for any other. */
export function sysmlNodeSize(sysml: { metaclass: string } | undefined): Size | undefined {
  if (sysml !== undefined && isInterconnectionJunction(sysml.metaclass)) return JUNCTION_SIZE
  return sysml !== undefined && isSysmlControlNode(sysml.metaclass) ? NODE_SIZE[sysml.metaclass] : undefined
}

/**
 * The outline a send and an accept are drawn with, as UML draws a send-signal action and an
 * accept-event action (SysML 2.0's notation takes them over): a box pointed at its right, a box with
 * a notch at its left (the box shapes `tag` and `odd`). Their keyword and title stand inside it.
 */
export const SYSML_BEHAVIOUR_SHAPE = { SendActionUsage: 'tag', AcceptActionUsage: 'odd' } as const satisfies Partial<Record<SysmlBehaviourMetaclass, BoxShape>>

/** The sign of UML's activity each control node is drawn with, on the canvas, in the picture and the key: a start UML's initial node, a done its final node. */
export const SYSML_CONTROL_SIGN: Readonly<Record<SysmlControlNode, UmlControlNode>> = {
  StartNode: 'InitialNode',
  DoneNode: 'ActivityFinalNode',
  ForkNode: 'ForkNode',
  JoinNode: 'JoinNode',
  DecisionNode: 'DecisionNode',
  MergeNode: 'MergeNode',
}

/**
 * The sign a box is drawn as by what it is in SysML, alone, without a card: a control node UML's
 * sign for it, the junction of an n-ary connection (SysML 4/10) a diamond. `undefined` for a card.
 */
export function sysmlSign(metaclass: unknown): UmlControlNode | undefined {
  if (isInterconnectionJunction(metaclass)) return 'DecisionNode'
  return isSysmlControlNode(metaclass) ? SYSML_CONTROL_SIGN[metaclass] : undefined
}

/** The notation the view inside a box starts with, by what it is in SysML: an action flow, a state transition view, else the general view. */
export function sysmlNotationInside(sysml: { metaclass: string } | undefined): ViewNotation | undefined {
  if (sysml === undefined) return undefined
  if (isSysmlAction(sysml.metaclass)) return 'sysmlActionFlow'
  if (isSysmlState(sysml.metaclass)) return 'sysmlStateTransition'
  return 'sysmlGeneral'
}

// --- lines

/** The lines of behaviour: a succession of one action (or state) after another, and a transition. */
export const SYSML_BEHAVIOUR_CONNECTIONS = ['Succession', 'Transition'] as const
export type SysmlBehaviourConnection = (typeof SYSML_BEHAVIOUR_CONNECTIONS)[number]

/** The parts of a line of behaviour, each kept as written: a trigger (what follows `accept`), a guard (`if …`), an effect (`do …`). */
export interface SysmlBehaviourLineParts {
  trigger?: string
  guard?: string
  effect?: string
}

export const SYSML_BEHAVIOUR_LINE_PARTS = {
  Succession: ['guard'],
  Transition: ['trigger', 'guard', 'effect'],
} as const satisfies Record<SysmlBehaviourConnection, readonly (keyof SysmlBehaviourLineParts)[]>

const LINE_PART_SAID: Readonly<Record<keyof SysmlBehaviourLineParts, string>> = { trigger: 'has a trigger', guard: 'has a guard', effect: 'has an effect' }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const lineParts = (metaclass: unknown): readonly string[] => (SYSML_BEHAVIOUR_LINE_PARTS as Record<string, readonly string[]>)[String(metaclass)] ?? []
const oneLine = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}

/** What is wrong with the parts of a line of behaviour, in words; nothing when they are well formed. */
export function sysmlBehaviourLineProblem(sysml: Record<string, unknown>): string | undefined {
  for (const part of ['trigger', 'guard', 'effect'] as const) {
    if (sysml[part] === undefined) continue
    if (!lineParts(sysml.metaclass).includes(part)) {
      const owners = SYSML_BEHAVIOUR_CONNECTIONS.filter((metaclass) => lineParts(metaclass).includes(part)).map((metaclass) => `a ${metaclass.toLowerCase()}`)
      return `only ${owners.join(' or ')} ${LINE_PART_SAID[part]}`
    }
    if (typeof sysml[part] !== 'string' || (sysml[part] as string).trim() === '' || /[\r\n]/.test(sysml[part] as string)) return `its ${part} is empty`
  }
  return undefined
}

/** The parts of a line of behaviour as the model keeps them: trimmed, a guard without its brackets, an effect without its slash. */
export function tidySysmlBehaviourLine(value: unknown): SysmlBehaviourLineParts {
  if (!isObject(value)) return {}
  const has = (part: string) => lineParts(value.metaclass).includes(part)
  const guard = oneLine(value.guard)
  const bare = guard === undefined ? undefined : oneLine(/^\[(.*)\]$/s.exec(guard)?.[1] ?? guard)
  const effect = oneLine(value.effect)
  const done = effect === undefined ? undefined : oneLine(effect.replace(/^\//, ''))
  return {
    ...(has('trigger') && oneLine(value.trigger) !== undefined && { trigger: oneLine(value.trigger) }),
    ...(has('guard') && bare !== undefined && { guard: bare }),
    ...(has('effect') && done !== undefined && { effect: done }),
  }
}

/** The guard of an else succession, `else b;` after a decision: drawn `[else]`, as UML draws it. */
export const SYSML_ELSE_GUARD = 'else'

/** Whether a line is an else succession: a succession whose guard is `else`. */
export function isSysmlElse(sysml: ({ metaclass: string } & SysmlBehaviourLineParts) | undefined): boolean {
  return sysml?.metaclass === 'Succession' && sysml.guard === SYSML_ELSE_GUARD
}

/** Whether a line of this metaclass says its parts as its label: a succession and a transition. */
export function isSysmlBehaviourLine(metaclass: unknown): metaclass is SysmlBehaviourConnection {
  return metaclass === 'Succession' || metaclass === 'Transition'
}

/** What a line of behaviour says: `trigger [guard] / effect`; `undefined` when it says nothing, or is no line of behaviour. */
export function sysmlLineLabel(sysml: ({ metaclass: string } & SysmlBehaviourLineParts) | undefined): string | undefined {
  if (sysml === undefined || !isSysmlBehaviourLine(sysml.metaclass)) return undefined
  const said = [sysml.trigger, sysml.guard !== undefined ? `[${sysml.guard}]` : undefined, sysml.effect !== undefined ? `/ ${sysml.effect}` : undefined].filter((part) => part !== undefined).join(' ')
  return said === '' ? undefined : said
}
