import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ElementKind } from '../model'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  canMoveInto,
  moveTargets,
  connect,
  emptyWorkspace,
  ensureViewInside,
  groupCards,
  liftedConnections,
  moveInto,
  openView,
  parseWorkspace,
  placeObject,
  serializeWorkspace,
  validateWorkspace,
} from '../workspace'
import type { Connection, Workspace } from '../workspace'

// Moving a box into another box, or out to the top (J121): the box keeps its id, its parts and its
// connections; the views follow as `syncView` says. Only what the model forbids is refused: a box
// into itself or into something it holds.

const PLATFORM = 'inside-RidePlatform'

/**
 * A made-up "Ride Platform" with the containers "Mobile App", "Ride API" and "Billing"; "Rider"
 * uses the app, the app calls the API, the API bills through "Billing", which has a component
 * "Invoices" of its own. Every first view opened.
 */
function platform(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Rider')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Ride Platform')
  ws = connect(ws, ROOT_VIEW_ID, 'Rider', 'RidePlatform', 'Books rides using')
  ws = openView(ensureViewInside(ws, 'RidePlatform'), PLATFORM)
  ws = addObject(ws, PLATFORM, 'container', 'Mobile App')
  ws = addObject(ws, PLATFORM, 'container', 'Ride API')
  ws = addObject(ws, PLATFORM, 'container', 'Billing')
  ws = connect(ws, PLATFORM, 'Rider', 'MobileApp', 'Books rides using')
  ws = connect(ws, PLATFORM, 'MobileApp', 'RideAPI', 'Calls')
  ws = connect(ws, PLATFORM, 'RideAPI', 'Billing', 'Bills rides through')
  ws = openView(ensureViewInside(ws, 'Billing'), 'inside-Billing')
  ws = addObject(ws, 'inside-Billing', 'component', 'Invoices')
  for (const id of [ROOT_VIEW_ID, PLATFORM, 'inside-Billing']) ws = openView(ws, id)
  return ws
}
const view = (ws: Workspace, id: string) => ws.views.find((v) => v.id === id)!
const placed = (ws: Workspace, viewId: string, object: string) => Object.hasOwn(view(ws, viewId).positions, object)
const parentOf = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)?.parent
const lines = (ws: Workspace, viewId: string) => liftedConnections(ws, viewId).map(({ from, to }) => `${from} to ${to}`)

describe('moving a box into another box, or out to the top', () => {
  it('takes a part out to the top: it keeps its id, its parts and its connections, and the views follow', () => {
    const ws = platform()
    const out = openView(openView(moveInto(ws, 'Billing', undefined), ROOT_VIEW_ID), PLATFORM)
    expect(parentOf(out, 'Billing')).toBeUndefined()
    // Its own part goes with it, and no connection is lost or changed.
    expect(parentOf(out, 'Invoices')).toBe('Billing')
    expect(out.model.connections).toEqual(ws.model.connections)
    expect(out.model.objects.map((o) => o.id)).toEqual(ws.model.objects.map((o) => o.id))
    // The Overview shows it, with the API's line one level up from the system to it.
    expect(placed(out, ROOT_VIEW_ID, 'Billing')).toBe(true)
    expect(lines(out, ROOT_VIEW_ID)).toContain('RidePlatform to Billing')
    // In the system it is a part no more: a neighbour around the frame, which the view brought.
    expect(placed(out, PLATFORM, 'Billing')).toBe(true)
    expect(view(out, PLATFORM).around).toContain('Billing')
    validateWorkspace(out)
  })

  it('moves a box of the Overview into another: gone from the Overview, a part on the view inside it', () => {
    const out = moveInto(moveInto(platform(), 'Billing', undefined), 'Billing', 'RidePlatform')
    const opened = openView(openView(out, ROOT_VIEW_ID), PLATFORM)
    expect(parentOf(opened, 'Billing')).toBe('RidePlatform')
    expect(placed(opened, ROOT_VIEW_ID, 'Billing')).toBe(false)
    expect(lines(opened, ROOT_VIEW_ID)).toEqual([])
    expect(placed(opened, PLATFORM, 'Billing')).toBe(true)
    expect(view(opened, PLATFORM).around ?? []).not.toContain('Billing')
    expect(view(opened, PLATFORM).connections).toEqual(expect.arrayContaining(['c4']))
    validateWorkspace(opened)
  })

  it('moves a box into a box that was never opened, whose first view then shows it', () => {
    let ws = addObject(platform(), ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    expect(ws.views.some((v) => v.scope === 'Payments')).toBe(false)
    ws = moveInto(ws, 'Billing', 'Payments')
    expect(parentOf(ws, 'Billing')).toBe('Payments')
    // A part is placed on its box's first view when it is made there; one moved there is placed there too.
    expect(placed(ws, 'inside-Payments', 'Billing')).toBe(true)
    expect(placed(openView(ws, 'inside-Payments'), 'inside-Payments', 'Billing')).toBe(true)
    validateWorkspace(ws)
  })

  it('takes off a card a view may no longer show, and keeps a card put on an added view by hand', () => {
    let ws = addObject(platform(), ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    ws = addView(ws, ROOT_VIEW_ID, 'Money', false)
    const money = ws.views.at(-1)!.id
    ws = placeObject(placeObject(ws, money, 'Billing'), money, 'Payments')
    // On the view inside Billing, Payments stands as a card put there by hand.
    ws = placeObject(ws, 'inside-Billing', 'Payments')
    const moved = moveInto(ws, 'Billing', 'Payments')
    // Inside Billing, Payments is now what Billing stands in: around the view, not on it.
    expect(placed(moved, 'inside-Billing', 'Payments')).toBe(false)
    // The added view keeps both cards: it shows what was put on it.
    expect(placed(moved, money, 'Billing')).toBe(true)
    expect(placed(moved, money, 'Payments')).toBe(true)
    validateWorkspace(moved)
  })

  it('takes a part that leaves a box out of its frames there', () => {
    let ws = platform()
    ws = groupCards(ws, PLATFORM, ['RideAPI', 'Billing'], 'Back end')
    ws = addView(ws, PLATFORM, 'Runtime', true)
    const moved = moveInto(ws, 'Billing', undefined)
    for (const id of [PLATFORM, moved.views.at(-1)!.id]) {
      expect(view(moved, id).groups?.flatMap((g) => g.members) ?? []).not.toContain('Billing')
    }
    validateWorkspace(moved)
  })

  it('refuses only a box into itself, into what it holds, where it is already, and what is not there', () => {
    const ws = platform()
    expect(canMoveInto(ws, 'Billing', 'Billing')).toBe(false)
    expect(canMoveInto(ws, 'Billing', 'Invoices')).toBe(false)
    expect(canMoveInto(ws, 'RidePlatform', 'Invoices')).toBe(false)
    expect(canMoveInto(ws, 'Billing', 'RidePlatform')).toBe(false)
    expect(canMoveInto(ws, 'Rider', undefined)).toBe(false)
    expect(canMoveInto(ws, 'Nobody', undefined)).toBe(false)
    expect(canMoveInto(ws, 'Billing', 'Nowhere')).toBe(false)
    for (const [object, into] of [['Billing', 'Billing'], ['Billing', 'Invoices'], ['Billing', 'RidePlatform'], ['Rider', undefined], ['Nobody', 'Rider']] as const) {
      expect(moveInto(ws, object, into)).toBe(ws)
    }
    // Any other box, of any kind, takes it: everything is a box.
    expect(canMoveInto(ws, 'Billing', undefined)).toBe(true)
    expect(canMoveInto(ws, 'Billing', 'Rider')).toBe(true)
    expect(canMoveInto(ws, 'Invoices', 'MobileApp')).toBe(true)
    expect(canMoveInto(ws, 'RideAPI', 'Billing')).toBe(true)
  })

  it('offers as places every box but itself, what it holds, where it stands, a sticky note and a port', () => {
    let ws = addObject(platform(), ROOT_VIEW_ID, 'box', 'Remember', { shape: 'stickyNote' })
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    expect(moveTargets(ws, 'Billing').map((o) => o.id)).toEqual(['Rider', 'MobileApp', 'RideAPI', 'Payments'])
    expect(moveTargets(ws, 'RidePlatform').map((o) => o.id)).toEqual(['Rider', 'Payments'])
    expect(moveTargets(ws, 'Nobody')).toEqual([])
  })

  it('is an event, which says what it did and changes nothing it refuses', () => {
    const ws = platform()
    const out: WorkspaceEvent = { type: 'objectMovedInto', object: 'Billing' }
    expect(describeEvent(ws, out)).toBe('Moved "Billing" out of "Ride Platform" to the top')
    const after = applyEvent(ws, out)
    expect(after).toEqual(moveInto(ws, 'Billing', undefined))
    const back: WorkspaceEvent = { type: 'objectMovedInto', object: 'Billing', into: 'RidePlatform' }
    expect(describeEvent(after, back)).toBe('Moved "Billing" into "Ride Platform"')
    expect(parentOf(applyEvent(after, back), 'Billing')).toBe('RidePlatform')
    expect(applyEvent(ws, { type: 'objectMovedInto', object: 'Billing', into: 'Invoices' })).toBe(ws)
    expect(applyEvent(ws, { type: 'objectMovedInto', object: 'Billing', into: 'RidePlatform' })).toBe(ws)
  })

  it('gives a valid workspace whatever is moved where, with its ids and connections kept', () => {
    const model = fc.record({
      parents: fc.array(fc.nat(), { minLength: 2, maxLength: 6 }),
      kinds: fc.array(fc.constantFrom<ElementKind>('box', 'softwareSystem', 'container', 'person', 'infrastructureNode', 'deploymentNode'), { minLength: 6, maxLength: 6 }),
      links: fc.array(fc.tuple(fc.nat(5), fc.nat(5)), { maxLength: 8 }),
      steps: fc.array(fc.tuple(fc.constantFrom('move', 'top', 'place', 'off', 'group'), fc.nat(9), fc.nat(5), fc.nat(5)), { maxLength: 10 }),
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
        // Added views, copies of the first ones, which keep what was put on them.
        for (const id of [ROOT_VIEW_ID, ...ids.map((each) => `inside-${each}`)]) ws = addView(ws, id, 'Copy', true)
        const viewIds = ws.views.map((v) => v.id)
        for (const [what, v, a, b] of steps) {
          const viewId = viewIds[v % viewIds.length]!
          const [object, other] = [ids[a % ids.length]!, ids[b % ids.length]!]
          const event: WorkspaceEvent =
            what === 'move' ? { type: 'objectMovedInto', object, into: other }
            : what === 'top' ? { type: 'objectMovedInto', object }
            : what === 'place' ? { type: 'objectPlaced', view: viewId, object }
            : what === 'off' ? { type: 'cardsLeftOff', view: viewId, objects: [object] }
            : { type: 'cardsGrouped', view: viewId, objects: [object, other], name: 'Frame' }
          ws = applyEvent(ws, event)
          validateWorkspace(ws)
          for (const id of ws.views.map((each) => each.id)) ws = openView(ws, id)
        }
        validateWorkspace(ws)
        // It loads again: saved and read back, nothing is refused (a deployable card around a node's
        // frame comes back deployed there, as it did before boxes could move: not compared).
        expect(parseWorkspace(serializeWorkspace(ws)).model).toEqual(ws.model)
        expect(ws.model.objects.map((o) => o.id)).toEqual(ids)
        expect(ws.model.connections).toEqual(connections)
      }),
    )
  })
})
