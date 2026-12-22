import { describe, expect, it } from 'vitest'
import { applyEvent } from '../events'
import { record, startHistory } from '../history'
import { validateWorkspace } from '../workspace'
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

  it('is made once for the log, not once to see whether it changes anything and once more', () => {
    const event = plainChanges(SMALL)['a box added']!
    const once = readsOf(() => applyEvent(counting(largeWorkspace(SMALL)), event))
    const history = startHistory(counting(largeWorkspace(SMALL)))
    const logged = readsOf(() => record(history, event, '2026-01-01T09:00:00.000Z'))
    expect(logged).toBe(once)
  })
})
