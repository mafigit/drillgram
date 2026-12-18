import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  PSEUDOSTATE_KINDS,
  parseTransitionLabel,
  transitionLabel,
  tidyUmlConnection,
  tidyUmlElement,
  umlConnectionProblem,
  umlElementProblem,
  vertexShape,
} from '../../index'

// UML 4/15 (J105): the vertices of a state machine (states, final states, pseudostates) and its
// transitions, as optional data on boxes and connections. Only the form is checked.

describe('the vertices of a state machine', () => {
  it('are a state, a final state, or a pseudostate of a kind', () => {
    expect(umlElementProblem({ metaclass: 'State' })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'FinalState' })).toBeUndefined()
    for (const kind of PSEUDOSTATE_KINDS) expect(umlElementProblem({ metaclass: 'Pseudostate', kind })).toBeUndefined()
  })

  it('say what is wrong with a pseudostate of no kind, or a kind on what is no pseudostate', () => {
    expect(umlElementProblem({ metaclass: 'Pseudostate' })).toBe('it is a pseudostate of no kind')
    expect(umlElementProblem({ metaclass: 'Pseudostate', kind: 'start' })).toBe('it is a pseudostate of an unknown kind: start')
    expect(umlElementProblem({ metaclass: 'State', kind: 'initial' })).toBe('only a pseudostate has a kind')
  })

  it('are tidied: a kind only on a pseudostate, and a pseudostate of no kind is nothing in UML', () => {
    expect(tidyUmlElement({ metaclass: 'Pseudostate', kind: 'choice', stereotypes: [] })).toEqual({ metaclass: 'Pseudostate', kind: 'choice' })
    expect(tidyUmlElement({ metaclass: 'State', kind: 'choice' })).toEqual({ metaclass: 'State' })
    expect(tidyUmlElement({ metaclass: 'Pseudostate', kind: 'nowhere' })).toBeUndefined()
  })

  it('are drawn as UML draws them: the initial one a filled circle, a choice a diamond, fork and join a bar', () => {
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'initial' })).toBe('filledCircle')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'choice' })).toBe('diamond')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'fork' })).toBe('bar')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'join' })).toBe('bar')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'shallowHistory' })).toBe('shallowHistory')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'deepHistory' })).toBe('deepHistory')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'entryPoint' })).toBe('entryPoint')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'exitPoint' })).toBe('exitPoint')
    expect(vertexShape({ metaclass: 'Pseudostate', kind: 'terminate' })).toBe('terminate')
    expect(vertexShape({ metaclass: 'FinalState' })).toBe('finalState')
    expect(vertexShape({ metaclass: 'State' })).toBeUndefined()
    expect(vertexShape({ metaclass: 'Class' })).toBeUndefined()
    expect(vertexShape(undefined)).toBeUndefined()
  })
})

describe('a transition', () => {
  it('is said as UML writes it: trigger [guard] / effect, each part only when it is there', () => {
    expect(transitionLabel({ metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' })).toBe('tick [ready] / count()')
    expect(transitionLabel({ metaclass: 'Transition', trigger: 'start' })).toBe('start')
    expect(transitionLabel({ metaclass: 'Transition', guard: 'x > 0' })).toBe('[x > 0]')
    expect(transitionLabel({ metaclass: 'Transition', effect: 'save()' })).toBe('/ save()')
    expect(transitionLabel({ metaclass: 'Transition' })).toBeUndefined()
  })

  it('is read back from what UML writes', () => {
    expect(parseTransitionLabel('tick [ready] / count()')).toEqual({ trigger: 'tick', guard: 'ready', effect: 'count()' })
    expect(parseTransitionLabel('after(5 s)')).toEqual({ trigger: 'after(5 s)' })
    expect(parseTransitionLabel('[ready && armed]')).toEqual({ guard: 'ready && armed' })
    expect(parseTransitionLabel(' / save() ')).toEqual({ effect: 'save()' })
    expect(parseTransitionLabel('start<br/>now')).toEqual({ trigger: 'start<br/>now' })
    expect(parseTransitionLabel('tick<br />on [ready] / count()<br/>twice')).toEqual({ trigger: 'tick<br />on', guard: 'ready', effect: 'count()<br/>twice' })
    expect(parseTransitionLabel('stop/save()')).toEqual({ trigger: 'stop', effect: 'save()' })
    expect(parseTransitionLabel('')).toEqual({})
  })

  it('reads back what it says, for any parts', () => {
    const part = fc.string({ minLength: 1, maxLength: 12 }).map((s) => s.replace(/[[\]/\r\n]/g, 'x').trim()).filter((s) => s !== '')
    fc.assert(
      fc.property(fc.record({ trigger: part, guard: part, effect: part }, { requiredKeys: [] }), (parts) => {
        const said = transitionLabel({ metaclass: 'Transition', ...parts })
        expect(parseTransitionLabel(said ?? '')).toEqual(parts)
      }),
    )
  })

  it('is tidied: trimmed, the guard without its brackets, the effect without its slash, and no ends', () => {
    expect(tidyUmlConnection({ metaclass: 'Transition', trigger: ' tick ', guard: '[ready]', effect: '/ count()', source: { multiplicity: '1' } }))
      .toEqual({ metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' })
    expect(tidyUmlConnection({ metaclass: 'Transition', trigger: '', guard: '  ' })).toEqual({ metaclass: 'Transition' })
    expect(tidyUmlConnection({ metaclass: 'Association', trigger: 'tick' })).toEqual({ metaclass: 'Association' })
  })

  // Only the form of a part is checked, as of an extension point (J104): a trigger on what is no
  // transition is for the hints, and tidying drops it.
  it('says what is wrong with an empty part, on whatever it is', () => {
    expect(umlConnectionProblem({ metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Transition', guard: ' ' })).toBe('its guard is empty')
    expect(umlConnectionProblem({ metaclass: 'Dependency', effect: '' })).toBe('its effect is empty')
    expect(umlConnectionProblem({ metaclass: 'Dependency', trigger: 'tick' })).toBeUndefined()
  })
})
