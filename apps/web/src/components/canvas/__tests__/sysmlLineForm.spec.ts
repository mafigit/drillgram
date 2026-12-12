import { describe, expect, it } from 'vitest'
import type { SysmlConnection } from '@drillgram/model'
import { sysmlLineFieldsOf, sysmlLineFormOf, sysmlOfLineForm } from '../sysmlLineForm'

// A line's parts of the interconnection view in its form (SysML 4/10, J142): its item, its type and
// the chains of its ends, edited in the form as an agent edits them with `edit_relationship`.

const FLOW: SysmlConnection = { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.engine.inlet' }

describe('the parts of a SysML line in its form (J142)', () => {
  it('offers the parts its metaclass has, in the order of the text: item, type, then the ends', () => {
    expect(sysmlLineFieldsOf('FlowUsage')).toEqual(['item', 'type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('ConnectionUsage')).toEqual(['type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('BindingConnectorAsUsage')).toEqual(['sourceChain', 'targetChain'])
    // An allocation keeps its chains and type as the interconnection view's lines do (SysML 8/10).
    expect(sysmlLineFieldsOf('AllocationUsage')).toEqual(['type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('Specialization')).toEqual([])
    expect(sysmlLineFieldsOf('Succession')).toEqual([])
    expect(sysmlLineFieldsOf('')).toEqual([])
  })

  it('shows what the line says, an empty field for a part it does not say', () => {
    expect(sysmlLineFormOf(FLOW)).toEqual({ item: 'Fuel', type: '', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.engine.inlet' })
    expect(sysmlLineFormOf(undefined)).toEqual({ item: '', type: '', sourceChain: '', targetChain: '' })
  })

  it('gives the line what the form says: a field emptied takes the part away, one typed is trimmed', () => {
    expect(sysmlOfLineForm({ item: ' fuel : Fuel ', type: 'FuelFlow', sourceChain: '', targetChain: 'powertrain.engine.inlet.fuel' }, FLOW)).toEqual({
      metaclass: 'FlowUsage',
      item: 'fuel : Fuel',
      type: 'FuelFlow',
      targetChain: 'powertrain.engine.inlet.fuel',
    })
  })

  it('keeps only the parts the metaclass has, and what else the line says', () => {
    // A binding has no item and no type: typed in, they are not kept.
    expect(sysmlOfLineForm({ item: 'Fuel', type: 'T', sourceChain: 'a.p', targetChain: 'b.q' }, { metaclass: 'BindingConnectorAsUsage' })).toEqual({ metaclass: 'BindingConnectorAsUsage', sourceChain: 'a.p', targetChain: 'b.q' })
    // A transition's parts are no business of this form: they stay as they are.
    const transition: SysmlConnection = { metaclass: 'Transition', trigger: 'tick', guard: 'ready' }
    expect(sysmlOfLineForm({ item: '', type: '', sourceChain: '', targetChain: '' }, transition)).toEqual(transition)
  })

  it('is the same line when nothing in the form changed', () => {
    expect(sysmlOfLineForm(sysmlLineFormOf(FLOW), FLOW)).toEqual(FLOW)
  })
})
