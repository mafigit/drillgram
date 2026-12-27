import type { CommentEvent } from '../comments'
import type { WorkspaceEvent } from '../events'
import type { History } from '../history'
import { changeEntry, commentEntry, moveEntry, replay, restoreEntry } from '../log'
import type { LogEntry } from '../log'
import type { ModelObject, View, Workspace } from '../workspace'

// Two people, or two devices of one, at work on one workspace apart from each other: what the tests
// of `bringTogether` (../bringTogether.ts) bring together, here and in the core's own
// (packages/core/js/__tests__/bringTogether.spec.ts), and what is counted for how often it refuses.

export type Random = () => number

/** mulberry32: numbers in [0, 1), the same for the same seed. */
export function streamOf(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const AT = '2026-01-01T09:00:00.000Z'

/** One side: a log, and the history it adds up to. What it does is written as the editor writes it. */
export class Side {
  readonly entries: LogEntry[]
  history: History
  private made = 0

  constructor(
    readonly name: string,
    start: readonly LogEntry[] = [],
  ) {
    this.entries = [...start]
    this.history = replay(start)
  }

  get ws(): Workspace {
    return this.history.states[this.history.cursor]!
  }

  private took(done: { history: History; entry?: LogEntry }): boolean {
    this.history = done.history
    if (done.entry) this.entries.push(done.entry)
    return done.entry !== undefined
  }

  private id = () => `${this.name}${++this.made}`

  /** Makes changes, one entry each. */
  do(...events: WorkspaceEvent[]): this {
    for (const event of events) this.took(changeEntry(this.history, event, AT, this.id()))
    return this
  }

  say(event: CommentEvent): this {
    this.took(commentEntry(this.history, event, AT, this.id()))
    return this
  }

  go(position: number): this {
    this.took(moveEntry(this.history, position, this.id()))
    return this
  }

  undo = (times = 1): this => this.go(this.history.cursor - times)
  redo = (times = 1): this => this.go(this.history.cursor + times)

  /** The version shown restored: what was undone is dropped. */
  restore(): this {
    this.took(restoreEntry(this.history, this.id()))
    return this
  }

  /** Deletes everything, as the server's "Start over" writes it. */
  startOver(): this {
    this.entries.splice(0, this.entries.length, { type: 'cleared' })
    this.history = replay(this.entries)
    return this
  }

  /** Goes on with another log in place of its own, as a device that took what was brought together. */
  take(entries: readonly LogEntry[]): this {
    this.entries.splice(0, this.entries.length, ...entries)
    this.history = replay(entries)
    return this
  }
}

const WORDS = ['Shop', 'Bank', 'Queue', 'Store', 'Mail', 'Ledger', 'Cart', 'Search']
const SAID = ['Uses', 'Reads', 'Writes', 'Asks', 'Tells']

type Act = (side: Side, random: Random) => WorkspaceEvent | undefined | void

const pick = <T>(random: Random, list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)]
const word = (random: Random) => pick(random, WORDS)!
const spot = (random: Random) => ({ x: Math.floor(random() * 60) * 40, y: Math.floor(random() * 40) * 40 })
const cardsOf = (view: View) => Object.keys(view.positions)
/** A view with this many cards at least; the Overview more often than any other. */
function viewWith(side: Side, random: Random, cards: number, fits: (view: View) => boolean = () => true): View | undefined {
  const views = side.ws.views.filter((view) => cardsOf(view).length >= cards && fits(view))
  return views[0] !== undefined && random() < 0.4 ? views[0] : pick(random, views)
}
const box = (side: Side, random: Random): ModelObject | undefined => pick(random, side.ws.model.objects)
const line = (side: Side, random: Random) => pick(random, side.ws.model.connections)
const modelled = (view: View) => view.flow === undefined && view.interaction === undefined

/** What a person does in the editor, by name: a change it makes now, none where there is nothing to do it to. */
export const ACTS = {
  add: (side, random) => {
    const view = viewWith(side, random, 0, modelled)
    const kind = pick(random, ['box', 'person', 'softwareSystem', 'container'] as const)!
    return { type: 'objectAdded', view: view?.id ?? side.ws.views[0]!.id, kind, name: word(random), details: random() < 0.5 ? { description: word(random) } : {}, ...(random() < 0.5 && { at: spot(random) }) }
  },
  /** A box put inside another, the first of them making the diagram there. */
  addInside: (side, random) => {
    const into = box(side, random)
    return into && { type: 'objectAdded', view: `inside-${into.id}`, kind: 'box', name: word(random), details: {} }
  },
  rename: (side, random) => {
    const object = box(side, random)
    return object && { type: 'objectRenamed', object: object.id, name: `${word(random)} ${Math.floor(random() * 9)}` }
  },
  /** The form of a box: it writes every field it shows, those nobody touched too. */
  edit: (side, random) => {
    const object = box(side, random)
    if (!object) return
    const form = { description: object.description ?? '', technology: object.technology ?? '', external: object.external ?? false }
    const roll = random()
    if (roll < 0.6) form.description = `${word(random)} ${Math.floor(random() * 99)}`
    else if (roll < 0.85) form.technology = word(random)
    else form.external = !form.external
    return { type: 'objectEdited', object: object.id, name: random() < 0.15 ? word(random) : object.name, details: form }
  },
  move: (side, random) => {
    const view = viewWith(side, random, 1)
    if (!view) return
    const objects = [...new Set([pick(random, cardsOf(view))!, ...(random() < 0.2 ? [pick(random, cardsOf(view))!] : [])])]
    return { type: 'objectsMoved', view: view.id, moves: objects.map((object) => ({ object, to: spot(random) })) }
  },
  /** A card put somewhere near, where there is room for it. */
  nudge: (side, random) => {
    const view = viewWith(side, random, 1)
    if (!view) return
    const object = pick(random, cardsOf(view))!
    const from = view.positions[object]!
    for (let i = 0; i < 12; i++) {
      const to = { x: from.x + Math.round(random() * 20 - 10) * 40, y: from.y + Math.round(random() * 16 - 8) * 40 }
      if (cardsOf(view).every((id) => id === object || Math.abs(view.positions[id]!.x - to.x) >= 280 || Math.abs(view.positions[id]!.y - to.y) >= 200)) return { type: 'objectsMoved', view: view.id, moves: [{ object, to }] }
    }
  },
  arrange: (side, random) => {
    const view = viewWith(side, random, 2)
    const from = spot(random)
    return view && { type: 'viewArranged', view: view.id, cards: cardsOf(view).map((object, i) => ({ object, to: { x: from.x + (i % 4) * 320, y: from.y + Math.floor(i / 4) * 240 }, size: { width: 200, height: 120 } })) }
  },
  connect: (side, random) => {
    const view = viewWith(side, random, 2, modelled)
    if (!view) return
    const from = pick(random, cardsOf(view))!
    const to = pick(random, cardsOf(view).filter((id) => id !== from))!
    return { type: 'connected', view: view.id, from, to, ...(random() < 0.4 && { label: pick(random, SAID)! }) }
  },
  label: (side, random) => {
    const newest = side.ws.model.connections.at(-1)
    const connection = random() < 0.5 ? newest : line(side, random)
    return connection && { type: 'connectionLabelled', connection: connection.id, label: `${pick(random, SAID)!} ${Math.floor(random() * 9)}` }
  },
  colour: (side, random) => {
    const connection = line(side, random)
    return connection && { type: 'connectionColoured', connection: connection.id, colour: pick(random, ['red', 'blue', 'green'] as const) }
  },
  deleteBox: (side, random) => {
    const object = box(side, random)
    return object && { type: 'objectsRemoved', objects: [object.id] }
  },
  deleteLine: (side, random) => {
    const connection = line(side, random)
    return connection && { type: 'connectionsRemoved', connections: [connection.id] }
  },
  takeOff: (side, random) => {
    const view = viewWith(side, random, 2)
    return view && { type: 'cardsRemoved', view: view.id, objects: [pick(random, cardsOf(view))!] }
  },
  addView: (side, random) => ({ type: 'viewAdded', view: side.ws.views[0]!.id, name: word(random), copy: random() < 0.5 }),
  frame: (side, random) => {
    const view = viewWith(side, random, 2, modelled)
    return view && { type: 'cardsGrouped', view: view.id, objects: cardsOf(view).filter(() => random() < 0.4), name: word(random) }
  },
  tag: (side, random) => {
    const object = box(side, random)
    return object && { type: 'objectTagged', object: object.id, group: pick(random, ['Team', 'State'])!, tag: pick(random, ['Red', 'Blue', 'Old'])! }
  },
  decide: (side, random) => {
    const { decisions } = side.ws
    const old = random() < 0.4 ? pick(random, decisions ?? []) : undefined
    const about = box(side, random)
    if (old && random() < 0.5) return { type: 'decisionEdited', number: old.number, title: `${word(random)} ${Math.floor(random() * 9)}` }
    if (old) return { type: 'decisionStatusSet', number: old.number, status: 'accepted' }
    return { type: 'decisionAdded', title: `Use ${word(random)}`, date: '2026-01-01', ...(about && { boxes: [about.id] }) }
  },
  flow: (side, random) => {
    const flow = random() < 0.7 ? pick(random, side.ws.views.filter((view) => view.flow !== undefined)) : undefined
    if (!flow) return { type: 'flowAdded', view: side.ws.views[0]!.id, name: word(random) }
    const step = pick(random, flow.flow!.steps)
    const roll = random()
    if (step && roll < 0.2) return { type: 'flowStepEdited', view: flow.id, step: step.id, text: word(random) }
    if (step && roll < 0.3) return { type: 'flowStepMoved', view: flow.id, step: step.id, position: 0 }
    const connection = line(side, random)
    return connection && { type: 'flowStepAdded', view: flow.id, connection: connection.id, text: word(random) }
  },
  message: (side, random) => {
    const shown = random() < 0.7 ? pick(random, side.ws.views.filter((view) => view.interaction !== undefined)) : undefined
    const [from, to] = [box(side, random), box(side, random)]
    if (!from || !to) return
    if (!shown) return { type: 'interactionAdded', view: side.ws.views[0]!.id, name: word(random), lifelines: [...new Set([from.id, to.id])] }
    return { type: 'messageAdded', view: shown.id, kind: 'sync', from: from.id, to: to.id, text: word(random) }
  },
  import: (side, random) => ({
    type: 'diagramImported',
    view: side.ws.views[0]!.id,
    diagram: {
      level: 'context',
      elements: ['a', 'b', 'c'].map((id) => ({ id, kind: 'box', name: `${word(random)} ${id}` })),
      relationships: [{ from: 'a', to: 'b', label: 'Uses' }, { from: 'b', to: 'c' }],
    },
  }),
  comment: (side, random) => {
    const thread = random() < 0.5 ? pick(random, side.history.comments) : undefined
    const roll = random()
    const n = Math.floor(random() * 1e9).toString(36)
    if (!thread) {
      const view = viewWith(side, random, 1)
      const object = view && pick(random, cardsOf(view))
      side.say({ type: 'started', thread: `t${n}`, comment: `m${n}`, view: view?.id ?? side.ws.views[0]!.id, at: spot(random), ...(object !== undefined && random() < 0.7 && { card: { object, offset: { x: 4, y: 4 } } }), author: side.name, text: word(random) })
    } else if (roll < 0.6) side.say({ type: 'replied', thread: thread.id, comment: `m${n}`, author: side.name, text: word(random) })
    else side.say({ type: roll < 0.8 ? 'resolved' : 'deleted', thread: thread.id, author: side.name })
  },
  undo: (side, random) => void side.undo(1 + Math.floor(random() * 2)),
  /** Undo as people use it: what they just did themselves. */
  takeBack: (side, random) => {
    const last = side.entries.slice(-1 - Math.floor(random() * 2))
    if (last.every((entry) => entry.type === 'change' && entry.id.startsWith(side.name))) side.undo(last.length)
  },
  redo: (side) => void side.redo(),
  restore: (side) => void side.restore(),
  /** A card pulled larger or smaller at a corner, now and then the one at the top left. */
  resize: (side, random) => {
    const view = viewWith(side, random, 1)
    if (!view) return
    const object = pick(random, cardsOf(view))!
    const from = view.positions[object]!
    return { type: 'cardResized', view: view.id, object, size: { width: 200 + Math.floor(random() * 12) * 40, height: 120 + Math.floor(random() * 8) * 40 }, ...(random() < 0.3 && { to: { x: from.x - 40, y: from.y - 40 } }) }
  },
} satisfies Record<string, Act>

export type Habits = Partial<Record<keyof typeof ACTS, number>>

/** Everything about as often as the next: what the rule has to hold for. */
export const ANYTHING: Habits = Object.fromEntries(Object.keys(ACTS).map((name) => [name, 1]))

/** An hour of a person at a diagram: mostly adding, naming, connecting and moving, seldom a deletion. */
export const AN_HOUR: Habits = { add: 14, addInside: 5, rename: 8, edit: 10, nudge: 24, arrange: 2, connect: 12, label: 8, colour: 1, deleteBox: 2, deleteLine: 2, takeOff: 1, addView: 1, frame: 2, tag: 2, decide: 1, flow: 2, import: 0.5, comment: 3, takeBack: 4, redo: 1 }

/** Has a side do so many things, drawn by how often its habits name each. */
export function work(side: Side, random: Random, times: number, habits: Habits = ANYTHING): Side {
  const all = Object.entries(habits) as [keyof typeof ACTS, number][]
  const sum = all.reduce((n, [, often]) => n + often, 0)
  for (let i = 0; i < times; i++) {
    let roll = random() * sum
    const [name] = all.find(([, often]) => (roll -= often) < 0) ?? all[0]!
    const event = (ACTS[name] as Act)(side, random)
    if (event) side.do(event)
  }
  return side
}

/** Two sides that went on from the same log. */
export function twoSides(random: Random, { start = 8, first = 6, second = 6, habits = ANYTHING }: { start?: number; first?: number; second?: number; habits?: Habits } = {}): { shared: Side; first: Side; second: Side } {
  const shared = work(new Side('s'), random, start, habits)
  return { shared, first: work(new Side('f', shared.entries), random, first, habits), second: work(new Side('g', shared.entries), random, second, habits) }
}
