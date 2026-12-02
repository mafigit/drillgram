import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J113 OCL constraints: docs/journeys.md#j113-ocl-constraints
// A constraint is a note on its element, `{inv: self.age >= 0}`; one an object breaks is a hint on
// that object, never a refused edit. One that does not parse says where.

const BROKEN = "Object 'p1' breaks an invariant of Class 'Person': self.age >= 0"
const UNPARSED = /^Constraint 'inv: self\.age >=' does not parse at line 1, column 17: /

test('J113 An invariant on a class: an object that breaks it gets a hint, fixing its slot clears it, and one that does not parse says where', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Person', { attributes: ['+age: Integer'] })

  // "Add constraint" on the class: its form says where what is typed does not parse, as it is typed.
  await editor.cardAction('Person', 'Add constraint')
  const form = page.getByRole('form', { name: 'New box' })
  const ocl = form.getByRole('textbox', { name: 'Constraint' })
  await ocl.fill('inv: self.age >=')
  await expect(ocl).toHaveAttribute('aria-invalid', 'true')
  await expect(form.getByTestId('constraint-problem')).toHaveText(/^Does not parse at line 1, column 17: .*the end/)
  await ocl.fill('inv: self.age >= 0')
  await expect(ocl).not.toHaveAttribute('aria-invalid', 'true')
  await expect(form.getByTestId('constraint-problem')).toHaveCount(0)
  await form.getByRole('button', { name: 'Add', exact: true }).click()

  // A note on the class, in braces, stuck on it.
  const constraint = editor.element('inv: self.age >= 0')
  await expect(constraint.getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
  await expect(editor.pinOf('inv: self.age >= 0')).toHaveAccessibleName('Stuck on Person')
  await expect(editor.key).toContainText('Constraint: {OCL} in a note')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // An object of the class with age = -1 breaks it: a hint on the object, nothing refused.
  await editor.addObjectOf('p1', 'Person', { age: '-1' })
  await expect(editor.hintMark('p1')).toHaveAccessibleName(`Hint: ${BROKEN}`)
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(editor.hints).toHaveText([BROKEN])
  await expect(editor.ruleSet('OCL')).toBeChecked()
  await page.keyboard.press('Escape')

  // Fixing the slot clears it.
  await editor.openEditForm('p1')
  const edit = page.getByRole('form', { name: 'Edit box' })
  await edit.getByRole('group', { name: 'Slots' }).getByRole('textbox', { name: 'Slot', exact: true }).first().fill('age = 30')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('inv: self.age >= 0').getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // Written to XMI: an owned rule of the class, its OCL an opaque expression.
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const person = [...readXmi(xmi).byId.values()].find((element) => element.attributes.name === 'Person' && element.attributes['xmi:type'] === 'uml:Class')!
  const rule = person.children.find((child) => child.local === 'ownedRule')
  expect(rule?.attributes['xmi:type']).toBe('uml:Constraint')
  const specification = rule!.children.find((child) => child.local === 'specification')!
  expect(specification.attributes['xmi:type']).toBe('uml:OpaqueExpression')
  expect(specification.children.map((child) => [child.local, child.text])).toEqual([['body', 'inv: self.age >= 0'], ['language', 'OCL']])

  // Saved as it was typed when it does not parse: the hint on the note says where it fails.
  await editor.openEditForm('inv: self.age >= 0')
  const again = page.getByRole('form', { name: 'Edit box' })
  await again.getByRole('textbox', { name: 'Constraint' }).fill('inv: self.age >=')
  await again.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('inv: self.age >=').getByTestId('constraint-text')).toHaveText('{inv: self.age >=}')
  await expect(editor.hintMark('inv: self.age >=')).toHaveAccessibleName(new RegExp(`^Hint: ${UNPARSED.source.slice(1)}`))
  await editor.openHints()
  await expect(editor.hints).toHaveText([UNPARSED])
  expect(consoleErrors).toEqual([])
})
