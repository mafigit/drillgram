import { sysmlName, writeSysmlMember } from './writer'
import { readInterconnection } from './importInterconnection'
import { INTERCONNECTION_DEFINITIONS, isInterconnectionLine } from '../interconnection'
import { isSysmlUsage, sameSysml } from '../model'
import { sysmlTree } from '../tree'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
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

/** A line of the interconnection view as its statement: `connect a.p to b.q;`, `flow of Fuel from a to b;`. */
export function interconnectionStatement(tree: SysmlTree, line: Relationship, context = interconnectionContext(tree, line)): string {
  const sysml = line.sysml!
  const [from, to] = [tree.nodes.get(line.from)!, tree.nodes.get(line.to)!]
  const [a, b] = [endChain(context, from, sysml.sourceChain), endChain(context, to, sysml.targetChain)]
  const declaration = [line.label === undefined ? undefined : sysmlName(line.label), sysml.type === undefined ? undefined : `: ${sysml.type}`].filter((word) => word !== undefined).join(' ')
  const declared = declaration === '' ? '' : `${declaration} `
  switch (sysml.metaclass) {
    case 'InterfaceUsage':
      return declaration === '' ? `interface ${a} to ${b};` : `interface ${declared}connect ${a} to ${b};`
    case 'BindingConnectorAsUsage':
      return line.label === undefined ? `bind ${a} = ${b};` : `binding ${sysmlName(line.label)} bind ${a} = ${b};`
    case 'FlowUsage':
    case 'SuccessionFlowUsage': {
      const keyword = sysml.metaclass === 'FlowUsage' ? 'flow' : 'succession flow'
      const item = sysml.item === undefined ? '' : `of ${sysml.item} `
      return declaration === '' && item === '' ? `${keyword} ${a} to ${b};` : `${keyword} ${declared}${item}from ${a} to ${b};`
    }
    default:
      return declaration === '' ? `connect ${a} to ${b};` : `connection ${declared}connect ${a} to ${b};`
  }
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
  for (const element of document.all()) {
    if (!isInterconnectionLine(element.metaclass) || !edits.isRead(element)) continue
    const read = readInterconnection(element, document, edits.baseId)
    // Kept text: what a line has no place for.
    if (read === undefined) continue
    const [from, to] = [edits.nowId(read.from), edits.nowId(read.to)]
    const same = [...left].find((line) => line.from === from && line.to === to && line.label === read.label && sameSysml(line.sysml, read.sysml))
    if (from !== undefined && to !== undefined && same !== undefined) {
      left.delete(same)
      continue
    }
    guarded('A connection', () => editor.removeMember(element))
  }
  for (const line of left) {
    const context = interconnectionContext(tree, line)
    const owner = context === undefined ? undefined : edits.handleOf(context)
    guarded('A connection', () => editor.addMember(owner, interconnectionStatement(tree, line, context), context === undefined ? edits.atTop() : {}))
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
