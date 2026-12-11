import { test, expect } from './fixtures.ts'

// J126 Arrange lays out people like every other box: docs/journeys.md#j126-arrange-lays-out-people-like-every-other-box
test('J126 Arrange puts each person next to a box it uses', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  // Who uses what in the example, with the label of the line where it has one.
  const uses: Record<string, { box: string; label?: string }[]> = {
    Customer: [{ box: 'Support Desk', label: 'Asks for help through' }, { box: 'Web Shop' }],
    'Support Agent': [{ box: 'Support Desk', label: 'Answers questions in' }],
    'Finance Analyst': [
      { box: 'Analytics', label: 'Reads sales reports in' },
      { box: 'Payments', label: 'Reconciles payments in' },
    ],
    'Marketing Manager': [{ box: 'Analytics', label: 'Reads campaign results in' }],
    'Warehouse Worker': [{ box: 'Warehouse', label: 'Picks and packs orders with' }],
  }
  const where = () =>
    editor.cards.evaluateAll((cards) =>
      Object.fromEntries(
        cards.map((card) => {
          const { x, y, right, bottom } = card.getBoundingClientRect()
          return [card.getAttribute('aria-label') ?? '', { x: Math.round(x), y: Math.round(y), right: Math.round(right), bottom: Math.round(bottom) }]
        }),
      ),
    )
  type Box = { x: number; y: number; right: number; bottom: number }
  const gap = (a: Box, b: Box) => Math.max(b.x - a.right, a.x - b.right, b.y - a.bottom, a.y - b.bottom)
  // How wide a line's label is drawn: side by side, two boxes keep that much room for it.
  const labelWidth = async (label?: string) => (label ? ((await editor.relationship(label).getByText(label, { exact: true }).boundingBox())?.width ?? 0) : 0)
  // Per person: whether it stands next to a box it uses, no further from it than a card is
  // high (the gap of two connected boxes, or a label above the other) or than the label of
  // their line is wide with its padding (a label between them side by side).
  const nearest = async () => {
    const boxes = await where()
    const said: Record<string, string> = {}
    for (const [person, used] of Object.entries(uses)) {
      const card = boxes[person]!
      const rooms = await Promise.all(used.map(async ({ box, label }) => ({ gap: gap(card, boxes[box]!), room: Math.max(card.bottom - card.y, 1.25 * (await labelWidth(label))) })))
      said[person] = rooms.some(({ gap, room }) => gap <= room) ? 'next to it' : `${Math.round(Math.min(...rooms.map((r) => r.gap)))} px away`
    }
    return said
  }
  const was = await where()

  await editor.arrange()
  // All 22 boxes, the people too, take the engine some 2.5 s in WebAssembly alone.
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })
  await expect.poll(nearest).toEqual(Object.fromEntries(Object.keys(uses).map((person) => [person, 'next to it'])))

  // One change: undo puts every card back.
  await editor.undo()
  await expect.poll(where).toEqual(was)
  expect(consoleErrors).toEqual([])
})
