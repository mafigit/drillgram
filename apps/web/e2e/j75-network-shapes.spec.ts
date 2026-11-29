import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J75 Draw a network: docs/journeys.md#j75-draw-a-network

const NETWORK = [
  'Router',
  'Switch',
  'Layer 3 switch',
  'Firewall',
  'Server',
  'Load balancer',
  'Network storage',
  'Wi-Fi access point',
  'Antenna',
  'Workstation',
  'Laptop',
  'Mobile device',
  'Printer',
  'Internet',
]

test('J75 The Network library draws routers, switches and firewalls as shapes', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The library offers the shapes of a network drawing.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('tab', { name: 'Network' }).click()
  const offered = await page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(offered).toEqual(NETWORK.map((name) => `Add ${name}`))
  await page.keyboard.press('Escape')

  const perimeter = await editor.addShape('Network', 'Firewall', 'Perimeter')
  const router = await editor.addShape('Network', 'Router', 'Edge router')
  const core = await editor.addShape('Network', 'Switch', 'Core switch')
  await expect(perimeter.getByTestId('card-shape')).toHaveAttribute('data-shape', 'firewall')
  await expect(router.getByTestId('card-shape')).toHaveAttribute('data-shape', 'router')
  await expect(core.getByTestId('card-shape')).toHaveAttribute('data-shape', 'switch')

  // Found by what it is for.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('wifi')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Wi-Fi access point' }).click()
  await page.getByRole('form', { name: 'New box' }).getByRole('textbox', { name: 'Title' }).fill('Office AP')
  await page.keyboard.press('Enter')
  await expect(editor.element('Office AP').getByTestId('card-shape')).toHaveAttribute('data-shape', 'accessPoint')

  // The sign on top of a shape (the router's arrows, the firewall's bricks) stays clear of its name.
  for (const name of ['Edge router', 'Perimeter', 'Core switch']) {
    const look = await editor.element(name).evaluate((node) => {
      const box = node.querySelector('.object-card')!.getBoundingClientRect()
      const drawn = node.querySelector('[data-testid="card-shape"]')!.getBoundingClientRect()
      const title = node.querySelector('[data-card-name]')!.getBoundingClientRect()
      return { fits: Math.abs(drawn.width - box.width) <= 2 && Math.abs(drawn.height - box.height) <= 2, lines: node.querySelectorAll('[data-testid="card-shape"] path').length, clear: title.top - box.top }
    })
    expect(look.fits, name).toBe(true)
    expect(look.lines, name).toBeGreaterThan(2)
    expect(look.clear, name).toBeGreaterThan(28)
  }

  // A network shape connects like any other: the connector ends on its outline.
  await editor.connect('Perimeter', 'Edge router', 'Lets in')
  await editor.connect('Edge router', 'Core switch', 'Routes to')
  await expect.poll(() => editor.gapToOutline(editor.relationship('Routes to'), 'end', 'Core switch')).toBeLessThan(2)

  // The form has them as a group of their own; the shape changes and is kept.
  await editor.openEditForm('Core switch')
  const form = page.getByRole('form', { name: 'Edit box' })
  const shape = form.getByRole('combobox', { name: 'Shape' })
  await expect(shape.locator('optgroup')).toHaveCount(3)
  await expect(shape.locator('optgroup[label="Network"] option')).toHaveCount(13)
  await shape.selectOption({ label: 'Layer 3 switch' })
  await form.getByRole('button', { name: 'Save' }).click()
  await page.reload()
  await expect(editor.element('Core switch').getByTestId('card-shape')).toHaveAttribute('data-shape', 'layer3Switch')
  await expect(editor.element('Perimeter').getByTestId('card-shape')).toHaveAttribute('data-shape', 'firewall')

  // The export draws the outlines: more than one path per shape, none of them a plain rectangle.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const drawn = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    return doc.querySelectorAll('path').length
  }, svg)
  expect(drawn).toBeGreaterThan(12)
  expect(consoleErrors).toEqual([])
})
