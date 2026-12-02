import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  connect,
  connectable,
  drillDown,
  emptyWorkspace,
  findViewInside,
  groupCards,
  importDiagram,
  parseWorkspace,
  serializeWorkspace,
  setConnectionUml,
  setViewNotation,
  stateDiagramOfView,
  validateWorkspace,
} from '../../index'
import type { UmlConnection, Workspace } from '../../index'

const transition = (parts: Omit<UmlConnection, 'metaclass'> = {}): UmlConnection => ({ metaclass: 'Transition', ...parts })

/** The state machine of J105: initial, Idle with a self-transition, Running with two regions, final. */
function machine(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlState')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Start', { uml: { metaclass: 'Pseudostate', kind: 'initial' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Idle', { uml: { metaclass: 'State' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Running', { uml: { metaclass: 'State' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Done', { uml: { metaclass: 'FinalState' } })
  ws = connect(ws, ROOT_VIEW_ID, 'Start', 'Idle', undefined, transition())
  ws = connect(ws, ROOT_VIEW_ID, 'Idle', 'Running', undefined, transition({ trigger: 'start' }))
  ws = connect(ws, ROOT_VIEW_ID, 'Running', 'Done', undefined, transition({ trigger: 'stop', effect: 'save()' }))
  ws = connect(ws, ROOT_VIEW_ID, 'Idle', 'Idle', undefined, transition({ trigger: 'tick', guard: 'ready' }))
  const inside = drillDown(ws, ROOT_VIEW_ID, 'Running')!
  ws = addObject(inside.workspace, inside.viewId, 'box', 'Fetching', { uml: { metaclass: 'State' } })
  ws = addObject(ws, inside.viewId, 'box', 'Playing', { uml: { metaclass: 'State' } })
  ws = groupCards(ws, inside.viewId, ['Fetching'], 'Network')
  return groupCards(ws, inside.viewId, ['Playing'], 'Sound')
}

describe('a state machine on the box model (J105)', () => {
  it('keeps states, pseudostates drawn as UML draws them, transitions and a self-transition, and stays valid', () => {
    const ws = machine()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    const object = (id: string) => ws.model.objects.find((o) => o.id === id)
    expect(object('Start')).toMatchObject({ shape: 'filledCircle', uml: { metaclass: 'Pseudostate', kind: 'initial' } })
    expect(object('Done')).toMatchObject({ shape: 'finalState', uml: { metaclass: 'FinalState' } })
    expect(object('Idle')).not.toHaveProperty('shape')
    // The label of a transition is what its parts say.
    expect(ws.model.connections.map((c) => [c.from, c.to, c.label])).toEqual([
      ['Start', 'Idle', undefined],
      ['Idle', 'Running', 'start'],
      ['Running', 'Done', 'stop / save()'],
      ['Idle', 'Idle', 'tick [ready]'],
    ])
  })

  it('connects a card with itself, on any view but a flow', () => {
    const ws = machine()
    expect(connectable(ws, ROOT_VIEW_ID, 'Idle', 'Idle')).toBe(true)
    const flowless = addView(ws, ROOT_VIEW_ID, 'Plain', true)
    expect(connectable(flowless, flowless.views.at(-1)!.id, 'Done', 'Done')).toBe(true)
  })

  it('says the parts of a transition on its line when they change; another kind keeps the line\'s words', () => {
    const ws = machine()
    const loop = ws.model.connections.find((c) => c.from === 'Idle' && c.to === 'Idle')!
    const armed = setConnectionUml(ws, loop.id, transition({ trigger: 'tick', guard: 'ready && armed', effect: 'count()' }))
    expect(armed.model.connections.find((c) => c.id === loop.id)?.label).toBe('tick [ready && armed] / count()')
    const plain = setConnectionUml(armed, loop.id, { metaclass: 'Dependency' })
    expect(plain.model.connections.find((c) => c.id === loop.id)).toMatchObject({ label: 'tick [ready && armed] / count()', uml: { metaclass: 'Dependency' } })
    const none = setConnectionUml(armed, loop.id, transition())
    expect(none.model.connections.find((c) => c.id === loop.id)).not.toHaveProperty('label')
  })

  it('opens a state onto a view drawn as a state machine', () => {
    expect(findViewInside(machine(), 'Running')?.notation).toBe('umlState')
  })

  it('is written with the states inside a composite state, in its regions', () => {
    const diagram = stateDiagramOfView(machine(), ROOT_VIEW_ID)!
    expect(diagram).toMatchObject({ notation: 'umlState', title: expect.any(String) })
    expect(diagram.elements.map((e) => [e.id, e.inside, e.region])).toEqual([
      ['Start', undefined, undefined],
      ['Idle', undefined, undefined],
      ['Running', undefined, undefined],
      ['Done', undefined, undefined],
      ['Fetching', 'Running', 'Network'],
      ['Playing', 'Running', 'Sound'],
    ])
    expect(diagram.relationships).toHaveLength(4)
    expect(diagram.relationships).toContainEqual({ from: 'Idle', to: 'Idle', label: 'tick [ready]', uml: transition({ trigger: 'tick', guard: 'ready' }) })
    // Opened, a composite state is written around its own states.
    const inside = stateDiagramOfView(machine(), findViewInside(machine(), 'Running')!.id)!
    expect(inside.elements.map((e) => [e.id, e.inside, e.region])).toEqual([
      ['Running', undefined, undefined],
      ['Fetching', 'Running', 'Network'],
      ['Playing', 'Running', 'Sound'],
    ])
    // A view in no state machine notation is none.
    expect(stateDiagramOfView(setViewNotation(machine(), ROOT_VIEW_ID, undefined), ROOT_VIEW_ID)).toBeUndefined()
  })

  it('is read back onto another view: the self-transition, and the regions as frames inside the composite state', () => {
    const ws = machine()
    const empty = addView(ws, ROOT_VIEW_ID, 'Read back', false)
    const viewId = empty.views.at(-1)!.id
    const read = importDiagram(empty, viewId, stateDiagramOfView(ws, ROOT_VIEW_ID)!)
    expect(() => validateWorkspace(read)).not.toThrow()
    const added = read.model.objects.slice(ws.model.objects.length)
    const running = added.find((o) => o.name === 'Running')!
    const idle = added.find((o) => o.name === 'Idle')!
    expect(read.model.connections).toContainEqual(expect.objectContaining({ from: idle.id, to: idle.id, label: 'tick [ready]' }))
    const inside = findViewInside(read, running.id)!
    expect(inside.notation).toBe('umlState')
    const name = (id: string) => read.model.objects.find((o) => o.id === id)?.name
    expect(inside.groups?.map((g) => [g.name, g.members.map(name)])).toEqual([['Network', ['Fetching']], ['Sound', ['Playing']]])
  })

  it('stays valid with any transitions between its states, loops too', () => {
    const states = ['Start', 'Idle', 'Running', 'Done']
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...states), fc.constantFrom(...states), fc.option(fc.constantFrom('tick', 'go'), { nil: undefined })), { maxLength: 8 }), (lines) => {
        let ws = machine()
        for (const [from, to, trigger] of lines) ws = connect(ws, ROOT_VIEW_ID, from, to, undefined, transition(trigger ? { trigger } : {}))
        expect(() => validateWorkspace(ws)).not.toThrow()
        expect(stateDiagramOfView(ws, ROOT_VIEW_ID)!.relationships.length).toBe(ws.model.connections.length)
      }),
    )
  })
})
