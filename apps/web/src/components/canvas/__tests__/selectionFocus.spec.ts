import { describe, expect, it } from 'vitest'
import { focusOf, leavingWith, movingWith } from '../selectionFocus'

// Which cards and lines a selection keeps clear, which it fades, and whom an action on one of its
// cards takes with it (J94, J174).

const cards = ['a', 'b', 'c', 'd', 'note']
const lines = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c' },
  { id: 'cd', from: 'c', to: 'd' },
]
const said = (focus: ReturnType<typeof focusOf>) => ({ cards: [...focus.cards], edges: [...focus.edges], flowing: [...focus.flowing] })

describe('focusOf', () => {
  it('keeps the selected card, its lines and the cards at their other ends clear, and fades the rest', () => {
    expect(said(focusOf({ cards, selected: ['b'], lines }))).toEqual({ cards: ['d', 'note'], edges: ['cd'], flowing: ['ab', 'bc'] })
  })

  it('fades nothing with nothing selected, nor for a card with no line', () => {
    const nothing = { cards: [], edges: [], flowing: [] }
    expect(said(focusOf({ cards, selected: [], lines }))).toEqual(nothing)
    expect(said(focusOf({ cards, selected: ['note'], lines, attached: { note: 'a' } }))).toEqual(nothing)
  })

  it('keeps a sticky note and the card it is stuck on clear together', () => {
    expect(said(focusOf({ cards, selected: ['a'], lines, attached: { note: 'a' } })).cards).toEqual(['c', 'd'])
    expect(said(focusOf({ cards, selected: ['a', 'note'], lines, attached: { note: 'd' } })).cards).toEqual(['c'])
  })

  it('keeps the step that plays in focus, whatever is selected', () => {
    expect(said(focusOf({ cards, selected: ['d'], lines, played: lines[0] }))).toEqual({ cards: ['c', 'd', 'note'], edges: ['bc', 'cd'], flowing: ['ab'] })
  })
})

describe('leavingWith', () => {
  const chosen = [{ id: 'a', selected: true, leavable: true }, { id: 'b', selected: true, leavable: false }, { id: 'c', selected: true, leavable: true }, { id: 'd', leavable: true }]
  it('takes all of the selection that can be left off with a card of it', () => {
    expect(leavingWith(chosen, 'a')).toEqual(['a', 'c'])
    expect(leavingWith(chosen, 'b')).toEqual(['a', 'c'])
  })
  it('takes the card alone that is not selected, or the only one that is', () => {
    expect(leavingWith(chosen, 'd')).toEqual(['d'])
    expect(leavingWith([chosen[0]!, chosen[3]!], 'a')).toEqual(['a'])
  })
})

describe('movingWith', () => {
  const chosen = [{ id: 'a', selected: true }, { id: 'b', selected: true, draggable: false }, { id: 'c', selected: true, draggable: true }, { id: 'd' }]
  it('moves the cards selected with a card, but those that stay put', () => {
    expect(movingWith(chosen, 'a')).toEqual(['a', 'c'])
  })
  it('moves a card that is not selected alone, and nothing for one that stays put or is not there', () => {
    expect(movingWith(chosen, 'd')).toEqual(['d'])
    expect(movingWith(chosen, 'b')).toEqual([])
    expect(movingWith(chosen, 'gone')).toEqual([])
  })
})
