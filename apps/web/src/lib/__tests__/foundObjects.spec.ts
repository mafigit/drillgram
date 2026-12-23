import { describe, expect, it } from 'vitest'
import { applyEvent, viewTitle } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { largeWorkspace } from '../../../../../packages/model/src/diagram/testing/largeWorkspace'
import { foundObjects } from '../foundObjects'

// What the search looks through (J11): every box that stands on a diagram, and on which.

/** How often a view is asked for its id or its cards. */
let reads = 0
function counting(ws: Workspace): Workspace {
  for (const view of ws.views)
    for (const field of ['id', 'positions'] as const) {
      const value = view[field]
      Object.defineProperty(view, field, { enumerable: true, configurable: true, get: () => (reads++, value) })
    }
  return ws
}

describe('what the search looks through', () => {
  it('is every box with a card, with the diagram to go to: none for one on the open diagram, else the first that has it', () => {
    const large = largeWorkspace(3)
    const part = large.model.objects.find((object) => object.kind === 'component')!
    // One on two diagrams, one on none.
    const placed = applyEvent(large, { type: 'objectPlaced', view: 'landscape', object: part.id })
    const ws: Workspace = { ...placed, model: { ...placed.model, objects: [...placed.model.objects, { id: 'Nowhere', kind: 'box', name: 'Nowhere' }] } }
    for (const open of [ws.views[0]!, ws.views.find((view) => view.scope === part.parent)!]) {
      const wanted = ws.model.objects.flatMap(({ id, name, kind }) => {
        const first = ws.views.find((view) => Object.hasOwn(view.positions, id))
        return first ? [{ id, name, kind, where: Object.hasOwn(open.positions, id) ? undefined : viewTitle(ws, first.id) }] : []
      })
      expect(foundObjects(ws, open)).toEqual(wanted)
      expect(wanted.some(({ where }) => where === undefined)).toBe(true)
      expect(wanted.length).toBe(ws.model.objects.length - 1)
    }
  })

  it('is found by going over the views once, not once for each box', () => {
    const cost = (systems: number) => {
      const ws = counting(largeWorkspace(systems))
      reads = 0
      foundObjects(ws, ws.views.at(-1)!)
      return reads
    }
    // Four times the boxes and views: a look at every view for every box would be sixteen times.
    expect(cost(24) / cost(6)).toBeLessThan(5.5)
  })
})
