import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J111 A UML profile: docs/journeys.md#j111-a-uml-profile
test('J111 A profile with «Entity» extending Class and its tag table: String, applied to a class, its tag filled in, kept and written to XMI', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // A profile: a package of stereotypes, drawn as a folder, applied to the workspace from the start.
  const persistence = await editor.addShape('UML profile', 'Profile', 'Persistence')
  await expect(persistence.getByTestId('card-shape')).toHaveAttribute('data-shape', 'folder')
  await editor.openEditForm('Persistence')
  const profileForm = page.getByRole('form', { name: 'Edit box' })
  await expect(profileForm.getByRole('checkbox', { name: 'Applied to the workspace' })).toBeChecked()
  await profileForm.getByRole('button', { name: 'Cancel' }).click()

  // Its profile diagram: the profile opened, as any box is, in the notation of a profile.
  await editor.drillDown('Persistence')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML profile diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML profile', exact: true, selected: true })).toBeVisible()
  await expect.poll(() => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))).toEqual(['Add Profile', 'Add Stereotype', 'Add Metaclass'])
  await page.keyboard.press('Escape')

  // «Entity», a stereotype whose attributes are its tags, extends the metaclass Class.
  const entity = await editor.addClass('Entity', { attributes: ['table: String'], from: ['UML profile', 'Stereotype'] })
  await expect(entity.getByTestId('uml-keywords')).toHaveText('«stereotype»')
  await expect(entity.getByRole('list', { name: 'Attributes' })).toHaveText('table: String')
  const metaclass = await editor.addClass('Class', { from: ['UML profile', 'Metaclass'] })
  await expect(metaclass.getByTestId('uml-keywords')).toHaveText('«metaclass»')
  await editor.connectAs('Entity', 'Class', 'Extension')
  const extension = editor.umlRelationship('Extension')
  await expect(extension.getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'filled-triangle')
  await expect(editor.key).toContainText('Extension')

  // Applied to a class: its form offers «Entity», then the tag to fill in.
  await editor.backTo('Overview')
  await editor.addClass('Order', { attributes: ['-id: UUID'] })
  await editor.openEditForm('Order')
  const form = page.getByRole('form', { name: 'Edit box' })
  await form.getByRole('button', { name: 'Apply «Entity»' }).click()
  await expect(form.getByRole('textbox', { name: 'Stereotypes' })).toHaveValue('Entity')
  const tags = form.getByRole('group', { name: 'Tagged values of «Entity»' })
  await expect(tags.getByRole('textbox', { name: 'table' })).toHaveAttribute('placeholder', 'String')
  await tags.getByRole('textbox', { name: 'table' }).fill('orders')
  await form.getByRole('button', { name: 'Save' }).click()
  const order = editor.element('Order')
  await expect(order.getByTestId('uml-keywords')).toHaveText('«Entity»')
  await expect(order.getByRole('list', { name: 'Tagged values' })).toHaveText('table = orders')
  await expect(editor.key).toContainText('Tagged values')

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('Order').getByRole('list', { name: 'Tagged values' })).toHaveText('table = orders')
  await expect(editor.element('Order').getByTestId('uml-keywords')).toHaveText('«Entity»')

  // XMI: a profile of its own with its stereotype, extending Class, and its tag; Order an instance of it.
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const file = readXmi(xmi)
  const profile = file.root.children.find((child) => child.local === 'Profile' && child.attributes.name === 'Persistence')!
  const stereotype = profile.children.find((child) => child.attributes['xmi:type'] === 'uml:Stereotype')!
  expect(stereotype.attributes.name).toBe('Entity')
  expect(stereotype.children.filter((child) => child.local === 'ownedAttribute').map((child) => child.attributes.name)).toEqual(['base_Class', 'table'])
  const orderId = [...file.byId.values()].find((element) => element.attributes.name === 'Order')!.attributes['xmi:id']
  const instance = file.root.children.find((child) => child.local === 'Entity')!
  expect(instance.ns).toBe(profile.attributes.URI)
  expect(instance.attributes).toMatchObject({ base_Class: orderId, table: 'orders' })
  expect(consoleErrors).toEqual([])
})
