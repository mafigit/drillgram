import type { Page, Request } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { madeUpBoardPdf } from './support/madeUpBoardPdf.ts'

// J67 Import a Miro board: docs/journeys.md#j67-import-a-miro-board

/** What Miro puts on the clipboard for a copy: the JSON, each byte moved up by 59, in base64. */
function clipboardOf(data: unknown): string {
  const bytes = [...new TextEncoder().encode(JSON.stringify(data))].map((byte) => (byte + 59) % 256)
  const meta = `&lt;--(miro-data-v1)${Buffer.from(bytes).toString('base64')}(/miro-data-v1)--&gt;`
  return `<meta charset='utf-8'><html><head></head><body><span data-meta="${meta}"></span></body></html>`
}

/** A frame with two sticky notes and a connector between them, copied on a made-up board. */
const COPIED = {
  boardId: 'uXjVMadeUp0=',
  data: {
    objects: [
      { id: 0, type: 14, widgetData: { type: 'frame', json: { type: 12, text: 'Checkout', _parent: null } } },
      { id: 1, type: 14, widgetData: { type: 'sticker', json: { _parent: { index: 0 }, text: '<p>Cart&nbsp;</p>' } } },
      { id: 2, type: 14, widgetData: { type: 'sticker', json: { _parent: { index: 0 }, text: '<p>Pay</p>' } } },
      {
        id: 3,
        type: 14,
        widgetData: {
          type: 'line',
          json: { primary: { widgetIndex: 1 }, secondary: { widgetIndex: 2 }, _parent: { index: 0 }, line: { captions: [{ text: '<p>Goes to</p>' }] } },
        },
      },
    ],
  },
  version: 2,
  host: 'miro.com',
}

/** Pastes into the focused field what a copy puts on the clipboard: HTML, and its text. */
async function paste(page: Page, html: string, text: string) {
  await page.evaluate(
    ([html, text]) => {
      const data = new DataTransfer()
      data.setData('text/html', html)
      data.setData('text/plain', text)
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    },
    [html, text],
  )
}

test('J67 Items copied on a Miro board are pasted in: no token', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // The cursor is in "Miro items" as the dialog opens: what is pasted at once goes in.
  await editor.openMiroImport()
  const field = page.getByRole('textbox', { name: 'Miro items' })
  await paste(page, '<p>Cart</p>', 'Cart')
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('no copy from Miro')

  await paste(page, clipboardOf(COPIED), 'Checkout\nCart\nPay\nGoes to')
  await expect(field).toHaveValue('3 boxes and 1 connection from Miro')
  await page.getByRole('button', { name: 'Import from Miro' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await expect(editor.element('Checkout')).toBeVisible()
  await editor.drillDown('Checkout')
  await expect(editor.element('Cart')).toBeVisible()
  await expect(editor.element('Pay')).toBeVisible()
  await expect(editor.relationship('Goes to')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

/** A copied rounded box, with where its middle lies from the middle of the copy, and its size. */
const copiedShape = (id: number, text: string, x: number, y: number, width: number, height: number) => ({
  id,
  type: 14,
  widgetData: {
    type: 'shape',
    json: { _position: { offsetPx: { x, y }, schema: 'canvasOffsetPx' }, scale: { scale: 1 }, size: { width, height }, _parent: null, text: `<p>${text}</p>`, shape: '7' },
  },
})

/** A shape drawn round two others, a third outside connected to one in it. */
const DRAWN_ROUND = {
  boardId: 'uXjVMadeUp0=',
  data: {
    objects: [
      copiedShape(0, 'Payments', 0, 0, 600, 500),
      copiedShape(1, 'Bank', -600, 0, 180, 200),
      copiedShape(2, 'Ledger', -150, 0, 180, 200),
      copiedShape(3, 'Rates', 150, 0, 180, 200),
      { id: 4, type: 14, widgetData: { type: 'line', json: { primary: { widgetIndex: 1 }, secondary: { widgetIndex: 2 }, _parent: null } } },
    ],
  },
  version: 2,
  host: 'miro.com',
}

test('J67 A shape drawn round items copied on a Miro board holds them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // The cursor is in "Miro items" as the dialog opens: what is pasted at once goes in.
  await editor.openMiroImport()
  const field = page.getByRole('textbox', { name: 'Miro items' })
  await paste(page, clipboardOf(DRAWN_ROUND), 'Payments\nBank\nLedger\nRates')
  await expect(field).toHaveValue('4 boxes and 1 connection from Miro')
  await page.getByRole('button', { name: 'Import from Miro' }).click()

  await expect(editor.element('Payments')).toBeVisible()
  await expect(editor.element('Bank')).toBeVisible()
  await expect(editor.element('Ledger')).toHaveCount(0)
  await editor.drillDown('Payments')
  await expect(editor.element('Ledger')).toBeVisible()
  await expect(editor.element('Rates')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

/** Three shapes in an L, a fourth blue one, not in a row as the layout engine would put them. */
const IN_AN_L = {
  boardId: 'uXjVMadeUp0=',
  data: {
    objects: [
      copiedShape(0, 'Top', 0, -300, 200, 100),
      copiedShape(1, 'Below', 0, 0, 200, 100),
      copiedShape(2, 'Left', -500, 0, 200, 100),
      { id: 3, type: 14, widgetData: { type: 'line', json: { primary: { widgetIndex: 0 }, secondary: { widgetIndex: 1 }, _parent: null } } },
      {
        id: 4,
        type: 14,
        widgetData: {
          type: 'shape',
          json: {
            _position: { offsetPx: { x: 500, y: -300 }, schema: 'canvasOffsetPx' },
            scale: { scale: 1 },
            size: { width: 200, height: 100 },
            _parent: null,
            text: '<p>Blue</p>',
            shape: '3',
            style: JSON.stringify({ bc: 0xa5d8ff }),
          },
        },
      },
    ],
  },
  version: 2,
  host: 'miro.com',
}

test('J67 Items copied on a Miro board keep where they stand and their colour', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openMiroImport()
  await paste(page, clipboardOf(IN_AN_L), 'Top\nBelow\nLeft\nBlue')
  await page.getByRole('button', { name: 'Import from Miro' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const [top, below, left, blue] = await Promise.all(['Top', 'Below', 'Left', 'Blue'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(below.y).toBeGreaterThan(top.y + top.height)
  expect(Math.abs(below.x - top.x)).toBeLessThan(4)
  expect(left.x + left.width).toBeLessThan(below.x)
  expect(Math.abs(left.y - below.y)).toBeLessThan(4)
  expect(Math.abs(blue.y - top.y)).toBeLessThan(4)
  expect(blue.x).toBeGreaterThan(top.x + top.width)
  await expect(editor.element('Blue').locator('[data-fill="blue"]')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

/** A rounded box "Plain", an icon of AWS's library "Resize" and a screenshot beside it, copied. */
const NO_SHAPE_OF_OURS = {
  boardId: 'uXjVMadeUp0=',
  data: {
    objects: [
      copiedShape(0, 'Plain', 0, 0, 200, 100),
      {
        id: 1,
        type: 14,
        widgetData: {
          type: 'stencil',
          json: {
            _position: { offsetPx: { x: 300, y: 0 }, schema: 'canvasOffsetPx' },
            scale: { scale: 1 },
            size: { width: 80, height: 80 },
            _parent: null,
            'ns:diagrammingNotation': { element: 'aws-lambda' },
            schema: { id: 'aws-lambda', data: { texts: { name: { text: 'Resize' } } } },
          },
        },
      },
      {
        id: 2,
        type: 14,
        widgetData: { type: 'image', json: { _position: { offsetPx: { x: 500, y: 0 }, schema: 'canvasOffsetPx' }, scale: { scale: 1 }, size: { width: 120, height: 80 }, _parent: null, title: 'screenshot.png' } },
      },
    ],
  },
  version: 2,
  host: 'miro.com',
}

test('J67 What a copy holds that Drillgram has no shape for comes in kept as drawn (J181)', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openMiroImport()
  await paste(page, clipboardOf(NO_SHAPE_OF_OURS), 'Plain\nResize')
  await page.getByRole('button', { name: 'Import from Miro' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The icon of a library we have no shape for and the image: red, each with its button, where they lie.
  for (const name of ['Resize', 'screenshot.png']) {
    await expect(editor.element(name)).toHaveAttribute('data-drawn', 'true')
    await expect(editor.element(name).getByRole('button', { name: 'Convert to Drillgram shape' })).toBeVisible()
  }
  await expect(editor.element('Resize').getByTestId('card-drawing').locator('text')).toHaveText('Resize')
  await expect(editor.element('Plain')).not.toHaveAttribute('data-drawn', 'true')
  const [plain, resize, image] = await Promise.all(['Plain', 'Resize', 'screenshot.png'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(resize.x).toBeGreaterThan(plain.x + plain.width)
  expect(image.x).toBeGreaterThan(resize.x + resize.width)
  expect(Math.abs(resize.y + resize.height / 2 - (plain.y + plain.height / 2))).toBeLessThan(4)

  // Converted, it is ours.
  await editor.convertDrawing('Resize', 'Box (Basic)')
  await expect(editor.element('Resize')).not.toHaveAttribute('data-drawn', 'true')
  expect(consoleErrors).toEqual([])
})

test('J67 A board exported as a vector PDF comes in', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openMiroImport()
  const pdf = page.getByLabel('Vector PDF')
  await pdf.setInputFiles({ name: 'notes.txt', mimeType: 'application/pdf', buffer: Buffer.from('no PDF at all') })
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('no PDF Drillgram can read')

  await pdf.setInputFiles({ name: 'board.pdf', mimeType: 'application/pdf', buffer: Buffer.from(madeUpBoardPdf()) })
  await expect(page.getByRole('textbox', { name: 'Miro items' })).toHaveValue('6 boxes and 2 connections from board.pdf')
  await page.getByRole('button', { name: 'Import from Miro' }).click()
  // The PDF says where each box is: it comes in so, and says what came and what was left out (J185).
  expect(await editor.closeImportReport('Miro')).toMatch(/^6 boxes and 2 connections came in, each where the file has it\. /)

  // Miro leaves the frame's title out of the PDF.
  await expect(editor.element('Frame')).toBeVisible()
  await expect(editor.element('Orders DB')).toBeVisible()
  await expect(editor.element('Decide')).toBeVisible()
  await expect(editor.element('Notes for later')).toBeVisible()
  await editor.drillDown('Frame')
  await expect(editor.element('Cart')).toBeVisible()
  await expect(editor.element('Pay')).toBeVisible()
  await expect(editor.relationship('Goes to')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

const LINK = 'https://miro.com/app/board/uXjVMadeUp0=/?share_link_id=1'
const TOKEN = 'made-up-token'

/** A made-up board, as Miro's REST API (v2) gives it: a page of items and one of connectors. */
const ITEMS = [
  { id: '1001', type: 'frame', data: { title: 'Checkout', format: 'custom', type: 'freeform' } },
  { id: '1002', type: 'sticky_note', data: { content: '<p>Cart</p><p>Holds what is chosen</p>', shape: 'square' }, parent: { id: '1001' } },
  { id: '1003', type: 'shape', data: { content: '<p>Orders DB</p>', shape: 'can' }, parent: { id: '1001' } },
  { id: '1004', type: 'shape', data: { content: '<p><strong>Payment</strong> Provider</p>', shape: 'rectangle' } },
  { id: '1005', type: 'image', data: { title: 'screenshot.png' } },
  { id: '1006', type: 'card', data: { title: 'Fraud check', description: '<p>Looks at every payment</p>' } },
]
const CONNECTORS = [
  { id: '2001', startItem: { id: '1002' }, endItem: { id: '1003' }, captions: [{ content: '<p>Stores orders</p>' }] },
  { id: '2002', startItem: { id: '1002' }, endItem: { id: '1004' }, captions: [{ content: 'Pays with' }], style: { strokeColor: '#e6280f' } },
  { id: '2003', startItem: { id: '1004' } },
]

/** Answers Miro's API for the board, or refuses as Miro does; notes every request. */
async function serveBoard(page: Page, status = 200): Promise<Request[]> {
  const asked: Request[] = []
  await page.route('https://api.miro.com/**', async (route) => {
    const request = route.request()
    asked.push(request)
    const url = new URL(request.url())
    if (status !== 200) return route.fulfill({ status, json: { status, code: 'tokenNotProvided', message: 'Unauthorized', type: 'error' } })
    const data = url.pathname.endsWith('/items') ? ITEMS : url.pathname.endsWith('/connectors') ? CONNECTORS : undefined
    if (decodeURIComponent(url.pathname.split('/')[3] ?? '') !== 'uXjVMadeUp0=' || !data) {
      return route.fulfill({ status: 404, json: { status: 404, code: 'notFound', message: 'Board not found', type: 'error' } })
    }
    return route.fulfill({ json: { data, total: data.length, size: data.length, limit: 50, links: {}, type: 'cursor-list' } })
  })
  return asked
}

test('J67 A Miro board comes in: frames are boxes, connectors connections', async ({ editor, page, consoleErrors }) => {
  const asked = await serveBoard(page)
  await editor.open()
  await editor.importMiroBoard(LINK, TOKEN)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await expect(editor.element('Checkout')).toBeVisible()
  await expect(editor.element('Payment Provider')).toBeVisible()
  await expect(editor.element('Fraud check')).toBeVisible()
  // An image no connector ends at stays behind.
  await expect(editor.element('screenshot.png')).toHaveCount(0)
  // A sticky note inside the frame is connected to a shape outside: drawn one level up, saying
  // that one connection (C4 labels every relationship).
  await expect(editor.relationships).toHaveAccessibleName('Checkout to Payment Provider: Pays with')
  expect(asked.every((request) => request.headers()['authorization'] === `Bearer ${TOKEN}`)).toBe(true)

  await editor.drillDown('Checkout')
  await expect(editor.element('Cart')).toBeVisible()
  await expect(editor.element('Orders DB')).toBeVisible()
  await expect(editor.relationship('Stores orders')).toBeVisible()
  await expect(editor.relationship('Pays with')).toBeVisible()

  await editor.backTo('Overview')
  await editor.undo()
  await expect(editor.element('Checkout')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J67 A token Miro refuses is said at the field; nothing comes in', async ({ editor, page, consoleErrors }) => {
  await serveBoard(page, 401)
  await editor.open()
  await editor.importMiroBoard(LINK, TOKEN)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Miro refused the access token')
  await expect(page.getByRole('button', { name: 'Import from Miro' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(editor.element('Checkout')).toHaveCount(0)
  // The browser notes the refused request; that is all.
  expect(consoleErrors.filter((error) => !error.includes('401'))).toEqual([])
})

test('J67 A link that is no board is said at the field', async ({ editor, page, consoleErrors }) => {
  const asked = await serveBoard(page)
  await editor.open()
  await editor.importMiroBoard('https://example.org/somewhere', TOKEN)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('not a link to a Miro board')
  expect(asked).toEqual([])

  await page.getByRole('textbox', { name: 'Board link' }).fill('https://miro.com/app/board/uXjVGone00=/')
  await page.getByRole('button', { name: 'Import from Miro' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Miro has no board at this link')
  expect(consoleErrors.filter((error) => !error.includes('404'))).toEqual([])
})
