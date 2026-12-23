import { describe, expect, it } from 'vitest'
import { applyEvent } from '../events'
import { record, startHistory } from '../history'
import { CARD, ROOT_VIEW_ID, arrangeView, keptClearOfFrames, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'
import { SYSTEM_BOXES, largeWorkspace, plainChanges } from '../testing/largeWorkspace'

// A change costs what the workspace is large, not the square of it: with 2,000 boxes one box added
// held the page for over half a second (#119). Not measured in time, which a busy machine makes as
// long as it likes, but in how often the workspace is read: its parts count it themselves.

let reads = 0

/** The workspace with parts that count when they are asked for what every search asks: a box for its id and its box, a line for its id and its first end, a view for its id and its cards. */
function counting(ws: Workspace): Workspace {
  const count = <T extends object>(part: T, field: keyof T & string) => {
    const value = part[field]
    if (value !== undefined) Object.defineProperty(part, field, { enumerable: true, configurable: true, get: () => (reads++, value) })
  }
  for (const object of ws.model.objects) for (const field of ['id', 'parent'] as const) count(object, field)
  for (const connection of ws.model.connections) for (const field of ['id', 'from'] as const) count(connection, field)
  for (const view of ws.views) for (const field of ['id', 'positions'] as const) count(view, field)
  return ws
}

const readsOf = (work: () => void): number => {
  reads = 0
  work()
  return reads
}

const SMALL = 6
const LARGE = 4 * SMALL
/** Four times the boxes: four times the work, and some room. The square of it would be sixteen times. */
const MOST = 5.5

/** The containers with a UML port each, on their border on the view of their system and on the frame of their own. */
const withPorts = (ws: Workspace): Workspace =>
  ws.model.objects.filter((object) => object.kind === 'container').reduce((ported, { id, parent }) => applyEvent(ported, { type: 'portAdded', view: `inside-${parent}`, object: id, name: 'api' }), ws)

/** Its views of containers drawn as SysML's interconnection views, where parts go into their owners' cards. */
const interconnected = (ws: Workspace): Workspace => ({ ...ws, views: ws.views.map((view) => (view.id.startsWith('inside-Service') ? { ...view, notation: 'sysmlInterconnection' as const } : view)) })

describe('a change of a large workspace', () => {
  it('is measured on workspaces that are right and as large as they say', () => {
    for (const systems of [1, SMALL, LARGE]) {
      const ws = largeWorkspace(systems)
      expect(() => validateWorkspace(ws)).not.toThrow()
      expect(ws.model.objects).toHaveLength(systems * SYSTEM_BOXES)
    }
    // It tells a search through all boxes for each of them from one look at each.
    const search = (systems: number) => {
      const { objects } = counting(largeWorkspace(systems)).model
      return readsOf(() => objects.forEach((_, i) => objects.find((object) => object.id === objects.at(-1 - i)!.id)))
    }
    expect(search(LARGE) / search(SMALL)).toBeGreaterThan(2 * MOST)
  })

  const variants: [string, (ws: Workspace) => Workspace][] = [
    ['', (ws) => ws],
    [', its boxes with ports', withPorts],
    [', drawn in SysML', interconnected],
  ]
  for (const [variant, of] of variants)
    it.each(Object.keys(plainChanges(1)))(`costs no more than the workspace is larger: %s${variant}`, (change) => {
      const [small, large] = [SMALL, LARGE].map((systems) => {
        const ws = counting(of(largeWorkspace(systems)))
        const event = plainChanges(systems)[change]!
        let after = ws
        const cost = readsOf(() => (after = applyEvent(ws, event)))
        expect(after).not.toBe(ws)
        return cost
      })
      expect(large! / small!).toBeLessThan(MOST)
    })

  it('goes over the frames of those views alone on which it can have moved one', () => {
    /** The views whose cards are asked for, and how often anything is. */
    const asked = (systems: number, change: string) => {
      const ws = counting(largeWorkspace(systems))
      const after = applyEvent(ws, plainChanges(systems)[change]!)
      // Where each box stands is written down: finding it is one look.
      keptClearOfFrames(ws, after)
      const views = new Set<string>()
      for (const view of new Set([...ws.views, ...after.views])) {
        const { id, positions } = view
        Object.defineProperty(view, 'positions', { enumerable: true, configurable: true, get: () => (views.add(id), reads++, positions) })
      }
      const cost = readsOf(() => expect(keptClearOfFrames(ws, after)).toBe(after))
      return { views: [...views], cost }
    }
    // Nothing a frame is drawn by is another now: a look at what is another, and at no view but it.
    for (const change of ['a box renamed', 'a box with a view of its own renamed', 'a box edited', 'a box tagged', 'a line labelled']) {
      const { views, cost } = asked(LARGE, change)
      expect(views, change).toEqual([])
      expect(cost, change).toBeLessThan(10)
    }
    // Something of one view is (a line brings a card beside its frame, and takes it along): that one, however many more there are.
    // (A box that comes, goes or is of another kind is looked for among the cards of every view.)
    for (const change of ['a card moved', 'a card made larger', 'cards put in a frame', 'two boxes connected', 'a line deleted']) {
      expect(asked(SMALL, change).views, change).toHaveLength(1)
      expect(asked(LARGE, change).views, change).toHaveLength(1)
    }
  })

  // "Arrange", an import and a card put elsewhere by an agent hold every card against the others.
  it('holds a card that is arranged against those near it, not against all of the view', () => {
    const cost = (cards: number) => {
      const ids = Array.from({ length: cards }, (_, i) => `card${i}`)
      const across = Math.sqrt(cards)
      const places = ids.map((_, i) => {
        const [x, y] = [(i % across) * 320, Math.floor(i / across) * 240]
        return Object.defineProperty({ y } as { x: number; y: number }, 'x', { enumerable: true, get: () => (reads++, x) })
      })
      const ws: Workspace = {
        model: { objects: ids.map((id) => ({ id, kind: 'softwareSystem', name: id })), connections: [] },
        views: [{ id: ROOT_VIEW_ID, positions: Object.fromEntries(ids.map((id, i) => [id, places[i]!])), connections: [] }],
      }
      let after = ws
      const read = readsOf(() => (after = arrangeView(ws, ROOT_VIEW_ID, [{ object: ids[0]!, to: { x: -400, y: 0 }, size: CARD }])))
      expect(after).not.toBe(ws)
      return read
    }
    expect(cost(400) / cost(100)).toBeLessThan(MOST)
  })

  it('is made once for the log, not once to see whether it changes anything and once more', () => {
    const event = plainChanges(SMALL)['a box added']!
    const once = readsOf(() => applyEvent(counting(largeWorkspace(SMALL)), event))
    const history = startHistory(counting(largeWorkspace(SMALL)))
    const logged = readsOf(() => record(history, event, '2026-01-01T09:00:00.000Z'))
    expect(logged).toBe(once)
  })
})
