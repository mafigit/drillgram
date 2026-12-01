import { test, expect } from './fixtures.ts'

// J100 Containers from a Docker Compose file, and what differs: docs/journeys.md#j100-containers-from-a-docker-compose-file-and-what-differs

const SHOP = `name: shop
services:
  web:
    build: ./web
    depends_on: [api]
  api:
    image: ghcr.io/acme/shop-api:1.4@sha256:0123456789abcdef
    labels:
      org.opencontainers.image.description: Serves the shop
    depends_on:
      db:
        condition: service_healthy
  db:
    image: docker.io/library/postgres:16
  cache:
    image: redis:latest
`

/** The same project later: a newer API, a mailer, and no cache. */
const LATER = `name: shop
services:
  web:
    build: ./web
  api:
    image: ghcr.io/acme/shop-api:1.5
  db:
    image: postgres:16
  mailer:
    image: acme/mailer:2
    labels:
      - com.drillgram.description=Sends the order mails
`

test('J100 Containers from a Docker Compose file, and what differs between the file and the model', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // On the Overview, a software system named after the project, with a container per service.
  await editor.importDiagram('Docker Compose', SHOP)
  await expect(editor.element('shop')).toBeVisible()
  await expect(editor.cards).toHaveCount(1)
  await editor.drillDown('shop')
  for (const name of ['web', 'api', 'db', 'cache']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('api')).toContainText('Container: acme/shop-api:1.4')
  await expect(editor.element('api')).toContainText('Serves the shop')
  await expect(editor.element('web')).toContainText('Container: build: ./web')
  await expect(editor.element('cache')).toContainText('Container: redis')
  await expect(editor.relationship('Depends on')).toHaveCount(2)
  await editor.backTo('Overview')
  // One undo takes the import back.
  await editor.undo()
  await expect(editor.element('shop')).toHaveCount(0)
  await editor.redo()
  await expect(editor.element('shop')).toBeVisible()

  // A file that is no Compose file is refused at its line, and nothing is added.
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Docker Compose' }).click()
  await page.getByRole('textbox', { name: 'Docker Compose', exact: true }).fill('services:\n  web:\n    depends_on: [db]\n')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog')).toContainText('Line 2: The service web depends on db, which the file does not have')
  await page.keyboard.press('Escape')
  await expect(editor.cards).toHaveCount(1)

  // Later, the file and the model differ: what differs is listed, and each entry fixed alone.
  await editor.compareWithCompose('shop', LATER)
  const drift = editor.drift('shop')
  await expect(drift.getByRole('list', { name: 'Not in the model' })).toContainText('mailer')
  await expect(drift.getByRole('list', { name: 'Not in the model' })).toContainText('acme/mailer:2')
  await expect(drift.getByRole('list', { name: 'Different' })).toContainText('api')
  await expect(drift.getByRole('list', { name: 'Different' })).toContainText('acme/shop-api:1.4 in the model, acme/shop-api:1.5 in the file')
  await expect(drift.getByRole('list', { name: 'Not in the file' })).toContainText('cache')
  // A press on an entry selects its box.
  await drift.getByRole('button', { name: /^cache/ }).click()
  await expect(editor.title).toContainText('shop')
  await expect(editor.element('cache')).toHaveClass(/selected/)
  await drift.getByRole('button', { name: 'Update api' }).click()
  await expect(editor.element('api')).toContainText('Container: acme/shop-api:1.5')
  await expect(drift.getByRole('list', { name: 'Different' })).toHaveCount(0)
  await drift.getByRole('button', { name: 'Add mailer' }).click()
  await expect(editor.element('mailer')).toContainText('Sends the order mails')
  await expect(drift.getByRole('list', { name: 'Not in the model' })).toHaveCount(0)
  // Each fix is one change.
  await editor.undo()
  await expect(editor.element('mailer')).toHaveCount(0)
  await expect(drift.getByRole('list', { name: 'Not in the model' })).toContainText('mailer')
  await drift.getByRole('button', { name: 'Close' }).click()
  await expect(drift).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
