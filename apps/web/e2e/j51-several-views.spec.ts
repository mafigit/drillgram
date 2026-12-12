import { test, expect } from './fixtures.ts'

// J51 Several views of one box: docs/journeys.md#j51-several-views-of-one-box
test('J51 A box has several views, each with its own cards and layout', async ({ editor, page, consoleErrors, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')
  await editor.connect('Web App', 'API', 'Calls')

  // Every box has one view to begin with.
  await expect(editor.views).toHaveText(['Structure'])
  await expect(editor.views).toHaveAttribute('aria-selected', 'true')

  // One more, starting with what this one shows: it opens, under its own address.
  await editor.addView('Deployment')
  await expect(editor.views).toHaveText(['Structure', 'Deployment'])
  await expect(editor.views.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(editor.title).toHaveText('Online Shop: Deployment')
  await expect(page).toHaveURL(/\/view\/view-1$/)
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('API')).toBeVisible()
  await expect(editor.relationship('Calls')).toBeVisible()
  await expect(editor.boundary).toContainText('Online Shop')
  // The breadcrumb's last level is where the editor is, whichever of its views is open: in ink
  // (here a way to the first view, on that one the page itself).
  const here = editor.breadcrumb.getByText('Online Shop', { exact: true })
  await expect(here).toHaveAttribute('aria-current', 'location')
  const ink = await here.evaluate((level) => getComputedStyle(level).color)
  await editor.views.nth(0).click()
  await expect(here).toHaveAttribute('aria-current', 'page')
  expect(await here.evaluate((level) => getComputedStyle(level).color)).toBe(ink)
  await editor.views.nth(1).click()

  // A card added here is a part of the box, but stands on this view only.
  await editor.addElement('Container', 'Queue')
  await expect(editor.element('Queue')).toBeVisible()
  // A card moved here stays where it was on the other view.
  const where = async (name: string) => {
    const [card, frame] = [await editor.element(name).boundingBox(), await editor.element('API').boundingBox()]
    return { x: Math.round(card!.x - frame!.x), y: Math.round(card!.y - frame!.y) }
  }
  await editor.views.nth(0).click()
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('Queue')).toHaveCount(0)
  const before = await where('Web App')
  await editor.views.nth(1).click()
  await expect(editor.element('Queue')).toBeVisible()
  await editor.move('Web App', { x: 0, y: 260 })
  await expect.poll(() => where('Web App')).not.toEqual(before)
  await editor.views.nth(0).click()
  await expect(editor.element('Queue')).toHaveCount(0)
  await expect.poll(() => where('Web App')).toEqual(before)
  // The other view is offered the new part, as an object that exists.
  await page.getByRole('button', { name: 'Add existing object' }).click()
  await expect(page.getByRole('option', { name: 'Queue' })).toBeVisible()
  await page.keyboard.press('Escape')

  // An empty view: nothing on it but the frame of the box.
  await editor.addView('Flow', { empty: true })
  await expect(editor.views).toHaveText(['Structure', 'Deployment', 'Flow'])
  await expect(editor.canvas.getByRole('group')).toHaveCount(0)

  // A view that was added is renamed in its tab and deleted with the button in it; the first one is neither.
  await editor.views.nth(2).dblclick()
  await page.getByRole('textbox', { name: 'View title' }).fill('Checkout flow')
  await page.keyboard.press('Enter')
  await expect(editor.views).toHaveText(['Structure', 'Deployment', 'Checkout flow'])
  // The button deletes at once, and undo brings the view back. A bin, not a "close" ×, large
  // enough to hit (24 px) and not faded. On a touch screen it is in the tab's menu (#90), whose
  // button stands where the bin would.
  const bin = page.getByRole('button', { name: hasTouch ? 'Actions of the view Checkout flow' : 'Delete the view Checkout flow' })
  await page.mouse.move(0, 0)
  const size = (await bin.boundingBox())!
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(24)
  await expect(bin).toHaveCSS('opacity', '1')
  // Only the open tab shows its bin; another one's waits, in its place, until it is pointed at.
  const other = page.getByRole('button', { name: hasTouch ? 'Actions of the view Deployment' : 'Delete the view Deployment' })
  if (!hasTouch) {
    await expect(other).toHaveCSS('opacity', '0')
    await editor.views.nth(1).hover()
    await expect(other).toHaveCSS('opacity', '1')
  }
  await editor.deleteView('Checkout flow')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.views).toHaveText(['Structure', 'Deployment'])
  // Said as every delete is (#90): the change chip with its Undo.
  await expect(page.getByRole('status').filter({ hasText: 'Deleted the view "Checkout flow"' })).toBeVisible()
  await expect(editor.changeNoteUndo).toBeVisible()
  await expect(editor.views.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(other).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Delete|Actions of) the view Structure$/ })).toHaveCount(0)
  await editor.undo()
  await expect(editor.views).toHaveText(['Structure', 'Deployment', 'Checkout flow'])

  // Opening the box from above leads to its first view; the views are still there after a reload.
  await editor.backTo('Overview')
  await expect(editor.views).toHaveText(['Structure'])
  await editor.drillDown('Online Shop')
  await expect(editor.views.nth(0)).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  await expect(editor.views).toHaveText(['Structure', 'Deployment', 'Checkout flow'])
  await editor.views.nth(1).click()
  await expect(editor.element('Queue')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J51 The Overview has views too, and nothing comes onto an added view by itself', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addView('Team map', { empty: true })
  await expect(editor.title).toHaveText('Overview: Team map')
  await expect(editor.canvas.getByRole('group')).toHaveCount(0)
  await editor.addExisting('Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()
  // A box added on the first view does not appear here.
  await editor.views.nth(0).click()
  await editor.addElement('Person', 'Customer')
  await editor.views.nth(1).click()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Customer')).toHaveCount(0)
})

test('J51 Delete takes a card off an added view only, and offers to leave off what stands outside the frame', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Buys from')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')

  // "Customer" stands around the frame by itself: it is not deleted from inside the box. Delete
  // offers to leave it off this view instead (J94); cancelled, it stays.
  await editor.delete('Customer')
  const leaving = page.getByRole('dialog', { name: 'Leave "Customer" off this view?' })
  await leaving.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.element('Customer')).toBeVisible()

  // On an added view Delete takes the card off that view; the first view keeps it.
  await editor.addView('Deployment')
  await editor.delete('API')
  await expect(editor.element('API')).toHaveCount(0)
  await expect(editor.errors).toHaveCount(0)
  // A card outside the frame is left off this view only, never deleted.
  await editor.delete('Customer')
  await leaving.getByRole('button', { name: 'Leave off' }).click()
  await expect(editor.element('Customer')).toHaveCount(0)
  await editor.views.nth(0).click()
  await expect(editor.element('API')).toBeVisible()
  await expect(editor.element('Customer')).toBeVisible()
  await editor.backTo('Overview')
  await expect(editor.element('Customer')).toBeVisible()

  // The view is offered the card again; a part that stood on this view only is gone with its card.
  await editor.drillDown('Online Shop')
  await editor.views.nth(1).click()
  await editor.addElement('Container', 'Queue')
  await editor.delete('Queue')
  await page.getByRole('button', { name: 'Add existing object' }).click()
  await expect(page.getByRole('option', { name: 'API' })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Queue' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Took "API" off the diagram' })).toHaveCount(1)
  await expect(editor.changes.filter({ hasText: 'Deleted "Queue"' })).toHaveCount(1)

  // On the first view of its box the object itself is deleted: from the other views too, so it
  // asks first (J88). Undo brings it back on both.
  await editor.views.nth(0).click()
  await editor.delete('Web App')
  const asking = page.getByRole('dialog', { name: 'Delete "Web App"?' })
  await expect(asking).toContainText('Takes it off 1 view.')
  await asking.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.element('Web App')).toHaveCount(0)
  await editor.views.nth(1).click()
  await expect(editor.element('Web App')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('Web App')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J51 The tabs stay where they are from one view to the next', async ({ editor, page }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addView('Deployment', { empty: true })
  await editor.addView('Flow', { empty: true })
  const add = page.getByRole('button', { name: 'New view' })
  const places = async () => {
    const boxes = [await editor.views.nth(0).boundingBox(), await editor.views.nth(1).boundingBox(), await editor.views.nth(2).boundingBox(), await add.boundingBox()]
    return boxes.map((box) => [Math.round(box!.x), Math.round(box!.width)])
  }
  await expect(editor.views.nth(2)).toHaveAttribute('aria-selected', 'true')
  const onFlow = await places()
  // The first view has a shorter title and no button to delete it: nothing moves all the same.
  for (const tab of [0, 1]) {
    await editor.views.nth(tab).click()
    await expect(editor.views.nth(tab)).toHaveAttribute('aria-selected', 'true')
    expect(await places()).toEqual(onFlow)
  }
  // Big enough to hit: the tabs and the button beside them.
  expect((await editor.views.nth(0).boundingBox())!.height).toBeGreaterThanOrEqual(28)
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(28)
})

test('J51 More tabs than fit: the strip says so, and every tab is reached by its buttons', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  const names = ['Deployment north', 'Deployment south', 'Release train', 'Checkout flow', 'Customer support', 'Load testing', 'Data residency', 'Disaster recovery']
  for (const name of names) await editor.addView(name, { empty: true })
  const strip = page.getByRole('tablist', { name: 'Views' })
  const [more, earlier] = [page.getByRole('button', { name: 'More views' }), page.getByRole('button', { name: 'Earlier views' })]
  // The strip keeps to the canvas: the tab just added is in sight, and the strip says there are more before it (#59).
  const canvas = (await editor.canvas.boundingBox())!
  const box = (await strip.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width)
  await expect(editor.views.last()).toHaveAttribute('aria-selected', 'true')
  await expect(earlier).toBeVisible()
  await expect(more).toBeHidden()
  // The first tab and back to the last, by the strip's own buttons, as a finger does it.
  await editor.goToView('Structure')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(more).toBeVisible()
  await expect(earlier).toBeHidden()
  await editor.goToView('Disaster recovery')
  await expect(editor.title).toHaveText('Online Shop: Disaster recovery')
  expect(consoleErrors).toEqual([])
})
