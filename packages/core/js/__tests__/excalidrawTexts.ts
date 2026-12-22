// Seeded Excalidraw drawings for the differential of the core's reader (#119;
// imports.drawings.spec.ts), made as somebody draws: shapes with labels bound to them or laid on
// them, shapes round shapes, frames, groups, stacks, arrows bound, near and loose, free drawings,
// images and their files, sticky notes, turned and negative sizes; with fields missing, odd or of
// another type; as a file, a copy, or a note of the plugin for Obsidian, plain or packed.
import { pick, seeded } from './sysmlTexts'

type Random = () => number
type Element = Record<string, unknown>

const chance = (random: Random, of: number) => random() < of
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const TAME = ['Shop', 'Orders DB', 'Pay', 'Web App', 'Cart', 'Reads from', 'File\nWriter', 'Notes', 'Bank\n\nTakes money', 'Größe 名前'] as const
const WILD = [
  '', ' ', '\n\n', '  padded  ', '💡', '💡\nIdea', '{\nmore\n}', '# head', '> quote', '- item\n- other', '+', '-', '- ', '--- x', '1. first\n2) second', '1234567890. no', '*bold* _it_ `code` ~x~ | a [b](c) <i>', 'a & b &amp; &#35; &nope; &x', 'a\\b', '\n\nlate\n\n\n\ngap\n\n', '\ttab\there', ' nbsp ', '\u200b', 'über', '日本語\n説明', 'x'.repeat(300), '½', 'Ⅷ', '\u0301', 'a\r\nb', '1', 'a\n1. b\na', 'same\nsame', '…', '…\n?!\nWord\n…',
] as const
const COLOURS = ['#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00', 'transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99', '#ffffff', '#000', '#000000', '#1E1E1E', 'black', 'red', '#12', '#ff000080', ' red ', '', 'nope', 'url(#x)', '#1e1e1eff', 'BLACK', 'Transparent'] as const
const KINDS = ['rectangle', 'rectangle', 'rectangle', 'ellipse', 'diamond', 'stickynote', 'text', 'text', 'arrow', 'arrow', 'line', 'freedraw', 'image', 'embeddable', 'iframe', 'frame', 'magicframe'] as const
const ODD_KINDS = ['selection', 'laser', 'figure', 'Rectangle', '', 'table'] as const
/** What a field may hold that Excalidraw never writes there; no place much farther away: the reference takes seconds for each. */
const ODD = [null, 0, 1, -1, '', 'x', 'a', true, false, [], {}, [1], { elementId: 'a' }, { elementId: 1 }, { elementId: null }, '12', 0.5, 1e5, -0, [null], ['g'], [['g']]] as const
const FIELDS = ['strokeColor', 'backgroundColor', 'strokeStyle', 'frameId', 'text', 'originalText', 'containerId', 'name', 'points', 'startBinding', 'endBinding', 'startArrowhead', 'endArrowhead', 'link', 'groupIds', 'fileId', 'strokeWidth', 'opacity', 'fontSize', 'textAlign', 'angle', 'isDeleted', 'x', 'y', 'width', 'height', 'id', 'type'] as const

/** One drawing's elements; `wild`, with what a file of Excalidraw's own rarely or never holds. */
export function madeElements(random: Random, wild: boolean): Element[] {
  const odd = (of = 0.08) => wild && chance(random, of)
  const some = (n: number) => Math.floor(random() * n)
  const grid = pick(random, [1, 10, 20, 40])
  const place = () => (some(40) - 6) * grid + (odd() ? pick(random, [0.5, 0.123456789, 1e-9, 1 / 3]) : 0)
  const said = () => (wild && chance(random, 0.5) ? pick(random, WILD) + (chance(random, 0.2) ? `\n${pick(random, WILD)}` : '') : pick(random, TAME))
  const colour = () => pick(random, wild ? COLOURS : COLOURS.slice(0, 13))
  const all: Element[] = []
  let made = 0
  const idOf = () => {
    made++
    if (odd()) return pick(random, ['a-b', 'a_b', 'a.b', 'über', '日本', '💡x', 'constructor', 'toString', '1', '7', 'group:g1', 'group:g0', 'a', 'A b', `e${some(made)}`])
    return pick(random, [`e${made}`, `e${made}`, `n-${made}`])
  }
  const ids = () => all.map((e) => e.id as string)
  const known = () => (all.length > 0 && !odd(0.05) ? pick(random, ids()) : pick(random, ['nobody', 'group:g1', 'constructor']))
  const add = (type: string, x: number, y: number, width: number, height: number, more: Element = {}): Element => {
    const e: Element = {
      id: idOf(), type, x, y, width, height,
      ...(chance(random, 0.9) && { strokeColor: chance(random, 0.6) ? '#1e1e1e' : colour() }),
      ...(chance(random, 0.9) && { backgroundColor: chance(random, 0.5) ? 'transparent' : colour() }),
      ...(chance(random, 0.9) && { strokeStyle: pick(random, ['solid', 'solid', 'solid', 'dashed', 'dotted', ...(wild ? ['wavy'] : [])]) }),
      ...(chance(random, 0.8) && { strokeWidth: pick(random, [1, 2, 4, 0, ...(wild ? [-1, 0.5] : [])]) }),
      ...(chance(random, 0.8) && { opacity: pick(random, [100, 100, 100, 50, 33, 0, ...(wild ? [-5, 120, 12.345] : [])]) }),
      ...(chance(random, 0.8) && { angle: chance(random, 0.85) ? 0 : chance(random, 0.5) ? random() * 6.3 : pick(random, [0.5, Math.PI / 2, Math.PI, 1.234, 5, -1, ...(wild ? [2 * Math.PI, 7, 1e-7, 1e-5, -Math.PI, 100, 2 * Math.PI - 1e-8] : [])]) }),
      ...(chance(random, 0.7) && { groupIds: [] }),
      ...(chance(random, 0.7) && { frameId: null }),
      ...(chance(random, 0.7) && { link: null, isDeleted: false }),
      ...more,
    }
    all.push(e)
    return e
  }
  const text = (x: number, y: number, containerId: string | null, more: Element = {}): Element => {
    const says = said()
    const lines = says.split('\n')
    const e = add('text', x, y, Math.max(...lines.map((line) => line.length)) * 10 + (odd() ? 200 : 0), lines.length * 25, {
      text: says,
      ...(chance(random, 0.6) && { originalText: chance(random, 0.9) ? says : said() }),
      ...(chance(random, 0.8) && { fontSize: pick(random, [16, 20, 28, 36, ...(wild ? [0, 0.5, 1, -4] : [])]) }),
      ...(chance(random, 0.8) && { textAlign: pick(random, ['left', 'center', 'right', 'justify']) }),
      ...((containerId !== null || chance(random, 0.7)) && { containerId }),
      ...more,
    })
    if (odd(0.03)) delete e.text
    return e
  }
  const shape = (type: string, x = place(), y = place(), width = (some(12) + 1) * 20, height = (some(8) + 1) * 20, more: Element = {}): Element => {
    if (odd(0.05)) return add(type, x + width, y + height, -width, -height, more)
    if (odd(0.03)) return add(type, x, y, 0, height, more)
    const e = add(type, x, y, width, height, more)
    const way = random()
    if (way < 0.45) text(x + 10, y + 10, e.id as string)
    else if (way < 0.6) text(x + 5, y + 5, null)
    if (chance(random, 0.08)) text(x + 5, y + height / 2, chance(random, 0.5) ? (e.id as string) : null)
    return e
  }
  const binding = (id: unknown) => (odd() ? pick(random, [null, {}, { elementId: known() }]) : { elementId: id, focus: 0, gap: 2 })
  const line = (type: string): Element => {
    const shapes = all.filter((e) => ['rectangle', 'ellipse', 'diamond', 'stickynote', 'text', 'image', 'embeddable', 'iframe', 'frame'].includes(e.type as string))
    const heads = { startArrowhead: chance(random, 0.15) ? 'arrow' : null, endArrowhead: type === 'arrow' && chance(random, 0.85) ? pick(random, ['arrow', 'triangle', 'bar', 'dot']) : null }
    if (shapes.length > 1 && chance(random, 0.75)) {
      const [from, to] = [pick(random, shapes), pick(random, shapes)] as { id: string; x: number; y: number; width: number; height: number }[]
      const at = (one: { x: number; y: number; width: number; height: number }) => [one.x + one.width * random(), one.y + one.height * random()] as const
      const [[x, y], [x1, y1]] = [at(from!), at(to!)]
      const bound = random()
      const e = add(type, x, y, x1 - x, y1 - y, {
        points: [[0, 0], ...(chance(random, 0.3) ? [[(x1 - x) / 2, some(60)]] : []), [x1 - x, y1 - y]],
        startBinding: bound < 0.7 ? binding(from!.id) : null,
        endBinding: bound < 0.6 || bound > 0.9 ? binding(to!.id) : null,
        ...heads,
      })
      if (chance(random, 0.4)) text((x + x1) / 2, (y + y1) / 2, e.id as string)
      return e
    }
    const points = Array.from({ length: odd() ? some(3) : some(5) + 2 }, (_, i) => (i === 0 ? [0, 0] : [some(200) - 50, some(200) - 50]))
    if (chance(random, 0.2) && points.length > 2) points.push([0, 0])
    if (odd(0.04)) points.splice(1, points.length, [0, 0])
    if (odd()) points.push(pick(random, [[], [1], [0, 0, 0.5], null, 'x', [1, null], ['1', 2]]) as number[])
    return add(type, place(), place(), 100, 100, { points, ...(type !== 'freedraw' && { startBinding: chance(random, 0.2) ? binding(known()) : null, endBinding: chance(random, 0.2) ? binding(known()) : null, ...heads }) })
  }
  const frames = chance(random, 0.35) ? Array.from({ length: some(3) + 1 }, () => add(pick(random, ['frame', 'frame', 'magicframe']), place(), place(), (some(30) + 5) * 20, (some(20) + 5) * 20, { name: pick(random, [null, 'Checkout', '', said()]) })) : []

  const many = some(wild ? 9 : 7) + 1
  for (let n = 0; n < many; n++) {
    const type = odd(0.05) ? pick(random, ODD_KINDS) : pick(random, KINDS)
    const from = all.length
    switch (type) {
      case 'text':
        text(place(), place(), chance(random, 0.15) ? known() : null)
        break
      case 'arrow':
      case 'line':
      case 'freedraw':
        line(type)
        break
      case 'image':
        add('image', place(), place(), 60, 40, { fileId: pick(random, ['f1', 'f1', 'f2', 'f3', null, 'nofile']), ...(chance(random, 0.3) && { link: pick(random, ['https://example.com', '', '- x', ' two\nlines ']) }) })
        break
      case 'frame':
      case 'magicframe':
        add(type, place(), place(), 300, 200, { name: chance(random, 0.6) ? said() : null })
        break
      case 'embeddable':
      case 'iframe':
        add(type, place(), place(), 200, 120, { link: pick(random, ['https://example.com/x', null, '']) })
        break
      default:
        shape(type)
    }
    const main = all[from]!
    const [x, y, width, height] = [main.x, main.y, main.width, main.height] as [number, number, number, number]
    // A stack: the same again, a step further.
    if (type === 'rectangle' && chance(random, 0.12)) {
      const step = pick(random, [5, 8, 10, -6, 30, 31, 0.5])
      for (let i = 1; i <= some(3) + 1; i++) add('rectangle', x + i * step, y + i * step * (odd() ? -1 : 1), width + (odd() ? 4 : 0), height + (odd() ? 5 : 0))
    }
    // A shape round it, as a boundary is drawn, now and then with another inside.
    if (chance(random, 0.15)) {
      const e = add(pick(random, ['rectangle', 'rectangle', 'ellipse', 'diamond', 'stickynote']), x - 20, y - 30, width + 60, height + 80)
      if (chance(random, 0.5)) text(x - 15, y - 28, chance(random, 0.5) ? (e.id as string) : null)
      if (chance(random, 0.3)) text(x - 15, y - 20, null)
    }
    if (chance(random, 0.1)) add('stickynote', x + width / 2, y - 10, 80, 80)
    // What was made in this round grouped as one, and round it now and then another group.
    if (chance(random, 0.25)) {
      if (chance(random, 0.6)) add(pick(random, ['ellipse', 'rectangle', 'diamond', 'line']), x, y + 20, width, 20, { points: undefined })
      const group = `g${some(4)}`
      for (const e of all.slice(from)) {
        if (odd(0.1)) continue
        e.groupIds = [...(Array.isArray(e.groupIds) ? (e.groupIds as unknown[]) : []), group, ...(chance(random, 0.2) ? [`o${some(2)}`] : []), ...(odd(0.05) ? [pick(random, [group, 1, null])] : [])]
      }
      if (chance(random, 0.2)) text(x + width / 4, y + 10, null)
    }
  }
  for (const e of all) if (frames.length > 0 && chance(random, 0.5)) e.frameId = pick(random, frames).id
  if (odd(0.15)) pick(random, all).frameId = known()
  if (odd(0.05)) all.push({ ...pick(random, all) })
  if (odd(0.05)) pick(random, all).isDeleted = true
  if (odd(0.25)) pick(random, all)[pick(random, FIELDS)] = pick(random, ODD)
  if (odd(0.1)) delete pick(random, all)[pick(random, FIELDS)]
  if (odd(0.02)) all.push(pick(random, [null, 1, [], 'x']) as unknown as Element)
  if (chance(random, 0.1)) all.reverse()
  return all
}

const FILES = { f1: { mimeType: 'image/png', dataURL: PIXEL }, f2: { mimeType: 'text/html', dataURL: 'javascript:alert(1)' }, f3: { dataURL: 1 } }

/** A drawing as Excalidraw writes it: a file, or what it puts on the clipboard. */
export function madeScene(random: Random, wild: boolean): string {
  const elements = madeElements(random, wild)
  const type = chance(random, 0.8) ? 'excalidraw' : 'excalidraw/clipboard'
  const scene = {
    ...(!(wild && chance(random, 0.02)) && { type }),
    ...(chance(random, 0.8) && { version: 2, source: 'https://excalidraw.com' }),
    elements,
    ...(chance(random, 0.8) && { appState: { gridSize: null, viewBackgroundColor: '#ffffff' } }),
    ...(chance(random, 0.8) && { files: wild && chance(random, 0.04) ? pick(random, [null, [], 'x', { f1: null }, { f1: 'x' }]) : FILES }),
  }
  return chance(random, 0.5) ? JSON.stringify(scene) : JSON.stringify(scene, null, 2)
}

const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * A text packed as Excalidraw for Obsidian packs one, for the reader to unpack: our own writer of
 * the format its own reader describes (`lzBase64Text`): codes of a growing width into a dictionary
 * of the strings seen so far, 0 and 1 before a new character of 8 or 16 bits, 2 at the end.
 */
export function packedText(text: string): string {
  const bits: number[] = []
  const put = (value: number, width: number) => {
    for (let at = 0; at < width; at++) bits.push((value >> at) & 1)
  }
  const codes = new Map<string, number>()
  let next = 3
  let width = 2
  let enlargeIn = 2
  const grown = () => {
    if (--enlargeIn === 0) enlargeIn = 1 << width++
  }
  const fresh = new Set<string>()
  const write = (word: string) => {
    if (fresh.delete(word)) {
      const code = word.charCodeAt(0)
      put(code < 256 ? 0 : 1, width)
      put(code, code < 256 ? 8 : 16)
      grown()
    } else put(codes.get(word)!, width)
    grown()
  }
  let word = ''
  for (const char of text.split('')) {
    if (!codes.has(char)) {
      codes.set(char, next++)
      fresh.add(char)
    }
    const longer = word + char
    if (codes.has(longer)) word = longer
    else {
      write(word)
      codes.set(longer, next++)
      word = char
    }
  }
  if (word !== '') write(word)
  put(2, width)
  while (bits.length % 6 !== 0) bits.push(0)
  let packed = ''
  for (let at = 0; at < bits.length; at += 6) packed += SIGNS[bits.slice(at, at + 6).reduce((value, bit) => value * 2 + bit, 0)]
  return packed.padEnd(Math.ceil((packed.length + 1) / 4) * 4, '=')
}

/** A drawing in one of the forms it is given in. */
export function madeExcalidraw(random: Random, wild: boolean): string {
  const scene = madeScene(random, wild)
  const way = random()
  if (way < 0.8) return scene
  const front = pick(random, ['---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n', '---\nexcalidraw-plugin: raw\n---\n'])
  const head = `${front}==⚠  Switch to EXCALIDRAW VIEW ⚠==\n\n# Excalidraw Data\n## Text Elements\nShop ^t1\n\n%%\n## Drawing\n`
  if (way < 0.88) return `${head}\`\`\`json\n${scene}\n\`\`\`\n%%`
  const packed = packedText(scene)
  const lines = packed.match(/.{1,256}/g)!.join('\n\n')
  return `${head}\`\`\`compressed-json${pick(random, ['\n', '\n', ' \n', '\r\n'])}${lines}\n\`\`\`\n%%`
}

/** A drawing's JSON with something of it changed: an element dropped, doubled or moved, a field of another type or place; none for what is no JSON of a drawing. */
export function brokenScene(random: Random, text: string): string | undefined {
  let scene: { elements?: unknown }
  try {
    scene = JSON.parse(text) as { elements?: unknown }
  } catch {
    return undefined
  }
  if (typeof scene !== 'object' || scene === null || !Array.isArray(scene.elements) || scene.elements.length === 0) return undefined
  const all = scene.elements as Element[]
  const at = () => Math.floor(random() * all.length)
  const one = all[at()]
  if (typeof one !== 'object' || one === null) return undefined
  const other = all[at()] ?? one
  const field = pick(random, FIELDS)
  switch (Math.floor(random() * 9)) {
    case 0: all.splice(at(), 1); break
    case 1: all.push(structuredClone(one)); break
    case 2: {
      const [from, to] = [at(), at()]
      ;[all[from], all[to]] = [all[to]!, all[from]!]
      break
    }
    case 3: one[field] = pick(random, ODD); break
    case 4: delete one[field]; break
    case 5: one[field] = other[field]; break
    case 6: one.type = pick(random, [...KINDS, ...ODD_KINDS]); break
    case 7: one[pick(random, ['containerId', 'frameId', 'fileId'])] = other.id; break
    default: Object.assign(one, { x: other.x, y: other.y })
  }
  return JSON.stringify(scene)
}

export { pick, seeded }
