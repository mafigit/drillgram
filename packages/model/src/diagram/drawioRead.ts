import { DiagramFormatError, nearestFillColour, nearestLineColour } from './model'
import type { BoxShape, ColumnKey, Diagram, DiagramElement, DiagramFrame, DrawnBox, ElementKind, FillColour, Relationship, TableColumn } from './model'
import { isOperationText, parseAttribute, parseOperation } from '../uml/members'
import { isClassifier, tidyUmlElement } from '../uml/model'
import type { UmlAttribute, UmlElement, UmlMetaclass, UmlOperation } from '../uml/model'
import { parseXml } from '../uml/xmiDom'
import type { XmiElement } from '../uml/xmiDom'
import { inflateRaw } from './inflate'
import { HTML_ENTITIES } from './htmlEntities'
import { svgDrawingProblem } from './svgDrawing'
import type { SvgDrawing, SvgPaint, SvgPart } from './svgDrawing'
import { boundsOfPoints, drawnColour, drawnRect, headAt, leastRect, num, pathRound, pathThrough } from './drawnParts'
import type { Point, Rect } from './drawnParts'
import type { DrawioLeft, DrawioRead } from './drawio'
import { markdownOfPlainText } from './plainText'
import { ownOf, tableOf } from '../own'

// A draw.io diagram (J182), read as boxes where and as it is drawn. The format is mxGraph's model
// in XML (github.com/jgraph/drawio, jgraph.github.io/mxgraph, "mxCodec"): a file `<mxfile>` holds
// pages `<diagram>`, each an `<mxGraphModel>` written out or packed (raw DEFLATE, then base64, of
// the model's XML escaped as a URI component); the model's `<root>` holds cells `<mxCell>`, each a
// vertex or an edge with a style (`key=value;` and named styles), a parent and its geometry, a
// vertex's from its parent's corner. A cell with more of its own is wrapped in `<object>` or
// `<UserObject>`, which then gives its id and its `label`.
//
// What we have a shape for is ours: its outline, fill and size where it lies. A container
// (`swimlane`, `container=1`) is a frame round what it holds; a group draws nothing. What we have no
// shape for comes in as drawn (J181): a stencil of a library (AWS, Azure, Cisco, ...) its outline in
// its colours with its label, an image its picture where the file holds it, an edge that joins no
// two shapes its line. Only the first page that has something is read; the others are named as left out.

const NO_DIAGRAM = 'This is no draw.io diagram. Open a .drawio file, or copy shapes in draw.io and paste them here.'
const UNPACK = 'This packed draw.io page cannot be unpacked. Open it in draw.io and save it again, or turn "Compressed" off in its File > Properties.'
const NOTHING = 'This draw.io page has nothing Drillgram takes: shapes, texts, images and the edges between them.'

/** The shapes of draw.io we have: by its `shape=` or its named style, ours; `null` a plain box. */
const SHAPES = new Map<string, BoxShape | null>([
  ['rect', null],
  ['rectangle', null],
  ['label', null],
  ['process', 'subroutine'],
  ['ellipse', 'circle'],
  ['doubleEllipse', 'doubleCircle'],
  ['rhombus', 'diamond'],
  ['triangle', 'triangle'],
  ['hexagon', 'hexagon'],
  ['cylinder', 'cylinder'],
  ['cylinder2', 'cylinder'],
  ['cylinder3', 'cylinder'],
  ['datastore', 'dataStore'],
  ['cloud', 'cloud'],
  ['document', 'document'],
  ['parallelogram', 'parallelogram'],
  ['trapezoid', 'trapezoid'],
  ['step', 'step'],
  ['card', 'card'],
  ['callout', 'callout'],
  ['note', 'page'],
  ['folder', 'folder'],
  ['tape', 'paperTape'],
  ['internalStorage', 'internalStorage'],
  ['cube', 'cube'],
  ['cross', 'cross'],
  ['singleArrow', 'arrowRight'],
  ['doubleArrow', 'arrowBoth'],
  ['manualInput', 'manualInput'],
  ['delay', 'delay'],
  ['display', 'display'],
  ['dataStorage', 'storedData'],
  ['offPageConnector', 'offPage'],
  ['loopLimit', 'loopLimit'],
  ['sumEllipse', 'circleCross'],
  ['orEllipse', 'circlePlus'],
  ['star', 'star'],
  ['text', 'text'],
  ['mxgraph.flowchart.process', null],
  ['mxgraph.flowchart.decision', 'diamond'],
  ['mxgraph.flowchart.database', 'cylinder'],
  ['mxgraph.flowchart.document', 'document'],
  ['mxgraph.flowchart.multi-document', 'documents'],
  ['mxgraph.flowchart.terminator', 'stadium'],
  ['mxgraph.flowchart.start_1', 'circle'],
  ['mxgraph.flowchart.start_2', 'circle'],
  ['mxgraph.flowchart.on-page_reference', 'circle'],
  ['mxgraph.flowchart.off-page_reference', 'offPage'],
  ['mxgraph.flowchart.predefined_process', 'subroutine'],
  ['mxgraph.flowchart.manual_input', 'manualInput'],
  ['mxgraph.flowchart.delay', 'delay'],
  ['mxgraph.flowchart.display', 'display'],
  ['mxgraph.flowchart.data', 'parallelogram'],
  ['mxgraph.flowchart.preparation', 'hexagon'],
  ['mxgraph.flowchart.stored_data', 'storedData'],
  ['mxgraph.flowchart.sequential_data', 'magneticTape'],
  ['mxgraph.flowchart.paper_tape', 'paperTape'],
  ['mxgraph.flowchart.merge_or_storage', 'flippedTriangle'],
  ['mxgraph.flowchart.extract_or_measurement', 'triangle'],
  ['mxgraph.flowchart.loop_limit', 'loopLimit'],
  ['mxgraph.flowchart.internal_storage', 'internalStorage'],
  ['mxgraph.flowchart.card', 'card'],
  ['mxgraph.flowchart.or', 'circlePlus'],
  ['mxgraph.flowchart.summing_function', 'circleCross'],
  ['mxgraph.flowchart.collate', 'hourglass'],
  ['mxgraph.flowchart.annotation_1', 'bracket'],
])
/**
 * The fills of draw.io's own palette (its "Style" panel's first row), ours: pale enough that a
 * green and a purple read as grey by their hue alone.
 */
const PALETTE = new Map<string, FillColour>([
  ['#dae8fc', 'blue'],
  ['#d5e8d4', 'green'],
  ['#ffe6cc', 'orange'],
  ['#fff2cc', 'yellow'],
  ['#f8cecc', 'red'],
  ['#e1d5e7', 'purple'],
  ['#f5f5f5', 'grey'],
])
const fillOf = (said: string | undefined) => (said === undefined ? undefined : (PALETTE.get(said.toLowerCase()) ?? nearestFillColour(said)))

/** The shapes of draw.io that are a person: C4's person, not a box. */
const PEOPLE = new Set(['umlActor', 'actor', 'mxgraph.c4.person', 'mxgraph.c4.person2'])
/** The names of a shape where its text says nothing. */
const UNNAMED: Partial<Record<string, string>> = tableOf({ image: 'Image', person: 'Person', stencil: 'Drawing' })

type Style = { named: Set<string>; values: Map<string, string> }

/** A style of draw.io: its named styles and `key=value` pairs, in the order they are written. */
function styleOf(text: string): Style {
  const style: Style = { named: new Set(), values: new Map() }
  for (const item of text.split(';')) {
    const at = item.indexOf('=')
    if (at < 0) {
      if (item.trim() !== '') style.named.add(item.trim())
    } else style.values.set(item.slice(0, at).trim(), item.slice(at + 1).trim())
  }
  return style
}

/** A cell of the model, as read; a wrapper's id and label are its own. */
interface Cell {
  id: string
  value: string
  style: Style
  vertex: boolean
  edge: boolean
  parent?: string
  source?: string
  target?: string
  hidden: boolean
  geometry?: XmiElement
  /** A wrapper's data (`<object room="B12">`): what its placeholders and those of the cells in it are filled from. */
  data?: Readonly<Record<string, string>>
  /** Whether its label's placeholders (`%room%`) are filled in (`placeholders="1"`). */
  placeholders: boolean
}

const numberOf = (value: string | undefined) => {
  const n = value === undefined ? NaN : Number(value)
  return Number.isFinite(n) ? n : 0
}
const pointOf = (element: XmiElement): Point => ({ x: numberOf(element.attributes.x), y: numberOf(element.attributes.y) })

/** A label as plain text: an HTML label (`html=1`) without its tags, its breaks and blocks new lines, its named characters decoded. */
function plainText(value: string, html: boolean): string {
  if (!html) return value
  return value
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:div|p|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|blockquote|pre|hr|section|article|header|footer)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:td|th)\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, name: string) => {
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : name.startsWith('#') ? parseInt(name.slice(1), 10) : undefined
      if (code !== undefined) return code <= 0x10ffff ? String.fromCodePoint(code) : whole
      return HTML_ENTITIES.get(name) ?? whole
    })
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')

/** The model of a page: written out, or packed as draw.io packs it. */
function modelOfPage(page: XmiElement): XmiElement | undefined {
  const written = page.children.find((child) => child.local === 'mxGraphModel')
  if (written) return written
  const packed = page.text.replace(/\s+/g, '')
  if (packed === '') return undefined
  let xml: string
  try {
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0))
    xml = decodeURIComponent(new TextDecoder().decode(inflateRaw(bytes)))
  } catch {
    throw new DiagramFormatError(UNPACK)
  }
  let model: XmiElement
  try {
    model = parseXml(xml)
  } catch {
    throw new DiagramFormatError(UNPACK)
  }
  if (model.local !== 'mxGraphModel') throw new DiagramFormatError(UNPACK)
  return model
}

/** The pages of a file by their names, each read only when asked for; a model given alone, its one page. */
function pagesOf(text: string): { name: string; model: () => XmiElement | undefined }[] {
  let root: XmiElement
  try {
    root = parseXml(text.trim())
  } catch {
    throw new DiagramFormatError(NO_DIAGRAM)
  }
  if (root.local === 'mxGraphModel') return [{ name: '', model: () => root }]
  // A picture of draw.io (`.drawio.svg`) holds its file in its `content`.
  if (root.local === 'svg' && root.attributes.content !== undefined && /^\s*<mxfile[\s>/]/.test(root.attributes.content)) return pagesOf(root.attributes.content)
  if (root.local !== 'mxfile') throw new DiagramFormatError(NO_DIAGRAM)
  const pages = root.children.filter((child) => child.local === 'diagram')
  if (pages.length === 0) throw new DiagramFormatError(NO_DIAGRAM)
  return pages.map((page, at) => ({ name: page.attributes.name || `Page-${at + 1}`, model: () => modelOfPage(page) }))
}

/** The cells of a model, in the order written; an id is the first cell's that has it. */
function cellsOf(model: XmiElement | undefined): Cell[] {
  const root = model?.children.find((child) => child.local === 'root')
  const cells: Cell[] = []
  const seen = new Set<string>()
  for (const child of root?.children ?? []) {
    const wrapped = child.local === 'object' || child.local === 'UserObject'
    const cell = wrapped ? child.children.find((inner) => inner.local === 'mxCell') : child.local === 'mxCell' ? child : undefined
    if (!cell) continue
    const id = (wrapped ? child.attributes.id : cell.attributes.id) ?? ''
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    const a = cell.attributes
    cells.push({
      id,
      value: (wrapped ? child.attributes.label : a.value) ?? '',
      style: styleOf(a.style ?? ''),
      vertex: a.vertex === '1',
      edge: a.edge === '1' && a.vertex !== '1',
      ...(a.parent !== undefined && { parent: a.parent }),
      ...(a.source !== undefined && { source: a.source }),
      ...(a.target !== undefined && { target: a.target }),
      hidden: a.visible === '0',
      geometry: cell.children.find((inner) => inner.local === 'mxGeometry'),
      ...(wrapped && { data: child.attributes }),
      placeholders: wrapped && child.attributes.placeholders === '1',
    })
  }
  return cells
}

/** Each cell's parent, as a tree: a parent that is not there, or one that would close a ring, is none. */
function parentsOf(byId: ReadonlyMap<string, Cell>): Map<string, Cell> {
  const parent = new Map<string, Cell>()
  const done = new Set<string>()
  for (const start of byId.values()) {
    const path: Cell[] = []
    const onPath = new Set<string>()
    let at: Cell | undefined = start
    while (at && !done.has(at.id)) {
      path.push(at)
      onPath.add(at.id)
      const up: Cell | undefined = at.parent !== undefined ? byId.get(at.parent) : undefined
      if (!up || onPath.has(up.id)) break
      parent.set(at.id, up)
      at = up
    }
    for (const cell of path) done.add(cell.id)
  }
  return parent
}

/** How a card is drawn, where it is kept as drawn: its outline and its ground. */
function paintOf(style: Style, filled: boolean): SvgPaint {
  const stroke = style.values.get('strokeColor')
  const fill = style.values.get('fillColor')
  const width = Number(style.values.get('strokeWidth'))
  const opacity = Number(style.values.get('opacity'))
  const said = {
    stroke: stroke === 'none' ? undefined : stroke === undefined ? 'currentColor' : drawnColour(stroke),
    fill: filled && fill !== 'none' ? drawnColour(fill) : undefined,
  }
  return {
    ...(said.stroke !== undefined && { stroke: said.stroke }),
    ...(Number.isFinite(width) && width >= 0 && style.values.has('strokeWidth') && { strokeWidth: width }),
    ...(said.fill !== undefined && { fill: said.fill }),
    ...(dashOf(style) !== undefined && { dash: dashOf(style)! }),
    ...(Number.isFinite(opacity) && opacity >= 0 && opacity < 100 && style.values.has('opacity') && { opacity: num(opacity / 100) }),
  }
}

/** A label as a text of a card kept as drawn: under it where draw.io puts it so, else in its middle. */
function labelPart(lines: string[], style: Style, rect: Rect, under: boolean): SvgPart[] {
  if (lines.length === 0) return []
  const size = Math.max(1, numberOf(style.values.get('fontSize')) || 12)
  const colour = drawnColour(style.values.get('fontColor'))
  const height = size * (1 + (lines.length - 1) * 1.25)
  const width = Math.max(rect.width, 80)
  return [
    {
      type: 'text',
      x: num((rect.width - width) / 2),
      y: num(under ? rect.height + 4 : (rect.height - height) / 2),
      text: lines.join('\n'),
      size,
      width: num(width),
      align: 'center',
      ...(colour !== undefined && { colour }),
    },
  ]
}

/** An image of a style as a data address of its own: draw.io writes one without `;base64`, its `;` the style's. */
function imageOf(style: Style): string | undefined {
  const said = style.values.get('image')
  if (said === undefined) return undefined
  const data = /^data:image\/(png|jpeg|gif|webp|svg\+xml),(.*)$/.exec(said)
  const href = data ? `data:image/${data[1]};base64,${data[2]}` : said
  const part: SvgPart = { type: 'image', x: 0, y: 0, width: 1, height: 1, href }
  return svgDrawingProblem({ width: 1, height: 1, parts: [part] }) === undefined ? href : undefined
}

/** What a vertex is: a frame round others, a group of them, a box of ours, one kept as drawn, or a label of an edge. */
type What =
  | { as: 'frame' }
  | { as: 'stack'; rows: Cell[] }
  | { as: 'row' }
  | { as: 'group' }
  | { as: 'label' }
  | { as: 'box'; kind: ElementKind; shape?: BoxShape }
  | { as: 'drawn'; was: 'image' | 'stencil'; image?: string; round: boolean }
  | { as: 'nothing' }

/** Whether a vertex is a container (`swimlane`, `container=1`): a frame round what it holds, a box where it holds nothing. */
function isContainer(cell: Cell, holds: boolean): boolean {
  const { named, values } = cell.style
  if (named.has('group') || (holds && cell.value === '' && named.size === 0 && values.size === 0)) return false
  return values.get('shape') === 'swimlane' || named.has('swimlane') || values.get('container') === '1'
}

function whatIs(cell: Cell, parent: Cell | undefined, holds: boolean, lines: string[], frame: boolean): What {
  const { named, values } = cell.style
  if (parent?.edge) return { as: 'label' }
  const shape = values.get('shape') ?? [...named].find((name) => SHAPES.has(name) || PEOPLE.has(name) || name === 'image' || name === 'swimlane')
  if (named.has('group') || (holds && cell.value === '' && named.size === 0 && values.size === 0)) return { as: 'group' }
  if (frame) return { as: 'frame' }
  // A lane that holds nothing: a box as large.
  if (shape === 'swimlane' || named.has('swimlane')) return { as: 'box', kind: 'box' }
  if (shape === 'image' || (named.has('image') && values.has('image'))) return { as: 'drawn', was: 'image', ...(imageOf(cell.style) !== undefined && { image: imageOf(cell.style)! }), round: false }
  if (shape !== undefined && PEOPLE.has(shape)) return { as: 'box', kind: 'person' }
  if (shape === 'text' || named.has('text') || named.has('edgeLabel')) return lines.length > 0 ? { as: 'box', kind: 'box', shape: 'text' } : { as: 'nothing' }
  if (shape === undefined || SHAPES.has(shape)) {
    const ours = shape === undefined ? null : SHAPES.get(shape)!
    return { as: 'box', kind: 'box', ...(ours !== null && { shape: ours }) }
  }
  return { as: 'drawn', was: 'stencil', round: values.get('perimeter') === 'ellipsePerimeter' }
}

/** Whether `outer` holds `inner` whole, give or take a pixel, and is larger. */
const holdsRect = (outer: Rect, inner: Rect) =>
  outer.x - 1 <= inner.x &&
  outer.y - 1 <= inner.y &&
  outer.x + outer.width + 1 >= inner.x + inner.width &&
  outer.y + outer.height + 1 >= inner.y + inner.height &&
  outer.width * outer.height > inner.width * inner.height

/** A key of a column as an ER table of draw.io marks it in a cell of its own: `PK`, `FK`, `PK,FK`. */
const KEY_MARK = /^(?:PK|FK|UK|PK\s*,\s*FK|FK\s*,\s*PK)$/i
const KEYS: Record<string, ColumnKey> = tableOf({ PK: 'primary', FK: 'foreign', UK: 'unique' })
/** A classifier as the keyword over its name says: «interface». */
const STEREOTYPE_METACLASS: Record<string, UmlMetaclass> = tableOf({ interface: 'Interface', enumeration: 'Enumeration', enum: 'Enumeration', datatype: 'DataType' })

/** The texts of a row of a stack: its cells', left to right, joined; its own lines where it has no cells. */
function rowLines(row: Cell, cellsOfRow: readonly Cell[], lines: (cell: Cell) => string[]): string[][] {
  if (cellsOfRow.length === 0) return lines(row).map((line) => [line])
  const sorted = [...cellsOfRow].sort((a, b) => numberOf(a.geometry?.attributes.x) - numberOf(b.geometry?.attributes.x))
  return [sorted.map((cell) => lines(cell).join(' '))]
}

/** A row of an ER table as a column: its key where a cell marks one, its name, then its type. */
function columnOf(texts: readonly string[]): TableColumn | undefined {
  const keyed = texts.find((text) => KEY_MARK.test(text.trim()))
  let rest = texts.filter((text) => text !== keyed && text.trim() !== '')
  if (rest.length === 1) {
    // One text for both: `id: int`, `id int`.
    const split = /^(\S+?)\s*(?::\s*|\s+)(.+)$/.exec(rest[0]!.trim())
    if (split) rest = [split[1]!, split[2]!]
  }
  const [name, ...type] = rest
  if (name === undefined) return undefined
  const marks = keyed === undefined ? [] : keyed.toUpperCase().split(',').map((mark) => KEYS[mark.trim()])
  const key = (['primary', 'foreign', 'unique'] as const).find((one) => marks.includes(one))
  return { name: name.trim(), ...(type.length > 0 && { type: type.join(' ').trim() }), ...(key !== undefined && { key }) }
}

/** A stack of rows as a box of ours: a UML class (its rows members), an ER table (its rows columns), else its rows a description. */
function stackElement(lines: string[], style: Style, rows: string[][]): Omit<DiagramElement, 'id'> {
  const stereotypes: string[] = []
  const named: string[] = []
  for (const line of lines) {
    const keyword = /^(?:«|<<)\s*(.+?)\s*(?:»|>>)$/.exec(line)
    if (keyword && named.length === 0) stereotypes.push(keyword[1]!)
    else named.push(line)
  }
  const name = named[0] ?? 'Box'
  const fill = fillOf(style.values.get('fillColor'))
  const box = { kind: 'box' as const, name, ...(fill !== undefined && { fill }) }
  const said = rows.map((row) => row.filter((text) => text !== '').join(' ')).filter((text) => text !== '')
  const table = style.values.get('shape') === 'table' || style.values.get('childLayout') === 'tableLayout' || rows.some((row) => row.some((text) => KEY_MARK.test(text.trim())))
  if (table) {
    const columns = rows.flatMap((row) => columnOf(row) ?? [])
    return { ...box, shape: 'table', ...(columns.length > 0 && { columns }) }
  }
  const metaclass = stereotypes.map((one) => STEREOTYPE_METACLASS[one.toLowerCase()]).find((one) => one !== undefined) ?? 'Class'
  const attributes: UmlAttribute[] = []
  const operations: UmlOperation[] = []
  const literals: string[] = []
  const members = said.every((text) => {
    if (isOperationText(text)) {
      const operation = parseOperation(text)
      if (operation) operations.push(operation)
      return operation !== undefined
    }
    if (metaclass === 'Enumeration' && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(text)) return literals.push(text) > 0
    const attribute = parseAttribute(text)
    if (attribute) attributes.push(attribute)
    return attribute !== undefined
  })
  if (!members || (said.length === 0 && stereotypes.length === 0)) return { ...box, ...(said.length > 0 && { description: said.join('\n') }) }
  const fontStyle = numberOf(style.values.get('fontStyle'))
  const uml: UmlElement | undefined = tidyUmlElement({
    metaclass,
    ...((fontStyle & 2) !== 0 && { isAbstract: true }),
    stereotypes: stereotypes.filter((one) => STEREOTYPE_METACLASS[one.toLowerCase()] === undefined),
    attributes,
    operations,
    literals,
  })
  return { ...box, ...(uml !== undefined && { uml }) }
}

/** Reads a file of draw.io or a model copied from it for the import, with what it leaves out; throws `DiagramFormatError` with what is wrong in words. */
export function readDrawio(text: string): DrawioRead {
  // The first page that has something; a cover page before it, say, is named with the others.
  const pages = pagesOf(text)
  for (const [at, page] of pages.entries()) {
    const read = readPage(page.model())
    if (!read) continue
    const others = pages.filter((_, other) => other !== at).map((other) => other.name)
    return others.length > 0 ? { ...read, left: { pages: others, ...read.left } } : read
  }
  throw new DiagramFormatError(NOTHING)
}

/** How a line is dashed: draw.io's dash pattern is in line widths, unless the style fixes it in pixels (`fixDash`); a dash no longer than about one and a half widths is a dot, as for Miro. */
function dashOf(style: Style): 'dashed' | 'dotted' | undefined {
  if (style.values.get('dashed') !== '1') return undefined
  const first = Number((style.values.get('dashPattern') ?? '').trim().split(/[\s,]+/)[0])
  if (!Number.isFinite(first) || first <= 0) return 'dashed'
  const width = Math.max(numberOf(style.values.get('strokeWidth')) || 1, 1)
  return (style.values.get('fixDash') === '1' ? first : first * width) <= width * 1.5 ? 'dotted' : 'dashed'
}

/** A colour of a style that is not draw.io's own black or none. */
function colourSaid(style: Style, key: string): boolean {
  const said = style.values.get(key)?.trim().toLowerCase()
  return said !== undefined && said !== '' && !['none', 'default', 'inherit', '#000000', '#000', 'black'].includes(said)
}

/** The page of a model read, with what it leaves out; nothing where it has nothing Drillgram takes. */
function readPage(model: XmiElement | undefined): DrawioRead | undefined {
  const cells = cellsOf(model)
  const byId = new Map(cells.map((cell) => [cell.id, cell]))
  const parentOf = parentsOf(byId)
  const childrenOf = new Map<string, Cell[]>()
  for (const cell of cells) {
    const up = parentOf.get(cell.id)
    if (up) childrenOf.set(up.id, [...(childrenOf.get(up.id) ?? []), cell])
  }
  const hidden = new Map<string, boolean>()
  const isHidden = (cell: Cell): boolean => {
    if (!hidden.has(cell.id)) {
      const up = parentOf.get(cell.id)
      hidden.set(cell.id, cell.hidden || (up !== undefined && isHidden(up)))
    }
    return hidden.get(cell.id)!
  }

  // Where each vertex lies on the page: its geometry from its parent's corner, a relative one in
  // its parent's size.
  const placed = new Map<string, Rect>()
  const rectOf = (cell: Cell): Rect => {
    const known = placed.get(cell.id)
    if (known) return known
    const up = parentOf.get(cell.id)
    const base: Rect = up?.vertex ? rectOf(up) : { x: 0, y: 0, width: 0, height: 0 }
    const g = cell.geometry?.attributes ?? {}
    const [x, y, w, h] = [numberOf(g.x), numberOf(g.y), numberOf(g.width), numberOf(g.height)]
    const at = g.relative === '1' && cell.vertex ? { x: base.x + x * base.width, y: base.y + y * base.height } : { x: base.x + x, y: base.y + y }
    const rect = { x: Math.min(at.x, at.x + w), y: Math.min(at.y, at.y + h), width: Math.abs(w), height: Math.abs(h) }
    placed.set(cell.id, rect)
    return rect
  }
  // Where the points of an edge are given from: its parent's corner.
  const originOf = (cell: Cell): Point => {
    const up = parentOf.get(cell.id)
    return up?.vertex ? rectOf(up) : { x: 0, y: 0 }
  }
  // A label with placeholders (`%room%`) filled in, as draw.io fills them: from the cell's own
  // data, then its parents', up to the file's (the root cell's); one found nowhere stays as written.
  const valueOf = (cell: Cell): string => {
    if (!cell.placeholders) return cell.value
    const html = cell.style.values.get('html') === '1'
    return cell.value.replace(/%([^%\s]+)%/g, (whole, name: string) => {
      if (name === 'label' || name === 'placeholders' || name === 'id') return whole
      for (let at: Cell | undefined = cell; at; at = parentOf.get(at.id)) {
        const said = ownOf(at.data, name)
        if (said !== undefined) return html ? said.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : said
      }
      return whole
    })
  }
  const labelLines = (cell: Cell) => linesOf(plainText(valueOf(cell), cell.style.values.get('html') === '1'))

  const holding = (cell: Cell) => (childrenOf.get(cell.id) ?? []).some((child) => child.vertex || child.edge)
  const visible = cells.filter((cell) => cell.vertex && !isHidden(cell) && !parentOf.get(cell.id)?.edge)
  // A container with nothing of its own in it holds what lies in it beside it (an AWS template's
  // groups): the smallest such container round a shape of the same parent holds it.
  const empty = visible.filter((cell) => !holding(cell) && isContainer(cell, false))
  const heldBy = new Map<string, Cell>()
  if (empty.length > 0) {
    for (const cell of visible) {
      let best: Cell | undefined
      for (const container of empty) {
        if (container === cell || parentOf.get(container.id) !== parentOf.get(cell.id) || !holdsRect(rectOf(container), rectOf(cell))) continue
        if (!best || rectOf(container).width * rectOf(container).height < rectOf(best).width * rectOf(best).height) best = container
      }
      if (best) heldBy.set(cell.id, best)
    }
  }
  const holdsAny = new Set([...heldBy.values()].map((cell) => cell.id))
  // A class or a table drawn as a stack of rows (draw.io lays them out in a `stackLayout`, an ER
  // table in a `tableLayout`): rows of text, lines between them, a table's rows of cells.
  const rowsOf = (cell: Cell): Cell[] | undefined => {
    const layout = cell.style.values.get('childLayout')
    if (layout !== 'stackLayout' && layout !== 'tableLayout') return undefined
    const rows = (childrenOf.get(cell.id) ?? []).filter((child) => child.vertex && !isHidden(child))
    const leaf = (one: Cell) => !(childrenOf.get(one.id) ?? []).some((child) => child.vertex)
    const ofCells = (one: Cell) => ['tableRow', 'partialRectangle'].includes(one.style.values.get('shape') ?? '') && (childrenOf.get(one.id) ?? []).every((child) => !child.vertex || leaf(child))
    return rows.length > 0 && rows.every((row) => !isContainer(row, false) && (leaf(row) || ofCells(row))) ? rows : undefined
  }
  const rowOf = new Map<string, Cell>()

  // Each vertex as what it is; the labels each edge has of its own.
  const whats = new Map<string, What>()
  const edgeLabels = new Map<string, string[]>()
  for (const cell of cells) {
    if (!cell.vertex || isHidden(cell) || rowOf.has(cell.id)) continue
    const rows = !parentOf.get(cell.id)?.edge ? rowsOf(cell) : undefined
    if (rows) {
      whats.set(cell.id, { as: 'stack', rows })
      for (const row of rows) for (const one of [row, ...(childrenOf.get(row.id) ?? [])]) rowOf.set(one.id, cell)
      continue
    }
  }
  for (const [id] of rowOf) whats.set(id, { as: 'row' })
  for (const cell of cells) {
    if (!cell.vertex || isHidden(cell) || whats.has(cell.id)) continue
    const parent = parentOf.get(cell.id)
    const holds = holding(cell)
    const what = whatIs(cell, parent, holds, labelLines(cell), isContainer(cell, holds) && (holds || holdsAny.has(cell.id)))
    whats.set(cell.id, what)
    if (what.as === 'label') edgeLabels.set(parent!.id, [...(edgeLabels.get(parent!.id) ?? []), ...labelLines(cell)])
  }

  const taken = new Set<string>()
  const idFor = (id: string) => {
    let made = `d_${id.replace(/[^A-Za-z0-9_]/g, '_')}`
    while (taken.has(made)) made += '_'
    taken.add(made)
    return made
  }
  const ids = new Map<string, string>()
  const layout: Record<string, DrawnBox> = tableOf({})
  const elements: DiagramElement[] = []
  const frameIds = new Map<string, string>()
  for (const cell of cells) if (whats.get(cell.id)?.as === 'frame') frameIds.set(cell.id, idFor(cell.id))
  // The frame a cell stands in: the nearest container round it, by what holds it or where it lies.
  const frameOf = (cell: Cell): string | undefined => {
    for (let at: Cell | undefined = cell; at; ) {
      const lies = heldBy.get(at.id)
      if (lies && frameIds.has(lies.id)) return frameIds.get(lies.id)
      const up = parentOf.get(at.id)
      if (up && frameIds.has(up.id)) return frameIds.get(up.id)
      at = up
    }
    return undefined
  }
  const left: DrawioLeft = {}
  const membersOf = new Map<string, string[]>()
  const add = (cell: Cell, element: Omit<DiagramElement, 'id'>, rect: Rect) => {
    const id = idFor(cell.id)
    ids.set(cell.id, id)
    elements.push({ id, ...element } as DiagramElement)
    layout[id] = { ...rect }
    const frame = frameOf(cell)
    if (frame !== undefined) membersOf.set(frame, [...(membersOf.get(frame) ?? []), id])
  }

  for (const cell of cells) {
    const what = whats.get(cell.id)
    if (what?.as === 'group') {
      // A group draws nothing but its label: a text where draw.io writes it.
      const [name, ...rest] = labelLines(cell)
      if (name === undefined) continue
      const round = rectOf(cell)
      const height = 20 * (rest.length + 1)
      const place = cell.style.values.get('verticalLabelPosition')
      const align = cell.style.values.get('verticalAlign')
      const y =
        place === 'bottom' ? round.y + round.height : place === 'top' ? round.y - height : align === 'top' ? round.y : align === 'bottom' ? round.y + round.height - height : round.y + (round.height - height) / 2
      add(cell, { kind: 'box', name, ...(rest.length > 0 && { description: rest.join('\n') }), shape: 'text' }, { x: round.x, y, width: round.width, height })
      continue
    }
    if (what === undefined || (what.as !== 'box' && what.as !== 'drawn' && what.as !== 'stack')) continue
    const lines = labelLines(cell)
    const rect = rectOf(cell)
    // A picture given by its address is never asked for: the import fetches nothing.
    const picture = cell.style.values.get('image')
    if (picture !== undefined && picture !== '' && !picture.startsWith('data:')) left.linked = (left.linked ?? 0) + 1
    if (what.as === 'box' || what.as === 'stack') {
      // The looks of a box Drillgram has no place for, counted.
      const v = cell.style.values
      const count = (key: 'outline' | 'dashedOutline' | 'textColour' | 'rotated' | 'gradient', yes: boolean) => yes && (left[key] = (left[key] ?? 0) + 1)
      count('outline', what.as === 'stack' || what.shape !== 'text' ? colourSaid(cell.style, 'strokeColor') : false)
      count('dashedOutline', v.get('dashed') === '1')
      count('textColour', colourSaid(cell.style, 'fontColor'))
      count('rotated', numberOf(v.get('rotation')) % 360 !== 0)
      count('gradient', colourSaid(cell.style, 'gradientColor'))
    }
    if (what.as === 'stack') {
      const visibleCells = (row: Cell) => (childrenOf.get(row.id) ?? []).filter((one) => one.vertex && !isHidden(one))
      add(cell, stackElement(lines, cell.style, what.rows.flatMap((row) => rowLines(row, visibleCells(row), labelLines))), rect)
      for (const row of what.rows) for (const one of [row, ...(childrenOf.get(row.id) ?? [])]) ids.set(one.id, ids.get(cell.id)!)
      continue
    }
    if (what.as === 'box') {
      const [name = UNNAMED[what.kind] ?? 'Box', ...rest] = lines
      const fill = what.shape === 'text' ? undefined : fillOf(cell.style.values.get('fillColor'))
      add(cell, { kind: what.kind, name, ...(rest.length > 0 && { description: markdownOfPlainText(rest.join('\n')), drawnText: true as const }), ...(what.shape !== undefined && { shape: what.shape }), ...(fill !== undefined && { fill }) }, rect)
      continue
    }
    // Kept as drawn (J181): where it lies, never less than can be pressed.
    const card = leastRect(rect)
    const inner = { x: rect.x - card.x, y: rect.y - card.y, width: rect.width, height: rect.height }
    const outline: SvgPart = what.round
      ? { type: 'ellipse', cx: num(inner.x + inner.width / 2), cy: num(inner.y + inner.height / 2), rx: num(inner.width / 2), ry: num(inner.height / 2), ...paintOf(cell.style, true) }
      : { type: 'path', d: pathRound(inner, { x: 0, y: 0 }), ...paintOf(cell.style, true) }
    const figure: SvgPart =
      what.image !== undefined ? { type: 'image', x: num(inner.x), y: num(inner.y), width: num(inner.width), height: num(inner.height), href: what.image } : outline
    const under = cell.style.values.get('verticalLabelPosition') === 'bottom' || what.was === 'image'
    const parts = [figure, ...labelPart(lines, cell.style, card, under)]
    add(cell, { kind: 'box', name: lines.join(' ') || UNNAMED[what.was]!, svg: { width: num(card.width), height: num(card.height), parts } satisfies SvgDrawing }, card)
  }

  // The edges: between two cards a connection, else kept as drawn through its points.
  const relationships: Relationship[] = []
  for (const cell of cells) {
    if (!cell.edge || isHidden(cell)) continue
    const said = [...labelLines(cell), ...(edgeLabels.get(cell.id) ?? [])].join(' ')
    const { values } = cell.style
    const ends = { start: values.get('startArrow') ?? 'none', end: values.get('endArrow') ?? 'classic' }
    let [from, to] = [cell.source !== undefined ? ids.get(cell.source) : undefined, cell.target !== undefined ? ids.get(cell.target) : undefined]
    if (from === undefined || to === undefined) {
      if ([cell.source, cell.target].some((end) => end !== undefined && frameIds.has(end))) left.toFrame = (left.toFrame ?? 0) + 1
    } else if (from !== to) {
      // An edge that points back only goes from its end to its start.
      if (ends.end === 'none' && ends.start !== 'none') [from, to] = [to, from]
      const colour = nearestLineColour(values.get('strokeColor') ?? '')
      const line = dashOf(cell.style)
      // A connection has an arrowhead: one without is said.
      if (ends.end === 'none' && ends.start === 'none') left.open = (left.open ?? 0) + 1
      relationships.push({ from, to, ...(said !== '' && { label: said }), ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) })
      continue
    }
    // Where it runs: from its source's middle or its own start, through its points, to its target's middle or its own end.
    const origin = originOf(cell)
    const g = cell.geometry?.children ?? []
    const given = (as: string) => {
      const point = g.find((child) => child.local === 'mxPoint' && child.attributes.as === as)
      return point && { x: origin.x + pointOf(point).x, y: origin.y + pointOf(point).y }
    }
    const middleOf = (id: string | undefined) => {
      const end = id !== undefined ? byId.get(id) : undefined
      if (!end?.vertex) return undefined
      const r = rectOf(end)
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    const through = (g.find((child) => child.local === 'Array' && child.attributes.as === 'points')?.children ?? [])
      .filter((child) => child.local === 'mxPoint')
      .map((point) => ({ x: origin.x + pointOf(point).x, y: origin.y + pointOf(point).y }))
    const [start, end] = [middleOf(cell.source) ?? given('sourcePoint'), middleOf(cell.target) ?? given('targetPoint')]
    const points = start && end ? [start, ...through, end] : []
    const bounds = points.length > 1 ? boundsOfPoints(points) : undefined
    if (!bounds || (bounds.width === 0 && bounds.height === 0)) {
      left.arrow = (left.arrow ?? 0) + 1
      continue
    }
    const card = drawnRect(bounds)
    const line = paintOf(cell.style, false)
    const { dash: _dash, ...head } = line
    const heads = [ends.end !== 'none' ? headAt(points.at(-1)!, points.at(-2)!, card) : undefined, ends.start !== 'none' ? headAt(points[0]!, points[1]!, card) : undefined]
    const middle = points[Math.floor(points.length / 2)]!
    const parts: SvgPart[] = [
      { type: 'path', d: pathThrough(points, card), ...line },
      ...heads.flatMap((d): SvgPart[] => (d !== undefined ? [{ type: 'path', d, ...head }] : [])),
      ...labelPart(said === '' ? [] : [said], cell.style, { x: 0, y: 0, width: 0, height: 0 }, false).map((part) =>
        part.type === 'text' ? { ...part, x: num(middle.x - card.x + part.x), y: num(middle.y - card.y + part.y) } : part,
      ),
    ]
    add(cell, { kind: 'box', name: said || (ends.end !== 'none' || ends.start !== 'none' ? 'Arrow' : 'Line'), svg: { width: num(card.width), height: num(card.height), parts } }, card)
  }

  // The containers, each a frame round what it holds; one round nothing draws nothing.
  const frames: DiagramFrame[] = cells
    .filter((cell) => frameIds.has(cell.id))
    .map((cell) => {
      const id = frameIds.get(cell.id)!
      layout[id] = { ...rectOf(cell) }
      const parent = frameOf(cell)
      const colour = nearestLineColour(cell.style.values.get('strokeColor') ?? '') ?? nearestLineColour(cell.style.values.get('fillColor') ?? '')
      return { id, name: labelLines(cell).join(' ') || 'Container', ...(parent !== undefined && { parent }), ...(colour !== undefined && { colour }), members: membersOf.get(id) ?? [] }
    })
  const inner = new Map<string, DiagramFrame[]>()
  for (const frame of frames) if (frame.parent !== undefined) inner.set(frame.parent, [...(inner.get(frame.parent) ?? []), frame])
  const usedOnes = new Map<string, boolean>()
  const used = (frame: DiagramFrame): boolean => {
    if (!usedOnes.has(frame.id)) usedOnes.set(frame.id, frame.members.length > 0 || (inner.get(frame.id) ?? []).some(used))
    return usedOnes.get(frame.id)!
  }
  const kept = frames.filter(used)
  // A frame kept stands in the nearest frame kept round it.
  const byFrame = new Map(frames.map((frame) => [frame.id, frame]))
  for (const frame of kept) {
    let up = frame.parent
    while (up !== undefined && !used(byFrame.get(up)!)) up = byFrame.get(up)!.parent
    if (up === undefined) delete frame.parent
    else frame.parent = up
  }
  for (const frame of frames) if (!used(frame)) delete layout[frame.id]
  for (const cell of cells) if (frameIds.has(cell.id) && used(byFrame.get(frameIds.get(cell.id)!)!) && cell.style.values.get('dashed') === '1') left.dashedOutline = (left.dashedOutline ?? 0) + 1
  if (frames.length > kept.length) left.frame = frames.length - kept.length
  if (elements.length === 0) return undefined
  // A page of classes alone is a class diagram: its export writes it so.
  const classes = elements.every((element) => isClassifier(element.uml?.metaclass))
  return {
    diagram: { level: 'context', elements, relationships, ...(kept.length > 0 && { frames: kept }), ...(classes && { notation: 'umlClass' as const }), layout: { boxes: layout, lines: [] } },
    left,
  }
}
