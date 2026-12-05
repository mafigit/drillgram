import type { Box } from './geometry'

/**
 * C4 draws the people above the software systems they use (J126): the people go in one row above
 * the other cards, each as near above the middle of the cards it is connected to as the row
 * allows, `gap.between` apart; the row's bottom `gap.row` above the topmost card. A person
 * connected to none of them goes at the end of the row. The other cards stay where they are.
 */
export function peopleOnTop<T extends Box & { id: string }>(
  others: readonly T[],
  people: readonly T[],
  links: readonly { from: string; to: string }[],
  gap: { row: number; between: number },
): T[] {
  const placed = new Map(others.map((card) => [card.id, card]))
  const middle = (card: Box) => card.x + card.width / 2
  const wanted = people.map((person, order) => {
    const used = links.flatMap((link) => {
      const other = link.from === person.id ? link.to : link.to === person.id ? link.from : undefined
      const card = other === undefined ? undefined : placed.get(other)
      return card ? [middle(card)] : []
    })
    return { person, order, at: used.length > 0 ? used.reduce((sum, x) => sum + x, 0) / used.length : undefined }
  })
  const rightmost = Math.max(...others.map((card) => card.x + card.width))
  wanted.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.order - b.order)
  const top = Math.min(...others.map((card) => card.y))
  const height = Math.max(...people.map((person) => person.height))
  const y = Math.round(top - gap.row - height)
  // Left to right, each where it wants to be or just right of the one before.
  let end = -Infinity
  const row = wanted.map(({ person, at }) => {
    const x = Math.max(Math.round((at ?? rightmost + gap.between + person.width / 2) - person.width / 2), end + gap.between)
    end = x + person.width
    return { person, x, at }
  })
  // Pushed right by its neighbours, the row moves back as far as it was pushed on the average.
  const pushed = row.filter((one) => one.at !== undefined)
  const back = pushed.length > 0 ? Math.round(pushed.reduce((sum, one) => sum + one.x + one.person.width / 2 - one.at!, 0) / pushed.length) : 0
  return row.map(({ person, x }) => ({ ...person, x: x - back, y }))
}
