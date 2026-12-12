import { featureIn, nameIn, ownerOf } from './exportRequirements'
import { isAllocationStatement, readAllocation } from './importAllocation'
import { sysmlName } from './writer'
import { isAllocationLine } from '../allocation'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { Relationship } from '../../diagram/model'

// Allocations written as SysML v2 text (SysML 8/10, #100), for the export (`export.ts`). A drawn
// model is written fresh; an imported text is edited only where the workspace differs from what the
// import reads of it.
//
// - An allocation is `allocate a to b;`, with its name and type `allocation torque : T allocate a
//   to b;`, in the innermost box around both ends, else at the top; an end is named through the
//   usages it is nested in with dots (`logical.sensing`), as SysML wants an accessible feature, or
//   by the chain it was read with.
// - An allocation def is `allocation def L2P { end logical : L; end physical : P; }`, where its
//   lines' ends are; an end the line names not has no name (`end : L;`), as SysML writes one: SysML
//   2.0 makes it redefine the end at its place of the def it specializes, Allocations::Allocation's
//   `source` or `target` (KerML's rule that end features redefine by position).
// - Edited: a statement whose lines are all still there stays as written; one whose own line
//   changed is written anew where it stood, one whose line is gone is taken out; a line new is a
//   statement in its owner. What was nested in a statement written anew or taken out and is still
//   there is written anew too.

const isAllocation = (line: Relationship) => isAllocationLine(line.sysml?.metaclass)

/** A line of allocation as its statement writes it, in an owner. */
function statementText(tree: SysmlTree, owner: SysmlTreeNode | undefined, line: Relationship): string {
  const sysml = line.sysml!
  if (sysml.metaclass === 'AllocationDefinition') {
    // An end of no name, as SysML writes one (`end : Wheel[1];`): it redefines Allocations::Allocation's `source` or `target` by its place.
    const end = (name: string | undefined, id: string) => `    end ${name === undefined ? '' : `${sysmlName(name)} `}: ${nameIn(tree, owner, id)};`
    return [`allocation def ${sysmlName(line.label ?? 'Allocation')} {`, end(sysml.sourceEnd, line.from), end(sysml.targetEnd, line.to), '}'].join('\n')
  }
  const source = sysml.sourceChain ?? featureIn(tree, owner, line.from)
  const target = sysml.targetChain ?? featureIn(tree, owner, line.to)
  const declared = [line.label !== undefined ? sysmlName(line.label) : undefined, sysml.type !== undefined ? `: ${sysml.type}` : undefined].filter((word) => word !== undefined)
  return `${declared.length > 0 ? `allocation ${declared.join(' ')} ` : ''}allocate ${source} to ${target};`
}

/** The lines of allocation whose statements stand in an owner (undefined: the top), as members of a fresh text. */
export function allocationStatements(tree: SysmlTree, owner: SysmlTreeNode | undefined, lines: Relationship[]): SysmlMemberDescription[] {
  return lines
    .filter((line) => isAllocation(line) && tree.nodes.has(line.from) && tree.nodes.has(line.to) && ownerOf(tree, line) === owner)
    .map((line) => ({ kind: 'text', text: statementText(tree, owner, line) }))
}

/** What the edit of an imported text needs of the export. */
export interface AllocationEdit {
  document: SysmlTextDocument
  editor: SysmlTextEditor
  tree: SysmlTree
  lines: Relationship[]
  /** Whether an element of the text is one the import read as a box. */
  isBoxText: (element: SysmlTextElement) => boolean
  /** The id a box of the text has in the diagram now: undefined for an element that is no box, null for a box gone. */
  boxNow: (element: SysmlTextElement | undefined) => string | null | undefined
  /** Where a box of the diagram is in the edited text. */
  handle: (node: SysmlTreeNode) => SysmlEditTarget | undefined
  /** Where a member goes at the top of the text: before the layout's package. */
  atTop: () => SysmlPlace
  guarded: (what: string, edit: () => void) => void
}

const same = (a: Relationship, b: Relationship) => a.from === b.from && a.to === b.to && a.label === b.label && JSON.stringify(a.sysml) === JSON.stringify(b.sysml)

/** The statements of allocation in an imported text, edited (see above), and the lines new written in their owners. */
export function editAllocations(edit: AllocationEdit): void {
  const { document, editor, tree, lines } = edit
  const wanted = lines.filter((line) => isAllocation(line) && tree.nodes.has(line.from) && tree.nodes.has(line.to))
  const left = new Set(wanted)
  // A box gone is named so that no line is found for it.
  const boxOf = (element: SysmlTextElement) => {
    const now = edit.boxNow(element)
    return now === null ? `#gone:${element.span.start}` : now
  }
  /** A statement and those nested in it: each kept, written anew in its place, or taken out. */
  const visit = (element: SysmlTextElement) => {
    const read = readAllocation(element, document, boxOf)
    if (read === undefined) return
    const own = read[0]!
    const kept = [...left].find((line) => same(line, own))
    if (kept !== undefined) {
      left.delete(kept)
      for (const member of element.members) visit(member)
      return
    }
    // Its own line changed: written anew where it stood (without what was nested in it, which is written anew where it goes).
    const changed = own.sysml?.metaclass === 'AllocationUsage' || own.sysml?.metaclass === 'AllocationDefinition' ? [...left].find((line) => line.from === own.from && line.to === own.to && line.sysml?.metaclass === own.sysml?.metaclass) : undefined
    if (changed !== undefined) {
      left.delete(changed)
      const ownerNode = ownerOf(tree, changed)
      edit.guarded('An allocation', () => editor.addMember(element.owner, statementText(tree, ownerNode, changed), { before: element }))
    }
    edit.guarded('An allocation', () => editor.removeMember(element))
  }
  for (const element of document.all()) {
    // Those the import read: at the top of the file or in a box, not inside kept text; nested ones by their statement.
    if (!isAllocationStatement(element) || (element.owner !== undefined && !edit.isBoxText(element.owner))) continue
    visit(element)
  }
  const byOwner = new Map<SysmlTreeNode | undefined, Relationship[]>()
  for (const line of wanted) {
    if (!left.has(line)) continue
    const owner = ownerOf(tree, line)
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), line])
  }
  for (const [owner, here] of byOwner) {
    const target = owner === undefined ? undefined : edit.handle(owner)
    for (const line of here) edit.guarded('An allocation', () => editor.addMember(target, statementText(tree, owner, line), target === undefined ? edit.atTop() : {}))
  }
}
