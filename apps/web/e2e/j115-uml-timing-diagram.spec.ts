import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'
import { PAPYRUS_TIMING_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J115 A UML timing diagram: docs/journeys.md#j115-a-uml-timing-diagram

/** The sequence diagram "Order" of two lifelines, drawn again as the timing diagram "Order timing". */
async function ordering(editor: DiagramEditor): Promise<void> {
  await editor.open()
  await editor.newSequenceDiagram('Order')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.newTimingDiagram('Order timing')
}

test('J115 A timing diagram: two lifelines, three state changes, a duration constraint and a message; kept, and written as PlantUML', async ({ page, editor, consoleErrors }) => {
  await ordering(editor)
  // A view of its own beside the sequence diagram, of the same interaction: its lifelines are
  // bands along a time axis, their cards at their left; no lifeline runs down, no row.
  const tab = page.getByRole('tab', { name: 'Order timing' })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toHaveAttribute('data-timing', 'true')
  await expect(editor.cards).toHaveCount(2)
  await expect(editor.timelines).toHaveCount(2)
  await expect(editor.lifelines).toHaveCount(0)
  await expect(editor.interactionMessages).toHaveCount(0)

  // Three state changes, the shop drawn as a value lifeline, a duration constraint, a message.
  await editor.addStateChange('Customer', 0, 'Idle')
  await editor.addStateChange('Customer', 3, 'Waiting')
  await editor.addStateChange('Shop', 0, 'Closed')
  await editor.setTimeline('Shop', 'Value lifeline')
  await editor.addTimeConstraint('Customer', 0, 3, '{t..t+3}')
  await editor.addMessage('Customer', 'Shop', 'Asynchronous message', 'order()', 3)

  await expect(editor.stateChanges).toHaveCount(3)
  await expect(editor.timelines.nth(0)).toHaveAttribute('data-style', 'state')
  await expect(editor.timelines.nth(1)).toHaveAttribute('data-style', 'value')
  // A state line has a level for each state, named; a value lifeline says its value inside.
  await expect(await editor.statesOf(editor.timelines.nth(0))).toHaveText(['Idle', 'Waiting'])
  await expect(await editor.statesOf(editor.timelines.nth(1))).toHaveText(['Closed'])
  await expect(editor.timeConstraints).toHaveText(['{t..t+3}'])
  await expect(editor.timingMessages).toHaveCount(1)
  const message = editor.timingMessages.first()
  await expect(message).toHaveAttribute('aria-label', 'Customer to Shop: order()')
  // The message is sent at 3, where the customer starts waiting; the constraint runs from 0 to 3.
  const idle = page.getByRole('button', { name: 'State Idle of Customer at 0', exact: true })
  const waiting = page.getByRole('button', { name: 'State Waiting of Customer at 3', exact: true })
  const x = async (thing: Locator) => {
    const b = await box(thing)
    return b.x + b.width / 2
  }
  expect(Math.abs((await x(await editor.messageLineOf(message))) - (await x(waiting)))).toBeLessThan(3)
  const window = await box(await editor.constraintBarOf(editor.timeConstraints.first()))
  expect(Math.abs(window.x - (await x(idle)))).toBeLessThan(3)
  expect(Math.abs(window.x + window.width - (await x(waiting)))).toBeLessThan(3)
  // The key says what each sign is.
  await expect(editor.keyEntry('State line: the state it is in over time')).toBeVisible()
  await expect(editor.keyEntry('Value lifeline: its value between the crossings')).toBeVisible()
  await expect(editor.keyEntry('Duration or time constraint: {t..t+3}')).toBeVisible()

  // A state change is selected and deleted as a message is, and comes back with Undo.
  await editor.foldMessages()
  await waiting.click()
  await expect(waiting).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Delete')
  await expect(editor.stateChanges).toHaveCount(2)
  await editor.undo()
  await expect(editor.stateChanges).toHaveCount(3)
  // The empty canvas pressed lets it go: Delete deletes nothing then.
  await waiting.click()
  await expect(waiting).toHaveAttribute('aria-pressed', 'true')
  await editor.clickCanvas()
  await expect(waiting).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Delete')
  await expect(editor.stateChanges).toHaveCount(3)

  // The history says it.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Added the state "Waiting" of "Customer" at 3 to the timing diagram "Order timing"' })).toHaveCount(1)
  await editor.openHistory()

  // It is the one interaction: the sequence diagram shows the message in its row.
  await page.getByRole('tab', { name: 'Order', exact: true }).click()
  await expect(editor.interactionMessages).toHaveText(['order()'])
  await expect(editor.interactionMessages.first()).toHaveAttribute('data-kind', 'async')

  // Kept: after a reload the timing diagram is as it was.
  await page.getByRole('tab', { name: 'Order timing' }).click()
  await page.reload()
  await expect(editor.stateChanges).toHaveCount(3)
  await expect(editor.timelines.nth(1)).toHaveAttribute('data-style', 'value')
  await expect(editor.timeConstraints).toHaveText(['{t..t+3}'])
  await expect(editor.timingMessages).toHaveCount(1)

  // PlantUML writes its timing diagram; the picture draws it as the canvas does.
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml).toContain('@startuml')
  expect(plantuml).toContain('title sd Order timing')
  expect(plantuml).toContain('robust "Customer" as Customer')
  expect(plantuml).toContain('concise "Shop" as Shop')
  expect(plantuml).toContain('@3\nCustomer is Waiting\nCustomer -> Shop : order()')
  expect(plantuml).toContain('@Customer\n@0 <-> @3 : {t..t+3}')
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('data-timeline="value"')
  expect(svg).toContain('{t..t+3}')
  expect(svg).toContain('order()')

  // Mermaid and D2 have no timing diagram (issue #38): the press says so on a card, and names PlantUML.
  for (const format of ['Mermaid', 'D2']) {
    await editor.fileMenu(['Export', format])
    await expect(editor.errors.filter({ hasText: `The ${format} file could not be made. ${format} has no timing diagram: export it as PlantUML.` })).toHaveCount(1)
    await expect(editor.fileButton).toHaveAttribute('aria-busy', 'false')
  }
  expect(consoleErrors).toEqual([])
})

test("J115 Another tool's timing diagram imported from XMI is a timing diagram, written back as UML's state invariants and time constraints (#42)", async ({ page, editor, consoleErrors }) => {
  await editor.open()
  // Papyrus's file (made up, xmiFlavours.ts): state invariants, a message fixed at 3, a duration and a time constraint.
  const report = await editor.importXmi(PAPYRUS_TIMING_XMI)
  await expect(report).toContainText('2 elements and 0 relationships read.')
  await expect(report).not.toContainText('skipped')
  await report.getByRole('button', { name: 'Close' }).click()
  const tab = page.getByRole('tab', { name: 'Ordering', exact: true })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toHaveAttribute('data-timing', 'true')
  await expect(editor.timelines).toHaveCount(2)
  await expect(await editor.statesOf(editor.timelines.nth(0))).toHaveText(['Idle', 'Waiting'])
  await expect(await editor.statesOf(editor.timelines.nth(1))).toHaveText(['Closed', 'Open'])
  await expect(page.getByRole('button', { name: 'State Waiting of Customer at 3', exact: true })).toBeVisible()
  await expect(editor.timeConstraints).toHaveText(['{t..t+3}', '{t <= 5}'])
  await expect(editor.timingMessages).toHaveCount(2)

  // Exported as XMI: each state change a state invariant of its lifeline, valid; nothing of it only in Drillgram's extension.
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const all = [...readXmi(xmi).byId.values()]
  const typed = (type: string) => all.filter((one) => one.attributes['xmi:type'] === `uml:${type}`)
  expect(typed('StateInvariant')).toHaveLength(4)
  expect(typed('DurationConstraint')).toHaveLength(1)
  expect(xmi).not.toMatch(/<stateChange|<timeConstraint/)

  // Into an empty workspace it comes back as it was.
  await editor.newWorkspace('From XMI')
  const again = await editor.importXmi(xmi)
  await again.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('tab', { name: 'Ordering', exact: true })).toHaveAttribute('data-timing', 'true')
  await expect(editor.stateChanges).toHaveCount(4)
  await expect(editor.timeConstraints).toHaveText(['{t..t+3}', '{t <= 5}'])
  await expect(editor.timingMessages).toHaveCount(2)
  expect(consoleErrors).toEqual([])
})

test('J115 A state change and a message are moved along the time axis with a mouse', async ({ page, editor, consoleErrors }) => {
  await ordering(editor)
  await editor.addStateChange('Customer', 0, 'Idle')
  await editor.addStateChange('Customer', 3, 'Waiting')
  await editor.addMessage('Customer', 'Shop', 'Asynchronous message', 'order()', 3)
  await editor.foldMessages()
  const waiting = (at: number) => page.getByRole('button', { name: `State Waiting of Customer at ${at}`, exact: true })
  const line = await editor.messageLineOf(editor.timingMessages.first())
  const middle = async (thing: Locator) => {
    const b = await box(thing)
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  await editor.takesHands()
  const drag = async (thing: Locator, by: number) => {
    const { x, y } = await middle(thing)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + by, y, { steps: 4 })
    await page.mouse.up()
  }
  const unit = ((await middle(waiting(3))).x - (await middle(page.getByRole('button', { name: 'State Idle of Customer at 0', exact: true }))).x) / 3
  // Let go nearest to the time it has, it stays, and is not selected as a press would.
  await drag(waiting(3), unit * 0.4)
  await expect(waiting(3)).toHaveAttribute('aria-pressed', 'false')
  await drag(waiting(3), unit)
  await expect(waiting(4)).toBeVisible()
  // At the time of the other state of the same lifeline it stays, and that is said.
  await drag(waiting(4), -4 * unit)
  await expect(editor.errors).toHaveText(['Customer already changes its state at 0.'])
  await expect(waiting(4)).toBeVisible()
  // The message goes to a time of its own: from 3 to 2, two units left of the state change now.
  await drag(line, -unit)
  await expect.poll(async () => Math.round(((await middle(waiting(4))).x - (await middle(line)).x) / unit)).toBe(2)
  expect(consoleErrors).toEqual([])
})

test('J115 A state change is moved along the time axis and a band reordered with a finger', async ({ page, editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'Touch runs on the tablet project only')
  await ordering(editor)
  await editor.addStateChange('Customer', 0, 'Idle')
  await editor.addStateChange('Customer', 3, 'Waiting')
  await editor.addStateChange('Shop', 0, 'Closed')
  await editor.foldMessages()
  const idle = page.getByRole('button', { name: 'State Idle of Customer at 0', exact: true })
  const waiting = page.getByRole('button', { name: 'State Waiting of Customer at 3', exact: true })
  // One unit of time is a third of the way from 0 to 3: dragged that far right, it changes at 4.
  const unit = ((await box(waiting)).x - (await box(idle)).x) / 3
  await editor.takesHands()
  await editor.fingerDragBy(waiting, { x: unit, y: 0 })
  await expect(page.getByRole('button', { name: 'State Waiting of Customer at 4', exact: true })).toBeVisible()
  // The customer's card dragged under the shop's: its band goes under the shop's.
  const below = (await box(editor.element('Shop'))).y - (await box(editor.element('Customer'))).y
  await editor.fingerDrag('Customer', { x: 0, y: below + 20 })
  await expect.poll(async () => (await box(editor.element('Customer'))).y).toBeGreaterThan((await box(editor.element('Shop'))).y)
  await expect(editor.timelines.nth(0)).toHaveAttribute('data-name', 'Shop')
  expect(consoleErrors).toEqual([])
})

test.describe('on the canvas that paints the diagram', () => {
  test.skip(!PAINTED, 'Vue Flow keeps a state change in the hand through Escape.')

  test('J115 A state change goes with the hand along the time axis; Escape puts it back, let go it is one change', async ({ page, editor, consoleErrors }) => {
    await ordering(editor)
    await editor.addStateChange('Customer', 0, 'Idle')
    await editor.addStateChange('Customer', 3, 'Waiting')
    await editor.foldMessages()
    const [idle, waiting] = [page.getByRole('button', { name: 'State Idle of Customer at 0', exact: true }), page.getByRole('button', { name: /^State Waiting of Customer at / })]
    const was = await box(waiting)
    const unit = (was.x - (await box(idle)).x) / 3
    await editor.openHistory()
    const changes = await editor.changes.count()
    await editor.takesHands()
    const hold = async () => {
      await page.mouse.move(was.x + was.width / 2, was.y + was.height / 2)
      await page.mouse.down()
      // Along the time only, whichever way the hand goes.
      await page.mouse.move(was.x + was.width / 2 + unit, was.y + was.height / 2 + 20, { steps: 4 })
      await expect.poll(async () => Math.abs((await box(waiting)).x - was.x - unit)).toBeLessThan(2)
      expect(Math.abs((await box(waiting)).y - was.y)).toBeLessThan(1)
    }
    await hold()
    await page.keyboard.press('Escape')
    await expect.poll(async () => Math.abs((await box(waiting)).x - was.x)).toBeLessThan(1)
    await page.mouse.up()
    await expect(waiting).toHaveAttribute('aria-label', 'State Waiting of Customer at 3')
    await expect(waiting).toHaveAttribute('aria-pressed', 'false')
    await expect(editor.changes).toHaveCount(changes)

    await hold()
    await page.mouse.up()
    await expect(waiting).toHaveAttribute('aria-label', 'State Waiting of Customer at 4')
    await expect(editor.changes).toHaveCount(changes + 1)
    expect(consoleErrors).toEqual([])
  })
})

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error('Not visible')
  return found
}
