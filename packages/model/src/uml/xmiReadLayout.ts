import { isXmiNamespace, xmiRef, xmiTypeOf, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import type { XmiTree } from './xmiRead'
import type { XmiPlaces } from './xmiReport'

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
  const places: XmiLayout['places'] = {}
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const [element, bounds, shape] of shapesOf(diagram)) if (!(element in places) && !inPart(shape, tree)) places[element] = bounds
  }
  return places
}

function enterpriseArchitect(tree: XmiTree): XmiLayout['places'] {
  const places: XmiLayout['places'] = {}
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
  const places: XmiPlaces = {}
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const [element, bounds] of shapesOf(diagram)) if (!(element in places)) places[element] = bounds
  }
  return places
}
