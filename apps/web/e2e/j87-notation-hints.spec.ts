import { test, expect } from './fixtures.ts'

// J87 Hints when a diagram breaks the rules of its notation: docs/journeys.md#j87-hints-when-a-diagram-breaks-the-rules-of-its-notation
// Soft: a hint is said, never an edit refused, never an error card. C4's rules check C4's shapes only.

const NO_TECHNOLOGY = "Container 'API' has no technology: C4 asks for one on every container"

test('J87 A container without a technology gets a hint, which the technology clears', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  // C4's shapes are in use: the count stands in the header, with nothing to say yet.
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.drillDown('Shop')
  await editor.addElement('Container', 'API', { description: 'Serves the shop' })

  // The container is there, with a marker on its card and the count in the header. Nothing refused.
  await expect(editor.element('API')).toBeVisible()
  await expect(editor.hintMark('API')).toBeVisible()
  await expect(editor.hintMark('API')).toHaveAccessibleName(`Hint: ${NO_TECHNOLOGY}`)
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)

  // The marker takes no gesture of the card: a double-click low on it, where a marker stood, still
  // writes its description (J44, J66), and the hints stay closed.
  const api = editor.element('API')
  await api.dblclick({ position: { x: 20, y: (await api.boundingBox())!.height - 12 } })
  await expect(api.getByRole('textbox', { name: 'Description' })).toBeVisible()
  await expect(editor.hintsPanel).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(api.getByRole('textbox', { name: 'Description' })).toHaveCount(0)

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

  // The technology clears it.
  await editor.openEditForm('API')
  const form = page.getByRole('form', { name: 'Edit container' })
  await form.getByRole('textbox', { name: 'Technology' }).fill('Go')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)
  await expect(editor.hints).toHaveCount(0)
  await expect(editor.hintsPanel).toContainText('No hints')
  expect(consoleErrors).toEqual([])
})

test('J87 A hint on a line opens the line, and one ignored here stays ignored after a reload', async ({ editor, page, consoleErrors }) => {
  const NO_LABEL = "Relationship 'Web' to 'API' has no label: C4 asks every relationship to say what it is for"
  const NO_PROTOCOL = "Relationship 'Web' to 'API' has no technology: C4 asks for the protocol between containers"
  await editor.open()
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

  // The hint opens the line's label to be typed.
  await editor.goToHint(NO_LABEL)
  const label = page.getByRole('textbox', { name: 'Relationship label' })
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
