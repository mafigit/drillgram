import { describe, it, expect } from 'vitest'
import { addObject, emptyWorkspace, importDiagram, ROOT_VIEW_ID, validateWorkspace } from '../workspace'
import { miroDiagram } from '../miro'
import type { MiroItem } from '../miro'

// An id made from a name is a key of the views' records (`positions`, `attached`): `__proto__` is no
// key of a plain object, so a card of that name would stand nowhere.
describe('ids made from names', () => {
  it('never makes __proto__ of a card named so', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', '__proto__')
    const card = ws.model.objects.find((object) => object.name === '__proto__')!
    expect(card.id).not.toBe('__proto__')
    expect(Object.hasOwn(ws.views[0]!.positions, card.id)).toBe(true)
    validateWorkspace(ws)
  })

  it('places an imported box named __proto__, with a sticky note stuck on it', () => {
    // As a Miro board gives it: an item a connector leaves, a sticky note where it lies.
    const items = [
      { id: '0', type: 'unknown', data: { content: '__proto__' }, position: { x: 0, y: 0, relativeTo: 'canvas_center' }, geometry: { width: 1, height: 1 } },
      { id: '1', type: 'sticky_note', data: {}, position: { x: 0, y: 0, relativeTo: 'canvas_center' }, geometry: { width: 1, height: 1 } },
    ] as MiroItem[]
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, miroDiagram(items, [{ id: 'c', startItem: { id: '0' } }]))
    validateWorkspace(ws)
  })
})
