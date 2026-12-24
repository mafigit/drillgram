import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { VIEWERS } from './support/viewer.ts'

// J92 The key explains every colour, shape, icon and line:
// docs/journeys.md#j92-the-key-explains-every-colour-shape-icon-and-line
test('J92 The key lists every colour, shape, icon and line on the diagram, and says what each means', async ({ editor, page, consoleErrors, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments', { external: true })
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App', { technology: 'Vue 3' })

  // A container drawn as a database, with the icon of PostgreSQL.
  await editor.pickShape('Container')
  const form = page.getByRole('form', { name: 'New container' })
  await editor.openBoxStyle(form)
  await form.getByRole('combobox', { name: 'Shape' }).selectOption({ label: 'Database' })
  await form.getByRole('textbox', { name: 'Title' }).fill('Orders DB')
  await page.keyboard.press('Enter')
  await editor.openIconPicker('Orders DB')
  await editor.iconPicker.getByRole('combobox', { name: 'Find an icon' }).fill('postgres')
  await editor.iconPicker.getByRole('option', { name: 'PostgreSQL', exact: true }).click()
  await page.keyboard.press('Escape')

  // A blue card, an orange line, a sticky note.
  const webApp = editor.element('Web App')
  await webApp.click()
  await webApp.getByRole('button', { name: 'Colour' }).click()
  await webApp.getByRole('button', { name: 'Blue' }).click()
  await editor.connect('Web App', 'Orders DB', 'Reads from', 'SQL')
  await editor.relationship('Reads from').getByText('Reads from').dblclick({ force: true })
  await editor.openLineStyle()
  await page.getByRole('radiogroup', { name: 'Colour' }).getByRole('radio', { name: 'Orange' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: 'Add sticky note' }).click()
  await page.getByRole('textbox', { name: 'Note' }).fill('Check the backups')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  // Each once, drawn as it looks, only what is on the diagram.
  for (const words of ['Container', 'Container, Database shape', 'PostgreSQL', 'Card, blue', 'Relationship, orange', 'Sticky note']) {
    await expect(editor.keyEntry(words), words).toHaveCount(1)
  }
  await expect(editor.keyEntry('PostgreSQL').getByRole('img', { name: 'PostgreSQL' })).toBeVisible()
  await expect(editor.keyEntry('Card, blue').getByTestId('key-sign')).toHaveCSS('background-color', 'rgb(191, 219, 254)')
  await expect(editor.keyEntry('Relationship, orange').getByTestId('key-sign')).toHaveAttribute('data-colour', 'orange')
  await expect(editor.keyEntry('Container, Database shape').getByTestId('key-sign')).toHaveAttribute('data-shape', 'cylinder')
  await expect(editor.key).not.toContainText('Card, green')
  // A kind in its colour, on the card and in the key alike: the glyph on a 14% tint, not grey.
  const kindSign = editor.keyEntry('Container').getByTestId('key-sign')
  const grey = await editor.inkOf(editor.element('Orders DB'), (await editor.element('Orders DB').getByTestId('card-type').innerText()).trim())
  const hue = await kindSign.evaluate((sign) => getComputedStyle(sign).color)
  expect(hue).not.toBe(grey)
  await expect.poll(() => editor.kindSignLook(editor.element('Orders DB'))).toEqual({ ink: hue, ground: 0.14 })
  expect(await kindSign.evaluate((sign) => getComputedStyle(sign).backgroundColor)).toMatch(/\/ 0\.14\)$/)
  // A kind says what C4 means by it before any words of the workspace's own.
  await expect(editor.key.getByRole('button', { name: 'What Container means' })).toHaveAttribute('title', /An application or data store of a system/)
  await editor.key.getByRole('button', { name: 'What Container means' }).click()
  await expect(editor.key.getByRole('textbox', { name: 'Meaning of Container' })).toHaveAttribute('placeholder', 'An application or data store of a system; opens into its components')
  await page.keyboard.press('Escape')
  await expect(editor.key).not.toContainText('Box')
  // An entry shows that it can be changed: a pencil on hover and on keyboard focus, none at rest;
  // on a touch screen, where nothing hovers, always.
  const words = editor.key.getByRole('button', { name: 'What Card, blue means' })
  const pencil = words.getByTestId('key-pencil')
  await page.mouse.move(0, 0)
  await expect(pencil).toHaveCSS('opacity', hasTouch ? '1' : '0')
  await words.hover()
  await expect(pencil).toHaveCSS('opacity', '1')
  await page.mouse.move(0, 0)
  await words.focus()
  await expect(pencil).toHaveCSS('opacity', '1')
  await words.blur()
  // The canvas library is credited where the site is told of, not in a link under the key.
  await expect(page.getByRole('link', { name: 'Vue Flow' })).toHaveCount(0)

  // A press on an entry says what it means, for the whole workspace.
  await editor.mean('Card, blue', 'Changes in this release')
  await expect(editor.keyEntry('Card, blue')).toContainText('Changes in this release')
  await editor.mean('Relationship, orange', 'Reads at every page view')
  await expect(editor.keyEntry('Relationship, orange')).toContainText('Reads at every page view')
  // Long words wrap: the key grows no wider than its room.
  await editor.mean('PostgreSQL', 'The one database every container of the shop keeps its orders, customers and stock in')
  const key = (await editor.key.boundingBox())!
  expect(key.width).toBeLessThan(300)
  // One change each: undone and done again.
  await editor.undo()
  await expect(editor.keyEntry('PostgreSQL')).not.toContainText('every container')
  await editor.redo()
  await expect(editor.keyEntry('PostgreSQL')).toContainText('every container')

  // On every view: a blue card on the Overview means the same.
  await editor.backTo('Overview')
  const shop = editor.element('Online Shop')
  await shop.click()
  await shop.getByRole('button', { name: 'Colour' }).click()
  await shop.getByRole('button', { name: 'Blue' }).click()
  await expect(editor.keyEntry('Card, blue')).toContainText('Changes in this release')
  // One level up, a line stands for the relationships of the parts inside.
  await editor.drillDown('Online Shop')
  await editor.addExisting('Payments')
  await editor.connect('Web App', 'Payments', 'Starts payments with', 'HTTPS')
  await editor.backTo('Overview')
  await expect(editor.keyEntry('Relationship of their parts, one level down')).toHaveCount(1)

  // In the history, and kept over a reload.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Said "Card, blue" means "Changes in this release"' })).toHaveCount(1)
  await page.reload()
  await expect(editor.keyEntry('Card, blue')).toContainText('Changes in this release')
  await editor.drillDown('Online Shop')

  // The export draws the key with the meanings.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  for (const words of ['Container, Database shape', 'PostgreSQL', 'Card, blue', 'Changes in this release', 'Relationship, orange', 'Reads at every page view', 'Sticky note']) {
    expect(svg, words).toContain(words)
  }

  // A meaning is taken off with an empty field.
  await editor.mean('Relationship, orange', '')
  await expect(editor.keyEntry('Relationship, orange')).not.toContainText('Reads at every page view')
  expect(consoleErrors).toEqual([])
})

for (const { canvas, url: viewerURL, parts } of VIEWERS) {
  test(`J92 The viewer shows the meanings and changes none, on ${canvas}`, async ({ editor, page, consoleErrors }, testInfo) => {
    await editor.open()
    const shop = await editor.addElement('Software System', 'Online Shop')
    await shop.click()
    await shop.getByRole('button', { name: 'Colour' }).click()
    await shop.getByRole('button', { name: 'Blue' }).click()
    await page.keyboard.press('Escape')
    await editor.mean('Card, blue', 'Changes in this release')
    const download = await editor.exportAs('Viewer')
    const file = testInfo.outputPath('online-shop.json')
    await download.saveAs(file)
    const text = await readFile(file, 'utf8')
    await page.route(`${viewerURL}/diagrams/online-shop.json`, (route) => route.fulfill({ contentType: 'application/json', body: text }))
    const viewer = new DiagramEditor(page, parts)
    await page.goto(`${viewerURL}/viewer.html?src=diagrams/online-shop.json`)
    await expect(viewer.keyEntry('Card, blue')).toContainText('Changes in this release')
    await expect(viewer.key.getByRole('button')).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
}

test('J92 A deployment node\'s count is in the key; a locked workspace shows the meanings and changes none', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addView('Deployment', { empty: true })
  await editor.pickShape('Deployment Node')
  const form = page.getByRole('form', { name: 'New deployment node' })
  await form.getByRole('textbox', { name: 'Instances' }).fill('3')
  await form.getByRole('textbox', { name: 'Title' }).fill('Web server')
  await page.keyboard.press('Enter')
  await expect(editor.keyEntry('Number of instances')).toHaveCount(1)
  await expect(editor.keyEntry('Number of instances').getByTestId('key-sign')).toHaveText('x3')
  await editor.mean('Number of instances', 'Behind the load balancer')

  await editor.toggleLock()
  await expect(editor.keyEntry('Number of instances')).toContainText('Behind the load balancer')
  await expect(editor.key.getByRole('button')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
