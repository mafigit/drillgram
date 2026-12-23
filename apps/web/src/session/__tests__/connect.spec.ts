import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addFlow, addFlowStep, addObject, applyEvent, connect, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { isOutOf, mayEndOn } from '../../components/canvas/connect'
import { framedOf } from '../../scene/frames'
import { connectTargets, lineDrawn } from '../connect'
import type { Opened } from '../places'

// What a line drawn from card to card makes (#119, J2, J13, J49, J105, J107).

const viewOf = (workspace: Workspace, id: string): Opened => ({ workspace, view: workspace.views.find((view) => view.id === id)! })
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id

/** Boxes on the Overview by name, and lines between them. */
function shop(names: readonly string[], lines: readonly [string, string][] = []): Workspace {
  let ws = emptyWorkspace()
  for (const name of names) ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', name)
  for (const [from, to] of lines) ws = connect(ws, ROOT_VIEW_ID, idOf(ws, from), idOf(ws, to))
  return ws
}

describe('a line while the hand has it', () => {
  const card = { x: 100, y: 100, width: 200, height: 100 }

  it('has left its card once it is more than 8 px out of it, on any side', () => {
    for (const [x, y] of [[92, 150], [308, 150], [200, 92], [200, 208], [200, 150]]) expect(isOutOf(card, { x: x!, y: y! })).toBe(false)
    for (const [x, y] of [[91.9, 150], [308.1, 150], [200, 91.9], [200, 208.1]]) expect(isOutOf(card, { x: x!, y: y! })).toBe(true)
  })

  it('ends on another card, and on its own only once it has left it', () => {
    expect([mayEndOn('a', 'b', false), mayEndOn('a', 'a', false), mayEndOn('a', 'a', true)]).toEqual([true, false, true])
  })
})

describe('a line let go on a card', () => {
  it('connects the two, or the card with itself', () => {
    const ws = shop(['Shop', 'Billing'])
    const [from, to] = [idOf(ws, 'Shop'), idOf(ws, 'Billing')]
    expect(lineDrawn(viewOf(ws, ROOT_VIEW_ID), from, to)).toEqual({ event: { type: 'connected', view: ROOT_VIEW_ID, from, to } })
    const { event } = lineDrawn(viewOf(ws, ROOT_VIEW_ID), from, from)
    expect(applyEvent(ws, event!).model.connections).toMatchObject([{ from, to: from }])
  })

  it('picks the connection for the next step of a flow, back where it runs the other way, and says where there is none', () => {
    const drawn = addFlow(shop(['Customer', 'Shop', 'Billing'], [['Customer', 'Shop'], ['Shop', 'Billing']]), ROOT_VIEW_ID, 'Order')
    const viewId = drawn.views.at(-1)!.id
    const ws = addFlowStep(addFlowStep(drawn, viewId, 'c1', 'Orders'), viewId, 'c2', 'Bills')
    const flow = viewOf(ws, viewId)
    const [customer, web, billing] = ['Customer', 'Shop', 'Billing'].map((name) => idOf(ws, name)) as [string, string, string]
    expect(lineDrawn(flow, customer, web)).toEqual({ step: { connection: 'c1', back: false } })
    expect(lineDrawn(flow, billing, web)).toEqual({ step: { connection: 'c2', back: true } })
    expect(lineDrawn(flow, customer, billing)).toEqual({ refused: '"Customer" and "Billing" are not connected. A step goes along a connection: connect them on a diagram of the model first.' })
    expect(lineDrawn(flow, web, web)).toEqual({})
  })

  it('picks the lifelines of the next message on the diagrams of an interaction, to itself too', () => {
    for (const notation of ['umlSequence', 'umlCommunication', 'umlTiming'] as const) {
      const ws = shop(['Shop', 'Billing'])
      const drawn = { ...viewOf(ws, ROOT_VIEW_ID).view, notation, interaction: 'i1' }
      const [from, to] = [idOf(ws, 'Shop'), idOf(ws, 'Billing')]
      expect(lineDrawn({ workspace: ws, view: drawn }, from, to)).toEqual({ message: { from, to } })
      expect(lineDrawn({ workspace: ws, view: drawn }, from, from)).toEqual({ message: { from, to: from } })
    }
  })

  it('is refused in words between two cards outside the frame', () => {
    const around = shop(['Customer', 'Shop', 'Billing'], [['Customer', 'Shop'], ['Shop', 'Billing']])
    const viewId = `inside-${idOf(around, 'Shop')}`
    const ws = addObject(openView(around, viewId), viewId, 'container', 'Basket')
    const [customer, billing, basket] = ['Customer', 'Billing', 'Basket'].map((name) => idOf(ws, name)) as [string, string, string]
    const opened = viewOf(ws, viewId)
    expect(Object.keys(opened.view.positions)).toEqual(expect.arrayContaining([customer, billing, basket]))
    expect(lineDrawn(opened, customer, billing)).toEqual({ refused: 'Cards outside the frame are connected on a diagram they are on, not here.' })
    expect(lineDrawn(opened, customer, customer)).toEqual({})
    expect(lineDrawn(opened, customer, basket).event).toMatchObject({ type: 'connected', from: customer, to: basket })
  })

  it('is refused in the same words where a SysML view of a box shows none of its parts, so no frame is drawn', () => {
    const ws = shop(['Shop', 'Customer', 'Billing'])
    const [web, customer, billing] = ['Shop', 'Customer', 'Billing'].map((name) => idOf(ws, name)) as [string, string, string]
    const opened = viewOf(ws, ROOT_VIEW_ID)
    const view = { ...opened.view, scope: web, sysml: { metaclass: 'ViewUsage' as const } }
    const exposing = { workspace: { ...ws, views: ws.views.map((one) => (one.id === view.id ? view : one)) }, view }
    expect(framedOf(exposing.workspace, view.id)).toBeUndefined()
    expect(lineDrawn(exposing, customer, billing)).toEqual({ refused: 'Cards outside the frame are connected on a diagram they are on, not here.' })
    expect(lineDrawn(exposing, customer, customer)).toEqual({})
  })
})

it('offers "Connect to…" every other card but the notes', () => {
  const card = (id: string, shape?: 'stickyNote' | 'cylinder') => ({ id, data: { name: `The ${id}`, kind: 'box' as const, ...(shape && { shape }) } })
  expect(connectTargets([card('a'), card('b', 'cylinder'), card('note', 'stickyNote')], 'a')).toEqual([{ id: 'b', name: 'The b', kind: 'box' }])
})
