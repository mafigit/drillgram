import { describe, expect, it } from 'vitest'
import { MAX_LOG, ROOT_VIEW_ID, changeEntry, commentEntry, emptyWorkspace, moveEntry, replay, restoreEntry, startHistory } from '@drillgram/model'
import type { CommentEvent, History, LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { withoutChange } from '../withoutChange'

// What stays of a user's work when one change of it is taken back (J197). The core's is held to
// this one in packages/core/js/__tests__/withoutChange.spec.ts.

const AT = '2026-01-01T09:00:00.000Z'
const change = (id: string, event: WorkspaceEvent): LogEntry => ({ id, type: 'change', at: AT, event })
const add = (id: string, name: string) => change(id, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const rename = (id: string, object: string, name: string) => change(id, { type: 'objectRenamed', object, name })
const went = (id: string, position: number): LogEntry => ({ id, type: 'wentTo', position })
const said = (id: string, event: Partial<CommentEvent>): LogEntry => ({ id, type: 'comment', at: AT, event: { thread: 't', comment: id, author: 'Ann', text: 'Why?', ...event } as CommentEvent })
const now = (history: History): Workspace => history.states[history.cursor]!
const names = (history: History) => now(history).model.objects.map(({ name }) => name)
const EMPTY = startHistory(emptyWorkspace())

/** What stays of `later` once the first is taken back, by the entries' ids, and what is shown then. */
function without(refused: LogEntry, later: LogEntry[], before: LogEntry[] = []) {
  const from = replay(before, EMPTY)
  const { entries, more } = withoutChange(from, refused, later)
  const left = replay(entries, from)
  return { ids: entries.map(({ id }) => id), entries, more, left, names: names(left) }
}

describe('what stays when a change is taken back', () => {
  it('is all that does not need it', () => {
    expect(without(add('x', 'Large'), [add('a', 'Shop'), rename('b', 'Shop', 'Store'), add('c', 'Bank')])).toMatchObject({ ids: ['a', 'b', 'c'], more: false, names: ['Store', 'Bank'] })
  })

  it('is not what was done to what came with it, nor what was made of that', () => {
    const line = change('c', { type: 'connected', view: ROOT_VIEW_ID, from: 'Shop', to: 'Large' })
    expect(without(add('x', 'Large'), [add('a', 'Shop'), rename('b', 'Large', 'Huge'), line, rename('d', 'Shop', 'Store')])).toMatchObject({ ids: ['a', 'd'], more: true, names: ['Store'] })
  })

  it('is nothing that would land on another box: the second "Shop" is the first without the one taken back', () => {
    const later = [add('a', 'Shop'), rename('b', 'Shop2', 'Mine')]
    // Without the first Shop, the second would be `Shop`, and its rename would find no `Shop2`.
    expect(without(add('x', 'Shop'), later)).toMatchObject({ ids: [], more: true, names: [] })
    // A third Shop would be `Shop3` with it and `Shop2` without: what is meant for the second is not for it.
    expect(without(add('x', 'Shop'), [add('a', 'Shop'), rename('b', 'Shop3', 'Third')], [add('o', 'Shop')])).toMatchObject({ ids: [], more: true, names: ['Shop'] })
  })

  it('counts the places of undo and redo without it', () => {
    // Two changes, both undone, one made again.
    const result = without(add('x', 'Large'), [add('a', 'Shop'), add('b', 'Bank'), went('u', 2), went('r', 3)], [add('o', 'Old')])
    expect(result).toMatchObject({ more: false, names: ['Old', 'Shop'] })
    expect(result.entries.slice(2)).toEqual([went('u', 1), went('r', 2)])
    expect(result.left.log.length).toBe(3)
  })

  it('undoes and redoes what stays where the user left it', () => {
    const { left } = without(add('x', 'Large'), [add('a', 'Shop'), add('b', 'Bank'), went('u', 2)])
    expect(left.cursor).toBe(1)
    expect(names(left)).toEqual(['Shop'])
    expect(names(replay([went('r', 2)], left))).toEqual(['Shop', 'Bank'])
  })

  it('is no change when only the one taken back was undone and made again', () => {
    expect(without(add('x', 'Large'), [went('u', 0), went('r', 1), add('a', 'Shop')])).toMatchObject({ ids: ['a'], more: false, names: ['Shop'] })
    // Undone and gone for good by the next change: it was needed by nothing.
    expect(without(add('x', 'Shop'), [went('u', 0), add('a', 'Shop'), rename('b', 'Shop', 'Mine')])).toMatchObject({ ids: ['a', 'b'], more: false, names: ['Mine'] })
  })

  it('is a version restored since', () => {
    const { left, ids } = without(add('x', 'Large'), [add('a', 'Shop'), add('b', 'Bank'), went('u', 2), { id: 's', type: 'restored', position: 2 }])
    expect(ids).toEqual(['a', 'b', 'u', 's'])
    expect(left.log).toHaveLength(1)
    expect(names(left)).toEqual(['Shop'])
  })

  it('is what somebody said, but not on a card that came with it, nor an answer to that', () => {
    const on = (object: string) => ({ type: 'started' as const, view: ROOT_VIEW_ID, at: { x: 1, y: 2 }, card: { object, offset: { x: 0, y: 0 } } })
    // Of what is not there it stays, as when its card is deleted.
    expect(without(add('x', 'Large'), [said('a', on('Large'))])).toMatchObject({ ids: ['a'], more: false })
    // But not on another card of the same id.
    expect(without(add('x', 'Shop'), [add('a', 'Shop'), said('b', { ...on('Shop'), thread: 'one' }), add('c', 'Other'), said('d', { ...on('Other'), thread: 'two' })])).toMatchObject({ ids: ['b', 'c', 'd'], more: true })
  })

  it('is a label with the line it was given to', () => {
    const line = change('l', { type: 'connected', view: ROOT_VIEW_ID, from: 'A', to: 'B' })
    const label = change('m', { type: 'connectionLabelled', connection: 'c1', label: 'uses' })
    const { left, ids } = without(add('x', 'Large'), [line, label, went('u', 3), went('r', 4)], [add('a', 'A'), add('b', 'B')])
    expect(ids).toEqual(['l', 'm', 'u', 'r'])
    expect(now(left).model.connections).toMatchObject([{ label: 'uses' }])
    expect(left.log).toHaveLength(3)
  })

  it('is no label that would go into the change that drew its line, for it was a step of its own', () => {
    const line = change('l', { type: 'connected', view: ROOT_VIEW_ID, from: 'A', to: 'B' })
    const label = change('m', { type: 'connectionLabelled', connection: 'c1', label: 'uses' })
    const { ids, more, left } = without(add('x', 'Large'), [label, went('u', 4)], [add('a', 'A'), add('b', 'B'), line])
    expect({ ids, more }).toEqual({ ids: [], more: true })
    expect(now(left).model.connections[0]!.label).not.toBe('uses')
  })

  it('holds in a log so long that its oldest changes are gone', () => {
    const before = Array.from({ length: MAX_LOG }, (_, n) => add(`o${n}`, `Old ${n}`))
    const from = replay(before, EMPTY)
    const later = [add('a', 'Shop'), add('b', 'Bank'), went('u', MAX_LOG - 1)]
    const { entries, more } = withoutChange(from, add('x', 'Large'), later)
    expect(more).toBe(false)
    expect(names(replay(entries, from)).slice(-2)).toEqual([`Old ${MAX_LOG - 1}`, 'Shop'])
  })
})

/** mulberry32. */
function seeded(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// By random work. What a thing is, this test knows by the change that made it, not by its id: so it
// can say of an id whether it is the same thing with the change that is taken back and without it.
describe('what stays of any work', () => {
  const NAMES = ['Shop', 'Shop', 'Bank', 'Café', 'Shop 2']

  /** A user's next deed on a history, or none that does anything. */
  function deed(history: History, id: string, random: () => number): { history: History; entry?: LogEntry } {
    const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)]
    const { model, views, tags } = now(history)
    const [box, other, line, view] = [pick(model.objects)?.id, pick(model.objects)?.id, pick(model.connections)?.id, pick(views.filter(({ flow }) => flow === undefined))?.id ?? ROOT_VIEW_ID]
    const make = (event: WorkspaceEvent) => changeEntry(history, event, AT, id)
    const roll = random() * 24
    if (roll < 7 || box === undefined || other === undefined) return make({ type: 'objectAdded', view, kind: random() < 0.7 ? 'softwareSystem' : 'person', name: pick(NAMES)! })
    if (roll < 9) return make({ type: 'objectRenamed', object: box, name: `${pick(NAMES)!} ${id}` })
    if (roll < 11) return make({ type: 'connected', view, from: box, to: other, ...(random() < 0.5 && { label: 'uses' }) })
    if (roll < 12 && line) return make({ type: 'connectionLabelled', connection: line, label: `by ${id}` })
    if (roll < 13) return make({ type: 'objectsRemoved', objects: [box] })
    if (roll < 14) return make({ type: 'cardsGrouped', view, objects: [box, other], name: 'Team' })
    if (roll < 15) return make({ type: 'objectTagged', object: box, group: pick(['Team', 'Status'])!, tag: pick(['New', 'Old'])! })
    if (roll < 15.5 && tags?.[0]?.tags[0]) return make({ type: 'tagRemoved', tag: tags[0].tags[0].id })
    if (roll < 16.5) return make({ type: 'viewAdded', view: `view-${id}`, name: 'More', copy: random() < 0.5 })
    if (roll < 17.5) return commentEntry(history, { type: 'started', thread: `t-${id}`, comment: 'c', view, at: { x: 1, y: 2 }, card: { object: box, offset: { x: 0, y: 0 } }, author: 'Ann', text: 'Why?' }, AT, id)
    if (roll < 18) return commentEntry(history, { type: 'replied', thread: history.comments.at(-1)?.id ?? 'none', comment: id, author: 'Bob', text: 'So.' }, AT, id)
    if (roll < 23) return moveEntry(history, Math.floor(random() * (history.log.length + 1)), id)
    return restoreEntry(history, id)
  }

  /** The things of a workspace, each by its kind and id. */
  const thingsOf = (ws: Workspace) => [
    ...ws.model.objects.map(({ id }) => `object ${id}`),
    ...ws.model.connections.map(({ id }) => `connection ${id}`),
    ...ws.views.flatMap((view) => [`view ${view.id}`, ...(view.groups ?? []).map(({ id }) => `group ${view.id} ${id}`)]),
    ...(ws.tags ?? []).flatMap((group) => [`tags ${group.id}`, ...group.tags.map(({ id }) => `tag ${id}`)]),
  ]

  /** A history followed entry by entry: which change made each thing, and which changes are done and undone. */
  class Followed {
    /** For each state, who made each thing in it. */
    private makers: Map<string, string>[]
    /** The entries in each step of the timeline: a label joins the line it was given to. */
    steps: string[][]
    constructor(public history: History) {
      const first = new Map(thingsOf(now(history)).map((thing) => [thing, 'before']))
      this.makers = history.states.map(() => first)
      this.steps = history.log.map(() => ['before'])
    }
    get made() {
      return this.makers[this.history.cursor]!
    }
    get done() {
      return this.steps.slice(0, this.history.cursor)
    }
    take(entry: LogEntry): void {
      const [was, made] = [this.history, this.made]
      const next = replay([entry], was)
      this.history = next
      if (next === was) return
      if (entry.type === 'restored') [this.makers, this.steps] = [this.makers.slice(0, next.cursor + 1), this.steps.slice(0, next.cursor)]
      if (entry.type !== 'change') return
      const joined = next.log.length === was.cursor
      const at = joined ? was.cursor - 1 : was.cursor
      this.steps = [...this.steps.slice(0, at), joined ? [...this.steps[at]!, entry.id] : [entry.id]]
      this.makers = [...this.makers.slice(0, at + 1), new Map(thingsOf(now(next)).map((thing) => [thing, made.get(thing) ?? entry.id]))]
    }
  }

  /** What an entry is about: the things its fields name, each with who made it. */
  const about = (entry: LogEntry, made: Map<string, string>): string[] => {
    if (entry.type !== 'change' && entry.type !== 'comment') return []
    const { object, objects = [], from, to, connection, view, tag, card, type } = entry.event as unknown as Record<string, string> & { objects?: string[]; card?: { object: string } }
    const named = [...[object, ...objects, from, to, card?.object].map((id) => `object ${id}`), `connection ${connection}`, `view ${view}`, ...(type === 'tagRemoved' ? [`tag ${tag}`] : [])]
    return named.map((thing) => `${thing} of ${made.get(thing)}`)
  }
  /** Whether a word of an entry, a name too, reads as the id of a thing that is another one here. */
  const readsAsAnother = (entry: LogEntry, meant: Map<string, string>, here: Map<string, string>) => {
    const words = new Set(JSON.stringify((entry as { event: unknown }).event).split(/[^A-Za-z0-9_-]+/))
    return [...here].some(([thing, maker]) => meant.has(thing) && meant.get(thing) !== maker && words.has(thing.slice(thing.lastIndexOf(' ') + 1)))
  }

  it('is about the same things, in the same order, done and undone as before; and nothing goes without need', () => {
    const counts = { kept: 0, gone: 0, whole: 0, moved: 0, others: 0 }
    // What is wrong, asked of all at once: an `expect` for each of these questions, 70,000, took half of the time.
    const wrong: string[] = []
    const same = (is: unknown, meant: unknown, what: string) => {
      const [a, b] = [JSON.stringify(is), JSON.stringify(meant)]
      if (a !== b) wrong.push(`${what}: ${a}, not ${b}`)
    }
    for (let seed = 1; seed <= 3000; seed++) {
      const random = seeded(seed)
      let history = EMPTY
      const all: LogEntry[] = []
      for (let n = 0; all.length < 14 && n < 40; n++) {
        const made = deed(history, `e${n}`, random)
        history = made.history
        if (made.entry) all.push(made.entry)
      }
      const at = all.findIndex((entry, i) => i >= Math.floor(random() * 5) && entry.type === 'change')
      if (at < 0) continue
      const before = replay(all.slice(0, at), EMPTY)
      const [refused, later] = [all[at]!, all.slice(at + 1)]
      const { entries, more } = withoutChange(before, refused, later)
      const stays = new Set(entries.map(({ id }) => id))
      const [withIt, without] = [new Followed(before), new Followed(before)]
      withIt.take(refused)
      const places = new Map(entries.map((entry) => [entry.id, entry]))
      for (const entry of later) {
        const where = `seed ${seed}, ${entry.id}`
        const kept = places.get(entry.id)
        if (kept && entry.type !== 'wentTo' && entry.type !== 'restored') {
          // Never on what it was not meant for: each thing it names is that one, or is not there. The
          // model passes over what is not there, as where somebody else deleted it first.
          const [meant, here] = [about(entry, withIt.made), about(entry, without.made)]
          same(here.filter((thing, i) => thing !== meant[i] && !thing.endsWith(' of undefined')), [], `${where} is about others`)
        }
        if (entry.type === 'change') {
          const another = !kept && readsAsAnother(entry, withIt.made, without.made)
          /** What it makes there, how many steps it adds, and whether it does anything. */
          const taken = (page: Followed) => {
            const [had, steps, was] = [page.made, page.done.length, page.history]
            page.take(entry)
            return { news: [...page.made.keys()].filter((thing) => !had.has(thing)).join(), steps: page.done.length - steps, does: page.history !== was }
          }
          // What does not stay is only tried where it would have been.
          const [made, tried] = [taken(withIt), taken(kept ? without : new Followed(without.history))]
          const alike = made.news === tried.news && tried.does && tried.steps === made.steps
          // What it makes has the same ids, and it is a step of its own if it was one. And it goes only when it has to.
          if (kept) same(alike, true, `${where} makes the same`)
          else same(alike && !another, false, `${where} goes without need`)
          if (!kept && alike) counts.others++
          counts[kept ? 'kept' : 'gone']++
        } else {
          if (kept?.type === 'wentTo') counts.moved++
          withIt.take(entry)
          if (kept) without.take(kept)
        }
        // Undone here is undone there: the same work, but for what is gone.
        const left = (steps: string[][]) => steps.map((step) => step.filter((id) => id === 'before' || stays.has(id))).filter((step) => step.length > 0)
        same(without.done, left(withIt.done), `${where}, done`)
        // What was undone can be made again, in its order. More of it than before where the change that ended that is gone.
        const undone = left(withIt.steps)
        same(without.steps.slice(0, undone.length), undone, `${where}, undone`)
      }
      const told = later.some((entry) => !stays.has(entry.id) && entry.type !== 'wentTo' && entry.type !== 'restored')
      same(more, told, `seed ${seed}: says whether more went`)
      if (!more) counts.whole++
    }
    expect(wrong.slice(0, 5)).toEqual([])
    // Half of what these came to.
    expect(counts.kept).toBeGreaterThan(10000)
    expect(counts.gone).toBeGreaterThan(2500)
    expect(counts.whole).toBeGreaterThan(600)
    expect(counts.moved).toBeGreaterThan(2500)
    expect(counts.others).toBeGreaterThan(80)
  })
})
