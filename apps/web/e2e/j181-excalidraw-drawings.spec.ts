import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J181 Figures of a drawing that are no shape of ours come in drawn, to convert:
// docs/journeys.md#j181-figures-of-a-drawing-that-are-no-shape-of-ours-come-in-drawn-to-convert

/** What every element of an Excalidraw scene says of itself, whatever it is. */
const base = (id: string, type: string, x: number, y: number, width: number, height: number, more: Record<string, unknown> = {}) => ({
  id,
  type,
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
  ...more,
})

const text = (id: string, said: string, x: number, y: number, containerId: string | null, more: Record<string, unknown> = {}) =>
  base(id, 'text', x, y, said.length * 10, 25, { text: said, originalText: said, fontSize: 20, fontFamily: 5, textAlign: 'left', verticalAlign: 'top', containerId, ...more })

const line = (id: string, x: number, y: number, points: [number, number][], more: Record<string, unknown> = {}) =>
  base(id, 'line', x, y, Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1])), { points, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null, ...more })

/** A green dot, as an SVG file the drawing holds. */
const DOT = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#2f9e44"/></svg>').toString('base64')}`

/**
 * A made-up drawing: a rectangle "API" with an arrow to a database drawn of its own figures, as
 * Excalidraw groups them (two ellipses and two lines, the text "Orders DB" in them); a scribble; an
 * image; the text "Notes" underlined by a line that joins nothing.
 */
const SCENE = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    base('api', 'rectangle', 0, 0, 200, 80, { boundElements: [{ id: 'api-text', type: 'text' }, { id: 'reads', type: 'arrow' }] }),
    text('api-text', 'API', 80, 28, 'api', { textAlign: 'center', verticalAlign: 'middle' }),
    base('db-top', 'ellipse', 400, 0, 140, 36, { groupIds: ['db'] }),
    base('db-bottom', 'ellipse', 400, 104, 140, 36, { groupIds: ['db'], boundElements: [{ id: 'reads', type: 'arrow' }] }),
    line('db-left', 400, 18, [[0, 0], [0, 104]], { groupIds: ['db'] }),
    line('db-right', 540, 18, [[0, 0], [0, 104]], { groupIds: ['db'] }),
    text('db-text', 'Orders DB', 425, 58, null, { groupIds: ['db'] }),
    base('reads', 'arrow', 202, 40, 196, 80, {
      points: [[0, 0], [196, 80]],
      startBinding: { elementId: 'api', focus: 0, gap: 2 },
      endBinding: { elementId: 'db-bottom', focus: 0, gap: 2 },
      startArrowhead: null,
      endArrowhead: 'arrow',
    }),
    base('scribble', 'freedraw', 0, 260, 80, 30, { points: [[0, 0], [20, 30], [40, 0], [60, 30], [80, 0]], pressures: [], simulatePressure: true }),
    base('dot', 'image', 300, 260, 40, 40, { fileId: 'dot-file', status: 'saved', scale: [1, 1] }),
    text('notes', 'Notes', 600, 260, null),
    line('underline', 600, 292, [[0, 0], [60, 0]]),
  ],
  appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
  files: { 'dot-file': { mimeType: 'image/svg+xml', id: 'dot-file', dataURL: DOT, created: 1 } },
}

async function importScene(page: Page, editor: { openImport(format: 'Excalidraw'): Promise<unknown> }) {
  await editor.openImport('Excalidraw')
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'orders.excalidraw', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(SCENE)) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  const report = page.getByRole('dialog', { name: 'Imported from Excalidraw' })
  await expect(report).toContainText(
    '6 boxes and 1 connection came in, each where the drawing has it. 4 boxes are kept as drawn, marked red until they are converted to Drillgram shapes. Nothing was left out.',
  )
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('J181 What a drawing has no shape of ours for comes in drawn, marked red, and converts to a Drillgram shape', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await importScene(page, editor)

  // "API" is a box of ours; the database is one card that shows its figures as they were drawn,
  // and the arrow bound to one of its figures joins that card.
  await expect(editor.element('API').getByTestId('card-drawing')).toHaveCount(0)
  const db = editor.element('Orders DB')
  const drawn = db.getByTestId('card-drawing')
  await expect(drawn).toBeVisible()
  await expect(drawn.locator('ellipse')).toHaveCount(2)
  await expect(drawn.locator('path')).toHaveCount(2)
  await expect(drawn.locator('text')).toHaveText('Orders DB')
  await expect(editor.line('API to Orders DB')).toHaveCount(1)
  // Marked red, with the button that makes it one of ours.
  await expect(db).toHaveAttribute('data-drawn', 'true')
  await expect(drawn).toHaveCSS('outline-style', 'dashed')
  await expect(drawn).toHaveCSS('outline-color', 'rgb(220, 38, 38)')
  await expect(editor.element('API')).not.toHaveAttribute('data-drawn', 'true')

  // The scribble, the image and the loose line come in drawn too, each where the drawing has it.
  await expect(editor.element('Drawing').getByTestId('card-drawing').locator('path')).toHaveCount(1)
  await expect(editor.element('Image').getByTestId('card-drawing').locator('image')).toHaveAttribute('href', DOT)
  await expect(editor.element('Line').getByTestId('card-drawing').locator('path')).toHaveCount(1)
  await expect(editor.element('Notes').getByTestId('card-shape')).toHaveAttribute('data-shape', 'text')
  // The line lies under "Notes", as drawn: below the middle of its words, across them.
  const [notes, under] = await Promise.all(['Notes', 'Line'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(under.y).toBeGreaterThan(notes.y + notes.height / 2)
  expect(under.y).toBeLessThan(notes.y + notes.height)
  expect(under.x + under.width / 2).toBeGreaterThan(notes.x)
  expect(under.x + under.width / 2).toBeLessThan(notes.x + notes.width)

  // Converted, it is the shape picked: its name, its place and its line stay; it is red no more.
  const before = (await db.boundingBox())!
  await editor.convertDrawing('Orders DB', 'Database (Basic)')
  await expect(db.getByTestId('card-drawing')).toHaveCount(0)
  await expect(db).not.toHaveAttribute('data-drawn', 'true')
  await expect(db.getByTestId('card-shape')).toHaveAttribute('data-shape', 'cylinder')
  await expect(editor.line('API to Orders DB')).toHaveCount(1)
  const after = (await db.boundingBox())!
  expect(Math.abs(after.x - before.x)).toBeLessThan(2)
  expect(Math.abs(after.y - before.y)).toBeLessThan(2)
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Changed "Orders DB" from a drawing to a cylinder/)
  await editor.openHistory()

  // One undo takes it back to the drawing; redo converts it again; kept over a reload.
  await editor.undo()
  await expect(db.getByTestId('card-drawing')).toBeVisible()
  await editor.redo()
  await expect(db.getByTestId('card-shape')).toHaveAttribute('data-shape', 'cylinder')
  await page.reload()
  await expect(editor.element('Orders DB').getByTestId('card-shape')).toHaveAttribute('data-shape', 'cylinder')
  await expect(editor.element('Drawing').getByTestId('card-drawing')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J181 Every kind is offered to convert a drawing to, and none of them is marked as what it is now', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await importScene(page, editor)
  await editor.element('Drawing').getByRole('button', { name: 'Convert to Drillgram shape' }).click()
  const dialog = editor.convertDialog('Drawing')
  await expect(dialog.getByRole('group', { name: 'Basic' })).toBeVisible()
  // A drawing is no box of ours yet: even the plain box is there to pick.
  await expect(dialog.getByRole('option', { name: 'Box (Basic)', exact: true })).not.toHaveAttribute('aria-disabled', 'true')
  await dialog.getByRole('option', { name: 'Box (Basic)', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(editor.element('Drawing').getByTestId('card-drawing')).toHaveCount(0)
  await expect(editor.element('Drawing')).not.toHaveAttribute('data-drawn', 'true')
  expect(consoleErrors).toEqual([])
})
