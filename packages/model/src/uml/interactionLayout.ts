import type { Size } from '../diagram/workspace'
import { combinedFragments, coveredLifelines, interactionMessages, isMessage } from './interaction'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, MessageKind } from './interaction'
import { messageTimes, timelineStyle } from './timing'
import type { TimelineStyle } from './timing'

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

// A timing diagram (J115): the same interaction, its lifelines bands along a time axis instead of
// columns. The bands are stacked top to bottom in the order of the columns (`order`, the
// interaction's lifelines), each card at the left of its band; then, on a state line, the name of
// each state at its level, and the axis. Times run left to right, `scale.unit` pixels a unit of
// time from `scale.x0`, the time 0: a state change at its time, on its level (a state line, the
// first state lowest, as PlantUML draws one) or as a crossing (a value lifeline, its value written
// between two); a message at its time (`messageTimes`), from the line of its sender to the line of
// its receiver; a constraint over its band, from its first time to its last. The axis is wide
// enough for every value and reaches one tick past the last time.

/** A band: its box (right of its card), how it is drawn, its levels or its values, its state changes. */
export interface TimingBand {
  id: string
  style: TimelineStyle
  box: InteractionBox
  /** A state line: each state at its level, its name at the left of the axis, in the order the states come. */
  levels: { state: string; y: number; labelBox: InteractionBox }[]
  /** A state line: where its line goes, from its first change to the end of the axis. */
  points: { x: number; y: number }[]
  /** A value lifeline: each value from its change to the next, its text inside. */
  values: { state: string; x1: number; x2: number; y: number; height: number; labelBox: InteractionBox }[]
  /** Its state changes in the order of time, each where it is drawn. */
  changes: { id: string; at: number; state: string; x: number; y: number }[]
}

export interface TimedMessage {
  id: string
  kind: MessageKind
  from: string
  to: string
  text: string
  /** When it is sent. */
  at: number
  /** Its line: down or up at its time from sender to receiver; a message to itself a loop. */
  points: { x: number; y: number }[]
  labelBox: InteractionBox
}

export interface LaidConstraint {
  id: string
  lifeline: string
  text: string
  from: number
  to?: number
  /** Its line, over its band: from its first time to its last, the same for a time constraint. */
  x1: number
  x2: number
  y: number
  labelBox: InteractionBox
}

export interface TimingLayout {
  order: string[]
  cards: Record<string, InteractionBox>
  bands: TimingBand[]
  messages: TimedMessage[]
  constraints: LaidConstraint[]
  axis: { y: number; x1: number; x2: number; ticks: { x: number; label: string }[] }
  /** The time 0 at `x0`, `unit` pixels a unit of time; ticks `step` units apart. */
  scale: { x0: number; unit: number; step: number }
}

/** Between the cards and the bands, between the names of the states and the axis, between two bands. */
const TIMING = { gap: 16, between: 12, pad: 12, level: 26, value: 28, tick: 56, row: 10, axis: 14, textRoom: 16 }

/** Ticks this many units apart: 1, 2, 5, 10, 20, … — the first that gives at most 16 of them. */
function tickStep(last: number): number {
  for (let power = 1; ; power *= 10) {
    for (const step of [1, 2, 5]) if (Math.floor(last / (step * power)) + 1 <= 16) return step * power
  }
}

/** The bands, state lines, values, messages, constraints and axis of a timing diagram, for cards and labels of these sizes. */
export function timingLayout(input: InteractionLayoutInput, measure: (text: string) => Size): TimingLayout {
  const { interaction } = input
  const order = input.lifelines.map((lifeline) => lifeline.id)
  const styleOf = new Map(interaction.lifelines.map((lifeline) => [lifeline.object, timelineStyle(lifeline)]))
  const on = new Set(order)
  const changes = (interaction.stateChanges ?? []).filter((change) => on.has(change.lifeline))
  const constraints = (interaction.timeConstraints ?? []).filter((constraint) => on.has(constraint.lifeline))
  const times = messageTimes(interaction)
  const messages = interactionMessages(interaction).filter((m) => on.has(m.from) && on.has(m.to))
  const changesOf = (id: string) => changes.filter((change) => change.lifeline === id)

  // The axis: one tick past the last time, `unit` pixels a unit, wide enough for each value.
  const last = Math.max(0, ...changes.map((c) => c.at), ...constraints.map((c) => c.to ?? c.from), ...messages.map((m) => times.get(m.id)!))
  const step = tickStep(last)
  const end = (Math.floor(last / step) + 1) * step
  let unit = TIMING.tick / step
  for (const id of order) {
    if (styleOf.get(id) !== 'value') continue
    const own = changesOf(id)
    own.forEach((change, i) => {
      const span = (own[i + 1]?.at ?? end) - change.at
      if (span > 0) unit = Math.max(unit, (measure(change.state).width + 2 * TIMING.textRoom) / span)
    })
  }

  // The left: the cards, then the names of the states.
  const cardsRight = Math.max(0, ...input.lifelines.map((lifeline) => lifeline.size.width))
  const levelsOf = (id: string) => (styleOf.get(id) === 'value' ? [] : [...new Set(changesOf(id).map((change) => change.state))])
  const namesX = cardsRight + TIMING.gap
  const namesWidth = Math.max(0, ...order.flatMap((id) => levelsOf(id).map((state) => measure(state).width)))
  const x0 = namesWidth > 0 ? namesX + namesWidth + TIMING.gap : namesX + TIMING.gap
  const x = (t: number) => x0 + t * unit
  const axisEnd = x(end)
  const textHeight = measure('{}').height
  const row = textHeight + TIMING.row

  const cards: Record<string, InteractionBox> = {}
  const bands: TimingBand[] = []
  const laidConstraints: LaidConstraint[] = []
  let y = 0
  for (const lifeline of input.lifelines) {
    const id = lifeline.id
    const style = styleOf.get(id) ?? 'state'
    const levels = levelsOf(id)
    const own = constraints.filter((constraint) => constraint.lifeline === id)
    const over = own.length > 0 ? own.length * row + TIMING.pad / 2 : 0
    const body = style === 'value' ? TIMING.value : Math.max(0, levels.length - 1) * TIMING.level
    const height = Math.max(lifeline.size.height, over + body + 2 * TIMING.pad)
    const bodyTop = y + over + (height - over - body) / 2
    cards[id] = { x: 0, y: y + (height - lifeline.size.height) / 2, ...lifeline.size }

    // A state line: the first state lowest; a value lifeline: one row in the middle.
    const levelY = new Map(levels.map((state, i) => [state, bodyTop + (levels.length - 1 - i) * TIMING.level]))
    const middle = bodyTop + body / 2
    const ownChanges = changesOf(id)
    const laidChanges = ownChanges.map((change) => ({ id: change.id, at: change.at, state: change.state, x: x(change.at), y: style === 'value' ? middle : levelY.get(change.state)! }))
    const points: { x: number; y: number }[] = []
    if (style === 'state') {
      laidChanges.forEach((change, i) => {
        const before = laidChanges[i - 1]
        if (before && before.y !== change.y) points.push({ x: change.x, y: before.y })
        if (!before || before.y !== change.y) points.push({ x: change.x, y: change.y })
      })
      if (laidChanges.length > 0) points.push({ x: axisEnd, y: laidChanges.at(-1)!.y })
    }
    const values =
      style !== 'value'
        ? []
        : laidChanges.map((change, i) => {
            const x2 = laidChanges[i + 1]?.x ?? axisEnd
            const size = measure(change.state)
            return { state: change.state, x1: change.x, x2, y: bodyTop, height: TIMING.value, labelBox: { x: (change.x + x2) / 2 - size.width / 2, y: middle - size.height / 2, ...size } }
          })
    bands.push({
      id,
      style,
      box: { x: cardsRight + TIMING.gap / 2, y, width: axisEnd - cardsRight - TIMING.gap / 2, height },
      levels: levels.map((state) => {
        const size = measure(state)
        return { state, y: levelY.get(state)!, labelBox: { x: x0 - TIMING.gap - size.width, y: levelY.get(state)! - size.height / 2, ...size } }
      }),
      points,
      values,
      changes: laidChanges,
    })
    own.forEach((constraint, i) => {
      const size = measure(constraint.text)
      const x1 = x(constraint.from)
      const x2 = x(constraint.to ?? constraint.from)
      const labelY = y + TIMING.pad / 2 + i * row
      laidConstraints.push({
        id: constraint.id,
        lifeline: id,
        text: constraint.text,
        from: constraint.from,
        ...(constraint.to !== undefined && { to: constraint.to }),
        x1,
        x2,
        y: labelY + size.height + TIMING.row / 2,
        labelBox: { x: (x1 + x2) / 2 - size.width / 2, y: labelY, ...size },
      })
    })
    y += height + TIMING.between
  }

  // Where a lifeline's line is at a time: the level of the state it is in, else the middle of its band.
  const lineAt = (id: string, t: number) => {
    const band = bands.find((b) => b.id === id)!
    const now = band.changes.filter((change) => change.at <= t).at(-1)
    if (band.style === 'state' && now) return now.y
    if (band.style === 'value' && band.values.length > 0) return band.values[0]!.y + TIMING.value / 2
    return band.levels.length > 0 ? band.levels.reduce((sum, level) => sum + level.y, 0) / band.levels.length : band.box.y + band.box.height / 2
  }
  const laidMessages = messages.map((m): TimedMessage => {
    const at = times.get(m.id)!
    const mx = x(at)
    const y1 = lineAt(m.from, at)
    const size = measure(m.text)
    if (m.from === m.to) {
      const points = [
        { x: mx, y: y1 },
        { x: mx + SELF_MESSAGE.width, y: y1 },
        { x: mx + SELF_MESSAGE.width, y: y1 + SELF_MESSAGE.height },
        { x: mx, y: y1 + SELF_MESSAGE.height },
      ]
      return { id: m.id, kind: m.kind, from: m.from, to: m.to, text: m.text, at, points, labelBox: { x: mx + SELF_MESSAGE.width + OVER, y: y1 + SELF_MESSAGE.height / 2 - size.height / 2, ...size } }
    }
    const y2 = lineAt(m.to, at)
    return {
      id: m.id,
      kind: m.kind,
      from: m.from,
      to: m.to,
      text: m.text,
      at,
      points: [
        { x: mx, y: y1 },
        { x: mx, y: y2 },
      ],
      labelBox: { x: mx + OVER + 2, y: (y1 + y2) / 2 - size.height / 2, ...size },
    }
  })

  const axisY = (bands.length > 0 ? y - TIMING.between : 0) + TIMING.axis
  const ticks = Array.from({ length: Math.round(end / step) + 1 }, (_, k) => ({ x: x(k * step), label: String(k * step) }))
  return { order, cards, bands, messages: laidMessages, constraints: laidConstraints, axis: { y: axisY, x1: x0, x2: axisEnd, ticks }, scale: { x0, unit, step } }
}
