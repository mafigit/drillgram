import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Point = { x: number; y: number }

/** How many of the points lie inside the card, a little away from its border. */
async function inside(points: Point[], card: Locator): Promise<number> {
  const box = await card.boundingBox()
  if (!box) throw new Error('Not visible')
  const margin = 3
  return points.filter(
    (p) =>
      p.x > box.x + margin &&
      p.x < box.x + box.width - margin &&
      p.y > box.y + margin &&
      p.y < box.y + box.height - margin,
  ).length
}

// J25 Connectors go around cards: docs/journeys.md#j25-connectors-go-around-cards
test('J25 A connector goes around the card between its ends', async ({ page, editor }) => {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  const billing = await editor.addElement('Software System', 'Billing')
  const warehouse = await editor.addElement('Software System', 'Warehouse')
  await editor.connect('Online Shop', 'Warehouse', 'Sends parcels to')
  const connector = editor.relationship('Sends parcels to')

  const throughAnyCard = async () => {
    const points = await editor.pointsAlong(connector)
    const counts = await Promise.all([shop, billing, warehouse].map((card) => inside(points, card)))
    return counts.reduce((sum, count) => sum + count, 0)
  }
  const bends = async () => {
    const points = await editor.pointsAlong(connector)
    const ys = points.map((p) => Math.round(p.y))
    return Math.max(...ys) - Math.min(...ys) > 2
  }

  // Billing sits between the two: the connector has to bend around it.
  await expect.poll(throughAnyCard).toBe(0)
  expect(await bends()).toBe(true)

  // With Billing out of the way the connector is one straight, level line.
  await editor.move('Billing', { x: 0, y: 300 })
  await expect.poll(bends).toBe(false)
  expect(await throughAnyCard()).toBe(0)

  // Held back in the way, not yet dropped: the connector already makes room for where Billing
  // will land.
  const box = await billing.boundingBox()
  if (!box) throw new Error('Not visible')
  const grab = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(grab.x, grab.y)
  await page.mouse.down()
  await page.mouse.move(grab.x, grab.y - 300, { steps: 6 })
  await expect.poll(bends).toBe(true)

  await page.mouse.up()
  await expect.poll(throughAnyCard).toBe(0)
  expect(await bends()).toBe(true)

  // Warehouse held on top of Billing cannot land there. The connector runs to the outlined place
  // where it will land, not to the card under the pointer.
  const [from, onto] = [await warehouse.boundingBox(), await billing.boundingBox()]
  if (!from || !onto) throw new Error('Not visible')
  await editor.hold('Warehouse', { x: onto.x - from.x + 10, y: onto.y - from.y + 6 })
  const preview = editor.canvas.getByTestId('drop-preview')
  await expect(preview).toBeVisible()
  const distanceToBorder = async (card: Locator) => {
    const box = await card.boundingBox()
    if (!box) throw new Error('Not visible')
    const end = (await editor.pointsAlong(connector)).at(-1)!
    const dx = Math.max(box.x - end.x, 0, end.x - (box.x + box.width))
    const dy = Math.max(box.y - end.y, 0, end.y - (box.y + box.height))
    const inside = Math.min(end.x - box.x, box.x + box.width - end.x, end.y - box.y, box.y + box.height - end.y)
    return dx > 0 || dy > 0 ? Math.hypot(dx, dy) : inside
  }
  // The last point taken along the line is at most 3 px before its end.
  await expect.poll(() => distanceToBorder(preview)).toBeLessThan(5)
  expect(await distanceToBorder(warehouse)).toBeGreaterThan(20)
  await page.mouse.up()
})

/** An Excalidraw rectangle named by the text bound to it, and that text. */
function box(id: string, name: string, x: number, y: number, arrows: string[]) {
  const common = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, updated: 1, link: null, locked: false }
  return [
    { ...common, id, type: 'rectangle', x, y, width: 200, height: 100, boundElements: [{ id: `${id}-text`, type: 'text' }, ...arrows.map((arrow) => ({ id: arrow, type: 'arrow' }))] },
    { ...common, id: `${id}-text`, type: 'text', x: x + 20, y: y + 38, width: 160, height: 25, boundElements: null, text: name, originalText: name, fontSize: 20, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId: id },
  ]
}

/** An Excalidraw arrow bound to two rectangles, with its label when it has one. */
function arrow(id: string, from: { id: string; x: number; y: number }, to: { id: string; x: number; y: number }, label?: string) {
  const common = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, updated: 1, link: null, locked: false }
  const [x, y] = [from.x + 200, from.y + 50]
  return [
    { ...common, id, type: 'arrow', x, y, width: to.x - x, height: to.y + 50 - y, boundElements: label ? [{ id: `${id}-text`, type: 'text' }] : null, points: [[0, 0], [to.x - x, to.y + 50 - y]], startBinding: { elementId: from.id, focus: 0, gap: 2 }, endBinding: { elementId: to.id, focus: 0, gap: 2 }, endArrowhead: 'arrow', startArrowhead: null },
    ...(label ? [{ ...common, id: `${id}-text`, type: 'text', x: x + 100, y: y - 12, width: 160, height: 25, boundElements: null, text: label, originalText: label, fontSize: 20, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId: id }] : []),
  ]
}

/**
 * Too big to lay its lines at once on the page: "Online Shop", "Billing" and "Warehouse" side by
 * side, "Online Shop" connected to "Warehouse", and a row of forty stock rooms below, each connected
 * to the next.
 */
function bigDrawing(): string {
  const shop = { id: 'shop', x: 0, y: 0 }
  const warehouse = { id: 'warehouse', x: 600, y: 0 }
  const rooms = Array.from({ length: 40 }, (_, i) => ({ id: `room-${i}`, x: i * 300, y: 400 }))
  const elements = [
    ...box('shop', 'Online Shop', shop.x, shop.y, ['parcels']),
    ...box('billing', 'Billing', 300, 0, []),
    ...box('warehouse', 'Warehouse', warehouse.x, warehouse.y, ['parcels']),
    ...arrow('parcels', shop, warehouse, 'Sends parcels to'),
    ...rooms.flatMap((room, i) => box(room.id, `Stock room ${i + 1}`, room.x, room.y, [...(i > 0 ? [`next-${i - 1}`] : []), ...(i < rooms.length - 1 ? [`next-${i}`] : [])])),
    ...rooms.slice(1).flatMap((room, i) => arrow(`next-${i}`, rooms[i]!, room)),
  ]
  return JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements })
}

// On a big diagram laying the lines takes seconds: it goes on off the page's thread, and the page
// goes on meanwhile. While their new ways are worked out the canvas says so, then they run them.
test('J25 On a big diagram the canvas says its connectors are being laid while their new ways are worked out', async ({ editor, page, consoleErrors }) => {
  // What the page loads of the engine: once. The worker laying the lines is given a copy of the
  // file the page fetched, and fetches none of its own.
  const loads: string[] = []
  page.on('request', (request) => {
    const name = new URL(request.url()).pathname.split('/').pop()!
    if (/^(route\.worker|tidy_layout)\b/.test(name)) loads.push(name.replace(/-[^.]*\./, '.'))
  })
  // How often the worker was asked to lay lines.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    const counted = window as unknown as { linesAsked: number }
    counted.linesAsked = 0
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      if (typeof message === 'object' && message !== null && 'ask' in message) counted.linesAsked++
      return (post as (...args: unknown[]) => void).call(this, message, ...rest)
    }
  })
  const linesAsked = () => page.evaluate(() => (window as unknown as { linesAsked: number }).linesAsked)
  await editor.open()
  await editor.openImport('Excalidraw')
  await page.keyboard.insertText(bigDrawing())
  await page.getByRole('button', { name: 'Import diagram' }).click()
  const report = page.getByRole('dialog', { name: 'Imported from Excalidraw' })
  await expect(report).toContainText('43 boxes and 40 connections came in')
  await report.getByRole('button', { name: 'Close' }).click()
  const [shop, billing, warehouse] = ['Online Shop', 'Billing', 'Warehouse'].map((name) => editor.element(name))
  const connector = editor.relationship('Sends parcels to')
  const throughAnyCard = async () => {
    const points = await editor.pointsAlong(connector)
    const counts = await Promise.all([shop!, billing!, warehouse!].map((card) => inside(points, card)))
    return counts.reduce((sum, count) => sum + count, 0)
  }
  await expect.poll(throughAnyCard).toBe(0)
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')

  // A description, and the card grows with it: the connector goes round it anew.
  const describe = async (name: string, words: string) => {
    await editor.openEditForm(name)
    const form = page.getByRole('form', { name: /^Edit/ })
    await form.getByRole('textbox', { name: 'Description' }).fill(words)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(editor.element(name)).toContainText(words)
  }
  const before = await linesAsked()
  expect(before).toBeGreaterThan(0)
  const height = async (card: Locator) => (await card.boundingBox())!.height
  const low = await height(billing!)
  await describe('Billing', 'Writes them.')
  await expect.poll(() => height(billing!)).toBeGreaterThan(low)
  await expect.poll(linesAsked).toBe(before + 1)
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')

  // Another name, other words and undoing both move no card: no connector is laid anew, and the
  // canvas does not say so either.
  const busy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  await editor.rename('Billing', 'Invoices')
  const invoices = editor.element('Invoices')
  await expect(invoices).toBeVisible()
  await describe('Invoices', 'Sends them.')
  await editor.undo()
  await expect(invoices).toContainText('Writes them.')
  await editor.undo()
  await expect(billing!).toBeVisible()
  expect(await busy()).toEqual([])
  expect(await linesAsked()).toBe(before + 1)

  // Billing goes: the connector is laid anew, one straight line now.
  await editor.delete('Billing')
  await expect(billing!).toHaveCount(0)
  await expect.poll(async () => {
    const ys = (await editor.pointsAlong(connector)).map((p) => Math.round(p.y))
    return Math.max(...ys) - Math.min(...ys)
  }).toBeLessThanOrEqual(2)
  await expect.poll(busy).toEqual(['true', 'false'])
  expect(await linesAsked()).toBe(before + 2)
  expect(loads.filter((load) => load.endsWith('.wasm'))).toEqual(['tidy_layout.wasm'])
  expect(loads).toContain('route.worker.js')
  expect(consoleErrors).toEqual([])
})
