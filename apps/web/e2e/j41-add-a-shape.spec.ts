import { test, expect } from './fixtures.ts'

type Box = { x: number; y: number; width: number; height: number }

// J41 Add a shape from a library: docs/journeys.md#j41-add-a-shape-from-a-library
test('J41 "Add shape" offers each library on a tab; C4 is one of them', async ({ editor, consoleErrors }) => {
  await editor.open()
  await expect(editor.title).toHaveText('Overview')

  // The libraries. Every shape goes on every diagram: no kind says what lives in what. A few on
  // tabs, Basic and C4 first; the others under "More libraries", and one picked there stays near.
  const tabs = editor.page.getByRole('tablist', { name: 'Shape libraries' }).getByRole('tab')
  await editor.page.getByRole('button', { name: 'Add shape' }).click()
  await expect(tabs).toHaveText(['Basic', 'C4'])
  // "More libraries" says whether it shows them all, and takes them away again.
  const more = editor.page.getByRole('button', { name: 'More libraries' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  // UML's libraries, then SysML's, last, after the clouds: C4 and free drawing come first (J117).
  const ALL = ['Basic', 'Flowchart', 'C4', 'Code', 'Network', 'AWS', 'Azure', 'Google Cloud', 'Kubernetes', 'Cloudflare', 'UML', 'UML state', 'UML activity', 'UML component', 'UML deployment', 'UML profile', 'UML interaction overview', 'SysML', 'SysML action', 'SysML state']
  await expect(tabs).toHaveText(ALL)
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await more.click()
  await expect(tabs).toHaveText(['Basic', 'C4'])
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(tabs).toHaveText(ALL)
  await editor.page.getByRole('tab', { name: 'Kubernetes' }).click()
  await editor.page.keyboard.press('Escape')
  await editor.page.getByRole('button', { name: 'Add shape' }).click()
  await expect(tabs).toHaveText(['Basic', 'C4', 'Kubernetes'])
  await editor.page.getByRole('tab', { name: 'C4' }).click()
  const labels = () => editor.page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  // The device (#51) last: hardware of our own drawing, a container drawn as a device.
  const C4 = ['Add Person', 'Add Software System', 'Add Container', 'Add Component', 'Add Infrastructure Node', 'Add Deployment Node', 'Add Device']
  await expect.poll(labels).toEqual(C4)
  await editor.page.keyboard.press('Escape')

  // A plain box: a name and a description, no kind on its card. It opens like any box.
  const idea = await editor.addElement('Box', 'Idea', { description: 'Something to try' })
  await expect(idea).toContainText('Something to try')
  await expect(idea.getByTestId('card-type')).toHaveCount(0)
  await expect(idea.getByRole('button', { name: 'Open' })).toHaveCount(1)
  await expect(editor.key).toContainText('Box')

  // A C4 element beside it, with its kind on the card; inside it the same shapes are offered.
  const shop = await editor.addElement('Software System', 'Online Shop')
  await expect(shop.getByTestId('card-type')).toHaveText('Software system')
  await editor.connect('Idea', 'Online Shop', 'Shapes')
  await expect(editor.relationship('Shapes')).toBeVisible()
  await editor.drillDown('Online Shop')
  await editor.page.getByRole('button', { name: 'Add shape' }).click()
  await editor.page.getByRole('tab', { name: 'C4' }).click()
  await expect.poll(labels).toEqual(C4)
  await editor.page.keyboard.press('Escape')

  // A box added here belongs to the opened object: it stands inside its frame.
  const notes = await editor.addElement('Box', 'Notes')
  const holds = (outer: Box, inner: Box) =>
    inner.x > outer.x && inner.y > outer.y && inner.x + inner.width < outer.x + outer.width && inner.y + inner.height < outer.y + outer.height
  await expect.poll(async () => holds((await editor.boundary.boundingBox())!, (await notes.boundingBox())!)).toBe(true)
  await editor.backTo('Overview')
  await expect(editor.element('Notes')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J41 The shapes of every library are found by a search', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).click()
  const search = page.getByRole('searchbox', { name: 'Search shapes' })
  const found = page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem')

  // By a part of the name, in whatever library; the tabs give way to what was found.
  await search.fill('contain')
  await expect(found.first()).toHaveAccessibleName('Add Container')
  await expect(found.first()).toContainText('C4')
  await expect(page.getByRole('tablist', { name: 'Shape libraries' })).toHaveCount(0)

  // Nothing found is said; the search emptied, the libraries are back.
  await search.fill('unicorn')
  await expect(page.getByRole('status').filter({ hasText: 'No shape' })).toHaveText('No shape found.')
  await search.fill('')
  await expect(page.getByRole('tablist', { name: 'Shape libraries' }).getByRole('tab')).toHaveText(['Basic', 'C4'])

  // A language by what it has: the form opens for just that. Enter takes the first shape found.
  await search.fill('trait')
  await expect(found).toHaveCount(1)
  await expect(found).toHaveAccessibleName('Add Rust trait')
  await page.keyboard.press('Enter')
  const form = page.getByRole('form', { name: 'New code' })
  await expect(form.getByRole('combobox', { name: 'Language' })).toHaveValue('Rust')
  await expect(form.getByRole('combobox', { name: 'What it is' })).toHaveValue('trait')
  await form.getByRole('textbox', { name: 'Title' }).fill('Repository')
  await page.keyboard.press('Enter')
  await expect(editor.element('Repository').getByTestId('card-type')).toHaveText('Rust trait')

  // Opened again, the search starts empty.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(search).toHaveValue('')
})

test('J41 N or / opens "Add shape" with its search taking what is typed', async ({ editor, page }) => {
  await editor.open()
  await expect(page.getByRole('button', { name: 'Add shape' })).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Search shapes' })
  await page.keyboard.press('n')
  await expect(search).toBeFocused()
  await page.keyboard.type('contain')
  await expect(page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem').first()).toHaveAccessibleName('Add Container')
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)
  await page.keyboard.press('/')
  await expect(search).toBeFocused()
  await page.keyboard.press('Escape')
  // The legend of the keys says so.
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(page.getByRole('list', { name: 'Keyboard shortcuts' }).getByRole('listitem').filter({ hasText: 'Add shape' })).toContainText('N')
})

test('J41 "Add shape" dragged onto the canvas puts a box where it is let go', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const canvas = (await editor.canvas.boundingBox())!
  const to = { x: Math.round(canvas.x + canvas.width * 0.6), y: Math.round(canvas.y + canvas.height * 0.45) }
  await editor.dragFromToolbar('Add shape', to)

  // No library to pick from: a drag is a plain box. Its name is asked where it was let go.
  await expect(page.getByRole('tablist', { name: 'Shape libraries' })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Title' }).fill('Idea')
  await page.keyboard.press('Enter')
  const idea = editor.element('Idea')
  await expect(idea).toBeVisible()
  await expect(idea.getByTestId('card-type')).toHaveCount(0)
  await expect(editor.key).toContainText('Box')
  // Its middle on the point, give or take the grid.
  const box = (await idea.boundingBox())!
  expect(Math.abs(box.x + box.width / 2 - to.x)).toBeLessThan(30)
  expect(Math.abs(box.y + box.height / 2 - to.y)).toBeLessThan(30)

  // While dragged, an outline of the card follows the pointer. Let go back on the toolbar, nothing is added.
  const button = (await page.getByRole('button', { name: 'Add shape' }).boundingBox())!
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y - 120, { steps: 5 })
  await expect(page.getByTestId('tool-drag-ghost')).toBeVisible()
  const toolbar = (await page.getByRole('toolbar', { name: 'Diagram tools' }).boundingBox())!
  await page.mouse.move(toolbar.x + toolbar.width - 10, toolbar.y + toolbar.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByTestId('tool-drag-ghost')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: 'Shape libraries' })).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J41 A shape added on a full diagram lands in sight, clear of the key, the toolbar and the other panels', async ({ editor, page, hasTouch }) => {
  if (!hasTouch) await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const over = {
    key: editor.key.locator('xpath=..'),
    toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
    zoom: page.getByRole('button', { name: 'Zoom out' }),
    title: page.getByRole('heading', { level: 2 }),
  }
  for (const name of ['Gift Cards', 'Loyalty Points', 'Returns']) {
    const card = await editor.addElement('Software System', name)
    await expect(card, name).toBeVisible()
    // On the screen with all of it (a hair of a pixel aside) and under no panel.
    await expect.poll(() => editor.outOfSight([card], over), name).toEqual([])
  }
})
