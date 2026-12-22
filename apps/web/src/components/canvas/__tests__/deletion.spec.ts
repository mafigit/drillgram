import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { deletionOf, deletionTitle, itemRemoval, removalOf } from '../deletion'

const after = (ws: Workspace, ...events: WorkspaceEvent[]) => events.reduce((now, event) => applyEvent(now, event), ws)
const added = (view: string, name: string, kind = 'container'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name }) as WorkspaceEvent
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id

/** A shop with a cart and a till in it, and a customer who uses the cart: from inside the shop, a neighbour. */
function shop() {
  let ws = after(emptyWorkspace(), added(ROOT_VIEW_ID, 'Shop', 'softwareSystem'), added(ROOT_VIEW_ID, 'Customer', 'person'), added(ROOT_VIEW_ID, 'Note', 'box'))
  const inside = `inside-${idOf(ws, 'Shop')}`
  ws = openView(ws, inside)
  ws = after(ws, added(inside, 'Cart'), added(inside, 'Till'))
  ws = after(ws, { type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Customer'), to: idOf(ws, 'Shop'), label: 'Buys in' })
  return { ws: openView(ws, inside), inside, id: (name: string) => idOf(ws, name) }
}

describe('Delete on cards', () => {
  it('deletes at once what takes nothing elsewhere with it', () => {
    const { ws, inside, id } = shop()
    expect(deletionOf(ws, inside, [id('Till')])).toEqual({ do: 'remove', cards: [id('Till')] })
    expect(deletionOf(ws, ROOT_VIEW_ID, [id('Note')])).toEqual({ do: 'remove', cards: [id('Note')] })
  })

  it('asks first where other views lose something, and says what', () => {
    const { ws, inside, id } = shop()
    const customer = id('Customer')
    expect(ws.views.find((view) => view.id === inside)!.positions[customer]).toBeDefined()
    const asked = deletionOf(ws, ROOT_VIEW_ID, [customer])
    expect(asked).toMatchObject({ do: 'ask', cards: [customer], title: 'Delete "Customer"?' })
    expect('text' in asked && asked.text).toContain('off 1 view')
    expect(removalOf(ws, ROOT_VIEW_ID, [customer, id('Note')])).toMatchObject({ do: 'ask', title: 'Delete 2 cards?' })
  })

  it('offers to leave a card from outside the opened box off this view, and keeps the parts for after', () => {
    const { ws, inside, id } = shop()
    const [customer, cart] = [id('Customer'), id('Cart')]
    expect(deletionOf(ws, inside, [cart, customer])).toEqual({ do: 'leaveOff', cards: [customer], rest: [cart], title: 'Leave "Customer" off this view?' })
  })

  it('says in its title what it would delete', () => {
    const { ws, id } = shop()
    expect(deletionTitle(ws, [id('Cart')])).toBe('Delete "Cart"')
    expect(deletionTitle(ws, [id('Cart'), id('Till')])).toBe('Delete 2 cards')
    expect(deletionTitle(ws, [], { from: id('Customer'), to: id('Cart') })).toBe('Delete the line "Customer" to "Cart"')
    expect(deletionTitle(ws, [])).toBe('Select the cards to delete first, or a line')
  })
})

describe('Delete on an item of a sequence or a timing diagram', () => {
  it('takes that item away', () => {
    expect(itemRemoval('v', { type: 'message', id: 'a' })).toEqual({ type: 'messageRemoved', view: 'v', message: 'a' })
    expect(itemRemoval('v', { type: 'fragment', id: 'a' })).toEqual({ type: 'fragmentRemoved', view: 'v', fragment: 'a' })
    expect(itemRemoval('v', { type: 'constraint', id: 'a' })).toEqual({ type: 'timeConstraintRemoved', view: 'v', constraint: 'a' })
    expect(itemRemoval('v', { type: 'stateChange', id: 'a' })).toEqual({ type: 'stateChangeRemoved', view: 'v', change: 'a' })
  })
})
