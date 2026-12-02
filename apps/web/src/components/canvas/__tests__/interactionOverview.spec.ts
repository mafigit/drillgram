import { describe, expect, it } from 'vitest'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES, UML_LIBRARY_METACLASSES, UML_METACLASS_GROUPS } from '../kinds'
import { emptyUmlForm, umlFormOf, umlOfForm } from '../umlForm'
import { inlineMessageLines } from '../interactionNodes'
import { keyList } from '../../../export/key'

// UML 14/15 (J116): an interaction overview on the canvas.

describe('the nodes of an interaction overview in the shape picker and the form (J116)', () => {
  it('offers the interaction use, the inline interaction and the control nodes in a library of their own, opened for a view drawn as one', () => {
    expect(NOTATION_LIBRARY.umlInteractionOverview).toBe('UML interaction overview')
    expect(UML_LIBRARY_METACLASSES['UML interaction overview']).toEqual([
      'InteractionUse',
      'Interaction',
      'InitialNode',
      'ActivityFinalNode',
      'FlowFinalNode',
      'DecisionNode',
      'MergeNode',
      'ForkNode',
      'JoinNode',
    ])
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML interaction overview')?.shapes.slice(0, 3).map((shape) => [shape.label, shape.kind, shape.uml])).toEqual([
      ['Interaction Use', 'box', 'InteractionUse'],
      ['Inline Interaction', 'box', 'Interaction'],
      ['Initial Node', 'box', 'InitialNode'],
    ])
  })

  it('offers each metaclass once in the form: the control nodes stay the activity\'s', () => {
    const group = UML_METACLASS_GROUPS.find((one) => one.library === 'UML interaction overview')
    expect(group?.metaclasses).toEqual([
      { metaclass: 'InteractionUse', label: 'Interaction Use' },
      { metaclass: 'Interaction', label: 'Inline Interaction' },
    ])
  })

  it('keeps the interaction a node names, and none when none is picked', () => {
    expect(umlOfForm({ ...emptyUmlForm('InteractionUse'), interaction: 'interaction-2' })).toEqual({ metaclass: 'InteractionUse', stereotypes: [], interaction: 'interaction-2' })
    expect(umlOfForm({ ...emptyUmlForm('Interaction'), interaction: '' })).toEqual({ metaclass: 'Interaction', stereotypes: [] })
    expect(umlFormOf({ metaclass: 'InteractionUse', interaction: 'interaction-2' }).interaction).toBe('interaction-2')
    // A node of another metaclass has none to keep.
    expect(umlOfForm({ ...emptyUmlForm('Action'), interaction: 'interaction-2' })).toEqual({ metaclass: 'Action', stereotypes: [] })
  })
})

describe('an inline interaction drawn small (J116)', () => {
  it('lists its messages from lifeline to lifeline, top to bottom, by the names of the boxes', () => {
    const names = new Map([['c', 'Customer'], ['s', 'Shop']])
    const interaction = {
      lifelines: [{ object: 'c' }, { object: 's' }],
      fragments: [
        { id: 'm1', kind: 'sync' as const, from: 'c', to: 's', text: 'pay()' },
        { id: 'f1', operator: 'opt' as const, operands: [{ guard: 'late', fragments: [{ id: 'm2', kind: 'reply' as const, from: 's', to: 'c', text: 'sorry' }] }] },
      ],
    }
    expect(inlineMessageLines(interaction, (id) => names.get(id) ?? id)).toEqual(['Customer → Shop: pay()', 'Shop → Customer: sorry'])
    expect(inlineMessageLines(undefined, (id) => id)).toEqual([])
  })
})

describe('the key of an interaction overview (J116)', () => {
  it('says what an interaction use and an inline interaction are', () => {
    const entries = keyList({ kinds: [], external: false, relationships: false, interactionNodes: ['InteractionUse', 'Interaction'] })
    expect(entries).toEqual([
      { id: 'uml:interaction-use', words: 'Interaction use: ref, opens into its sequence diagram', sign: { type: 'umlInteractionNode', node: 'InteractionUse' } },
      { id: 'uml:inline-interaction', words: 'Inline interaction: sd, its messages in its frame', sign: { type: 'umlInteractionNode', node: 'Interaction' } },
    ])
  })
})
