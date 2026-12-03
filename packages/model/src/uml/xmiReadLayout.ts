import { isXmiNamespace, xmiRef, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import type { XmiTree } from './xmiRead'

// Where the boxes of an XMI file stood, for the import (#37): UML's diagram interchange (UMLDI, as
// MagicDraw and Cameo write it) when the file has it, else Enterprise Architect's own diagrams in
// its extension. By the ids of the file; the first diagram that shows an element places it, of any
// kind (a timing diagram and an interaction overview too, #42).

export interface XmiLayout {
  kind: 'umldi' | 'tool'
  places: Record<string, { x: number; y: number }>
}

const isUmlDi = (element: XmiElement) => /UMLDI/i.test(element.ns) && /^UML.*Diagram$/.test(element.local)

function umldi(tree: XmiTree): XmiLayout['places'] {
  const places: XmiLayout['places'] = {}
  for (const diagram of xmiWalk(tree.root)) {
    if (!isUmlDi(diagram)) continue
    for (const shape of xmiWalk(diagram)) {
      if (!/UMLShape$/.test(shape.type ?? shape.local)) continue
      const element = xmiRef(shape, 'modelElement')
      const bounds = shape.children.find((child) => child.local === 'bounds')
      const [x, y] = [Number(bounds?.attributes.x ?? 0), Number(bounds?.attributes.y ?? 0)]
      if (element !== undefined && bounds && Number.isFinite(x) && Number.isFinite(y) && !(element in places)) places[element] = { x, y }
    }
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
        if (subject !== undefined && Number.isFinite(x) && Number.isFinite(y) && !(subject in places)) places[subject] = { x, y: Math.abs(y) }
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
