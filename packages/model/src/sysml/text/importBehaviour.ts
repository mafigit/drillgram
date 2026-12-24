import { isSysmlToken, printSysml } from './cst'
import { isSysmlAction, isSysmlState, SYSML_ELSE_GUARD, sysmlLineLabel } from '../behaviour'
import type { SysmlNode } from './cst'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlBehaviourMetaclass, SysmlBehaviourParts } from '../behaviour'
import type { SysmlConnection, SysmlFeature, SysmlMetaclass } from '../model'
import type { DiagramElement, Relationship } from '../../diagram/model'

// Behaviour read into boxes and lines for the import (SysML 6/10, #98); `import.ts` asks this file
// about each element and member. What it maps:
//
// - An action def, an action, a perform, a send, an accept, a state def, a state and the control
//   nodes (fork, join, decide, merge) are boxes. `first start;` is the action's start, a state's
//   bare `entry;` the state machine's start (`StartNode`); `done` is a box of its owner the first
//   time a succession goes to it (`DoneNode`, no element of the text). A `start` or `done` that the
//   file itself names is that element.
// - An `in`, `out` or `inout` item or attribute of an action or a state, written as a row would be,
//   is a parameter: a pin, a box of its own with `isParameter`, stuck on its owner's border as a
//   port is; a flow of items between parameters runs to it. One that the package at the end lists
//   as a row of the compartment "parameters" (`DiagramRow`) is a row (`parameters`). A state's
//   `entry`, `do` and `exit` on one line are its parts, as written after the keyword.
// - A succession is a line: `first a then b;`, and `then b;` (or a member written `then …`) from
//   the member before it that is an occurrence (an action, a state, a node; no succession, flow or
//   attribute). `if g then b;` after a decision, and `first a if g then b;` (or with `succession`), is a
//   succession with a guard. A transition (`transition first A accept S if g do e then B;`, and in a
//   state `accept S then B;` from the state before it) is a line with its trigger, guard and effect
//   as written; `else b;` after a decision a succession whose guard is `else`. A perform's target
//   (`perform steer;`) is its `performs`. A statement with an end that is no box is kept as text.

/** What the import's reading gives this file. */
export interface SysmlBehaviourHost {
  readonly document: SysmlTextDocument
  /** The id of the box an element is, if it is one. */
  idOf(element: SysmlTextElement): string | undefined
  /** A box made here, no element of the text: an action's done (or start). */
  addBox(box: DiagramElement): void
  /** An id for such a box, one of a kind among the read ones. */
  newId(): string
  /** Whether an element is written as a row of a compartment would be. */
  isRow(element: SysmlTextElement): boolean
  /** A row of a compartment as SysML writes it. */
  feature(element: SysmlTextElement): SysmlFeature
  /** Whether the package at the end lists a parameter as a row of the compartment "parameters". */
  isParameterRow(element: SysmlTextElement): boolean
}

/** A line read from the text and the statement it is written in: on its own, or in the header of a box (`then fork f;`). */
export interface SysmlBehaviourStatement {
  element: SysmlTextElement
  /** The `then` of a box's own header: the line cannot be taken out of the text without its box. */
  header: boolean
}

const statements = new WeakMap<Relationship, SysmlBehaviourStatement>()

/** Where the import read a line of behaviour: its statement in the text. */
export function sysmlBehaviourStatement(line: Relationship): SysmlBehaviourStatement | undefined {
  return statements.get(line)
}

/** The metaclasses of the text that are boxes of behaviour, each its own. */
export const SYSML_BEHAVIOUR_BOXES: Readonly<Record<string, SysmlMetaclass>> = {
  ActionDefinition: 'ActionDefinition',
  ActionUsage: 'ActionUsage',
  PerformActionUsage: 'PerformActionUsage',
  SendActionUsage: 'SendActionUsage',
  AcceptActionUsage: 'AcceptActionUsage',
  StateDefinition: 'StateDefinition',
  StateUsage: 'StateUsage',
  ForkNode: 'ForkNode',
  JoinNode: 'JoinNode',
  DecisionNode: 'DecisionNode',
  MergeNode: 'MergeNode',
}

const isBehaviourOwner = (element: SysmlTextElement | undefined) => element !== undefined && (isSysmlAction(element.metaclass) || isSysmlState(element.metaclass))
const isStateOwner = (element: SysmlTextElement | undefined) => element !== undefined && isSysmlState(element.metaclass)
const PARAMETERS = new Set(['ItemUsage', 'AttributeUsage'])
/** Whether an element could be a parameter of its action: a directed item or attribute. */
export const isParameterText = (element: SysmlTextElement) => PARAMETERS.has(element.metaclass) && element.modifiers.direction !== undefined
const STATE_ACTIONS = new Set(['entry', 'do', 'exit'])
/** What is no occurrence a `then` could follow: connectors, flows, attributes. */
const NO_OCCURRENCE = new Set([
  'SuccessionAsUsage', 'TransitionUsage', 'FlowUsage', 'SuccessionFlowUsage', 'ConnectionUsage', 'BindingConnectorAsUsage', 'InterfaceUsage', 'AllocationUsage', 'AttributeUsage', 'EnumerationUsage', 'ReferenceUsage',
])

/** A bare `entry;`: a state's start. */
export const isBareEntry = (element: SysmlTextElement) =>
  element.membership === 'entry' && element.metaclass === 'ActionUsage' && element.name === undefined && element.references.length === 0 && element.members.length === 0 && /^entry\s*;$/.test(element.text)

/** The first child node of a kind, at any depth above the element's members. */
function part(node: SysmlNode, kind: string): SysmlNode | undefined {
  for (const child of node.children) {
    if (isSysmlToken(child) || child.element === true) continue
    if (child.kind === kind) return child
    if (child.kind !== 'Body') {
      const found = part(child, kind)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** A part's text without its keyword (`accept`, `if`, `do`, `via`, `to`), on one line. */
function said(node: SysmlNode | undefined, keyword?: string): string | undefined {
  if (node === undefined) return undefined
  let text = printSysml(node).trim()
  if (keyword !== undefined && text.startsWith(keyword)) text = text.slice(keyword.length).trim()
  return text === '' || /[\r\n]/.test(text) ? undefined : text
}

/** A text on one line, or nothing. */
const oneLine = (text: string | undefined) => (text === undefined || /[\r\n]/.test(text) ? undefined : text)

/** A state's action as written after its keyword, without the `;`: one line only. */
export function stateAction(element: SysmlTextElement): string | undefined {
  const text = element.text.slice(element.membership!.length).replace(/;\s*$/, '').trim()
  return text === '' || /[\r\n]/.test(text) ? undefined : text
}

export class SysmlBehaviourReader {
  private readonly starts = new Map<SysmlTextElement, string>()
  private readonly dones = new Map<SysmlTextElement, string>()

  constructor(private readonly host: SysmlBehaviourHost) {}

  /**
   * What an element is as a box of behaviour: its metaclass, `null` for an element that is a part or
   * a row of its owner here and no box, `undefined` for one this file says nothing of.
   */
  metaclass(element: SysmlTextElement, owner: SysmlTextElement | undefined): SysmlMetaclass | null | undefined {
    if (isStateOwner(owner) && isBareEntry(element)) return 'StartNode'
    if (element.metaclass === 'InitialNode') {
      const [reference] = element.references
      return owner !== undefined && reference !== undefined && this.isLibrary(reference, 'start') ? 'StartNode' : null
    }
    // A parameter is a pin, a box (its metaclass the text's); one listed as a row is a row.
    if (isBehaviourOwner(owner) && this.isParameter(element)) return this.host.isParameterRow(element) ? null : undefined
    // A state's entry, do and exit: its parts, or kept text when they say more than a line.
    if (isStateOwner(owner) && element.membership !== undefined && STATE_ACTIONS.has(element.membership)) return null
    return SYSML_BEHAVIOUR_BOXES[element.metaclass]
  }

  /** The parts of a box of behaviour read from its element: parameters, a state's actions, a send's or an accept's. */
  parts(element: SysmlTextElement, metaclass: SysmlMetaclass): SysmlBehaviourParts {
    const parameters = isBehaviourOwner(element) ? element.members.filter((member) => this.isRowParameter(member)).map((member) => this.host.feature(member)) : []
    const actions: Record<string, string> = {}
    if (isStateOwner(element)) {
      for (const member of element.members) {
        if (member.membership === undefined || !STATE_ACTIONS.has(member.membership) || !this.isStatePart(member, element)) continue
        actions[member.membership] = stateAction(member)!
      }
    }
    const node = element.node
    const trigger = part(node, 'Trigger') ?? node
    return {
      ...(parameters.length > 0 && { parameters }),
      ...(this.isPin(element) && { isParameter: true as const }),
      ...(element.modifiers.isParallel && { isParallel: true }),
      ...actions,
      ...(metaclass === 'SendActionUsage' && {
        payload: said(part(node, 'Payload')),
        via: said(part(node, 'Via'), 'via'),
        receiver: said(part(node, 'To'), 'to'),
      }),
      ...(metaclass === 'AcceptActionUsage' && { payload: said(part(trigger, 'Payload') ?? part(trigger, 'TriggerValue')), via: said(part(trigger, 'Via'), 'via') }),
      ...(metaclass === 'PerformActionUsage' && { performs: oneLine(element.references.find((reference) => reference.role === 'referenceSubsetting')?.text) }),
    }
  }

  /** The line a box's own header draws, `then fork f;`: from the member before it. */
  headerLine(element: SysmlTextElement, owner: SysmlTextElement | undefined, lines: Relationship[]): void {
    if (!element.afterThen || owner === undefined) return
    const from = this.before(element, owner)
    const to = this.host.idOf(element)
    if (from !== undefined && to !== undefined) this.push(lines, { from, to, sysml: { metaclass: 'Succession' } }, element, true)
  }

  /** Whether a member is read here and is no kept text: a parameter, a state's action, a succession or a transition whose ends are boxes (its line read). */
  consumes(member: SysmlTextElement, owner: SysmlTextElement | undefined, lines: Relationship[]): boolean {
    if (owner === undefined) return false
    if (isBehaviourOwner(owner) && this.isRowParameter(member)) return true
    if (isStateOwner(owner) && member.membership !== undefined && STATE_ACTIONS.has(member.membership) && this.isStatePart(member, owner)) return true
    // An initial node that names an action of the file: that action follows, and nothing more is said.
    if (member.metaclass === 'InitialNode') return this.endOf(member.references[0], owner, 'start') !== undefined
    if (member.metaclass === 'SuccessionAsUsage') return this.succession(member, owner, lines)
    if (member.metaclass === 'TransitionUsage') return this.transition(member, owner, lines)
    return false
  }

  private isParameter(element: SysmlTextElement): boolean {
    return PARAMETERS.has(element.metaclass) && element.modifiers.direction !== undefined && this.host.isRow(element)
  }

  /** A parameter of an action or a state that is a row of its compartment "parameters": the package at the end lists it so. */
  private isRowParameter(element: SysmlTextElement): boolean {
    return this.isParameter(element) && this.host.isParameterRow(element)
  }

  /** A parameter of an action or a state that is a pin, a box on its owner's border: any one not listed as a row. */
  isPin(element: SysmlTextElement): boolean {
    return isBehaviourOwner(element.owner) && this.isParameter(element) && !this.host.isParameterRow(element)
  }

  /** Whether a state's entry, do or exit action is one of its parts: the first of its kind, on one line, not the bare `entry;` of its start. */
  private isStatePart(element: SysmlTextElement, owner: SysmlTextElement): boolean {
    if (isBareEntry(element) || stateAction(element) === undefined) return false
    return owner.members.find((member) => member.membership === element.membership && !isBareEntry(member) && stateAction(member) !== undefined) === element
  }

  /** A name the file does not have, the standard library's `start` or `done` of every action. */
  private isLibrary(reference: SysmlTextReference, name: 'start' | 'done'): boolean {
    return reference.text === name && this.host.document.resolve(reference) === undefined
  }

  /** The box an end names: a box of the file, or its owner's start or done. */
  private endOf(reference: SysmlTextReference | undefined, owner: SysmlTextElement, implied?: 'start' | 'done'): string | undefined {
    if (reference === undefined) return undefined
    if (implied !== undefined && this.isLibrary(reference, implied)) return this.implied(owner, implied)
    const { document, idOf } = this.host
    const target = document.resolveTo(reference, (one) => idOf(one) !== undefined) ?? document.resolve(reference)
    return target === undefined ? undefined : this.boxOf(target, owner)
  }

  /** The box an element stands for: itself, or what an initial node names. */
  private boxOf(element: SysmlTextElement, owner: SysmlTextElement): string | undefined {
    const id = this.host.idOf(element)
    if (id !== undefined) return id
    if (element.metaclass === 'InitialNode') return this.endOf(element.references[0], owner, 'start')
    return undefined
  }

  /** An action's start or done: one box of its owner, made the first time it is named. */
  private implied(owner: SysmlTextElement, which: 'start' | 'done'): string | undefined {
    const ownerId = this.host.idOf(owner)
    if (ownerId === undefined || !isBehaviourOwner(owner)) return undefined
    if (which === 'start') {
      const initial = owner.members.find((member) => member.metaclass === 'InitialNode' && member.references[0] !== undefined && this.isLibrary(member.references[0], 'start'))
      const id = initial === undefined ? undefined : this.host.idOf(initial)
      if (id !== undefined) return id
    }
    const made = which === 'start' ? this.starts : this.dones
    const known = made.get(owner)
    if (known !== undefined) return known
    const id = this.host.newId()
    made.set(owner, id)
    const metaclass: SysmlBehaviourMetaclass = which === 'start' ? 'StartNode' : 'DoneNode'
    this.host.addBox({ id, kind: 'box', name: which, inside: ownerId, sysml: { metaclass } })
    return id
  }

  /** The member before one that is an occurrence: what a `then` follows. A transition without `first` in a state follows the state before it. */
  private before(element: SysmlTextElement, owner: SysmlTextElement, state = false): string | undefined {
    const members = owner.members
    for (let at = members.indexOf(element) - 1; at >= 0; at--) {
      const member = members[at]!
      if (member.category !== 'usage' && member.metaclass !== 'InitialNode') continue
      if (NO_OCCURRENCE.has(member.metaclass)) continue
      if (state && member.metaclass !== 'StateUsage') continue
      // A parameter is no step a `then` follows (a pin since #98's gaps, a row before).
      if (this.isParameter(member)) return undefined
      // A state's entry action that says more than `entry;`: a `then` after it is the state machine's initial transition, from its start.
      if (isStateOwner(owner) && member.membership === 'entry' && !isBareEntry(member)) return this.implied(owner, 'start')
      return this.boxOf(member, owner)
    }
    return undefined
  }

  private push(lines: Relationship[], line: Relationship, element: SysmlTextElement, header = false): void {
    const label = sysmlLineLabel(line.sysml)
    const drawn: Relationship = { ...line, ...(label !== undefined && { label }) }
    lines.push(drawn)
    statements.set(drawn, { element, header })
  }

  private succession(element: SysmlTextElement, owner: SysmlTextElement, lines: Relationship[]): boolean {
    const ends = element.references.filter((reference) => reference.role === 'end')
    if (ends.length === 1 && element.afterThen) {
      const from = this.before(element, owner)
      const to = this.endOf(ends[0], owner, 'done')
      if (from === undefined || to === undefined) return false
      this.push(lines, { from, to, sysml: { metaclass: 'Succession' } }, element)
      return true
    }
    if (ends.length !== 2) return false
    const [from, to] = [this.endOf(ends[0], owner, 'start'), this.endOf(ends[1], owner, 'done')]
    if (from === undefined || to === undefined) return false
    this.push(lines, { from, to, sysml: { metaclass: 'Succession' } }, element)
    return true
  }

  private transition(element: SysmlTextElement, owner: SysmlTextElement, lines: Relationship[]): boolean {
    const node = element.node
    const first = node.children.find((child) => isSysmlToken(child) && child.kind !== 'whitespace' && child.kind !== 'note' && child.kind !== 'comment')
    const keyword = first !== undefined && isSysmlToken(first) ? first.text : undefined
    if (keyword === 'else') {
      // `else b;`: from the member before it, as `then b;` (the decision, past its `if … then` lines).
      const from = this.before(element, owner)
      const to = this.endOf(element.references.find((reference) => reference.role === 'target' || reference.role === 'end'), owner, 'done')
      if (from === undefined || to === undefined) return false
      this.push(lines, { from, to, sysml: { metaclass: 'Succession', guard: SYSML_ELSE_GUARD } }, element)
      return true
    }
    const trigger = said(part(node, 'Trigger'), 'accept')
    const guard = said(part(node, 'Guard'), 'if')
    const effect = said(part(node, 'Effect'), 'do')
    const source = element.references.find((reference) => reference.role === 'source')
    const target = element.references.find((reference) => reference.role === 'target')
    const isTransition = isStateOwner(owner) || keyword === 'transition' || trigger !== undefined || effect !== undefined
    const from = source !== undefined ? this.endOf(source, owner, 'start') : this.before(element, owner, isTransition && isStateOwner(owner) && keyword !== 'if')
    const to = this.endOf(target, owner, 'done')
    if (from === undefined || to === undefined) return false
    if ((part(node, 'Trigger') !== undefined && trigger === undefined) || (part(node, 'Guard') !== undefined && guard === undefined) || (part(node, 'Effect') !== undefined && effect === undefined)) return false
    const sysml: SysmlConnection = isTransition
      ? { metaclass: 'Transition', ...(trigger !== undefined && { trigger }), ...(guard !== undefined && { guard }), ...(effect !== undefined && { effect }) }
      : { metaclass: 'Succession', ...(guard !== undefined && { guard }) }
    this.push(lines, { from, to, sysml }, element)
    return true
  }
}
