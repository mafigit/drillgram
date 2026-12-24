import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor as Editor } from './pages/editor.ts'

// J79 Frames inside frames: docs/journeys.md#j79-frames-inside-frames

const boxOf = async (locator: Locator) => (await locator.boundingBox())!
type Box = Awaited<ReturnType<typeof boxOf>>
const holds = (outer: Box, inner: Box) =>
  outer.x < inner.x && outer.y < inner.y && outer.x + outer.width > inner.x + inner.width && outer.y + outer.height > inner.y + inner.height

/** Press "Group" for what is selected and make a new frame with this style, its name left empty. */
async function groupAs(editor: Editor, style: string) {
  await editor.page.getByRole('button', { name: 'Group', exact: true }).click()
  const form = editor.page.getByRole('form', { name: 'Group the selection' })
  await form.getByRole('combobox', { name: 'Style' }).selectOption({ label: style })
  await form.getByRole('button', { name: 'Group', exact: true }).click()
}

const nameOf = (editor: Editor, frame: string) => editor.group(frame).getByRole('button', { name: `Group ${frame}`, exact: true })

test('J79 Subnets in a VPC in a region: frames stand inside frames', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  for (const name of ['Web', 'API', 'DB', 'Mail']) await editor.addElement('Box', name)
  // Lower down, so that the frames' names stand clear of the tabs at the top of the canvas.
  for (const name of ['Web', 'API', 'DB', 'Mail']) await editor.move(name, { x: 0, y: 300 })
  await editor.element('Web').click()
  await groupAs(editor, 'Public subnet')
  await editor.element('API').click()
  await groupAs(editor, 'Private subnet')

  // A frame's name selects its cards; with Shift another frame's are added.
  await nameOf(editor, 'Public subnet').click()
  await nameOf(editor, 'Private subnet').click({ modifiers: ['Shift'] })
  await editor.expectSelected(editor.element('Web'))
  await editor.expectSelected(editor.element('API'))
  await editor.expectSelected(editor.element('DB'), false)
  await groupAs(editor, 'VPC')
  await expect(editor.groups).toHaveCount(3)
  const vpc = editor.group('VPC')
  const pub = editor.group('Public subnet')
  const priv = editor.group('Private subnet')
  expect(holds(await boxOf(vpc), await boxOf(pub))).toBe(true)
  expect(holds(await boxOf(vpc), await boxOf(priv))).toBe(true)
  // Room above the frames in it for its name: as much as a frame keeps above its cards.
  const roomAbove = (await boxOf(editor.element('Web'))).y - (await boxOf(pub)).y
  expect((await boxOf(pub)).y - (await boxOf(vpc)).y).toBeGreaterThan(roomAbove * 0.9)

  // A region around the VPC: the VPC's name selects every card in it, at any depth.
  await nameOf(editor, 'VPC').click()
  await editor.expectSelected(editor.element('Web'))
  await editor.expectSelected(editor.element('API'))
  await groupAs(editor, 'Region')
  await expect(editor.groups).toHaveCount(4)
  const region = editor.group('Region')
  expect(holds(await boxOf(region), await boxOf(vpc))).toBe(true)

  // A card moved takes every frame around it along. Up first, clear of the key: a press there took no card.
  await editor.pan({ x: 0, y: -200 })
  const web = await boxOf(editor.element('Web'))
  await editor.move('Web', { x: 0, y: 160 })
  await expect.poll(async () => (await boxOf(editor.element('Web'))).y).toBeGreaterThan(web.y + 100)
  await expect.poll(async () => holds(await boxOf(pub), await boxOf(editor.element('Web')))).toBe(true)
  expect(holds(await boxOf(vpc), await boxOf(pub))).toBe(true)
  expect(holds(await boxOf(region), await boxOf(vpc))).toBe(true)

  // Arrange keeps each frame whole, and the frames in it.
  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  await expect.poll(async () => holds(await boxOf(vpc), await boxOf(pub)) && holds(await boxOf(vpc), await boxOf(priv))).toBe(true)
  expect(holds(await boxOf(region), await boxOf(vpc))).toBe(true)
  expect(holds(await boxOf(pub), await boxOf(editor.element('Web')))).toBe(true)

  // "Fit to screen" shows the frames whole, the outermost with its name.
  await editor.fitToScreen()
  await expect.poll(async () => {
    const [frame, canvas] = [await boxOf(region), await boxOf(editor.canvas)]
    return frame.y >= canvas.y && frame.y + frame.height <= canvas.y + canvas.height && frame.x >= canvas.x
  }).toBe(true)

  // The form says where a frame stands and takes it out.
  await nameOf(editor, 'Private subnet').dblclick()
  const edit = page.getByRole('form', { name: 'Edit the group' })
  const inside = edit.getByRole('combobox', { name: 'Inside' })
  await expect(inside.locator('option:checked')).toHaveText('VPC')
  // Never into itself: the frame itself is not offered.
  expect(await inside.locator('option').allTextContents()).toEqual(['No frame', 'Public subnet', 'VPC', 'Region'])
  await inside.selectOption({ label: 'No frame' })
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => holds(await boxOf(vpc), await boxOf(priv))).toBe(false)
  await page.reload()
  await expect(editor.groups).toHaveCount(4)
  expect(holds(await boxOf(editor.group('VPC')), await boxOf(editor.group('Public subnet')))).toBe(true)
  expect(holds(await boxOf(editor.group('VPC')), await boxOf(editor.group('Private subnet')))).toBe(false)

  // Deleted, the VPC leaves its subnet to the region.
  await editor.fitToScreen()
  await editor.deleteFrame('VPC')
  await expect(editor.groups).toHaveCount(3)
  expect(holds(await boxOf(editor.group('Region')), await boxOf(editor.group('Public subnet')))).toBe(true)

  // The export draws the frames, the outer one first, under the one in it.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const names = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    return [...doc.querySelectorAll('[data-group] text')].map((t) => t.textContent)
  }, svg)
  expect(names.indexOf('Region')).toBeLessThan(names.indexOf('Public subnet'))
  expect(consoleErrors).toEqual([])
})

test('J79 A line from a card in a frame to a card in a frame inside it runs around the frames\' names', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Box', 'DB')
  await editor.addElement('Box', 'Web')
  // The first card stands in the middle (J124): up, so that "Web" below it is in sight too.
  await editor.pan({ x: 0, y: -200 })
  // "DB" right above "Web", lower down, so that the frames' names stand clear of the tabs.
  const [db, web] = [await boxOf(editor.element('DB')), await boxOf(editor.element('Web'))]
  await editor.move('Web', { x: db.x - web.x, y: db.y + 340 - web.y })
  await editor.move('DB', { x: 0, y: 100 })
  await editor.connect('DB', 'Web', 'Sends changed orders to')
  // A name as long as the frame is wide: it covers the top of "Web".
  await editor.element('Web').click()
  await groupAs(editor, 'Public subnet')
  await nameOf(editor, 'Public subnet').dblclick()
  const edit = editor.page.getByRole('form', { name: 'Edit the group' })
  await edit.getByRole('textbox', { name: 'Title' }).fill('Public subnet of the web tier in zone a')
  await edit.getByRole('button', { name: 'Save' }).click()
  // "DB" and the subnet in a region.
  await nameOf(editor, 'Public subnet of the web tier in zone a').click()
  await editor.selectAlso('DB')
  await groupAs(editor, 'Region')
  await expect(editor.groups).toHaveCount(2)
  expect(holds(await boxOf(editor.group('Region')), await boxOf(editor.group('Public subnet of the web tier in zone a')))).toBe(true)
  expect(holds(await boxOf(editor.group('Region')), await boxOf(editor.element('DB')))).toBe(true)

  // The line and its label stay off both names.
  await expect(editor.relationship('Sends changed orders to')).toBeVisible()
  await expect.poll(() => editor.overFrameNames()).toEqual([])
  expect(consoleErrors).toEqual([])
})
