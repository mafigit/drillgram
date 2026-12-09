import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import { selectionsShown } from '../selection'
import type { Person } from '../session'

// What the others have selected, as one browser shows it (J133): on the diagram that is open
// here, the cards of it that are there, never one's own.
const people: Person[] = [
  { id: 'a', name: 'Ada', colour: 'blue', role: 'owner' },
  { id: 'b', name: 'Ben', colour: 'pink', role: 'editor' },
  { id: 'c', name: 'Cleo', colour: 'green', role: 'viewer' },
]
const cards = new Set(['shop', 'bank'])

describe('the selections of the others', () => {
  it('shows each other person\'s selection on the open diagram, with their name and colour', () => {
    const shown = selectionsShown(
      people,
      { a: { view: ROOT_VIEW_ID, cards: ['bank'] }, b: { view: ROOT_VIEW_ID, cards: ['shop'] }, c: { view: ROOT_VIEW_ID, cards: ['shop', 'bank'] } },
      'a',
      ROOT_VIEW_ID,
      (id) => cards.has(id),
    )
    expect(shown).toEqual([
      { person: people[1], card: 'shop' },
      { person: people[2], card: 'shop' },
      { person: people[2], card: 'bank' },
    ])
  })

  it('leaves out cards that are not there, other diagrams, and people who are not here', () => {
    const shown = selectionsShown(
      people,
      { b: { view: ROOT_VIEW_ID, cards: ['gone', 'shop'] }, c: { view: 'inside-shop', cards: ['shop'] }, z: { view: ROOT_VIEW_ID, cards: ['shop'] } },
      'a',
      ROOT_VIEW_ID,
      (id) => cards.has(id),
    )
    expect(shown).toEqual([{ person: people[1], card: 'shop' }])
  })
})
