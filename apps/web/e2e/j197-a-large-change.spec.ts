import { readFile, writeFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J197 A large change: docs/journeys.md#j197-a-large-change

/** An image of so many characters as a drawing holds it: a green dot, and a remark in its file as long as it takes. */
function image(characters: number): string {
  const before = 'data:image/svg+xml;base64,'
  const [begins, ends] = ['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><!--', '--><circle cx="20" cy="20" r="18" fill="#2f9e44"/></svg>']
  // Four characters for three bytes.
  const bytes = Math.floor((characters - before.length) / 4) * 3
  return before + Buffer.from(begins + 'x'.repeat(bytes - begins.length - ends.length) + ends).toString('base64')
}

/** An Excalidraw file with these images side by side. */
function drawing(images: readonly string[]): string {
  const element = (_: string, n: number) => ({ id: `image-${n}`, type: 'image', x: n * 300, y: 0, width: 200, height: 200, angle: 0, strokeColor: 'transparent', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, fileId: `file-${n}`, status: 'saved', scale: [1, 1] })
  const files = Object.fromEntries(images.map((dataURL, n) => [`file-${n}`, { mimeType: 'image/svg+xml', id: `file-${n}`, dataURL, created: 1 }]))
  return JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements: images.map(element), appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files })
}

/** Opens a drawing with these images in the import dialog and imports it. */
async function importDrawing(page: Page, editor: DiagramEditor, images: readonly string[]): Promise<void> {
  await editor.openImport('Excalidraw')
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'plan.excalidraw', mimeType: 'application/json', buffer: Buffer.from(drawing(images)) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
}

test('J197 A drawing with an image of some megabytes is saved, and so is what is done after it', async ({ editor, page, server, account, browserOf, consoleErrors }) => {
  test.skip(!server, 'Another device has it from the server')
  await editor.open()
  // The largest image a drawing may have: eight million characters.
  const plan = image(8_000_000)
  await importDrawing(page, editor, [plan])
  const report = page.getByRole('dialog', { name: 'Imported from Excalidraw' })
  await expect(report).toContainText('1 box is kept as drawn')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(editor.element('Image')).toBeVisible()
  await editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()

  // Another device of the same user has both.
  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Customer')).toBeVisible()
  await expect(other.editor.element('Image')).toBeVisible()
  expect(await (await other.editor.drawingOf(other.editor.element('Image'))).locator('image').getAttribute('href')).toBe(plan)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Imports a drawing with these images, and closes what is said of it. */
async function drawingIn(page: Page, editor: DiagramEditor, images: readonly string[]): Promise<void> {
  await importDrawing(page, editor, images)
  await page.getByRole('dialog', { name: 'Imported from Excalidraw' }).getByRole('button', { name: 'Close' }).click()
}

const LOG = '**/api/workspaces/*/log'
/** What the browser itself notes of a request that a proxy refused or cut off, here on purpose. */
const onPurpose = (text: string) => text.startsWith('Failed to load resource') || /due to access control checks/i.test(text)

/** A proxy in front of the server that takes a request of a megabyte at most, as nginx does unless told; it holds what it gets until `open`. */
async function smallProxy(page: Page): Promise<{ open: () => void; refused: () => number }> {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  let refused = 0
  await page.route(LOG, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await opened
    if ((route.request().postDataBuffer()?.length ?? 0) <= 1_000_000) return route.continue()
    refused++
    return route.fulfill({ status: 413, contentType: 'text/html', body: '<html><head><title>413 Request Entity Too Large</title></head></html>' })
  })
  return { open, refused: () => refused }
}

/**
 * How long a press may take while the dialog has a file of 18 MB, in milliseconds: far from what it takes,
 * and from the 21 s it took in WebKit while the field laid the file's text out (43 s for a paste, 0.2 s since).
 * Chromium took less than 3 s: there the journey fails on the name that is not there.
 */
const PRESS_ANSWERED = 5_000

test('J197 A drawing whose text is too long for the field is named in the dialog, which answers a press at once', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const field = await editor.openImport('Excalidraw')
  await page.keyboard.insertText('typed before')
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  const large = { name: 'plan.excalidraw', mimeType: 'application/json', buffer: Buffer.from(drawing([image(6_000_000), image(6_000_000), image(6_000_000)])) }
  await dialog.getByLabel('Open a file').setInputFiles(large)
  const began = Date.now()
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  const took = Date.now() - began
  expect(took, 'the page stood still after the file was opened').toBeLessThan(PRESS_ANSWERED)

  // Named with its size in place of its text, and still there with what became of it.
  const file = dialog.getByRole('list', { name: 'File' }).getByRole('listitem')
  await expect(dialog.getByRole('alert')).toContainText('too large for one change')
  await expect(file).toHaveText(/^plan\.excalidraw\s*18 MB$/)
  await expect(field).toHaveCount(0)

  // Taken out again: the field has what was typed before, and takes what is typed.
  await dialog.getByRole('button', { name: 'Paste text instead' }).click()
  await expect(file).toHaveCount(0)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(field).toHaveValue('typed before')
  await editor.expectCursorStaysIn(field)
  expect(consoleErrors).toEqual([])
})

test('J197 A drawing pasted whose text is too long for the field is named in the dialog too, which answers a press at once', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const field = await editor.openImport('Excalidraw')
  await page.keyboard.insertText('typed before')
  // Another program's copy: what the page says is copied goes to the browser's clipboard, and the keys paste it.
  await page.evaluate((text) => {
    document.addEventListener('copy', (event) => (event.preventDefault(), event.stopImmediatePropagation(), event.clipboardData!.setData('text/plain', text)), { capture: true, once: true })
  }, drawing([image(6_000_000), image(6_000_000), image(6_000_000)]))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+c')
  const began = Date.now()
  await page.keyboard.press('ControlOrMeta+v')
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  expect(Date.now() - began, 'the page stood still after the paste').toBeLessThan(PRESS_ANSWERED)

  const text = dialog.getByRole('list', { name: 'Text' }).getByRole('listitem')
  await expect(dialog.getByRole('alert')).toContainText('too large for one change')
  await expect(text).toHaveText(/^Pasted text\s*18 MB$/)
  await dialog.getByRole('button', { name: 'Paste text instead' }).click()
  await expect(field).toHaveValue('typed before')
  expect(consoleErrors).toEqual([])
})

test('J197 A drawing that is too large for one change is refused in the dialog, and what is done after it is saved', async ({ editor, page, server, account, browserOf, consoleErrors }) => {
  await editor.open()
  await importDrawing(page, editor, [image(6_000_000), image(6_000_000), image(6_000_000)])
  // It says how large one may be and what to do, and the dialog stays for another file.
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  await expect(dialog).toContainText('too large for one change, which may be 16 MB at most. Nothing was changed. Use smaller images')
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'plan.excalidraw', mimeType: 'application/json', buffer: Buffer.from(drawing([image(60_000)])) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await page.getByRole('dialog', { name: 'Imported from Excalidraw' }).getByRole('button', { name: 'Close' }).click()
  await expect(editor.element('Image')).toHaveCount(1)
  await editor.addElement('Person', 'Customer')
  await editor.waitUntilSaved()

  // Kept where the workspace is: on the server, or in this browser.
  const kept = server ? (await browserOf(account)).editor : editor
  if (server) await kept.open()
  else await page.reload()
  await expect(kept.element('Customer')).toBeVisible()
  await expect(kept.element('Image')).toHaveCount(1)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J197 A change a proxy in front does not take is taken back with what needs it, the card says so, and the rest is saved', async ({ editor, page, server, account, browserOf, consoleErrors }) => {
  test.skip(!server, 'Without a server nothing stands between the app and where it keeps a workspace')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  // The proxy is slow with it: more is done meanwhile, with the drawing and beside it.
  const proxy = await smallProxy(page)
  await drawingIn(page, editor, [image(2_000_000)])
  await editor.rename('Image', 'Floor plan')
  await expect(editor.element('Floor plan')).toBeVisible()
  await editor.addElement('Person', 'Customer')
  await editor.rename('Online Shop', 'Shop')
  proxy.open()

  const card = editor.errors.filter({ hasText: 'does not take a change as large as this one' })
  await expect(card).toContainText('It was taken back, and with it what you did since that needs it; the rest is kept.')
  // By name: the drawing, and what it was renamed to.
  await expect(card).toContainText(/• .*• .*Floor plan/s)
  await expect(editor.element('Floor plan')).toHaveCount(0)
  await expect(editor.element('Image')).toHaveCount(0)
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Shop')).toBeVisible()
  await expect(editor.errors).toHaveCount(1)
  // An undo takes back what was done last, not something of the drawing.
  await editor.undo()
  await expect(editor.element('Online Shop')).toBeVisible()
  await editor.redo()
  await expect(editor.element('Shop')).toBeVisible()
  await editor.waitUntilSaved()
  // The card is about work that is gone: no change takes it away, only who has read it.
  await expect(card).toHaveCount(1)

  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Customer')).toBeVisible()
  await expect(other.editor.element('Shop')).toBeVisible()
  await expect(other.editor.element('Image')).toHaveCount(0)
  // Refused once with the others, and once alone.
  expect(proxy.refused()).toBeLessThanOrEqual(3)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

/**
 * A browser as the release before left it: the server answered 413 to the drawing, which that release
 * took for a server that does not answer. It waits in the browser with all that was done since.
 */
async function stuck(page: Page, editor: DiagramEditor, plan: string): Promise<void> {
  await editor.open()
  await page.route(LOG, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()))
  await drawingIn(page, editor, [plan])
  await expect(editor.errors).toContainText('The server does not answer')
  await editor.addElement('Person', 'Customer')
  const outbox = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('drillgram.outbox.')).map(([, value]) => value as string))
  expect((JSON.parse(outbox[0]!) as { entries: { event: { type: string } }[] }).entries.map(({ event }) => event.type)).toEqual(['diagramImported', 'objectAdded'])
  await page.unroute(LOG)
}

test('J197 What waited in a browser because the server took no change so large is written when the page is loaded again', async ({ editor, page, server, account, browserOf, consoleErrors }) => {
  test.skip(!server, 'Without a server nothing waits')
  await stuck(page, editor, image(4_400_000))
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Image')).toBeVisible()
  await editor.waitUntilSaved()
  await expect(editor.errors).toHaveCount(0)
  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Customer')).toBeVisible()
  await expect(other.editor.element('Image')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J197 What waited in a browser because a proxy took no change so large is taken back with a card, and what was done since is written', async ({ editor, page, server, account, browserOf, consoleErrors }) => {
  test.skip(!server, 'Without a server nothing waits')
  await stuck(page, editor, image(2_000_000))
  ;(await smallProxy(page)).open()
  await page.reload()
  await expect(editor.errors.filter({ hasText: 'does not take a change as large as this one' })).toContainText('It was taken back; what you did since is kept')
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Image')).toHaveCount(0)
  await editor.waitUntilSaved()
  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Customer')).toBeVisible()
  await expect(other.editor.element('Image')).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J197 A workspace that holds a larger change from before opens from its file whole, is changed, undone and exported; a server says that it does not take it', async ({ editor, page, server, consoleErrors }, testInfo) => {
  // A file as a release without a limit wrote it: a drawing of three large images, made in one change.
  await editor.open()
  const small = image(400)
  await drawingIn(page, editor, [small, small, small])
  await expect(editor.element('Image')).toHaveCount(3)
  const exported = async (name: string) => {
    await editor.workspace.click()
    const saving = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Export workspace' }).click()
    const file = testInfo.outputPath(name)
    await (await saving).saveAs(file)
    return file
  }
  const file = await exported('small.drillgram.json')
  const plan = image(6_000_000)
  const large = (await readFile(file, 'utf8')).replaceAll(small, plan)
  expect(Buffer.byteLength(large)).toBeGreaterThan(18_000_000)
  await writeFile(testInfo.outputPath('large.drillgram.json'), large)
  await editor.workspace.click()
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Import workspace' }).click()
  await (await choosing).setFiles(testInfo.outputPath('large.drillgram.json'))

  if (server) {
    await expect(editor.errors).toContainText('This workspace holds a change that is larger than this server takes, so nothing of it was brought here.')
    // Half a workspace is none.
    await editor.workspace.click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['My workspace'])
    expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
    return
  }
  await expect(editor.workspace).toContainText('(imported)')
  await expect(editor.element('Image')).toHaveCount(3)
  await editor.addElement('Person', 'Customer')
  await editor.undo()
  await expect(editor.element('Customer')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('Image')).toHaveCount(0)
  await editor.redo()
  await editor.redo()
  await expect(editor.element('Customer')).toBeVisible()
  await page.reload()
  await expect(editor.element('Image')).toHaveCount(3)
  await expect(editor.element('Customer')).toBeVisible()
  const again = await readFile(await exported('again.drillgram.json'), 'utf8')
  expect(again.split(plan)).toHaveLength(large.split(plan).length)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
