import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J97 A flow drawn as a sequence diagram: docs/journeys.md#j97-a-flow-drawn-as-a-sequence-diagram
test('J97 A flow is drawn as a sequence diagram: participants, lifelines, numbered messages, replies dashed', async ({ page, editor, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'A flow built by hand step by step, then drawn as a sequence: near 30 seconds in WebKit on a CI runner.')
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App', { technology: 'Vue' })
  await editor.addElement('Container', 'API', { technology: 'Go' })
  await editor.connect('Web App', 'API', 'Calls', 'JSON/HTTPS')
  await editor.connect('Customer', 'Web App', 'Uses')

  await editor.newFlow('Checkout')
  await editor.addFlowStep('Uses', 'Submits the cart', { technology: 'HTTPS' })
  await editor.addFlowStep('Calls', 'Places the order', { technology: 'JSON' })
  await editor.addFlowStep('Calls', 'Returns the order id', { reply: true })
  await editor.addFlowStep('Uses', 'Shows the confirmation', { reply: true })
  // Collaboration first: one line per pair of cards and way round.
  const style = page.getByRole('radiogroup', { name: 'Flow style' })
  await expect(style.getByRole('radio', { name: 'Collaboration' })).toBeChecked()
  await expect(editor.relationship('1. Submits the cart [HTTPS]')).toBeVisible()

  // Sequence: the cards as they look, side by side at the top, in the order they take part.
  await style.getByRole('radio', { name: 'Sequence' }).click()
  await expect(style.getByRole('radio', { name: 'Sequence' })).toBeChecked()
  const messages = editor.canvas.getByTestId('sequence-message')
  await expect(messages).toHaveCount(4)
  await expect(editor.relationships).toHaveCount(0)
  const customer = await box(editor.element('Customer'))
  const webApp = await box(editor.element('Web App'))
  const api = await box(editor.element('API'))
  expect(Math.abs(customer.y - webApp.y)).toBeLessThan(2)
  expect(Math.abs(webApp.y - api.y)).toBeLessThan(2)
  expect(customer.x).toBeLessThan(webApp.x)
  expect(webApp.x).toBeLessThan(api.x)
  await expect(editor.element('API').getByTestId('card-type')).toHaveText('Container: Go')

  // A lifeline under each, the steps top to bottom, horizontal, numbered, replies dashed.
  await expect(editor.canvas.getByTestId('lifeline')).toHaveCount(3)
  await expect(messages).toHaveText(['1. Submits the cart [HTTPS]', '2. Places the order [JSON]', '3. Returns the order id', '4. Shows the confirmation'])
  const lines = await Promise.all([0, 1, 2, 3].map((i) => box(messages.nth(i).getByTestId('sequence-line'))))
  for (let i = 1; i < lines.length; i++) expect(lines[i]!.y).toBeGreaterThan(lines[i - 1]!.y)
  for (const line of lines) expect(line.height).toBeLessThan(14)
  // Step 1 runs from Customer's lifeline to Web App's, step 3 back from API to Web App.
  expect(lines[0]!.x).toBeGreaterThan(customer.x)
  expect(lines[0]!.x + lines[0]!.width).toBeLessThan(webApp.x + webApp.width)
  await expect(messages.nth(2)).toHaveAttribute('data-reply', 'true')
  await expect(messages.nth(2)).toHaveAttribute('data-direction', 'left')
  await expect(messages.nth(0)).not.toHaveAttribute('data-reply', 'true')
  await expect(messages.nth(0)).toHaveAttribute('data-direction', 'right')

  // The flow's box is a boundary around its parts that take part, not around Customer.
  await expect(editor.boundaryName).toContainText('Online Shop')
  expect(await editor.insideBoundary('Web App')).toBe(true)
  expect(await editor.insideBoundary('API')).toBe(true)
  expect(await editor.insideBoundary('Customer')).toBe(false)
  // The key fits the style.
  await expect(editor.key).toContainText('Step, numbered in order')
  await expect(editor.key).toContainText('Reply')
  await expect(editor.key).toContainText('Lifeline')

  // Playing marks the step in this style too.
  await page.getByRole('button', { name: 'Play flow' }).click()
  await expect(messages.nth(0)).toHaveAttribute('data-current', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(messages.nth(1)).toHaveAttribute('data-current', 'true')
  await expect(messages.nth(0)).not.toHaveAttribute('data-current', 'true')
  await page.keyboard.press('Escape')

  // Editing the steps changes the drawing at once.
  await page.getByRole('button', { name: 'Edit step 2' }).click()
  const editing = page.getByRole('form', { name: 'Edit step 2' })
  await editing.getByRole('textbox', { name: 'Step text' }).fill('Places the order with its items')
  await editing.getByRole('button', { name: 'Save step' }).click()
  await expect(messages.nth(1)).toHaveText('2. Places the order with its items [JSON]')
  await page.getByRole('button', { name: 'Move step 4 up' }).click()
  await expect(messages.nth(2)).toHaveText('3. Shows the confirmation')

  // The style is kept and the history says so; Fit shows every message whole.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Drew the flow "Checkout" as a sequence diagram' })).toHaveCount(1)
  await editor.openHistory()
  await page.reload()
  await expect(page.getByRole('radiogroup', { name: 'Flow style' }).getByRole('radio', { name: 'Sequence' })).toBeChecked()
  await expect(messages).toHaveCount(4)
  await editor.fitToScreen()
  const canvas = await box(editor.canvas)
  for (let i = 0; i < 4; i++) {
    const label = await box(messages.nth(i).getByTestId('sequence-label'))
    expect(label.y + label.height).toBeLessThanOrEqual(canvas.y + canvas.height)
    expect(label.x).toBeGreaterThanOrEqual(canvas.x)
  }

  // The pictures draw the style shown; the text formats write the sequence as before.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('data-lifeline')
  expect(svg).toContain('1. Submits the cart [HTTPS]')
  expect(svg).toContain('Lifeline')
  expect(svg).toContain('Online Shop')
  const png = await editor.exportAs('PNG')
  expect(png.suggestedFilename()).toBe('online-shop-checkout.png')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('sequenceDiagram')
  expect(mermaid).toContain('API-->>WebApp: 4. Returns the order id')

  // Back to collaboration, and undo; locked, the style can't be changed.
  await page.getByRole('radio', { name: 'Collaboration' }).click()
  await expect(editor.relationship('1. Submits the cart [HTTPS]')).toBeVisible()
  await expect(messages).toHaveCount(0)
  await editor.undo()
  await expect(messages).toHaveCount(4)
  await editor.lockButton.click()
  await expect(page.getByRole('radio', { name: 'Collaboration' })).toBeDisabled()
  expect(consoleErrors).toEqual([])
})

test('J97 A flow of the Overview as a sequence has no boundary', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.newFlow('Place an order')
  await editor.addFlowStep('Places orders in', 'Submits the cart')
  await page.getByRole('radio', { name: 'Sequence' }).click()
  await expect(editor.canvas.getByTestId('sequence-message')).toHaveText(['1. Submits the cart'])
  await expect(editor.canvas.getByTestId('boundary')).toHaveCount(0)
  await expect(editor.canvas.getByTestId('lifeline')).toHaveCount(2)
  // A step added in this style shows at once.
  await editor.addFlowStep('Places orders in', 'Confirms the order', { reply: true })
  await expect(editor.canvas.getByTestId('sequence-message')).toHaveText(['1. Submits the cart', '2. Confirms the order'])
  expect(consoleErrors).toEqual([])
})

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error('Not visible')
  return found
}
