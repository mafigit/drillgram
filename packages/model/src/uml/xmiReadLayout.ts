import { isXmiNamespace, xmiRef, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import type { XmiNotes, XmiTree } from './xmiRead'
import type { XmiPlaces } from './xmiReport'

// Where the boxes of an XMI file stood, for the import (#37): UML's diagram interchange (UMLDI, as
// MagicDraw and Cameo write it) when the file has it, else Enterprise Architect's own diagrams in
// its extension. By the ids of the file; the first diagram that shows an element places it. A
// diagram of a kind Drillgram has not (a timing diagram, an interaction overview) is skipped and
// said so; the elements of any other diagram are read with the model all the same.

export interface XmiLayout {
  kind: 'umldi' | 'tool'
  places: Record<string, { x: number; y: number }>
}

/** The kinds of diagram Drillgram has no notation for yet, by the word UMLDI or Enterprise Architect gives them. */
const NOT_SUPPORTED: Record<string, string> = {
  timing: 'timing not supported',
  Timing: 'timing not supported',
  overview: 'interaction overview not supported',
  InteractionOverview: 'interaction overview not supported',
}

const isUmlDi = (element: XmiElement) => /UMLDI/i.test(element.ns) && /^UML.*Diagram$/.test(element.local)

/** The shapes of a diagram of UMLDI that show an element and say where: the element's id and the shape's bounds, as given (a size only when it is said). */
function* shapesOf(diagram: XmiElement): Generator<[string, { x: number; y: number; width?: number; height?: number }]> {
  for (const shape of xmiWalk(diagram)) {
    if (!/UMLShape$/.test(shape.type ?? shape.local)) continue
    const element = xmiRef(shape, 'modelElement')
    const bounds = shape.children.find((child) => child.local === 'bounds')
    const [x, y] = [Number(bounds?.attributes.x ?? 0), Number(bounds?.attributes.y ?? 0)]
    const [width, height] = [Number(bounds?.attributes.width), Number(bounds?.attributes.height)]
    if (element !== undefined && bounds && Number.isFinite(x) && Number.isFinite(y)) yield [element, { x, y, ...(Number.isFinite(width) && Number.isFinite(height) && { width, height }) }]
  }
}

function umldi(tree: XmiTree, notes: XmiNotes): XmiLayout['places'] {
  const places: XmiLayout['places'] = {}
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    const unsupported = NOT_SUPPORTED[diagram.attributes.kind ?? '']
    if (unsupported) {
      notes.add('diagram', `skipped: ${unsupported}`)
      continue
    }
    for (const [element, { x, y }] of shapesOf(diagram)) if (!(element in places)) places[element] = { x, y }
  }
  return places
}

function enterpriseArchitect(tree: XmiTree, notes: XmiNotes): XmiLayout['places'] {
  const places: XmiLayout['places'] = {}
  const extensions = tree.root.children.filter((one) => isXmiNamespace(one.ns) && one.local === 'Extension' && /Enterprise Architect/i.test(one.attributes.extender ?? ''))
  for (const extension of extensions) {
    for (const diagram of xmiWalk(extension)) {
      if (diagram.local !== 'diagram') continue
      const type = diagram.children.find((child) => child.local === 'properties')?.attributes.type ?? ''
      const unsupported = NOT_SUPPORTED[type]
      if (unsupported) {
        notes.add('diagram', `skipped: ${unsupported}`)
        continue
      }
      for (const element of diagram.children.find((child) => child.local === 'elements')?.children ?? []) {
        const subject = element.attributes.subject
        const geometry = Object.fromEntries((element.attributes.geometry ?? '').split(';').map((pair) => pair.split('=') as [string, string]))
        const [x, y] = [Number(geometry.Left), Number(geometry.Top)]
        if (subject !== undefined && Number.isFinite(x) && Number.isFinite(y) && !(subject in places)) places[subject] = { x, y: Math.abs(y) }
      }
    }
  }
  return places
}

/** The layout of the file, and the diagrams it skips said in `notes`. */
export function readXmiLayout(tree: XmiTree, notes: XmiNotes): XmiLayout {
  const fromUmlDi = umldi(tree, notes)
  const fromTool = enterpriseArchitect(tree, notes)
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
