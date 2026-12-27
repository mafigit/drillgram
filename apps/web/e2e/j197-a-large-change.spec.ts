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
  const element = (_: string, n: number) => ({ id: `image-${n}`, type: 'image', x: n * 100, y: 0, width: 40, height: 40, angle: 0, strokeColor: 'transparent', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, fileId: `file-${n}`, status: 'saved', scale: [1, 1] })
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

test('J197 A drawing with an image of some megabytes is saved, and so is what is done after it', async ({ editor, page, account, browserOf, consoleErrors }) => {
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
