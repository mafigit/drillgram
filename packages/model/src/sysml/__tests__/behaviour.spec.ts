import { describe, expect, it } from 'vitest'
import {
  SYSML_CONNECTION_METACLASSES,
  SYSML_CONNECTION_PARTS,
  SYSML_CONTROL_NODES,
  SYSML_ELEMENT_PARTS,
  SYSML_KEYWORD,
  SYSML_METACLASSES,
  isSysmlControlNode,
  isSysmlDefinition,
  isSysmlUsage,
  sysmlConnectionProblem,
  sysmlElementHas,
  sysmlElementProblem,
  sysmlLineLabel,
  sysmlNodeSize,
  sysmlNotationInside,
  tidySysmlConnection,
  tidySysmlElement,
} from '../../index'
import { VIEW_NOTATIONS, NOTATION_LABEL, ensureViewInside, ownSize } from '../../index'
import type { Workspace } from '../../index'

// SysML 6/10 (#98): behaviour, the action flow and the state transition views.

describe('the behaviour of SysML v2 as boxes', () => {
  it('adds action and state definitions and usages, send, accept and perform, and the control nodes to the one list', () => {
    for (const metaclass of ['ActionDefinition', 'StateDefinition']) {
      expect(SYSML_METACLASSES).toContain(metaclass)
      expect(isSysmlDefinition(metaclass)).toBe(true)
    }
    for (const metaclass of ['ActionUsage', 'PerformActionUsage', 'SendActionUsage', 'AcceptActionUsage', 'StateUsage']) {
      expect(SYSML_METACLASSES).toContain(metaclass)
      expect(isSysmlUsage(metaclass)).toBe(true)
    }
    expect(SYSML_CONTROL_NODES).toEqual(['StartNode', 'DoneNode', 'ForkNode', 'JoinNode', 'DecisionNode', 'MergeNode'])
    for (const node of SYSML_CONTROL_NODES) {
      expect(SYSML_METACLASSES).toContain(node)
      expect(isSysmlControlNode(node)).toBe(true)
      expect(isSysmlUsage(node) || isSysmlDefinition(node)).toBe(false)
    }
    expect(Object.keys(SYSML_ELEMENT_PARTS).sort()).toEqual([...SYSML_METACLASSES].sort())
    expect([SYSML_KEYWORD.ActionDefinition, SYSML_KEYWORD.StateUsage, SYSML_KEYWORD.ForkNode, SYSML_KEYWORD.DecisionNode, SYSML_KEYWORD.PerformActionUsage]).toEqual([
      'action def',
      'state',
      'fork',
      'decide',
      'perform action',
    ])
  })

  it('keeps the parts each has: parameters of an action, the entry, do and exit of a state, what a send or an accept says', () => {
    expect(sysmlElementHas('ActionDefinition', 'parameters')).toBe(true)
    expect(sysmlElementHas('StateUsage', 'entry')).toBe(true)
    expect(sysmlElementHas('StateDefinition', 'isParallel')).toBe(true)
    expect(sysmlElementHas('ActionUsage', 'entry')).toBe(false)
    expect(sysmlElementHas('SendActionUsage', 'receiver')).toBe(true)
    expect(sysmlElementHas('AcceptActionUsage', 'receiver')).toBe(false)
    expect(sysmlElementHas('ForkNode', 'type')).toBe(false)
    expect(
      tidySysmlElement({
        metaclass: 'ActionDefinition',
        parameters: [{ name: ' fuel ', type: 'Fuel', direction: 'in' }, { name: '' }, { name: 'torque', type: 'Torque', direction: 'out' }],
        entry: 'action x',
      }),
    ).toEqual({ metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }, { name: 'torque', type: 'Torque', direction: 'out' }] })
    expect(tidySysmlElement({ metaclass: 'StateUsage', isParallel: true, entry: ' action ignite ', do: '', exit: 'stop' })).toEqual({ metaclass: 'StateUsage', isParallel: true, entry: 'action ignite', exit: 'stop' })
    expect(tidySysmlElement({ metaclass: 'SendActionUsage', payload: 'Signal()', via: 'p', receiver: ' x ' })).toEqual({ metaclass: 'SendActionUsage', payload: 'Signal()', via: 'p', receiver: 'x' })
    expect(tidySysmlElement({ metaclass: 'StartNode', doc: 'A start.', shortName: 's' })).toEqual({ metaclass: 'StartNode' })
  })

  it('checks the form of those parts only', () => {
    expect(sysmlElementProblem({ metaclass: 'StateDefinition', isParallel: true, entry: 'action ignite', do: 'spin', exit: 'stop' })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'ActionUsage', parameters: [{ name: 'fuel', direction: 'in' }] })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'StateUsage', isParallel: false })).toMatch(/isParallel/)
    expect(sysmlElementProblem({ metaclass: 'StateUsage', entry: '' })).toMatch(/entry/)
    expect(sysmlElementProblem({ metaclass: 'ActionUsage', parameters: [{ type: 'Fuel' }] })).toMatch(/parameter has no name/)
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', parameters: [] })).toMatch(/only an action definition or .* has parameters/)
    expect(sysmlElementProblem({ metaclass: 'ActionUsage', isParallel: true })).toMatch(/only a state definition or a state usage is parallel/)
  })

  it('draws a control node as its sign alone, the size of UML’s', () => {
    expect(sysmlNodeSize({ metaclass: 'ForkNode' })).toEqual({ width: 160, height: 20 })
    expect(sysmlNodeSize({ metaclass: 'StartNode' })).toEqual({ width: 40, height: 40 })
    expect(sysmlNodeSize({ metaclass: 'DecisionNode' })).toEqual({ width: 60, height: 60 })
    expect(sysmlNodeSize({ metaclass: 'ActionUsage' })).toBeUndefined()
    expect(ownSize({ sysml: { metaclass: 'JoinNode' } })).toEqual({ width: 160, height: 20 })
  })
})

describe('the behaviour of SysML v2 as lines', () => {
  it('adds the succession and the transition, with a guard, a trigger and an effect', () => {
    expect(SYSML_CONNECTION_METACLASSES).toContain('Succession')
    expect(SYSML_CONNECTION_METACLASSES).toContain('Transition')
    expect(SYSML_CONNECTION_PARTS.Succession).toEqual(['guard'])
    expect(SYSML_CONNECTION_PARTS.Transition).toEqual(['trigger', 'guard', 'effect'])
    expect(tidySysmlConnection({ metaclass: 'Transition', trigger: ' StartSignal ', guard: '[fuelOk]', effect: '/ act', extra: 1 })).toEqual({ metaclass: 'Transition', trigger: 'StartSignal', guard: 'fuelOk', effect: 'act' })
    expect(tidySysmlConnection({ metaclass: 'Succession', guard: '', trigger: 'x' })).toEqual({ metaclass: 'Succession' })
    expect(tidySysmlConnection({ metaclass: 'Specialization', guard: 'x' })).toEqual({ metaclass: 'Specialization' })
    expect(sysmlConnectionProblem({ metaclass: 'Specialization', guard: 'x' })).toMatch(/only a succession or a transition has a guard/)
    expect(sysmlConnectionProblem({ metaclass: 'Transition', trigger: 'a', guard: 'b', effect: 'c' })).toBeUndefined()
  })

  it('says a transition on its line as its trigger, guard and effect; a succession its guard', () => {
    expect(sysmlLineLabel({ metaclass: 'Transition', trigger: 'StartSignal', guard: 'fuelOk', effect: 'ignite' })).toBe('StartSignal [fuelOk] / ignite')
    expect(sysmlLineLabel({ metaclass: 'Transition', guard: 'fuelOk' })).toBe('[fuelOk]')
    expect(sysmlLineLabel({ metaclass: 'Succession', guard: 'ok' })).toBe('[ok]')
    expect(sysmlLineLabel({ metaclass: 'Transition' })).toBeUndefined()
  })
})

describe('the views of behaviour', () => {
  it('are two notations of SysML, which an action and a state open as', () => {
    expect(VIEW_NOTATIONS).toContain('sysmlActionFlow')
    expect(VIEW_NOTATIONS).toContain('sysmlStateTransition')
    expect(NOTATION_LABEL.sysmlActionFlow).toBe('SysML action flow view')
    expect(NOTATION_LABEL.sysmlStateTransition).toBe('SysML state transition view')
    expect(sysmlNotationInside({ metaclass: 'ActionDefinition' })).toBe('sysmlActionFlow')
    expect(sysmlNotationInside({ metaclass: 'PerformActionUsage' })).toBe('sysmlActionFlow')
    expect(sysmlNotationInside({ metaclass: 'StateUsage' })).toBe('sysmlStateTransition')
    expect(sysmlNotationInside({ metaclass: 'PartDefinition' })).toBe('sysmlGeneral')
    expect(sysmlNotationInside(undefined)).toBeUndefined()
  })

  it('opens a state def onto a state transition view', () => {
    const ws: Workspace = {
      model: { objects: [{ id: 'a', name: 'VehicleStates', kind: 'box', sysml: { metaclass: 'StateDefinition' } }], connections: [] },
      views: [{ id: 'root', positions: { a: { x: 0, y: 0 } }, connections: [] }],
    }
    expect(ensureViewInside(ws, 'a').views.find((view) => view.scope === 'a')?.notation).toBe('sysmlStateTransition')
  })
})
