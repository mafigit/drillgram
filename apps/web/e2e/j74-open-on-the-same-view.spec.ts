import { test, expect } from './fixtures.ts'

// J74 Open a box on the view you are on: docs/journeys.md#j74-open-a-box-on-the-view-you-are-on
test('J74 A box opens on its view with the name of the view it is opened from', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')

  // From a view the box has no view of the same name: its first view.
  await editor.backTo('Overview')
  await editor.addView('Deployment')
  await expect(editor.title).toHaveText('Overview - Deployment')
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.views.nth(0)).toHaveAttribute('aria-selected', 'true')

  await editor.addView('Deployment', { empty: true })
  await editor.addElement('Container', 'Queue')

  // From the Overview's "Deployment": the box's "Deployment".
  await editor.backTo('Overview')
  await editor.views.nth(1).click()
  await expect(editor.title).toHaveText('Overview - Deployment')
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop - Deployment')
  await expect(editor.views.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(editor.element('Queue')).toBeVisible()
  await expect(editor.element('Web App')).toHaveCount(0)
  await expect(editor.breadcrumb.getByRole('link', { name: 'Overview' })).toBeVisible()

  // From the first view, and from a view the box has none of: its first view.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('Web App')).toBeVisible()
  await editor.backTo('Overview')
  await editor.addView('Flow')
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.views.nth(0)).toHaveAttribute('aria-selected', 'true')
  expect(consoleErrors).toEqual([])
})
