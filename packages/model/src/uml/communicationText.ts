import { DiagramFormatError } from '../diagram/model'
import { messageNumbers } from './communication'
import { INTERACTION_OPERATORS, MESSAGE_KINDS, interactionProblem, isMessage } from './interaction'
import type { Interaction, InteractionFragment, InteractionOperator, MessageKind } from './interaction'

// A communication diagram (J112) as D2 and Mermaid write it (#43): a line each way a link carries
// messages, labelled with them one a row (`1.1: new`). That says each message's number, sender,
// receiver and text, but not what the interaction is beyond it (#44): the order of its lifelines,
// each message's kind and operation, the combined fragments around the messages (the numbers say
// no order where a message from a lifeline that handles no call comes between, and an `alt`'s
// operands number on). Both write that in a comment, which neither tool draws (`# UML interaction
// {…}` in D2, `%% UML interaction {…}` in Mermaid): the outline, each message in it by its number.
// Reading, the outline and the lines together are the interaction again, so that export, import
// and export give the same text.
//
// What only a timing diagram draws (the states of a lifeline over time, time constraints, when a
// message is sent) is no part of a communication diagram and not written; a `ref` keeps its text,
// not the interaction of the workspace it names.

/** A message in the outline: its number by nesting, which its line says, and what no line says. */
export interface OutlineMessage {
  message: string
  kind: MessageKind
  operation?: string
}

/** A combined fragment in the outline, around messages and fragments. */
export interface OutlineFragment {
  operator: InteractionOperator
  operands: { guard?: string; fragments: OutlineItem[] }[]
  text?: string
  covers?: string[]
}

export type OutlineItem = OutlineMessage | OutlineFragment

/** What a communication diagram's lines do not say of its interaction: its lifelines in order, and what happens, each message by its number. */
export interface CommunicationOutline {
  lifelines: string[]
  fragments: OutlineItem[]
}

/** The outline of an interaction, its lifelines by `idOf` (the ids of a diagram's elements). */
export function communicationOutline(interaction: Interaction, idOf: (id: string) => string = (id) => id): CommunicationOutline {
  const numbers = messageNumbers(interaction)
  const items = (fragments: readonly InteractionFragment[]): OutlineItem[] =>
    fragments.map((fragment) =>
      isMessage(fragment)
        ? { message: numbers.get(fragment.id)!, kind: fragment.kind, ...(fragment.operation !== undefined && { operation: fragment.operation }) }
        : {
            operator: fragment.operator,
            operands: fragment.operands.map((operand) => ({ ...(operand.guard !== undefined && { guard: operand.guard }), fragments: items(operand.fragments) })),
            ...(fragment.text !== undefined && { text: fragment.text }),
            ...(fragment.covers && { covers: fragment.covers.map(idOf) }),
          },
    )
  return { lifelines: interaction.lifelines.map((lifeline) => idOf(lifeline.object)), fragments: items(interaction.fragments) }
}

/** The comment that holds the outline, after the mark of the format's comments (`#`, `%%`). */
export const outlineComment = (outline: CommunicationOutline) => `UML interaction ${JSON.stringify(outline)}`

/** The outline in a comment's text after its mark (`UML interaction {…}`); undefined when it is no such comment. */
export function outlineOfComment(comment: string): string | undefined {
  return /^UML interaction\s+(\{.*\})\s*$/.exec(comment.trim())?.[1]
}

/** A line of a communication diagram as read: its ends, and the rows of its label. */
export interface ReadLink {
  from: string
  to: string
  rows: readonly string[]
}

const NUMBERED = /^(\d+(?:\.\d+)*): (.*)$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The interaction a communication diagram's comment and lines say: the comment's `json` (the
 * outline), each message in it the row of a line that has its number, from and to that line's
 * ends; its lifelines boxes of `boxes`. Messages and fragments get ids anew, `m1`, `f1`, … in order.
 * Throws `DiagramFormatError` (at `line`) for an outline that is none, a message no line carries,
 * a lifeline that is no box.
 */
export function interactionOfOutline(json: string, links: readonly ReadLink[], boxes: ReadonlySet<string>, line?: number): Interaction {
  const fail = (problem: string): never => {
    throw new DiagramFormatError(`The interaction of the communication diagram ${problem}`, line)
  }
  let outline: unknown
  try {
    outline = JSON.parse(json)
  } catch {
    fail('is no JSON')
  }
  if (!isObject(outline) || !Array.isArray(outline.lifelines) || !Array.isArray(outline.fragments)) return fail('has no lifelines or fragments')
  const box = (id: unknown) => {
    if (typeof id !== 'string' || !boxes.has(id)) fail(`names a lifeline that is no box: ${String(id)}`)
    return id as string
  }
  const said = new Map<string, { from: string; to: string; text: string }>()
  for (const link of links) {
    for (const row of link.rows) {
      const numbered = NUMBERED.exec(row)
      if (numbered) said.set(numbered[1]!, { from: link.from, to: link.to, text: numbered[2]! })
    }
  }
  const used = new Set<string>()
  let messages = 0
  let fragments = 0
  const items = (value: unknown): InteractionFragment[] => {
    if (!Array.isArray(value)) return fail('has fragments that are no list')
    return value.map((item): InteractionFragment => {
      if (!isObject(item)) return fail('has a fragment that is none')
      if (item.message !== undefined) {
        const number = String(item.message)
        const sent = said.get(number)
        if (!sent) return fail(`has message ${number}, which no line carries`)
        if (used.has(number)) return fail(`has message ${number} twice`)
        used.add(number)
        if (!(MESSAGE_KINDS as readonly unknown[]).includes(item.kind)) return fail(`has message ${number} of an unknown kind: ${String(item.kind)}`)
        if (item.operation !== undefined && typeof item.operation !== 'string') return fail(`has message ${number} with an operation that is no name`)
        return { id: `m${++messages}`, kind: item.kind as MessageKind, from: sent.from, to: sent.to, text: sent.text, ...(item.operation !== undefined && { operation: item.operation as string }) }
      }
      if (!(INTERACTION_OPERATORS as readonly unknown[]).includes(item.operator)) return fail(`has a fragment of an unknown operator: ${String(item.operator)}`)
      if (!Array.isArray(item.operands)) return fail('has a fragment without operands')
      const id = `f${++fragments}`
      const operands = item.operands.map((operand: unknown) => {
        if (!isObject(operand)) return fail('has an operand that is none')
        if (operand.guard !== undefined && typeof operand.guard !== 'string') return fail('has a guard that is no text')
        return { ...(operand.guard !== undefined && { guard: operand.guard as string }), fragments: items(operand.fragments) }
      })
      if (item.text !== undefined && typeof item.text !== 'string') return fail('has a fragment whose text is none')
      if (item.covers !== undefined && !Array.isArray(item.covers)) return fail('has a fragment whose lifelines are no list')
      return {
        id,
        operator: item.operator as InteractionOperator,
        operands,
        ...(item.text !== undefined && { text: item.text as string }),
        ...(item.covers !== undefined && { covers: (item.covers as unknown[]).map(box) }),
      }
    })
  }
  const interaction: Interaction = { lifelines: outline.lifelines.map((object) => ({ object: box(object) })), fragments: items(outline.fragments) }
  const problem = interactionProblem(interaction, boxes)
  if (problem) fail(problem)
  return interaction
}
