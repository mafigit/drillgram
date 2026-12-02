import { describe, expect, it } from 'vitest'
import { keyList } from '../../../export/key'
import { cardRoom } from '../cardRoom'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { endsFormOf, RELATIONSHIP_KINDS, relationshipKindOf, umlFormOf, umlOfForm, umlOfKind } from '../umlForm'
import { endMark } from '../umlEnds'

// UML 4/15 (J105): what the canvas, the forms and the key make of a state machine.

describe('a state machine on the canvas (J105)', () => {
  it('has a library of its own, which "Add shape" opens on for a view drawn as one', () => {
    expect(NOTATION_LIBRARY.umlState).toBe('UML state')
    const library = SHAPE_LIBRARIES.find((one) => one.name === 'UML state')!
    expect(library.shapes.map((shape) => [shape.label, shape.uml, shape.pseudostate])).toEqual([
      ['State', 'State', undefined],
      ['Initial', 'Pseudostate', 'initial'],
      ['Final state', 'FinalState', undefined],
      ['Choice', 'Pseudostate', 'choice'],
      ['Fork', 'Pseudostate', 'fork'],
      ['Join', 'Pseudostate', 'join'],
      ['Shallow history', 'Pseudostate', 'shallowHistory'],
      ['Deep history', 'Pseudostate', 'deepHistory'],
      ['Entry point', 'Pseudostate', 'entryPoint'],
      ['Exit point', 'Pseudostate', 'exitPoint'],
      ['Terminate', 'Pseudostate', 'terminate'],
    ])
  })

  it('gives a pseudostate a small card: a circle 40 across, a bar of a fork 120 by 20', () => {
    const card = { name: 'Start', kind: 'box' as const, icons: 0 }
    expect(cardRoom({ ...card, shape: 'filledCircle', uml: { metaclass: 'Pseudostate', kind: 'initial' } })).toEqual({ width: 40, height: 40 })
    expect(cardRoom({ ...card, shape: 'finalState', uml: { metaclass: 'FinalState' } })).toEqual({ width: 40, height: 40 })
    expect(cardRoom({ ...card, shape: 'bar', uml: { metaclass: 'Pseudostate', kind: 'fork' } })).toEqual({ width: 120, height: 20 })
    expect(cardRoom({ ...card, shape: 'diamond', uml: { metaclass: 'Pseudostate', kind: 'choice' } })).toEqual({ width: 40, height: 40 })
  })

  it('keeps the kind of a pseudostate when its form is saved', () => {
    const initial = { metaclass: 'Pseudostate', kind: 'initial' } as const
    expect(umlOfForm(umlFormOf(initial), initial)).toMatchObject(initial)
    expect(umlOfForm(umlFormOf({ metaclass: 'State' }))).toMatchObject({ metaclass: 'State' })
  })

  it('draws a transition with its trigger, guard and effect, each from a field of its own, and an open arrow at its target', () => {
    expect(RELATIONSHIP_KINDS).toContain('Transition')
    const tick = { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } as const
    expect(relationshipKindOf(tick)).toBe('Transition')
    expect(endsFormOf(tick)).toMatchObject({ trigger: 'tick', guard: 'ready', effect: '' })
    const form = { ...endsFormOf(tick), guard: 'ready && armed', effect: ' count() ' }
    expect(umlOfKind('Transition', form, tick)).toEqual({ metaclass: 'Transition', trigger: 'tick', guard: 'ready && armed', effect: 'count()' })
    expect(umlOfKind('Transition', endsFormOf(undefined))).toEqual({ metaclass: 'Transition' })
    expect(endMark(tick, 'target')).toBe('arrow')
    expect(endMark(tick, 'source')).toBe('none')
  })

  it('explains its states, pseudostates and transitions in the key', () => {
    const entries = keyList({
      kinds: [],
      external: false,
      relationships: false,
      uml: { classifiers: false, abstract: false, relationships: ['Transition'], multiplicities: false, states: true, pseudostates: ['initial', 'final', 'choice'] },
    })
    expect(entries.map(({ id, words }) => [id, words])).toEqual([
      ['uml:state', 'State'],
      ['uml:pseudostate:initial', 'Initial state'],
      ['uml:pseudostate:final', 'Final state'],
      ['uml:pseudostate:choice', 'Choice'],
      ['uml:transition', 'Transition: trigger [guard] / effect'],
    ])
  })
})
