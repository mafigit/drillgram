import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J13 Tell a flow: docs/journeys.md#j13-tell-a-flow
test('J13 Tell a flow as numbered steps along the model, play it and export it as a sequence diagram', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')

  // A flow is a view of its own, beside the views of the Overview, with nothing on it yet.
  await editor.newFlow('Place an order')
  await expect(editor.views).toHaveText(['Structure', 'Place an order'])
  await expect(editor.views.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(editor.title).toHaveText('Overview: Place an order')
  await expect(editor.cards).toHaveCount(0)

  // Steps go along the connection, one back as a reply; their ends come onto the flow.
  await editor.addFlowStep('Places orders in', 'Submits the cart', { technology: 'HTTPS' })
  await editor.addFlowStep('Places orders in', 'Confirms the order', { reply: true })
  await editor.addFlowStep('Places orders in', 'Pays')
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart \[HTTPS\]/, /^2\.\s*Confirms the order/, /^3\.\s*Pays/])
  // Only the steps are drawn, numbered: one line each way, never the connection itself.
  await expect(editor.relationships).toHaveCount(2)
  await expect(editor.relationship('1. Submits the cart [HTTPS] / 3. Pays')).toBeVisible()
  await expect(editor.relationship('2. Confirms the order')).toBeVisible()
  await expect(editor.relationship('Places orders in')).toHaveCount(0)
  await expect(editor.key).toContainText('Step, numbered in order')

  // A connection drawn on the flow picks the connection for the next step, here the reply.
  await editor.connect('Online Shop', 'Customer')
  const adding = page.getByRole('form', { name: 'Add step' })
  await expect(adding.getByRole('combobox', { name: 'Along' })).toHaveText('Customer to Online Shop: Places orders in')
  await expect(adding.getByRole('checkbox', { name: 'Reply' })).toBeChecked()
  await expect(adding.getByRole('textbox', { name: 'Step text' })).toBeFocused()

  // Change the text, the order, delete a step and undo.
  await page.getByRole('button', { name: 'Edit step 3' }).click()
  const editing = page.getByRole('form', { name: 'Edit step 3' })
  await editing.getByRole('textbox', { name: 'Step text' }).fill('Pays by card')
  await editing.getByRole('button', { name: 'Save step' }).click()
  await page.getByRole('button', { name: 'Move step 3 up' }).click()
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart/, /^2\.\s*Pays by card/, /^3\.\s*Confirms the order/])
  await expect(editor.relationship('1. Submits the cart [HTTPS] / 2. Pays by card')).toBeVisible()
  await expect(editor.relationship('3. Confirms the order')).toBeVisible()
  await page.getByRole('button', { name: 'Delete step 2' }).click()
  await expect(editor.flowSteps).toHaveCount(2)
  await editor.undo()
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart/, /^2\.\s*Pays by card/, /^3\.\s*Confirms the order/])

  // Play it: step by step, the line of the step is the one in focus, by button and by key.
  await page.getByRole('button', { name: 'Play flow' }).click()
  const now = page.getByRole('status', { name: 'Flow step' })
  await expect(now).toContainText('Step 1 of 3')
  await expect(now).toContainText('Submits the cart')
  await expect(editor.flowSteps.nth(0)).toHaveAttribute('aria-current', 'step')
  await expect(editor.relationship('1. Submits the cart')).toHaveAttribute('data-current', 'true')
  await expect(editor.relationship('3. Confirms the order')).not.toHaveAttribute('data-current', 'true')
  await page.getByRole('button', { name: 'Next step' }).click()
  await page.keyboard.press('ArrowRight')
  await expect(now).toContainText('Step 3 of 3')
  await expect(now).toContainText('Confirms the order')
  await expect(editor.relationship('3. Confirms the order')).toHaveAttribute('data-current', 'true')
  await page.keyboard.press('ArrowLeft')
  await expect(now).toContainText('Step 2 of 3')
  await page.keyboard.press('Escape')
  await expect(now).toHaveCount(0)

  // The history says what was done, and the flow is kept.
  await editor.openHistory()
  await expect(editor.changes).toContainText(['Added the flow "Place an order"', 'Added step 1 "Submits the cart" to the flow "Place an order"'])
  await editor.openHistory()
  await page.reload()
  await expect(editor.views).toHaveText(['Structure', 'Place an order'])
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart/, /^2\.\s*Pays by card/, /^3\.\s*Confirms the order/])

  // The export writes the flow as it is drawn, and as a sequence diagram.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Overview: Place an order')
  expect(svg).toContain('1. Submits the cart [HTTPS] / 2. Pays by card')
  expect(svg).toContain('Step, numbered in order')
  expect(svg).not.toContain('Places orders in')
  const mermaid = await editor.exportAs('Mermaid')
  expect(mermaid.suggestedFilename()).toBe('overview-place-an-order.mmd')
  const text = await readFile(await mermaid.path(), 'utf8')
  expect(text).toContain('sequenceDiagram')
  expect(text).toContain('Customer->>OnlineShop: 1. Submits the cart [HTTPS]')
  expect(text).toContain('OnlineShop-->>Customer: 3. Confirms the order')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('shape: sequence_diagram')
  expect(d2).toContain('"Customer" -> "OnlineShop": "2. Pays by card"')

  // The steps say nothing on the diagrams of the model: the connection keeps its own label.
  await editor.views.nth(0).click()
  await expect(editor.relationship('Places orders in')).toBeVisible()
  await expect(editor.canvas).not.toContainText('Submits the cart')
  await editor.drillDown('Online Shop')
  await expect(editor.canvas).not.toContainText('Submits the cart')
  await editor.backTo('Overview')

  // A deleted connection takes its steps along, and the history says so; undo brings them back.
  await editor.deleteRelationship('Places orders in')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Deleted the connection "Customer" to "Online Shop", and 3 steps of the flow "Place an order"/)
  await editor.openHistory()
  await editor.views.nth(1).click()
  await expect(editor.flowSteps).toHaveCount(0)
  await editor.undo()
  await expect(editor.flowSteps).toHaveCount(3)
  expect(consoleErrors).toEqual([])
})

test('J13 After Arrange and a fit, the cards and the labels of a flow stand beside its steps, not under them', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.addElement('Software System', 'Warehouse')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.connect('Online Shop', 'Payments', 'Charges through')
  await editor.connect('Online Shop', 'Warehouse', 'Ships with')
  await editor.newFlow('Place an order')
  await editor.addFlowStep('Places orders in', 'Submits the cart with every item in it', { technology: 'HTTPS' })
  await editor.addFlowStep('Charges through', 'Charges the card for the whole order and its shipping', { technology: 'JSON/HTTPS' })
  await editor.addFlowStep('Ships with', 'Books a parcel for every paid order', { technology: 'JSON/HTTPS' })
  await editor.addFlowStep('Charges through', 'Confirms the payment with its reference', { reply: true })

  const busy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  await editor.arrange()
  await expect.poll(busy).toEqual(['true', 'false'])
  await editor.fitToScreen()
  const over = {
    steps: page.getByRole('complementary', { name: 'Flow' }),
    toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
    title: editor.title,
  }
  const labels = async () => {
    const found = []
    for (const line of await editor.relationships.all()) {
      const said = ((await line.getAttribute('aria-label')) ?? '').split(': ').slice(1).join(': ')
      found.push(line.getByText(said, { exact: true }))
    }
    return found
  }
  await expect.poll(async () => editor.outOfSight([...(await editor.cards.all()), ...(await labels())], over)).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J13 A step is offered along the connections of the box\'s diagrams, found by a word', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.connect('Online Shop', 'Payments', 'Charges through')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')
  await editor.connect('Web App', 'API', 'Calls')
  await editor.backTo('Overview')
  await editor.newFlow('Place an order')

  // Only what the Overview draws, not the connection deep inside the shop, until a word asks.
  const adding = page.getByRole('form', { name: 'Add step' })
  const along = adding.getByRole('combobox', { name: 'Along' })
  await expect(along).toHaveText('Customer to Online Shop: Places orders in')
  await along.click()
  const connections = page.getByRole('listbox', { name: 'Connections' }).getByRole('option')
  await expect(connections).toHaveText(['Customer to Online Shop: Places orders in', 'Online Shop to Payments: Charges through'])
  await page.getByRole('textbox', { name: 'Find a connection' }).fill('charg')
  await expect(connections).toHaveText(['Online Shop to Payments: Charges through'])
  await page.keyboard.press('Enter')
  await expect(along).toHaveText('Online Shop to Payments: Charges through')
  await expect(adding.getByRole('textbox', { name: 'Step text' })).toBeFocused()
  await page.keyboard.type('Charges the card')
  await page.keyboard.press('Enter')
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Charges the card/])

  // A word finds the rest of the model too, apart: picked, its ends come onto the flow.
  await along.click()
  await expect(connections).toHaveCount(2)
  await expect(page.getByRole('group', { name: 'Elsewhere in the model' })).toBeHidden()
  await page.getByRole('textbox', { name: 'Find a connection' }).fill('calls')
  await expect(connections).toHaveText(['Web App to API: Calls'])
  await expect(page.getByRole('group', { name: 'Elsewhere in the model' }).getByRole('option')).toHaveText(['Web App to API: Calls'])
  await page.keyboard.press('Enter')
  await expect(along).toHaveText('Web App to API: Calls')
  await page.keyboard.type('Asks for the cart')
  await page.keyboard.press('Enter')
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Charges the card/, /^2\.\s*Asks for the cart/])
  await expect(editor.element('Web App')).toBeVisible()
  await along.click()
  await expect(connections).toHaveText([
    'Customer to Online Shop: Places orders in',
    'Online Shop to Payments: Charges through',
    'Web App to API: Calls',
  ])
  expect(consoleErrors).toEqual([])
})

test('J13 Deleting a step takes the card only it brought off the flow; undo brings both back', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.connect('Online Shop', 'Payments', 'Charges through')
  await editor.newFlow('Place an order')
  await editor.addFlowStep('Places orders in', 'Submits the cart')
  await editor.addFlowStep('Charges through', 'Charges the card')
  await expect(editor.element('Payments')).toBeVisible()

  // Step 2 alone brought "Payments": it goes with it. "Online Shop" stays, step 1 goes through it.
  await page.getByRole('button', { name: 'Delete step 2' }).click()
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart/])
  await expect(editor.element('Payments')).toHaveCount(0)
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Customer')).toBeVisible()
  await editor.openHistory()
  await expect(editor.changes.last()).toContainText('Deleted step 2 "Charges the card" of the flow "Place an order", and its card "Payments"')
  await editor.openHistory()
  await editor.undo()
  await expect(editor.flowSteps).toHaveText([/^1\.\s*Submits the cart/, /^2\.\s*Charges the card/])
  await expect(editor.element('Payments')).toBeVisible()
  // The box itself is never touched: it is still on the Overview.
  await editor.views.nth(0).click()
  await expect(editor.element('Payments')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
