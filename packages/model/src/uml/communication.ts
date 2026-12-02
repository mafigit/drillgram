import type { FlowLine, View } from '../diagram/workspace'
import { isMessage } from './interaction'
import type { Interaction, InteractionFragment, Message } from './interaction'

// A UML communication diagram (UML 2.5.1, 17.9; UML 7/15, J112): an interaction drawn as boxes and
// links instead of columns and rows. It is a view that shows an interaction of the workspace
// (`View.interaction`, its id), as a sequence diagram is; the view's notation says which of the
// two draws it (`isCommunicationView`). Its cards are the lifelines, placed as any cards are; each
// pair of lifelines that exchange messages has a line, one way round as a flow's (`flowLines`),
// listing those messages by their numbers.
//
// The numbers say the nesting (UML's sequence expression, 17.9.3): a message its sender sends
// while it handles a synchronous call is numbered inside that call, 1.1, 1.2, …; one sent by a
// lifeline that handles no call is the next at the top, 1, 2, …. As on the sequence diagram the
// calls follow from the messages: a synchronous call opens one on its receiver, the receiver's
// reply is the last message inside it and closes it, a destroy closes every call of its receiver.
// The operands of an `alt` are alternatives: each starts from the calls that were open before it.
//
// Pure: no workspace here.

/** Whether a view shows an interaction drawn as a communication diagram; else it is drawn as a sequence diagram (J107). */
export function isCommunicationView(view: View | undefined): boolean {
  return view?.interaction !== undefined && view.notation === 'umlCommunication'
}

/** Every message's number by nesting ("1", "1.1", "2"), top to bottom. */
export function messageNumbers(interaction: Interaction): Map<string, string> {
  const numbers = new Map<string, string>()
  /** How many messages each call holds so far, by its number; "" for the top. */
  const held = new Map<string, number>()
  const next = (within: string) => {
    const count = (held.get(within) ?? 0) + 1
    held.set(within, count)
    return within === '' ? String(count) : `${within}.${count}`
  }
  /** The calls each lifeline handles, the innermost last, by their numbers. */
  type Open = ReadonlyMap<string, readonly string[]>
  const walk = (fragments: readonly InteractionFragment[], start: Open): Open => {
    let open = start
    const set = (lifeline: string, calls: readonly string[]) => (open = new Map(open).set(lifeline, calls))
    for (const fragment of fragments) {
      if (isMessage(fragment)) {
        const calls = open.get(fragment.from) ?? []
        const number = next(calls.at(-1) ?? '')
        numbers.set(fragment.id, number)
        if (fragment.kind === 'sync') set(fragment.to, [...(open.get(fragment.to) ?? []), number])
        else if (fragment.kind === 'reply') set(fragment.from, calls.slice(0, -1))
        else if (fragment.kind === 'destroy') set(fragment.to, [])
        continue
      }
      if (fragment.operator === 'alt') {
        const before = open
        for (const operand of fragment.operands) open = walk(operand.fragments, before)
      } else {
        for (const operand of fragment.operands) open = walk(operand.fragments, open)
      }
    }
    return open
  }
  walk(interaction.fragments, new Map())
  return numbers
}

/** What a message says on its link: "1.1: new". */
export function linkedMessageLabel(number: string, message: Message): string {
  return `${number}: ${message.text}`
}

/**
 * The lines a communication diagram draws: one per pair of lifelines and way round, in the order
 * of their first message, each listing its messages by number ("1: placeOrder() / 2: track()").
 * Only between lifelines `shown` says are on the view.
 */
export function communicationLines(interaction: Interaction, shown: (lifeline: string) => boolean): FlowLine[] {
  const numbers = messageNumbers(interaction)
  const lines = new Map<string, Omit<FlowLine, 'label'> & { messages: NonNullable<FlowLine['messages']> }>()
  const walk = (fragments: readonly InteractionFragment[]) => {
    for (const fragment of fragments) {
      if (!isMessage(fragment)) {
        for (const operand of fragment.operands) walk(operand.fragments)
        continue
      }
      if (!shown(fragment.from) || !shown(fragment.to)) continue
      const key = `${fragment.from} ${fragment.to}`
      const line = lines.get(key) ?? { from: fragment.from, to: fragment.to, steps: [], messages: [] }
      line.messages.push({ number: numbers.get(fragment.id)!, message: fragment })
      lines.set(key, line)
    }
  }
  walk(interaction.fragments)
  return [...lines.values()].map((line) => ({ ...line, label: line.messages.map((m) => linkedMessageLabel(m.number, m.message)).join(' / ') }))
}
