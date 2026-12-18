import { test, expect } from './fixtures.ts'

// J162 Imports, examples and courses in the editor: docs/journeys.md#j162-imports-examples-and-courses-in-the-editor
// Import's entries in groups, the examples as diagrams, "Courses" by that name, and a course's
// empty canvas that leaves the lesson the lead.

test('J162 Import groups its entries, the examples show their diagrams, and the courses are called courses', async ({ page, editor, consoleErrors }) => {
  await editor.open()

  // Import's entries come in groups, each with its name; XMI and SysML v2 stay last (J117). A drawing
  // of Excalidraw comes from another tool, as a Miro board does (J180). PlantUML is a text, after D2
  // (J187); Mermaid and D2 say they read more than our own export (J185, J186).
  await editor.fileMenu(['Import'])
  const imports = page.getByRole('menu').last()
  await expect(imports.getByRole('group', { name: 'Text' }).getByRole('menuitem')).toHaveText([
    'MermaidC4, flowchart, class, state, sequence',
    'D2Written by any tool',
    /^PlantUML/,
    /^Docker Compose/,
  ])
  await expect(imports.getByRole('group', { name: 'Examples and workspaces' }).getByRole('menuitem').first()).toContainText('Examples')
  await expect(imports.getByRole('group', { name: 'From other tools' }).getByRole('menuitem')).toHaveText([/^Miro/, /^Excalidraw/, /^draw.io/, /^XMI/, /^SysML v2/])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // The examples show their diagram.
  await editor.fileMenu(['Import', 'Examples'])
  const examples = page.getByRole('dialog', { name: 'Examples' })
  await expect(examples.getByRole('article', { name: 'Bookshop' }).getByRole('img', { name: 'Bookshop: its Overview' })).toBeVisible()
  await page.keyboard.press('Escape')

  // More offers "Courses" beside the tour (J168), which opens the courses; the About card's list has its marks.
  await editor.workspace.click()
  await expect(page.getByRole('menuitem', { name: 'Learn' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Courses' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Courses' }).click()
  const courses = page.getByRole('dialog', { name: 'Courses' })
  await expect(courses).toBeVisible()
  await expect(courses.getByRole('article', { name: 'How courses work' })).toContainText('About 3 minutes')
  await courses.getByRole('button', { name: 'About The C4 model' }).click()
  // The innermost list of names: the About card's own, inside the list of courses.
  const list = courses.getByRole('list').filter({ hasText: 'Grady Booch' }).last()
  await expect(list).toBeVisible()
  expect(await list.evaluate((element) => getComputedStyle(element).listStyleType)).toBe('disc')
  expect(consoleErrors).toEqual([])
})

test("J162 The empty canvas of a course's own module leaves the lesson the lead, and a sort quiz says how to sort", async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial('How courses work')

  // A sort quiz says how its cards are sorted, in the words of the device: a tap on a touch screen, a click elsewhere.
  const press = test.info().project.use.hasTouch ? 'tap' : 'click'
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Who uses it' }).click()
  await editor.lessonPress('Jump')
  await editor.lessonPress('Next')
  await editor.lessonPress('Continue anyway')
  await expect(editor.lessonStep).toHaveText('Sort the boxes')
  await expect(editor.lesson).toContainText(`Drag each card onto its group, or ${press} a card and then its group.`)

  // The module of one's own: an empty canvas that offers no example and no tour beside the lesson.
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to A diagram of your own' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonStep).toHaveText('A system you know')
  const start = page.getByRole('group', { name: 'Start' })
  await expect(start.getByRole('button')).toHaveText(['Add your first box'])
  expect(consoleErrors).toEqual([])
})
