import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J86 A frame with a colour and an opacity: docs/journeys.md#j86-a-frame-with-a-colour-and-an-opacity

const BLUE = 'rgb(37, 99, 235)'
const ORANGE = 'rgb(234, 88, 12)'

test('J86 A frame takes a colour and an opacity in its form, and keeps them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  for (const name of ['Web', 'API', 'Mail']) await editor.addElement('Box', name)
  // Lower down, so that the frames' names stand clear of the tabs at the top of the canvas.
  for (const name of ['Web', 'API', 'Mail']) await editor.move(name, { x: 0, y: 200 })
  await editor.groupCards(['Web', 'API'], 'prod')
  const prod = editor.group('prod')
  const fill = (name: string) => editor.groupFill(name)
  await expect.poll(() => fill('prod')).toBeUndefined()

  // The form offers no colour and the eight of a connection, and an opacity.
  await prod.getByRole('button', { name: 'Group prod', exact: true }).dblclick()
  const edit = page.getByRole('form', { name: 'Edit the group' })
  const colours = edit.getByRole('radiogroup', { name: 'Colour' })
  await expect(colours.getByRole('radio')).toHaveCount(9)
  await expect(colours.getByRole('radio', { name: 'No colour' })).toBeChecked()
  const opacity = edit.getByRole('slider', { name: 'Opacity' })
  await expect(opacity).toHaveAttribute('min', '0')
  await expect(opacity).toHaveAttribute('max', '100')
  await expect(opacity).toHaveAttribute('step', '5')
  await colours.getByRole('radio', { name: 'Blue' }).click()
  await expect(colours.getByRole('radio', { name: 'Blue' })).toBeChecked()
  await opacity.fill('40')
  await expect(edit).toContainText('40%')
  await edit.getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await editor.frameLook(prod)).line).toBe(BLUE)
  expect((await editor.frameLook(prod)).name).toBe(BLUE)
  await expect.poll(async () => (await fill('prod'))?.colour).toBe(BLUE)
  await expect.poll(async () => (await fill('prod'))?.opacity).toBe(0.4)
  // The key says the frame as it is drawn: in its colour, by name.
  const entry = (words: string) => editor.key.getByRole('listitem').filter({ hasText: new RegExp(`^\\s*${words.replace(/[()]/g, '\\$&')}\\s*$`) })
  await expect(entry('Group, blue')).toHaveCount(1)
  await expect(entry('Group, blue').getByTestId('key-sign')).toHaveCSS('border-top-color', BLUE)
  await expect(entry('Group')).toHaveCount(0)

  // One change: undone and done again, kept.
  await editor.undo()
  await expect.poll(async () => (await editor.frameLook(prod)).line).not.toBe(BLUE)
  await expect.poll(() => fill('prod')).toBeUndefined()
  await editor.redo()
  await expect.poll(async () => (await editor.frameLook(prod)).line).toBe(BLUE)
  await page.reload()
  await expect.poll(async () => (await editor.frameLook(prod)).line).toBe(BLUE)
  await expect.poll(async () => (await fill('prod'))?.opacity).toBe(0.4)

  // The export draws the colour and the fill.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const drawn = await page.evaluate((text) => {
    const rect = new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('[data-group] rect')!
    return { stroke: rect.getAttribute('stroke'), fill: rect.getAttribute('fill'), opacity: rect.getAttribute('fill-opacity') }
  }, svg)
  expect(drawn).toEqual({ stroke: '#2563eb', fill: '#2563eb', opacity: '0.4' })
  expect(svg).toContain('>Group, blue<')

  // A cloud's frame takes the colour and keeps its icon; a solid fill puts the name on the canvas's colour.
  await editor.element('Mail').click()
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  const form = page.getByRole('form', { name: 'Group the selection' })
  await form.getByRole('combobox', { name: 'Style' }).selectOption({ label: 'VPC' })
  await form.getByRole('radiogroup', { name: 'Colour' }).getByRole('radio', { name: 'Orange' }).click()
  await form.getByRole('slider', { name: 'Opacity' }).fill('100')
  await form.getByRole('button', { name: 'Group', exact: true }).click()
  const vpc = editor.group('VPC')
  await expect(vpc).toHaveAttribute('data-style', 'awsVpc')
  await expect.poll(async () => (await editor.frameLook(vpc)).line).toBe(ORANGE)
  await expect(vpc.getByRole('img', { name: 'VPC' })).toBeVisible()
  await expect.poll(async () => (await fill('VPC'))?.opacity).toBe(1)
  await expect(entry('VPC (AWS), orange')).toHaveCount(1)
  await expect(entry('VPC (AWS), orange').getByTestId('key-sign')).toHaveCSS('border-top-color', ORANGE)
  await expect(entry('VPC (AWS)')).toHaveCount(0)
  // The fill lies under the card: it stays the card's own white.
  for (const part of await editor.colourOnCard('Mail')) expect(part).toBeGreaterThan(240)
  // Its name has a ground of its own on so much colour; the other's has none.
  expect((await editor.frameLook(vpc)).onGround).toBe(true)
  expect((await editor.frameLook(prod)).onGround).toBe(false)

  // "No colour" gives the frame its own colour back and keeps its opacity.
  await prod.getByRole('button', { name: 'Group prod', exact: true }).dblclick()
  await expect(colours.getByRole('radio', { name: 'Blue' })).toBeChecked()
  await expect(opacity).toHaveValue('40')
  await colours.getByRole('radio', { name: 'No colour' }).click()
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await editor.frameLook(prod)).line).not.toBe(BLUE)
  await expect.poll(async () => (await fill('prod'))?.opacity).toBe(0.4)
  await expect.poll(async () => (await fill('prod'))?.colour).not.toBe(BLUE)
  await expect(entry('Group')).toHaveCount(1)
  await expect(entry('Group, blue')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
