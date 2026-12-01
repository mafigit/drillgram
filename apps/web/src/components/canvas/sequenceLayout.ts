import { FRAME } from '@drillgram/model'
import type { Size } from '@drillgram/model'

// A flow drawn as a sequence diagram (J97), C4's other style of a dynamic diagram (the book,
// ch. 7): the participants left to right at the top, a lifeline down from each, the steps top to
// bottom as horizontal arrows from lifeline to lifeline, each with its label over it. The canvas
// and the export draw it from the same places. Pure: the sizes of the cards and the labels come in.

export interface SequenceInput {
  /** The cards of the flow in the order they first take part; `inside`: a part of the flow's box. */
  participants: readonly { id: string; size: Size; inside: boolean }[]
  /** The steps in their order, each with the label drawn over it. */
  messages: readonly { id: string; from: string; to: string; label: string; reply: boolean }[]
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface SequenceMessage {
  id: string
  from: string
  to: string
  label: string
  reply: boolean
  /** The height of its arrow. */
  y: number
  /** Where its arrow starts (the lifeline of `from`) and ends (that of `to`). */
  x1: number
  x2: number
  direction: 'left' | 'right'
  /** Its label, over the arrow and between its ends. */
  labelBox: Box
}

export interface SequenceLayout {
  /** The participants left to right: those inside the box next to each other. */
  order: string[]
  /** Where each card stands. */
  cards: Record<string, Box>
  lifelines: { id: string; x: number; top: number; bottom: number }[]
  messages: SequenceMessage[]
  /** The frame of the flow's box around the participants inside it, their lifelines included. */
  boundary?: Box
}

/** Room between two cards; between the label of a step and the ends of its arrow; under a card before the first step. */
const GAP = 80
const LABEL_ROOM = 16
const FIRST = 28
/** Between the label and its arrow, and from one step to the next. */
const OVER = 4
const BETWEEN = 20
/** The lifelines reach this far past the last step. */
const TAIL = 32

/** The participants left to right, their lifelines and the steps, for cards and labels of these sizes. */
export function sequenceLayout(input: SequenceInput, measure: (label: string) => Size): SequenceLayout {
  // Those inside the flow's box stand together, where the first of them takes part: the boundary
  // is one frame around them.
  const firstInside = input.participants.findIndex((p) => p.inside)
  const outside = input.participants.filter((p) => !p.inside)
  const inside = input.participants.filter((p) => p.inside)
  const before = firstInside === -1 ? outside.length : input.participants.slice(0, firstInside).length
  const ordered = [...outside.slice(0, before), ...inside, ...outside.slice(before)]
  const column = new Map(ordered.map((p, i) => [p.id, i]))

  // The middles of the columns: the cards GAP apart, and where the boundary's edge runs between
  // two of them, its room too.
  const middle: number[] = []
  ordered.forEach((p, i) => {
    if (i === 0) return middle.push(p.size.width / 2)
    const last = ordered[i - 1]!
    const gap = GAP + (last.inside !== p.inside ? FRAME.side : 0)
    middle.push(middle[i - 1]! + last.size.width / 2 + gap + p.size.width / 2)
  })
  const labels = input.messages.map((m) => measure(m.label))
  // Each step's label fits between the ends of its arrow: the columns right of a step that is
  // too short move right. A later move only widens what was wide enough already.
  input.messages.forEach((m, i) => {
    const a = column.get(m.from)
    const b = column.get(m.to)
    if (a === undefined || b === undefined || a === b) return
    const [lo, hi] = a < b ? [a, b] : [b, a]
    const short = labels[i]!.width + 2 * LABEL_ROOM - (middle[hi]! - middle[lo]!)
    if (short > 0) for (let c = hi; c < middle.length; c++) middle[c]! += short
  })

  const cards: Record<string, Box> = {}
  ordered.forEach((p, i) => (cards[p.id] = { x: middle[i]! - p.size.width / 2, y: 0, ...p.size }))
  const bottom = Math.max(0, ...ordered.map((p) => p.size.height))

  const messages: SequenceMessage[] = []
  let y = bottom + FIRST
  input.messages.forEach((m, i) => {
    const a = column.get(m.from)
    const b = column.get(m.to)
    if (a === undefined || b === undefined) return
    const size = labels[i]!
    y += size.height + OVER
    const [x1, x2] = [middle[a]!, middle[b]!]
    messages.push({
      id: m.id,
      from: m.from,
      to: m.to,
      label: m.label,
      reply: m.reply,
      y,
      x1,
      x2,
      direction: x2 < x1 ? 'left' : 'right',
      labelBox: { x: (x1 + x2) / 2 - size.width / 2, y: y - OVER - size.height, ...size },
    })
    y += BETWEEN
  })
  const end = messages.length > 0 ? messages.at(-1)!.y + TAIL : bottom + FIRST + TAIL
  const lifelines = ordered.map((p, i) => ({ id: p.id, x: middle[i]!, top: p.size.height, bottom: end }))

  const framed = ordered.filter((p) => p.inside)
  const boundary =
    framed.length === 0
      ? undefined
      : (() => {
          const left = Math.min(...framed.map((p) => cards[p.id]!.x)) - FRAME.side
          const right = Math.max(...framed.map((p) => cards[p.id]!.x + p.size.width)) + FRAME.side
          return { x: left, y: -FRAME.top, width: right - left, height: end + FRAME.bottom + FRAME.top }
        })()
  return { order: ordered.map((p) => p.id), cards, lifelines, messages, ...(boundary && { boundary }) }
}
