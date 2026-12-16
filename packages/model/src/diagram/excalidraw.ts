import { DiagramFormatError, nearestFillColour, nearestLineColour } from './model'
import type { BoxShape, Diagram, DiagramElement, DiagramFrame, DrawnBox, Relationship } from './model'

// An Excalidraw drawing, read as boxes as it is drawn: a `.excalidraw` file (JSON, `type:
// "excalidraw"`), what Excalidraw puts on the clipboard when elements are copied (`type:
// "excalidraw/clipboard"`), or a drawing of Excalidraw for Obsidian (`.excalidraw.md`, its
// `## Drawing` part as JSON, or packed with LZ-String as the plugin keeps it by default). The
// format: github.com/excalidraw/excalidraw, `packages/element/src/types.ts` and
// docs.excalidraw.com, "JSON Schema". Checked on Excalidraw's own scene of its banner and the
// plugin's test drawings (2026-12-16). Read only.
//
// What is drawn keeps its look and place: each shape its outline, fill and size where it lies
// (`Diagram.layout`), each arrow its colour and dashes, a frame (Excalidraw's, or a shape drawn
// round others) a frame of the view round the same cards. Free drawing, images and embeds are no
// boxes, as Excalidraw's groups are no frames: they draw nothing.

/** An element of a drawing; only what is read here. */
export interface ExcalidrawElement {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  isDeleted?: boolean
  strokeColor?: string
  backgroundColor?: string
  strokeStyle?: string
  /** The Excalidraw frame it stands in. */
  frameId?: string | null
  /** A text's: what it says (`originalText`, before wrapping, when there is one) and the shape or arrow it is the label of. */
  text?: string
  originalText?: string
  containerId?: string | null
  /** A frame's name. */
  name?: string | null
  /** An arrow's or a line's: its points from (`x`, `y`), and what its ends are bound to. */
  points?: [number, number][]
  startBinding?: { elementId?: string } | null
  endBinding?: { elementId?: string } | null
  startArrowhead?: string | null
  endArrowhead?: string | null
  link?: string | null
}

/** The shapes of a drawing that are boxes, and their outline. */
const SHAPES = new Map<string, BoxShape | undefined>([
  ['rectangle', undefined],
  ['ellipse', 'circle'],
  ['diamond', 'diamond'],
  // Excalidraw's own sticky note (2026): ours, stuck on the shape it lies on.
  ['stickynote', 'stickyNote'],
])
/** What else a drawing may hold, and is read or knowingly left out: anything not here is of a kind not read. */
const KNOWN = new Set(['rectangle', 'ellipse', 'diamond', 'stickynote', 'text', 'arrow', 'line', 'frame', 'magicframe', 'freedraw', 'image', 'embeddable', 'iframe', 'selection'])
/** The name of a shape that says nothing. */
const UNNAMED: Record<string, string> = { stickynote: 'Note', rectangle: 'Rectangle', ellipse: 'Ellipse', diamond: 'Diamond', image: 'Image', embeddable: 'Embed', iframe: 'Embed' }
/** Elements that are boxes only where an arrow is bound to them. */
const ONLY_CONNECTED = new Set(['image', 'embeddable', 'iframe'])
const FRAMES = new Set(['frame', 'magicframe'])
const LINES = new Set(['arrow', 'line'])
/** How near (in the drawing's pixels) an arrow's loose end must come to a shape to reach it. */
const REACH = 16

const NO_DRAWING = 'This is no Excalidraw drawing. Open a .excalidraw file, or copy elements in Excalidraw and paste them here.'

type Rect = { x: number; y: number; width: number; height: number }

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const asRecord = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

/** The JSON of a drawing kept in Markdown by Excalidraw for Obsidian; the text as it is otherwise. */
function unwrapped(text: string): string {
  const packed = /```compressed-json\s*\n([\s\S]*?)```/.exec(text)
  if (packed) {
    const json = lzBase64Text(packed[1]!.replace(/\s/g, ''))
    if (json === undefined) {
      throw new DiagramFormatError('This drawing of Excalidraw for Obsidian cannot be unpacked. Open it in Obsidian and save it again, or export it as a .excalidraw file.')
    }
    return json
  }
  return /```json\s*\n([\s\S]*?)```/.exec(text)?.[1] ?? text
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='

/**
 * A text packed with LZ-String's `compressToBase64` (github.com/pieroxy/lz-string), unpacked;
 * nothing for what is not packed so. Our own reading of its format: six bits a character, most
 * significant first; then codes of a growing width into a dictionary of the strings seen so far,
 * where 0 and 1 bring an 8- or 16-bit character, and 2 ends the text.
 */
export function lzBase64Text(packed: string): string | undefined {
  const values: number[] = []
  for (const char of packed) {
    const value = BASE64.indexOf(char)
    if (value < 0) return undefined
    values.push(value)
  }
  if (values.length === 0) return undefined
  let at = 0
  let bit = 32
  const read = (width: number): number | undefined => {
    let value = 0
    for (let power = 1; power < 1 << width; power <<= 1) {
      if (at >= values.length) return undefined
      if (values[at]! & bit) value |= power
      bit >>= 1
      if (bit === 0) {
        bit = 32
        at++
      }
    }
    return value
  }
  const dictionary: string[] = ['', '', '']
  const first = read(2)
  if (first === undefined || first === 2) return first === 2 ? '' : undefined
  const start = read(first === 0 ? 8 : 16)
  if (start === undefined) return undefined
  let word = String.fromCharCode(start)
  dictionary.push(word)
  const out = [word]
  let width = 3
  let enlargeIn = 4
  for (;;) {
    let code = read(width)
    if (code === undefined) return undefined
    if (code === 2) return out.join('')
    if (code === 0 || code === 1) {
      const char = read(code === 0 ? 8 : 16)
      if (char === undefined) return undefined
      dictionary.push(String.fromCharCode(char))
      code = dictionary.length - 1
      if (--enlargeIn === 0) enlargeIn = 1 << width++
    }
    const entry = code < dictionary.length ? dictionary[code]! : code === dictionary.length ? word + word[0] : undefined
    if (entry === undefined) return undefined
    out.push(entry)
    dictionary.push(word + entry[0])
    word = entry
    if (--enlargeIn === 0) enlargeIn = 1 << width++
  }
}

/** Whether a text is an Excalidraw drawing or elements copied in Excalidraw, by what it says it is. */
export function isExcalidrawText(text: string): boolean {
  const start = text.trimStart()
  if (start.startsWith('{')) return /^\{\s*"type"\s*:\s*"excalidraw(?:\/clipboard)?"/.test(start) || /"type"\s*:\s*"excalidraw(?:\/clipboard)?"/.test(start.slice(0, 2000))
  // Excalidraw for Obsidian: its front matter says so.
  return /^---\s*\n[\s\S]*?excalidraw-plugin\s*:/.test(start)
}

/** The live elements of a drawing or a copy; throws with what is wrong in words. */
export function excalidrawElements(text: string): ExcalidrawElement[] {
  let data: unknown
  try {
    data = JSON.parse(unwrapped(text))
  } catch (error) {
    if (error instanceof DiagramFormatError) throw error
    throw new DiagramFormatError(NO_DRAWING)
  }
  const scene = asRecord(data)
  if (!Array.isArray(scene.elements) || (scene.type !== undefined && scene.type !== 'excalidraw' && scene.type !== 'excalidraw/clipboard')) {
    throw new DiagramFormatError(NO_DRAWING)
  }
  return scene.elements.filter((element): element is ExcalidrawElement => {
    const e = asRecord(element)
    return typeof e.id === 'string' && e.id !== '' && typeof e.type === 'string' && e.isDeleted !== true && [e.x, e.y, e.width, e.height].every(isNumber)
  })
}

/** The lines of a text, trimmed, without empty ones. */
const linesOf = (text: string | undefined) =>
  (text ?? '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')

const rectOf = (e: ExcalidrawElement): Rect => ({
  // A shape drawn from right to left or upwards may say a negative size.
  x: Math.min(e.x, e.x + e.width),
  y: Math.min(e.y, e.y + e.height),
  width: Math.abs(e.width),
  height: Math.abs(e.height),
})
const area = (r: Rect) => r.width * r.height
/** Whether `outer` holds `inner` whole, give or take a pixel, and is larger. */
const holds = (outer: Rect, inner: Rect, by = 1) =>
  outer.x - by <= inner.x &&
  outer.y - by <= inner.y &&
  outer.x + outer.width + by >= inner.x + inner.width &&
  outer.y + outer.height + by >= inner.y + inner.height &&
  area(outer) > area(inner)
const near = (r: Rect, p: { x: number; y: number }, by: number) => p.x >= r.x - by && p.x <= r.x + r.width + by && p.y >= r.y - by && p.y <= r.y + r.height + by

/** The side of a cell of `Grid`, in the drawing's pixels. */
const CELL = 256
/** A rectangle over more cells than this is in every cell's list: a drawing's backdrop, say. */
const MANY_CELLS = 4096

/**
 * Where things lie in a drawing, by cells of the plane: so that what holds or lies near a place is
 * found among those of its cell, not all of the drawing (J180: a drawing of 20,000 elements was
 * read in 7 s by looking at every pair). Each thing is in the list of every cell its rectangle,
 * grown by `by`, covers.
 */
class Grid<T extends { rect: Rect }> {
  private readonly cells = new Map<string, T[]>()
  private readonly everywhere: T[] = []

  constructor(items: readonly T[], by = 0) {
    for (const item of items) {
      const [x0, y0, x1, y1] = [cellOf(item.rect.x - by), cellOf(item.rect.y - by), cellOf(item.rect.x + item.rect.width + by), cellOf(item.rect.y + item.rect.height + by)]
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MANY_CELLS) {
        this.everywhere.push(item)
        continue
      }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.listAt(x, y).push(item)
    }
  }

  private listAt(x: number, y: number): T[] {
    const key = `${x},${y}`
    let list = this.cells.get(key)
    if (!list) this.cells.set(key, (list = []))
    return list
  }

  /** Those whose (grown) rectangle may cover a point. */
  at(x: number, y: number): readonly T[] {
    const here = this.cells.get(`${cellOf(x)},${cellOf(y)}`) ?? []
    return this.everywhere.length === 0 ? here : [...here, ...this.everywhere]
  }

  /** Those whose (grown) rectangle may meet a rectangle, each once. */
  over(rect: Rect): T[] {
    const found = new Set<T>(this.everywhere)
    for (let x = cellOf(rect.x); x <= cellOf(rect.x + rect.width); x++) {
      for (let y = cellOf(rect.y); y <= cellOf(rect.y + rect.height); y++) for (const item of this.cells.get(`${x},${y}`) ?? []) found.add(item)
    }
    return [...found]
  }
}
const cellOf = (at: number) => Math.floor(at / CELL)

/** The smallest of `among` that holds `rect`, but `self`: one that holds it covers its top left corner. */
function smallestHolding<T extends { rect: Rect; id: string }>(among: Grid<T>, rect: Rect, self?: string): T | undefined {
  let best: T | undefined
  for (const one of among.at(rect.x, rect.y)) if (one.id !== self && holds(one.rect, rect) && (!best || area(one.rect) < area(best.rect))) best = one
  return best
}

/** What a drawing held that the import leaves out, by kind: how many of each. */
export interface ExcalidrawLeft {
  freedraw?: number
  image?: number
  embed?: number
  /** Arrows and lines that join no two shapes. */
  arrow?: number
  /** Frames round nothing that comes in. */
  frame?: number
  /** Elements of a kind not read (one Excalidraw added later). */
  other?: number
}

/** A drawing read for the import: the diagram, and what it left out. */
export interface ExcalidrawRead {
  diagram: Diagram
  left: ExcalidrawLeft
}

/** A drawing as a diagram of boxes, where and as it is drawn. */
export function excalidrawDiagram(given: readonly ExcalidrawElement[]): Diagram {
  return drawingOf(given).diagram
}

function drawingOf(given: readonly ExcalidrawElement[]): ExcalidrawRead {
  // An id is one element's: the first that has it.
  const byId = new Map<string, ExcalidrawElement>()
  for (const e of given) if (!byId.has(e.id)) byId.set(e.id, e)
  const all = [...byId.values()]
  // The texts bound to a shape or an arrow are their labels.
  const labels = new Map<string, string[]>()
  for (const e of all) {
    if (e.type !== 'text' || typeof e.containerId !== 'string' || !byId.has(e.containerId)) continue
    labels.set(e.containerId, [...(labels.get(e.containerId) ?? []), ...linesOf(e.originalText ?? e.text)])
  }
  const bound = new Set(all.flatMap((e) => (LINES.has(e.type) ? [e.startBinding?.elementId, e.endBinding?.elementId] : [])).filter((id) => id !== undefined))
  const shapes = all.filter((e) => SHAPES.has(e.type) || (ONLY_CONNECTED.has(e.type) && bound.has(e.id))).map((e) => ({ id: e.id, e, rect: rectOf(e) }))
  // A shape drawn round others is a frame round their cards, as is a frame of Excalidraw.
  // What lies in a shape has its top left corner in it.
  const corners = new Grid(shapes.filter((s) => s.e.type !== 'stickynote').map((s) => ({ ...s, rect: { x: s.rect.x, y: s.rect.y, width: 0, height: 0 }, whole: s.rect })))
  const holders = new Set(
    shapes
      .filter((s) => !ONLY_CONNECTED.has(s.e.type) && s.e.type !== 'stickynote' && corners.over({ x: s.rect.x - 1, y: s.rect.y - 1, width: s.rect.width + 2, height: s.rect.height + 2 }).some((other) => holds(s.rect, other.whole)))
      .map((s) => s.id),
  )
  const shapeGrid = new Grid(shapes, 1)
  // A text on its own that lies in a shape is its label, as it looks: in the smallest shape that
  // holds it. In a shape drawn round others, the first such text names the frame; another is a
  // text of its own in it.
  const freeTexts: { id: string; e: ExcalidrawElement; rect: Rect }[] = []
  for (const e of all) {
    const said = linesOf(e.originalText ?? e.text)
    if (e.type !== 'text' || (typeof e.containerId === 'string' && byId.has(e.containerId)) || said.length === 0) continue
    const rect = rectOf(e)
    const shape = smallestHolding(shapeGrid, rect)
    if (shape && !(holders.has(shape.id) && labels.has(shape.id))) labels.set(shape.id, [...(labels.get(shape.id) ?? []), ...said])
    else freeTexts.push({ id: e.id, e, rect })
  }
  const boxes = [...shapes.filter((s) => !holders.has(s.id)), ...freeTexts]
  const frameShapes = shapes.filter((s) => holders.has(s.id))
  const excalidrawFrames = all.filter((e) => FRAMES.has(e.type)).map((e) => ({ id: e.id, e, rect: rectOf(e) }))

  const taken = new Set<string>()
  const idFor = (id: string) => {
    let made = `x_${id.replace(/[^A-Za-z0-9_]/g, '_')}`
    while (taken.has(made)) made += '_'
    taken.add(made)
    return made
  }
  const ids = new Map(boxes.map((box) => [box.id, idFor(box.id)]))
  const frameIds = new Map([...excalidrawFrames, ...frameShapes].map((frame) => [frame.id, idFor(frame.id)]))

  const layout: Record<string, DrawnBox> = {}
  const elements: DiagramElement[] = boxes.map(({ id, e, rect }) => {
    const said = e.type === 'text' ? linesOf(e.originalText ?? e.text) : (labels.get(id) ?? [])
    const [name = (e.type === 'image' || ONLY_CONNECTED.has(e.type)) && e.link ? e.link : (UNNAMED[e.type] ?? 'Box'), ...rest] = said
    // A sticky note shows its text alone, all of it (J69).
    const note = e.type === 'stickynote'
    const shape = e.type === 'text' ? 'text' : SHAPES.get(e.type)
    const fill = e.type === 'text' ? undefined : nearestFillColour(e.backgroundColor ?? '')
    const made = ids.get(id)!
    layout[made] = { ...rect }
    return {
      id: made,
      kind: 'box',
      name,
      ...(note ? said.length > 0 && { description: said.join('\n') } : rest.length > 0 && { description: rest.join('\n') }),
      ...(shape !== undefined && { shape }),
      ...(fill !== undefined && { fill }),
    }
  })

  // A sticky note lying on a shape is stuck on it: on the one it covers most (J69).
  const shared = (a: Rect, b: Rect) =>
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const boxGrid = new Grid(boxes)
  for (const [at, note] of boxes.entries()) {
    if (note.e.type !== 'stickynote') continue
    let best: { id: string; area: number } | undefined
    for (const other of boxGrid.over(note.rect)) {
      if (other.e.type === 'stickynote' || other.e.type === 'text') continue
      const covered = shared(note.rect, other.rect)
      if (covered > 0 && (!best || covered > best.area)) best = { id: other.id, area: covered }
    }
    if (best) elements[at]!.attachedTo = ids.get(best.id)!
  }

  // Each card and frame in the frame that holds it: the smallest shape drawn round it, else the
  // frame of Excalidraw it says it stands in.
  const frameGrid = new Grid(frameShapes, 1)
  const frameOf = (one: { id: string; e: ExcalidrawElement; rect: Rect }): string | undefined => {
    const around = smallestHolding(frameGrid, one.rect, one.id)
    if (around) return frameIds.get(around.id)
    const own = one.e.frameId
    return typeof own === 'string' && frameIds.has(own) && own !== one.id ? frameIds.get(own) : undefined
  }
  // Each box's frame, worked out once.
  const membersOf = new Map<string, string[]>()
  for (const box of boxes) {
    const frame = frameOf(box)
    if (frame !== undefined) membersOf.set(frame, [...(membersOf.get(frame) ?? []), ids.get(box.id)!])
  }
  const frames: DiagramFrame[] = [...excalidrawFrames, ...frameShapes].map((frame) => {
    const id = frameIds.get(frame.id)!
    const said = FRAMES.has(frame.e.type) ? linesOf(frame.e.name ?? '') : (labels.get(frame.id) ?? [])
    const parent = FRAMES.has(frame.e.type) ? undefined : frameOf(frame)
    layout[id] = { ...frame.rect }
    const colour = frameColour(frame.e)
    return {
      id,
      name: said.join(' ') || (FRAMES.has(frame.e.type) ? 'Frame' : 'Group'),
      ...(parent !== undefined && { parent }),
      ...(colour !== undefined && { colour }),
      members: membersOf.get(id) ?? [],
    }
  })
  // A frame holds a card or another frame: one with neither draws nothing round anything.
  const inner = new Map<string, DiagramFrame[]>()
  for (const frame of frames) if (frame.parent !== undefined) inner.set(frame.parent, [...(inner.get(frame.parent) ?? []), frame])
  const usedOnes = new Map<string, boolean>()
  const used = (frame: DiagramFrame): boolean => {
    if (!usedOnes.has(frame.id)) usedOnes.set(frame.id, frame.members.length > 0 || (inner.get(frame.id) ?? []).some(used))
    return usedOnes.get(frame.id)!
  }
  const kept = frames.filter(used)

  // The arrows and lines from shape to shape: an end bound to one, or loose on or near one.
  const reach = new Grid(boxes, REACH)
  const endAt = (binding: ExcalidrawElement['startBinding'], at: { x: number; y: number }): string | undefined => {
    const said = binding?.elementId
    if (said !== undefined) {
      if (ids.has(said)) return ids.get(said)
      // Bound to a text that is a shape's label: to the shape.
      const text = byId.get(said)
      if (text?.type === 'text' && typeof text.containerId === 'string' && ids.has(text.containerId)) return ids.get(text.containerId)
    }
    let best: (typeof boxes)[number] | undefined
    for (const box of reach.at(at.x, at.y)) if (near(box.rect, at, REACH) && (!best || area(box.rect) < area(best.rect))) best = box
    return best && ids.get(best.id)
  }
  const relationships: Relationship[] = all.flatMap((e) => {
    if (!LINES.has(e.type) || !Array.isArray(e.points) || e.points.length < 2) return []
    const point = (p: [number, number] | undefined) => (Array.isArray(p) && isNumber(p[0]) && isNumber(p[1]) ? { x: e.x + p[0], y: e.y + p[1] } : undefined)
    const [first, last] = [point(e.points[0]), point(e.points.at(-1))]
    if (!first || !last) return []
    let [from, to] = [endAt(e.startBinding, first), endAt(e.endBinding, last)]
    if (from === undefined || to === undefined || from === to) return []
    // An arrow that points back only goes from its end to its start.
    if (e.startArrowhead && !e.endArrowhead) [from, to] = [to, from]
    const label = (labels.get(e.id) ?? []).join(' ')
    const colour = nearestLineColour(e.strokeColor ?? '')
    const line = e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted' ? e.strokeStyle : undefined
    return [{ from, to, ...(label !== '' && { label }), ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) }]
  })
  const count = (wanted: (e: ExcalidrawElement) => boolean) => all.filter(wanted).length
  const came = new Set(boxes.map((box) => box.id))
  const counts: ExcalidrawLeft = {
    freedraw: count((e) => e.type === 'freedraw'),
    image: count((e) => e.type === 'image' && !came.has(e.id)),
    embed: count((e) => (e.type === 'embeddable' || e.type === 'iframe') && !came.has(e.id)),
    arrow: count((e) => LINES.has(e.type)) - relationships.length,
    frame: frames.length - kept.length,
    other: count((e) => !KNOWN.has(e.type)),
  }
  const left = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0)) as ExcalidrawLeft
  return {
    diagram: {
      level: 'context',
      elements,
      relationships,
      ...(kept.length > 0 && { frames: kept }),
      layout: { boxes: layout, lines: [] },
    },
    left,
  }
}

/** Reads a drawing or a copy for the import, with what it leaves out; throws `DiagramFormatError` with what is wrong in words. */
export function readExcalidraw(text: string): ExcalidrawRead {
  const read = drawingOf(excalidrawElements(text))
  if (read.diagram.elements.length === 0) {
    throw new DiagramFormatError('This drawing has nothing Drillgram takes: rectangles, ellipses, diamonds, sticky notes, texts and the arrows between them.')
  }
  return read
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const listed = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/** What an import of a drawing brought and what it left out, in words. */
export function excalidrawReportText(read: ExcalidrawRead): string {
  const { diagram, left } = read
  const came = listed([
    counted(diagram.elements.length, 'box', 'boxes'),
    ...(diagram.relationships.length > 0 ? [counted(diagram.relationships.length, 'connection', 'connections')] : []),
    ...((diagram.frames?.length ?? 0) > 0 ? [counted(diagram.frames!.length, 'frame', 'frames')] : []),
  ])
  const words: [keyof ExcalidrawLeft, string, string][] = [
    ['freedraw', 'free drawing', 'free drawings'],
    ['image', 'image', 'images'],
    ['embed', 'embed', 'embeds'],
    ['arrow', 'arrow or line that joins no two shapes', 'arrows or lines that join no two shapes'],
    ['frame', 'empty frame', 'empty frames'],
    ['other', 'element of a kind Drillgram does not read', 'elements of a kind Drillgram does not read'],
  ]
  const out = words.flatMap(([key, one, many]) => (left[key] ? [counted(left[key]!, one, many)] : []))
  return `${came} came in, each where the drawing has it. ${out.length > 0 ? `Left out: ${listed(out)}.` : 'Nothing was left out.'}`
}

/** The colour of a frame drawn round cards: its outline's, else its fill's, where either is one. */
function frameColour(e: ExcalidrawElement) {
  if (e.type === 'frame' || e.type === 'magicframe') return undefined
  return nearestLineColour(e.strokeColor ?? '') ?? nearestLineColour(e.backgroundColor ?? '')
}

/** Reads a drawing or a copy as a diagram; throws `DiagramFormatError` with what is wrong in words. */
function parse(text: string): Diagram {
  return readExcalidraw(text).diagram
}

/** Excalidraw, read only: no writer. */
export const excalidrawFormat = { id: 'excalidraw', name: 'Excalidraw', parse }
