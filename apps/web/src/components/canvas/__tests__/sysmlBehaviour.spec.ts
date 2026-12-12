import { describe, expect, it } from 'vitest'
import { sysmlCompartmentsOf } from '@drillgram/model'
import type { SysmlElement } from '@drillgram/model'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES, isKindOf, isModellingLibrary } from '../kinds'
import { drawnAsSysml, drawnInSysmlOutline, emptySysmlForm, sysmlFormOf, sysmlOfForm } from '../sysmlForm'
import { sysmlDashed, sysmlEndMark } from '../sysmlEnds'
import { isSysmlNotation } from '../../../lib/sysmlInUse'
import { keyList } from '../../../export/key'

// SysML 6/10 (#98): behaviour on the canvas, an action flow and a state machine.

describe('the libraries of behaviour', () => {
  it('offer an action flow\'s actions and nodes, and a state machine\'s states, each the library of its view', () => {
    const shapes = (name: string) => SHAPE_LIBRARIES.find((one) => one.name === name)?.shapes.map((shape) => [shape.label, shape.sysml])
    expect(shapes('SysML action')).toEqual([
      ['Action def', 'ActionDefinition'],
      ['Action', 'ActionUsage'],
      ['Perform action', 'PerformActionUsage'],
      ['Send action', 'SendActionUsage'],
      ['Accept action', 'AcceptActionUsage'],
      ['Start', 'StartNode'],
      ['Done', 'DoneNode'],
      ['Fork', 'ForkNode'],
      ['Join', 'JoinNode'],
      ['Decide', 'DecisionNode'],
      ['Merge', 'MergeNode'],
      ['In pin', 'ItemUsage'],
      ['Out pin', 'ItemUsage'],
    ])
    // #103: a pin is a parameter of the action the view is inside, in or out.
    const pins = SHAPE_LIBRARIES.find((one) => one.name === 'SysML action')!.shapes.filter((shape) => shape.pin !== undefined)
    expect(pins.map((shape) => shape.pin)).toEqual(['in', 'out'])
    expect(isKindOf({ kind: 'box', sysml: { metaclass: 'ItemUsage', isParameter: true, direction: 'out' } }, pins[1]!)).toBe(true)
    expect(isKindOf({ kind: 'box', sysml: { metaclass: 'ItemUsage', isParameter: true, direction: 'out' } }, pins[0]!)).toBe(false)
    expect(isKindOf({ kind: 'box', sysml: { metaclass: 'ItemUsage' } }, pins[0]!)).toBe(false)
    expect(shapes('SysML state')).toEqual([
      ['State def', 'StateDefinition'],
      ['State', 'StateUsage'],
      ['Start', 'StartNode'],
    ])
    expect(NOTATION_LIBRARY.sysmlActionFlow).toBe('SysML action')
    expect(NOTATION_LIBRARY.sysmlStateTransition).toBe('SysML state')
    expect(isModellingLibrary('SysML action')).toBe(true)
    expect(isSysmlNotation('sysmlActionFlow')).toBe(true)
    expect(isSysmlNotation('sysmlStateTransition')).toBe(true)
    expect(isSysmlNotation('umlActivity')).toBe(false)
  })
})

describe('a card of behaviour', () => {
  it('draws a control node as its sign, not as a card; an action and a state as cards', () => {
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'ForkNode' } })).toBe(false)
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'ActionUsage' } })).toBe(true)
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'StateUsage' } })).toBe(true)
  })

  it('draws a send and an accept in the outline SysML gives them, with their keyword and title', () => {
    expect(drawnInSysmlOutline({ shape: 'tag', sysml: { metaclass: 'SendActionUsage' } })).toBe(true)
    expect(drawnInSysmlOutline({ shape: 'odd', sysml: { metaclass: 'AcceptActionUsage' } })).toBe(true)
    expect(drawnInSysmlOutline({ shape: 'cloud', sysml: { metaclass: 'AcceptActionUsage' } })).toBe(false)
    expect(drawnInSysmlOutline({ shape: 'folder', sysml: { metaclass: 'Package' } })).toBe(false)
    expect(drawnInSysmlOutline({ sysml: { metaclass: 'SendActionUsage' } })).toBe(false)
  })

  it('lists an action\'s parameters as pins, in on the left and out on the right; a state\'s actions', () => {
    expect(sysmlCompartmentsOf({ metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }, { name: 'torque', direction: 'out' }] })).toEqual([
      { name: 'parameters', rows: ['in fuel : Fuel', 'out torque'], pins: ['in', 'out'] },
    ])
    expect(sysmlCompartmentsOf({ metaclass: 'StateUsage', entry: 'action ignite', exit: 'stop' })).toEqual([{ name: 'actions', rows: ['entry action ignite', 'exit stop'] }])
  })

  it('has the fields of its parts in its form, read back as they were', () => {
    const state: SysmlElement = { metaclass: 'StateUsage', isParallel: true, entry: 'action ignite', do: 'crank', exit: 'stop' }
    expect(sysmlOfForm(sysmlFormOf(state), state)).toEqual(state)
    const send: SysmlElement = { metaclass: 'SendActionUsage', payload: 'Stop()', via: 'p', receiver: 'driver' }
    expect(sysmlOfForm(sysmlFormOf(send), send)).toEqual(send)
    // What a perform performs (`perform steer;`), a field of its own.
    const perform: SysmlElement = { metaclass: 'PerformActionUsage', performs: 'providePower.generate' }
    expect(sysmlFormOf(perform).performs).toBe('providePower.generate')
    expect(sysmlOfForm(sysmlFormOf(perform), perform)).toEqual(perform)
    expect(sysmlOfForm({ ...emptySysmlForm('ActionDefinition'), parameters: ['in fuel : Fuel', '', 'out torque : Torque'] })).toEqual({
      metaclass: 'ActionDefinition',
      parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }, { name: 'torque', type: 'Torque', direction: 'out' }],
    })
  })
})

describe('a line of behaviour', () => {
  it('is a solid line with an open arrow at what comes next', () => {
    for (const metaclass of ['Succession', 'Transition'] as const) {
      expect(sysmlEndMark({ metaclass }, 'target')).toBe('arrow')
      expect(sysmlEndMark({ metaclass }, 'source')).toBe('none')
      expect(sysmlDashed({ metaclass })).toBe(false)
    }
  })
})

describe('the key of behaviour', () => {
  it('lists each control node once by its sign, the pins, a guard and each kind of line', () => {
    const entries = keyList({
      kinds: [],
      shapes: [],
      sysml: { definitions: false, usages: true, abstract: false, packages: false, ports: false, relationships: ['Succession', 'Transition'], nodes: ['StartNode', 'ForkNode', 'JoinNode', 'DoneNode'], pins: true, guards: true, signals: ['SendActionUsage', 'AcceptActionUsage'] },
    } as never)
    expect(entries.filter((entry) => entry.id.startsWith('sysml:')).map((entry) => [entry.id, entry.words])).toEqual([
      ['sysml:usage', 'Usage: rounded corners, name : Type'],
      ['sysml:succession', 'Succession: first … then …'],
      ['sysml:transition', 'Transition: trigger [guard] / effect'],
      ['sysml:start', 'Start: where it starts'],
      ['sysml:fork-join', 'Fork or join'],
      ['sysml:done', 'Done: where the action ends'],
      ['sysml:send', 'Send action: a box pointed at its right'],
      ['sysml:accept', 'Accept action: a box with a notch at its left'],
      ['sysml:pin', "Parameter: a pin on its action's border, in left, out right"],
      ['sysml:guard', 'Guard, in brackets'],
    ])
  })
})

describe('a pin in the form of its box (#103)', () => {
  it('says that an item or attribute usage is a parameter, and keeps it so when it is saved', () => {
    const pin: SysmlElement = { metaclass: 'ItemUsage', type: 'Fuel', direction: 'in', isParameter: true }
    const form = sysmlFormOf(pin)
    expect(form.isParameter).toBe(true)
    expect(sysmlOfForm(form, pin)).toMatchObject({ metaclass: 'ItemUsage', type: 'Fuel', direction: 'in', isParameter: true })
    expect(sysmlOfForm({ ...form, isParameter: false }, pin)?.isParameter).toBeUndefined()
    expect(sysmlOfForm({ ...emptySysmlForm('AttributeUsage'), direction: 'out', isParameter: true })).toMatchObject({ metaclass: 'AttributeUsage', direction: 'out', isParameter: true })
    // A part usage has no parameter: the form's flag says nothing of it.
    expect(sysmlOfForm({ ...emptySysmlForm('PartUsage'), isParameter: true })?.isParameter).toBeUndefined()
  })
})
