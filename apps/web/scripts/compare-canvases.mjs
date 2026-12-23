// Pictures of views of the scene corpus on both canvases of the viewer, side by side, and how much
// they differ (#105): node scripts/compare-canvases.mjs <folder> [how many views] [light | dark] [views by name: a RegExp]
// The views are chosen so that every kind of card, line, frame and sign of the corpus is among them.
// What floats over the canvas is hidden, and each view is shown whole at its own size.
//
// The picture is to look as Vue Flow's canvas does. Where it does not yet, canvas-differences.mjs
// says so by name; this fails on a difference it does not name, and on a name nothing differs by any
// longer. What a screen reader finds is compared too: the cards, what each says, and the lines.
// The folder gets a picture of each view on both and what differs in red, and in
// differences.json every difference.
import { createReadStream, readdirSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { KNOWN, sorted } from './canvas-differences.mjs'
import { fileOf, openCanvases } from './canvases.mjs'

const [folder, most = '120', theme, named] = process.argv.slice(2)
if (!folder) throw new Error('Say the folder for the pictures')
const corpus = fileURLToPath(new URL('../../../packages/core/corpus/scenes/', import.meta.url))

/** What a view shows, in words: a view is taken when it shows something none before it did. */
function kindsIn({ scene }) {
  const kinds = new Set()
  for (const card of scene.cards ?? []) {
    kinds.add(`card ${card.kind} ${card.shape ?? ''} ${card.uml?.metaclass ?? ''} ${card.sysml?.metaclass ?? ''}`)
    for (const field of Object.keys(card)) kinds.add(`card with ${field}`)
  }
  for (const line of scene.connectors ?? []) {
    kinds.add(`line ${line.uml?.metaclass ?? ''} ${line.sysml?.metaclass ?? ''} ${line.line ?? ''}`)
    for (const field of Object.keys(line)) kinds.add(`line with ${field}`)
  }
  for (const group of scene.groups ?? []) for (const field of Object.keys(group)) kinds.add(`frame with ${field}`)
  for (const field of Object.keys(scene)) kinds.add(`scene with ${field}`)
  return kinds
}

const chosen = []
const known = new Set()
for (const file of readdirSync(corpus).sort()) {
  for await (const line of createInterface({ input: createReadStream(join(corpus, file)), crlfDelay: Infinity })) {
    if (line === '' || chosen.length >= Number(most)) continue
    const one = JSON.parse(line)
    if (one.display === undefined || one.scene.cards.length === 0 || one.display.width > 2200 || one.display.height > 1700) continue
    const fresh = [...kindsIn(one)].filter((kind) => !known.has(kind))
    if (fresh.length === 0) continue
    for (const kind of fresh) known.add(kind)
    chosen.push({ ...one, name: `${file.replace(/^core-|-spec-ts\.jsonl$/g, '')} ${one.view}`, fresh })
  }
}
// The views made by hand with what only a live picture says, which the corpus has hardly any of.
const vite = await createServer({ configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)), server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error' })
const { PICTURE_CASES } = await vite.ssrLoadModule('/src/scene/__tests__/pictureCases.ts')
await vite.close()
for (const { why, workspace, view } of PICTURE_CASES) chosen.push({ workspace, view, name: `case ${why.slice(0, 60)}` })

/** And what the canvas shows of a card's text, a container and a frame that is known to be otherwise in the picture. */
const card = (id, x, y, more) => [{ id, kind: 'box', name: id, ...more }, { x, y }]
const byHand = (name, cards, view = {}, connections = []) => {
  chosen.push({ name: `by hand ${name}`, view: 'landscape', workspace: { model: { objects: cards.map(([object]) => object), connections }, views: [{ id: 'landscape', positions: Object.fromEntries(cards.map(([object, at]) => [object.id, at])), connections: connections.map(({ id }) => id), ...view }] } })
}
byHand('Markdown', [card('Bold', 0, 0, { description: 'Plain and **bold** and *slanted*' }), card('List', 320, 0, { description: '- one\n- two' }), card('Code', 640, 0, { description: 'Runs `make`' })])
byHand('frame', [card('One', 0, 0), card('Between', 0, 200), card('Two', 0, 400)], { groups: [{ id: 'g', name: 'Both', members: ['One', 'Two'] }] }, [{ id: 'l', from: 'One', to: 'Two' }])

// Some of them alone, while one of them is worked on.
if (named) chosen.splice(0, chosen.length, ...chosen.filter(({ name }) => new RegExp(named).test(name)))

await mkdir(folder, { recursive: true })
console.log(`${chosen.length} views with ${known.size} kinds of things and the ${PICTURE_CASES.length} made by hand`)

/**
 * Every word on a canvas, whatever run and line it is in: where it starts, the middle of its line,
 * its size, weight, slant and colour, and on the painted one whose it is. Only what is seen: not
 * what is cut off (`cut`: at the edge where it is, or before the dots that say so).
 */
const textsOf = () => {
  const painting = document.querySelector('[data-testid=painting]')
  // Over the painting lie what is the page's own, and what a screen reader reads, which is not seen.
  const root = document.querySelector('.canvas-camera') ?? document.querySelector('.vue-flow__viewport')
  const origin = document.querySelector('[role=application]').getBoundingClientRect()
  const found = []
  // As it is painted: the same colour is said in more than one way.
  const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const rgb = (colour) => {
    dot.clearRect(0, 0, 1, 1)
    dot.fillStyle = colour
    dot.fillRect(0, 0, 1, 1)
    return [...dot.getImageData(0, 0, 1, 1).data]
  }
  /** The room an element's words are seen in: of all that cut it off. */
  const rooms = new Map()
  const roomOf = (element) => {
    if (!element || element === root) return { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }
    if (rooms.has(element)) return rooms.get(element)
    let room = roomOf(element.parentElement)
    if (getComputedStyle(element).overflowX !== 'visible') {
      const { left, top, right, bottom } = element.getBoundingClientRect()
      room = { left: Math.max(room.left, left), top: Math.max(room.top, top), right: Math.min(room.right, right), bottom: Math.min(room.bottom, bottom) }
    }
    rooms.set(element, room)
    return room
  }
  const range = document.createRange()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    if (node.data.trim() === '' || element.closest('title, style, .sr-only, [hidden]') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const { fontSize, fontWeight, fontStyle, color, fill } = getComputedStyle(element)
    const look = { size: parseFloat(fontSize), weight: fontWeight, slant: fontStyle, colour: rgb(element instanceof SVGElement ? fill : color) }
    const room = roomOf(element)
    const piece = painting && element.closest('[data-piece]')
    const whose = piece ? { of: piece.dataset.of, part: element.closest('[data-part]')?.dataset.part ?? '' } : {}
    // Words as names are broken too: at a hump, a digit, a sign.
    for (const { 0: word, index } of node.data.matchAll(/\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{L}+|\p{N}+|[^\s\p{L}\p{N}]/gu)) {
      if (word === '…') {
        if (found.length > 0) found.at(-1).cut = true
        continue
      }
      range.setStart(node, index)
      range.setEnd(node, index + word.length)
      const box = range.getClientRects()[0]
      if (!box || box.width === 0) continue
      const middle = box.top + box.height / 2
      if (middle < room.top || middle > room.bottom || box.left >= room.right - 1 || box.right <= room.left) continue
      found.push({ text: word, x: box.left - origin.x, y: middle - origin.y, width: box.width, ...look, ...whose, ...(box.right > room.right - 14 && { cut: true }) })
    }
  }
  return found
}
const shapesOf = () => {
  const origin = document.querySelector('[role=application]').getBoundingClientRect()
  return [...document.querySelectorAll('[data-testid=painting] [data-piece] :is(rect, path, circle, line, image)')].map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const piece = element.closest('[data-piece]')
    return { x: x - origin.x, y: y - origin.y, width, height, of: piece.dataset.of, piece: piece.dataset.piece, part: element.closest('[data-part]')?.dataset.part ?? '', tag: element.tagName, look: piece.dataset.shape ?? '', container: piece.dataset.container !== undefined }
  })
}

/**
 * What a screen reader and the keyboard find on a canvas: each card with what it says, its lists,
 * buttons and links, each line, each name of a frame that is a button. In no order: Vue Flow draws
 * a card that is selected or dragged over the others elsewhere.
 */
const heardOn = () => {
  const canvas = document.querySelector('[role=application]')
  const seen = (element) => element.checkVisibility({ visibilityProperty: true }) && !element.closest('[aria-hidden=true]')
  const plain = (text) => text.replace(/\s+/g, ' ').trim()
  const name = (element) => plain(element.getAttribute('aria-label') ?? element.textContent)
  const all = (within, selector) => [...within.querySelectorAll(selector)].filter(seen)
  const stop = (element) => (element.getAttribute('tabindex') === null ? '' : ' by key')
  const heard = {}
  const add = (key, value) => ((heard[key] ??= []).push(value))
  for (const card of all(canvas, '[role=group][data-id]')) {
    const key = `card ${name(card)}`
    add(key, `${card.getAttribute('aria-roledescription')}${stop(card)}, ${document.getElementById(card.getAttribute('aria-describedby'))?.textContent}`)
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
    let said = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (seen(node.parentElement) && !node.parentElement.closest('button, title, [aria-label]:is(ul, ol)')) said += node.data
    // What one breaks in two lines the other has in one: the words, not the spaces between them.
    add(`${key}: says`, said.replace(/\s+/g, ''))
    for (const list of all(card, ':is(ul, ol)[aria-label]')) if (list.children.length > 0) add(`${key}: list ${name(list)}`, [...list.children].map((row) => row.textContent.replace(/\s+/g, '')).join('|'))
    for (const picture of all(card, 'img[alt], [role=img]')) add(`${key}: picture`, picture.getAttribute('aria-label') ?? picture.alt)
    for (const button of all(card, 'button')) add(`${key}: button`, name(button))
    for (const link of all(card, 'a[href]')) add(`${key}: link`, `${name(link).replace(/\s+/g, '')} to ${link.getAttribute('href')}, ${link.target} ${link.rel}`)
  }
  for (const line of all(canvas, '[data-testid=relationship]')) add(`line ${name(line)}`, `${line.getAttribute('role')}${stop(line)}, ${line.getAttribute('aria-describedby') === 'line-keys'}`)
  for (const line of all(canvas, '[data-testid=boundary-relationship]')) add(`line to the frame ${name(line)}`, line.getAttribute('role'))
  for (const frame of all(canvas, 'button[aria-label^="Group "]')) add(`frame ${name(frame)}`, 'button')
  for (const frame of all(canvas, '[data-testid=boundary-name], [data-testid=enclosing-name]')) add(`${frame.dataset.testid} says`, frame.textContent.replace(/\s+/g, ''))
  for (const values of Object.values(heard)) values.sort()
  return heard
}

const { pages, close } = await openCanvases({ viewport: { width: 2600, height: 3000 }, colorScheme: theme === 'dark' ? 'dark' : 'light' })
const compare = await pages[0].page.context().newPage()
const rows = []
for (const [at, view] of chosen.entries()) {
  const shots = []
  const texts = []
  const heard = []
  let shapes = []
  let broken = ''
  for (const { page, show, errors, name } of pages) {
    errors.length = 0
    try {
      await show(fileOf(view.workspace, view.view))
      await page.addStyleTag({ content: '.vue-flow__panel, [role=toolbar], .vue-flow__background, .display-canvas pattern circle, .vue-flow__minimap, header { visibility: hidden !important } .vue-flow__panel *, [role=toolbar] * { visibility: hidden !important }' })
      await page.waitForTimeout(350)
      heard.push(await page.evaluate(heardOn))
      texts.push(await page.evaluate(textsOf))
      if (name === 'display') shapes = await page.evaluate(shapesOf)
      shots.push((await page.locator('[role=application]').screenshot()).toString('base64'))
      if (errors.length > 0) broken += ` ${name}: ${errors[0]}`
    } catch (error) {
      broken += ` ${name}: ${error.message.split('\n')[0]}`
    }
  }
  if (shots.length < 2) {
    rows.push({ name: view.name, broken })
    continue
  }
  const { off, side, painted, corner } = await compare.evaluate(async ([[a, b], texts, shapes]) => {
    const load = async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return { image, data: context.getImageData(0, 0, image.width, image.height) }
    }
    const [one, two] = [await load(a), await load(b)]
    const { width, height } = one.image
    const difference = new ImageData(width, height)
    let [left, top, right, bottom, count] = [width, height, 0, 0, 0]
    // What is drawn on either: nothing around it is cut into the picture.
    const ground = [...one.data.data.slice(0, 3)]
    let drawn = 0
    // Whose what differs is: of the smallest thing painted there, where no text is on either canvas.
    const around = ({ x, y, width, height }, more) => ({ left: x - more, top: y - more, right: x + width + more, bottom: y + height + more })
    const said = texts.flat().map((text) => around({ ...text, y: text.y - text.size * 0.75, height: text.size * 1.5 }, 1))
    const near = shapes.map((shape) => ({ ...around(shape, 3), shape, area: shape.width * shape.height })).sort((a, b) => a.area - b.area)
    const inside = (x, y) => (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    const painted = {}
    for (let i = 0; i < width * height; i++) {
      const at = i * 4
      const differs = Math.max(...[0, 1, 2].map((c) => Math.abs(one.data.data[at + c] - two.data.data[at + c])))
      const here = [one, two].some(({ data }) => [0, 1, 2].some((c) => Math.abs(data.data[at + c] - ground[c]) > 4))
      if (here) {
        drawn++
        const [x, y] = [i % width, Math.floor(i / width)]
        ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)]
      }
      if (differs > 48) count++
      const [px, py] = [i % width, Math.floor(i / width)]
      if (differs > 3 && !said.some(inside(px, py))) {
        const whose = near.find(inside(px, py))
        const { of, part, tag, look, container } = whose?.shape ?? { of: 'nothing', part: '', tag: '', look: '', container: false }
        const ground = whose !== undefined && px > whose.left + 8 && px < whose.right - 8 && py > whose.top + 8 && py < whose.bottom - 8
        const at = (painted[[of, part, tag, look, container, ground]] ??= { of, part, tag, look, container, ground, pixels: 0, most: 0, at: [px, py] })
        at.pixels++
        at.most = Math.max(at.most, differs)
      }
      difference.data.set([255, 255 - differs, 255 - differs, 255], at)
    }
    if (right <= left) return { off: 0, side: '', painted: [] }
    ;[left, top, right, bottom] = [Math.max(0, left - 8), Math.max(0, top - 8), Math.min(width, right + 8), Math.min(height, bottom + 8)]
    const [w, h] = [right - left, bottom - top]
    const canvas = Object.assign(document.createElement('canvas'), { width: w * 3 + 20, height: h })
    const context = canvas.getContext('2d')
    context.drawImage(one.image, -left, -top)
    context.fillStyle = '#c00'
    context.fillRect(w, 0, w * 2 + 20, h)
    context.drawImage(two.image, left, top, w, h, w + 10, 0, w, h)
    context.putImageData(difference, 2 * w + 20 - left, -top, left, top, w, h)
    return { off: count / drawn, side: canvas.toDataURL('image/png').split(',')[1], painted: Object.values(painted), corner: [left, top] }
  }, [shots, texts, shapes])
  const file = `${String(at).padStart(3, '0')} ${view.name}.png`.replace(/[^\w. -]/g, '_')
  if (side) await writeFile(join(folder, file), Buffer.from(side, 'base64'))
  rows.push({ name: view.name, off, file, corner, texts, painted, heard, ...(broken && { broken }) })
}
await close()

/** Where a word is on the one canvas and not on the other, or stands elsewhere, or looks otherwise. */
function textDifferences([today, painted]) {
  const left = new Set(today)
  const found = []
  const pairs = painted.flatMap((text) => today.flatMap((one) => (one.text === text.text || (text.cut && one.text.startsWith(text.text)) ? [{ text, one, off: Math.hypot(one.x - text.x, one.y - text.y) }] : [])))
  // The nearest first: a word that is there many times goes with the one in its place.
  pairs.sort((a, b) => a.off - b.off)
  const matched = new Map()
  for (const { text, one, off } of pairs) {
    if (off > 60 || matched.has(text) || !left.has(one)) continue
    matched.set(text, one)
    left.delete(one)
  }
  for (const text of painted) {
    const { of, part } = text
    const same = matched.get(text)
    if (!same) {
      if (!text.cut) found.push({ what: 'only painted', of, part, text: text.text })
      continue
    }
    const [dx, dy] = [text.x - same.x, text.y - same.y]
    // An HTML line stands on half pixels at the most, a text of an SVG where it is put.
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 0.75) found.push({ what: 'moved', of, part, text: text.text, by: `${dx.toFixed(1)} ${dy.toFixed(1)}` })
    for (const look of ['size', 'weight', 'slant']) if (same[look] !== text[look]) found.push({ what: look, of, part, text: text.text, by: `${same[look]} > ${text[look]}` })
    if (same.colour.some((one, at) => Math.abs(one - text.colour[at]) > 2)) found.push({ what: 'colour', of, part, text: text.text, by: `${same.colour} > ${text.colour}` })
  }
  for (const { text, size, cut } of left) if (!cut) found.push({ what: 'only today', of: '', part: '', text, by: `${size} px` })
  return found
}
/** What a screen reader finds on the one canvas and not, or otherwise, on the other. */
const heardDifferences = ([today, painted]) =>
  [...new Set([...Object.keys(today), ...Object.keys(painted)])].flatMap((thing) => {
    const [was, is] = [today, painted].map((heard) => (heard[thing] ?? []).join(' / '))
    if (was === is) return []
    // The same words in another order: read as they are painted.
    const letters = (text) => [...text].sort().join('')
    return [{ what: letters(was) === letters(is) ? 'heard in another order' : 'heard', of: thing.split(' ')[0], thing, was, is }]
  })
const differences = rows.flatMap(({ name, texts, painted = [], heard }) => [...(texts ? textDifferences(texts) : []), ...(heard ? heardDifferences(heard) : []), ...painted.map((one) => ({ what: 'painted', ...one }))].map((one) => ({ view: name, ...one })))
const { by, unknown, gone: without } = sorted(differences, theme === 'dark')
// Of a part of the views no name is said to be without a difference.
const gone = named ? [] : without
rows.sort((a, b) => (b.off ?? 9) - (a.off ?? 9))
await writeFile(join(folder, 'views.json'), JSON.stringify(rows, null, 2))
await writeFile(join(folder, 'differences.json'), JSON.stringify(differences, null, 1))
for (const { name, off, file, broken } of rows) console.log(`${off === undefined ? '   ?' : `${(off * 100).toFixed(2)} %`}  ${file ?? name}${broken ? `  BROKEN${broken}` : ''}`)
console.log('\nKnown to be otherwise, and where it is to be mended:')
for (const [whose, name] of KNOWN) for (const ones of [by.get(name)]) console.log(`${String(ones.length).padStart(5)}  ${whose.padEnd(7)}  ${name}${ones.length > 0 ? ` (${ones[0].view})` : ''}`)
for (const name of gone) console.log(`NO LONGER DIFFERENT, to be taken out of canvas-differences.mjs: ${name}`)
for (const one of unknown) console.log(`NOT KNOWN: ${JSON.stringify(one)}`)
if (rows.some(({ off }) => off === undefined)) console.log('Some views did not open on both canvases')
process.exitCode = gone.length + unknown.length > 0 ? 1 : 0
