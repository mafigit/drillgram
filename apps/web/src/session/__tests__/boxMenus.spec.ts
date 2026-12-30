import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { ModelObject, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { cardAdds, frameAdds, lineAdds, moveMenu } from '../boxMenus'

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

describe('where "Add port" and "Add constraint" are offered (J109, J113, J117, #42)', () => {
  const inUml = { umlView: true, locked: false }
  const plain = { umlView: false, locked: false }
  const keys = (adds: { key: string }[]) => adds.map(({ key }) => key)

  it('offers both on a card where UML is in use, on the view or on the box, with the form each opens', () => {
    expect(cardAdds({ id: 'api' }, inUml)).toEqual([
      { key: 'port', says: 'Add port', opens: { new: { kind: 'box', uml: { metaclass: 'Port' } }, portOn: 'api' } },
      { key: 'constraint', says: 'Add constraint', opens: { new: { kind: 'box', shape: 'stickyNote', uml: { metaclass: 'Constraint' } }, constraintOn: { object: 'api' } } },
    ])
    expect(keys(cardAdds({ id: 'api', uml: { metaclass: 'Component' } }, plain))).toEqual(['port', 'constraint'])
    expect(cardAdds({ id: 'api' }, plain)).toEqual([])
  })

  it('offers no port on a port, nothing on a sticky note, and nothing while nothing can be changed', () => {
    expect(keys(cardAdds({ id: 'in', uml: { metaclass: 'Port' } }, inUml))).toEqual(['constraint'])
    expect(keys(cardAdds({ id: 'in', sysml: { metaclass: 'PortUsage' } }, inUml))).toEqual(['constraint'])
    expect(cardAdds({ id: 'note', shape: 'stickyNote' }, inUml)).toEqual([])
    expect(cardAdds({ id: 'api' }, { umlView: true, locked: true })).toEqual([])
  })

  it('offers a port on the frame of the opened box, but round no lifelines', () => {
    const view = (more: object) => ({ id: 'in-api', scope: 'api', positions: {}, connections: [], ...more })
    const on = (more: object, locked = false) => keys(frameAdds({ ...ws, views: [...ws.views, view(more)] } as Workspace, 'in-api', locked))
    expect(frameAdds({ ...ws, views: [...ws.views, view({ notation: 'umlComponent' })] } as Workspace, 'in-api', false)).toEqual([
      { key: 'port', says: 'Add port', opens: { new: { kind: 'box', uml: { metaclass: 'Port' } }, portOn: 'api' } },
    ])
    expect(on({})).toEqual([])
    expect(on({ notation: 'umlComponent' }, true)).toEqual([])
    for (const notation of ['umlSequence', 'umlCommunication', 'umlTiming']) expect(on({ notation, interaction: 'i' }), notation).toEqual([])
    expect(on({ notation: 'umlComponent', flow: { steps: [], style: 'sequence' } })).toEqual([])
    expect(on({ notation: 'umlComponent', flow: { steps: [] } })).toEqual(['port'])
    expect(on({ notation: 'umlComponent', scope: 'port' })).toEqual([])
    expect(frameAdds(ws, ROOT_VIEW_ID, false)).toEqual([])
  })

  it('offers a constraint in the form of a line where UML is in use at it', () => {
    expect(lineAdds('calls', { umlShown: true, locked: false })).toEqual([
      { key: 'constraint', says: 'Add constraint', about: 'Add an OCL constraint on this relationship', opens: { new: { kind: 'box', shape: 'stickyNote', uml: { metaclass: 'Constraint' } }, constraintOn: { connection: 'calls' } } },
    ])
    expect(lineAdds('calls', { umlShown: false, locked: false })).toEqual([])
    expect(lineAdds('calls', { umlShown: true, locked: true })).toEqual([])
  })
})
