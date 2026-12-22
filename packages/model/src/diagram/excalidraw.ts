import { DiagramFormatError, nearestFillColour, nearestLineColour } from './model'
import type { BoxShape, Diagram, DiagramElement, DiagramFrame, DrawnBox, Relationship } from './model'
import { SVG_TEXT_COLOUR, keptAsDrawnText, svgDrawingProblem } from './svgDrawing'
import { around, boundsOfPoints, drawnColour, drawnRect, headAt, num, pathThrough } from './drawnParts'
import * as turning from './turning'
import { markdownOfPlainText } from './plainText'
import type { Point } from './drawnParts'
import type { SvgDrawing, SvgPaint, SvgPart } from './svgDrawing'
import { ownOf, tableOf } from '../own'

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
// round others) a frame of the view round the same cards. What has no shape of ours comes in as it
// was drawn (J181), a box whose card shows its figures as SVG until it is converted: the figures
// Excalidraw groups as one (a database of ellipses and lines, a stick figure), a free drawing, an
// image, a line or arrow that joins no two shapes. A group that holds more than one text is a part
// of the drawing grouped, not one figure: its shapes are read as any.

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
  /** The groups it is in, the innermost first. */
  groupIds?: string[]
  /** An image's: its file among the drawing's `files`. */
  fileId?: string | null
  strokeWidth?: number
  /** 0 to 100. */
  opacity?: number
  /** A text's. */
  fontSize?: number
  textAlign?: string
  /** How far it is turned clockwise round its middle, in radians. */
  angle?: number
}

/** The files of a drawing (`files`): its images, by their id. */
export type ExcalidrawFiles = Readonly<Record<string, { dataURL?: unknown; mimeType?: unknown } | undefined>>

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
const UNNAMED: Record<string, string> = tableOf({ stickynote: 'Note', rectangle: 'Rectangle', ellipse: 'Ellipse', diamond: 'Diamond', image: 'Image', embeddable: 'Embed', iframe: 'Embed' })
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
  return excalidrawScene(text).elements
}

/** The live elements of a drawing or a copy, and its files; throws with what is wrong in words. */
function excalidrawScene(text: string): { elements: ExcalidrawElement[]; files: ExcalidrawFiles } {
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
  const elements = scene.elements.filter((element): element is ExcalidrawElement => {
    const e = asRecord(element)
    return typeof e.id === 'string' && e.id !== '' && typeof e.type === 'string' && e.isDeleted !== true && [e.x, e.y, e.width, e.height].every(isNumber)
  })
  return { elements, files: asRecord(scene.files) as ExcalidrawFiles }
}

/** The lines of a text, trimmed, without empty ones. */
const linesOf = (text: string | undefined) => writtenOf(text).filter((line) => line !== '')

/** The lines of a text, trimmed, as it is written: a run of empty lines between two that say something is one empty line, a gap between paragraphs. */
const writtenOf = (text: string | undefined) =>
  trimGaps(
    (text ?? '')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line, at, all) => line !== '' || (at > 0 && all[at - 1]!.trim() !== '')),
  )

/** Lines without the empty ones at their start and end. */
function trimGaps(lines: readonly string[]): string[] {
  let from = 0
  let to = lines.length
  while (from < to && lines[from] === '') from++
  while (to > from && lines[to - 1] === '') to--
  return lines.slice(from, to)
}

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

/** Where a text's lines show: its box but for blank lines at its start and end, which take room unseen. */
function inkedRect(rect: Rect, said: string): Rect {
  const lines = said.split('\n')
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first < 0) return rect
  let last = lines.length - 1
  while (lines[last]!.trim() === '') last--
  const line = rect.height / lines.length
  return { x: rect.x, y: rect.y + first * line, width: rect.width, height: (last - first + 1) * line }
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
  /** The looks of shapes and texts Drillgram has no place for: outline colours, dashed outlines, text colours, turns. */
  outline?: number
  dashedOutline?: number
  textColour?: number
  rotated?: number
  /** Arrows bound to a shape that became a frame, kept as drawn: a frame takes no connection. */
  toFrame?: number
}

/** A drawing read for the import: the diagram, and what it left out. */
export interface ExcalidrawRead {
  diagram: Diagram
  left: ExcalidrawLeft
}

/** A drawing as a diagram of boxes, where and as it is drawn; `files`, its images (`files` of the scene). */
export function excalidrawDiagram(given: readonly ExcalidrawElement[], files: ExcalidrawFiles = {}): Diagram {
  return drawingOf(given, files).diagram
}

/** A card of the drawing: a shape, a text on its own, or figures kept as drawn (`drawn`, J181). */
type Card = { id: string; e: ExcalidrawElement; rect: Rect; drawn?: { parts: SvgPart[]; said: string[] } }

/** The text a figure, a line or a drawing is named by where none is: the first of these. */
const DRAWN_NAME: Record<string, string> = tableOf({ freedraw: 'Drawing', image: 'Image', arrow: 'Arrow', line: 'Line' })
/** Whether a line says something: a letter or a digit. */
const SAYS = /[\p{L}\p{N}]/u

/** Where an element's figure lies, turned as it is: a line's or a drawing's by its points, an ellipse's round its outline, another's by its corners; a text's by its box. */
function boundsOf(e: ExcalidrawElement): Rect {
  const points = pointsOf(e)
  if (points.length > 0) return boundsOfPoints(points)
  const r = rectOf(e)
  const angle = turnOf(e)
  if (angle === 0 || e.type === 'text') return r
  const middle = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  if (e.type === 'ellipse') {
    const [a, b] = [r.width / 2, r.height / 2]
    const [w, h] = [Math.hypot(a * turning.cos(angle), b * turning.sin(angle)), Math.hypot(a * turning.sin(angle), b * turning.cos(angle))]
    return { x: middle.x - w, y: middle.y - h, width: 2 * w, height: 2 * h }
  }
  return boundsOfPoints(cornersOf(r).map((p) => turned(p, middle, angle)))
}

/** How far an element is turned round its middle, in radians; 0 for one that is not. */
function turnOf(e: ExcalidrawElement): number {
  if (!isNumber(e.angle)) return 0
  const angle = e.angle % (2 * Math.PI)
  return Math.abs(turning.sin(angle)) < 1e-6 && turning.cos(angle) > 0 ? 0 : angle
}

/** A point turned clockwise (on a plane whose y runs down) round another. */
function turned(p: Point, about: Point, angle: number): Point {
  if (angle === 0) return p
  const [cos, sin] = [turning.cos(angle), turning.sin(angle)]
  const [dx, dy] = [p.x - about.x, p.y - about.y]
  return { x: about.x + dx * cos - dy * sin, y: about.y + dx * sin + dy * cos }
}

/** The corners of a rectangle, clockwise from its top left. */
const cornersOf = (r: Rect): Point[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x + r.width, y: r.y + r.height },
  { x: r.x, y: r.y + r.height },
]

/** The points of a line, an arrow or a free drawing, on the plane, turned as it is round the middle of their box (as Excalidraw turns one); none for another element. */
function pointsOf(e: ExcalidrawElement): Point[] {
  if (!Array.isArray(e.points)) return []
  const points = e.points.flatMap((p) => (Array.isArray(p) && isNumber(p[0]) && isNumber(p[1]) ? [{ x: e.x + p[0], y: e.y + p[1] }] : []))
  const angle = turnOf(e)
  if (angle === 0 || points.length === 0) return points
  const box = boundsOfPoints(points)
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  return points.map((p) => turned(p, middle, angle))
}

/** How a figure is drawn: its outline, its ground where `filled`, dashes and opacity. */
function paintOf(e: ExcalidrawElement, filled: boolean): SvgPaint {
  const stroke = drawnColour(e.strokeColor)
  const fill = filled ? drawnColour(e.backgroundColor) : undefined
  const dash = e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted' ? e.strokeStyle : undefined
  const opacity = isNumber(e.opacity) && e.opacity >= 0 && e.opacity < 100 ? num(e.opacity / 100) : undefined
  return {
    ...(stroke !== undefined && { stroke }),
    ...(isNumber(e.strokeWidth) && e.strokeWidth >= 0 && { strokeWidth: e.strokeWidth }),
    ...(fill !== undefined && { fill }),
    ...(dash !== undefined && { dash }),
    ...(opacity !== undefined && { opacity }),
  }
}

/** The figures of elements as SVG, from `origin`, in the order they are drawn; an image without its own file draws nothing. */
function partsOf(elements: readonly ExcalidrawElement[], origin: { x: number; y: number }, files: ExcalidrawFiles): SvgPart[] {
  const parts: SvgPart[] = []
  for (const e of elements) {
    const r = rectOf(e)
    const [x, y] = [num(r.x - origin.x), num(r.y - origin.y)]
    // Turned round its middle as Excalidraw turns it (a text is drawn upright).
    const angle = turnOf(e)
    const middle = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    const turn = (points: Point[]) => points.map((p) => turned(p, middle, angle))
    switch (e.type) {
      case 'rectangle':
      case 'stickynote':
      case 'embeddable':
      case 'iframe':
        parts.push({ type: 'path', d: pathThrough(turn(cornersOf(r)), origin, true), ...paintOf(e, true) })
        break
      case 'diamond': {
        const sides = [
          { x: middle.x, y: r.y },
          { x: r.x + r.width, y: middle.y },
          { x: middle.x, y: r.y + r.height },
          { x: r.x, y: middle.y },
        ]
        parts.push({ type: 'path', d: pathThrough(turn(sides), origin, true), ...paintOf(e, true) })
        break
      }
      case 'ellipse': {
        const [rx, ry] = [num(r.width / 2), num(r.height / 2)]
        if (angle === 0) {
          parts.push({ type: 'ellipse', cx: num(x + r.width / 2), cy: num(y + r.height / 2), rx, ry, ...paintOf(e, true) })
          break
        }
        // Turned: two arcs from one end of its long axis to the other and back.
        const [from, to] = turn([
          { x: r.x + r.width, y: middle.y },
          { x: r.x, y: middle.y },
        ]).map((p) => `${num(p.x - origin.x)} ${num(p.y - origin.y)}`)
        const arc = `A${rx} ${ry} ${num((angle * 180) / Math.PI)} 1 1`
        parts.push({ type: 'path', d: `M${from} ${arc} ${to} ${arc} ${from} Z`, ...paintOf(e, true) })
        break
      }
      case 'line':
      case 'arrow':
      case 'freedraw': {
        const points = pointsOf(e)
        if (points.length === 0) break
        const first = points[0]!
        const last = points.at(-1)!
        // A line drawn round back to where it starts is a figure, filled where it is.
        const closed = e.type !== 'arrow' && points.length > 2 && first.x === last.x && first.y === last.y
        parts.push({ type: 'path', d: points.length === 1 ? `${pathThrough(points, origin)} l0 0` : pathThrough(points, origin), ...paintOf(e, closed), ...(e.type === 'freedraw' && { stroke: drawnColour(e.strokeColor) ?? SVG_TEXT_COLOUR }) })
        const { dash: _dash, fill: _fill, ...head } = paintOf(e, false)
        const heads = [e.endArrowhead ? headAt(last, points.at(-2) ?? last, origin) : undefined, e.startArrowhead ? headAt(first, points[1] ?? first, origin) : undefined]
        for (const d of heads) if (d !== undefined) parts.push({ type: 'path', d, ...head })
        break
      }
      case 'text': {
        const said = e.originalText ?? e.text ?? ''
        if (said.trim() === '') break
        const colour = drawnColour(e.strokeColor)
        const align = e.textAlign === 'center' || e.textAlign === 'right' ? e.textAlign : 'left'
        const opacity = paintOf(e, false).opacity
        parts.push({ type: 'text', x, y, text: said, size: isNumber(e.fontSize) && e.fontSize > 0 ? e.fontSize : 20, width: num(r.width), align, ...(colour !== undefined && { colour }), ...(opacity !== undefined && { opacity }) })
        break
      }
      case 'image': {
        const href = typeof e.fileId === 'string' ? ownOf(files, e.fileId)?.dataURL : undefined
        const image: SvgPart = { type: 'image', x, y, width: num(r.width), height: num(r.height), href: String(href) }
        if (typeof href === 'string' && svgDrawingProblem({ width: 0, height: 0, parts: [image] }) === undefined) parts.push(image)
        break
      }
    }
  }
  return parts
}

/** The lines of texts as they read, from top to bottom and left to right. */
function readingOrder(texts: readonly { at: { x: number; y: number }; lines: string[] }[]): string[] {
  return [...texts].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x).flatMap((text) => text.lines)
}

/**
 * The figures Excalidraw groups that are one figure, each by its group: the elements in it, with
 * the texts bound to them. A group is one where it holds two figures at least and at most one text
 * that says something; else a part of the drawing was grouped, and its groups within are looked at.
 */
function figuresOf(all: readonly ExcalidrawElement[]): Map<string, ExcalidrawElement[]> {
  const members = new Map<string, ExcalidrawElement[]>()
  for (const e of all) for (const group of Array.isArray(e.groupIds) ? e.groupIds : []) if (typeof group === 'string') members.set(group, [...(members.get(group) ?? []), e])
  const isFigure = new Map<string, boolean>()
  const figure = (group: string) => {
    if (!isFigure.has(group)) {
      const held = members.get(group) ?? []
      const drawn = held.filter((e) => e.type !== 'text' && !FRAMES.has(e.type)).length
      const texts = held.filter((e) => e.type === 'text' && SAYS.test(e.originalText ?? e.text ?? '')).length
      isFigure.set(group, drawn >= 2 && texts <= 1)
    }
    return isFigure.get(group)!
  }
  const figures = new Map<string, ExcalidrawElement[]>()
  const taken = new Set<string>()
  for (const e of all) {
    if (FRAMES.has(e.type) || !Array.isArray(e.groupIds)) continue
    // The outermost group that is one figure.
    const group = [...e.groupIds].reverse().find((one) => typeof one === 'string' && figure(one))
    if (group === undefined) continue
    figures.set(group, [...(figures.get(group) ?? []), e])
    taken.add(e.id)
  }
  // A text bound to a figure is in it, grouped with it or not.
  const groupOf = new Map<string, string>()
  for (const [group, held] of figures) for (const e of held) groupOf.set(e.id, group)
  for (const e of all) {
    if (e.type !== 'text' || taken.has(e.id) || typeof e.containerId !== 'string') continue
    const group = groupOf.get(e.containerId)
    if (group !== undefined) figures.get(group)!.push(e)
  }
  return figures
}

function drawingOf(given: readonly ExcalidrawElement[], files: ExcalidrawFiles = {}): ExcalidrawRead {
  // An id is one element's: the first that has it.
  const byId = new Map<string, ExcalidrawElement>()
  for (const e of given) if (!byId.has(e.id)) byId.set(e.id, e)
  const all = [...byId.values()]
  // Figures grouped as one (J181), each a card kept as drawn: by the id of each element in one, the figure's.
  const figures = figuresOf(all)
  const figureOf = new Map<string, string>()
  for (const [group, held] of figures) for (const e of held) figureOf.set(e.id, `group:${group}`)
  const loose = all.filter((e) => !figureOf.has(e.id))
  // The texts bound to a shape or an arrow are their labels, as they read.
  const labelTexts = new Map<string, { at: { x: number; y: number }; lines: string[] }[]>()
  const label = (id: string, e: ExcalidrawElement, lines: string[]) => labelTexts.set(id, [...(labelTexts.get(id) ?? []), { at: { x: e.x, y: e.y }, lines }])
  // A label's lines keep the gaps between its paragraphs for a description; its name and a
  // line's label read without them.
  const writtenLabelOf = (id: string) => readingOrder(labelTexts.get(id) ?? [])
  const labelOf = (id: string) => writtenLabelOf(id).filter((line) => line !== '')
  for (const e of loose) {
    if (e.type !== 'text' || typeof e.containerId !== 'string' || !byId.has(e.containerId)) continue
    label(e.containerId, e, writtenOf(e.originalText ?? e.text))
  }
  const bound = new Set(loose.flatMap((e) => (LINES.has(e.type) ? [e.startBinding?.elementId, e.endBinding?.elementId] : [])).filter((id) => id !== undefined))
  const withFile = (e: ExcalidrawElement) => e.type === 'image' && partsOf([e], e, files).length > 0
  const found = loose.filter((e) => SHAPES.has(e.type) || (ONLY_CONNECTED.has(e.type) && !withFile(e) && bound.has(e.id))).map((e) => ({ id: e.id, e, rect: rectOf(e) }))
  // A stack of rectangles, as a shadow or a pile of one thing is drawn, is one box of our stacked
  // shape, round them all; one bound to any of them joins it.
  const { stackOf, stacked } = stacksOf(found, (id) => labelTexts.has(id))
  const shapes = found.filter((s) => !stackOf.has(s.id) || stacked.has(s.id)).map((s) => (stacked.has(s.id) ? { ...s, rect: stacked.get(s.id)! } : s))
  // Each figure, free drawing and image of its own a card kept as drawn.
  const figureCards: (Card & { grouped: boolean; texts: ExcalidrawElement[] })[] = [
    ...[...figures].map(([group, held]) => {
      const rect = drawnRect(around(held.map(boundsOf)))
      const id = `group:${group}`
      return { id, e: { id, type: 'figure', ...rect }, rect, grouped: true, texts: held.filter((e) => e.type === 'text'), drawn: { parts: [], said: [] } }
    }),
    ...loose
      .filter((e) => (e.type === 'freedraw' && pointsOf(e).length > 0) || withFile(e))
      .map((e) => {
        const rect = drawnRect(boundsOf(e))
        return { id: e.id, e: { ...e, type: 'figure' }, rect, grouped: false, texts: [], drawn: { parts: [], said: [] as string[] }, kind: e.type }
      }),
  ]
  // A text on its own that lies on figures grouped as one is theirs: its middle in them, in the smallest.
  const figureGrid = new Grid(figureCards.filter((card) => card.grouped))
  const onFigure = new Set<string>()
  for (const e of loose) {
    if (e.type !== 'text' || (typeof e.containerId === 'string' && byId.has(e.containerId)) || linesOf(e.originalText ?? e.text).length === 0) continue
    const r = rectOf(e)
    const middle = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    let best: (typeof figureCards)[number] | undefined
    for (const card of figureGrid.at(middle.x, middle.y)) if (near(card.rect, middle, 0) && (!best || area(card.rect) < area(best.rect))) best = card
    if (!best) continue
    best.texts.push(e)
    onFigure.add(e.id)
  }
  for (const card of figureCards) {
    const held = card.grouped ? [...figures.get(card.id.slice('group:'.length))!, ...card.texts.filter((e) => onFigure.has(e.id))] : [byId.get(card.id)!]
    card.drawn = {
      parts: partsOf(held, card.rect, files),
      said: readingOrder(card.texts.map((e) => ({ at: { x: e.x, y: e.y }, lines: linesOf(e.originalText ?? e.text) }))),
    }
    if (!card.grouped) card.drawn.said = linesOf(byId.get(card.id)!.type === 'image' ? (byId.get(card.id)!.link ?? '') : '')
  }
  // A shape drawn round others is a frame round their cards, as is a frame of Excalidraw.
  // What lies in a shape has its top left corner in it.
  const corners = new Grid(
    [...shapes.filter((s) => s.e.type !== 'stickynote'), ...figureCards].map((s) => ({ ...s, rect: { x: s.rect.x, y: s.rect.y, width: 0, height: 0 }, whole: s.rect })),
  )
  const holders = new Set(
    shapes
      .filter((s) => !ONLY_CONNECTED.has(s.e.type) && s.e.type !== 'stickynote' && corners.over({ x: s.rect.x - 1, y: s.rect.y - 1, width: s.rect.width + 2, height: s.rect.height + 2 }).some((other) => other.id !== s.id && holds(s.rect, other.whole)))
      .map((s) => s.id),
  )
  const shapeGrid = new Grid(shapes, 1)
  // A text on its own that lies in a shape is its label, as it looks: in the smallest shape that
  // holds it. In a shape drawn round others, the first such text names the frame; another is a
  // text of its own in it.
  const freeTexts: Card[] = []
  for (const e of loose) {
    const said = linesOf(e.originalText ?? e.text)
    if (e.type !== 'text' || (typeof e.containerId === 'string' && byId.has(e.containerId)) || said.length === 0 || onFigure.has(e.id)) continue
    const rect = rectOf(e)
    const inked = inkedRect(rect, e.originalText ?? e.text ?? '')
    // Drawn text often runs a little past its box's edge: what is held but for its rim is held.
    const rim = Math.min(24, Math.min(inked.width, inked.height) / 10)
    const shape = smallestHolding(shapeGrid, inked) ?? smallestHolding(shapeGrid, { x: inked.x + rim, y: inked.y + rim, width: inked.width - 2 * rim, height: inked.height - 2 * rim })
    if (shape && !(holders.has(shape.id) && labelTexts.has(shape.id))) label(shape.id, e, writtenOf(e.originalText ?? e.text))
    else freeTexts.push({ id: e.id, e, rect })
  }
  const boxes: Card[] = [...shapes.filter((s) => !holders.has(s.id)), ...freeTexts, ...figureCards]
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

  // The arrows and lines from shape to shape: an end bound to one, or loose on or near one. One
  // bound to a figure grouped as one joins its card.
  const reach = new Grid(boxes, REACH)
  const endAt = (binding: ExcalidrawElement['startBinding'], at: { x: number; y: number }): string | undefined => {
    const said = binding?.elementId
    if (said !== undefined) {
      const card = ids.has(said) ? said : (figureOf.get(said) ?? stackOf.get(said))
      if (card !== undefined && ids.has(card)) return ids.get(card)
      // Bound to a text that is a shape's label: to the shape.
      const text = byId.get(said)
      if (text?.type === 'text' && typeof text.containerId === 'string' && ids.has(text.containerId)) return ids.get(text.containerId)
    }
    let best: Card | undefined
    for (const box of reach.at(at.x, at.y)) if (near(box.rect, at, REACH) && (!best || area(box.rect) < area(best.rect))) best = box
    return best && ids.get(best.id)
  }
  const relationships: Relationship[] = []
  const unjoined: ExcalidrawElement[] = []
  let toFrame = 0
  for (const e of loose) {
    if (!LINES.has(e.type)) continue
    const points = pointsOf(e)
    if (points.length < 2 || points.length !== e.points?.length) {
      unjoined.push(e)
      continue
    }
    let [from, to] = [endAt(e.startBinding, points[0]!), endAt(e.endBinding, points.at(-1)!)]
    if (from === undefined || to === undefined || from === to) {
      // Bound to a frame, which takes no connection: kept as drawn, and said.
      if ([e.startBinding?.elementId, e.endBinding?.elementId].some((id) => id !== undefined && frameIds.has(id))) toFrame++
      unjoined.push(e)
      continue
    }
    // An arrow that points back only goes from its end to its start.
    if (e.startArrowhead && !e.endArrowhead) [from, to] = [to, from]
    const said = labelOf(e.id).join(' ')
    const colour = nearestLineColour(e.strokeColor ?? '')
    const line = e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted' ? e.strokeStyle : undefined
    relationships.push({ from, to, ...(said !== '' && { label: said }), ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) })
  }
  // A line or arrow that joins no two shapes is kept as drawn, with its label; one of no length draws nothing.
  const lineCards: Card[] = unjoined.flatMap((e) => {
    const figure = boundsOf(e)
    if (pointsOf(e).length < 2 || (figure.width === 0 && figure.height === 0)) return []
    const rect = drawnRect(figure)
    const labels = loose.filter((t) => t.type === 'text' && t.containerId === e.id)
    return [{ id: e.id, e: { ...e, type: 'figure' }, rect, drawn: { parts: partsOf([e, ...labels], rect, files), said: labelOf(e.id) } }]
  })
  for (const card of lineCards) ids.set(card.id, idFor(card.id))
  boxes.push(...lineCards)

  const layout: Record<string, DrawnBox> = tableOf({})
  const elements: DiagramElement[] = boxes.map(({ id, e, rect, drawn }) => {
    const written = drawn ? drawn.said : e.type === 'text' ? writtenOf(e.originalText ?? e.text) : writtenLabelOf(id)
    const said = written.filter((line) => line !== '')
    const kind = drawn ? (byId.get(id)?.type ?? 'figure') : e.type
    const fallback = drawn ? (DRAWN_NAME[kind] ?? 'Drawing') : (e.type === 'image' || ONLY_CONNECTED.has(e.type)) && e.link ? e.link : (UNNAMED[e.type] ?? 'Box')
    // The name is the first line that says something; a sign before it (an emoji, a brace) is no
    // part of it, but is kept in the description, before the rest.
    const named = said.findIndex((line) => SAYS.test(line))
    const from = named < 0 ? said : said.slice(named)
    const before = named < 0 ? [] : said.slice(0, named)
    // Figures kept as drawn are named by all their caption says ("File Writer" over two lines).
    const [name = fallback] = drawn && from.length > 0 ? [from.join(' ')] : from
    // What follows the name is its description, with the gaps between its paragraphs; the signs
    // before the name come first.
    const rest = drawn || said.length === 0 ? [] : [...before, ...trimGaps(written.slice(written.indexOf(said[Math.max(named, 0)]!) + 1))]
    // A sticky note shows its text alone, all of it (J69).
    const note = e.type === 'stickynote'
    const shape = drawn ? undefined : e.type === 'text' ? 'text' : stacked.has(id) ? 'processes' : SHAPES.get(e.type)
    const fill = drawn || e.type === 'text' ? undefined : nearestFillColour(e.backgroundColor ?? '')
    const made = ids.get(id)!
    layout[made] = { ...rect }
    return {
      id: made,
      kind: 'box',
      name,
      ...(note ? said.length > 0 && { description: markdownOfPlainText(trimGaps(written).join('\n')), drawnText: true as const } : rest.length > 0 && { description: markdownOfPlainText(rest.join('\n')), drawnText: true as const }),
      ...(shape !== undefined && { shape }),
      ...(fill !== undefined && { fill }),
      ...(drawn && { svg: { width: num(rect.width), height: num(rect.height), parts: drawn.parts } satisfies SvgDrawing }),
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
      if (other.e.type === 'stickynote' || other.e.type === 'text' || other.drawn) continue
      const covered = shared(note.rect, other.rect)
      if (covered > 0 && (!best || covered > best.area)) best = { id: other.id, area: covered }
    }
    if (best) elements[at]!.attachedTo = ids.get(best.id)!
  }

  // Each card and frame in the frame that holds it: the smallest shape drawn round it, else the
  // frame of Excalidraw it says it stands in (a figure grouped as one: the one its first element does).
  const frameGrid = new Grid(frameShapes, 1)
  // A frame of Excalidraw that no element says it stands in holds what lies in it (a drawing whose
  // elements were put in before frames had their own).
  const said = new Set(all.flatMap((e) => (typeof e.frameId === 'string' ? [e.frameId] : [])))
  const unsaidGrid = new Grid(
    excalidrawFrames.filter((frame) => !said.has(frame.id)),
    1,
  )
  const frameOf = (one: Card): string | undefined => {
    const around = smallestHolding(frameGrid, one.rect, one.id)
    if (around) return frameIds.get(around.id)
    const own = one.id.startsWith('group:') ? figures.get(one.id.slice('group:'.length))?.[0]?.frameId : one.e.frameId
    if (typeof own === 'string' && frameIds.has(own) && own !== one.id) return frameIds.get(own)
    const lies = smallestHolding(unsaidGrid, one.rect, one.id)
    return lies && frameIds.get(lies.id)
  }
  // Each box's frame, worked out once.
  const membersOf = new Map<string, string[]>()
  for (const box of boxes) {
    const frame = frameOf(box)
    if (frame !== undefined) membersOf.set(frame, [...(membersOf.get(frame) ?? []), ids.get(box.id)!])
  }
  const frames: DiagramFrame[] = [...excalidrawFrames, ...frameShapes].map((frame) => {
    const id = frameIds.get(frame.id)!
    const said = FRAMES.has(frame.e.type) ? linesOf(frame.e.name ?? '') : labelOf(frame.id)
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

  const count = (wanted: (e: ExcalidrawElement) => boolean) => loose.filter(wanted).length
  const came = new Set(boxes.map((box) => box.id))
  const counts: ExcalidrawLeft = {
    freedraw: count((e) => e.type === 'freedraw' && !came.has(e.id)),
    image: count((e) => e.type === 'image' && !came.has(e.id)),
    embed: count((e) => (e.type === 'embeddable' || e.type === 'iframe') && !came.has(e.id)),
    arrow: count((e) => LINES.has(e.type) && !came.has(e.id)) - relationships.length,
    frame: frames.length - kept.length,
    other: count((e) => !KNOWN.has(e.type)),
  }
  // The looks of a shape or a text Drillgram has no place for: its outline's colour and dashes, how
  // far it is turned, a text's colour. Excalidraw's own black is no colour of its own.
  const coloured = (said: string | undefined) => said !== undefined && !['', '#1e1e1e', '#000000', '#000', 'black', 'transparent'].includes(said.trim().toLowerCase())
  const shown = new Set([...boxes.filter((box) => !box.drawn).map((box) => box.id), ...frameShapes.map((frame) => frame.id)])
  const looked = loose.filter((e) => shown.has(e.id) || (e.type === 'text' && typeof e.containerId === 'string' && shown.has(e.containerId)))
  const outlined = (e: ExcalidrawElement) => SHAPES.has(e.type) && e.type !== 'stickynote'
  const looks: ExcalidrawLeft = {
    outline: looked.filter((e) => outlined(e) && !holders.has(e.id) && coloured(e.strokeColor)).length,
    dashedOutline: looked.filter((e) => outlined(e) && (e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted')).length,
    textColour: looked.filter((e) => e.type === 'text' && coloured(e.strokeColor)).length,
    rotated: looked.filter((e) => isNumber(e.angle) && Math.abs(e.angle % (2 * Math.PI)) > 1e-6).length,
    toFrame,
  }
  const left = Object.fromEntries(Object.entries({ ...counts, ...looks }).filter(([, n]) => n! > 0)) as ExcalidrawLeft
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

/** How far apart the rectangles of a stack lie at most: a shadow's offset, a quarter of their size. */
const STACK_STEP = 30
/** How much the sizes of a stack's rectangles may differ. */
const STACK_SLACK = 4

/**
 * The stacks among shapes: rectangles of one size, each a little down and right (or up and left)
 * of the next, as a shadow or a pile of one thing is drawn. Of each, the one with a text of its
 * own (`labelled`), else the one drawn last, stands for all, round all of them: `stacked` by its
 * id, its rectangle; `stackOf` each of the stack's, the one that stands for it. A pile of two with
 * texts of their own is two things, no stack.
 */
function stacksOf(shapes: readonly Card[], labelled: (id: string) => boolean): { stackOf: Map<string, string>; stacked: Map<string, Rect> } {
  const rectangles = shapes.filter((s) => s.e.type === 'rectangle')
  const grid = new Grid(rectangles, STACK_STEP)
  const up = new Map<string, string>()
  const top = (id: string): string => {
    let at = id
    while (up.has(at)) at = up.get(at)!
    return at
  }
  for (const a of rectangles) {
    for (const b of grid.over(a.rect)) {
      if (b.id === a.id) continue
      const [dx, dy] = [b.rect.x - a.rect.x, b.rect.y - a.rect.y]
      const step = (d: number, size: number) => Math.abs(d) > 0 && Math.abs(d) <= Math.min(STACK_STEP, size / 4)
      if (Math.abs(a.rect.width - b.rect.width) > STACK_SLACK || Math.abs(a.rect.height - b.rect.height) > STACK_SLACK) continue
      if (!step(dx, a.rect.width) || !step(dy, a.rect.height) || Math.sign(dx) !== Math.sign(dy)) continue
      const [ta, tb] = [top(a.id), top(b.id)]
      if (ta !== tb) up.set(ta, tb)
    }
  }
  const piles = new Map<string, Card[]>()
  const below = new Set(up.values())
  for (const r of rectangles) if (up.has(r.id) || below.has(r.id)) piles.set(top(r.id), [...(piles.get(top(r.id)) ?? []), r])
  const stackOf = new Map<string, string>()
  const stacked = new Map<string, Rect>()
  for (const pile of piles.values()) {
    const said = pile.filter((r) => labelled(r.id))
    if (pile.length < 2 || said.length > 1) continue
    const head = said[0] ?? pile.at(-1)!
    for (const r of pile) stackOf.set(r.id, head.id)
    stacked.set(head.id, around(pile.map((r) => r.rect)))
  }
  return { stackOf, stacked }
}

/** Reads a drawing or a copy for the import, with what it leaves out; throws `DiagramFormatError` with what is wrong in words. */
export function readExcalidraw(text: string): ExcalidrawRead {
  const scene = excalidrawScene(text)
  const read = drawingOf(scene.elements, scene.files)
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
    ['outline', 'outline colour', 'outline colours'],
    ['dashedOutline', 'dashed outline', 'dashed outlines'],
    ['textColour', 'text colour', 'text colours'],
    ['rotated', 'rotated shape', 'rotated shapes'],
    ['toFrame', 'arrow to a frame (kept as drawn: a frame takes no connection)', 'arrows to a frame (kept as drawn: a frame takes no connection)'],
  ]
  const out = words.flatMap(([key, one, many]) => (left[key] ? [counted(left[key]!, one, many)] : []))
  // Kept as drawn (J181): marked, to be converted.
  const kept = keptAsDrawnText(diagram.elements.filter((element) => element.svg !== undefined).length)
  return `${came} came in, each where the drawing has it. ${kept}${out.length > 0 ? `Left out: ${listed(out)}.` : 'Nothing was left out.'}`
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
