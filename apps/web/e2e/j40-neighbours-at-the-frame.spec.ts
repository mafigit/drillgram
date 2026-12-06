import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// J40 What an object is connected to stands at its frame:
// docs/journeys.md#j40-what-an-object-is-connected-to-stands-at-its-frame
test('J40 Inside an object, its own connections run to its frame', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Customer', 'Online Shop', 'Buys from')
  await editor.connect('Online Shop', 'Payments', 'Charges through')

  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  const web = await editor.addElement('Container', 'Web App')

  // Who the system is connected to is here too, outside its frame.
  const customer = editor.element('Customer')
  const payments = editor.element('Payments')
  await expect(customer).toBeVisible()
  await expect(payments).toBeVisible()
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(customer))).toBe(false)
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(payments))).toBe(false)
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(web))).toBe(true)

  // Their connections are the system's own: they run to the frame, with their labels.
  await expect(editor.boundaryRelationships).toHaveText(['Buys from', 'Charges through'])
  await expect(editor.boundaryRelationships.first()).toHaveAccessibleName('Customer to Online Shop: Buys from')
  await expect(editor.boundaryRelationships.last()).toHaveAccessibleName('Online Shop to Payments: Charges through')

  // Not done yet, nothing wrong: dashed ink with an open arrowhead, the label in ink; red is for
  // errors. The key draws it so, as the canvas does.
  const looks = await editor.page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'))
    const colour = (value: string) => ((probe.style.color = value), getComputedStyle(probe).color)
    const [ink, red] = [colour('var(--foreground)'), colour('var(--destructive)')]
    probe.remove()
    const all = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)]
    const head = document.querySelector('#boundary-arrow path')
    return {
      ink,
      red,
      lines: all('boundary-connector').map((el) => ({ stroke: getComputedStyle(el).stroke, dashed: getComputedStyle(el).strokeDasharray !== 'none' })),
      labels: all('boundary-relationship').map((el) => getComputedStyle(el).color),
      head: head && { fill: getComputedStyle(head).fill, stroke: getComputedStyle(head).stroke },
    }
  })
  expect(looks.lines).toEqual([
    { stroke: looks.ink, dashed: true },
    { stroke: looks.ink, dashed: true },
  ])
  expect(looks.labels).toEqual([looks.ink, looks.ink])
  expect(looks.head).toEqual({ fill: 'none', stroke: looks.ink })
  const words = 'Relationship of the box, not yet of a part'
  await expect(editor.key).toContainText(words)
  await expect(editor.keyEntry(words).getByTestId('key-sign')).toHaveCSS('color', looks.ink)
  expect(looks.ink).not.toBe(looks.red)

  // Said for a card inside, a connection no longer runs to the frame as well.
  // Opened again, the diagram shows all of it, the neighbours above the frame too.
  await editor.backTo('Overview')
  await editor.drillDown('Online Shop')
  // By their boxes: the fit leaves room around the diagram, so the zoom is no whole number, and
  // there the browser's own measure of "in the viewport" is a hair under 1 for a card that is.
  await expect.poll(() => editor.outOfSight([customer, payments, editor.boundary], {})).toEqual([])
  await editor.connect('Customer', 'Web App', 'Shops in')
  await expect(editor.relationship('Shops in')).toHaveCount(1)
  await expect(editor.boundaryRelationships).toHaveText(['Charges through'])

  // With the last one said for a part, no line runs to the frame and the key drops it.
  await editor.connect('Web App', 'Payments', 'Pays with')
  await expect(editor.boundaryRelationships).toHaveCount(0)
  await expect(editor.key).not.toContainText(words)
  expect(consoleErrors).toEqual([])
})
