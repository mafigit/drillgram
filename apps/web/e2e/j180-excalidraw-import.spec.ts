import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J180 Import an Excalidraw drawing: docs/journeys.md#j180-import-an-excalidraw-drawing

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
  base(id, 'text', x, y, said.length * 10, 25, { text: said, originalText: said, fontSize: 20, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId, ...more })

/**
 * A made-up drawing: a frame "Checkout" round a blue box "Cart" and an ellipse "Pay", a dashed red
 * arrow "Goes to" from one to the other; a diamond "Paid?" under "Pay" that an arrow reaches
 * without being bound to it; a text "Notes" on its own; a scribble, kept as drawn (J181).
 */
const SCENE = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    base('frame-1', 'frame', 60, 40, 620, 220, { name: 'Checkout' }),
    base('cart', 'rectangle', 100, 100, 180, 90, { backgroundColor: '#a5d8ff', frameId: 'frame-1', boundElements: [{ id: 'cart-text', type: 'text' }, { id: 'goes', type: 'arrow' }] }),
    text('cart-text', 'Cart', 170, 132, 'cart', { frameId: 'frame-1' }),
    base('pay', 'ellipse', 460, 100, 180, 90, { frameId: 'frame-1', boundElements: [{ id: 'pay-text', type: 'text' }, { id: 'goes', type: 'arrow' }] }),
    text('pay-text', 'Pay', 530, 132, 'pay', { frameId: 'frame-1' }),
    base('goes', 'arrow', 282, 145, 176, 0, {
      strokeColor: '#e03131',
      strokeStyle: 'dashed',
      frameId: 'frame-1',
      points: [[0, 0], [176, 0]],
      startBinding: { elementId: 'cart', focus: 0, gap: 2 },
      endBinding: { elementId: 'pay', focus: 0, gap: 2 },
      startArrowhead: null,
      endArrowhead: 'arrow',
      boundElements: [{ id: 'goes-text', type: 'text' }],
    }),
    text('goes-text', 'Goes to', 335, 132, 'goes', { frameId: 'frame-1' }),
    base('paid', 'diamond', 460, 420, 180, 120, { boundElements: [{ id: 'paid-text', type: 'text' }] }),
    text('paid-text', 'Paid?', 525, 467, 'paid'),
    base('then', 'arrow', 550, 192, 0, 224, { points: [[0, 0], [0, 224]], startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: 'arrow' }),
    text('notes', 'Notes', 100, 450, null),
    // Excalidraw's own sticky note, pink, on its own right of the diamond.
    base('note', 'stickynote', 760, 420, 134, 134, { backgroundColor: '#ffc9c9', boundElements: [{ id: 'note-text', type: 'text' }] }),
    text('note-text', 'Ask legal', 780, 470, 'note'),
    base('scribble', 'freedraw', 100, 560, 50, 20, { points: [[0, 0], [50, 20]], pressures: [], simulatePressure: true }),
    base('gone', 'rectangle', 900, 900, 100, 100, { isDeleted: true }),
  ],
  appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
  files: {},
}

async function openExcalidrawImport(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Import Excalidraw' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** What the import says once the drawing is in: what came and what was left out. Closed, it is gone. */
async function closeReport(page: Page, says: string) {
  const report = page.getByRole('dialog', { name: 'Imported from Excalidraw' })
  await expect(report).toContainText(says)
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/**
 * A drawing of Excalidraw for Obsidian as the plugin keeps it by default: packed with LZ-String
 * (`compressToBase64`, lz-string 1.5.0, of a drawing of ours: a rectangle "Größe 名前").
 */
const OBSIDIAN = [
  '---',
  '',
  'excalidraw-plugin: parsed',
  'tags: [excalidraw]',
  '',
  '---',
  '# Excalidraw Data',
  '## Drawing',
  '```compressed-json',
  'N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcmTGAWxkbBoQBtUHgQh0ZcNDiJ8MVGHSMA5p0nIEABnIQt5InjAALBAEYAbNpBGY2ZUbAIAHJoC+pEbjGPykWN5QfEA14FitdUKsDXGNnKxs7B1YAVl9AsQBxfAA3gH2YAAJAWBVAWSVJVCZFbEZqAEkvRAlXAF1XIA==',
  '```',
  '%%',
].join('\n')

test('J180 An Excalidraw drawing comes in as it was drawn', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Already here')
  const field = await editor.openImport('Excalidraw')
  const dialog = await openExcalidrawImport(page)
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'checkout.excalidraw', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(SCENE)) })
  await expect(field).not.toHaveValue('')
  // It is read off the page's thread: the button says it works until the drawing is in.
  const busy = await editor.recordAttribute(dialog.getByRole('button', { name: 'Import diagram' }), 'aria-busy')
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  // What came, and what the import left out.
  await closeReport(page, '6 boxes, 2 connections and 1 frame came in, each where the drawing has it. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Nothing was left out.')
  expect(await busy()).toEqual(['true', 'false'])

  // Every shape and text is a box on the open diagram, beside what was there; the scribble one kept
  // as drawn (J181); what was deleted in the drawing does not come.
  for (const name of ['Cart', 'Pay', 'Paid?', 'Notes', 'Ask legal', 'Already here']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('Drawing').getByTestId('card-drawing')).toBeVisible()
  await expect(editor.element('Checkout')).toHaveCount(0)

  // Each keeps its look: its outline and its colour.
  await expect(editor.element('Pay').getByTestId('card-shape')).toHaveAttribute('data-shape', 'circle')
  await expect(editor.element('Paid?').getByTestId('card-shape')).toHaveAttribute('data-shape', 'diamond')
  await expect(editor.element('Notes').getByTestId('card-shape')).toHaveAttribute('data-shape', 'text')
  await expect(editor.element('Cart').locator('[data-fill="blue"]')).toHaveCount(1)
  await expect(editor.element('Pay').locator('[data-fill]')).toHaveCount(0)

  // The frame is a frame round the same cards, with its name.
  await expect(editor.group('Checkout')).toBeVisible()

  // The arrows are connections: the bound one with its label, its colour and its dashes; the one
  // that only ends at the diamond reaches it too.
  const goes = editor.relationship('Goes to')
  await expect(goes).toHaveAttribute('data-colour', 'red')
  await expect(goes).toHaveAttribute('data-line', 'dashed')
  await expect(editor.line('Pay to Paid?')).toHaveCount(1)

  // They stand where the drawing has them: Cart left of Pay in a row, Paid? under Pay, Notes
  // under Cart, left of Paid?.
  const [cart, pay, paid, notes] = await Promise.all(['Cart', 'Pay', 'Paid?', 'Notes'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(cart.x + cart.width).toBeLessThan(pay.x)
  expect(Math.abs(cart.y - pay.y)).toBeLessThan(4)
  expect(paid.y).toBeGreaterThan(pay.y + pay.height)
  expect(Math.abs(paid.x + paid.width / 2 - (pay.x + pay.width / 2))).toBeLessThan(4)
  expect(notes.y).toBeGreaterThan(cart.y + cart.height)
  expect(notes.x + notes.width).toBeLessThan(paid.x)
  // A box keeps its size where its text fits: the diamond is taller than the box.
  expect(paid.height).toBeGreaterThan(cart.height)
  // The sticky note is a sticky note of its paper, where the drawing has it: right of the diamond, level with it.
  await expect(editor.element('Ask legal').getByTestId('card-shape')).toHaveAttribute('data-shape', 'stickyNote')
  await expect(editor.element('Ask legal').locator('[data-fill="red"]')).toHaveCount(1)
  const note = (await editor.element('Ask legal').boundingBox())!
  expect(note.x).toBeGreaterThan(paid.x + paid.width)
  expect(Math.abs(note.y - paid.y)).toBeLessThan(4)

  // One change: one undo takes it all back.
  await editor.undo()
  await expect(editor.element('Cart')).toHaveCount(0)
  await expect(editor.element('Already here')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J180 Elements copied in Excalidraw are pasted in; what is no drawing is said at the field', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const field = await editor.openImport('Excalidraw')
  await page.keyboard.insertText('{"type": "something else"}')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('no Excalidraw drawing')
  await expect(page.getByRole('dialog')).toHaveCount(1)

  // What Excalidraw puts on the clipboard: the elements, without the rest of the scene.
  await field.fill(JSON.stringify({ type: 'excalidraw/clipboard', elements: SCENE.elements.slice(1, 8), files: {} }))
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, '3 boxes and 1 connection came in')
  await expect(editor.element('Cart')).toBeVisible()
  await expect(editor.element('Pay')).toBeVisible()
  await expect(editor.relationship('Goes to')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J180 A drawing of Excalidraw for Obsidian comes in, packed as the plugin keeps it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('Excalidraw')
  const dialog = await openExcalidrawImport(page)
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'Drawing.excalidraw.md', mimeType: 'text/markdown', buffer: Buffer.from(OBSIDIAN) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, 'Nothing was left out.')
  await expect(editor.element('Größe 名前')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J180 An Excalidraw drawing pasted where another format was chosen is read as one', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('Mermaid')
  await page.keyboard.insertText(JSON.stringify(SCENE))
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, '1 box is kept as drawn')
  await expect(editor.element('Cart')).toBeVisible()
  await expect(editor.group('Checkout')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

/**
 * A made-up drawing whose shapes lie on each other, as drawings have them: a box "Service" drawn
 * with two shadows under it (three rectangles, a little down and right of each other), a box
 * "Notes" with a text that runs over its right edge, and a box "Far" well to the right.
 */
const LAID_ON = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    base('shadow-2', 'rectangle', 16, 16, 120, 80),
    base('shadow-1', 'rectangle', 8, 8, 120, 80),
    base('service', 'rectangle', 0, 0, 120, 80, { backgroundColor: '#ffec99', boundElements: [{ id: 'service-text', type: 'text' }] }),
    text('service-text', 'Service', 25, 28, 'service'),
    base('notes', 'rectangle', 300, 0, 300, 200, { boundElements: [{ id: 'notes-text', type: 'text' }] }),
    text('notes-text', 'Notes', 425, 10, 'notes'),
    text('body', 'Runs over the edge of its box', 320, 80, null, { width: 320, textAlign: 'left' }),
    base('far', 'rectangle', 1000, 0, 120, 80, { boundElements: [{ id: 'far-text', type: 'text' }] }),
    text('far-text', 'Far', 1045, 28, 'far'),
  ],
  appState: {},
  files: {},
}

test('J180 A drawing whose shapes lie on each other comes in as drawn: not spread, nothing moved', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('Excalidraw')
  const dialog = await openExcalidrawImport(page)
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'laid-on.excalidraw', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(LAID_ON)) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, '4 boxes came in, each where the drawing has it. Nothing was left out.')

  // The box and its shadows are one box of our stacked shape.
  await expect(editor.element('Service').getByTestId('card-shape')).toHaveAttribute('data-shape', 'processes')
  await expect(editor.element('Rectangle')).toHaveCount(0)
  const [service, notes, body, far] = await Promise.all(['Service', 'Notes', 'Runs over the edge of its box', 'Far'].map(async (name) => (await editor.element(name).boundingBox())!))
  // As far apart as drawn, for the size they are drawn (the stack is 136 wide, "Far" 1,000 to its right): not spread.
  expect((far.x - service.x) / service.width).toBeCloseTo(1000 / 136, 0)
  // The text still lies over the edge of its box, as drawn.
  expect(body.x).toBeGreaterThan(notes.x)
  expect(body.x).toBeLessThan(notes.x + notes.width)
  expect(body.x + body.width).toBeGreaterThan(notes.x + notes.width)
  expect(body.y).toBeGreaterThan(notes.y)
  expect(body.y).toBeLessThan(notes.y + notes.height)
  expect(consoleErrors).toEqual([])
})

/**
 * A made-up drawing of a notes panel, as system-design drawings have them: a title and many lines
 * written on a rectangle, and a box "Far" well to its right, so that the whole is seen far out.
 */
const NOTES_LINES = ['1. Users upload files', '2. Files are shared', '3. Changes reach every device', '4. Old versions stay', '# of Reads = # of Writes']
const NOTES_PANEL = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    base('panel', 'rectangle', 0, 0, 400, 220),
    text('title', 'Requirements', 20, 10, null, { textAlign: 'left' }),
    base('lines', 'text', 20, 50, 340, 150, { text: NOTES_LINES.join('\n'), originalText: NOTES_LINES.join('\n'), fontSize: 20, fontFamily: 5, textAlign: 'left', verticalAlign: 'top', containerId: null }),
    base('far', 'rectangle', 3000, 0, 120, 80, { boundElements: [{ id: 'far-text', type: 'text' }] }),
    text('far-text', 'Far', 3045, 28, 'far'),
  ],
  appState: {},
  files: {},
}

test('J180 Far out, a drawing\'s text shows small, as the drawing does, where text of ours waits', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('Excalidraw')
  const dialog = await openExcalidrawImport(page)
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'notes.excalidraw', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(NOTES_PANEL)) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, '2 boxes came in, each where the drawing has it. Nothing was left out.')
  await editor.fitToScreen()
  await editor.clickCanvas()
  const zoom = () => editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
  await expect.poll(zoom).toBeLessThan(0.5)
  // Every line shows, as written, smaller than 10 px of the screen: the drawing's own size there.
  const panel = editor.element('Requirements')
  for (const line of NOTES_LINES) await expect(panel.getByText(line)).toBeVisible()
  const size = await panel.locator('.card-text').evaluate((text) => parseFloat(getComputedStyle(text).fontSize))
  expect(size * (await zoom())).toBeLessThan(10)
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
  // The text a person writes waits there, too long to read whole (J9, J98).
  const long = 'Keeps the stock of every book, takes the orders from the shop and sends the parcels out.'
  await editor.addElement('Software System', 'Warehouse', { description: long })
  await editor.fitToScreen()
  await editor.clickCanvas()
  await expect.poll(zoom).toBeLessThan(0.5)
  await expect(editor.element('Warehouse').getByText(long)).toBeHidden()
  await expect(panel.getByText(NOTES_LINES[0]!)).toBeVisible()
  expect(consoleErrors).toEqual([])
})
