import { test, expect } from './fixtures.ts'

// J83 A deployment node opens like any box, one level at a time:
// docs/journeys.md#j83-a-deployment-node-opens-like-any-box-one-level-at-a-time
test('J83 A deployment node opens one level at a time and its containers are deployed in it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'API', { technology: 'Go' })
  await editor.addElement('Container', 'Database', { technology: 'PostgreSQL' })
  await editor.connect('API', 'Database', 'Reads from and writes to', 'SQL')
  await editor.backTo('Overview')
  await editor.addElement('Software System', 'Mail')
  await editor.drillDown('Online Shop')
  await editor.addExisting('Mail')
  await editor.connect('API', 'Mail', 'Sends mail through')
  await editor.backTo('Overview')

  // A deployment view of the Overview with one node.
  await editor.addView('Deployment', { empty: true })
  await editor.pickShape('Deployment Node')
  const form = page.getByRole('form', { name: 'New deployment node' })
  await form.getByRole('textbox', { name: 'Technology' }).fill('Hetzner')
  await form.getByRole('textbox', { name: 'Title' }).fill('Data centre')
  await page.keyboard.press('Enter')
  const centre = editor.element('Data centre')
  await expect(centre).toBeVisible()
  await expect(centre.getByTestId('card-type')).toHaveText('Deployment node: Hetzner')
  await expect(editor.key).toContainText('Deployment Node')

  // One level down: its nodes. Another: the containers deployed in them.
  await editor.drillDown('Data centre')
  await expect(editor.boundaryName).toContainText('Data centre')
  // A deployment diagram, by its title and the name of its view.
  await expect(editor.title).toHaveText('Deployment: Data centre')
  await expect(editor.views.nth(0)).toHaveText('Deployment')
  // The way back leads to the view it was opened from.
  await expect(editor.breadcrumb.getByRole('link', { name: 'Overview: Deployment' })).toBeVisible()
  await editor.addElement('Deployment Node', 'web-01', { technology: 'Ubuntu' })
  await editor.addElement('Deployment Node', 'db-01', { technology: 'Ubuntu' })
  await editor.drillDown('web-01')
  await expect(editor.boundaryName).toContainText('web-01')
  await editor.addExisting('API')
  await expect(editor.element('API')).toBeVisible()
  expect(await editor.insideBoundary('API')).toBe(true)
  await editor.backTo('Data centre')
  await editor.drillDown('db-01')
  await editor.addExisting('Database')
  expect(await editor.insideBoundary('Database')).toBe(true)
  await editor.backTo('Data centre')

  // Inside web-01 what API is connected to stands around the frame, as where it runs.
  await editor.drillDown('web-01')
  await expect(editor.element('db-01')).toBeVisible()
  expect(await editor.insideBoundary('db-01')).toBe(false)
  await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('API to db-01: Reads from and writes to [SQL]')
  // A card around the frame is deployed when it is put in.
  await expect(editor.element('Mail')).toBeVisible()
  expect(await editor.insideBoundary('Mail')).toBe(false)
  await editor.addExisting('Mail')
  expect(await editor.insideBoundary('Mail')).toBe(true)
  await editor.backTo('Data centre')

  // The containers' connection runs between the nodes they are deployed in.
  const onCentre = async () => {
    await expect(editor.element('web-01')).toBeVisible()
    await expect(editor.element('db-01')).toBeVisible()
    await expect(editor.element('API')).toHaveCount(0)
    await expect(editor.relationships).toHaveAccessibleName('web-01 to db-01: Reads from and writes to [SQL]')
    // Each node's card says what runs inside it, a box each, as C4 draws a node nested.
    await expect(editor.inside('web-01')).toHaveText(['API', 'Mail'])
    await expect(editor.inside('db-01')).toHaveText(['Database'])
  }
  await onCentre()

  // The static diagrams: no deployment node, nothing of it.
  const structures = async () => {
    await editor.backTo('Overview')
    await editor.views.nth(0).click()
    await expect(editor.title).toHaveText('Overview')
    await expect(editor.element('Online Shop')).toBeVisible()
    await expect(editor.element('Data centre')).toHaveCount(0)
    await expect(editor.key).not.toContainText('Deployment Node')
    await editor.drillDown('Online Shop')
    await expect(editor.element('web-01')).toHaveCount(0)
    await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('API to Database: Reads from and writes to [SQL]')
    await editor.backTo('Overview')
    await editor.views.nth(1).click()
    await expect(editor.title).toHaveText('Overview: Deployment')
    await expect(editor.element('Data centre')).toBeVisible()
    await expect(editor.inside('Data centre')).toHaveText(['web-01', 'db-01'])
    await expect(editor.relationships).toHaveCount(0)
  }
  await structures()

  // Kept as it was.
  await page.reload()
  await structures()
  await editor.drillDown('Data centre')
  await onCentre()

  // Delete takes the instance off the node; the container stays in its system.
  await editor.drillDown('web-01')
  await editor.delete('API')
  await expect(editor.element('API')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('API')).toBeVisible()
  expect(await editor.insideBoundary('API')).toBe(true)
  await editor.delete('API')
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Online Shop')
  await expect(editor.element('API')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
