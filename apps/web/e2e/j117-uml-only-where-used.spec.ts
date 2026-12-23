import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { MODEL_VIEWS, type DiagramEditor } from './pages/editor.ts'

/** What the card form, the line form, the card's menu, "Model views" and File ▸ Export offer of UML. */
async function umlOffered(page: Page, editor: DiagramEditor): Promise<Record<string, boolean>> {
  const shown = async (locator: Locator) => (await locator.count()) > 0
  await editor.openEditForm('Customer')
  const form = page.getByRole('form', { name: 'Edit person' })
  // What it is in UML waits under "Style", when there is anything to style.
  if ((await form.getByRole('button', { name: 'Style', exact: true }).count()) > 0) await editor.openBoxStyle(form)
  const card = await shown(form.getByRole('combobox', { name: 'UML' }))
  await form.getByRole('button', { name: 'Cancel' }).click()
  await editor.openRelationshipForm('Uses')
  await editor.openLineStyle()
  await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Line' })).toBeVisible()
  const line = await shown(page.getByRole('combobox', { name: 'UML relationship' }))
  const lineConstraint = await shown(page.getByRole('button', { name: 'Add constraint' }))
  await page.keyboard.press('Escape')
  await editor.element('Shop').click()
  await editor.element('Shop').getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Where used' })).toBeVisible()
  const port = await shown(page.getByRole('menuitem', { name: 'Add port', exact: true }))
  const cardConstraint = await shown(page.getByRole('menuitem', { name: 'Add constraint', exact: true }))
  await page.keyboard.press('Escape')
  await editor.modelViewsButton.click()
  for (const name of MODEL_VIEWS) await expect(editor.modelViewEntry(name), name).toBeVisible()
  const sequence = await shown(editor.modelViewEntry('New sequence diagram'))
  await page.keyboard.press('Escape')
  await editor.fileMenu(['Export'])
  await expect(page.getByRole('menuitem', { name: 'PNG' })).toBeVisible()
  const xmi = await shown(page.getByRole('menuitem', { name: 'XMI' }))
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  return { card, line, lineConstraint, port, cardConstraint, sequence, xmi }
}

const NONE = { card: false, line: false, lineConstraint: false, port: false, cardConstraint: false, sequence: false, xmi: false }
const ALL = { card: true, line: true, lineConstraint: true, port: true, cardConstraint: true, sequence: true, xmi: true }

// J117 UML only where it is in use: docs/journeys.md#j117-uml-only-where-it-is-in-use
test('J117 A C4 view and free drawing show no UML; a UML notation brings it, and a box that is UML keeps its fields', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The notation picker: any shapes or C4, and UML's folded under "UML…" while the workspace uses no UML.
  await editor.notation.click()
  await expect(editor.notation).toHaveAttribute('title', 'Notation: C4, UML or any shapes')
  const picker = page.getByRole('radiogroup', { name: 'Notation' })
  await expect(picker.getByRole('radio')).toHaveText(['Any shapes', 'C4 diagram'])
  await expect(picker.getByRole('radio', { name: 'Any shapes' })).toBeChecked()
  const umlFold = picker.getByRole('button', { name: 'UML…' })
  await expect(umlFold).toHaveAttribute('aria-expanded', 'false')
  await umlFold.click()
  const uml = picker.getByRole('group', { name: 'UML' })
  await expect(uml.getByRole('radio').first()).toHaveText('UML class diagram')
  await expect(uml.getByRole('button').last()).toHaveText('New sequence diagram…')
  await page.keyboard.press('Escape')

  // A C4 view: the forms, the card's menu, "Model views" and the export say nothing of UML.
  await editor.setNotation('C4 diagram')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.connect('Customer', 'Shop', 'Uses')
  expect(await umlOffered(page, editor)).toEqual(NONE)
  // Nor does a new box's form.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await editor.pickLibrary('C4')
  await page.getByRole('button', { name: 'Add Container', exact: true }).click()
  await editor.openBoxStyle(page.getByRole('form', { name: 'New container' }))
  await expect(page.getByRole('form', { name: 'New container' }).getByRole('combobox', { name: 'Shape' })).toBeVisible()
  await expect(page.getByRole('form', { name: 'New container' }).getByRole('combobox', { name: 'UML' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Free drawing, in no notation: the same.
  await editor.setNotation('Any shapes')
  expect(await umlOffered(page, editor)).toEqual(NONE)
  // Importing is choosing UML on purpose: XMI is there, last but SysML v2 (J141), which is chosen on purpose too.
  await editor.fileMenu(['Import'])
  const imports = page.getByRole('menu').last().getByRole('menuitem')
  await expect(imports.nth(-2)).toContainText('XMI')
  await expect(imports.last()).toContainText('SysML v2')
  await page.keyboard.press('Escape')

  // Picking a UML notation brings it all.
  await editor.setNotation('UML class diagram')
  expect(await umlOffered(page, editor)).toEqual(ALL)
  // None is said in words: "UML kind: none", on a line as on a box.
  await editor.openRelationshipForm('Uses')
  await editor.openLineStyle()
  await expect(page.getByRole('combobox', { name: 'UML relationship' }).locator('option').first()).toHaveText('UML kind: none')
  await page.keyboard.press('Escape')

  // Customer made a class; back in C4 its form keeps what it is in UML, so does the line from it,
  // and the workspace, using UML now, keeps XMI and "New sequence diagram". Shop, no UML, says nothing.
  await editor.openEditForm('Customer')
  const form = page.getByRole('form', { name: 'Edit person' })
  await editor.openBoxStyle(form)
  await expect(form.getByRole('combobox', { name: 'UML' }).locator('option').first()).toHaveText('UML kind: none')
  await form.getByRole('combobox', { name: 'UML' }).selectOption('Class')
  await form.getByRole('button', { name: 'Save' }).click()
  // The workspace uses UML now: the picker shows UML's choices unfolded.
  await editor.notation.click()
  await expect(page.getByRole('radiogroup', { name: 'Notation' }).getByRole('button', { name: 'UML…' })).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await editor.setNotation('C4 diagram')
  expect(await umlOffered(page, editor)).toEqual({ ...ALL, port: false, cardConstraint: false })

  // Locked, a new sequence diagram is not offered: it changes the workspace.
  await editor.toggleLock()
  await editor.modelViewsButton.click()
  await expect(editor.modelViewEntry('Dependency matrix')).toBeVisible()
  await expect(editor.modelViewEntry('New sequence diagram')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J117 A first sequence diagram comes from the notation picker, in a workspace with no UML', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.modelViewsButton.click()
  await expect(editor.modelViewEntry('Dependency matrix')).toBeVisible()
  await expect(editor.modelViewEntry('New sequence diagram')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await editor.notation.click()
  await editor.pickNotation('New sequence diagram…')
  const form = page.getByRole('form', { name: 'New sequence diagram' })
  await expect(form.getByRole('textbox', { name: 'Title' })).toBeFocused()
  // The view keeps its notation: picking it only asked for the new view.
  await expect(editor.notation).toHaveAccessibleName('Notation')
  await form.getByRole('textbox', { name: 'Title' }).fill('Checkout')
  await form.getByRole('button', { name: 'Add sequence diagram' }).click()
  await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  await expect(editor.views.last()).toContainText('Checkout')
  expect(consoleErrors).toEqual([])
})

test('J117 On a UML view a new line\'s form opens on its UML relationship; on a C4 view its Style waits', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Shop')
  await editor.element('Customer').getByTestId('connection-handle').dragTo(editor.element('Shop'))
  const style = page.getByRole('button', { name: 'Style', exact: true })
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toBeFocused()
  await expect(style).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.type('Uses')
  await page.keyboard.press('Enter')

  // On a UML view what kind of relationship a line is comes first: its Style is open, the kind at hand.
  await editor.setNotation('UML class diagram')
  await editor.addClass('Order')
  await editor.addClass('Invoice')
  await editor.element('Order').getByTestId('connection-handle').dragTo(editor.element('Invoice'))
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toBeFocused()
  await expect(style).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('combobox', { name: 'UML relationship' })).toBeVisible()
  await page.getByRole('combobox', { name: 'UML relationship' }).selectOption('Realization')
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Enter')
  await expect(await editor.drawn(editor.umlRelationship('Realization'))).toBeVisible()
  // Not remembered as the learner's own choice: the C4 line's form still opens without it.
  await editor.setNotation('C4 diagram')
  await editor.openRelationshipForm('Uses')
  await expect(style).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})
