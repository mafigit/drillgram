import { readFile } from 'node:fs/promises'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'

// J107 A UML sequence diagram: docs/journeys.md#j107-a-uml-sequence-diagram

/** Three lifelines, a call and its reply in an `alt` of two guarded operands, a create message. */
async function checkout(editor: DiagramEditor): Promise<void> {
  await editor.open()
  await editor.newSequenceDiagram('Checkout')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Container', 'Order')
  await editor.addMessage('Customer', 'Shop', 'Synchronous call', 'placeOrder()')
  await editor.addMessage('Shop', 'Order', 'Create', 'new')
  await editor.addMessage('Shop', 'Customer', 'Reply', 'confirmed')
  await editor.addMessage('Shop', 'Customer', 'Reply', 'refused')
  await editor.addFragment('alt', [
    { guard: 'paid', messages: ['3. confirmed'] },
    { guard: 'else', messages: ['4. refused'] },
  ])
}

test('J107 A sequence diagram: lifelines, a call and its reply, an alt of two operands, a create message; kept, and read back from Mermaid', async ({ page, editor, consoleErrors }) => {
  await checkout(editor)

  // The view is a sequence diagram: its tab says so, its notation is UML's.
  await expect(page.getByRole('tab', { name: 'Checkout' })).toHaveAttribute('data-interaction', 'true')
  const messages = editor.interactionMessages
  await expect(messages).toHaveCount(4)
  await expect(editor.lifelines).toHaveCount(3)
  await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])

  // The lifelines' heads side by side in the order they came, the messages top to bottom.
  const customer = await box(editor.element('Customer'))
  const shop = await box(editor.element('Shop'))
  const order = await box(editor.element('Order'))
  expect(Math.abs(customer.y - shop.y)).toBeLessThan(2)
  expect(customer.x).toBeLessThan(shop.x)
  expect(shop.x).toBeLessThan(order.x)
  const arrows = await Promise.all([0, 1, 2, 3].map((i) => editor.messageLineOf(messages.nth(i)).then(box)))
  for (let i = 1; i < arrows.length; i++) expect(arrows[i]!.y).toBeGreaterThan(arrows[i - 1]!.y)

  // Each kind as UML draws it: a call with a filled head, a reply dashed, a create dashed to the
  // created head, which stands lower, at its message.
  await expect(messages.nth(0)).toHaveAttribute('data-kind', 'sync')
  await expect(messages.nth(1)).toHaveAttribute('data-kind', 'create')
  await expect(messages.nth(2)).toHaveAttribute('data-kind', 'reply')
  await expect(messages.nth(2)).toHaveAttribute('data-direction', 'left')
  expect(order.y).toBeGreaterThan(shop.y + shop.height / 2)
  expect(Math.abs(order.y + order.height / 2 - (arrows[1]!.y + arrows[1]!.height / 2))).toBeLessThan(6)
  // The call activates Shop until its reply: derived, not drawn by hand.
  await expect(editor.activations).toHaveCount(1)

  // The alt: a frame with its operator, a guard per operand, around the two replies.
  const alt = editor.canvas.getByTestId('interaction-fragment')
  await expect(alt).toHaveCount(1)
  await expect(alt.getByRole('button')).toHaveText('alt')
  await expect(await editor.guardsOf(alt)).toHaveText(['[paid]', '[else]'])
  const frame = await box(alt)
  expect(frame.y).toBeLessThan(arrows[2]!.y)
  expect(frame.y + frame.height).toBeGreaterThan(arrows[3]!.y + arrows[3]!.height)
  expect(frame.y).toBeGreaterThan(arrows[1]!.y)

  // The list beside the canvas says them in order, with the operand they are in.
  await expect(editor.messageList).toHaveText([/1\. placeOrder\(\)/, /2\. new/, /3\. confirmed.*alt \[paid\]/, /4\. refused.*alt \[else\]/])

  // The key explains what is drawn.
  for (const words of ['Lifeline', 'Synchronous message', 'Reply', 'Create message', 'Activation', 'Combined fragment']) {
    await expect(editor.key).toContainText(words)
  }

  // Drag a lifeline: the heads change their order, the messages go along. Half way past Shop,
  // however far the canvas is zoomed (on a tablet out, beside the list of messages).
  const apart = (await box(editor.element('Shop'))).x - (await box(editor.element('Customer'))).x
  await editor.move('Customer', { x: apart * 1.5, y: 0 })
  await expect.poll(async () => (await box(editor.element('Customer'))).x).toBeGreaterThan((await box(editor.element('Shop'))).x)
  expect((await box(editor.element('Customer'))).x).toBeLessThan((await box(editor.element('Order'))).x)
  await editor.undo()
  await expect.poll(async () => (await box(editor.element('Customer'))).x).toBeLessThan((await box(editor.element('Shop'))).x)

  // Drag a message to another row: it takes that place, and the numbers follow.
  await editor.dragMessage('placeOrder()', 'new')
  await expect(messages).toHaveText(['new', 'placeOrder()', 'confirmed', 'refused'])
  await expect(editor.messageList.first()).toContainText('1. new')
  await editor.undo()
  await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])

  // Select a message on the canvas and delete it; undo brings it back.
  await messages.filter({ hasText: 'refused' }).click()
  await expect(messages.filter({ hasText: 'refused' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Delete')
  await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed'])
  await editor.undo()
  await expect(messages).toHaveCount(4)

  // One thing is selected at a time: a card pressed lets the message go, and Delete is the card's; so does the empty canvas.
  const refused = messages.filter({ hasText: 'refused' })
  await refused.click()
  await expect(refused).toHaveAttribute('aria-pressed', 'true')
  await editor.element('Order').click()
  await expect(refused).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Delete')
  await expect(editor.element('Order')).toHaveCount(0)
  await editor.undo()
  await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])
  await refused.click()
  await editor.clickCanvas()
  await expect(refused).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Delete')
  await expect(messages).toHaveCount(4)

  // Change a message in the list: its kind and text.
  await page.getByRole('button', { name: 'Edit message 2' }).click()
  const editing = page.getByRole('form', { name: 'Edit message 2' })
  await editing.getByRole('textbox', { name: 'Message text' }).fill('new(customer)')
  await editing.getByRole('button', { name: 'Save message' }).click()
  await expect(messages.nth(1)).toHaveText('new(customer)')

  // The history says it; all of it is there after a reload.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Added the alt fragment to the sequence diagram "Checkout"' })).toHaveCount(1)
  await editor.openHistory()
  await page.reload()
  await expect(messages).toHaveText(['placeOrder()', 'new(customer)', 'confirmed', 'refused'])
  await expect(await editor.guardsOf(editor.canvas.getByTestId('interaction-fragment'))).toHaveText(['[paid]', '[else]'])

  // The pictures draw it as the canvas does.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('data-lifeline')
  expect(svg).toContain('data-fragment')
  expect(svg).toContain('[paid]')
  expect(svg).toContain('placeOrder()')
  // D2's sequence diagram and PlantUML's, written.
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('shape: sequence_diagram')
  expect(d2).toContain('"[paid]"')
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml).toContain('@startuml')
  expect(plantuml).toContain('alt paid')
  expect(plantuml).toContain('create Order')

  // Mermaid: written, and read back into a new sequence diagram as it was.
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('sequenceDiagram')
  expect(mermaid).toContain('Customer->>Shop: placeOrder()')
  expect(mermaid).toContain('create participant Order')
  expect(mermaid).toContain('alt paid')
  expect(mermaid).toContain('else else')
  await editor.newSequenceDiagram('Checkout again')
  await editor.importMermaid(mermaid)
  await expect(messages).toHaveText(['placeOrder()', 'new(customer)', 'confirmed', 'refused'])
  await expect(editor.lifelines).toHaveCount(3)
  await expect(messages.nth(1)).toHaveAttribute('data-kind', 'create')
  await expect(await editor.guardsOf(editor.canvas.getByTestId('interaction-fragment'))).toHaveText(['[paid]', '[else]'])
  // The participants are the boxes of the model, not new ones.
  await expect(editor.cards).toHaveCount(3)
  expect(consoleErrors).toEqual([])
})

test('J107 Another tool\'s sequence diagram imported on any view is a sequence diagram of its own', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  // On the Overview, no sequence diagram open: Mermaid's sequence diagram, with its title.
  await editor.importMermaid(['sequenceDiagram', '  title Sign in', '  Customer->>Auth: login()', '  Auth-->>Customer: token'].join('\n'))
  const tab = page.getByRole('tab', { name: 'Sign in', exact: true })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  await expect(editor.interactionMessages).toHaveText(['login()', 'token'])
  await expect(editor.interactionMessages.nth(1)).toHaveAttribute('data-kind', 'reply')
  await expect(editor.lifelines).toHaveCount(2)
  // "Customer" is the box there was, "Auth" a new one.
  await expect(editor.cards).toHaveCount(2)

  // From a communication diagram too: a sequence diagram beside it; the one it draws stays as it was.
  await editor.newCommunicationDiagram('Sign in links')
  await editor.importMermaid(['sequenceDiagram', '  Customer->>Auth: logout()'].join('\n'))
  await expect(page.getByRole('tab', { name: 'Sequence diagram', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['logout()'])
  await tab.click()
  await expect(editor.interactionMessages).toHaveText(['login()', 'token'])

  // Kept, each import one change.
  await page.reload()
  await expect(editor.interactionMessages).toHaveText(['login()', 'token'])
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Imported the sequence diagram' })).toHaveText([/"Sign in"/, /"Sequence diagram"/])
  expect(consoleErrors).toEqual([])
})

test('J107 A message is dragged and a lifeline reordered with a finger', async ({ editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'Touch runs on the tablet project only')
  await checkout(editor)
  const messages = editor.interactionMessages
  await editor.fingerDragTo(editor.messageLabelOf(messages.filter({ hasText: 'placeOrder()' })), editor.messageLabelOf(messages.filter({ hasText: 'new' })))
  await expect(messages).toHaveText(['new', 'placeOrder()', 'confirmed', 'refused'])
  await editor.fingerDrag('Customer', { x: 450, y: 0 })
  await expect.poll(async () => (await box(editor.element('Customer'))).x).toBeGreaterThan((await box(editor.element('Shop'))).x)
  expect(consoleErrors).toEqual([])
})

test('J107 The bar over a selected lifeline lies over no message: a finger drags one while the head is selected', async ({ page, editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'Touch runs on the tablet project only')
  await checkout(editor)
  // Zoomed far out the bar over a selected card comes, at full size: under the head it lay over
  // the first message's label, and a drag of that message started on the bar (#57).
  await editor.element('Customer').tap()
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await expect(bar).toBeVisible()
  const messages = editor.interactionMessages
  await expect(messages).toHaveCount(4)
  await expect(async () => {
    for (const message of await messages.all()) expect(await editor.apart(bar, editor.messageLabelOf(message)), `the bar lies over "${await message.textContent()}"`).toBe(true)
  }).toPass()
  await editor.fingerDragTo(editor.messageLabelOf(messages.filter({ hasText: 'placeOrder()' })), editor.messageLabelOf(messages.filter({ hasText: 'new' })))
  await expect(messages).toHaveText(['new', 'placeOrder()', 'confirmed', 'refused'])
  expect(consoleErrors).toEqual([])
})

test('J107 On a tablet a sequence diagram has one camera: built, opened again and fitted, at the top beside the list of messages', async ({ page, editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'The list beside the canvas covers half of it on the tablet project only')
  await checkout(editor)
  const panel = page.getByRole('complementary', { name: 'Sequence' })
  const clear = () => clearOfList(page, editor)
  const customer = () => box(editor.element('Customer'))

  // Built here, the diagram stands beside the list, its heads at the top: as "Fit to screen" shows it.
  await expect.poll(clear).toBe(HEADS.length)
  const built = await customer()
  expect(built.y).toBeLessThan((await box(editor.canvas)).y + 150)
  await editor.fitToScreen()
  await expect.poll(customer).toEqual(built)

  // Opened again with all of it in sight, it is shown as it was.
  await editor.views.nth(0).click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('tab', { name: 'Checkout' }).click()
  await expect(panel).toBeVisible()
  await expect.poll(customer).toEqual(built)

  // Opened again with its lifelines out of sight (the Overview was moved), it is fitted: once the
  // list is measured, so beside it, as it was built.
  await editor.views.nth(0).click()
  await expect(panel).toHaveCount(0)
  await editor.pan({ x: -600, y: 0 })
  await page.getByRole('tab', { name: 'Checkout' }).click()
  await expect(panel).toBeVisible()
  await expect.poll(customer).toEqual(built)
  expect(await clear()).toBe(HEADS.length)
  expect(consoleErrors).toEqual([])
})

test('J107 A reload onto a sequence diagram shows it as opening it from another diagram does', async ({ page, editor, consoleErrors }) => {
  await checkout(editor)
  const panel = page.getByRole('complementary', { name: 'Sequence' })
  const customer = () => box(editor.element('Customer'))

  // Reloaded on the Overview, then opened: shown whole beside the list of messages where the list
  // covers a head (on a tablet), as it was otherwise.
  await editor.views.nth(0).click()
  await expect(panel).toHaveCount(0)
  await page.reload()
  await page.getByRole('tab', { name: 'Checkout' }).click()
  await expect(panel).toBeVisible()
  await expect.poll(() => clearOfList(page, editor)).toBe(HEADS.length)
  const opened = await customer()

  // Reloaded on it: the same camera. The canvas waits for the list to be measured here too.
  await page.reload()
  await expect(panel).toBeVisible()
  await expect.poll(customer).toEqual(opened)
  expect(await clearOfList(page, editor)).toBe(HEADS.length)
  expect(consoleErrors).toEqual([])
})

test.describe('on the canvas that paints the diagram', () => {
  test.skip(!PAINTED, 'Vue Flow keeps a message in the hand through Escape.')

  test('J107 A message goes with the hand; Escape puts it back, let go it is one change to undo, on a locked diagram it stays', async ({ page, editor, consoleErrors }) => {
    await checkout(editor)
    const messages = editor.interactionMessages
    const first = messages.filter({ hasText: 'placeOrder()' })
    const at = async (message = first) => (await box(editor.messageLabelOf(message))).y
    const [was, next] = [await at(), await at(messages.filter({ hasText: 'new' }))]
    await editor.openHistory()
    const changes = await editor.changes.count()
    await editor.takesHands()
    const hold = async () => {
      const label = await box(editor.messageLabelOf(first))
      await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2)
      await page.mouse.down()
      // Up and down only, whichever way the hand goes.
      await page.mouse.move(label.x + label.width / 2 + 30, label.y + label.height / 2 + next - was, { steps: 4 })
    }
    await hold()
    await expect.poll(async () => Math.abs((await at()) - next)).toBeLessThan(2)
    const { x } = await box(editor.messageLabelOf(first))
    await page.keyboard.press('Escape')
    await expect.poll(async () => Math.abs((await at()) - was)).toBeLessThan(1)
    expect(Math.abs((await box(editor.messageLabelOf(first))).x - x)).toBeLessThan(1)
    await page.mouse.up()
    await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])
    await expect(first).toHaveAttribute('aria-pressed', 'false')
    await expect(editor.changes).toHaveCount(changes)

    await hold()
    await expect.poll(async () => (await box(await editor.messageLineOf(first))).y).toBeGreaterThan(was + 5)
    await page.mouse.up()
    await expect(messages).toHaveText(['new', 'placeOrder()', 'confirmed', 'refused'])
    await expect(editor.changes).toHaveCount(changes + 1)
    await editor.undo()
    await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])

    await editor.toggleLock()
    await hold()
    await page.mouse.up()
    await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])
    expect(consoleErrors).toEqual([])
  })
})

const HEADS = ['Customer', 'Shop', 'Order']

/** The heads of "Checkout" on the canvas, over the toolbar at its bottom, that the list of messages does not cover. */
async function clearOfList(page: Page, editor: DiagramEditor): Promise<number> {
  const [canvas, list, tools] = [
    await box(editor.canvas),
    await box(page.getByRole('complementary', { name: 'Sequence' })),
    await box(page.getByRole('toolbar', { name: 'Diagram tools' })),
  ]
  const shown = await Promise.all(HEADS.map(async (name) => box(editor.element(name))))
  const onCanvas = (head: Awaited<ReturnType<typeof box>>) => head.x >= canvas.x && head.y >= canvas.y && head.y + head.height <= tools.y
  return shown.filter((head) => onCanvas(head) && (head.x + head.width <= list.x || head.y >= list.y + list.height)).length
}

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error('Not visible')
  return found
}
