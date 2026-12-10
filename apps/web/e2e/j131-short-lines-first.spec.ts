import { test, expect } from './fixtures.ts'

// A short hierarchy over a hub with six leaves: TALA lays it out in levels, the leaves in one row.
const HUB = `C4Context
  System(web, "Web App")
  System(signin, "Sign In")
  System(catalog, "Catalog")
  System(orders, "Orders")
  System(pay, "Payments")
  System(bill, "Invoices")
  System(ship, "Shipping")
  System(stock, "Stock")
  System(mail, "Mail")
  System(stats, "Reports")
  Rel(web, signin, "Uses")
  Rel(web, catalog, "Uses")
  Rel(signin, orders, "Uses")
  Rel(catalog, orders, "Uses")
  Rel(orders, pay, "Uses")
  Rel(orders, bill, "Uses")
  Rel(orders, ship, "Uses")
  Rel(orders, stock, "Uses")
  Rel(orders, mail, "Uses")
  Rel(orders, stats, "Uses")
`

// J131 Arrange can put short lines first: docs/journeys.md#j131-arrange-can-put-short-lines-first
test('J131 With "Short lines first" ticked, Arrange draws shorter lines, and the tick stays', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid(HUB)
  await expect(editor.element('Reports')).toBeVisible()
  const connectors = editor.canvas.getByTestId('relationship')
  await expect(connectors).toHaveCount(10)

  // All lines together, in px of the diagram: a path's points from bend to bend (a round bend's
  // corner is its control point).
  const length = () =>
    connectors.evaluateAll((all) =>
      all
        .map((connector) => {
          const numbers = (connector.querySelector('path.vue-flow__edge-path')?.getAttribute('d')?.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number)
          let sum = 0
          for (let i = 2; i + 1 < numbers.length; i += 2) sum += Math.abs(numbers[i]! - numbers[i - 2]!) + Math.abs(numbers[i + 1]! - numbers[i - 1]!)
          return sum
        })
        .reduce((a, b) => a + b, 0),
    )
  const settled = async () => {
    await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
    let last = await length()
    await expect
      .poll(async () => {
        const now = await length()
        const same = now === last
        last = now
        return same
      })
      .toBe(true)
    return last
  }

  await editor.arrange()
  const grouped = await settled()

  await editor.toggleShortLines()
  await editor.arrange()
  await expect.poll(length).toBeLessThan(0.8 * grouped)
  const short = await settled()
  expect(short).toBeLessThan(0.8 * grouped)

  // No two cards closer than 20 px.
  const boxes = await editor.cards.evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().toJSON() as DOMRect))
  // A system that keeps its size is 220 wide: that tells how large the diagram is shown.
  const scale = (await editor.element('Reports').boundingBox())!.width / 220
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))
      expect(apart / scale).toBeGreaterThanOrEqual(19)
    }
  }

  await page.reload()
  await expect(editor.element('Reports')).toBeVisible()
  await editor.expectShortLines(true)
  expect(consoleErrors).toEqual([])
})
