import { isXmiNamespace, xmiRef, xmiTypeOf, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import type { XmiTree } from './xmiRead'
import type { XmiPlaces } from './xmiReport'
import { tableOf } from '../own'

// Where the boxes of an XMI file stood, for the import (#37): UML's diagram interchange (UMLDI, as
// MagicDraw and Cameo write it) when the file has it, else Enterprise Architect's own diagrams in
// its extension. By the ids of the file; the first diagram that shows an element places it, of any
// kind (a timing diagram and an interaction overview too, #42). With its size, where the file says
// it (#43): the editor gives a card that size, as far as its text fits.

export interface XmiLayout {
  kind: 'umldi' | 'tool'
  places: Record<string, { x: number; y: number; width?: number; height?: number }>
}

const isUmlDi = (element: XmiElement) => /UMLDI/i.test(element.ns) && /^UML.*Diagram$/.test(element.local)

/** The shapes of a diagram of UMLDI that show an element and say where: the element's id and the shape's bounds, as given (a size only when it is said). */
function* shapesOf(diagram: XmiElement): Generator<[string, { x: number; y: number; width?: number; height?: number }, XmiElement]> {
  for (const shape of xmiWalk(diagram)) {
    if (!/UMLShape$/.test(shape.type ?? shape.local)) continue
    const element = xmiRef(shape, 'modelElement')
    const bounds = shape.children.find((child) => child.local === 'bounds')
    const [x, y] = [Number(bounds?.attributes.x ?? 0), Number(bounds?.attributes.y ?? 0)]
    const [width, height] = [Number(bounds?.attributes.width), Number(bounds?.attributes.height)]
    if (element !== undefined && bounds && Number.isFinite(x) && Number.isFinite(y)) yield [element, { x, y, ...(Number.isFinite(width) && Number.isFinite(height) && { width, height }) }, shape]
  }
}

/** Whether a shape is drawn in the shape of a part: a port there is the part's (#43), not its type's own. */
const inPart = (shape: XmiElement, tree: XmiTree) => {
  const around = shape.parent && /UMLShape$/.test(shape.parent.type ?? shape.parent.local) ? xmiRef(shape.parent, 'modelElement') : undefined
  const element = around === undefined ? undefined : tree.byId.get(around)
  return element !== undefined && xmiTypeOf(element) === 'Property'
}

function umldi(tree: XmiTree): XmiLayout['places'] {
  const places: XmiLayout['places'] = tableOf({})
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const [element, bounds, shape] of shapesOf(diagram)) if (!(element in places) && !inPart(shape, tree)) places[element] = bounds
  }
  return places
}

function enterpriseArchitect(tree: XmiTree): XmiLayout['places'] {
  const places: XmiLayout['places'] = tableOf({})
  const extensions = tree.root.children.filter((one) => isXmiNamespace(one.ns) && one.local === 'Extension' && /Enterprise Architect/i.test(one.attributes.extender ?? ''))
  for (const extension of extensions) {
    for (const diagram of xmiWalk(extension)) {
      if (diagram.local !== 'diagram') continue
      for (const element of diagram.children.find((child) => child.local === 'elements')?.children ?? []) {
        const subject = element.attributes.subject
        const geometry = Object.fromEntries((element.attributes.geometry ?? '').split(';').map((pair) => pair.split('=') as [string, string]))
        const [x, y] = [Number(geometry.Left), Number(geometry.Top)]
        // Its sides too (#43): EA counts down from 0 with negative numbers, or up in older files.
        const [width, height] = [Number(geometry.Right) - x, Math.abs(Math.abs(Number(geometry.Bottom)) - Math.abs(y))]
        const sized = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
        if (subject !== undefined && Number.isFinite(x) && Number.isFinite(y) && !(subject in places)) places[subject] = { x, y: Math.abs(y), ...(sized && { width, height }) }
      }
    }
  }
  return places
}

/** The layout of the file. */
export function readXmiLayout(tree: XmiTree): XmiLayout {
  const fromUmlDi = umldi(tree)
  const fromTool = enterpriseArchitect(tree)
  return Object.keys(fromUmlDi).length > 0 ? { kind: 'umldi', places: fromUmlDi } : { kind: 'tool', places: fromTool }
}

/**
 * Where the boxes of Drillgram's own file stood (#42): the shapes of its diagram of UMLDI, which
 * Drillgram wrote from what its canvas drew, with their sizes. By the ids of the file.
 */
export function readOwnLayout(tree: XmiTree): XmiPlaces {
  const places: XmiPlaces = tableOf({})
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const [element, bounds] of shapesOf(diagram)) if (!(element in places)) places[element] = bounds
  }
  return places
}

// How another tool draws what it shows (the looks of its diagrams), for an import true to the file:
// the colours Drillgram has a place for (a box's fill, a line's colour) and what else it says, to be
// counted where it cannot be kept. Only what is known to be written:
//
// - Enterprise Architect (Sparx's user guide, a diagram object's style; an export of EA): a box on
//   a diagram says `BCol` (its fill), `BFol` (its text), `LCol` (its border) and `LWth` (the
//   border's width) in its style, a link on a diagram (an element of the diagram whose subject is
//   a connector) `Color` and `LWidth`; where a diagram says none, the element's own appearance in
//   the extension's `elements` (`BackColor`, `BorderColor`, `FontColor`, `BorderWidth`) and the
//   connector's in its `connectors` (`appearance`, `linecolor`, `linewidth`) count. A colour is a
//   decimal number with red in its lowest byte, blue in its third; -1 is EA's default, none.
//   Real exports checked (2026-12-18, 26 files of public repositories): `BCol`, `LCol`, `BackColor`,
//   a connector's `linecolor` and a link's `Color` (`Mode=3;EOID=…;SOID=…;Color=255;LWidth=0;…`)
//   are written so, and read as they say.
// - UML's diagram interchange (UML 2.5.1, Annex B): a `UMLStyle` says a font's name and size,
//   nothing of colours. MagicDraw's own looks in its extension are not read: what it writes there is
//   not documented.

/** How a box of the file is drawn: colours as `#rrggbb`. */
export interface XmiBoxLook {
  fill?: string
  border?: string
  text?: string
  width?: number
}

/** How a line of the file is drawn. */
export interface XmiLineLook {
  colour?: string
  width?: number
}

export interface XmiLooks {
  /** By the file's ids. */
  boxes: Map<string, XmiBoxLook>
  lines: Map<string, XmiLineLook>
  /** The ids of what a diagram of the file shows. */
  shown: Set<string>
  /** How many styles of UMLDI say a font. */
  fonts: number
}

/** `key=value;` pairs, as EA writes a style. */
const pairsOf = (said: string | undefined): Map<string, string> =>
  new Map(
    (said ?? '').split(';').flatMap((pair) => {
      const at = pair.indexOf('=')
      return at > 0 ? [[pair.slice(0, at).trim(), pair.slice(at + 1).trim()] as [string, string]] : []
    }),
  )

/** A colour of EA, `#rrggbb`: none for its default (-1) or what is no colour. */
export function eaColour(said: string | undefined): string | undefined {
  if (said === undefined || !/^\d+$/.test(said)) return undefined
  const n = Number(said)
  if (!Number.isSafeInteger(n) || n > 0xffffff) return undefined
  const hex = (byte: number) => byte.toString(16).padStart(2, '0')
  return `#${hex(n & 0xff)}${hex((n >> 8) & 0xff)}${hex((n >> 16) & 0xff)}`
}

/** A width of EA's: none for its default (-1, 0) or what is no number. */
const eaWidth = (said: string | undefined): number | undefined => {
  const n = Number(said)
  return said !== undefined && Number.isFinite(n) && n > 0 ? n : undefined
}

const said = <T extends object>(look: T): T | undefined => (Object.values(look).some((value) => value !== undefined) ? look : undefined)

/** The looks of the file's diagrams, as far as they are known. */
export function readXmiLooks(tree: XmiTree): XmiLooks {
  const looks: XmiLooks = { boxes: new Map(), lines: new Map(), shown: new Set(), fonts: 0 }
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const shape of xmiWalk(diagram)) {
      const element = xmiRef(shape, 'modelElement')
      if (element !== undefined && shape !== diagram) looks.shown.add(element)
    }
  }
  for (const style of xmiWalk(tree.root)) if (/UMLStyle$/.test(style.type ?? '') && (style.attributes.fontName !== undefined || style.attributes.fontSize !== undefined)) looks.fonts++

  const extensions = tree.root.children.filter((one) => isXmiNamespace(one.ns) && one.local === 'Extension' && /Enterprise Architect/i.test(one.attributes.extender ?? ''))
  const ownBoxes = new Map<string, XmiBoxLook>()
  const ownLines = new Map<string, XmiLineLook>()
  for (const extension of extensions) {
    for (const element of extension.children.find((child) => child.local === 'elements')?.children ?? []) {
      const id = element.idref
      const appearance = pairsOf(element.children.find((child) => child.local === 'style')?.attributes.appearance)
      const look = said({ fill: eaColour(appearance.get('BackColor')), border: eaColour(appearance.get('BorderColor')), text: eaColour(appearance.get('FontColor')), width: eaWidth(appearance.get('BorderWidth')) })
      if (id !== undefined && look) ownBoxes.set(id, look)
    }
    for (const connector of extension.children.find((child) => child.local === 'connectors')?.children ?? []) {
      const id = connector.idref
      const appearance = connector.children.find((child) => child.local === 'appearance')?.attributes ?? {}
      const look = said({ colour: eaColour(appearance.linecolor), width: eaWidth(appearance.linewidth) })
      if (id !== undefined && look) ownLines.set(id, look)
    }
  }
  const onDiagram = new Map<string, Map<string, string>>()
  for (const extension of extensions) {
    for (const diagram of xmiWalk(extension)) {
      if (diagram.local !== 'diagram') continue
      for (const element of diagram.children.find((child) => child.local === 'elements')?.children ?? []) {
        const subject = element.attributes.subject
        if (subject === undefined) continue
        looks.shown.add(subject)
        if (!onDiagram.has(subject)) onDiagram.set(subject, pairsOf(element.attributes.style))
      }
    }
  }
  for (const id of new Set([...ownBoxes.keys(), ...ownLines.keys(), ...onDiagram.keys()])) {
    const style = onDiagram.get(id) ?? new Map<string, string>()
    const [own, ownLine] = [ownBoxes.get(id) ?? {}, ownLines.get(id) ?? {}]
    const box = said({ fill: eaColour(style.get('BCol')) ?? own.fill, border: eaColour(style.get('LCol')) ?? own.border, text: eaColour(style.get('BFol')) ?? own.text, width: eaWidth(style.get('LWth')) ?? own.width })
    const line = said({ colour: eaColour(style.get('Color')) ?? ownLine.colour, width: eaWidth(style.get('LWidth')) ?? ownLine.width })
    if (box) looks.boxes.set(id, box)
    if (line) looks.lines.set(id, line)
  }
  return looks
}
