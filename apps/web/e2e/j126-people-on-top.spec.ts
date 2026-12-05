import { test, expect } from './fixtures.ts'

// J126 Arrange puts people on top: docs/journeys.md#j126-arrange-puts-people-on-top
test('J126 Arrange puts the people above the systems they use', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const people = ['Customer', 'Support Agent', 'Finance Analyst', 'Marketing Manager', 'Warehouse Worker']
  const where = () =>
    editor.cards.evaluateAll((cards, people) => {
      const box = (card: Element) => {
        const { x, y } = (card as HTMLElement).getBoundingClientRect()
        return { name: card.getAttribute('aria-label') ?? '', x: Math.round(x), y: Math.round(y), bottom: Math.round(card.getBoundingClientRect().bottom) }
      }
      const all = cards.map(box)
      const isPerson = (name: string) => people.includes(name)
      return { people: all.filter((card) => isPerson(card.name)), others: all.filter((card) => !isPerson(card.name)) }
    }, people)
  const was = await where()

  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  await expect
    .poll(async () => {
      const now = await where()
      const lowestPerson = Math.max(...now.people.map((card) => card.bottom))
      const highestOther = Math.min(...now.others.map((card) => card.y))
      return { people: now.people.length, above: lowestPerson < highestOther, row: new Set(now.people.map((card) => card.y)).size }
    })
    .toEqual({ people: people.length, above: true, row: 1 })

  // One change: undo puts every card back.
  await editor.undo()
  await expect.poll(where).toEqual(was)
  expect(consoleErrors).toEqual([])
})
