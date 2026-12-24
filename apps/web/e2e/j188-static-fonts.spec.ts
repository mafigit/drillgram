import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

/** A CSS family as the browser gives it, without its quotes. */
const unquoted = (family: string) => family.replace(/["']/g, '').trim()

// J188 The page draws text with the fonts the core measures with: docs/journeys.md#j188-the-page-draws-text-with-the-fonts-the-core-measures-with
test('J188 A card and its code text are drawn in the static Geist and Geist Mono the core measures with, and the SVG carries them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const shop = await editor.addElement('Container', 'Shop', { description: 'Takes the orders', technology: 'Go' })
  // A piece of code (J46): a Go struct, its members in the monospaced font.
  await editor.page.getByRole('button', { name: 'Add shape' }).click()
  await editor.pickLibrary('Code')
  await page.getByRole('button', { name: 'Add Go', exact: true }).click()
  const form = page.getByRole('form', { name: 'New code' })
  await form.getByRole('textbox', { name: 'Description' }).fill('Total Money\n---\nPlace() error')
  await form.getByRole('textbox', { name: 'Title' }).fill('Order')
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  const order = editor.element('Order')

  // A card's name and text in Geist, its type line and a class's members in Geist Mono: the
  // static families, never the variable font, which the page does not declare at all.
  await expect.poll(() => editor.familyOf(shop, 'Shop')).toBe('Geist Static')
  expect(await editor.familyOf(shop, 'Takes the orders')).toBe('Geist Static')
  expect(await editor.familyOf(shop, 'Container: Go')).toBe('Geist Mono Static')
  await expect(order.getByText('Total Money')).toBeVisible()
  expect(await editor.familyOf(order, 'Total Money')).toBe('Geist Mono Static')

  // The faces of what is drawn have loaded: Latin at the weights of the name (600), the text (400)
  // and the type line (Mono 400); one face a weight and a subset, each with its range.
  const faces = await page.evaluate(async () => {
    await document.fonts.ready
    const weight = (value: string) => ({ normal: '400', bold: '700' })[value] ?? value
    return [...document.fonts].map((face) => ({ family: face.family.replace(/["']/g, ''), weight: weight(face.weight), range: face.unicodeRange, status: face.status }))
  })
  expect(faces.filter((face) => /variable/i.test(face.family))).toEqual([])
  const latin = (family: string, weight: string) => faces.find((face) => face.family === family && face.weight === weight && /U\+0+-0*FF\b/i.test(face.range))
  expect(latin('Geist Static', '600')?.status).toBe('loaded')
  expect(latin('Geist Static', '400')?.status).toBe('loaded')
  expect(latin('Geist Mono Static', '400')?.status).toBe('loaded')
  // Every subset and weight the core measures with is declared: Geist 3 × 5, Geist Mono 2 × 6.
  expect(faces.filter((face) => face.family === 'Geist Static')).toHaveLength(15)
  expect(faces.filter((face) => face.family === 'Geist Mono Static')).toHaveLength(12)
  expect(new Set(faces.filter((face) => face.family === 'Geist Static').map((face) => face.weight))).toEqual(new Set(['400', '500', '600']))
  expect(new Set(faces.filter((face) => face.family === 'Geist Mono Static').map((face) => face.weight))).toEqual(new Set(['400', '600']))

  // The SVG: its texts name the static families, and the faces they use are in the file, as
  // woff2: Latin only, for a diagram written in Latin.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).not.toMatch(/Variable/)
  const embedded = [...svg.matchAll(/@font-face\{([^}]*)\}/g)].map(([, rule]) => ({
    family: /font-family:'([^']+)'/.exec(rule!)?.[1],
    weight: /font-weight:(\d+)/.exec(rule!)?.[1],
    range: /unicode-range:([^;}]+)/.exec(rule!)?.[1],
    woff2: /src:url\(data:font\/woff2;base64,d09GMg/.test(rule!),
  }))
  expect(embedded).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ family: 'Geist Static', weight: '600', woff2: true }),
      expect.objectContaining({ family: 'Geist Static', weight: '400', woff2: true }),
      expect.objectContaining({ family: 'Geist Mono Static', weight: '400', woff2: true }),
    ]),
  )
  for (const face of embedded) expect(face.range, `${face.family} ${face.weight}`).toMatch(/^U\+0+-0*FF,/i)
  const families = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    return Object.fromEntries([...doc.getElementsByTagName('text')].map((t) => [t.textContent, t.getAttribute('font-family')]))
  }, svg)
  expect(unquoted(families['Shop']!.split(',')[0]!)).toBe('Geist Static')
  expect(unquoted(families['Total Money']!.split(',')[0]!)).toBe('Geist Mono Static')
  // Opened, each of its texts is as wide as its letters are, not each letter fitted to whole pixels:
  // so they were laid out.
  const off = await page.evaluate(async (text) => {
    const drawing = document.body.appendChild(document.importNode(new DOMParser().parseFromString(text, 'image/svg+xml').documentElement, true))
    const pen = document.createElement('canvas').getContext('2d')!
    pen.textRendering = 'geometricPrecision'
    // The key's heading is spaced out, which is no width of its letters.
    const found = [...drawing.querySelectorAll('text:not([letter-spacing])')].map((run) => {
      const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(run)
      pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
      return { says: run.textContent, off: Math.abs((run as SVGTextElement).getComputedTextLength() - pen.measureText(run.textContent).width) }
    })
    drawing.remove()
    return found
  }, svg)
  expect(off.length).toBeGreaterThan(5)
  expect(off.filter((run) => run.off > 0.1)).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J188 A diagram whose fonts do not come is drawn in a font of the machine', async ({ editor, page, context, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Container', 'Shop')
  await context.route(/\.woff2(\?.*)?$/, (route) => route.abort())
  // Nor does the core for a canvas, which would draw it with fonts of its own.
  await context.route(/drillgram_canvas-[^/]+\.wasm/, (route) => route.abort())
  await page.reload()
  await expect(editor.element('Shop')).toBeVisible()
  // The browser says of each file that it did not come; the page has no error of its own.
  expect(consoleErrors.filter((text) => !text.startsWith('Failed to load resource'))).toEqual([])
})
