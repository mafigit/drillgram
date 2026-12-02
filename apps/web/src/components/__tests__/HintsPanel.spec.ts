import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { Hint } from '@drillgram/model'
import HintsPanel from '../HintsPanel.vue'

const hint = (id: string, rule: string, message: string): Hint => ({ ruleSet: 'uml', rule, severity: 'warning', element: { kind: 'object', id }, message })
// Two hints of one rule about one element (UML: two multiplicities of a class), and two others.
const LINES = hint('Order', 'uml.multiplicity', "Attribute 'lines' of Class 'Order' has the multiplicity '5..2', which makes no sense: UML wants a lower bound no greater than the upper one")
const NOTES = hint('Order', 'uml.multiplicity', "Attribute 'notes' of Class 'Order' has the multiplicity 'many', which UML cannot read: it writes one as 1, *, 0..1 or 1..*")
const SHAPE = hint('Shape', 'uml.abstract-operation', "Class 'Shape' is not abstract, yet has the abstract operation 'area': UML gives abstract operations to abstract classes only")
const NAMED = hint('Named', 'uml.interface-attribute', "Interface 'Named' has the attribute 'name', neither static nor read-only: an interface keeps no state of its own, only constants")
const ruleSets = [{ id: 'uml', name: 'UML', on: true }]

afterEach(() => vi.restoreAllMocks())

describe('HintsPanel', () => {
  it('lists two hints of one rule about one element each once, as the list changes its order', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const panel = mount(HintsPanel, { props: { hints: [SHAPE, LINES, NOTES, NAMED], ruleSets, locked: false } })
    const said = () => panel.findAll('li').map((item) => item.text())
    expect(said()).toEqual([SHAPE, LINES, NOTES, NAMED].map((h) => h.message))
    await panel.setProps({ hints: [NAMED, NOTES, LINES, SHAPE] })
    expect(said()).toEqual([NAMED, NOTES, LINES, SHAPE].map((h) => h.message))
    expect(warned.mock.calls.flat().join(' ')).not.toMatch(/Duplicate keys/)
  })
})
