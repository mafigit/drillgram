import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J112 A UML communication diagram: docs/journeys.md#j112-a-uml-communication-diagram

test('J112 The interaction of a sequence diagram drawn as a communication diagram: numbered by nesting, and an edit there shows in the sequence diagram', async ({ page, editor, consoleErrors }) => {
  // J107's interaction: a call, a create, two replies in an alt.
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

  // The same interaction, drawn as boxes and links: a view of its own, beside the sequence diagram.
  await editor.newCommunicationDiagram('Checkout links')
  const tab = page.getByRole('tab', { name: 'Checkout links' })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toHaveAttribute('data-communication', 'true')
  // Its lifelines are its cards, where the layout puts them; no lifeline runs down, no row.
  await expect(editor.cards).toHaveCount(3)
  await expect(editor.canvas.getByTestId('lifeline')).toHaveCount(0)
  await expect(editor.interactionMessages).toHaveCount(0)

  // One link per pair of lifelines (UML 2.5.1, 17.9): the call and its replies travel along the
  // same one, numbered by their nesting (the call is 1, what Shop does while it handles it 1.1,
  // 1.2 and 1.3), each with an arrow towards its receiver where the link is drawn. A link is a
  // plain line: no arrowhead of its own.
  const leftOf = async (a: string, b: string) => (await editor.element(a).boundingBox())!.x < (await editor.element(b).boundingBox())!.x
  expect(await leftOf('Customer', 'Shop')).toBe(true)
  expect(await leftOf('Shop', 'Order')).toBe(true)
  await expect(editor.relationships).toHaveCount(2)
  await expect(editor.relationships).toHaveText(['1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ←', '1.1: new →'])
  await expect(editor.relationships.first()).toHaveAttribute('data-uml', 'Link')
  await expect(editor.relationships.first().locator('[marker-end]:not([marker-end=""])')).toHaveCount(0)
  await expect(editor.messageList).toHaveText([/1\s+placeOrder\(\)/, /1\.1\s+new/, /1\.2\s+confirmed.*alt \[paid\]/, /1\.3\s+refused.*alt \[else\]/])
  await expect(editor.key).toContainText('Link: its messages, numbered by nesting')

  // A message added here, after the alt: Customer is in no call, so it is 2.
  await editor.addMessage('Customer', 'Shop', 'Asynchronous message', 'track()')
  await expect(editor.relationship('1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ← / 2: track() →')).toBeVisible()

  // Customer dragged under Shop: the arrows turn with the link, up and down.
  await editor.move('Customer', { x: 0, y: 450 })
  const [customer, shop] = [(await editor.element('Customer').boundingBox())!, (await editor.element('Shop').boundingBox())!]
  expect(customer.y - shop.y).toBeGreaterThan(Math.abs(customer.x - shop.x))
  await expect(editor.relationship('1: placeOrder() ↑ / 1.2: confirmed ↓ / 1.3: refused ↓ / 2: track() ↑')).toBeVisible()
  await editor.undo()
  await expect(editor.relationship('1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ← / 2: track() →')).toBeVisible()

  // It is a message of the one interaction: the sequence diagram shows it in its row.
  await page.getByRole('tab', { name: 'Checkout', exact: true }).click()
  await expect(editor.interactionMessages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused', 'track()'])
  await expect(editor.interactionMessages.nth(4)).toHaveAttribute('data-kind', 'async')
  // And back: a message deleted in the sequence diagram leaves the communication diagram too.
  await page.getByRole('button', { name: 'Delete message 2' }).click()
  await page.getByRole('tab', { name: 'Checkout links' }).click()
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveText(['1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →'])

  // Kept: both views after a reload, the interaction shared.
  await page.reload()
  await expect(editor.relationship('1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →')).toBeVisible()
  await expect(editor.cards).toHaveCount(3)

  // The SVG draws the link as the canvas does: one line, its messages arrowed.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →')
  // PlantUML writes it as boxes and numbered links, plain lines.
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml).toContain('@startuml')
  expect(plantuml).toContain('title sd Checkout links')
  expect(plantuml).toContain('actor Customer')
  expect(plantuml).toContain('Customer -- Shop : 1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →')
  // Mermaid and D2 draw it as a graph, not a sequence diagram (#43): a line each way the link
  // carries messages, its arrow at the receiver, a message a row.
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid.startsWith('flowchart LR\n')).toBe(true)
  expect(mermaid).toMatch(/ {2}Customer\w* -->\|"1: placeOrder\(\)<br>2: track\(\)"\| Shop\w*\n/)
  expect(mermaid).toMatch(/ {2}Shop\w* -->\|"1\.1: confirmed<br>1\.2: refused"\| Customer\w*\n/)
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toMatch(/"Customer\w*" -> "Shop\w*": "1: placeOrder\(\)\\n2: track\(\)"\n/)
  expect(d2).toMatch(/"Shop\w*" -> "Customer\w*": "1\.1: confirmed\\n1\.2: refused"\n/)
  // A comment neither tool draws keeps what the lines cannot say (#44): the kinds, the order, the alt.
  expect(d2).toMatch(/\n# UML interaction \{"lifelines":\[.*"kind":"sync".*"operator":"alt".*\}\n/)
  expect(mermaid).toMatch(/\n {2}%% UML interaction \{"lifelines":\[.*"kind":"sync".*"operator":"alt".*\}\n/)

  // Each reads back as the interaction (#44): imported on the Structure view, it is a
  // communication diagram of its own named after the file, which opens: the same link, the same
  // messages of the same kinds in the same alt; its D2 is the D2 it was read from.
  const sameLink = /^1: placeOrder\(\) [→←↑↓] \/ 1\.1: confirmed [→←↑↓] \/ 1\.2: refused [→←↑↓] \/ 2: track\(\) [→←↑↓]$/
  const sameMessages = [/1\s+placeOrder\(\)/, /1\.1\s+confirmed.*alt \[paid\]/, /1\.2\s+refused.*alt \[else\]/, /2\s+track\(\)/]
  for (const [format, written] of [['D2', d2], ['Mermaid', mermaid]] as const) {
    await page.getByRole('tab', { name: 'Structure', exact: true }).click()
    await editor.importDiagram(format, written)
    const opened = page.getByRole('tab', { name: 'Checkout links', selected: true })
    await expect(opened).toHaveAttribute('data-communication', 'true')
    await expect(editor.relationships).toHaveText([sameLink])
    await expect(editor.messageList).toHaveText(sameMessages)
    expect(await readFile(await (await editor.exportAs(format)).path(), 'utf8')).toBe(written)
  }
  await expect(page.getByRole('tab', { name: 'Checkout links' })).toHaveCount(3)
  expect(consoleErrors).toEqual([])
})

test('J112 A reload onto a communication diagram not all in sight moves the camera once, when the list beside it is measured', async ({ page, editor, consoleErrors }) => {
  // The list in the corner measured late (#45), as on a slow machine: the size of a panel at the
  // side is held back until the test lets it go. And every camera the canvas takes, in turn.
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    let late = true
    const Native = window.ResizeObserver
    window.ResizeObserver = class extends Native {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          if (late && entries.some((entry) => entry.target instanceof HTMLElement && entry.target.classList.contains('side-panel'))) held.push(() => callback(entries, observer))
          else callback(entries, observer)
        })
      }
    }
    const cameras: string[] = []
    new MutationObserver(() => {
      const camera = document.querySelector<HTMLElement>('.vue-flow__viewport')?.style.transform
      if (camera && camera !== cameras.at(-1)) cameras.push(camera)
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'], childList: true })
    Object.assign(window, {
      cameras,
      measure: () => {
        late = false
        for (const deliver of held.splice(0)) deliver()
      },
    })
  })
  const measure = () => page.evaluate(() => (window as unknown as { measure: () => void }).measure())
  const cameras = () => page.evaluate(() => [...(window as unknown as { cameras: string[] }).cameras])
  const twoFrames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await editor.open()
  await editor.newSequenceDiagram('Checkout')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Container', 'Order')
  await editor.addMessage('Customer', 'Shop', 'Synchronous call', 'placeOrder()')
  await editor.addMessage('Shop', 'Order', 'Create', 'new')
  await editor.newCommunicationDiagram('Checkout links')
  await measure()
  // "Order" far up and to the right: out of sight where the page starts, at full size top left.
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  for (let press = 0; press < 3; press++) await zoomOut.click()
  await editor.move('Order', { x: 300, y: -150 })

  // Reloaded, the cards come before the list is measured. The canvas waits for it: shown whole
  // at once, the diagram was shown whole again a moment later, beside the list, which it had
  // covered; two cameras one after the other.
  await page.reload()
  await expect(editor.cards).toHaveCount(3)
  await expect(editor.element('Order')).toBeAttached()
  await twoFrames()
  expect(await cameras()).toHaveLength(1)
  await measure()
  await expect.poll(async () => (await cameras()).length).toBeGreaterThan(1)
  await twoFrames()
  expect(await cameras()).toHaveLength(2)
  // Where it then stands, every card is clear of the list.
  const list = (await page.getByRole('complementary', { name: 'Communication' }).boundingBox())!
  for (const name of ['Customer', 'Shop', 'Order']) {
    const card = (await editor.element(name).boundingBox())!
    expect(card.x + card.width <= list.x || card.y >= list.y + list.height).toBe(true)
  }
  expect(consoleErrors).toEqual([])
})
