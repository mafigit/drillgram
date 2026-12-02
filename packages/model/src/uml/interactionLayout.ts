import type { Size } from '../diagram/workspace'
import { combinedFragments, coveredLifelines, isMessage } from './interaction'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, MessageKind } from './interaction'

// Where a sequence diagram's parts stand (J107): a fixed layout, not the layout engine's. The
// lifelines are columns, the heads of their cards side by side at the top, as a flow drawn as a
// sequence stands (J97, apps/web canvas/sequenceLayout.ts, whose measures these are); each message
// is a row, top to bottom, its label over its arrow; a combined fragment is a box around its rows
// and the lifelines it covers, its operands parted by dashed lines, each with its guard. Activations
// follow from the messages: a synchronous call opens one on its receiver, the receiver's reply
// closes it. A created lifeline's head stands at the row of the message that creates it; a
// destroyed one ends at its row with a cross.
//
// Pure: the sizes of the cards and a measure of the labels come in. The canvas and the export
// draw from the same places; a timing diagram (UML 13/15) puts its bands where these columns are.

export interface InteractionBox {
  x: number
  y: number
  width: number
  height: number
}

export interface InteractionLayoutInput {
  /** The lifelines left to right, each with the size of its card. */
  lifelines: readonly { id: string; size: Size }[]
  interaction: Interaction
}

export interface LaidMessage {
  id: string
  /** Its row, 1 the first. */
  number: number
  kind: MessageKind
  from: string
  to: string
  text: string
  /** The height of its arrow; a message to itself goes out at this height and comes back `SELF_MESSAGE.height` lower. */
  y: number
  /** Where its arrow starts and ends: at a lifeline or its activation, or the edge of a created head. */
  x1: number
  x2: number
  direction: 'left' | 'right' | 'self'
  /** Its label, over the arrow. */
  labelBox: InteractionBox
}

export interface LaidFragment {
  id: string
  operator: InteractionOperator
  /** For `ref`: the interaction it names. */
  text?: string
  /** How deep inside other fragments it stands, 0 at the top. */
  depth: number
  box: InteractionBox
  /** Each operand: where it starts (under the line that parts it from the one before) and its guard's box. */
  operands: { top: number; guard?: string; guardBox?: InteractionBox }[]
}

export interface InteractionLayout {
  /** The lifelines left to right. */
  order: string[]
  /** Where each head stands. */
  cards: Record<string, InteractionBox>
  /** The dashed line down from each head; `destroyed`: it ends in a cross. */
  lifelines: { id: string; x: number; top: number; bottom: number; destroyed?: true }[]
  messages: LaidMessage[]
  activations: { lifeline: string; box: InteractionBox }[]
  /** Outer fragments before those inside them. */
  fragments: LaidFragment[]
}

/** Between two heads; between a label and the ends of its arrow; under the heads before the first row. */
const GAP = 80
const LABEL_ROOM = 16
const FIRST = 28
/** Between a label and its arrow, and from one row to the next. */
const OVER = 4
const BETWEEN = 20
/** The lifelines reach this far past the last row. */
const TAIL = 32
/** A message to itself: how far out it goes, and how much lower it comes back. */
export const SELF_MESSAGE = { width: 36, height: 14 }
/** An activation's width, and how far a nested one stands to the right. */
export const ACTIVATION_BAR = { width: 10, nest: 6 }
/** A combined fragment: its room beside its outer lifelines (less for each level inside another), its header, a guard's line, under its last row, between operands. */
const FRAGMENT = { side: 48, nest: 10, header: 24, guard: 18, bottom: 10, between: 8, label: 64 }
/** A `ref`'s height. */
const REF = 36

/** The heads, lifelines, rows, activations and fragments of an interaction, for cards and labels of these sizes. */
export function interactionLayout(input: InteractionLayoutInput, measure: (text: string) => Size): InteractionLayout {
  const order = input.lifelines.map((lifeline) => lifeline.id)
  const column = new Map(order.map((id, i) => [id, i]))
  const size = new Map(input.lifelines.map((lifeline) => [lifeline.id, lifeline.size]))
  const messages = flat(input.interaction.fragments)
  const labels = new Map(messages.map((m) => [m.id, measure(m.text)]))

  // The middles of the columns: the heads GAP apart, then wider where a label needs it.
  const middle: number[] = []
  input.lifelines.forEach((lifeline, i) => {
    if (i === 0) return middle.push(lifeline.size.width / 2)
    const last = input.lifelines[i - 1]!
    middle.push(middle[i - 1]! + last.size.width / 2 + GAP + lifeline.size.width / 2)
  })
  const widen = (from: number, by: number) => {
    if (by > 0) for (let c = from; c < middle.length; c++) middle[c]! += by
  }
  for (const m of messages) {
    const a = column.get(m.from)
    const b = column.get(m.to)
    if (a === undefined || b === undefined) continue
    const label = labels.get(m.id)!
    if (a === b) {
      // A message to itself: its label beside its loop, before the next column.
      if (a + 1 < middle.length) widen(a + 1, SELF_MESSAGE.width + label.width + 2 * LABEL_ROOM - (middle[a + 1]! - middle[a]! - size.get(order[a + 1]!)!.width / 2))
      continue
    }
    const [lo, hi] = a < b ? [a, b] : [b, a]
    // A create message ends at the edge of the head it creates.
    const head = m.kind === 'create' ? size.get(m.to)!.width / 2 : 0
    widen(hi, label.width + 2 * LABEL_ROOM + head - (middle[hi]! - middle[lo]!))
  }

  const headBottom = Math.max(0, ...input.lifelines.map((lifeline) => lifeline.size.height))
  const createdAt = new Map<string, number>()
  const laid: LaidMessage[] = []
  const fragments: LaidFragment[] = []
  /** The top, bottom and operands of each fragment, by id: their sides come when the rows are known. */
  const spans = new Map<string, { top: number; bottom: number; depth: number; operands: { top: number; guard?: string }[] }>()
  let y = headBottom + FIRST

  const walk = (items: readonly InteractionFragment[], depth: number) => {
    for (const item of items) {
      if (isMessage(item)) {
        const label = labels.get(item.id)!
        const created = item.kind === 'create' && item.from !== item.to ? size.get(item.to) : undefined
        y += Math.max(label.height + OVER, created ? created.height / 2 + OVER : 0)
        if (created) createdAt.set(item.to, y)
        laid.push({ id: item.id, number: laid.length + 1, kind: item.kind, from: item.from, to: item.to, text: item.text, y, x1: 0, x2: 0, direction: 'right', labelBox: { x: 0, y: y - OVER - label.height, ...label } })
        y += Math.max(BETWEEN, item.from === item.to ? SELF_MESSAGE.height + OVER : 0, created ? created.height / 2 + OVER : 0)
        continue
      }
      const top = y
      const operands: { top: number; guard?: string }[] = []
      if (item.operator === 'ref') {
        y += REF
      } else {
        y += FRAGMENT.header
        item.operands.forEach((operand, i) => {
          if (i > 0) y += FRAGMENT.between
          operands.push({ top: y - (i > 0 ? FRAGMENT.between / 2 : 0), ...(operand.guard && { guard: operand.guard }) })
          if (operand.guard) y += FRAGMENT.guard
          walk(operand.fragments, depth + 1)
          if (operand.fragments.length === 0) y += BETWEEN
        })
        y += FRAGMENT.bottom
      }
      spans.set(item.id, { top, bottom: y, depth, operands })
      y += BETWEEN
    }
  }
  walk(input.interaction.fragments, 0)
  const end = (laid.length > 0 || spans.size > 0 ? y - BETWEEN : headBottom + FIRST) + TAIL

  // Activations: a synchronous call opens one on its receiver, its reply closes it; a destroy closes
  // every one of its lifeline; what stays open ends under the last row.
  const open = new Map<string, number[]>()
  const bars: { lifeline: string; depth: number; top: number; bottom: number }[] = []
  for (const m of laid) {
    if (m.kind === 'sync' && m.from !== m.to) {
      const stack = open.get(m.to) ?? []
      stack.push(m.y)
      open.set(m.to, stack)
    } else if (m.kind === 'reply') {
      const stack = open.get(m.from) ?? []
      const top = stack.pop()
      if (top !== undefined) bars.push({ lifeline: m.from, depth: stack.length, top, bottom: m.y })
    } else if (m.kind === 'destroy') {
      const stack = open.get(m.to) ?? []
      while (stack.length > 0) bars.push({ lifeline: m.to, depth: stack.length - 1, top: stack.pop()!, bottom: m.y })
    }
  }
  const last = laid.at(-1)?.y ?? headBottom
  for (const [lifeline, stack] of open) stack.forEach((top, depth) => bars.push({ lifeline, depth, top, bottom: Math.max(top + BETWEEN, last + BETWEEN / 2) }))
  const activations = bars
    .sort((a, b) => a.depth - b.depth || a.top - b.top)
    .map((bar) => ({
      lifeline: bar.lifeline,
      box: { x: middle[column.get(bar.lifeline)!]! - ACTIVATION_BAR.width / 2 + bar.depth * ACTIVATION_BAR.nest, y: bar.top, width: ACTIVATION_BAR.width, height: bar.bottom - bar.top },
    }))
  /** How far from its lifeline an arrow starts or ends at a height: past the activations there. */
  const beside = (lifeline: string, at: number, side: 1 | -1) => {
    const here = bars.filter((bar) => bar.lifeline === lifeline && bar.top <= at && at <= bar.bottom)
    if (here.length === 0) return 0
    const deepest = Math.max(...here.map((bar) => bar.depth))
    return side > 0 ? ACTIVATION_BAR.width / 2 + deepest * ACTIVATION_BAR.nest : -ACTIVATION_BAR.width / 2
  }

  for (const m of laid) {
    const a = middle[column.get(m.from)!]!
    const b = middle[column.get(m.to)!]!
    const label = m.labelBox
    if (m.from === m.to) {
      const x = a + beside(m.from, m.y, 1)
      Object.assign(m, { x1: x, x2: x, direction: 'self', labelBox: { ...label, x: x + SELF_MESSAGE.width + OVER, y: m.y + SELF_MESSAGE.height / 2 - label.height / 2 } })
      continue
    }
    const side = b > a ? 1 : -1
    const x1 = a + beside(m.from, m.y, side as 1 | -1)
    const x2 = m.kind === 'create' ? b - (side * size.get(m.to)!.width) / 2 : b + beside(m.to, m.y, -side as 1 | -1)
    Object.assign(m, { x1, x2, direction: side > 0 ? 'right' : 'left', labelBox: { ...label, x: (x1 + x2) / 2 - label.width / 2 } })
  }

  const cards: Record<string, InteractionBox> = {}
  input.lifelines.forEach((lifeline, i) => {
    const at = createdAt.get(lifeline.id)
    cards[lifeline.id] = { x: middle[i]! - lifeline.size.width / 2, y: at === undefined ? 0 : at - lifeline.size.height / 2, ...lifeline.size }
  })
  const lifelines = input.lifelines.map((lifeline, i) => {
    const top = cards[lifeline.id]!.y + lifeline.size.height
    // A destroyed lifeline ends at its destroy, unless something later still goes to or from it.
    const destroy = laid.find((m) => m.kind === 'destroy' && m.to === lifeline.id)
    const later = destroy && laid.some((m) => m.number > destroy.number && (m.from === lifeline.id || m.to === lifeline.id))
    return { id: lifeline.id, x: middle[i]!, top, bottom: destroy && !later ? destroy.y : end, ...(destroy && !later && { destroyed: true as const }) }
  })

  // The sides of the fragments, outer ones first: around the lifelines each covers, wider than the
  // fragments inside it, and wide enough for its label and guards and the messages to itself in it.
  for (const fragment of combinedFragments(input.interaction)) {
    const span = spans.get(fragment.id)
    if (!span) continue
    const covered = coveredLifelines(input.interaction, fragment).map((id) => column.get(id)!).filter((c) => c !== undefined)
    if (covered.length === 0) continue
    const inset = FRAGMENT.side - Math.min(span.depth, 3) * FRAGMENT.nest
    const left = middle[Math.min(...covered)]! - inset
    const within = new Set(inside(fragment))
    const selfs = laid.filter((m) => within.has(m.id) && m.direction === 'self').map((m) => m.labelBox.x + m.labelBox.width + OVER)
    const words = Math.max(FRAGMENT.label + (fragment.text ? measure(fragment.text).width : 0), ...span.operands.map((operand) => (operand.guard ? FRAGMENT.label + measure(`[${operand.guard}]`).width : 0)))
    const right = Math.max(middle[Math.max(...covered)]! + inset, left + words, ...selfs)
    fragments.push({
      id: fragment.id,
      operator: fragment.operator,
      ...(fragment.text && { text: fragment.text }),
      depth: span.depth,
      box: { x: left, y: span.top, width: right - left, height: span.bottom - span.top },
      operands: span.operands.map((operand) => ({
        ...operand,
        ...(operand.guard && { guardBox: { x: left + FRAGMENT.label, y: operand.top + 2, ...measure(`[${operand.guard}]`) } }),
      })),
    })
  }
  return { order, cards, lifelines, messages: laid, activations, fragments }
}

/** The messages of a tree, top to bottom. */
function flat(items: readonly InteractionFragment[]): { id: string; kind: MessageKind; from: string; to: string; text: string }[] {
  return items.flatMap((item) => (isMessage(item) ? [item] : item.operands.flatMap((operand) => flat(operand.fragments))))
}

/** The ids of the messages inside a fragment, at any depth. */
function inside(fragment: CombinedFragment): string[] {
  return flat(fragment.operands.flatMap((operand) => operand.fragments)).map((m) => m.id)
}
