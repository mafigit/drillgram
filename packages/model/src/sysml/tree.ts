import { SYSML_NO_SHAPE, sysmlDrawingText } from './text/layout'
import { sysmlQualifiedName } from './text/writer'
import { SYSML_KEYWORD, sysmlShape } from './model'
import { sysmlViewLayouts } from './viewLayout'
import { sysmlMessagesByOwner, sysmlSequences } from './sequence'
import type { SysmlBoxData, SysmlDrawing, SysmlLineData, SysmlMessageData, SysmlRowData, SysmlViewLayout } from './text/layout'
import { canHaveShape } from '../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { ownOf } from '../own'

// A diagram as SysML v2 text nests it (SysML 3/10): each box a member of the box it stands in, the
// boxes of a C4 boundary members of a part for the boundary, a part owned by a line of feature
// membership a member of its owner. What the export writes, the fresh text and the package at the
// end of it alike, follows this tree, so that a text and its layout list the boxes in one order:
// an owner before its members, the members in the order of the diagram's elements.

export interface SysmlTreeNode {
  /** An element of the diagram, or its boundary as one (`boundary`), or the box around that (`enclosing`, J96). */
  readonly element: DiagramElement
  readonly boundary?: true
  /** The frame around the boundary (`Diagram.enclosing`); `boundary` too. */
  readonly enclosing?: true
  parent?: SysmlTreeNode
  readonly children: SysmlTreeNode[]
}

export interface SysmlTree {
  readonly roots: SysmlTreeNode[]
  /** By the ids of the elements (and of the boundary). */
  readonly nodes: ReadonlyMap<string, SysmlTreeNode>
  /** Every node, an owner before its members. */
  readonly order: SysmlTreeNode[]
  /**
   * What each box inherits its members from, by its id: the boxes its lines of specialization,
   * subsetting, redefinition and feature typing run to. A name is found among those members too.
   */
  readonly generals?: ReadonlyMap<string, SysmlTreeNode[]>
  /** What a box redefines first, by its id: one of no name of its own is called so. */
  readonly redefined?: ReadonlyMap<string, SysmlTreeNode>
}

/** The lines along which a box inherits members, as SysML's name resolution follows them. */
const INHERITING = new Set(['Specialization', 'Subsetting', 'Redefinition', 'FeatureTyping'])

/** The boxes of a diagram nested as the text writes them. */
export function sysmlTree(diagram: Diagram): SysmlTree {
  const boundary = diagram.boundary
  const enclosing = boundary === undefined ? undefined : diagram.enclosing
  const members = new Set(boundary?.members ?? [])
  const around = new Set(enclosing?.members ?? [])
  const first = diagram.elements.findIndex((element) => members.has(element.id))
  const listed: { element: DiagramElement; boundary?: true; enclosing?: true }[] = diagram.elements.map((element) => ({ element }))
  if (boundary !== undefined) listed.splice(first < 0 ? listed.length : first, 0, { element: { id: boundary.id, kind: boundary.kind, name: boundary.name }, boundary: true })
  // The box around the boundary (J96): before the first of what it holds, the boundary or a sibling.
  if (enclosing !== undefined) {
    const at = listed.findIndex((one) => one.boundary || around.has(one.element.id))
    listed.splice(at < 0 ? listed.length : at, 0, { element: { id: enclosing.id, kind: enclosing.kind, name: enclosing.name }, boundary: true, enclosing: true })
  }
  const nodes = new Map<string, SysmlTreeNode>(
    listed.map(({ element, boundary: frame, enclosing: outer }) => [element.id, { element, ...(frame && { boundary: true as const }), ...(outer && { enclosing: true as const }), children: [] }]),
  )
  // A part a line of membership owns, where it stands in nothing: in its owner, unless that is inside it.
  const owners = new Map<string, string>()
  for (const line of diagram.relationships) if (line.sysml?.metaclass === 'FeatureMembership' && !owners.has(line.to)) owners.set(line.to, line.from)
  const above = (node: SysmlTreeNode, id: string): boolean => {
    for (let at = node.parent; at !== undefined; at = at.parent) if (at.element.id === id) return true
    return false
  }
  for (const { element } of listed) {
    const node = nodes.get(element.id)!
    const parent = element.inside ?? (members.has(element.id) ? boundary!.id : around.has(element.id) || (enclosing !== undefined && element.id === boundary!.id) ? enclosing!.id : undefined)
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
  const generals = new Map<string, SysmlTreeNode[]>()
  const redefined = new Map<string, SysmlTreeNode>()
  for (const line of diagram.relationships) {
    const to = nodes.get(line.to)
    if (!INHERITING.has(line.sysml?.metaclass ?? '') || to === undefined || !nodes.has(line.from)) continue
    generals.set(line.from, [...(generals.get(line.from) ?? []), to])
    if (line.sysml!.metaclass === 'Redefinition' && !redefined.has(line.from)) redefined.set(line.from, to)
  }
  return { roots, nodes, order, generals, redefined }
}

/** The metaclasses the text writes without a name when the box is named by its keyword (`send x;`, `decide;`). */
export const SYSML_KEYWORD_NAMED: ReadonlySet<string> = new Set(['PerformActionUsage', 'SendActionUsage', 'AcceptActionUsage', 'ForkNode', 'JoinNode', 'DecisionNode', 'MergeNode'])

/** Whether a box has no name of its own but the keyword it is named by. */
export const isKeywordNamed = ({ name, sysml }: DiagramElement): boolean => sysml !== undefined && SYSML_KEYWORD_NAMED.has(sysml.metaclass) && name === SYSML_KEYWORD[sysml.metaclass]

/**
 * The name SysML finds a box by in the text: its own, or, for one named by its keyword alone, that
 * of what it performs (`perform Tasks::steer;` is called `steer`), a chain's last step, else that of
 * what it redefines first (`perform action :>> steer;`). Undefined for one called by nothing.
 */
function calledName(tree: SysmlTree, node: SysmlTreeNode): string | undefined {
  const seen = new Set<SysmlTreeNode>()
  for (let at: SysmlTreeNode | undefined = node; at !== undefined && !seen.has(at); at = tree.redefined?.get(at.element.id)) {
    seen.add(at)
    const { name, sysml } = at.element
    if (!isKeywordNamed(at.element)) return name
    if (sysml?.shortName !== undefined) return at === node ? undefined : sysml.shortName
    const performed = sysml?.performs === undefined ? undefined : lastName(sysml.performs)
    if (performed !== undefined) return performed
  }
  return undefined
}

/** The last name of one written, `Tasks::steer` or `tasks.'Front Wheel'`, unquoted. */
function lastName(written: string): string | undefined {
  const last = /(?:'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*)\s*$/.exec(written)
  return last === null ? undefined : unquoted(last[0].trim())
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

const named = (tree: SysmlTree, node: SysmlTreeNode, name: string) => calledName(tree, node) === name || node.element.sysml?.shortName === name

/** A name written as SysML writes a type, `Vehicles::'Front Wheel'` or `$::Engine`, as its names; undefined for one this does not read (conjugated, a chain). */
function plainNames(written: string): { names: string[]; isGlobal: boolean } | undefined {
  const isGlobal = written.startsWith('$::')
  const names = isGlobal ? written.slice(3) : written
  if (!/^(?:'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*)(?:::(?:'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*))*$/.test(names)) return undefined
  return { names: [...names.matchAll(/'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*/g)].map(([one]) => unquoted(one)), isGlobal }
}

const unquoted = (name: string) => (name.startsWith("'") ? name.slice(1, -1).replace(/\\(.)/g, '$1') : name)

/**
 * What a box inherits its members from, as far as the diagram knows it: the boxes its lines of
 * specialization, subsetting, redefinition and feature typing run to, and the box its type names.
 * A name of the standard library names no box: nothing is inherited from it.
 */
function generalsOf(tree: SysmlTree, node: SysmlTreeNode): SysmlTreeNode[] {
  const lines = tree.generals?.get(node.element.id) ?? []
  const written = writtenGenerals(node).flatMap((read) => find(tree, read.isGlobal ? undefined : node.parent, read.names, node, false) ?? [])
  return written.length === 0 ? lines : [...new Set([...lines, ...written])]
}

/** The names on a box that it inherits from: its type's, and that of what it performs (`perform steer;` has the members of steer). */
const writtenGenerals = ({ element: { sysml } }: SysmlTreeNode) => [sysml?.type, sysml?.performs].flatMap((one) => (one === undefined ? [] : (plainNames(one) ?? [])))

/** Whether a box inherits anything a name could find. */
const inherits = (tree: SysmlTree, node: SysmlTreeNode) => (tree.generals?.get(node.element.id) ?? []).length > 0 || writtenGenerals(node).length > 0

/**
 * Whether the names on a box may find another than `generalsOf` tells, which looks among owned
 * members alone: past an owner that inherits, or among the members of a box that does, where one
 * more box of the drawing has the name.
 */
function mayInheritOther(tree: SysmlTree, node: SysmlTreeNode): boolean {
  return writtenGenerals(node).some(({ names, isGlobal }) => {
    const first = findFirst(tree, isGlobal ? undefined : node.parent, names[0]!, exceptFor(names, node), false)
    if (!isGlobal && hasOther(tree, names[0]!, first?.found)) for (let at = node.parent; at !== undefined && at !== first?.at; at = at.parent) if (inherits(tree, at)) return true
    let found = first?.found
    for (const name of names.slice(1)) {
      const next = findRest(tree, found, [name])
      if (found !== undefined && next === undefined && inherits(tree, found) && hasOther(tree, name, undefined)) return true
      found = next
    }
    return false
  })
}

/** Whether a box of the drawing beside this one has the name. */
const hasOther = (tree: SysmlTree, name: string, than: SysmlTreeNode | undefined) => tree.order.some((node) => node !== than && named(tree, node, name))

/**
 * A member of a box by name, as SysML finds it (KerML 8.2.3.5): an owned one, else one it
 * inherits, however far up. `row`: a row of a compartment has the name, which is no box, or two
 * boxes have it, from two that it inherits from.
 */
function memberNamed(tree: SysmlTree, at: SysmlTreeNode, name: string, from: SysmlTreeNode | undefined, inherit: boolean, seen = new Set<SysmlTreeNode>()): SysmlTreeNode | 'row' | undefined {
  if (seen.has(at)) return undefined
  seen.add(at)
  if (rowNames(at).includes(name)) return 'row'
  const own = at.children.find((node) => node !== from && named(tree, node, name))
  if (own !== undefined || !inherit) return own
  // Two of the name from two it inherits from: which one the text gives depends on the order of its header.
  const inherited = new Set(generalsOf(tree, at).map((general) => memberNamed(tree, general, name, from, inherit, seen)))
  inherited.delete(undefined)
  return inherited.size > 1 ? 'row' : [...inherited][0]
}

/** The first name of a name written in `scope`, outward among the members of each owner, owned and inherited: the box it finds, and the owner it is found in (undefined: the top of the text). */
function findFirst(tree: SysmlTree, scope: SysmlTreeNode | undefined, name: string, from: SysmlTreeNode | undefined, inherit: boolean): { found: SysmlTreeNode; at: SysmlTreeNode | undefined } | undefined {
  for (let at = scope; ; at = at?.parent) {
    const found = at === undefined ? tree.roots.find((node) => node !== from && named(tree, node, name)) : memberNamed(tree, at, name, from, inherit)
    if (found === 'row') return undefined
    if (found !== undefined) return { found, at }
    if (at === undefined) return undefined
  }
}

/** Whom a name written on an element does not find: itself; one that has a name may be gone through (`part engine :> engine::spare`). */
const exceptFor = (names: string[], from: SysmlTreeNode | undefined) => (names.length > 1 && from !== undefined && !isKeywordNamed(from.element) ? undefined : from)

/** The rest of a name, among the members of what its first name found. */
function findRest(tree: SysmlTree, first: SysmlTreeNode | undefined, rest: string[]): SysmlTreeNode | undefined {
  let found = first
  for (const name of rest) found = found?.children.find((node) => named(tree, node, name))
  return found
}

/**
 * A name from where an element is written (a member of `scope`; undefined: the top of the text),
 * found as SysML finds it in the tree: the first name outward among the members of each owner,
 * owned and inherited, the rest among the members of what the first found. Not the element itself
 * (`from`). An inherited member hides one of the same name further out.
 */
function find(tree: SysmlTree, scope: SysmlTreeNode | undefined, names: string[], from?: SysmlTreeNode, inherit = true): SysmlTreeNode | undefined {
  const [first, ...rest] = names
  return findRest(tree, findFirst(tree, scope, first!, exceptFor(names, from), inherit)?.found, rest)
}

/**
 * Whether what a box inherits can only be told by a name that is itself looked for there. To know
 * the members a box inherits, a reader finds the names in its header, from the owners around it: it
 * asks what those inherit, and what the boxes found inherit in turn. Where that comes round to a box
 * asked already, the answer to a name waits for itself, and such a name finds nothing (KerML 8.2.3.5:
 * a name pending resolution is not resolved again). Nor can it be told where a name on one of them
 * may find another box than the drawing says.
 */
function inheritsUntold(tree: SysmlTree, box: SysmlTreeNode): boolean {
  const open = new Set<SysmlTreeNode>()
  const done = new Set<SysmlTreeNode>()
  const comesRound = (at: SysmlTreeNode): boolean => {
    if (open.has(at)) return true
    if (done.has(at)) return false
    open.add(at)
    const generals = generalsOf(tree, at)
    if (mayInheritOther(tree, at) || generals.some(comesRound)) return true
    if (generals.length > 0 || at.element.sysml?.type !== undefined || at.element.sysml?.performs !== undefined) for (let owner = at.parent; owner !== undefined; owner = owner.parent) if (comesRound(owner)) return true
    open.delete(at)
    done.add(at)
    return false
  }
  return comesRound(box)
}

/** The box found by the name of a box where it stands: itself, or one called the same before it; undefined for none, as one of no name is called by nothing, and for a row. */
export function sysmlFoundFor(tree: SysmlTree, node: SysmlTreeNode): SysmlTreeNode | undefined {
  const name = calledName(tree, node) ?? node.element.sysml?.shortName
  if (name === undefined) return undefined
  const found = node.parent === undefined ? tree.roots.find((one) => named(tree, one, name)) : memberNamed(tree, node.parent, name, undefined, false)
  return found === 'row' ? undefined : found
}

/** Whether a name finds a box from inside `scope` (undefined: the top of the text), as SysML finds it: owned, inherited or further out; not `except`. A name given anew must find nothing (SysML 6/10). */
export function sysmlNameFinds(tree: SysmlTree, scope: SysmlTreeNode | undefined, name: string, except?: SysmlTreeNode): boolean {
  return find(tree, scope, [name], except) !== undefined || (scope !== undefined && rowNames(scope).includes(name))
}

/**
 * How the text names a box from where an element is written: its name alone where that finds it, else
 * as many owners before it as it takes, else from the top (`$::`). A name that finds it among what an
 * owner inherits counts only where that is told without the name itself (#119): in a ring of headers,
 * `wheel :> Power` with `Power :> Engine` inside it and `Engine` one of the members Power would give
 * wheel, a reader finds nothing by it, and the box is named with its owners.
 */
export function sysmlReferenceName(tree: SysmlTree, from: SysmlTreeNode | undefined, target: SysmlTreeNode): string {
  const path: string[] = []
  for (let at: SysmlTreeNode | undefined = target; at !== undefined; at = at.parent) path.unshift(calledName(tree, at) ?? at.element.sysml?.shortName ?? at.element.name)
  const scope = from?.parent
  for (let take = 1; take <= path.length; take++) {
    const names = path.slice(path.length - take)
    const first = findFirst(tree, scope, names[0]!, exceptFor(names, from), true)
    if (first === undefined || findRest(tree, first.found, names.slice(1)) !== target) continue
    const isOwned = first.at === undefined || first.found.parent === first.at
    if (!isOwned && inheritsUntold(tree, first.at!)) continue
    // Nor past an owner whose members cannot be told, where another box has the name: it may be one of them.
    let isTold = true
    if (hasOther(tree, names[0]!, first.found)) for (let at = scope; isTold && at !== first.at; at = at?.parent) isTold = !inheritsUntold(tree, at!)
    if (isTold) return sysmlQualifiedName(names)
  }
  // From the top of the text: what a box's own header names inside it, say.
  return `$::${sysmlQualifiedName(path)}`
}

/** Its outline where it is not the one its metaclass gives it (a package's folder); none where it has none of its own but its metaclass gives one. */
const ownShape = (element: DiagramElement): string | undefined => {
  const given = sysmlShape(element.sysml)
  if (element.shape === undefined) return given !== undefined && canHaveShape(element.kind) ? SYSML_NO_SHAPE : undefined
  return element.shape !== given ? element.shape : undefined
}

/** Whether a box says something to C4 or the diagram that SysML has no word for: it gets a row of `DiagramBox`. */
function boxData(node: SysmlTreeNode, name: string): SysmlBoxData | undefined {
  const { element } = node
  const shape = ownShape(element)
  const icons = (element.icons ?? []).length > 0 ? element.icons!.join(' ') : undefined
  const plain =
    element.kind === 'box' && element.sysml !== undefined && element.description === undefined && element.technology === undefined && !element.external && element.instances === undefined &&
    element.fill === undefined && shape === undefined && icons === undefined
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
    ...(node.boundary && { role: node.enclosing ? ('enclosing' as const) : ('boundary' as const) }),
    ...(element.fill !== undefined && { fill: element.fill }),
    ...(shape !== undefined && { shape }),
    ...(icons !== undefined && { icons }),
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
  // A box of no name in its text (`decide;`), by the name the import gave it: `CheckFuel::decide`, a second one `CheckFuel::decide2`, past the names of its siblings.
  const ends = new Map<SysmlTreeNode, string>()
  for (const node of tree.order) {
    const metaclass = node.element.sysml?.metaclass
    if (node.parent === undefined || unnamed(node.parent)) continue
    const own = node.element.sysml?.origin
    const nameless = metaclass !== 'StartNode' && metaclass !== 'DoneNode' && own !== undefined && own.qualifiedName === undefined
    if (metaclass !== 'StartNode' && metaclass !== 'DoneNode' && !nameless) continue
    const parent = node.parent
    const base = `${sysmlTreeName(parent)}::${nameless ? node.element.name : metaclass === 'StartNode' ? 'start' : 'done'}`
    if (!nameless) {
      if (![...ends.values()].includes(base)) ends.set(node, base)
      continue
    }
    const taken = (name: string) => [...ends.values()].includes(name) || parent.children.some((other) => other !== node && !unnamed(other) && `${sysmlTreeName(parent)}::${other.element.name}` === name)
    let name = base
    for (let at = 2; taken(name); at++) name = `${base}${at}`
    ends.set(node, name)
  }
  const nameOf = (node: SysmlTreeNode) => (byIdentity ? sysmlIdentity(node) : (ends.get(node) ?? (unnamed(node) ? undefined : sysmlTreeName(node))))
  const places = diagram.layout?.boxes ?? {}
  const views: SysmlViewLayout[] = []
  const rowsOf = (nodes: SysmlTreeNode[]) =>
    nodes.flatMap((node) => {
      const place = ownOf(places, node.element.id)
      const name = nameOf(node)
      return place === undefined || name === undefined ? [] : [{ element: name, x: place.x, y: place.y, width: place.width, height: place.height }]
    })
  const top = rowsOf(tree.roots)
  if (top.length > 0 || diagram.title !== undefined) views.push({ view: diagram.title ?? '', boxes: top })
  for (const node of tree.order) {
    const name = nameOf(node)
    const rows = rowsOf(node.children)
    // The switch of the box around the view inside it (J96), where it is switched: a view of no cards too.
    const enclosing = node.boundary ? undefined : node.element.viewEnclosing
    if (name !== undefined && (rows.length > 0 || enclosing !== undefined)) views.push({ view: name, boxes: rows, ...(enclosing !== undefined && { enclosing }) })
  }
  // SysML v2's views (SysML 8/10), each by its qualified name.
  views.push(...sysmlViewLayouts(diagram.sysmlViews, tree, nameOf, byIdentity))
  const boxes = tree.order.flatMap((node) => {
    const name = nameOf(node)
    const data = name === undefined ? undefined : boxData(node, name)
    return data === undefined ? [] : [data]
  })
  const lines = diagram.relationships.flatMap((line: Relationship): SysmlLineData[] => {
    // A line of SysML is written by the text itself: a row only where it is drawn its own way.
    if (line.sysml !== undefined && line.colour === undefined && line.line === undefined) return []
    const [source, target] = [tree.nodes.get(line.from), tree.nodes.get(line.to)]
    const [from, to] = [source && nameOf(source), target && nameOf(target)]
    if (from === undefined || to === undefined) return []
    return [
      {
        source: from,
        target: to,
        ...(line.label !== undefined && { label: line.label }),
        ...(line.technology !== undefined && { technology: line.technology }),
        ...(line.sysml !== undefined && { metaclass: line.sysml.metaclass }),
        ...(line.colour !== undefined && { colour: line.colour }),
        ...(line.line !== undefined && { style: line.line }),
      },
    ]
  })
  // The lines of SysML after the plain ones, in an order of their own: the text writes them where
  // their boxes are, and reads them back in that order, not in the diagram's.
  const key = (line: SysmlLineData) => JSON.stringify([line.source, line.target, line.metaclass, line.label ?? '', line.colour ?? '', line.style ?? ''])
  const plain = lines.filter((line) => line.metaclass === undefined)
  const drawnOwnWay = lines.filter((line) => line.metaclass !== undefined).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
  lines.splice(0, lines.length, ...plain, ...drawnOwnWay)
  // A port of the compartment "ports" is written as a port, which the import reads as a box: a row says it is a row.
  // So is a parameter of the compartment "parameters", which the import reads as a pin (SysML 6/10).
  const rows = tree.order.flatMap((node): SysmlRowData[] => {
    const name = nameOf(node)
    if (name === undefined) return []
    return [
      ...(node.element.sysml?.ports ?? []).map((row) => ({ element: `${name}::${row.name}`, compartment: 'ports' as const })),
      ...(node.element.sysml?.parameters ?? []).map((row) => ({ element: `${name}::${row.name}`, compartment: 'parameters' as const })),
    ]
  })
  // A message of a sequence view of another kind than SysML's, asynchronous (SysML 7/10): by its owner and its place there.
  const messages: SysmlMessageData[] = []
  for (const [owner, written] of sysmlMessagesByOwner(sysmlSequences(diagram, tree))) {
    const sequence = owner === undefined ? '' : nameOf(owner)
    if (sequence === undefined) continue
    written.forEach((message, at) => {
      if (message.kind !== 'async') messages.push({ sequence, place: at + 1, kind: message.kind })
    })
  }
  return {
    views,
    ...((diagram.level !== 'context' || diagram.notation !== 'sysmlGeneral') && { view: { level: diagram.level, ...(diagram.notation !== undefined && { notation: diagram.notation }) } }),
    ...(boxes.length > 0 && { boxes }),
    ...(lines.length > 0 && { lines }),
    ...(rows.length > 0 && { rows }),
    ...(messages.length > 0 && { messages }),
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
