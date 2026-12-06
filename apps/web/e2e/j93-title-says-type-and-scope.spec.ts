import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J93 A diagram's title says its type and scope:
// docs/journeys.md#j93-a-diagrams-title-says-its-type-and-scope
test('J93 A view drawn in C4 is titled with its type and its scope; any other with its name alone', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await expect(editor.heading).toHaveText('Overview')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Box', 'Ideas')

  // Opening a box is no C4 level: in no notation a view is titled with its box's name alone.
  await editor.drillDown('Online Shop')
  await expect(editor.heading).toHaveText('Online Shop')
  await editor.backTo('Overview')
  await editor.setNotation('C4 diagram')
  await expect(editor.notation).toHaveAccessibleName('Notation: C4 diagram')
  await expect(editor.heading).toHaveText('System Landscape View: Overview')
  // The type over the name in 12 px, the chrome's least; the notation the view picked itself in ink.
  expect(await page.getByTestId('view-type').evaluate((type) => parseFloat(getComputedStyle(type).fontSize))).toBeGreaterThanOrEqual(12)
  await expect(editor.notation.getByText('C4', { exact: true })).toHaveCSS('opacity', '1')

  // Inside a software system, a container, a component: what C4 calls each diagram there. The
  // views inside the boxes take the notation on from the Overview.
  await editor.drillDown('Online Shop')
  await expect(editor.heading).toHaveText('Container View: Online Shop')
  // The notation taken on is the one "Add shape" opens on, and "Notation" says where it comes from.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'C4', exact: true, selected: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.notation).toHaveAccessibleName('Notation: C4 diagram, taken on from around it')
  await editor.addElement('Container', 'Web App')
  await editor.drillDown('Web App')
  // A Component diagram names its system too, as the book does.
  await expect(editor.heading).toHaveText('Component View: Online Shop - Web App')
  await editor.addElement('Component', 'Orders')
  await editor.drillDown('Orders')
  await expect(editor.heading).toHaveText('Code View: Orders')
  // The breadcrumb keeps the short names.
  await expect(editor.breadcrumb).toHaveText(/^Overview.*Online Shop.*Web App.*Orders$/)

  // An added view is of its box's type, its name after the box's; the tabs keep their names.
  await editor.backTo('Online Shop')
  await editor.addView('Runtime')
  await expect(editor.heading).toHaveText('Container View: Online Shop - Runtime')
  await expect(editor.title).toHaveText('Online Shop - Runtime')
  await expect(editor.views).toHaveText(['Structure', 'Runtime'])
  // A flow is a dynamic diagram.
  await editor.newFlow('Place an order')
  await expect(editor.heading).toHaveText('Dynamic View: Online Shop - Place an order')

  // Inside a plain box there is no C4 type: the name alone.
  await editor.backTo('Overview')
  await editor.drillDown('Ideas')
  await expect(editor.heading).toHaveText('Ideas')

  // The view of one system on the Overview is its System Context diagram (J95).
  await editor.backTo('Overview')
  await editor.contextView('Online Shop')
  await expect(editor.heading).toHaveText('System Context View: Online Shop')
  await expect(editor.views.filter({ hasText: 'Online Shop: System Context' })).toHaveAttribute('aria-selected', 'true')

  // A view of deployment nodes, and the view inside one, are deployment diagrams.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.addView('Live', { empty: true })
  await expect(editor.heading).toHaveText('System Landscape View: Overview - Live')
  await editor.pickShape('Deployment Node')
  await page.getByRole('form', { name: 'New deployment node' }).getByRole('textbox', { name: 'Title' }).fill('Data centre')
  await page.keyboard.press('Enter')
  await expect(editor.heading).toHaveText('Deployment View: Overview - Live')
  await editor.drillDown('Data centre')
  await expect(editor.heading).toHaveText('Deployment View: Data centre')

  // The export says the same, in the picture and in the text.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Online Shop')
  await editor.views.nth(0).click()
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('<title>Container View: Online Shop</title>')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('title Container View: Online Shop')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('diagram-title: "Container View: Online Shop"')
  expect(consoleErrors).toEqual([])
})

test('J93 A view whose deployment nodes are frames around its cards is titled a Deployment View', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(page.getByTestId('view-type')).toHaveText(/^System Landscape View/)
  await editor.views.filter({ hasText: 'Deployment' }).click()
  await expect(page.getByTestId('view-type')).toHaveText(/^Deployment View/)
})
