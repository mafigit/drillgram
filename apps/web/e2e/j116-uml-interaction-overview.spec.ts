import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { CAMEO_OVERVIEW_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'
import type { XmlElement } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J116 A UML interaction overview diagram: docs/journeys.md#j116-a-uml-interaction-overview-diagram

test('J116 Two interaction uses behind a decision, each opening into its sequence diagram, kept and exported', async ({ editor, page, consoleErrors }) => {
  // Two sequence diagrams and an overview drawn by hand: WebKit takes its time over each.
  test.slow()
  await editor.open()

  // An interaction that is there: the sequence diagram "Refund".
  await editor.newSequenceDiagram('Refund')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'refund()')

  // The overview: a view of the Overview's own, drawn as an interaction overview. "Add shape" opens on its nodes.
  await page.getByRole('tab', { name: 'Structure', exact: true }).click()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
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

  // The nodes: control nodes as in an activity; "Checkout" names no interaction yet, "Refund" the one there.
  const library = 'UML interaction overview'
  await editor.addUmlShape(library, 'Initial Node', 'Start')
  await editor.addUmlShape(library, 'Decision Node', 'Paid?')
  await editor.addInteractionNode('Interaction Use', 'Checkout')
  await editor.addInteractionNode('Interaction Use', 'Refund', 'Refund')
  await editor.addUmlShape(library, 'Merge Node', 'Settled')
  await editor.addUmlShape(library, 'Activity Final Node', 'Done')
  await expect(editor.activityNode('Paid?')).toHaveAttribute('data-node', 'DecisionNode')
  // An interaction use is a frame with "ref" in its corner and the interaction's name in it.
  await expect(editor.interactionNode('Checkout')).toHaveAttribute('data-node', 'InteractionUse')
  await expect(editor.interactionNode('Checkout').getByTestId('frame-tag')).toHaveText('ref')
  await expect(editor.element('Checkout').getByText('Checkout', { exact: true })).toBeVisible()

  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.connectAs('Start', 'Paid?', 'Control flow')
  await editor.connectAs('Paid?', 'Checkout', 'Control flow', { guard: 'paid' })
  await editor.connectAs('Paid?', 'Refund', 'Control flow', { guard: 'else' })
  await editor.connectAs('Checkout', 'Settled', 'Control flow')
  await editor.connectAs('Refund', 'Settled', 'Control flow')
  await editor.connectAs('Settled', 'Done', 'Control flow')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(6)
  await expect(editor.key).toContainText('Interaction use: ref, opens into its sequence diagram')

  // Opening "Refund" shows the sequence diagram there is: no second one is made.
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  await editor.drillDown('Refund')
  await expect(tab('Refund')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()'])
  await expect(tab('Refund')).toHaveCount(1)

  // Opening "Checkout" the first time makes its sequence diagram, as opening a box makes the view inside it.
  await tab('Order process').click()
  await editor.drillDown('Checkout')
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  await expect(editor.interactionMessages).toHaveCount(0)
  await editor.addElement('Container', 'Cart')
  await editor.addElement('Container', 'Payments')
  await editor.addMessage('Cart', 'Payments', 'Synchronous call', 'pay()')
  // A ref fragment of a sequence diagram names an interaction the same way, and opens it as a node does.
  await editor.addRefFragment('Refund')
  await expect(editor.canvas.getByTestId('interaction-fragment')).toContainText('ref')
  await page.getByRole('button', { name: 'Open fragment ref Refund' }).click()
  await expect(tab('Refund')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()'])
  // From then on it opens that one.
  await tab('Order process').click()
  await editor.drillDown('Checkout')
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(tab('Checkout')).toHaveCount(1)
  await expect(editor.interactionMessages).toHaveText(['pay()'])

  // Kept over a reload.
  await tab('Order process').click()
  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML interaction overview diagram')
  await expect(editor.interactionNode('Refund')).toHaveAttribute('data-node', 'InteractionUse')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(6)
  // Zoomed out as before: on a tablet's screen the reloaded diagram reaches under the minimap.
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.drillDown('Checkout')
  await expect(editor.interactionMessages).toHaveText(['pay()'])

  // PlantUML writes it as an activity whose steps are the interaction uses.
  await tab('Order process').click()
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

test('J116 An inline interaction shows its messages in its frame and opens into its sequence diagram', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.newSequenceDiagram('Refund')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'refund()')
  await editor.addMessage('Customer', 'Shop', 'Reply', 'thanks')

  await page.getByRole('tab', { name: 'Structure', exact: true }).click()
  await editor.addView('Order process', { empty: true })
  await editor.setNotation('UML interaction overview diagram')
  await editor.addInteractionNode('Inline Interaction', 'Refund inline', 'Refund')
  await expect(editor.interactionNode('Refund inline')).toHaveAttribute('data-node', 'Interaction')
  await expect(editor.interactionNode('Refund inline').getByTestId('frame-tag')).toHaveText('sd')
  // The interaction drawn small in its frame: a line per message, from lifeline to lifeline.
  await expect(editor.interactionNode('Refund inline').getByTestId('inline-message')).toHaveText(['Shop → Customer: refund()', 'Customer → Shop: thanks'])
  await expect(editor.key).toContainText('Inline interaction: sd, its messages in its frame')

  // A message added to the interaction shows in the frame too.
  await page.getByRole('tab', { name: 'Refund', exact: true }).click()
  await editor.addMessage('Shop', 'Customer', 'Asynchronous message', 'receipt()')
  await page.getByRole('tab', { name: 'Order process', exact: true }).click()
  await expect(editor.interactionNode('Refund inline').getByTestId('inline-message')).toHaveCount(3)

  // The SVG and PlantUML write its lines too, as its frame shows them.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const lines = [...svg.matchAll(/<text [^>]*data-inline-message[^>]*>([^<]*)<\/text>/g)].map((found) => found[1])
  expect(lines).toEqual(['Shop → Customer: refund()', 'Customer → Shop: thanks', 'Shop → Customer: receipt()'])
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml).toContain(':sd Refund inline\\nShop → Customer: refund()\\nCustomer → Shop: thanks\\nShop → Customer: receipt();')

  // It opens into its sequence diagram, as an interaction use does.
  await editor.drillDown('Refund inline')
  await expect(page.getByRole('tab', { name: 'Refund', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['refund()', 'thanks', 'receipt()'])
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
  await expect(editor.interactionNode('Checkout')).toHaveAttribute('data-node', 'InteractionUse')
  await expect(editor.interactionNode('Refund')).toHaveAttribute('data-node', 'Interaction')
  await expect(editor.interactionNode('Refund').getByTestId('inline-message')).toHaveText(['Shop → Customer: refund()'])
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
  await expect(editor.interactionNode('Checkout')).toHaveAttribute('data-node', 'InteractionUse')
  await expect(editor.interactionNode('Refund').getByTestId('inline-message')).toHaveText(['Shop → Customer: refund()'])
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(3)
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.drillDown('Checkout')
  await expect(editor.interactionMessages).toHaveText(['pay()', 'paid'])
  expect(consoleErrors).toEqual([])
})
