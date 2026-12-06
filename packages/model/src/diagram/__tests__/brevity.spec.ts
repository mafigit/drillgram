import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError } from '../model'
import type { ElementKind } from '../model'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { checkWorkspace } from '../hints'
import {
  ROOT_VIEW_ID,
  addContextView,
  addFlow,
  addObject,
  addView,
  canLeaveOff,
  connect,
  emptyWorkspace,
  ensureViewInside,
  leaveOff,
  liftedConnections,
  openView,
  parseWorkspace,
  placeObject,
  setViewNotation,
  removeCards,
  removeObjects,
  serializeWorkspace,
  showAgain,
  syncView,
  validateWorkspace,
} from '../workspace'
import type { Connection, Workspace } from '../workspace'

// Left off this view (J94, C4 book ch. 12): a card a diagram brings by itself (around the frame of a
// box, or a box of the Overview), or a part on an added view inside a box, can be left off a view.
// The view remembers it, never brings it back, draws none of its connections and says so in a note.

const SHOP = 'inside-OnlineShop'

/** The Overview with "Customer", "Online Shop", "Logging"; "Online Shop" has the containers "Web" and "API", both log. */
function shop(): Workspace {
  // In C4: its hints are C4's (J128).
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'c4')
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Logging')
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'OnlineShop', 'Buys from')
  ws = connect(ws, ROOT_VIEW_ID, 'OnlineShop', 'Logging', 'Logs to')
  ws = openView(ensureViewInside(ws, 'OnlineShop'), SHOP)
  ws = addObject(ws, SHOP, 'container', 'Web')
  ws = addObject(ws, SHOP, 'container', 'API')
  ws = connect(ws, SHOP, 'Web', 'Logging', 'Logs to')
  ws = connect(ws, SHOP, 'API', 'Logging', 'Logs to')
  return openView(ws, SHOP)
}
const view = (ws: Workspace, id: string) => ws.views.find((v) => v.id === id)!
const placed = (ws: Workspace, id: string, object: string) => Object.hasOwn(view(ws, id).positions, object)

describe('leaving a card off a view', () => {
  it('takes a card around the frame off the view, with its connections, and never brings it back', () => {
    const ws = shop()
    expect(placed(ws, SHOP, 'Logging')).toBe(true)
    const left = leaveOff(ws, SHOP, ['Logging'])
    const inside = view(left, SHOP)
    expect(placed(left, SHOP, 'Logging')).toBe(false)
    expect(inside.leftOff).toEqual(['Logging'])
    expect(inside.around ?? []).not.toContain('Logging')
    const logs = new Set(ws.model.connections.filter((c) => c.to === 'Logging').map((c) => c.id))
    expect(inside.connections.some((id) => logs.has(id))).toBe(false)
    expect(liftedConnections(left, SHOP)).toEqual([])
    // Opened again, as the editor does, it stays off; another view keeps it.
    expect(openView(left, SHOP)).toEqual(left)
    expect(placed(left, ROOT_VIEW_ID, 'Logging')).toBe(true)
    // The model keeps the box and its connections.
    expect(left.model).toEqual(ws.model)
  })

  it('leaves a box off the Overview, and a card from outside off any view inside a box, but not a part of its first view or a flow', () => {
    const ws = shop()
    expect(canLeaveOff(ws, ROOT_VIEW_ID, 'Logging')).toBe(true)
    const overview = leaveOff(ws, ROOT_VIEW_ID, ['Logging'])
    expect(placed(overview, ROOT_VIEW_ID, 'Logging')).toBe(false)
    expect(view(openView(overview, ROOT_VIEW_ID), ROOT_VIEW_ID).leftOff).toEqual(['Logging'])
    expect(liftedConnections(overview, ROOT_VIEW_ID)).toEqual([])

    // A part of the opened box keeps its delete on the first view inside the box.
    expect(canLeaveOff(ws, SHOP, 'API')).toBe(false)
    expect(leaveOff(ws, SHOP, ['API'])).toBe(ws)
    // On an added view inside a box, a card from outside its frame, and a part too (a cross-cutting one).
    const added = addView(ws, SHOP, 'Runtime', true)
    const runtime = added.views.at(-1)!.id
    expect(canLeaveOff(added, runtime, 'Customer')).toBe(true)
    expect(placed(leaveOff(added, runtime, ['Customer']), runtime, 'Customer')).toBe(false)
    expect(canLeaveOff(added, runtime, 'API')).toBe(true)
    const part = leaveOff(added, runtime, ['API'])
    expect(placed(part, runtime, 'API')).toBe(false)
    expect(view(part, runtime).leftOff).toEqual(['API'])
    // The part stays in the model and on the first view, with its connections.
    expect(placed(part, SHOP, 'API')).toBe(true)
    expect(part.model).toEqual(added.model)
    expect(view(openView(part, runtime), runtime).leftOff).toEqual(['API'])
    expect(placed(showAgain(part, runtime, 'API'), runtime, 'API')).toBe(true)
    // An added view of the Overview takes a card off with Delete; nothing brings it back there.
    const team = addView(ws, ROOT_VIEW_ID, 'Team', true)
    expect(canLeaveOff(team, team.views.at(-1)!.id, 'Logging')).toBe(false)
    // A flow lets any card go with Delete.
    const flow = addFlow(ws, SHOP, 'Checkout')
    expect(canLeaveOff(flow, flow.views.at(-1)!.id, 'Customer')).toBe(false)
  })

  it('shows a card again where the diagram puts it, or at a free place when nothing brings it', () => {
    const left = leaveOff(shop(), SHOP, ['Logging', 'Customer'])
    const again = showAgain(left, SHOP, 'Logging')
    expect(placed(again, SHOP, 'Logging')).toBe(true)
    expect(view(again, SHOP).leftOff).toEqual(['Customer'])
    expect(view(again, SHOP).around).toContain('Logging')
    expect(view(again, SHOP).connections).toEqual(expect.arrayContaining(['c3', 'c4']))
    const none = showAgain(again, SHOP, 'Customer')
    expect(view(none, SHOP)).not.toHaveProperty('leftOff')
    expect(showAgain(none, SHOP, 'Customer')).toBe(none)
    // On an added view nothing brings it: it is put at a free place.
    const added = addView(shop(), SHOP, 'Runtime', true)
    const runtime = added.views.at(-1)!.id
    const shown = showAgain(leaveOff(added, runtime, ['Customer']), runtime, 'Customer')
    expect(placed(shown, runtime, 'Customer')).toBe(true)
    expect(view(shown, runtime)).not.toHaveProperty('leftOff')
  })

  it('forgets a card left off when it is put there by hand, or deleted', () => {
    const left = leaveOff(shop(), SHOP, ['Logging'])
    const put = placeObject(left, SHOP, 'Logging')
    expect(placed(put, SHOP, 'Logging')).toBe(true)
    expect(view(applyEvent(left, { type: 'objectPlaced', view: SHOP, object: 'Logging' }), SHOP)).not.toHaveProperty('leftOff')
    expect(view(removeObjects(left, ['Logging']), SHOP)).not.toHaveProperty('leftOff')
    expect(view(removeCards(left, SHOP, ['API']), SHOP).leftOff).toEqual(['Logging'])
  })

  it('is kept over a reload, and a list that makes no sense is refused', () => {
    const left = leaveOff(shop(), SHOP, ['Logging'])
    expect(parseWorkspace(serializeWorkspace(left))).toEqual(left)
    const wrong = (leftOff: unknown) => ({ ...left, views: left.views.map((v) => (v.id === SHOP ? { ...v, leftOff } : v)) }) as Workspace
    for (const list of [[], ['Nowhere'], ['API'], ['Logging', 'Logging'], 'Logging']) {
      expect(() => validateWorkspace(wrong(list)), JSON.stringify(list)).toThrow(DiagramFormatError)
    }
  })

  it('gives no hint about a card that is left off', () => {
    let ws = shop()
    ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Admin', { description: 'Runs it' })
    ws = placeObject(ws, SHOP, 'Admin')
    const about = (w: Workspace) => checkWorkspace(w).filter((hint) => hint.rule === 'c4.directly-connected' && hint.element.id === 'Admin')
    expect(about(ws)).toHaveLength(1)
    expect(about(leaveOff(ws, SHOP, ['Admin']))).toEqual([])
  })

  it('is changed by events, which say what they did', () => {
    const ws = shop()
    const left: WorkspaceEvent = { type: 'cardsLeftOff', view: SHOP, objects: ['Logging'] }
    const again: WorkspaceEvent = { type: 'cardShownAgain', view: SHOP, object: 'Logging' }
    expect(describeEvent(ws, left)).toBe('Left "Logging" off "Online Shop"')
    expect(describeEvent(ws, { ...left, objects: ['Logging', 'Customer'] })).toBe('Left 2 objects off "Online Shop"')
    const after = applyEvent(ws, left)
    expect(after).toEqual(leaveOff(ws, SHOP, ['Logging']))
    expect(describeEvent(after, again)).toBe('Showed "Logging" again on "Online Shop"')
    expect(applyEvent(after, again)).toEqual(showAgain(after, SHOP, 'Logging'))
    expect(applyEvent(ws, { ...left, objects: ['API'] })).toBe(ws)
  })

  it('leaves a neighbour off a System Context view (J95), which then never brings it back', () => {
    let ws = addContextView(shop(), 'OnlineShop')
    const context = ws.views.at(-1)!.id
    expect(placed(ws, context, 'Logging')).toBe(true)
    // Its own box stays: the view is about it.
    expect(canLeaveOff(ws, context, 'OnlineShop')).toBe(false)
    expect(canLeaveOff(ws, context, 'Logging')).toBe(true)
    ws = applyEvent(ws, { type: 'cardsLeftOff', view: context, objects: ['Logging'] })
    expect(placed(ws, context, 'Logging')).toBe(false)
    expect(view(ws, context).leftOff).toEqual(['Logging'])
    expect(view(ws, context).connections.some((id) => ws.model.connections.find((c) => c.id === id)?.to === 'Logging')).toBe(false)
    // Neither a sync nor a new connection to it brings it back.
    ws = syncView(openView(ws, context), context)
    ws = connect(ws, SHOP, 'API', 'Logging', 'Audits to')
    ws = openView(ws, context)
    expect(placed(ws, context, 'Logging')).toBe(false)
    validateWorkspace(ws)
    // Shown again, it stands where the view puts it.
    ws = applyEvent(ws, { type: 'cardShownAgain', view: context, object: 'Logging' })
    expect(placed(ws, context, 'Logging')).toBe(true)
    expect(view(ws, context).leftOff).toBeUndefined()
  })

  it('gives a valid workspace whatever is left off and shown again', () => {
    const model = fc.record({
      parents: fc.array(fc.nat(), { minLength: 1, maxLength: 6 }),
      kinds: fc.array(fc.constantFrom<ElementKind>('box', 'softwareSystem', 'container', 'person', 'infrastructureNode'), { minLength: 6, maxLength: 6 }),
      links: fc.array(fc.tuple(fc.nat(5), fc.nat(5)), { maxLength: 8 }),
      steps: fc.array(fc.tuple(fc.constantFrom('off', 'again', 'delete', 'place', 'remove'), fc.nat(6), fc.nat(5)), { maxLength: 12 }),
    })
    fc.assert(
      fc.property(model, ({ parents, kinds, links, steps }) => {
        let ws = emptyWorkspace()
        const ids: string[] = []
        parents.forEach((p, i) => {
          const parent = p % (i + 1) === i ? undefined : ids[p % (i + 1)]
          if (parent !== undefined) ws = ensureViewInside(ws, parent)
          ws = addObject(ws, parent === undefined ? ROOT_VIEW_ID : `inside-${parent}`, kinds[i]!, `Box ${i}`)
          ids.push(ws.model.objects.at(-1)!.id)
        })
        const connections: Connection[] = links
          .filter(([a, b]) => a < ids.length && b < ids.length && a !== b)
          .map(([a, b], i) => ({ id: `c${i + 1}`, from: ids[a]!, to: ids[b]! }))
        ws = { ...ws, model: { ...ws.model, connections } }
        for (const id of ids) ws = openView(ws, `inside-${id}`)
        ws = openView(ws, ROOT_VIEW_ID)
        // The System Context views of the boxes on the Overview (J95) leave cards off too.
        for (const id of ids) ws = addContextView(ws, id)
        // Added views inside the boxes leave parts off too.
        for (const id of ids) ws = addView(ws, `inside-${id}`, 'Runtime', true)
        const viewIds = ws.views.map((v) => v.id)
        for (const [what, v, o] of steps) {
          const viewId = viewIds[v % viewIds.length]!
          const object = ids[o % ids.length]!
          const event: WorkspaceEvent =
            what === 'off' ? { type: 'cardsLeftOff', view: viewId, objects: [object] }
            : what === 'again' ? { type: 'cardShownAgain', view: viewId, object }
            : what === 'delete' ? { type: 'cardsRemoved', view: viewId, objects: [object] }
            : what === 'place' ? { type: 'objectPlaced', view: viewId, object }
            : { type: 'objectsRemoved', objects: [object] }
          ws = applyEvent(ws, event)
          for (const id of ws.views.map((each) => each.id)) ws = openView(ws, id)
        }
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
        // Nothing left off stands on its view.
        for (const each of ws.views) for (const id of each.leftOff ?? []) expect(Object.hasOwn(each.positions, id)).toBe(false)
      }),
    )
  })
})
