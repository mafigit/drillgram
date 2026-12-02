import { describe, expect, it } from 'vitest'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { CLASSIFIER_LABEL, RELATIONSHIP_KINDS, drawnAsClassifier, endsFormOf, relationshipKindOf, umlKeywords, umlOfKind } from '../umlForm'
import { endMark, umlEnds } from '../umlEnds'

// A use case diagram on the canvas (UML 3/15): an actor has the person's look, a use case the
// oval's, an include and an extend are dashed with an open arrow at the target.

describe('the shapes of a use case diagram', () => {
  it('are in the UML library after the classifiers of a class diagram: an actor a person, a use case an oval', () => {
    const shapes = SHAPE_LIBRARIES.find((library) => library.name === 'UML')!.shapes
    // Before the package and the object (J110).
    expect(shapes.slice(4, 6).map((shape) => [shape.label, shape.kind, shape.shape, shape.uml])).toEqual([
      ['Actor', 'person', undefined, 'Actor'],
      ['Use Case', 'box', 'circle', 'UseCase'],
    ])
    expect(NOTATION_LIBRARY.umlUseCase).toBe('UML')
    expect([CLASSIFIER_LABEL.Actor, CLASSIFIER_LABEL.UseCase]).toEqual(['Actor', 'Use Case'])
  })

  it('are drawn as UML draws them: a person or an oval, else as a classifier with its keyword', () => {
    expect(drawnAsClassifier({ kind: 'person', uml: { metaclass: 'Actor' } })).toBe(false)
    expect(drawnAsClassifier({ kind: 'box', shape: 'circle', uml: { metaclass: 'UseCase' } })).toBe(false)
    // UML's other notation: a classifier's rectangle with the keyword «actor».
    expect(drawnAsClassifier({ kind: 'box', uml: { metaclass: 'Actor' } })).toBe(true)
    expect(umlKeywords({ metaclass: 'Actor' })).toEqual(['actor'])
    expect(drawnAsClassifier({ kind: 'box', uml: { metaclass: 'Class' } })).toBe(true)
    expect(drawnAsClassifier({ kind: 'box' })).toBe(false)
  })
})

describe('an include and an extend in the form of a connection', () => {
  it('are offered after the kinds of a class diagram', () => {
    // Right after the class diagram's kinds; the kinds of the later diagrams (a transition) follow.
    const afterClass = RELATIONSHIP_KINDS.indexOf('Dependency') + 1
    expect(RELATIONSHIP_KINDS.slice(afterClass, afterClass + 2)).toEqual(['Include', 'Extend'])
    expect(relationshipKindOf({ metaclass: 'Include' })).toBe('Include')
  })

  it('keep an extend\'s extension point, and none on an include', () => {
    const form = endsFormOf({ metaclass: 'Extend', extensionPoint: 'Discount' })
    expect(form.extensionPoint).toBe('Discount')
    expect(umlOfKind('Extend', { ...form, extensionPoint: ' Payment details ' })).toMatchObject({ metaclass: 'Extend', extensionPoint: 'Payment details' })
    expect(umlOfKind('Extend', { ...form, extensionPoint: ' ' })).not.toHaveProperty('extensionPoint')
    expect(umlOfKind('Include', form)).not.toHaveProperty('extensionPoint')
    expect(endsFormOf(undefined).extensionPoint).toBe('')
  })

  it('have an open arrow at the target and nothing at the source', () => {
    for (const metaclass of ['Include', 'Extend'] as const) {
      expect([endMark({ metaclass }, 'source'), endMark({ metaclass }, 'target')]).toEqual(['none', 'arrow'])
      expect(umlEnds({ metaclass }, [{ x: 0, y: 0 }, { x: 100, y: 0 }]).map((end) => end.mark)).toEqual(['none', 'arrow'])
    }
  })
})
