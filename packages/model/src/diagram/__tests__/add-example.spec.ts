import { describe, it, expect } from 'vitest'
import { addExample } from '../addExample'
import { applyEvent, describeEvent } from '../events'
import { EXAMPLES, exampleNamed, exampleWorkspace } from '../catalogue'
import { ROOT_VIEW_ID, addFlow, addObject, addView, cardSize, ensureViewInside, findViewInside, validateWorkspace } from '../workspace'
import type { View, Workspace } from '../workspace'

// An example of the catalogue (J90) added to the open view of a workspace that has something.

const shop = () => addObject(addObject({ model: { objects: [], connections: [] }, views: [{ id: ROOT_VIEW_ID, positions: {}, connections: [] }] }, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop'), ROOT_VIEW_ID, 'person', 'Customer')
const view = (ws: Workspace, id: string) => ws.views.find((v) => v.id === id)!
const byName = (ws: Workspace, name: string) => ws.model.objects.filter((o) => o.name === name)
const rightEdge = (v: View, ids: string[]) => Math.max(...ids.map((id) => v.positions[id]!.x + cardSize(v, id).width))

describe('adding an example to the open view', () => {
  for (const example of EXAMPLES) {
    it(`adds ${example.name} beside what is there, and keeps that as it was`, () => {
      const before = shop()
      const after = addExample(before, ROOT_VIEW_ID, example.id, example.edition)
      expect(() => validateWorkspace(after)).not.toThrow()
      const built = exampleWorkspace(example.id)!
      expect(after.model.objects).toHaveLength(before.model.objects.length + built.model.objects.length)
      expect(after.model.connections).toHaveLength(before.model.connections.length + built.model.connections.length)
      // What was there stays where it was.
      for (const o of before.model.objects) expect(after.model.objects).toContainEqual(o)
      const overview = view(after, ROOT_VIEW_ID)
      for (const [id, at] of Object.entries(view(before, ROOT_VIEW_ID).positions)) expect(overview.positions[id]).toEqual(at)
      // Every card of the example's Overview is on it, to the right of what was there.
      const mine = Object.keys(view(before, ROOT_VIEW_ID).positions)
      const exampleOverview = built.views.find((v) => v.id === ROOT_VIEW_ID)!
      const brought = Object.keys(overview.positions).filter((id) => !mine.includes(id))
      expect(brought.length).toBeGreaterThanOrEqual(Object.keys(exampleOverview.positions).length)
      // The example's boxes come after the workspace's, in the example's order.
      const added = (id: string) => after.model.objects[before.model.objects.length + built.model.objects.findIndex((o) => o.id === id)]!.id
      for (const id of Object.keys(exampleOverview.positions).map(added)) {
        expect(overview.positions[id]!.x, id).toBeGreaterThan(rightEdge(overview, mine))
      }
      expect(overview.groups?.length ?? 0).toBe(exampleOverview.groups?.length ?? 0)
      // Its other views come along.
      expect(after.views).toHaveLength(before.views.length + built.views.length - 1)
      expect(after.views.filter((v) => v.flow).map((v) => v.name)).toEqual(built.views.filter((v) => v.flow).map((v) => v.name))
    })
  }

  it('gives a second copy ids, frames and view names of its own', () => {
    const example = exampleNamed('aws-three-tier')!
    const once = addExample(shop(), ROOT_VIEW_ID, example.id, example.edition)
    const twice = addExample(once, ROOT_VIEW_ID, example.id, example.edition)
    expect(() => validateWorkspace(twice)).not.toThrow()
    expect(byName(twice, 'CloudFront')).toHaveLength(2)
    const overview = view(twice, ROOT_VIEW_ID)
    const names = overview.groups!.map((g) => g.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain('shop-vpc')
    expect(names).toContain('shop-vpc 2')
    expect(twice.views.filter((v) => v.flow).map((v) => v.name)).toEqual(['Page request', 'Page request 2'])
    // The second one stands to the right of the first.
    const first = byName(twice, 'CloudFront').map((o) => overview.positions[o.id]!.x)
    expect(first[1]).toBeGreaterThan(first[0]!)
    // Each flow goes along its own copy's connections.
    const [a, b] = twice.views.filter((v) => v.flow)
    expect(a!.flow!.steps.map((s) => s.connection)).not.toEqual(b!.flow!.steps.map((s) => s.connection))
  })

  it('keeps the drill-down of a box of the example', () => {
    const after = addExample(shop(), ROOT_VIEW_ID, 'bookshop', exampleNamed('bookshop')!.edition)
    const webShop = byName(after, 'Web Shop')[0]!
    const inside = findViewInside(after, webShop.id)!
    expect(Object.keys(inside.positions).length).toBeGreaterThan(0)
    expect(after.views.filter((v) => v.scope === undefined && v.name === 'Deployment')).toHaveLength(1)
  })

  it('puts the cards on an added view of the Overview, and the Overview shows them too', () => {
    const base = addView(shop(), ROOT_VIEW_ID, 'Cloud', false)
    const cloud = base.views.at(-1)!.id
    const after = addExample(base, cloud, 'gcp-cloud-run', 1)
    expect(() => validateWorkspace(after)).not.toThrow()
    const run = byName(after, 'Cloud Run web')[0]!
    expect(view(after, cloud).positions[run.id]).toBeDefined()
    expect(view(after, cloud).groups?.length).toBeGreaterThan(0)
    expect(view(after, ROOT_VIEW_ID).positions[run.id]).toBeDefined()
  })

  it('inside a box, makes the example parts of that box, and its views views of that box', () => {
    let base = shop()
    const online = byName(base, 'Online Shop')[0]!.id
    base = ensureViewInside(base, online)
    const inside = findViewInside(base, online)!.id
    const after = addExample(base, inside, 'aws-serverless', 1)
    expect(() => validateWorkspace(after)).not.toThrow()
    const lambda = after.model.objects.find((o) => o.name === 'Orders function' && view(after, inside).positions[o.id] !== undefined)!
    expect(lambda.parent).toBe(online)
    expect(after.views.filter((v) => v.flow).every((v) => v.scope === online)).toBe(true)
    expect(Object.keys(view(after, ROOT_VIEW_ID).positions)).toHaveLength(2)
  })

  it('goes on no flow, no unknown view and with no unknown example', () => {
    const base = shop()
    const flowed = addFlow(base, ROOT_VIEW_ID, 'Checkout')
    const flow = flowed.views.at(-1)!.id
    expect(addExample(flowed, flow, 'bookshop', 2)).toBe(flowed)
    expect(addExample(base, 'nowhere', 'bookshop', 2)).toBe(base)
    expect(addExample(base, ROOT_VIEW_ID, 'nothing', 1)).toBe(base)
  })

  it('goes on no drawing of an interaction: its cards are lifelines (J107, J112, J115)', () => {
    const base = shop()
    const customer = byName(base, 'Customer')[0]!.id
    const sequence = applyEvent(base, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Checkout', lifelines: [customer] })
    const sequenceView = sequence.views.at(-1)!
    expect(applyEvent(sequence, { type: 'exampleAdded', view: sequenceView.id, example: 'bookshop', edition: 2 })).toBe(sequence)
    for (const notation of ['umlCommunication', 'umlTiming'] as const) {
      const drawn = applyEvent(sequence, { type: 'viewAdded', view: ROOT_VIEW_ID, name: notation, copy: false, interaction: sequenceView.interaction!, notation })
      expect(applyEvent(drawn, { type: 'exampleAdded', view: drawn.views.at(-1)!.id, example: 'bookshop', edition: 2 })).toBe(drawn)
    }
  })

  it('is a change of the log, said in its history', () => {
    const base = shop()
    const after = applyEvent(base, { type: 'exampleAdded', view: ROOT_VIEW_ID, example: 'aws-data-lake', edition: 1 })
    expect(after).toEqual(addExample(base, ROOT_VIEW_ID, 'aws-data-lake', 1))
    expect(describeEvent(base, { type: 'exampleAdded', view: ROOT_VIEW_ID, example: 'aws-data-lake', edition: 1 })).toBe('Added the example "Data lake"')
  })
})
