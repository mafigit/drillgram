import { sysmlDrawingText } from './text/layout'
import { sysmlQualifiedName } from './text/writer'
import type { SysmlBoxData, SysmlDrawing, SysmlLineData, SysmlViewLayout } from './text/layout'
import type { Diagram, DiagramElement, Relationship } from '../diagram/model'

// A diagram as SysML v2 text nests it (SysML 3/10): each box a member of the box it stands in, the
// boxes of a C4 boundary members of a part for the boundary, a part owned by a line of feature
// membership a member of its owner. What the export writes, the fresh text and the package at the
// end of it alike, follows this tree, so that a text and its layout list the boxes in one order:
// an owner before its members, the members in the order of the diagram's elements.

export interface SysmlTreeNode {
  /** An element of the diagram, or its boundary as one (`boundary`). */
  readonly element: DiagramElement
  readonly boundary?: true
  parent?: SysmlTreeNode
  readonly children: SysmlTreeNode[]
}

export interface SysmlTree {
  readonly roots: SysmlTreeNode[]
  /** By the ids of the elements (and of the boundary). */
  readonly nodes: ReadonlyMap<string, SysmlTreeNode>
  /** Every node, an owner before its members. */
  readonly order: SysmlTreeNode[]
}

/** The boxes of a diagram nested as the text writes them. */
export function sysmlTree(diagram: Diagram): SysmlTree {
  const boundary = diagram.boundary
  const members = new Set(boundary?.members ?? [])
  const first = diagram.elements.findIndex((element) => members.has(element.id))
  const listed: { element: DiagramElement; boundary?: true }[] = diagram.elements.map((element) => ({ element }))
  if (boundary !== undefined) listed.splice(first < 0 ? listed.length : first, 0, { element: { id: boundary.id, kind: boundary.kind, name: boundary.name }, boundary: true })
  const nodes = new Map<string, SysmlTreeNode>(listed.map(({ element, boundary: frame }) => [element.id, { element, ...(frame && { boundary: true as const }), children: [] }]))
  // A part a line of membership owns, where it stands in nothing: in its owner, unless that is inside it.
  const owners = new Map<string, string>()
  for (const line of diagram.relationships) if (line.sysml?.metaclass === 'FeatureMembership' && !owners.has(line.to)) owners.set(line.to, line.from)
  const above = (node: SysmlTreeNode, id: string): boolean => {
    for (let at = node.parent; at !== undefined; at = at.parent) if (at.element.id === id) return true
    return false
  }
  for (const { element } of listed) {
    const node = nodes.get(element.id)!
    const parent = element.inside ?? (members.has(element.id) ? boundary!.id : undefined)
    if (parent !== undefined && nodes.has(parent)) node.parent = nodes.get(parent)
  }
  for (const [part, owner] of owners) {
    const node = nodes.get(part)
    const by = nodes.get(owner)
    if (node === undefined || by === undefined || node.parent !== undefined || by === node || above(by, part)) continue
    node.parent = by
  }
  const roots: SysmlTreeNode[] = []
  for (const { element } of listed) {
    const node = nodes.get(element.id)!
    if (node.parent === undefined) roots.push(node)
    else node.parent.children.push(node)
  }
  const order: SysmlTreeNode[] = []
  const walk = (list: SysmlTreeNode[]) => {
    for (const node of list) {
      order.push(node)
      walk(node.children)
    }
  }
  walk(roots)
  return { roots, nodes, order }
}

/** The names from the top of the text down to a box: its owners' and its own. */
export function sysmlPath(node: SysmlTreeNode): string[] {
  const names: string[] = []
  for (let at: SysmlTreeNode | undefined = node; at !== undefined; at = at.parent) names.unshift(at.element.name)
  return names
}

/** The qualified name of a box, as the layout names it: names unquoted, joined by `::`. */
export function sysmlTreeName(node: SysmlTreeNode): string {
  return sysmlPath(node).join('::')
}

/** The rows of a box's compartments: features of it with names, which a name can find too. */
const rowNames = (node: SysmlTreeNode | undefined): string[] => [...(node?.element.sysml?.attributes ?? []), ...(node?.element.sysml?.ports ?? [])].map((row) => row.name)

/**
 * A name from where an element is written (a member of `scope`; undefined: the top of the text),
 * found as SysML finds it in the tree: the first name outward among the members of each owner, the
 * rest among the members of what the first found. Not the element itself (`from`).
 */
function find(tree: SysmlTree, scope: SysmlTreeNode | undefined, names: string[], from?: SysmlTreeNode): SysmlTreeNode | undefined {
  const [first, ...rest] = names
  const named = (node: SysmlTreeNode, name: string) => node.element.name === name || node.element.sysml?.shortName === name
  let found: SysmlTreeNode | undefined
  for (let at = scope; ; at = at?.parent) {
    if (rowNames(at).includes(first!)) return undefined
    found = (at === undefined ? tree.roots : at.children).find((node) => node !== from && named(node, first!))
    if (found !== undefined || at === undefined) break
  }
  for (const name of rest) {
    if (found === undefined) return undefined
    found = found.children.find((node) => named(node, name))
  }
  return found
}

/** How the text names a box from where an element is written: its name alone where that finds it, else as many owners before it as it takes, else from the top (`$::`). */
export function sysmlReferenceName(tree: SysmlTree, from: SysmlTreeNode | undefined, target: SysmlTreeNode): string {
  const path = sysmlPath(target)
  const scope = from?.parent
  for (let take = 1; take <= path.length; take++) {
    const names = path.slice(path.length - take)
    if (find(tree, scope, names, from) === target) return sysmlQualifiedName(names)
  }
  // From the top of the text: what a box's own header names inside it, say.
  return `$::${sysmlQualifiedName(path)}`
}

/** Whether a box says something to C4 or the diagram that SysML has no word for: it gets a row of `DiagramBox`. */
function boxData(node: SysmlTreeNode, name: string): SysmlBoxData | undefined {
  const { element } = node
  const plain = element.kind === 'box' && element.sysml !== undefined && element.description === undefined && element.technology === undefined && !element.external && element.instances === undefined
  if (plain && !node.boundary) return undefined
  return {
    element: name,
    id: element.id,
    kind: element.kind,
    ...(element.sysml === undefined && { sysml: false as const }),
    ...(element.description !== undefined && { description: element.description }),
    ...(element.technology !== undefined && { technology: element.technology }),
    ...(element.external === true && { external: true as const }),
    ...(element.instances !== undefined && { instances: element.instances }),
    ...(node.boundary && { role: 'boundary' as const }),
  }
}

/**
 * What the package at the end of the text keeps of a diagram: where each view draws its boxes (the
 * view of the diagram by its title, the view inside a box by the box's qualified name), and what the
 * diagram draws that SysML has no word for. A box is named by its qualified name; one whose name a
 * text it was read from does not give (`SysmlOrigin.qualifiedName` absent) is in no row.
 */
export function sysmlDrawing(diagram: Diagram, tree: SysmlTree = sysmlTree(diagram), byIdentity = false): SysmlDrawing {
  const unnamed = (node: SysmlTreeNode): boolean => {
    for (let at: SysmlTreeNode | undefined = node; at !== undefined; at = at.parent) {
      const origin = at.element.sysml?.origin
      if (origin !== undefined && origin.qualifiedName === undefined) return true
    }
    return false
  }
  // An action's start and done (SysML 6/10) are named as SysML names them, after their owner: `Drive::start`, the first of each.
  const ends = new Map<SysmlTreeNode, string>()
  for (const node of tree.order) {
    const metaclass = node.element.sysml?.metaclass
    if ((metaclass !== 'StartNode' && metaclass !== 'DoneNode') || node.parent === undefined || unnamed(node.parent)) continue
    const name = `${sysmlTreeName(node.parent)}::${metaclass === 'StartNode' ? 'start' : 'done'}`
    if (![...ends.values()].includes(name)) ends.set(node, name)
  }
  const nameOf = (node: SysmlTreeNode) => (byIdentity ? sysmlIdentity(node) : (ends.get(node) ?? (unnamed(node) ? undefined : sysmlTreeName(node))))
  const places = diagram.layout?.boxes ?? {}
  const views: SysmlViewLayout[] = []
  const rowsOf = (nodes: SysmlTreeNode[]) =>
    nodes.flatMap((node) => {
      const place = places[node.element.id]
      const name = nameOf(node)
      return place === undefined || name === undefined ? [] : [{ element: name, x: place.x, y: place.y, width: place.width, height: place.height }]
    })
  const top = rowsOf(tree.roots)
  if (top.length > 0 || diagram.title !== undefined) views.push({ view: diagram.title ?? '', boxes: top })
  for (const node of tree.order) {
    const name = nameOf(node)
    const rows = rowsOf(node.children)
    if (name !== undefined && rows.length > 0) views.push({ view: name, boxes: rows })
  }
  const boxes = tree.order.flatMap((node) => {
    const name = nameOf(node)
    const data = name === undefined ? undefined : boxData(node, name)
    return data === undefined ? [] : [data]
  })
  const lines = diagram.relationships.flatMap((line: Relationship): SysmlLineData[] => {
    if (line.sysml !== undefined) return []
    const [source, target] = [tree.nodes.get(line.from), tree.nodes.get(line.to)]
    const [from, to] = [source && nameOf(source), target && nameOf(target)]
    if (from === undefined || to === undefined) return []
    return [{ source: from, target: to, ...(line.label !== undefined && { label: line.label }), ...(line.technology !== undefined && { technology: line.technology }) }]
  })
  return {
    views,
    ...((diagram.level !== 'context' || diagram.notation !== 'sysmlGeneral') && { view: { level: diagram.level, ...(diagram.notation !== undefined && { notation: diagram.notation }) } }),
    ...(boxes.length > 0 && { boxes }),
    ...(lines.length > 0 && { lines }),
  }
}

/**
 * The text of that package, or undefined when the diagram has nothing for it. `byIdentity`: each box
 * named by what stays the same through a rename (the element of the text it was read from, else its
 * id), to tell whether anything but names changed (`SysmlSource.layout`).
 */
export function sysmlDrawingOf(diagram: Diagram, byIdentity = false): string | undefined {
  return sysmlDrawingText(sysmlDrawing(diagram, sysmlTree(diagram), byIdentity))
}

/** What names a box through a rename: the element of its text, else its id. */
function sysmlIdentity(node: SysmlTreeNode): string {
  const origin = node.element.sysml?.origin
  return origin === undefined ? `#${node.element.id}` : `${origin.source}@${origin.path.join('.')}`
}
