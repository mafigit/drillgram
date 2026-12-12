import { sysmlMultiplicity, sysmlName, writeSysmlMember } from './writer'
import { isJunctionStatement, junctionFlows, readInterconnection, sameEnd, stepsOf, writtenEnds } from './importInterconnection'
import { parseSysml } from './document'
import { INTERCONNECTION_DEFINITIONS, JUNCTION_END, JUNCTION_KEYWORD, isInterconnectionJunction, isInterconnectionLine } from '../interconnection'
import { isSysmlUsage, sameSysml } from '../model'
import { sysmlTree } from '../tree'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { SysmlJunctionFlow, SysmlLineFlow } from '../interconnection'
import type { Diagram, Relationship } from '../../diagram/model'

// The interconnection view written as SysML v2 text (SysML 4/10, #96), for the export (`export.ts`).
//
// - A connection, an interface, a binding or a flow is a statement in its context: the box nearest
//   above both of its ends (in neither of them), or the top of the text. Each end is a feature
//   chain from there down to its box, `powertrain.engine.fuelIn`; the chain the line kept from its
//   text (`sourceChain`, `targetChain`) where it still starts there and leads through the same
//   boxes, so a chain that goes on into a part's type (`engine.fuelIn`) is written as it came in.
// - A text imported is edited as the export edits it: a statement whose line is still there, the
//   same, stays as it is, byte for byte; one whose line is gone or was changed goes; a line new or
//   changed is a statement at the end of its context.
// - The junction of an n-ary connection is a box whose statement is `connection hub : Hub connect
//   (a.p, b.q, c.r);` in its owner, its context: an end for each of its lines, in their order
//   (`junctionStatement`). An imported one stays as written while it says the same ends; else it
//   is written anew in its place.

/** The boxes above a box, nearest first. */
const above = (node: SysmlTreeNode): SysmlTreeNode[] => {
  const list: SysmlTreeNode[] = []
  for (let at = node.parent; at !== undefined; at = at.parent) list.push(at)
  return list
}

/** Where a line between two boxes is written: the box nearest above both, in neither; undefined for the top of the text. */
export function interconnectionContext(tree: SysmlTree, line: Relationship): SysmlTreeNode | undefined {
  const [from, to] = [tree.nodes.get(line.from), tree.nodes.get(line.to)]
  if (from === undefined || to === undefined) return undefined
  const theirs = new Set(above(to))
  return above(from).find((node) => theirs.has(node))
}

/** The steps of a chain as written, each a plain name, `a.'b c'.d`; undefined for one qualified, from the top or conjugated. */
function writtenSteps(chain: string): string[] | undefined {
  const steps = chain.match(/'(?:[^'\\]|\\.)*'|[^.'\s]+/g)
  if (steps === null || steps.join('.') !== chain.trim()) return undefined
  if (steps.some((step) => step.includes(':') || step.includes('$') || step.includes('~'))) return undefined
  return steps
}

/** A step as the name it says: `'b c'` is `b c`. */
const unquoted = (step: string) => (/^'.*'$/.test(step) ? step.slice(1, -1).replace(/\\(.)/g, '$1') : step)

/**
 * The steps of a kept chain past its boxes, which went on into the last box's type (`engine.fuelIn`:
 * `fuelIn`), where the boxes are no longer the ones it names (a drawn model has no text that
 * renames its chains): past the end box's name, where it is still in the chain (an owner of it
 * renamed, or the box moved); else, the box renamed where it stands, past as many steps as there are
 * boxes, where the boxes above it are the same and that many steps do not name another box beside
 * it. None where that cannot be told: the box renamed and moved at once.
 */
function tailOf(steps: readonly string[], path: readonly SysmlTreeNode[]): string[] {
  const names = steps.map(unquoted)
  const end = path.at(-1)!.element.name
  if (names[path.length - 1] === end) return steps.slice(path.length)
  const at = names.indexOf(end)
  if (at !== -1) return steps.slice(at + 1)
  // Renamed where it stands: the boxes above it the same, and the step where it stood names no other box beside it (else it moved too).
  const above = path.slice(0, -1)
  const beside = (path.at(-1)!.parent?.children ?? []).map((node) => node.element.name)
  const stood = names[path.length - 1]
  return steps.length > path.length && above.every((node, index) => names[index] === node.element.name) && !beside.includes(stood!) ? steps.slice(path.length) : []
}

/**
 * An end of a line as a feature chain from its context: the one kept from the text where it still
 * fits, else the boxes' names, a `.` after a usage (a feature) and `::` after a package or a
 * definition (a namespace): `powertrain.engine.fuelIn`, `Engine::fuelIn`; then what the kept one
 * said past its boxes (`tailOf`).
 */
function endChain(context: SysmlTreeNode | undefined, end: SysmlTreeNode, kept: string | undefined): string {
  const path: SysmlTreeNode[] = []
  for (let at: SysmlTreeNode | undefined = end; at !== undefined && at !== context; at = at.parent) path.unshift(at)
  const steps = kept === undefined ? undefined : writtenSteps(kept)
  if (steps !== undefined && steps.length >= path.length && path.every((node, at) => unquoted(steps[at]!) === node.element.name)) return kept!
  const isFeature = (node: SysmlTreeNode) => node.element.sysml === undefined || isSysmlUsage(node.element.sysml.metaclass)
  const boxes = path.map((node, at) => `${at === 0 ? '' : isFeature(path[at - 1]!) ? '.' : '::'}${sysmlName(node.element.name)}`).join('')
  const tail = steps === undefined || path.length === 0 ? [] : tailOf(steps, path)
  return [boxes, ...tail].join('.')
}

const ENDS = new Set(['PortUsage', 'PartUsage', 'ItemUsage'])

/**
 * A member of a connection, interface or flow def as a fresh text writes it: a port, a part or an
 * item there is one of its ends, `end port supply : FuelPort;` (SysML 2.0 wants at least two). The
 * import reads `end port` as a port on the definition's border, as any port.
 */
export function asEnd(owner: SysmlTreeNode | undefined, node: SysmlTreeNode, description: SysmlMemberDescription): SysmlMemberDescription {
  const isEnd = (INTERCONNECTION_DEFINITIONS as readonly string[]).includes(owner?.element.sysml?.metaclass ?? '') && ENDS.has(node.element.sysml?.metaclass ?? 'PartUsage')
  return isEnd ? { kind: 'text', text: `end ${writeSysmlMember(description)}` } : description
}

/**
 * The names of a connection's own two ends, which a flow in its body names its ends by: those of
 * the connection def or interface def of that name the diagram draws, where it has two ends (its
 * ports and parts, as the export writes them); else `source` and `target`, SysML 2.0's.
 */
function connectionEnds(tree: SysmlTree, type: string | undefined): [string, string] {
  const definition = type === undefined ? undefined : tree.order.find((node) => (INTERCONNECTION_DEFINITIONS as readonly string[]).includes(node.element.sysml?.metaclass ?? '') && sysmlName(node.element.name) === type)
  const ends = (definition?.children ?? []).filter((child) => ENDS.has(child.element.sysml?.metaclass ?? 'PartUsage')).map((child) => sysmlName(child.element.name))
  return ends.length === 2 ? [ends[0]!, ends[1]!] : ['source', 'target']
}

/** A line of the interconnection view as its statement: `connect a.p to b.q;`, `flow of Fuel from a to b;`. */
/**
 * How a statement writes the flows its line carries: `checked`, each kept text with its names
 * following the line (`keptText`), else from its parts; `parts`, all from their parts;
 * `header`, none: the header alone, for a statement whose body stays (`editInterconnections`).
 */
export type CarriedFlows = 'checked' | 'parts' | 'header'

/**
 * A flow's kept text with its names following its line (`keptText`): each of its ends one of the
 * connection's own ends by name (`source.fuel`), after the line's name (`feed.source.fuel`, the name
 * the line has now written there), or a feature of one of the line's ends: as the statement writes
 * it now, or as the line's chain was written before a rename or a move (`b.y.gas` is `beta.y.gas`,
 * the end's steps written anew). Undefined where an end names none of those, a box gone or another
 * thing: then the flow is written from its parts.
 */
function keptText(text: string, line: Relationship, ends: readonly [string, string], names: readonly [string, string]): string | undefined {
  let references: SysmlTextReference[]
  try {
    references = (parseSysml(text).elements[0]?.references ?? []).filter((reference) => reference.role === 'end')
  } catch {
    return undefined
  }
  if (references.length !== 2) return undefined
  const label = line.label
  const before = [line.sysml?.sourceChain, line.sysml?.targetChain]
  const unquoted = (step: string) => step.replace(/^'(.*)'$/, '$1')
  const writtenAnew = (end: string): string | undefined => {
    const steps = stepsOf(end)
    if (steps[0] !== undefined && names.includes(unquoted(steps[0]))) return end
    // After a name, the line's own: its name now, or none.
    if (steps.length > 1 && names.includes(unquoted(steps[1]!))) return label === undefined ? steps.slice(1).join('.') : [sysmlName(label), ...steps.slice(1)].join('.')
    for (const [at, now] of ends.entries()) {
      if (sameEnd(end, now) && stepsOf(now).length <= steps.length) return end
      const was = before[at]
      if (was !== undefined && sameEnd(end, was) && stepsOf(was).length <= steps.length) return [...stepsOf(now), ...steps.slice(stepsOf(was).length)].join('.')
    }
    return undefined
  }
  let written = text
  for (const reference of [...references].sort((a, b) => b.span.start - a.span.start)) {
    const end = writtenAnew(reference.text)
    if (end === undefined) return undefined
    written = written.slice(0, reference.span.start) + end + written.slice(reference.span.end)
  }
  return written
}

/** A flow or a message a line carries, written from its parts between the connection's own ends: `flow of Fuel from source.self to target.self;`. */
function flowStatement(flow: SysmlLineFlow, names: readonly [string, string]): string {
  const ends = flow.kind === 'flow' ? names.map((name) => `${name}.self`) : names
  const [from, to] = flow.isReversed ? [ends[1], ends[0]] : ends
  const own = [flow.name === undefined ? undefined : sysmlName(flow.name), flow.type === undefined ? undefined : `: ${flow.type}`].filter((word) => word !== undefined).join(' ')
  const said = [own === '' ? undefined : own, flow.item === undefined ? undefined : `of ${flow.item}`].filter((word) => word !== undefined).join(' ')
  return said === '' ? `${flow.kind} ${from} to ${to};` : `${flow.kind} ${said} from ${from} to ${to};`
}

export function interconnectionStatement(tree: SysmlTree, line: Relationship, context = interconnectionContext(tree, line), carriedFlows: CarriedFlows = 'checked'): string {
  const sysml = line.sysml!
  const [from, to] = [tree.nodes.get(line.from)!, tree.nodes.get(line.to)!]
  const [a, b] = [endChain(context, from, sysml.sourceChain), endChain(context, to, sysml.targetChain)]
  const declaration = [line.label === undefined ? undefined : sysmlName(line.label), sysml.type === undefined ? undefined : `: ${sysml.type}`].filter((word) => word !== undefined).join(' ')
  const declared = declaration === '' ? '' : `${declaration} `
  // The flows and messages it carries, in its body: each as it was written, else from its parts
  // between the connection's own ends, as SysML 2.0 wants a feature of the connection there; a
  // flow's end is a feature of that end, which carries the item (the pilot wants two steps): the end
  // itself, `source.self`, as every element has `self`.
  const names = connectionEnds(tree, sysml.type)
  const carried = (carriedFlows === 'header' ? [] : (sysml.flows ?? [])).map((flow) => {
    const kept = flow.text !== undefined && carriedFlows === 'checked' ? keptText(flow.text, line, [a, b], names) : undefined
    return kept ?? flowStatement(flow, names)
  })
  const end = carried.length === 0 ? ';' : ` {\n${carried.map((text) => `    ${text.replace(/\r\n?|\n/g, '\n    ')}`).join('\n')}\n}`
  switch (sysml.metaclass) {
    case 'InterfaceUsage':
      return `${declaration === '' ? `interface ${a} to ${b}` : `interface ${declared}connect ${a} to ${b}`}${end}`
    case 'BindingConnectorAsUsage':
      return line.label === undefined ? `bind ${a} = ${b};` : `binding ${sysmlName(line.label)} bind ${a} = ${b};`
    case 'FlowUsage':
    case 'SuccessionFlowUsage': {
      const keyword = sysml.metaclass === 'FlowUsage' ? 'flow' : 'succession flow'
      const item = sysml.item === undefined ? '' : `of ${sysml.item} `
      return declaration === '' && item === '' ? `${keyword} ${a} to ${b};` : `${keyword} ${declared}${item}from ${a} to ${b};`
    }
    default:
      return `${declaration === '' ? `connect ${a} to ${b}` : `connection ${declared}connect ${a} to ${b}`}${end}`
  }
}

/** The lines from a junction to its ends, in their order. */
const junctionLinesOf = (tree: SysmlTree, lines: readonly Relationship[], junction: SysmlTreeNode) =>
  lines.filter((line) => line.from === junction.element.id && line.sysml?.metaclass === JUNCTION_END && tree.nodes.has(line.to))

/** The ends of a junction as the text writes them: a chain from the junction's owner, its context, to each end's box. */
function junctionChains(tree: SysmlTree, lines: readonly Relationship[], junction: SysmlTreeNode): string[] {
  return junctionLinesOf(tree, lines, junction).map((line) => endChain(junction.parent, tree.nodes.get(line.to)!, line.sysml!.targetChain))
}

/** The ends of a junction as the text writes them, each with its multiplicity and name: `[1] s ::> a.x`. */
function junctionEndsOf(tree: SysmlTree, lines: readonly Relationship[], junction: SysmlTreeNode): WrittenEndText[] {
  return junctionLinesOf(tree, lines, junction).map((line) => ({
    chain: endChain(junction.parent, tree.nodes.get(line.to)!, line.sysml!.targetChain),
    ...(line.label !== undefined && { name: line.label }),
    ...(line.sysml!.multiplicity !== undefined && { multiplicity: line.sysml!.multiplicity }),
  }))
}

interface WrittenEndText {
  chain: string
  name?: string
  multiplicity?: string
}

const endText = (end: WrittenEndText) => `${end.multiplicity === undefined ? '' : `${sysmlMultiplicity(end.multiplicity)} `}${end.name === undefined ? '' : `${sysmlName(end.name)} ::> `}${end.chain}`

/** Whether a junction's name is one of its own: one named by its keyword alone has none. */
const ownName = (junction: SysmlTreeNode) => isInterconnectionJunction(junction.element.sysml?.metaclass) && junction.element.name !== JUNCTION_KEYWORD[junction.element.sysml.metaclass]

/** The flows a junction carries that run between two of the ends it has now, by their names: a flow never names what is gone. */
function junctionFlowsNow(tree: SysmlTree, lines: readonly Relationship[], junction: SysmlTreeNode): SysmlJunctionFlow[] {
  const names = new Set(junctionLinesOf(tree, lines, junction).flatMap((line) => line.label ?? []))
  return (junction.element.sysml?.flows ?? []).filter((flow) => names.has(flow.from) && names.has(flow.to) && flow.from !== flow.to)
}

/** A flow a junction carries, written from its parts between its ends by their names: `flow of Fuel from s.self to d.self;`. */
function junctionFlowStatement(flow: SysmlJunctionFlow): string {
  const { from, to, text: _text, ...parts } = flow
  return flowStatement(parts, [sysmlName(from), sysmlName(to)])
}

/**
 * A flow a junction carries as its statement: its text where that still names the junction's ends by
 * their names (also after the junction's name, as it is now); else from its parts.
 */
function junctionFlowText(flow: SysmlJunctionFlow, junction: SysmlTreeNode): string {
  if (flow.text === undefined) return junctionFlowStatement(flow)
  try {
    const element = parseSysml(`connection ${ownName(junction) ? sysmlName(junction.element.name) : 'junction'} connect (${sysmlName(flow.from)} ::> a, ${sysmlName(flow.to)} ::> b, c) {\n    ${flow.text}\n}`).elements[0]!
    const read = junctionFlows(element)?.[0]
    if (read !== undefined && read.from === flow.from && read.to === flow.to) return flow.text
  } catch {
    // Not readable as a flow of the junction: written from its parts.
  }
  return junctionFlowStatement(flow)
}

/**
 * The statement of a junction, an n-ary connection or interface (SysML 4/10), `connection hub[2] :
 * Hub connect ([1] s ::> a.p, d ::> b.q, c.r) { flow of Fuel from s.self to d.self; }`; undefined for
 * a box that is no junction.
 */
export function junctionStatement(tree: SysmlTree, lines: readonly Relationship[], junction: SysmlTreeNode): string | undefined {
  const sysml = junction.element.sysml
  if (sysml === undefined || !isInterconnectionJunction(sysml.metaclass)) return undefined
  const ends = junctionEndsOf(tree, lines, junction)
  const multiplicity = sysml.multiplicity === undefined ? '' : sysmlMultiplicity(sysml.multiplicity)
  const name = ownName(junction) ? sysmlName(junction.element.name) : undefined
  // Its multiplicity after its name, as the Release writes a usage's (`hub[2] : Hub`).
  const declaration = [name === undefined ? (multiplicity === '' ? undefined : multiplicity) : `${name}${multiplicity}`, sysml.type === undefined ? undefined : `: ${sysml.type}`].filter((word) => word !== undefined).join(' ')
  const keyword = sysml.metaclass === 'InterfaceUsage' ? 'interface' : 'connection'
  // Fewer than two ends cannot be written as connected (SysML 2.0's grammar wants two): the declaration alone.
  if (ends.length < 2) return declaration === '' ? `${keyword};` : `${keyword} ${declaration};`
  const carried = junctionFlowsNow(tree, lines, junction).map((flow) => junctionFlowText(flow, junction))
  const body = carried.length === 0 ? ';' : ` {\n${carried.map((text) => `    ${text}`).join('\n')}\n}`
  const written = `(${ends.map(endText).join(', ')})`
  if (declaration === '') return keyword === 'interface' ? `interface ${written}${body}` : `connect ${written}${body}`
  return `${keyword} ${declaration} connect ${written}${body}`
}

/** Whether a line is one of the interconnection view's, between two boxes the text writes. */
const isWritten = (tree: SysmlTree, line: Relationship) => isInterconnectionLine(line.sysml?.metaclass) && tree.nodes.has(line.from) && tree.nodes.has(line.to)

/** The statements a box (undefined: the top of the text) holds for the lines written in it, as members of a fresh text. */
export function interconnectionMembers(tree: SysmlTree, lines: readonly Relationship[], context: SysmlTreeNode | undefined): SysmlMemberDescription[] {
  return lines.filter((line) => isWritten(tree, line) && interconnectionContext(tree, line) === context).map((line) => ({ kind: 'text', text: interconnectionStatement(tree, line, context) }))
}

/** What the export's edit of an imported text gives the interconnection view's step. */
export interface InterconnectionEdits {
  document: SysmlTextDocument
  editor: SysmlTextEditor
  tree: SysmlTree
  /** The box of the diagram that is the box the import read of an element of the text now; undefined for none. */
  nodeOf: (element: SysmlTextElement) => SysmlTreeNode | undefined
  lines: readonly Relationship[]
  /** The id the import gave the box of an element of the text; undefined for an element that is no box. */
  baseId: (element: SysmlTextElement) => string | undefined
  /** The id of the box of the diagram that is that box now; undefined where it is gone. */
  nowId: (baseId: string) => string | undefined
  /** Whether a statement there is read by the import: at the top, or in a box, not inside kept text. */
  isRead: (element: SysmlTextElement) => boolean
  /** Where in the text a box of the diagram is now. */
  handleOf: (node: SysmlTreeNode) => SysmlEditTarget | undefined
  /** Where a member goes at the top of the text: before the layout's package. */
  atTop: () => SysmlPlace
  guarded: (what: string, edit: () => void) => void
}

/**
 * The statements of an imported text against the lines of its diagram: one that still says a line
 * of the diagram, the same, stays; the others go; each line no statement says is written in its
 * context, at its end.
 */
export function editInterconnections(edits: InterconnectionEdits): void {
  const { document, editor, tree, guarded } = edits
  const left = new Set(edits.lines.filter((line) => isWritten(tree, line)))
  const stale: { element: SysmlTextElement; read: NonNullable<ReturnType<typeof readInterconnection>> }[] = []
  for (const element of document.all()) {
    if (!isInterconnectionLine(element.metaclass) || !edits.isRead(element)) continue
    // A flow a junction carries is the junction's (`editJunctions`), even one that names it (`hub.s.fuel`).
    if (element.owner !== undefined && isJunctionStatement(element.owner)) continue
    const read = readInterconnection(element, document, edits.baseId)
    // Kept text: what a line has no place for.
    if (read === undefined) continue
    const [from, to] = [edits.nowId(read.from), edits.nowId(read.to)]
    const same = [...left].find((line) => line.from === from && line.to === to && line.label === read.label && sameSysml(line.sysml, read.sysml))
    if (from !== undefined && to !== undefined && same !== undefined) {
      left.delete(same)
      continue
    }
    stale.push({ element, read })
  }
  for (const { element, read } of stale) {
    // A line that still runs between the same boxes and carries flows kept from this statement's
    // body, or says the same but for its flows: this statement, edited in its place. Its header is
    // written anew where the line changed, its body stays, so the names of its flows follow renames
    // and moves as the text's other names do (`keepNamesFound`); then only the flows that changed.
    const texts = new Set((read.sysml.flows ?? []).flatMap((flow) => flow.text ?? []))
    const kept = (line: Relationship) => (line.sysml?.flows ?? []).flatMap((flow) => flow.text ?? [])
    const between = (one: Relationship) => one.from === edits.nowId(read.from) && one.to === edits.nowId(read.to)
    const line =
      [...left].find((one) => between(one) && kept(one).length > 0 && kept(one).every((text) => texts.has(text))) ??
      [...left].find((one) => between(one) && sameHeader(one, read))
    if (line === undefined) {
      guarded('A connection', () => editor.removeMember(element))
      continue
    }
    left.delete(line)
    const context = interconnectionContext(tree, line)
    const owner = context === undefined ? undefined : edits.handleOf(context)
    if ((element.owner === undefined ? undefined : edits.nodeOf(element.owner)) !== context) {
      guarded('A connection', () => editor.moveMember(element, owner, context === undefined ? edits.atTop() : {}))
    }
    // It carries none now: the statement without a body, in its place.
    if ((line.sysml!.flows ?? []).length === 0) {
      guarded('A connection', () => editor.replaceMember(element, interconnectionStatement(tree, line, context, 'parts')))
      continue
    }
    if (!sameHeader(line, read)) guarded('A connection', () => editor.replaceHeader(element, interconnectionStatement(tree, line, context, 'header')))
    const names = connectionEnds(tree, line.sysml!.type)
    guarded('A connection', () => editCarried(editor, element, read.sysml.flows ?? [], line.sysml!.flows ?? [], (flow) => flowStatement(flow, names)))
  }
  for (const line of left) {
    const context = interconnectionContext(tree, line)
    const owner = context === undefined ? undefined : edits.handleOf(context)
    // Its flows' kept texts named the ends of a line it no longer is: they are written from their parts.
    guarded('A connection', () => editor.addMember(owner, interconnectionStatement(tree, line, context, 'parts'), context === undefined ? edits.atTop() : {}))
  }
  editJunctions(edits)
}

/** Whether a line says what a statement read says, but for the flows it carries. */
function sameHeader(line: Relationship, read: { label?: string; sysml: Relationship['sysml'] & object }): boolean {
  const { flows: _now, ...now } = line.sysml ?? { metaclass: '' }
  const { flows: _was, ...was } = read.sysml
  return line.label === read.label && sameSysml(now, was)
}

/** What a flow says, without the text it was read from. */
const flowParts = ({ text: _text, ...parts }: SysmlLineFlow | SysmlJunctionFlow) => JSON.stringify(parts)

/**
 * The body of a statement edited to carry a line's flows, written back minimally: a member that
 * still says a flow (its text kept, or the same parts, as an agent gives them back without their
 * texts) stays as it is; a flow edited takes the place of one that went between the same two kept
 * ones, the others go; a flow new there is written before the next one kept, or at the end.
 */
function editCarried<Flow extends SysmlLineFlow | SysmlJunctionFlow>(editor: SysmlTextEditor, element: SysmlTextElement, read: readonly Flow[], flows: readonly Flow[], write: (flow: Flow) => string): void {
  const members = element.members
  const memberOf: (number | undefined)[] = flows.map(() => undefined)
  const used = new Set<number>()
  const match = (fits: (flow: SysmlLineFlow, was: SysmlLineFlow) => boolean) =>
    flows.forEach((flow, at) => {
      if (memberOf[at] !== undefined) return
      const found = read.findIndex((was, index) => !used.has(index) && fits(flow, was))
      if (found >= 0) (memberOf[at] = found, used.add(found))
    })
  match((flow, was) => flow.text !== undefined && flow.text === was.text && flowParts(flow) === flowParts(was))
  match((flow, was) => flowParts(flow) === flowParts(was))
  // The members that went, each in the gap after as many kept ones as stand before it in the text.
  const gapOfMember = (index: number) => [...used].filter((one) => one < index).length
  const gone = members.map((_, index) => index).filter((index) => !used.has(index))
  let keptSoFar = 0
  flows.forEach((flow, at) => {
    if (memberOf[at] !== undefined) return void keptSoFar++
    const text = write(flow)
    const slot = gone.findIndex((index) => gapOfMember(index) === keptSoFar)
    if (slot >= 0) {
      editor.replaceMember(members[gone[slot]!]!, text)
      gone.splice(slot, 1)
      return
    }
    const next = memberOf.slice(at + 1).find((index) => index !== undefined)
    editor.addMember(element, text, next === undefined ? {} : { before: members[next]! })
  })
  for (const index of gone) editor.removeMember(members[index]!)
}

/**
 * The junctions of an imported text: one whose ends, as the export would write them now, are those
 * written, and which still has a name where it had one, stays as it is (its name and type are the
 * box's, edited as any box's); another is written anew in its place, its ends from its lines.
 */
function editJunctions(edits: InterconnectionEdits): void {
  const { document, editor, tree, guarded } = edits
  for (const element of document.all()) {
    if (!isJunctionStatement(element) || !edits.isRead(element)) continue
    const node = edits.nodeOf(element)
    if (node === undefined) continue
    const written = writtenEnds(element)
    const now = junctionEndsOf(tree, edits.lines, node)
    const named = element.name !== undefined
    const type = element.references.find((reference) => reference.role === 'typing')?.text
    // Its own multiplicity is the box's, written in place as any usage's (`setMultiplicity`).
    const sameEnds = now.length === written.length && now.every((end, at) => end.chain === written[at]!.chain && end.name === written[at]!.name && end.multiplicity === written[at]!.multiplicity)
    const header = named === ownName(node) && type === node.element.sysml?.type && sameEnds
    const [was, flows] = [junctionFlows(element) ?? [], junctionFlowsNow(tree, edits.lines, node)]
    const same = flows.length === was.length && flows.every((flow, at) => flowParts(flow) === flowParts(was[at]!))
    if (header && same) continue
    const label = `"${node.element.name}"`
    // It carries none now, or had no body to keep, or has too few ends: written anew in its place.
    if (flows.length === 0 || element.members.length === 0 || now.length < 2) {
      guarded(label, () => editor.replaceMember(element, junctionStatement(tree, edits.lines, node)!))
      continue
    }
    if (!header) guarded(label, () => editor.replaceHeader(element, junctionStatement(tree, edits.lines, node)!))
    guarded(label, () => editCarried(editor, element, was, flows, junctionFlowStatement))
  }
}

/**
 * A diagram read from a text, its lines without the chains the export writes by itself from where
 * their boxes are: a model drawn, written and read again is the model drawn (`readSysmlFormat`).
 */
export function withoutWrittenChains(diagram: Diagram): Diagram {
  const tree = sysmlTree(diagram)
  return {
    ...diagram,
    relationships: diagram.relationships.map((line) => {
      // A junction's end: its chain, where the export writes it by itself.
      const junction = line.sysml?.metaclass === JUNCTION_END ? tree.nodes.get(line.from) : undefined
      if (junction !== undefined && tree.nodes.has(line.to) && line.sysml!.targetChain === endChain(junction.parent, tree.nodes.get(line.to)!, undefined)) {
        const { targetChain: _chain, ...rest } = line.sysml!
        return { ...line, sysml: rest }
      }
      if (!isWritten(tree, line)) return line
      const context = interconnectionContext(tree, line)
      const { sourceChain, targetChain, ...rest } = line.sysml!
      return {
        ...line,
        sysml: {
          ...rest,
          ...(sourceChain !== undefined && sourceChain !== endChain(context, tree.nodes.get(line.from)!, undefined) && { sourceChain }),
          ...(targetChain !== undefined && targetChain !== endChain(context, tree.nodes.get(line.to)!, undefined) && { targetChain }),
        },
      }
    }),
  }
}
