import { test, expect } from './fixtures.ts'

// J21 Start from an example: docs/journeys.md#j21-start-from-an-example
test('J21 The example fills the landscape and can be drilled into', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()

  await expect(editor.title).toHaveText('Overview')
  for (const name of ['Customer', 'Web Shop', 'Order Management', 'Card Processor']) {
    // Not 1: at a fractional zoom a card can be a hair off a whole pixel.
    await expect(editor.element(name)).toBeInViewport({ ratio: 0.99 })
  }
  // All of it: every card whole on the screen, with air to its edge, and none under what
  // stands over the canvas. Where that is not at a zoom whose names read (an upright tablet), the
  // part that does, no card cut, and the status says the rest is a drag away (#78).
  const over = {
    toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
    minimap: editor.canvas.getByRole('img', { name: 'Minimap' }),
    title: editor.title,
  }
  await expect(editor.cards).toHaveCount(22)
  await expect.poll(async () => editor.fitFaults(over)).toEqual([])
  if ((await editor.cardsShown()).onCanvas.length === 22) {
    const [canvas, left, right] = [(await editor.canvas.boundingBox())!, (await editor.element('Recommendations').boundingBox())!, (await editor.element('Warehouse').boundingBox())!]
    expect(left.x - canvas.x).toBeGreaterThanOrEqual(16)
    expect(canvas.x + canvas.width - (right.x + right.width)).toBeGreaterThanOrEqual(16)
  }
  await expect(editor.element('Card Processor')).toContainText('External')
  expect(await editor.relationships.count()).toBeGreaterThan(20)
  await expect(page.getByRole('button', { name: 'Open the bookshop example' })).toHaveCount(0)

  await editor.drillDown('Web Shop')
  await expect(editor.element('Shop API')).toBeVisible()
  // A C4 example is drawn in C4: its views are titled with their C4 type (J93).
  await expect(editor.heading).toHaveText('Container View: Web Shop')
  // Inside the box its frame is on the screen too, with its cards.
  await expect.poll(async () => editor.outOfSight([editor.boundary, ...(await editor.cards.all())], over)).toEqual([])

  // Inside "Shop API" a flow tells the checkout as numbered steps (J13).
  await editor.drillDown('Shop API')
  await expect(editor.views).toHaveText(['Structure', 'Checkout'])
  await editor.views.filter({ hasText: 'Checkout' }).click()
  await expect(editor.title).toHaveText('Web Shop - Shop API - Checkout')
  await expect(editor.flowSteps).toHaveCount(5)
  await expect(editor.relationship('3. Starts the payment [HTTPS/JSON]')).toBeVisible()

  // The Overview has a deployment view: frames inside frames, and an infrastructure node (J82).
  await editor.backTo('Overview')
  await expect(editor.views).toHaveText(['Structure', 'Deployment'])
  await editor.views.filter({ hasText: 'Deployment' }).click()
  await expect(editor.element('Load Balancer')).toBeVisible()
  await expect(editor.element('Shop API')).toBeVisible()
  await expect(editor.groups).toHaveCount(4)
  await expect(editor.group('Amazon Web Services')).toContainText('Deployment Node')
  await expect.poll(async () => editor.outOfSight([...(await editor.groups.all()), ...(await editor.cards.all())], over)).toEqual([])
  // The Overview's own diagram stays the landscape: no load balancer there.
  await editor.views.filter({ hasText: 'Structure' }).click()
  await expect(editor.cards).toHaveCount(22)
  await expect(editor.element('Load Balancer')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

// #90: the question before deleting a box with parts names all that goes, as the delete takes it.
test('J21 Deleting the Web Shop says first all that goes with it, and Search then finds none of it', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()

  await editor.delete('Web Shop')
  const asking = page.getByRole('dialog', { name: 'Delete "Web Shop"?' })
  await expect(asking).toContainText(
    'Deletes Web Shop, its 6 containers and 4 components, 2 diagrams, the flow "Checkout" (5 steps) and 14 connections, and takes them off 1 view.',
  )
  await asking.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.element('Web Shop')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Deleted "Web Shop"' })).toBeVisible()

  // The 6 containers and 4 components it named: Search finds none of them.
  const parts = ['Single-Page App', 'Mobile App', 'Shop API', 'Product Database', 'Search Index', 'Basket Cache', 'Sign-in Guard', 'Catalogue', 'Basket', 'Checkout']
  await page.getByRole('button', { name: 'Search' }).click()
  const field = page.getByRole('combobox', { name: 'Search' })
  const found = page.getByRole('listbox', { name: 'Found objects' }).getByRole('option')
  for (const name of parts) {
    await field.fill(name)
    await expect(found.filter({ hasText: new RegExp(`^${name}`) })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')

  // One undo brings all of it back.
  await editor.undo()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.drillDown('Web Shop')
  await expect(editor.element('Shop API')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J21 An empty workspace offers one main action: the first box', async ({ page, editor, consoleErrors, hasTouch }) => {
  await editor.open()
  const empty = page.getByRole('group', { name: 'Start' })
  // One main action, then the example, then the tour and the tutorials; the catalogue is in File, Import.
  await expect(empty.getByRole('button')).toHaveText(['Add your first box', 'Open the bookshop example', 'Take the tour', 'Courses'])
  await expect(page.getByRole('button', { name: 'Browse examples' })).toHaveCount(0)
  // The main action looks it: filled with ink, the others not.
  const fill = (name: string) => empty.getByRole('button', { name }).evaluate((button) => getComputedStyle(button).backgroundColor)
  expect(await fill('Add your first box')).not.toBe(await fill('Open the bookshop example'))
  // It opens "Add shape" with its search ready for typing; with a finger the search waits for a
  // tap, as "Add shape" does (J41): a keyboard that came by itself would cover the shapes.
  await empty.getByRole('button', { name: 'Add your first box' }).click()
  const search = page.getByRole('searchbox', { name: 'Search shapes' })
  await expect(search).toBeVisible()
  if (!hasTouch) await expect(search).toBeFocused()
  expect(consoleErrors).toEqual([])
})
