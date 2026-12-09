import type { Person, Selection } from './session'

// What the others have selected, as one browser shows it (J133): each card of the diagram open
// here that another person has selected, with that person, never one's own. A selection names
// cards by their ids; one that is not on this diagram (it went, or the message is not true)
// is passed over.

export type SelectionShown = { person: Person; card: string }

/**
 * `people`: who is there, in the order the server has them; `selections`: theirs, by person;
 * `you`: this browser; `view`: the diagram open here; `has`: whether a card is on it.
 */
export function selectionsShown(people: readonly Person[], selections: Readonly<Record<string, Selection>>, you: string, view: string, has: (card: string) => boolean): SelectionShown[] {
  return people.flatMap((person) => {
    const selection = selections[person.id]
    if (person.id === you || !selection || selection.view !== view) return []
    return [...new Set(selection.cards)].filter(has).map((card) => ({ person, card }))
  })
}
