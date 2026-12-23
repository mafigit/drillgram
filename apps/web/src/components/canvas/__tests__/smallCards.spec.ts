import { describe, expect, it } from 'vitest'
import type { CardData } from '../../../scene/cards'
import { smallOf } from '../smallCards'

// Which cards are too small to hold their tools at their top edge (smallCards.ts).
const card = (more: object) => ({ name: 'A', kind: 'element', icons: [], ...more }) as unknown as CardData

describe('a card too small for its tools', () => {
  it.each([
    ['a start of a state machine', { uml: { metaclass: 'Pseudostate' } }, 'is-sign'],
    ['its end', { uml: { metaclass: 'FinalState' } }, 'is-sign'],
    ['a port', { uml: { metaclass: 'Port' } }, 'is-port'],
    ['a decision of an activity', { uml: { metaclass: 'DecisionNode' } }, 'is-uml-control'],
    ['a fork of an action flow', { sysml: { metaclass: 'ForkNode' } }, 'is-uml-control'],
    ['a decision somebody gave a shape', { shape: 'cloud', uml: { metaclass: 'DecisionNode' } }, undefined],
    ['an action', { uml: { metaclass: 'OpaqueAction' } }, undefined],
    ['a box', {}, undefined],
  ])('is %s: %s', (_, more, small) => {
    expect(smallOf(card(more))).toBe(small)
  })

  it('is none where there is no card', () => {
    expect(smallOf(undefined)).toBeUndefined()
  })
})
