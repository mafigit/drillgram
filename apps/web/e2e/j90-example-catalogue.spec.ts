import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J90 Start from an example of the catalogue: docs/journeys.md#j90-start-from-an-example-of-the-catalogue

const CATALOGUE: [group: string, examples: string[]][] = [
  ['C4', ['Bookshop']],
  ['AWS', ['Three-tier web app', 'Serverless API', 'Data lake']],
  ['Google Cloud', ['Web app on Cloud Run', 'Microservices on GKE', 'Analytics pipeline']],
]

/** What stands over the canvas: nothing of a diagram may lie under it. */
const over = (page: Page, editor: DiagramEditor) => ({
  toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
  minimap: editor.canvas.getByRole('img', { name: 'Minimap' }),
  title: editor.heading,
})

/** The catalogue, opened from the Import menu: it is there whatever the workspace holds. */
async function openCatalogue(page: Page) {
  await page.getByRole('button', { name: 'Import' }).click()
  await page.getByRole('menuitem', { name: /^Examples/ }).click()
  const catalogue = page.getByRole('dialog', { name: 'Examples' })
  await expect(catalogue).toBeVisible()
  return catalogue
}

test('J90 The catalogue offers whole sets of C4, AWS and Google Cloud; one comes into an empty workspace as one change', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Browse examples' }).click()
  const catalogue = page.getByRole('dialog', { name: 'Examples' })
  for (const [group, examples] of CATALOGUE) {
    await expect(catalogue.getByRole('region', { name: group }).getByRole('heading', { level: 4 })).toHaveText(examples)
  }
  const threeTier = catalogue.getByRole('article', { name: 'Three-tier web app' })
  await expect(threeTier).toContainText('Availability Zones')
  await expect(threeTier).toContainText('Structure, Page request')
  await expect(catalogue.getByRole('article', { name: 'Bookshop' })).toContainText('Structure, Deployment')

  await threeTier.getByRole('button', { name: 'Add Three-tier web app' }).click()
  await expect(catalogue).toHaveCount(0)
  // Into the workspace that is open: it was empty.
  const workspace = editor.workspace
  await expect(workspace).toContainText('My workspace')
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Application Load Balancer')).toBeVisible()
  // Drawn as AWS draws it: the service's own icon, in AWS's frames inside each other.
  await expect(editor.element('CloudFront').getByRole('img').first()).toBeVisible()
  for (const frame of ['AWS Cloud', 'eu-central-1', 'shop-vpc', 'eu-central-1a', 'eu-central-1b', 'Public subnet a', 'App subnet b', 'Data subnet a']) {
    await expect(editor.group(frame)).toBeVisible()
  }
  await expect(editor.key).toContainText('VPC (AWS)')
  // All of it on the screen, as the bookshop of J21.
  await expect.poll(async () => editor.outOfSight([...(await editor.groups.all()), ...(await editor.cards.all())], over(page, editor))).toEqual([])

  // A flow tells what a page request does, step by step (J13).
  await expect(editor.views).toHaveText(['Structure', 'Page request'])
  await editor.views.filter({ hasText: 'Page request' }).click()
  await expect(editor.heading).toHaveText('Dynamic View: Overview - Page request')
  await expect(editor.flowSteps).toHaveCount(7)
  await expect(editor.relationship('3. Forwards the request [HTTPS]')).toBeVisible()

  // One change: undo takes all of it, and the catalogue is offered again.
  await editor.views.filter({ hasText: 'Structure' }).click()
  await editor.undo()
  await expect(editor.cards).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Browse examples' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J90 An example comes onto the open view, beside what is there, as one change', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  const workspace = editor.workspace
  await editor.addElement('Software System', 'Online Shop')

  let catalogue = await openCatalogue(page)
  await expect(catalogue).toContainText('comes onto this diagram, beside what is there')
  await catalogue.getByRole('button', { name: 'Add Web app on Cloud Run' }).click()
  await expect(catalogue).toHaveCount(0)
  // The same workspace and the same view: what was there stays, the example stands beside it.
  await expect(workspace).toContainText('My workspace')
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Cloud Run web')).toBeVisible()
  for (const frame of ['shop-prod', 'europe-west3', 'shop-vpc', 'private-subnet']) await expect(editor.group(frame)).toBeVisible()
  const shop = await editor.element('Online Shop').boundingBox()
  const run = await editor.element('Cloud Run web').boundingBox()
  expect(run!.x).toBeGreaterThan(shop!.x + shop!.width)
  await expect.poll(async () => editor.outOfSight([...(await editor.groups.all()), ...(await editor.cards.all())], over(page, editor))).toEqual([])
  // Its flow comes along.
  await expect(editor.views).toHaveText(['Structure', 'Page request'])
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Cloud Run web')).toBeVisible()

  // Once more: a second copy beside the first, its frames and its flow named apart.
  catalogue = await openCatalogue(page)
  await catalogue.getByRole('button', { name: 'Add Web app on Cloud Run' }).click()
  await expect(catalogue).toHaveCount(0)
  await expect(editor.element('Cloud Run web')).toHaveCount(2)
  await expect(editor.group('shop-vpc 2')).toBeVisible()
  await expect(editor.views).toHaveText(['Structure', 'Page request', 'Page request 2'])

  // Each was one change: undo takes them back, one after the other; what was there stays.
  await editor.undo()
  await expect(editor.element('Cloud Run web')).toHaveCount(1)
  await editor.undo()
  await expect(editor.element('Cloud Run web')).toHaveCount(0)
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.views).toHaveText(['Structure'])
  expect(consoleErrors).toEqual([])
})

test('J90 An example goes onto no flow', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Browse examples' }).click()
  await page.getByRole('dialog', { name: 'Examples' }).getByRole('button', { name: 'Add Serverless API' }).click()
  await editor.views.filter({ hasText: 'Place an order' }).click()
  await expect(editor.flowSteps.first()).toBeVisible()
  const catalogue = await openCatalogue(page)
  await catalogue.getByRole('button', { name: 'Add Data lake' }).click()
  await expect(editor.errors.first()).toContainText('a flow shows its steps')
  await expect(editor.element('Kinesis stream')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J90 An example goes onto no sequence diagram: its cards are lifelines', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.newSequenceDiagram('Checkout')
  const catalogue = await openCatalogue(page)
  await catalogue.getByRole('button', { name: 'Add Data lake' }).click()
  await expect(editor.errors.first()).toContainText('a sequence diagram draws an interaction')
  await expect(editor.element('Kinesis stream')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J90 Every example opens whole on the screen', async ({ page, editor, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'Every example of the catalogue opened in turn: more than 30 seconds in WebKit on a CI runner.')
  await editor.open()
  for (const [, examples] of CATALOGUE) {
    for (const name of examples) {
      const catalogue = await openCatalogue(page)
      await catalogue.getByRole('button', { name: `Add ${name}` }).click()
      await expect(catalogue).toHaveCount(0)
      await expect(editor.cards.first()).toBeVisible()
      await expect.poll(async () => editor.outOfSight([...(await editor.groups.all()), ...(await editor.cards.all())], over(page, editor)), name).toEqual([])
      await expect(editor.boundaryConnectors, name).toHaveCount(0)
      // Each into the empty workspace: undo takes it out again.
      await editor.undo()
      await expect(editor.cards).toHaveCount(0)
    }
  }
  expect(consoleErrors).toEqual([])
})
