import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J88 Where a box is used, and what depends on it: docs/journeys.md#j88-where-a-box-is-used-and-what-depends-on-it

/**
 * "Online Shop" with the containers "API" and "Database", "API" reading from "Database" (SQL); the
 * component "Orders" of "API" writes to "Database". "API" stands on the added view "Runtime", and
 * the flow "Checkout" goes along "Reads from". Ends on the first view of "Online Shop".
 */
async function shop(editor: DiagramEditor) {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'API')
  await editor.addElement('Container', 'Database')
  await editor.connect('API', 'Database', 'Reads from', 'SQL')
  await editor.drillDown('API')
  await editor.addElement('Component', 'Orders')
  await editor.connect('Orders', 'Database', 'Writes to')
  await editor.backTo('Online Shop')
  await editor.addView('Runtime', { empty: true })
  await editor.addExisting('API')
  await editor.newFlow('Checkout')
  await editor.addFlowStep('Reads from', 'Loads the cart')
  await editor.views.nth(0).click()
  await expect(editor.title).toHaveText('Online Shop')
}

test('J88 "Where used" lists the views, connections and flows of a box, and opens each one with the box selected', async ({ editor, consoleErrors }) => {
  await shop(editor)

  await editor.whereUsed('API')
  const usages = editor.usages('API')
  await expect(usages).toBeVisible()
  // Two views and one flow: all three under "Where used".
  await expect(usages.getByRole('list', { name: 'Views' }).getByRole('listitem')).toHaveText([/^Online Shop\b/, /^Online Shop: Runtime\b/])
  await expect(usages.getByRole('list', { name: 'Flows' }).getByRole('listitem')).toHaveText([/^Online Shop: Checkout.*step 1/])
  // Its own connection and its part's, with label and technology.
  const connections = usages.getByRole('list', { name: 'Connections' }).getByRole('listitem')
  await expect(connections).toHaveCount(2)
  await expect(connections.nth(0)).toContainText('Reads from [SQL]')
  await expect(connections.nth(0)).toContainText('Database')
  await expect(connections.nth(1)).toContainText('Writes to')
  await expect(connections.nth(1)).toContainText('Orders')
  await expect(usages.getByRole('list', { name: 'Deployment' })).toHaveCount(0)
  await expect(usages).toContainText('Deployed nowhere')

  // A click opens that view, with the box selected.
  await usages.getByRole('button', { name: /^Online Shop: Runtime/ }).click()
  await expect(editor.title).toHaveText('Online Shop: Runtime')
  await expect(editor.element('API')).toHaveClass(/selected/)
  await usages.getByRole('button', { name: /^Online Shop: Checkout/ }).click()
  await expect(editor.title).toHaveText('Online Shop: Checkout')
  await expect(editor.element('API')).toHaveClass(/selected/)
  await expect(editor.element('Database')).not.toHaveClass(/selected/)

  // A part's connection opens where it is drawn at the box.
  await connections.nth(1).getByRole('button').click()
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('API')).toHaveClass(/selected/)

  await usages.getByRole('button', { name: 'Close' }).click()
  await expect(usages).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J88 The dependency matrix counts the connections between the parts of a box, its parts\' included', async ({ editor, page, consoleErrors }) => {
  await shop(editor)
  await editor.addElement('Container', 'Cache')

  await editor.openMatrix()
  const matrix = editor.matrix
  await expect(matrix).toBeVisible()
  await expect(matrix.getByRole('heading')).toHaveText('Dependency matrix: Online Shop')
  await expect(matrix.getByRole('columnheader')).toHaveText(['API', 'Database', 'Cache'])
  await expect(matrix.getByRole('rowheader')).toHaveText(['API', 'Database', 'Cache'])
  const cell = matrix.getByRole('button', { name: '2 connections from API to Database' })
  await expect(cell).toHaveText('2')
  await expect(cell).toHaveAttribute('title', /Reads from \[SQL\]/)
  await expect(cell).toHaveAttribute('title', /Orders to Database: Writes to/)
  // A click lists them.
  await cell.click()
  await expect(matrix.getByRole('list', { name: 'Connections from API to Database' }).getByRole('listitem')).toHaveText([
    'API to Database: Reads from [SQL]',
    'Orders to Database: Writes to',
  ])
  // Read-only: nothing to type, nothing to change.
  await expect(matrix.getByRole('textbox')).toHaveCount(0)
  await expect(matrix.getByRole('button', { name: /^\d+ connections? from/ })).toHaveCount(1)

  // Empty rows and columns hidden: "Cache" has none, "API" no column, "Database" no row.
  await matrix.getByRole('checkbox', { name: 'Hide empty rows and columns' }).check()
  await expect(matrix.getByRole('columnheader')).toHaveText(['Database'])
  await expect(matrix.getByRole('rowheader')).toHaveText(['API'])
  await page.keyboard.press('Escape')
  await expect(matrix).toHaveCount(0)

  // The Overview's: its boxes, a part's connection counted at the box that holds it.
  await editor.backTo('Overview')
  await editor.addElement('Person', 'Customer')
  await editor.connect('Customer', 'Online Shop', 'Buys from')
  await editor.openMatrix()
  await expect(matrix.getByRole('heading')).toHaveText('Dependency matrix: Overview')
  await expect(matrix.getByRole('button', { name: '1 connection from Customer to Online Shop' })).toHaveText('1')
  expect(consoleErrors).toEqual([])
})

test('J88 Deleting a box that is used elsewhere says first what goes with it', async ({ editor, page, consoleErrors }) => {
  await shop(editor)

  await editor.delete('API')
  const asking = page.getByRole('dialog', { name: 'Delete "API"?' })
  // Its component and the diagram inside it go too, and are said (#90).
  await expect(asking).toContainText('Deletes API, its 1 component, 1 diagram, 2 connections and 1 flow step, and takes them off 2 views.')
  await asking.getByRole('button', { name: 'Cancel' }).click()
  await expect(asking).toHaveCount(0)
  await expect(editor.element('API')).toBeVisible()

  await editor.delete('API')
  await asking.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.element('API')).toHaveCount(0)
  await editor.views.nth(1).click()
  await expect(editor.element('API')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('API')).toBeVisible()

  // A box used nowhere else goes at once.
  await editor.views.nth(0).click()
  await editor.addElement('Container', 'Cache')
  await editor.delete('Cache')
  await expect(editor.element('Cache')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J88 The menu "More actions" of a card under the pointer stays where it opened while the pointer goes to it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.element('Billing').click()

  // The card is under the pointer, not selected: its tools are there only while it is hovered.
  await editor.element('Online Shop').hover()
  await editor.element('Online Shop').getByRole('button', { name: 'More actions' }).click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const opened = await menu.boundingBox()

  // Off the card, on to the menu: the menu does not move and its action still works.
  await page.mouse.move(0, 0)
  await expect(menu).toBeVisible()
  expect(await menu.boundingBox()).toEqual(opened)
  await page.getByRole('menuitem', { name: 'Where used', exact: true }).click()
  await expect(editor.usages('Online Shop')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
