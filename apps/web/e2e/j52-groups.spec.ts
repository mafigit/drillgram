import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

// J52 Frames that hold cards: docs/journeys.md#j52-frames-that-hold-cards

const boxOf = async (locator: Locator) => (await locator.boundingBox())!
type Box = Awaited<ReturnType<typeof boxOf>>
const holds = (frame: Box, card: Box) =>
  frame.x <= card.x && frame.y <= card.y && frame.x + frame.width >= card.x + card.width && frame.y + frame.height >= card.y + card.height
const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

test('J52 Cards of a view stand in frames with a name, as the nodes of a deployment diagram', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Netbank')
  await editor.drillDown('Netbank')
  await editor.addElement('Container', 'Netbank BE')
  await editor.addElement('Container', 'Netbank DB')
  await editor.addElement('Container', 'Netbank Events')
  await editor.connect('Netbank BE', 'Netbank DB', 'Reads')
  await editor.addView('Deployment')

  // Nothing to group with nothing selected: the button keeps its place, but cannot be pressed.
  await editor.canvas.click({ position: { x: 5, y: 300 } })
  await expect(page.getByRole('button', { name: 'Group', exact: true })).toBeDisabled()

  // One card in a frame: its name and what it is stand on the frame, which is around the card only.
  await editor.groupCards(['Netbank BE'], 'prod-appsvc-netbankbe', 'Deployment Node: Azure App Service')
  await expect(editor.groups).toHaveCount(1)
  const node = editor.group('prod-appsvc-netbankbe')
  await expect(node).toContainText('prod-appsvc-netbankbe')
  await expect(node).toContainText('[Deployment Node: Azure App Service]')
  expect(holds(await boxOf(node), await boxOf(editor.element('Netbank BE')))).toBe(true)
  expect(apart(await boxOf(node), await boxOf(editor.element('Netbank DB')))).toBe(true)
  await expect(editor.key).toContainText('Group')

  // Two cards in a second frame; the frame goes with a card that is moved.
  await editor.groupCards(['Netbank DB', 'Netbank Events'], 'prod-data')
  await expect(editor.groups).toHaveCount(2)
  const data = editor.group('prod-data')
  await editor.move('Netbank Events', { x: 0, y: 220 })
  await expect.poll(async () => holds(await boxOf(data), await boxOf(editor.element('Netbank Events')))).toBe(true)
  expect(holds(await boxOf(data), await boxOf(editor.element('Netbank DB')))).toBe(true)

  // The frames are of this view: the first view of the box has none.
  await editor.views.nth(0).click()
  await expect(editor.groups).toHaveCount(0)
  await expect(editor.key).not.toContainText('Group')
  await editor.views.nth(1).click()
  await expect(editor.groups).toHaveCount(2)

  // A card joins a frame that is there: it leaves its own, which goes with its last card.
  await editor.element('Netbank BE').click()
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  const form = page.getByRole('form', { name: 'Group the selection' })
  await form.getByRole('combobox', { name: 'Group' }).selectOption('prod-data')
  await form.getByRole('button', { name: 'Group', exact: true }).click()
  await expect(editor.groups).toHaveCount(1)
  expect(holds(await boxOf(data), await boxOf(editor.element('Netbank BE')))).toBe(true)

  // A press on the name of a frame selects its cards; "Ungroup" in the form of "Group" takes the
  // selected ones out: a button of its own in the toolbar would move the others (#71).
  await editor.canvas.click({ position: { x: 5, y: 300 } })
  await expect(page.getByRole('button', { name: 'Ungroup' })).toHaveCount(0)
  await editor.element('Netbank BE').click()
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  await page.getByRole('form', { name: 'Group the selection' }).getByRole('button', { name: 'Ungroup' }).click()
  await expect(editor.groups).toHaveCount(1)
  expect(holds(await boxOf(data), await boxOf(editor.element('Netbank BE')))).toBe(false)
  await page.getByRole('button', { name: 'Group prod-data', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+d')
  await expect(editor.element('Netbank DB copy')).toBeVisible()
  await expect(editor.element('Netbank Events copy')).toBeVisible()
  await expect(editor.element('Netbank BE copy')).toHaveCount(0)

  // A double-click on the name opens the frame: another name, what it is, or no frame at all.
  await page.getByRole('button', { name: 'Group prod-data', exact: true }).dblclick()
  const edit = page.getByRole('form', { name: 'Edit the group' })
  await edit.getByRole('textbox', { name: 'Title' }).fill('prod-mssql')
  await edit.getByRole('textbox', { name: 'What it is' }).fill('Deployment Node: Azure SQL Server')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.group('prod-mssql')).toContainText('[Deployment Node: Azure SQL Server]')
  await page.reload()
  await expect(editor.group('prod-mssql')).toBeVisible()
  await page.getByRole('button', { name: 'Group prod-mssql', exact: true }).dblclick()
  await edit.getByRole('button', { name: 'Delete the group' }).click()
  await expect(editor.groups).toHaveCount(0)
  await expect(editor.element('Netbank DB')).toBeVisible()
  await expect(editor.element('Netbank Events')).toBeVisible()
  await editor.undo()
  await expect(editor.group('prod-mssql')).toBeVisible()

  // The frame has a button of its own to delete it, in sight while it is pointed at (#90): the cards stay.
  await editor.fitToScreen()
  await editor.deleteFrame('prod-mssql')
  await expect(editor.groups).toHaveCount(0)
  await expect(editor.element('Netbank DB')).toBeVisible()
  await editor.undo()
  await expect(editor.groups).toHaveCount(1)

  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Grouped "Netbank BE" as "prod-appsvc-netbankbe"' })).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J52 Only the cards inside the opened box are grouped, not what stands outside its frame', async ({ editor, page }) => {
  await editor.open()
  await editor.addElement('Software System', 'Netbank')
  await editor.addElement('Software System', 'IDP')
  await editor.drillDown('Netbank')
  await editor.addElement('Container', 'Netbank BE')
  await editor.addExisting('IDP')

  // A card from outside alone: nothing to group, and the button and the key for it say why.
  await editor.element('IDP').click()
  await expect(page.getByRole('button', { name: 'Group', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Group', exact: true })).toHaveAttribute('title', 'Cards outside the frame are grouped on a diagram they are on, not here.')
  await page.keyboard.press('ControlOrMeta+g')
  await expect(editor.errors).toHaveText(['Cards outside the frame are grouped on a diagram they are on, not here.'])

  // Selected with a card of the box, it is left out of the frame.
  await editor.groupCards(['Netbank BE', 'IDP'], 'prod')
  await expect(editor.groups).toHaveCount(1)
  const [frame, inside, outside] = await Promise.all([editor.group('prod'), editor.element('Netbank BE'), editor.element('IDP')].map(boxOf))
  expect(holds(frame!, inside!)).toBe(true)
  expect(apart(frame!, outside!)).toBe(true)
})

test('J52 A frame never runs over a card that is not in it, whichever of them is dragged or made larger', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  for (const name of ['Shop', 'Stock', 'Mail']) await editor.addElement('Box', name)
  await editor.groupCards(['Shop', 'Stock'], 'app')
  const frame = editor.group('app')
  const card = (name: string) => boxOf(editor.element(name))
  const clear = async () => apart(await boxOf(frame), await card('Mail'))
  expect(await clear()).toBe(true)

  // The frame's cards, still selected after grouping, dragged together so that Mail would stand
  // in it: they stay where they were, and a card says why.
  const [stock, mail] = [await card('Stock'), await card('Mail')]
  const scale = stock.width / 220
  const underMail = { x: mail.x - stock.x, y: mail.y + mail.height + 60 * scale - stock.y }
  await editor.move('Stock', underMail)
  await expect(page.getByRole('alert')).toContainText('A frame would run over a card that is not in it')
  expect(await card('Stock')).toEqual(stock)
  expect(await clear()).toBe(true)

  // Stock alone dragged under Mail: the card would keep its gap to Mail, the frame around it
  // and Shop would not. It lands nearby, where the frame is clear of Mail.
  await editor.canvas.click({ position: { x: 5, y: 300 } })
  await editor.move('Stock', underMail)
  await expect.poll(async () => (await card('Stock')).y).toBeGreaterThan(stock.y)
  expect(await clear()).toBe(true)
  expect(holds(await boxOf(frame), await card('Stock'))).toBe(true)

  // Mail dragged into the room the frame has under Shop: it lands outside the frame.
  const shop = await card('Shop')
  const from = await card('Mail')
  await editor.move('Mail', { x: shop.x - from.x, y: shop.y + shop.height + 40 * scale - from.y })
  await expect.poll(async () => (await card('Mail')).x).not.toBe(from.x)
  expect(await clear()).toBe(true)

  // Stock made larger towards Mail, until the frame would be on it: it keeps its size and says why.
  const [now, below] = [await card('Stock'), await card('Mail')]
  if (below.y < now.y + now.height) throw new Error('Mail is expected under Stock here')
  await editor.resize('Stock', 'bottom-right', { x: 0, y: (below.y - (now.y + now.height)) / scale - 20 }, scale)
  await expect(page.getByRole('alert')).toContainText('"Stock" would reach into another card')
  await expect.poll(async () => Math.round((await card('Stock')).height / scale)).toBe(120)
  expect(await clear()).toBe(true)
  expect(consoleErrors).toEqual([])
})

test('J52 Arrange keeps the cards of a frame together and the frames apart from each other and from other cards', async ({ editor, consoleErrors }) => {
  await editor.open()
  for (const name of ['BE', 'DB', 'Events', 'Files', 'Cache', 'Gateway']) await editor.addElement('Software System', name)
  await editor.connect('Gateway', 'BE', 'Calls')
  await editor.connect('BE', 'DB', 'Reads')
  await editor.connect('BE', 'Events', 'Publishes')
  await editor.connect('BE', 'Files', 'Stores')
  await editor.connect('Cache', 'DB', 'Fills from')
  // Frames whose cards do not stand side by side: each would be around a card of another frame,
  // which goes out of it as the frame is made (keptClearOfFrames, #57).
  await editor.groupCards(['BE', 'Events'], 'app', 'Deployment Node')
  await editor.groupCards(['DB', 'Cache'], 'data', 'Deployment Node')
  await editor.groupCards(['Files'], 'blob')

  const frames = { app: ['BE', 'Events'], data: ['DB', 'Cache'], blob: ['Files'] }
  const check = async () => {
    const boxes = Object.fromEntries(await Promise.all(Object.keys(frames).map(async (name) => [name, await boxOf(editor.group(name))] as const)))
    const cards = Object.fromEntries(await Promise.all(['BE', 'DB', 'Events', 'Files', 'Cache', 'Gateway'].map(async (name) => [name, await boxOf(editor.element(name))] as const)))
    const wrong: string[] = []
    for (const [name, members] of Object.entries(frames)) {
      for (const [card, box] of Object.entries(cards)) {
        // Its own cards inside, every other card clear of it.
        if (members.includes(card) ? !holds(boxes[name]!, box) : !apart(boxes[name]!, box)) wrong.push(`${name}/${card}`)
      }
      for (const other of Object.keys(frames)) if (other > name && !apart(boxes[name]!, boxes[other]!)) wrong.push(`${name}/${other}`)
    }
    return wrong
  }
  await expect.poll(check).toEqual([])

  await editor.arrange()
  await expect.poll(check, { timeout: 10_000 }).toEqual([])
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')

  // One change: one undo puts every card back.
  await editor.undo()
  await expect(editor.groups).toHaveCount(3)
  expect(consoleErrors).toEqual([])
})

test('J52 The SVG and the PNG draw the frames, with their names', async ({ editor, consoleErrors }) => {
  await editor.open()
  for (const name of ['Shop', 'Stock']) await editor.addElement('Software System', name)
  await editor.groupCards(['Shop'], 'prod-web', 'Deployment Node')

  // The SVG: a dashed frame with the group's name and, in brackets, what it is.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const drawn = await editor.page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const frames = [...doc.querySelectorAll('[data-group]')]
    const rect = frames[0]?.querySelector('rect')
    // Where the frame's left side is in the file: the drawing is moved by its group's transform.
    const shift = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(rect?.closest('g[transform]')?.getAttribute('transform') ?? '')
    return {
      frames: frames.length,
      texts: frames.flatMap((frame) => [...frame.querySelectorAll('text')].map((t) => t.textContent)),
      dashed: rect?.hasAttribute('stroke-dasharray') ?? false,
      left: rect && shift ? { x: Number(rect.getAttribute('x')) + Number(shift[1]), y: Number(rect.getAttribute('y')) + Number(shift[2]), height: Number(rect.getAttribute('height')) } : undefined,
    }
  }, svg)
  expect(drawn).toMatchObject({ frames: 1, texts: ['prod-web', '[Deployment Node]'], dashed: true })

  // The PNG, drawn from the same SVG at twice its size: the frame's left side is in it.
  const png = await readFile(await (await editor.exportAs('PNG')).path())
  const marked = await editor.page.evaluate(
    async ({ data, left }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join()
      const ground = at(1, 1)
      let marked = 0
      for (let y = Math.round(left.y * 2) + 60; y < Math.round((left.y + left.height) * 2) - 60; y++) {
        for (let dx = -2; dx <= 2; dx++) if (at(Math.round(left.x * 2) + dx, y) !== ground) marked++
      }
      return marked
    },
    { data: png.toString('base64'), left: drawn.left! },
  )
  expect(marked).toBeGreaterThan(20)
  expect(consoleErrors).toEqual([])
})

test('J52 After Arrange a long label between two cards of a frame stays off the frame beside it', async ({ editor, consoleErrors }) => {
  await editor.open()
  for (const name of ['Shop', 'Stock', 'Mail', 'Search']) await editor.addElement('Box', name)
  const label = 'Reserves every ordered item with its quantity in'
  await editor.connect('Shop', 'Stock', label)
  await editor.connect('Search', 'Mail', 'Sends')
  await editor.groupCards(['Shop', 'Stock'], 'prod-web')
  await editor.groupCards(['Mail', 'Search'], 'prod-mail')

  const busy = await editor.recordAttribute(editor.canvas, 'aria-busy')
  await editor.arrange()
  await expect.poll(busy).toEqual(['true', 'false'])
  const text = editor.relationship(label).getByText(label)
  await expect.poll(async () => apart(await boxOf(text), await boxOf(editor.group('prod-mail')))).toBe(true)
  expect(await editor.labelsInTheWay([label], ['Shop', 'Stock', 'Mail', 'Search'].map((name) => editor.element(name)))).toEqual([])
  expect(consoleErrors).toEqual([])
})
