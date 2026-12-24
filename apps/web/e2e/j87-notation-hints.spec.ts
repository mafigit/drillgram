import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J87 Hints when a diagram breaks the rules of its notation: docs/journeys.md#j87-hints-when-a-diagram-breaks-the-rules-of-its-notation
// Soft: a hint is said, never an edit refused, never an error card. C4's rules check C4's shapes only.

const NO_TECHNOLOGY = "Container 'API' has no technology: C4 asks for one on every container"

test('J87 A container without a technology gets a hint, which the technology clears', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // C4's rules check what stands on a view drawn in C4 (J128).
  await editor.setNotation('C4 diagram')
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  // C4's shapes are in use: the count stands in the header, with nothing to say yet: "No hints",
  // which it says in words too (J154: an empty room beside the bulb looked unfinished).
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  // Where the header has room for it (1024 px and wider): on a tablet the count stands with the
  // view's controls, its marker alone, its name in words for a screen reader.
  if (page.viewportSize()!.width >= 1024) await expect(editor.hintCount).toHaveText('No hints', { useInnerText: true })
  await editor.drillDown('Shop')
  await editor.addElement('Container', 'API', { description: 'Serves the shop' })

  // The container is there, with a marker on its card and the count in the header. Nothing refused.
  await expect(editor.element('API')).toBeVisible()
  await expect(editor.hintMark('API')).toBeVisible()
  await expect(editor.hintMark('API')).toHaveAccessibleName(`Hint: ${NO_TECHNOLOGY}`)
  // Beside the button that opens the card, on every canvas.
  expect(await editor.withinItsCard(editor.hintMark('API'))).toMatchObject({ left: 33, top: 7 })
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)

  // The marker takes no gesture of the card: a double-click low on it, where a marker stood, still
  // writes its description (J44, J66), and the hints stay closed.
  const api = editor.element('API')
  await api.dblclick({ position: { x: 20, y: (await api.boundingBox())!.height - 12 } })
  await expect(editor.writingOn(api).getByRole('textbox', { name: 'Description' })).toBeVisible()
  await expect(editor.hintsPanel).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(editor.writingOn(api).getByRole('textbox', { name: 'Description' })).toHaveCount(0)

  // The marker is small, its press is not: 24 px round its middle take it (WCAG 2.5.8), at full size.
  const zoom = await editor.zoom()
  const mark = (await editor.hintMark('API').boundingBox())!
  const hits = await page.evaluate(
    ({ x, y, reach }) => [[-reach, 0], [reach, 0], [0, -reach], [0, reach]].map(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!)?.closest('[aria-label^="Hint"]') != null),
    { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2, reach: 11 * zoom },
  )
  expect(hits).toEqual([true, true, true, true])

  // The count opens the hints: what is wrong and why.
  await editor.openHints()
  await expect(editor.hints).toHaveText([NO_TECHNOLOGY])
  await expect(editor.ruleSet('C4')).toBeChecked()
  // C4's shapes alone: UML's rules are not in use, and say nothing.
  await expect(editor.ruleSet('UML')).toHaveCount(0)

  // A hint opens its view and selects its card.
  await editor.backTo('Overview')
  await expect(editor.element('API')).toHaveCount(0)
  await editor.goToHint(NO_TECHNOLOGY)
  await expect(editor.title).toHaveText('Shop')
  await expect(editor.element('API').getByTestId('resize-top-left')).toBeVisible()

  // Escape closes the hints, as it closes the other panels over the canvas.
  await page.keyboard.press('Escape')
  await expect(editor.hintsPanel).toHaveCount(0)
  await editor.openHints()

  // The technology clears it: the hint opens the form to put it right.
  await editor.hintsPanel.getByRole('button', { name: 'Open its form' }).click()
  const form = page.getByRole('form', { name: 'Edit container' })
  await form.getByRole('textbox', { name: 'Technology' }).fill('Go')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)
  await expect(editor.hints).toHaveCount(0)
  await expect(editor.hintsPanel).toContainText('No hints')
  expect(consoleErrors).toEqual([])
})

test('J87 The count of hints changes, and no button beside it moves', async ({ editor, page, consoleErrors }) => {
  // Where every button of the header and of the view's controls stands, by its name.
  const places = async () => {
    const buttons = [...(await page.getByRole('banner').getByRole('button').all()), editor.modelViewsButton]
    const boxes = await Promise.all(buttons.map(async (button) => [(await button.getAttribute('aria-label')) ?? (await button.innerText()), await button.boundingBox()] as const))
    return Object.fromEntries(boxes.filter(([name, box]) => box !== null && !/^(\d+ hints?|No hints|Hints off)$/.test(name)))
  }
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  const before = await places()
  // A press meant for History landed on Redo when the count came in a moment later (J61, #45).
  await editor.addElement('Software System', 'Payments')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  expect(await places()).toEqual(before)
  await editor.addElement('Software System', 'Billing')
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  expect(await places()).toEqual(before)
  expect(consoleErrors).toEqual([])
})

test('J87 The count opens the hints though it changes under the press', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  await editor.addElement('Software System', 'Payments')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  // Pressed, and before it is let go the count changes under the pointer, as a hint that waited
  // for an edit to end comes in: an undo here. WebKit took no press at all when the words of the
  // count were written anew between the two (#46): the hints did not open.
  const count = (await editor.hintCount.boundingBox())!
  await page.mouse.move(count.x + count.width / 2, count.y + count.height / 2)
  await page.mouse.down()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await page.mouse.up()
  await expect(editor.hintsPanel).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J87 A hint on a line opens the line, and one ignored here stays ignored after a reload', async ({ editor, page, consoleErrors }) => {
  const NO_LABEL = "Relationship 'Web' to 'API' has no label: C4 asks every relationship to say what it is for"
  const NO_PROTOCOL = "Relationship 'Web' to 'API' has no technology: C4 asks for the protocol between containers"
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  await editor.drillDown('Shop')
  await editor.addElement('Container', 'Web', { description: 'Shows the shop', technology: 'Vue' })
  await editor.addElement('Container', 'API', { description: 'Serves the shop', technology: 'Go' })
  await editor.connect('Web', 'API')
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Escape')

  // Two hints on the line, one marker for both.
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  await expect(editor.hintMarks).toHaveCount(1)
  await expect(editor.relationships.getByRole('button', { name: /^2 hints: / })).toBeVisible()
  await editor.openHints()
  await expect(editor.hints).toHaveText([NO_LABEL, NO_PROTOCOL])

  // Its pencil opens the line's form, as a card's hint opens the card's.
  await editor.editHint(NO_LABEL)
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await label.press('Escape')
  await expect(label).toHaveCount(0)
  if ((await editor.hintsPanel.count()) === 0) await editor.openHints()

  // The hint opens the line's label to be typed.
  await editor.goToHint(NO_LABEL)
  await expect(label).toBeVisible()
  await label.fill('Calls')
  await label.press('Enter')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.hints).toHaveText([NO_PROTOCOL])

  // Ignored here: gone from the line, the count and the list, and so after a reload.
  await editor.ignoreHint(NO_PROTOCOL)
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)
  await page.reload()
  await expect(editor.relationship('Calls')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)

  // It is a change like any: the history says it, and undo brings the hint back.
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Ignored a hint on the connection "Web" to "API"/)
  await editor.undo()
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  expect(consoleErrors).toEqual([])
})

test('J87 Plain boxes get no hints, and the C4 rules can be switched off', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Box', 'Web')
  await editor.addElement('Box', 'API')
  await editor.connect('Web', 'API')
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Escape')
  await expect(editor.relationships).toHaveCount(1)
  // No notation in use: nothing to check, no count.
  await expect(editor.hintCount).toHaveCount(0)

  // A container of C4 beside them: hints on it alone.
  await editor.addElement('Container', 'Queue')
  await expect(editor.hintCount).toHaveAccessibleName('3 hints')
  await expect(editor.hintMark('Queue')).toHaveAccessibleName(/^3 hints: /)
  await expect(editor.hintMarks).toHaveCount(1)
  await expect(editor.hintMark('Web')).toHaveCount(0)
  await expect(editor.hintMark('API')).toHaveCount(0)

  // Switched off, the rule set says nothing, and so after a reload; switched on, it speaks again.
  await editor.openHints()
  await expect(editor.hints).toHaveCount(3)
  await editor.ruleSet('C4').click()
  await expect(editor.ruleSet('C4')).not.toBeChecked()
  await expect(editor.hintCount).toHaveAccessibleName('Hints off')
  await expect(editor.hintMarks).toHaveCount(0)
  await expect(editor.hints).toHaveCount(0)
  await page.reload()
  await expect(editor.element('Queue')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('Hints off')
  await expect(editor.hintMarks).toHaveCount(0)
  await editor.openHints()
  await editor.ruleSet('C4').click()
  await expect(editor.ruleSet('C4')).toBeChecked()
  await expect(editor.hintCount).toHaveAccessibleName('3 hints')
  await expect(editor.hintMark('Queue')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J87 A cycle of generalizations gets a hint on each class in it, which breaking the cycle clears', async ({ editor, consoleErrors }) => {
  const PARTY = "Class 'Party' is its own ancestor, through 'Customer': UML allows no cycle of generalizations"
  const CUSTOMER = "Class 'Customer' is its own ancestor, through 'Party': UML allows no cycle of generalizations"
  await editor.open()
  await editor.setNotation('UML class diagram')
  await editor.addClass('Party', { attributes: ['+name: String'] })
  await editor.addClass('Customer', { attributes: ['-email: String'] })
  await editor.connectAs('Customer', 'Party', 'Generalization')
  // UML's shapes are in use, well formed: the count, with nothing to say.
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // Back the other way: a cycle. Said on both classes, nothing refused.
  await editor.connectAs('Party', 'Customer', 'Generalization', { label: 'loops back' })
  await expect(editor.umlRelationship('Generalization')).toHaveCount(2)
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  await expect(editor.hintMark('Party')).toHaveAccessibleName(`Hint: ${PARTY}`)
  await expect(editor.hintMark('Customer')).toHaveAccessibleName(`Hint: ${CUSTOMER}`)
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(editor.hints).toHaveText([PARTY, CUSTOMER])
  // UML's rules alone: no C4 shape is in use.
  await expect(editor.ruleSet('UML')).toBeChecked()
  await expect(editor.ruleSet('C4')).toHaveCount(0)

  // Broken: both hints go, in the markers, the count and the list.
  await editor.deleteRelationship('loops back')
  await expect(editor.umlRelationship('Generalization')).toHaveCount(1)
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)
  await expect(editor.hints).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** The hint that says this, in the panel: exactly one. */
const hintSaying = (editor: { hints: Locator }, text: string) => editor.hints.filter({ hasText: text })

test('J87 An association between two actors, and an include from an actor, get a hint on their lines', async ({ editor, page, consoleErrors }) => {
  const ACTORS = "Association 'Clerk' to 'Manager' joins Actor 'Clerk' to Actor 'Manager': UML associates an actor with use cases, components and classes only"
  const INCLUDE = "Include 'Clerk' to 'Pay' joins Actor 'Clerk', which is no use case: UML's include joins two use cases"
  await editor.open()
  await editor.setNotation('UML use case diagram')
  await editor.addShape('UML', 'Actor', 'Clerk')
  await editor.addShape('UML', 'Use Case', 'Pay')
  await editor.addShape('UML', 'Actor', 'Manager')
  await editor.connectAs('Clerk', 'Manager', 'Association')
  await editor.connectAs('Clerk', 'Pay', 'Include')

  // Nothing refused: both lines are there, each with its marker.
  // The actors are C4's persons too, but on a view in UML: C4's rules say nothing of them (J128).
  await expect(editor.umlRelationship('Association').getByRole('button', { name: ACTORS })).toBeVisible()
  await expect(editor.umlRelationship('Include').getByRole('button', { name: INCLUDE })).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(hintSaying(editor, ACTORS)).toHaveCount(1)
  await expect(hintSaying(editor, INCLUDE)).toHaveCount(1)

  // The include gone, its hint goes; the association's stays.
  // The panel closed again (the count shuts it), the whole diagram in view.
  await editor.hintCount.click()
  await expect(editor.hintsPanel).toHaveCount(0)
  await page.getByRole('button', { name: 'Fit to screen' }).click()
  await editor.deleteRelationship('«include»')
  await expect(editor.umlRelationship('Include')).toHaveCount(0)
  await editor.openHints()
  await expect(hintSaying(editor, INCLUDE)).toHaveCount(0)
  await expect(hintSaying(editor, ACTORS)).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J87 Ports and connectors that UML would not draw so get hints: a port on an interface, an interface that is a component, an assembly of other interfaces, a delegation across no border, a connector to an actor', async ({ editor, page, consoleErrors }) => {
  const ON_INTERFACE = "Port 'plug' is on Interface 'IOrders': UML gives ports to classes, components and nodes, and shows them on parts"
  const NO_INTERFACE = "Port 'api' provides 'Checkout', which is Component 'Checkout', no interface: UML provides and requires interfaces only"
  const ASSEMBLY = "Connector 'out' to 'api' is an assembly of 'out', which requires 'IOrders', and 'api', which provides 'Checkout': UML's assembly joins an interface required to the same interface provided"
  const DELEGATION = "Connector 'plug' to 'out' is a delegation that crosses no border: UML's delegation joins a port of a box to a part or port inside that box"
  const TO_ACTOR = "Connector 'out' to 'Clerk' ends at Actor 'Clerk', which is no part or port: UML's connector joins parts and ports, or the components that stand for them"
  await editor.open()
  await editor.setNotation('UML component diagram')
  await editor.addShape('UML component', 'Component', 'Checkout')
  await editor.addShape('UML component', 'Component', 'Billing')
  await editor.addShape('UML component', 'Interface', 'IOrders')
  await editor.addShape('UML', 'Actor', 'Clerk')
  await editor.addPort('Checkout', 'out', { required: 'IOrders' })
  await editor.addPort('Billing', 'api', { provided: 'Checkout' })
  await editor.addPort('IOrders', 'plug')
  await editor.connectAs('out', 'api', 'AssemblyConnector')
  await editor.connectAs('plug', 'out', 'DelegationConnector', { label: 'hands on' })
  await editor.connectAs('out', 'Clerk', 'Connector')

  await expect(editor.umlRelationship('Connector')).toHaveCount(3)
  await expect(editor.hintMark('plug')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  for (const said of [ON_INTERFACE, NO_INTERFACE, ASSEMBLY, DELEGATION, TO_ACTOR]) await expect(hintSaying(editor, said)).toHaveCount(1)

  // The delegation gone, its hint goes; the others stay.
  // The panel closed again (the count shuts it), the whole diagram in view.
  await editor.hintCount.click()
  await expect(editor.hintsPanel).toHaveCount(0)
  await page.getByRole('button', { name: 'Fit to screen' }).click()
  await editor.deleteRelationship('hands on')
  await expect(editor.umlRelationship('Connector')).toHaveCount(2)
  await editor.openHints()
  await expect(hintSaying(editor, DELEGATION)).toHaveCount(0)
  await expect(hintSaying(editor, ASSEMBLY)).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J87 An object of a class that is not there, a slot of another type and a link of no association get hints; so does «device» on an execution environment', async ({ editor, consoleErrors }) => {
  const NOT_OF_TYPE = "Object 'order1' has 'total = 4.5', which is no Integer, the type of 'total': UML wants a value of the attribute's type"
  const NO_CLASS = "Object 'ann' is of 'Customer', which the workspace has no classifier of: UML's object is an instance of a classifier"
  const NO_ASSOCIATION = "Link 'ann' to 'order1' names no association: UML's link is an instance of an association"
  const DEVICE = "Execution Environment 'JVM' has «device»: UML's device is a node of hardware, so «device» goes on a node only"
  await editor.open()
  await editor.setNotation('UML object diagram')
  await editor.addClass('Order', { attributes: ['+total: Integer'] })
  await editor.addObjectOf('order1', 'Order', { total: '4.5' })
  await editor.addObjectOf('ann', 'Customer', {})
  await editor.connectAs('ann', 'order1', 'Link')
  await expect(editor.element('order1').getByRole('list', { name: 'Slots' }).getByRole('listitem')).toHaveText(['total = 4.5'])
  await expect(editor.hintMark('order1')).toHaveAccessibleName(`Hint: ${NOT_OF_TYPE}`)
  await expect(editor.hintMark('ann')).toHaveAccessibleName(`Hint: ${NO_CLASS}`)
  await expect(editor.umlRelationship('Link').getByRole('button', { name: `Hint: ${NO_ASSOCIATION}` })).toBeVisible()
  await expect(editor.errors).toHaveCount(0)

  // The class the object names: its hint goes.
  await editor.addClass('Customer', { attributes: ['+name: String'] })
  await expect(editor.hintMark('ann')).toHaveCount(0)

  // A deployment diagram: «device» goes on a node, not on an execution environment.
  await editor.addView('Hardware', { empty: true })
  await editor.setNotation('UML deployment diagram')
  await editor.addUmlShape('UML deployment', 'Node', 'Till', { stereotypes: 'device' })
  await editor.addUmlShape('UML deployment', 'Execution Environment', 'JVM', { stereotypes: 'device' })
  await expect(editor.element('Till').getByTestId('uml-keywords')).toContainText('«device»')
  await editor.openHints()
  await expect(hintSaying(editor, DEVICE)).toHaveCount(1)
  await expect(hintSaying(editor, "'Till' has «device»")).toHaveCount(0)
  await expect(hintSaying(editor, NOT_OF_TYPE)).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J87 An interaction overview gets hints: nodes that name no interaction yet, a decision without guards, a flow back into the initial node', async ({ editor, page, consoleErrors }) => {
  const CHECKOUT = "Interaction Use 'Checkout' names no interaction yet: UML's node of an interaction overview stands for an interaction; opening it makes one"
  const GUARDS = "Decision Node 'Paid' has 2 flows going out without a guard: UML then takes any of them; give each a guard, one of them else"
  const INITIAL = "Initial Node 'Start' has a flow coming in: UML's initial node starts flows and takes none"
  await editor.open()
  await editor.setNotation('UML interaction overview diagram')
  const library = 'UML interaction overview'
  await editor.addUmlShape(library, 'Initial Node', 'Start')
  await editor.addUmlShape(library, 'Decision Node', 'Paid')
  await editor.addInteractionNode('Interaction Use', 'Checkout')
  await editor.addInteractionNode('Interaction Use', 'Refund')
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.connectAs('Start', 'Paid', 'Control flow')
  await editor.connectAs('Paid', 'Checkout', 'Control flow')
  await editor.connectAs('Paid', 'Refund', 'Control flow')
  await editor.connectAs('Refund', 'Start', 'Control flow', { label: 'again' })
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(4)
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  for (const said of [CHECKOUT, GUARDS, INITIAL]) await expect(hintSaying(editor, said)).toHaveCount(1)

  // Opened, "Checkout" gets its interaction, and its hint goes; the flow back gone, so does the initial node's.
  await editor.drillDown('Checkout')
  await expect(page.getByRole('tab', { name: 'Checkout', exact: true })).toHaveAttribute('aria-selected', 'true')
  await editor.views.first().click()
  await editor.deleteRelationship('again')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(3)
  await expect(editor.hintsPanel).toBeVisible()
  await expect(hintSaying(editor, CHECKOUT)).toHaveCount(0)
  await expect(hintSaying(editor, INITIAL)).toHaveCount(0)
  await expect(hintSaying(editor, GUARDS)).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})
