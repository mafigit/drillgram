import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

/** A small model of our own: a package with two definitions, one of them with a part and a port. */
const ARM = `package Arms {
    port def Power;
    part def Motor {
        port pwr : ~Power;
    }
    part def Arm {
        part motor : Motor;
    }
}
`

// J175 An import and an undo say what they did: docs/journeys.md#j175-an-import-and-an-undo-say-what-they-did
test('J175 A workspace made from an example starts there: undo takes the changes after it, never the example', async ({ page, editor, consoleErrors }) => {
  const home = new Home(page)
  await home.open()
  await home.start.getByRole('button', { name: /Bookshop/ }).click()
  await expect(editor.cards).toHaveCount(22)

  // Nothing to undo: the example is where this workspace starts, and Undo says so by being off.
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  await editor.canvas.click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.cards).toHaveCount(22)

  // A change after it is undone as ever, and then the example is still there.
  await editor.addElement('Software System', 'Gift Cards')
  await expect(editor.cards).toHaveCount(23)
  await editor.undo()
  await expect(editor.cards).toHaveCount(22)
  await expect(undo).toBeDisabled()
  expect(consoleErrors).toEqual([])
})

test('J175 The header stands still while the count of hints comes and goes', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  // The bookshop loaded into this workspace brings C4's rules, and the count of hints with them;
  // undoing it takes them away.
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.cards).toHaveCount(22)
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const at = async () => (await undo.boundingBox())!.x
  // Where the header has room for it: on a tablet the count stands with the view's controls.
  const counted = await editor.hintCount.isVisible()
  const before = await at()
  await editor.undo()
  await expect(editor.cards).toHaveCount(0)
  await expect(editor.hintCount).toHaveCount(0)
  expect(await at(), counted ? 'the count gone, the header as it was' : 'no count in the header').toBe(before)
  await editor.redo()
  await expect(editor.cards).toHaveCount(22)
  expect(await at()).toBe(before)
  expect(consoleErrors).toEqual([])
})

test('J175 A SysML model that comes in says what it brought, with its Undo; text that is no SysML is told so', async ({ page, editor, consoleErrors }) => {
  await editor.open()

  // A model, said as one: the dialog names it so.
  const field = await editor.openImport('SysML v2')
  const dialog = page.getByRole('dialog', { name: 'Import SysML v2' })
  await expect(dialog).toContainText('Paste the model or open a file')
  const importModel = dialog.getByRole('button', { name: 'Import model', exact: true })

  // Words that are no SysML at all: said in plain words, not the parser's; nothing comes in.
  await field.fill('Hello world, this is my robot.')
  await importModel.click()
  const problem = dialog.getByRole('alert')
  await expect(problem).toContainText('does not read as SysML v2')
  await expect(problem).not.toContainText('Expected')
  await expect(field).toHaveValue('Hello world, this is my robot.')
  await expect(editor.cards).toHaveCount(0)

  // A model comes in and says what it brought, with an Undo that takes it all back.
  await field.fill(ARM)
  await importModel.click()
  await expect(dialog).toHaveCount(0)
  await expect(editor.element('Arms')).toBeVisible()
  await expect(editor.changeNote).toHaveText(/^Imported \d+ elements? and \d+ connections? from SysML v2$/)
  await editor.changeNoteUndo.click()
  await expect(editor.element('Arms')).toHaveCount(0)
  await expect(editor.cards).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
