import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { ModelObject, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { moveMenu } from '../boxMenus'

const of = (...objects: ModelObject[]): Workspace => ({ ...emptyWorkspace(), model: { objects, connections: [] } })
const ws = of(
  { id: 'platform', kind: 'softwareSystem', name: 'Ride Platform' },
  { id: 'api', kind: 'container', name: 'API', parent: 'platform' },
  { id: 'orders', kind: 'component', name: 'Orders', parent: 'api' },
  { id: 'port', kind: 'box', name: 'in', parent: 'api', uml: { metaclass: 'Port' } },
  { id: 'note', kind: 'box', name: 'Ask legal', shape: 'stickyNote' },
  { id: 'other', kind: 'container', name: 'API' },
)

describe('what "Move into…" offers for a box (J121)', () => {
  it('lists the top and every box it may go into, two of one name told apart by where they stand', () => {
    expect(moveMenu(ws, 'orders')).toEqual({
      title: 'Move "Orders" into',
      says: 'Pick the box it goes into. It keeps its parts and connections; undo takes the move back.',
      top: { name: 'The top', says: 'The top: on the Overview', about: 'On the Overview' },
      places: [
        { id: 'platform', name: 'Ride Platform', kind: 'softwareSystem', within: [], says: 'Ride Platform', about: 'Software System' },
        { id: 'other', name: 'API', kind: 'container', within: [], says: 'API', about: 'Container' },
      ],
      words: { search: 'Find a box', list: 'Places to move it to', none: 'No box found.' },
    })
    expect(moveMenu(ws, 'other')!.places.map((place) => place.says)).toEqual(['Ride Platform', 'API, in Ride Platform', 'Orders, in Ride Platform / API'])
  })

  it('offers no top to a box that stands there, nor a box itself or what is in it', () => {
    const menu = moveMenu(ws, 'platform')!
    expect(menu).not.toHaveProperty('top')
    expect(menu.places.map((place) => place.id)).toEqual(['other'])
  })

  it('offers what the change then takes', () => {
    for (const { id } of moveMenu(ws, 'orders')!.places) {
      const moved = applyEvent({ ...ws, views: [{ id: ROOT_VIEW_ID, positions: {}, connections: [] }] }, { type: 'objectMovedInto', object: 'orders', into: id })
      expect(moved.model.objects.find((o) => o.id === 'orders')?.parent).toBe(id)
    }
  })

  it('offers nothing for a sticky note, a port, or a box that is not there', () => {
    expect(['note', 'port', 'gone'].map((id) => moveMenu(ws, id))).toEqual([undefined, undefined, undefined])
  })
})
