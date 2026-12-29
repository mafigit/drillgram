import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { holdArrange } from './support/heldArrange.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

const NAMES = ['Online Shop', 'Billing', 'Warehouse', 'Mail Service']

// J32 Arrange lays the diagram out: docs/journeys.md#j32-arrange-lays-the-diagram-out
test('J32 Arrange lays the diagram out, and only cards with many connections grow', async ({ editor, consoleErrors }) => {
  await editor.open()
  const cards: Locator[] = []
  for (const name of NAMES) cards.push(await editor.addElement('Software System', name))
  await editor.connect('Online Shop', 'Billing', 'Pays')
  await editor.connect('Online Shop', 'Billing', 'Asks for refunds')
  await editor.connect('Billing', 'Online Shop', 'Confirms payments')
  await editor.connect('Online Shop', 'Warehouse', 'Ships with')
  await editor.connect('Warehouse', 'Mail Service', 'Notifies through')

  // Every card in px of the diagram, from the first card's corner. A card that keeps its size is
  // 220 wide: that tells how large the diagram is shown. Read until it no longer changes, as the
  // canvas may still be zooming.
  const layout = async () => {
    const boxes = await Promise.all(cards.map(boxOf))
    const scale = boxes[3]!.width / 220
    const [first] = boxes
    return boxes.map((box) => ({
      x: Math.round((box.x - first!.x) / scale),
      y: Math.round((box.y - first!.y) / scale),
      width: Math.round(box.width / scale),
      height: Math.round(box.height / scale),
    }))
  }
  const settled = async () => {
    let last = JSON.stringify(await layout())
    await expect
      .poll(async () => {
        const now = JSON.stringify(await layout())
        const same = now === last
        last = now
        return same
      })
      .toBe(true)
    return layout()
  }
  const before = await settled()
  expect(before.map((card) => card.height)).toEqual([120, 120, 120, 120])

  // Nothing stands still: the press shows at once on the button and on the diagram, while the
  // engine works, and both come to rest when the cards are in place.
  const buttonBusy = await editor.recordAttribute(editor.arrangeButton, 'aria-busy')
  const canvasBusy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  // One Arrange at a time: the button takes no press while the cards go to their places.
  const buttonOff = await editor.recordAttribute(editor.arrangeButton, 'disabled')
  await editor.arrange()
  await expect.poll(buttonOff).toEqual(['', null])
  await expect.poll(buttonBusy).toEqual(['true', 'false'])
  await expect.poll(canvasBusy).toEqual(['true', 'false'])
  // The two cards that share three connections grow; the others keep their size.
  await expect.poll(async () => (await layout()).map((card) => card.height)).toEqual([160, 160, 120, 120])
  const arranged = await settled()
  expect(arranged).not.toEqual(before)
  // No two cards closer than 20 px.
  for (const [i, a] of arranged.entries()) {
    for (const b of arranged.slice(i + 1)) {
      const apart = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))
      expect(apart).toBeGreaterThanOrEqual(19)
    }
  }
  // Every connector is drawn, at right angles.
  const connectors = editor.canvas.getByTestId('relationship')
  await expect(connectors).toHaveCount(5)
  for (const connector of await connectors.all()) {
    await expect.poll(() => editor.slantedPieces(connector)).toBe(0)
  }

  // Going back and forth in the history moves the cards too: the diagram is busy while they glide.
  const undoBusy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  await editor.undo()
  await expect.poll(layout).toEqual(before)
  await expect.poll(undoBusy).toEqual(['true', 'false'])
  const redoBusy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  await editor.redo()
  await expect.poll(layout).toEqual(arranged)
  await expect.poll(redoBusy).toEqual(['true', 'false'])
  expect(consoleErrors).toEqual([])
})

// How tall a card is for its text is decided when its text is written: arranging leaves that alone (J201 says so
// of a card an agent made without a browser, which may be a step too tall or too short).
test('J32 Arrange fits no card to its text: that is done as its description changes', async ({ editor, page }) => {
  await editor.open()
  const cards: Locator[] = []
  for (const name of NAMES.slice(0, 2)) cards.push(await editor.addElement('Software System', name))
  // A card keeps its width of 220: that tells how large the diagram is shown.
  const heights = () => Promise.all(cards.map(async (card) => { const box = await boxOf(card); return Math.round((box.height / box.width) * 220) }))
  await editor.resize('Online Shop', 'bottom-right', { x: 0, y: 40 }, 1, 'card')
  await expect.poll(heights).toEqual([160, 120])

  const busy = await editor.recordAttribute(editor.arrangeButton, 'aria-busy')
  await editor.arrange()
  await expect.poll(busy).toEqual(['true', 'false'])
  await expect.poll(heights).toEqual([160, 120])

  await editor.openEditForm('Online Shop')
  await page.getByRole('textbox', { name: 'Description' }).fill('Sells')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(heights).toEqual([120, 120])
})

// A card that "Arrange" made larger: its connectors start at the border it has now.
test('J32 Connectors and labels go by the size a card has after Arrange', async ({ editor }) => {
  await editor.open()
  const cards: Locator[] = []
  for (const name of NAMES) cards.push(await editor.addElement('Software System', name))
  await editor.connect('Online Shop', 'Billing', 'Pays')
  await editor.connect('Online Shop', 'Billing', 'Asks for refunds')
  await editor.connect('Billing', 'Online Shop', 'Confirms payments')
  await editor.connect('Online Shop', 'Warehouse', 'Ships with')
  // This one leaves "Online Shop" below where a card of the usual size ends.
  await editor.connect('Online Shop', 'Mail Service', 'Notifies through')
  const labels = ['Pays', 'Asks for refunds', 'Confirms payments', 'Ships with', 'Notifies through']

  await editor.arrange()
  await expect.poll(async () => Math.round((await boxOf(cards[0]!)).height / ((await boxOf(cards[3]!)).height / 120))).toBe(160)
  await expect.poll(() => editor.labelsInTheWay(labels, cards)).toEqual([])
})

// TALA's room between two cards comes in steps of its grid: 440 px for a label a little wider
// than 220. The room between them is what their widest label needs, no more.
test('J32 Arrange leaves no more room between two cards than their widest label needs', async ({ editor, consoleErrors }) => {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  const search = await editor.addElement('Software System', 'Search')
  const labels = ['Indexes the catalogue', 'Asks for search results', 'Logs all queries', 'Sends every product change, price and stock']
  await editor.connect('Online Shop', 'Search', labels[0])
  await editor.connect('Online Shop', 'Search', labels[1])
  await editor.connect('Online Shop', 'Search', labels[2])
  await editor.connect('Search', 'Online Shop', labels[3])

  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  const room = async () => {
    const [a, b] = await Promise.all([boxOf(shop), boxOf(search)])
    // A card keeps its width of 220: that tells how large the diagram is shown.
    const scale = a.width / 220
    const apart = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))
    // The text of a label; its box is 12 px wider (labelSize).
    const widest = Math.max(...(await Promise.all(labels.map(async (label) => (await boxOf((await editor.drawn(editor.relationship(label))).getByText(label))).width))))
    return Math.round(apart / scale - Math.max(60, widest / scale + 12))
  }
  await expect.poll(room).toBeLessThanOrEqual(1)
  await expect.poll(() => editor.labelsInTheWay(labels, [shop, search])).toEqual([])
  expect(consoleErrors).toEqual([])
})

const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

/** Two cards with a line, one of them moved: what a step back in the history takes elsewhere. */
async function moved(editor: DiagramEditor) {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Online Shop', 'Billing', 'Pays')
  const line = editor.relationship('Pays')
  const first = await editor.middleDrawn(shop)
  await editor.move('Online Shop', { x: 40, y: 200 })
  await expect.poll(async () => apart(await editor.middleDrawn(shop), first)).toBeGreaterThan(150)
  return { shop, line, first, second: await editor.middleDrawn(shop) }
}

test('J32 Undo and redo have the cards glide to their places, and the lines step back meanwhile', async ({ editor, consoleErrors }) => {
  const { shop, line, first, second } = await moved(editor)
  await editor.holdMotion()
  for (const [step, from, to] of [['undo', second, first], ['redo', first, second]] as const) {
    await editor.motionAt(0)
    await editor[step]()
    // It begins where it was, and is on its way in a while: neither here nor there.
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
    expect(apart(await editor.middleDrawn(shop), from), `${step}: at first`).toBeLessThanOrEqual(1)
    await editor.motionAt(150)
    await expect.poll(async () => apart(await editor.middleDrawn(shop), from), `${step}: on its way`).toBeGreaterThan(20)
    const between = await editor.middleDrawn(shop)
    expect(apart(between, to), `${step}: on its way`).toBeGreaterThan(20)
    expect(await editor.seenOf(line), `${step}: the line is away`).toBe(0)
    await editor.motionAt(1000)
    expect(apart(await editor.middleDrawn(shop), to), `${step}: there`).toBeLessThanOrEqual(1)
    await editor.page.clock.runFor(2000)
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
    await editor.motionAt(1000)
    await expect.poll(() => editor.seenOf(line), `${step}: the line is back`).toBe(1)
  }
  await editor.motionGoesOn()
  expect(consoleErrors).toEqual([])
})

test('J32 For who asked for less motion a card is in its place at once', async ({ editor, consoleErrors }) => {
  const { shop, line, first } = await moved(editor)
  await editor.holdMotion({ less: true })
  await editor.undo()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
  expect(apart(await editor.middleDrawn(shop), first)).toBeLessThanOrEqual(1)
  expect(await editor.seenOf(line)).toBe(0)
  await editor.motionGoesOn()
  await expect.poll(() => editor.seenOf(line)).toBe(1)
  expect(consoleErrors).toEqual([])
})

test('J32 While the layout engine works the cards shuffle on the spot, then they glide', async ({ editor, consoleErrors }) => {
  const { shop, line, second } = await moved(editor)
  await editor.holdMotion()
  await editor.arrange()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
  // A quarter of a turn: off its place by some px of the screen, no more.
  await expect.poll(async () => (await editor.motionAt(225), apart(await editor.middleDrawn(shop), second))).toBeGreaterThan(2)
  expect(apart(await editor.middleDrawn(shop), second)).toBeLessThan(10)
  expect(await editor.seenOf(line)).toBe(0)
  // The engine has its answer, and the shuffle its time: now it is on its way.
  await editor.page.clock.runFor(300)
  await expect.poll(async () => (await editor.motionAt(150), apart(await editor.middleDrawn(shop), second))).toBeGreaterThan(20)
  const between = await editor.middleDrawn(shop)
  await editor.motionAt(1000)
  expect(apart(await editor.middleDrawn(shop), between)).toBeGreaterThan(20)
  await editor.motionGoesOn()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  expect(consoleErrors).toEqual([])
})

test('J32 A press on a card that is on its way is for that card, and has it in its place at once', async ({ editor, page, consoleErrors }) => {
  const { shop, line, first } = await moved(editor)
  await editor.holdMotion()
  await editor.undo()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
  await editor.motionAt(30)
  const at = await editor.middleDrawn(shop)
  expect(apart(at, first)).toBeGreaterThan(70)
  await page.mouse.click(at.x, at.y)
  expect(apart(await editor.middleDrawn(shop), first)).toBeLessThanOrEqual(1)
  await editor.expectSelected(shop)
  await expect.poll(async () => (await editor.motionAt(1000), editor.seenOf(line))).toBe(1)
  await editor.motionGoesOn()
  expect(consoleErrors).toEqual([])
})

// A drawing of another tool keeps the sizes it has there, parts of a pixel too (J180, J182). The engine
// moves cards by whole pixels: two of such sizes came to stand a little nearer than it allows, and it
// found no layout at all.
test('J32 Cards as large as a drawing has them, to a part of a pixel, are arranged as any other', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('draw.io')
  const dialog = page.getByRole('dialog', { name: 'Import draw.io' })
  const sizes = [[236.4341, 131.517], [211.4287, 129.7948], [210.1071, 149.2251]] as const
  const boxes = sizes.map(([width, height], at) => `<mxCell id="b${at}" value="${NAMES[at]}" style="rounded=0;html=1;" vertex="1" parent="1"><mxGeometry x="${40 + at * 90}" y="${40 + at * 170}" width="${width}" height="${height}" as="geometry"/></mxCell>`)
  const file = `<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${boxes.join('')}</root></mxGraphModel></diagram></mxfile>`
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'sizes.drawio', mimeType: 'application/xml', buffer: Buffer.from(file) })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await page.getByRole('dialog', { name: 'Imported from draw.io' }).getByRole('button', { name: 'Close' }).click()
  const cards = NAMES.slice(0, 3).map((name) => editor.element(name))
  const look = async () => {
    await editor.fitToScreen()
    return Promise.all(cards.map(boxOf))
  }
  const before = await look()

  await editor.arrange()
  await expect(editor.changeNote).toHaveText('Arranged 3 cards')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  const after = await look()
  // Each is as large as it was, and none lies on another.
  const shape = ({ width, height }: Box) => width / height
  for (const [at, box] of after.entries()) {
    expect(shape(box)).toBeCloseTo(shape(before[at]!), 2)
    for (const other of after.slice(at + 1)) expect(box.x + box.width < other.x || other.x + other.width < box.x || box.y + box.height < other.y || other.y + other.height < box.y).toBe(true)
  }
  expect(consoleErrors).toEqual([])
})

// The engine takes minutes for a large diagram: whoever does not want to wait gets out of it
// (docs/agents/design.md). Here it works without an end.
test('J32 An Arrange that takes long is stopped by a second press or by Escape, and the diagram is as it was', async ({ editor, page, consoleErrors }) => {
  const engine = await holdArrange(page)
  // The engine's file is fetched once, by the page: a worker started in place of a stopped one waits for no network.
  const files: string[] = []
  page.on('request', (request) => {
    if (/tidy_layout[^/]*\.wasm$/.test(new URL(request.url()).pathname)) files.push(request.url())
  })
  await editor.open()
  const cards: Locator[] = []
  for (const name of NAMES) cards.push(await editor.addElement('Software System', name))
  await editor.connect('Online Shop', 'Billing', 'Pays')
  await editor.connect('Warehouse', 'Mail Service', 'Notifies through')
  await editor.clickCanvas()
  const places = () => Promise.all(cards.map(boxOf))
  const before = await places()
  const arrange = page.getByRole('button', { name: 'Arrange', exact: true })
  const stop = page.getByRole('button', { name: 'Stop arranging', exact: true })
  const working = async (asked: number) => {
    await expect.poll(engine.asked).toBe(asked)
    await expect(stop).toBeEnabled()
    await expect(stop).toHaveAttribute('aria-busy', 'true')
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
    // Said to who does not see the button turn.
    await expect(page.getByRole('status').filter({ hasText: 'Arranging the diagram. Escape stops it.' })).toHaveCount(1)
    expect(await engine.ended()).toBe(asked - 1)
  }
  const stopped = async (times: number) => {
    await expect(arrange).toBeEnabled()
    await expect(arrange).toHaveAttribute('aria-busy', 'false')
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
    await expect(editor.changeNote).toHaveText('Arranging stopped. The diagram is as it was.')
    // Nothing to take back.
    await expect(editor.changeNoteUndo).toHaveCount(0)
    expect(await engine.ended()).toBe(times)
    expect(await places()).toEqual(before)
  }

  await arrange.click()
  await working(1)
  await stop.click()
  await stopped(1)

  await page.keyboard.press('Shift+A')
  await working(2)
  await page.keyboard.press('Escape')
  await stopped(2)

  // A double click is one press: it does not stop what it started.
  await editor.arrangeButton.dblclick()
  await working(3)
  await stop.click()
  await stopped(3)

  // The next one has a worker of its own, and is done.
  await engine.answers()
  await arrange.click()
  await expect(editor.changeNote).toHaveText('Arranged 4 cards')
  await expect(arrange).toBeEnabled()
  expect(await engine.ended()).toBe(3)
  expect(files).toHaveLength(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

// The engine makes three drawings and picks the best. A large diagram's are made side by side, each in a worker of its own.
test('J32 A large diagram is arranged by several workers to the places one finds, and a stop ends them all', async ({ editor, page, consoleErrors }) => {
  const engine = await holdArrange(page)
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => Number(sessionStorage.getItem('cores') ?? 4) }))
  const [ROWS, COLUMNS] = [5, 5]
  const { name, workspace } = JSON.parse(largeDiagram(ROWS, COLUMNS)) as { name: string; workspace: { views: { groups?: unknown }[] } }
  // A frame would be arranged first, by itself.
  delete workspace.views[0]!.groups
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  const places = async () => {
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
    await editor.fitToScreen()
    const cards = Array.from({ length: ROWS * COLUMNS }, (_, card) => editor.element(cardAt(Math.floor(card / COLUMNS), card % COLUMNS)))
    return Promise.all(cards.map((card) => card.evaluate((element) => (element as HTMLElement).style.cssText)))
  }
  const before = await places()

  await editor.arrange()
  await expect.poll(engine.asked).toBe(3)
  await page.getByRole('button', { name: 'Stop arranging', exact: true }).click()
  await expect(editor.changeNote).toHaveText('Arranging stopped. The diagram is as it was.')
  expect(await engine.ended()).toBe(3)
  expect(await places()).toEqual(before)

  await engine.answers()
  await editor.arrange()
  await expect(editor.changeNote).toHaveText('Arranged 25 cards')
  // Three drawings and the pick; two of the workers are not needed any more.
  expect([await engine.asked(), await engine.ended()]).toEqual([7, 5])
  const bySeveral = await places()
  expect(bySeveral).not.toEqual(before)

  await editor.undo()
  expect(await places()).toEqual(before)
  await page.evaluate(() => sessionStorage.setItem('cores', '2'))
  await page.reload()
  expect(await places()).toEqual(before)
  await engine.answers()
  await editor.arrange()
  await expect(editor.changeNote).toHaveText('Arranged 25 cards')
  expect([await engine.asked(), await engine.ended()]).toEqual([1, 0])
  expect(await places()).toEqual(bySeveral)
  expect(consoleErrors).toEqual([])
})

test('J32 The buttons beside "Arrange" stay where they are while it can be stopped', async ({ editor, page }) => {
  const engine = await holdArrange(page)
  await editor.open()
  for (const name of NAMES) await editor.addElement('Software System', name)
  const bar = async () => [await boxOf(editor.arrangeButton), await boxOf(page.getByRole('button', { name: 'Undo', exact: true }))]
  const before = await bar()
  await editor.arrange()
  await expect.poll(engine.asked).toBe(1)
  await expect(page.getByRole('button', { name: 'Stop arranging', exact: true })).toBeVisible()
  expect(await bar()).toEqual(before)
})

// Else the diagram opened next would wait for an answer nobody wants.
test('J32 Leaving a workspace that is being arranged ends the work', async ({ editor, page, consoleErrors }) => {
  const engine = await holdArrange(page)
  await editor.open()
  for (const name of NAMES) await editor.addElement('Software System', name)
  await editor.arrange()
  await expect.poll(engine.asked).toBe(1)
  await editor.newWorkspace('Second')
  await expect.poll(engine.ended).toBe(1)
  await expect(page.getByRole('button', { name: 'Arrange', exact: true })).toHaveAttribute('aria-busy', 'false')
  expect(consoleErrors).toEqual([])
})
