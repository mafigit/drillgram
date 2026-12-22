// Workspaces to arrange (#119), seeded, each made by the model's own changes, for session.arrange.spec.ts:
// diagrams with everything Arrange has a rule for. A flat one with frames in frames and an
// activity's lanes, sticky notes and ports; one of a box opened, with cards around its frame and the
// box around that one; one of SysML parts inside each other, ports on their borders. A change the
// model refuses is left out, as a log leaves it out.
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, enclosingOf, nestedCards, openView } from '@drillgram/model'
import type { View, Workspace, WorkspaceEvent } from '@drillgram/model'

type Random = () => number
const pick = <T>(random: Random, from: readonly T[]): T => from[Math.floor(random() * from.length)]!
const some = <T>(random: Random, from: readonly T[], odds: number): T[] => from.filter(() => random() < odds)

/** What lines say: nothing, a word, more than a card is wide, and what no font of the core draws. */
const LABELS = [undefined, undefined, 'Uses', 'Reads from', 'Sends every order that was paid for to be packed and shipped', '数据', 'Ümlaut 𝒳', 'x'.repeat(120)]

/** A workspace that takes changes one by one; `now` is where it stands. */
class Made {
  now: Workspace = emptyWorkspace()
  constructor(readonly random: Random) {}

  /** The change made, if the model takes it: the boxes it added. */
  do(event: Record<string, unknown>): string[] {
    const before = new Set(this.now.model.objects.map((one) => one.id))
    try {
      const view = event['view'] as string | undefined
      this.now = applyEvent(view === undefined ? this.now : openView(this.now, view), event as WorkspaceEvent)
    } catch {
      return []
    }
    return this.now.model.objects.map((one) => one.id).filter((id) => !before.has(id))
  }

  view(id: string): View | undefined {
    return openView(this.now, id).views.find((one) => one.id === id)
  }

  cards(id: string): string[] {
    return Object.keys(this.view(id)?.positions ?? {})
  }

  /** A place on the grid now and then, else between its lines, near the others or far off. */
  place() {
    const { random } = this
    const at = (wide: number) => (random() < 0.7 ? 20 * Math.round((random() * wide) / 20) : random() * wide - wide / 4)
    return { x: at(1600), y: at(1000) }
  }

  add(view: string, kind: string, name: string, details?: Record<string, unknown>): string | undefined {
    const { random } = this
    const size = random() < 0.35 ? { width: 160 + 20 * Math.floor(random() * 16), height: 80 + (random() < 0.7 ? 20 * Math.floor(random() * 12) : random() * 200) } : undefined
    return this.do({ type: 'objectAdded', view, kind, name, at: this.place(), ...(details && { details }), ...(size && { size }) })[0]
  }

  line(view: string, from: string | undefined, to: string | undefined, rest: Record<string, unknown> = {}) {
    if (from === undefined || to === undefined) return
    const label = pick(this.random, LABELS)
    this.do({ type: 'connected', view, from, to, ...(label !== undefined && { label }), ...(this.random() < 0.2 && { technology: 'HTTPS' }), ...rest })
  }

  /** A line between two boxes, one way or the other. */
  eitherWay(view: string, one: string | undefined, other: string | undefined) {
    const back = this.random() < 0.5
    this.line(view, back ? other : one, back ? one : other)
  }

  /** Lines among the cards of a view, about as many as it has, some twice and both ways. */
  lines(view: string, cards = this.cards(view), rest: Record<string, unknown> = {}) {
    for (let n = Math.floor(cards.length * (0.4 + this.random())); n > 0; n--) this.line(view, pick(this.random, cards), pick(this.random, cards), rest)
  }

  /** Sticky notes, some stuck on a card, and ports on cards. */
  ridden(view: string) {
    const { random } = this
    for (const card of some(random, this.cards(view), 0.15)) this.do({ type: 'portAdded', view, object: card, name: pick(random, ['in', 'out', 'orders']), ...(random() < 0.4 && { at: this.place() }) })
    for (let n = Math.floor(random() * 3); n > 0; n--) {
      const note = this.do({ type: 'objectAdded', view, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Ask the shop' }, at: this.place() })[0]
      const cards = this.cards(view)
      if (note !== undefined && random() < 0.6) this.do({ type: 'noteAttached', view, note, object: pick(random, cards), ...(random() < 0.5 && { to: this.place() }) })
    }
  }

  /** Frames around some cards, the inner ones first, which the outer ones then take in whole; and lanes side by side. */
  frames(view: string) {
    const { random } = this
    const cards = this.cards(view)
    const frame = (objects: string[], style?: string) => this.do({ type: 'cardsGrouped', view, objects, name: `Frame ${this.view(view)?.groups?.length ?? 0} ${objects[0]}`, ...(style && { style }) })
    const lanes = random() < 0.4 ? 2 + Math.floor(random() * 2) : 0
    if (lanes > 0) {
      for (let lane = 0; lane < lanes; lane++) {
        const own = cards.filter((_, at) => at % (random() < 0.5 ? lanes : lanes + 1) === lane)
        if (own.length > 2 && random() < 0.4) frame(own.slice(0, 2))
        if (own.length > 0) frame(own, 'umlPartition')
      }
      return
    }
    for (let from = 0; from < cards.length && random() < 0.85; ) {
      const outer = cards.slice(from, from + 1 + Math.floor(random() * 5))
      if (outer.length > 3 && random() < 0.5) frame(outer.slice(0, 1))
      if (outer.length > 1 && random() < 0.6) frame(outer.slice(0, 2))
      frame(outer)
      from += outer.length + Math.floor(random() * 2)
    }
  }
}

const count = (random: Random, least: number, most: number) => least + Math.floor(random() * (most - least + 1))

/** Boxes on the Overview with lines, frames and lanes, notes and ports. */
export function flatWorld(random: Random): Workspace {
  const made = new Made(random)
  for (let n = count(random, 2, 9); n > 0; n--) made.add(ROOT_VIEW_ID, pick(random, ['box', 'person', 'softwareSystem']), `Box ${n}`)
  made.lines(ROOT_VIEW_ID)
  if (random() < 0.7) made.frames(ROOT_VIEW_ID)
  made.ridden(ROOT_VIEW_ID)
  return made.now
}

/**
 * A software system opened, and a container of it: cards inside the frame with neighbours around
 * it, lines to the frame itself, the system's own boundary around the container's; some opened
 * onto nothing yet.
 */
export function framedWorld(random: Random): Workspace {
  const made = new Made(random)
  const system = made.add(ROOT_VIEW_ID, 'softwareSystem', 'Shop')!
  const around = Array.from({ length: count(random, 1, 4) }, (_, n) => made.add(ROOT_VIEW_ID, n % 2 === 0 ? 'person' : 'softwareSystem', `Outside ${n}`))
  // Lines to the system as a whole run to its frame.
  for (const other of around) if (random() < 0.7) made.eitherWay(ROOT_VIEW_ID, system, other)
  const inside = `inside-${system}`
  const containers = Array.from({ length: count(random, 0, 5) }, (_, n) => made.add(inside, 'container', `Container ${n}`))
  const connect = (view: string, own: readonly (string | undefined)[], others: readonly (string | undefined)[]) => {
    for (const other of others) {
      if (random() < 0.4) made.do({ type: 'objectPlaced', view, object: other!, at: made.place() })
      for (const one of some(random, own, 0.45)) made.eitherWay(view, one, other)
    }
    made.lines(view, own.filter((id): id is string => id !== undefined))
  }
  if (containers.length > 0) connect(inside, containers, around)
  if (random() < 0.4) made.frames(inside)
  made.ridden(inside)
  const [first, ...siblings] = containers
  if (first !== undefined) {
    const deeper = `inside-${first}`
    const parts = Array.from({ length: count(random, 0, 4) }, (_, n) => made.add(deeper, 'component', `Component ${n}`))
    connect(deeper, parts.length > 0 ? parts : [first], [...siblings, ...around.slice(0, 2)])
    if (random() < 0.85) made.do({ type: 'viewEnclosingSet', view: deeper, shown: true })
    made.ridden(deeper)
  }
  return made.now
}

/** Parts in parts on a SysML view that shows them inside each other, with ports and lines at every depth. */
export function nestedWorld(random: Random): Workspace {
  const made = new Made(random)
  const part = (view: string, name: string) => made.add(view, 'box', name, { sysml: { metaclass: 'PartUsage' } })
  const all: string[] = []
  const deeper = (view: string, depth: number) => {
    for (let n = count(random, depth === 0 ? 1 : 0, 3); n > 0; n--) {
      const id = part(view, `part ${depth}.${n}`)
      if (id === undefined) continue
      all.push(id)
      if (depth < 2 && random() < 0.7) deeper(`inside-${id}`, depth + 1)
    }
  }
  deeper(ROOT_VIEW_ID, 0)
  made.do({ type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Inside each other', copy: false, sysml: { metaclass: 'ViewUsage' }, expose: random() < 0.8 ? all : some(random, all, 0.7) })
  const view = made.now.views.at(-1)!.id
  made.do({ type: 'viewNotationSet', view, notation: 'sysmlInterconnection' })
  made.lines(view, undefined, random() < 0.5 ? { sysml: { metaclass: 'ConnectionUsage' } } : {})
  if (random() < 0.3) made.frames(view)
  made.ridden(view)
  return made.now
}

/** What a view has that Arrange has a rule for, by name: counted, so that a check says what it saw. */
export function ruledIn(ws: Workspace, view: View): string[] {
  const groups = view.groups ?? []
  const objects = new Map(ws.model.objects.map((one) => [one.id, one]))
  const inside = (id: string): boolean => view.scope !== undefined && objects.get(id)?.parent === view.scope
  const cards = Object.keys(view.positions)
  const nested = nestedCards(ws, view)
  return [
    ...(groups.length > 0 ? ['frames'] : []),
    ...(groups.some((group) => group.parent !== undefined) ? ['frames in frames'] : []),
    ...(groups.filter((group) => group.style === 'umlPartition').length > 1 ? ['lanes'] : []),
    ...(cards.some((id) => objects.get(id)?.shape === 'stickyNote') ? ['notes'] : []),
    ...(Object.keys(view.attached ?? {}).length > 0 ? ['stuck'] : []),
    ...(view.scope !== undefined && cards.some(inside) && !cards.every(inside) ? ['a frame and neighbours'] : []),
    ...(view.scope !== undefined && cards.length > 0 && !cards.some(inside) ? ['a frame with nothing in it'] : []),
    ...((enclosingOf(ws, view.id)?.members.length ?? 0) > 0 ? ['the box around'] : []),
    ...(nested.size > 0 ? ['parts in parts'] : []),
    ...([...nested.values()].some((id) => nested.has(id)) ? ['parts in parts in parts'] : []),
    ...(view.flow !== undefined ? ['a flow'] : []),
    ...(view.interaction !== undefined ? ['an interaction'] : []),
  ]
}
