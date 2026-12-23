import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { CAMEO_OVERVIEW_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'
import type { XmlElement } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J116 A UML interaction overview diagram: docs/journeys.md#j116-a-uml-interaction-overview-diagram

/** An interaction that is there: the sequence diagram "Refund"; and an empty overview, "Order process", a view of the Overview's own. */
async function overviewBeside(editor: DiagramEditor): Promise<void> {
  await editor.newSequenceDiagram('Refund')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'refund()')
  await editor.page.getByRole('tab', { name: 'Structure', exact: true }).click()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
}

/** The six nodes of an overview, "Order process", as a workspace's file holds them: no line between them yet. */
function sixNodes() {
  const nodes = [
    ['start', 'Start', 'InitialNode', 40, 340, 60, 60],
    ['paid', 'Paid?', 'DecisionNode', 260, 340, 60, 60],
    ['checkout', 'Checkout', 'InteractionUse', 480, 140, 220, 120],
    ['refund', 'Refund', 'InteractionUse', 480, 480, 220, 120],
    ['settled', 'Settled', 'MergeNode', 860, 340, 60, 60],
    ['done', 'Done', 'ActivityFinalNode', 1080, 340, 60, 60],
  ] as const
  const objects = nodes.map(([id, name, metaclass]) => ({ id, kind: 'box', name, uml: { metaclass } }))
  const positions = Object.fromEntries(nodes.map(([id, , , x, y]) => [id, { x, y }]))
  const sizes = Object.fromEntries(nodes.map(([id, , , , , width, height]) => [id, { width, height }]))
  return { model: { objects, connections: [] }, views: [{ id: 'landscape', notation: 'umlInteractionOverview', positions, sizes, connections: [] }] }
}

test('J116 "Add shape" opens on the nodes of an interaction overview; an interaction use is a frame with "ref" in its corner', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await overviewBeside(editor)
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML interaction overview', selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual([
    'Add Interaction Use',
    'Add Inline Interaction',
    'Add Initial Node',
    'Add Activity Final Node',
    'Add Flow Final Node',
    'Add Decision Node',
    'Add Merge Node',
    'Add Fork Node',
    'Add Join Node',
  ])
  await page.keyboard.press('Escape')

  // "Checkout" names no interaction yet, "Refund" the one there.
  await editor.addInteractionNode('Interaction Use', 'Checkout')
  await editor.addInteractionNode('Interaction Use', 'Refund', 'Refund')
  await editor.expectNode(editor.element('Checkout'), 'InteractionUse')
  await expect(await editor.interactionTagOf('Checkout')).toHaveText('ref')
  await expect(editor.element('Checkout').getByText('Checkout', { exact: true })).toBeVisible()
  await expect(editor.key).toContainText('Interaction use: ref, opens into its sequence diagram')
  expect(consoleErrors).toEqual([])
})

test('J116 The control nodes of an interaction overview are those of an activity', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
  const library = 'UML interaction overview'
  await editor.addUmlShape(library, 'Initial Node', 'Start')
  await editor.addUmlShape(library, 'Decision Node', 'Paid?')
  await editor.addUmlShape(library, 'Merge Node', 'Settled')
  await editor.addUmlShape(library, 'Activity Final Node', 'Done')
  await editor.expectNode(editor.element('Start'), 'InitialNode')
  await editor.expectNode(editor.element('Paid?'), 'DecisionNode')
  await editor.expectNode(editor.element('Settled'), 'MergeNode')
  await editor.expectNode(editor.element('Done'), 'ActivityFinalNode')
  expect(consoleErrors).toEqual([])
})

test('J116 Two interaction uses behind a decision, kept over a reload and exported as PlantUML', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importWorkspace('Order process', [{ id: 'brought', type: 'change', at: '2026-12-23T09:00:00.000Z', event: { type: 'workspaceBrought', workspace: sixNodes() } }])
  await editor.expectNode(editor.element('Checkout'), 'InteractionUse')
  await editor.connectAs('Start', 'Paid?', 'Control flow')
  await editor.connectAs('Paid?', 'Checkout', 'Control flow', { guard: 'paid' })
  await editor.connectAs('Paid?', 'Refund', 'Control flow', { guard: 'else' })
  await editor.connectAs('Checkout', 'Settled', 'Control flow')
  await editor.connectAs('Refund', 'Settled', 'Control flow')
  await editor.connectAs('Settled', 'Done', 'Control flow')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(6)

  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML interaction overview diagram')
  await editor.expectNode(editor.element('Refund'), 'InteractionUse')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(6)

  // PlantUML writes it as an activity whose steps are the interaction uses.
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml.startsWith('@startuml\n')).toBe(true)
  expect(plantuml).toContain([
    'start',
    'if (Paid?) then ([paid])',
    '  :ref Checkout;',
    'else ([else])',
    '  :ref Refund;',
    'endif',
    'stop',
  ].join('\n'))
  expect(consoleErrors).toEqual([])
})

test('J116 An interaction use opens the sequence diagram there is: no second one is made', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await overviewBeside(editor)
  await editor.addInteractionNode('Interaction Use', 'Refund', 'Refund')
  const refund = page.getByRole('tab', { name: 'Refund', exact: true })
  await editor.drillDown('Refund')
  await expect(refund).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()'])
  await expect(refund).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J116 An interaction use without one makes its sequence diagram the first time, and opens that one from then on', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
  await editor.addInteractionNode('Interaction Use', 'Checkout')
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  // Opening "Checkout" the first time makes its sequence diagram, as opening a box makes the view inside it.
  await editor.drillDown('Checkout')
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  await expect(editor.interactionMessages).toHaveCount(0)
  await editor.addElement('Container', 'Cart')
  await editor.addElement('Container', 'Payments')
  await editor.addMessage('Cart', 'Payments', 'Synchronous call', 'pay()')
  // From then on it opens that one, over a reload too.
  await tab('Order process').click()
  await editor.drillDown('Checkout')
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(tab('Checkout')).toHaveCount(1)
  await expect(editor.interactionMessages).toHaveText(['pay()'])
  await tab('Order process').click()
  await page.reload()
  await editor.drillDown('Checkout')
  await expect(editor.interactionMessages).toHaveText(['pay()'])
  expect(consoleErrors).toEqual([])
})

// A fragment of a sequence diagram names an interaction as a node of an overview does, and opens it so.
test('J116 A ref fragment in the sequence diagram an interaction use made opens the interaction it names', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await overviewBeside(editor)
  await editor.addInteractionNode('Interaction Use', 'Checkout')
  await editor.drillDown('Checkout')
  await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  await editor.addElement('Container', 'Cart')
  await editor.addElement('Container', 'Payments')
  await editor.addMessage('Cart', 'Payments', 'Synchronous call', 'pay()')
  await editor.addRefFragment('Refund')
  await expect(editor.canvas.getByTestId('interaction-fragment')).toContainText('ref')
  await page.getByRole('button', { name: 'Open fragment ref Refund' }).click()
  await expect(page.getByRole('tab', { name: 'Refund', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()'])
  expect(consoleErrors).toEqual([])
})

/** The sequence diagram "Refund" with a message and its reply, shown whole in a frame of an overview, "Order process". */
async function inlineRefund(editor: DiagramEditor): Promise<void> {
  await editor.newSequenceDiagram('Refund')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'refund()')
  await editor.addMessage('Customer', 'Shop', 'Reply', 'thanks')
  await editor.page.getByRole('tab', { name: 'Structure', exact: true }).click()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
  await editor.addInteractionNode('Inline Interaction', 'Refund inline', 'Refund')
}

test('J116 An inline interaction shows its messages in its frame and opens into its sequence diagram', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await inlineRefund(editor)
  await editor.expectNode(editor.element('Refund inline'), 'Interaction')
  await expect(await editor.interactionTagOf('Refund inline')).toHaveText('sd')
  // The interaction drawn small in its frame: a line per message, from lifeline to lifeline.
  await expect(editor.element('Refund inline').getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveText(['Shop → Customer: refund()', 'Customer → Shop: thanks'])
  await expect(editor.key).toContainText('Inline interaction: sd, its messages in its frame')

  // A message added to the interaction shows in the frame too.
  await page.getByRole('tab', { name: 'Refund', exact: true }).click()
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'receipt()')
  await page.getByRole('tab', { name: 'Order process', exact: true }).click()
  await expect(editor.element('Refund inline').getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(3)

  // It opens into its sequence diagram, as an interaction use does.
  await editor.drillDown('Refund inline')
  await expect(page.getByRole('tab', { name: 'Refund', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()', 'thanks', 'receipt()'])
  expect(consoleErrors).toEqual([])
})

test('J116 The SVG and PlantUML write the messages of an inline interaction as its frame shows them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await inlineRefund(editor)
  await page.getByRole('tab', { name: 'Refund', exact: true }).click()
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'receipt()')
  await page.getByRole('tab', { name: 'Order process', exact: true }).click()
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const lines = [...svg.matchAll(/<text [^>]*data-inline-message[^>]*>([^<]*)<\/text>/g)].map((found) => found[1])
  expect(lines).toEqual(['Shop → Customer: refund()', 'Customer → Shop: thanks', 'Shop → Customer: receipt()'])
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml).toContain(':sd Refund inline\\nShop → Customer: refund()\\nCustomer → Shop: thanks\\nShop → Customer: receipt();')
  expect(consoleErrors).toEqual([])
})

test("J116 Another tool's interaction overview imported from XMI: its nodes name the interactions it calls, each a sequence diagram; exported, each interaction is written whole (#42)", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  // MagicDraw's file (made up, xmiFlavours.ts): an activity calling "Checkout" (packaged beside it) and "Refund" (its own).
  const report = await editor.importXmi(CAMEO_OVERVIEW_XMI)
  await expect(report).toContainText('4 elements and 3 relationships read, laid out as in the file.')
  await expect(report).not.toContainText('skipped')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML interaction overview diagram')
  await editor.expectNode(editor.element('Checkout'), 'InteractionUse')
  await editor.expectNode(editor.element('Refund'), 'Interaction')
  await expect(editor.element('Refund').getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveText(['Shop → Customer: refund()'])
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(3)
  // Each interaction it calls is a sequence diagram of its own beside it.
  await expect(tab('Checkout')).toHaveCount(1)
  await expect(tab('Refund')).toHaveCount(1)

  // Exported: the interaction a node calls is written whole, its lifelines and its messages between occurrences.
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const all = [...readXmi(xmi).byId.values()]
  const interaction = (name: string) => all.find((one) => one.attributes['xmi:type'] === 'uml:Interaction' && one.attributes.name === name)!
  const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
  expect(parts(interaction('Checkout'), 'lifeline').map((one) => one.attributes.name)).toEqual(['Cart', 'Payments'])
  expect(parts(interaction('Checkout'), 'message').map((one) => one.attributes.name)).toEqual(['pay()', 'paid'])
  expect(parts(interaction('Refund'), 'message').map((one) => one.attributes.name)).toEqual(['refund()'])

  // Opening "Checkout" opens its sequence diagram, with its messages.
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.drillDown('Checkout')
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['pay()', 'paid'])

  // The file exported comes back the same into an empty workspace: nodes, flows and sequence diagrams.
  await editor.newWorkspace('From XMI')
  const again = await editor.importXmi(xmi)
  await again.getByRole('button', { name: 'Close' }).click()
  await editor.expectNode(editor.element('Checkout'), 'InteractionUse')
  await expect(editor.element('Refund').getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveText(['Shop → Customer: refund()'])
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(3)
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.drillDown('Checkout')
  await expect(editor.interactionMessages).toHaveText(['pay()', 'paid'])
  expect(consoleErrors).toEqual([])
})
