import { describe, expect, it } from 'vitest'
import type { SysmlConnection } from '@drillgram/model'
import { newFlowRow, sysmlLineCarries, sysmlLineFieldsOf, sysmlLineFormOf, sysmlOfLineForm } from '../sysmlLineForm'

// A line's parts of the interconnection view in its form (SysML 4/10, J143): its item, its type and
// the chains of its ends, edited in the form as an agent edits them with `edit_relationship`.

const FLOW: SysmlConnection = { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.engine.inlet' }

describe('the parts of a SysML line in its form (J143)', () => {
  it('offers the parts its metaclass has, in the order of the text: item, type, then the ends', () => {
    expect(sysmlLineFieldsOf('FlowUsage')).toEqual(['item', 'type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('ConnectionUsage')).toEqual(['type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('BindingConnectorAsUsage')).toEqual(['sourceChain', 'targetChain'])
    // An allocation keeps its chains and type as the interconnection view's lines do (SysML 8/10).
    expect(sysmlLineFieldsOf('AllocationUsage')).toEqual(['type', 'sourceChain', 'targetChain'])
    expect(sysmlLineFieldsOf('Specialization')).toEqual([])
    expect(sysmlLineFieldsOf('Succession')).toEqual([])
    // A junction's line to an end of an n-ary connection: its chain and the end's multiplicity, its name the label.
    expect(sysmlLineFieldsOf('EndFeatureMembership')).toEqual(['targetChain', 'multiplicity'])
    expect(sysmlLineFieldsOf('')).toEqual([])
  })

  it('shows what the line says, an empty field for a part it does not say', () => {
    expect(sysmlLineFormOf(FLOW)).toEqual({ item: 'Fuel', type: '', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.engine.inlet', multiplicity: '', flows: [] })
    expect(sysmlLineFormOf(undefined)).toEqual({ item: '', type: '', sourceChain: '', targetChain: '', multiplicity: '', flows: [] })
  })

  it('gives the line what the form says: a field emptied takes the part away, one typed is trimmed', () => {
    expect(sysmlOfLineForm({ item: ' fuel : Fuel ', type: 'FuelFlow', sourceChain: '', targetChain: 'powertrain.engine.inlet.fuel', multiplicity: '', flows: [] }, FLOW)).toEqual({
      metaclass: 'FlowUsage',
      item: 'fuel : Fuel',
      type: 'FuelFlow',
      targetChain: 'powertrain.engine.inlet.fuel',
    })
  })

  it('keeps only the parts the metaclass has, and what else the line says', () => {
    // A binding has no item and no type: typed in, they are not kept.
    expect(sysmlOfLineForm({ item: 'Fuel', type: 'T', sourceChain: 'a.p', targetChain: 'b.q', multiplicity: '1', flows: [newFlowRow()] }, { metaclass: 'BindingConnectorAsUsage' })).toEqual({ metaclass: 'BindingConnectorAsUsage', sourceChain: 'a.p', targetChain: 'b.q' })
    // A transition's parts are no business of this form: they stay as they are.
    const transition: SysmlConnection = { metaclass: 'Transition', trigger: 'tick', guard: 'ready' }
    expect(sysmlOfLineForm({ item: '', type: '', sourceChain: '', targetChain: '', multiplicity: '', flows: [] }, transition)).toEqual(transition)
  })

  it('gives a junction\'s line to an end its multiplicity', () => {
    const end: SysmlConnection = { metaclass: 'EndFeatureMembership', targetChain: 'a.x' }
    expect(sysmlOfLineForm({ ...sysmlLineFormOf(end), multiplicity: ' [0..1] ' }, end)).toEqual({ ...end, multiplicity: '0..1' })
  })

  it('is the same line when nothing in the form changed', () => {
    expect(sysmlOfLineForm(sysmlLineFormOf(FLOW), FLOW)).toEqual(FLOW)
  })
})

/** A connection that carries a flow and a message, as read from its text. */
const FEED: SysmlConnection = {
  metaclass: 'ConnectionUsage',
  flows: [
    { kind: 'flow', item: 'Fuel', text: 'flow of Fuel from source.fuel to target.fuel;' },
    { kind: 'message', item: 'Ping', isReversed: true, text: 'message of Ping from target to source;' },
  ],
}

describe('the flows a SysML connection carries in its form (J143)', () => {
  it('offers them on a connection and an interface only', () => {
    expect(sysmlLineCarries('ConnectionUsage')).toBe(true)
    expect(sysmlLineCarries('InterfaceUsage')).toBe(true)
    for (const metaclass of ['FlowUsage', 'BindingConnectorAsUsage', 'EndFeatureMembership', 'Succession', ''] as const) expect(sysmlLineCarries(metaclass)).toBe(false)
  })

  it('shows each as a row: its kind, name, type, item and the way it runs', () => {
    expect(sysmlLineFormOf(FEED).flows).toEqual([
      { kind: 'flow', name: '', type: '', item: 'Fuel', reversed: false, from: 0 },
      { kind: 'message', name: '', type: '', item: 'Ping', reversed: true, from: 1 },
    ])
    expect(newFlowRow()).toEqual({ kind: 'flow', name: '', type: '', item: '', reversed: false })
  })

  it('keeps a flow not edited as it was read, its text too; one edited loses its text and is written from its parts', () => {
    const form = sysmlLineFormOf(FEED)
    expect(sysmlOfLineForm(form, FEED)).toEqual(FEED)
    form.flows[0]!.item = ' Diesel '
    form.flows[0]!.name = 'fuel'
    form.flows[1]!.reversed = false
    expect(sysmlOfLineForm(form, FEED).flows).toEqual([{ kind: 'flow', name: 'fuel', item: 'Diesel' }, { kind: 'message', item: 'Ping' }])
  })

  it('adds a flow, takes one away, and a connection of none carries none', () => {
    const form = sysmlLineFormOf(FEED)
    form.flows.splice(0, 1)
    form.flows.push({ ...newFlowRow(), kind: 'message', type: 'Signal' })
    expect(sysmlOfLineForm(form, FEED).flows).toEqual([FEED.flows![1], { kind: 'message', type: 'Signal' }])
    expect(sysmlOfLineForm({ ...form, flows: [] }, FEED)).toEqual({ metaclass: 'ConnectionUsage' })
    // A flow added to a line that carried none: a flow of nothing said, between its ends.
    expect(sysmlOfLineForm({ ...sysmlLineFormOf({ metaclass: 'InterfaceUsage' }), flows: [newFlowRow()] }, { metaclass: 'InterfaceUsage' })).toEqual({ metaclass: 'InterfaceUsage', flows: [{ kind: 'flow' }] })
  })
})
