import { nameIn } from './exportRequirements'
import { exposedBy, isSysmlViewElement } from './importViews'
import { sysmlName } from './writer'
import { sysmlViewWritten } from '../viewData'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { SysmlDiagramView } from '../viewData'
import type { Diagram } from '../../diagram/model'

// SysML v2's views written as text (SysML 8/10, #100), for the export (`export.ts`).
//
// - Fresh: `view v : T { expose a; expose b; filter f; satisfy …; render r; … }` in the box that owns
//   it, else at the top; an `expose` for each box on the view, named from where the view stands.
// - Into an imported text, a view is edited in place: renamed, its `expose`s changed only where the
//   boxes on it changed (an `expose` that brings only boxes still on the view stays as written, the
//   others go, and the boxes not brought by one get an `expose` each after the last one), its
//   rendering and type set anew when its notation changed. A view gone is taken out, a view new is
//   written in its owner. What else it says (its filters, viewpoints, the rest) stays as written.

/** The views of the diagram a tree was made of, for the fresh text. */
const VIEWS = new WeakMap<SysmlTree, readonly SysmlDiagramView[]>()

/** Notes the views of a diagram with its tree, for `viewMembers`. */
export function rememberViews(tree: SysmlTree, diagram: Diagram): void {
  VIEWS.set(tree, diagram.sysmlViews ?? [])
}

/** A view as its fresh text writes it, in its owner. */
function viewText(tree: SysmlTree, owner: SysmlTreeNode | undefined, view: SysmlDiagramView): string {
  const { render, type } = sysmlViewWritten(view.sysml, view.notation)
  const body = [
    ...view.exposes.filter((id) => tree.nodes.has(id)).map((id) => `expose ${nameIn(tree, owner, id)};`),
    ...(view.sysml.filters ?? []).map((filter) => `filter ${filter};`),
    ...(view.sysml.viewpoints ?? []),
    ...(render !== undefined ? [`render ${render};`] : []),
    ...(view.sysml.unmapped ?? []),
  ]
  const header = `${view.sysml.metaclass === 'ViewDefinition' ? 'view def' : 'view'} ${sysmlName(view.name)}${type !== undefined ? ` : ${type}` : ''}`
  if (body.length === 0) return `${header};`
  const indented = body.map((text) => text.split('\n').map((line) => (line === '' ? line : `    ${line}`)).join('\n'))
  return [`${header} {`, ...indented, '}'].join('\n')
}

/** The views a box owns (undefined: the top of the text), as members of a fresh text. */
export function viewMembers(tree: SysmlTree, owner: SysmlTreeNode | undefined): SysmlMemberDescription[] {
  const ownerId = owner?.element.id
  return (VIEWS.get(tree) ?? []).filter((view) => view.owner === ownerId).map((view) => ({ kind: 'text', text: viewText(tree, owner, view) }))
}

/** What the edit of an imported text needs of the export. */
export interface ViewEdit {
  document: SysmlTextDocument
  editor: SysmlTextEditor
  tree: SysmlTree
  /** The id of the text the diagram was read from. */
  source: string
  /** The views of the text as the import reads them, and those of the diagram now. */
  base: readonly SysmlDiagramView[]
  now: readonly SysmlDiagramView[]
  /** The element of the text at a path of member indexes. */
  at: (path: number[]) => SysmlTextElement | undefined
  /** The id a box of the text has in the diagram now: undefined for an element that is no box, null for a box gone. */
  boxNow: (element: SysmlTextElement | undefined) => string | null | undefined
  /** The id a box the import read has in the diagram now; undefined for one gone. */
  idNow: (baseId: string) => string | undefined
  handle: (node: SysmlTreeNode) => SysmlEditTarget | undefined
  atTop: () => SysmlPlace
  guarded: (what: string, edit: () => void) => void
}

const key = (view: SysmlDiagramView) => view.sysml.origin?.path.join('.')

/** The views of an imported text, edited (see above). */
export function editSysmlViews(edit: ViewEdit): void {
  const { editor, tree } = edit
  const base = new Map(edit.base.map((view) => [key(view)!, view]))
  const kept = new Set<string>()
  for (const view of edit.now) {
    const was = view.sysml.origin?.source === edit.source ? base.get(key(view)!) : undefined
    const text = was === undefined ? undefined : edit.at(view.sysml.origin!.path)
    const owner = view.owner === undefined ? undefined : tree.nodes.get(view.owner)
    if (was === undefined || text === undefined || !isSysmlViewElement(text)) {
      // New: written in its owner, else at the top.
      const target = owner === undefined ? undefined : edit.handle(owner)
      edit.guarded(`The view "${view.name}"`, () => editor.addMember(target, viewText(tree, owner, view), target === undefined ? edit.atTop() : {}))
      continue
    }
    kept.add(key(view)!)
    const label = `The view "${view.name}"`
    if (view.name !== was.name) edit.guarded(label, () => editor.rename(text, view.name))
    editExposes(edit, view, was, text, owner)
    const [written, before] = [sysmlViewWritten(view.sysml, view.notation), sysmlViewWritten(was.sysml, was.notation)]
    if (written.type !== before.type) edit.guarded(label, () => editor.setReferences(text, 'typing', written.type === undefined ? [] : [written.type]))
    if (written.render !== before.render) {
      const rendered = text.members.find((member) => member.metaclass === 'RenderingUsage' && member.membership === 'render')
      if (rendered !== undefined) edit.guarded(label, () => editor.removeMember(rendered))
      if (written.render !== undefined) edit.guarded(label, () => editor.addMember(text, `render ${written.render};`))
    }
  }
  for (const [at, view] of base) {
    if (kept.has(at)) continue
    const text = edit.at(view.sysml.origin!.path)
    if (text !== undefined) edit.guarded(`The view "${view.name}"`, () => editor.removeMember(text))
  }
}

/** A view's `expose`s, changed only where the boxes on it changed. */
function editExposes(edit: ViewEdit, view: SysmlDiagramView, was: SysmlDiagramView, text: SysmlTextElement, owner: SysmlTreeNode | undefined): void {
  const before = new Set(was.exposes.flatMap((id) => edit.idNow(id) ?? []))
  const now = new Set(view.exposes.filter((id) => edit.tree.nodes.has(id)))
  if (before.size === now.size && [...now].every((id) => before.has(id))) return
  const label = `The view "${view.name}"`
  const exposes = text.members.filter((member) => member.metaclass === 'Expose')
  const covered = new Set<string>()
  for (const expose of exposes) {
    const brought = exposedBy(edit.document, expose).map((element) => edit.boxNow(element))
    const boxes = brought.filter((id): id is string | null => id !== undefined)
    // A name of no box (the standard library's) stays.
    if (boxes.length === 0) continue
    if (boxes.every((id) => id !== null && now.has(id))) {
      for (const id of boxes) covered.add(id!)
      continue
    }
    edit.guarded(label, () => editor(edit).removeMember(expose))
  }
  // After the last expose, before what follows it; at the end when nothing does.
  const members = text.members
  const last = exposes.at(-1)
  const next = last === undefined ? members.find((member) => member.metaclass !== 'Documentation') : members.slice(members.indexOf(last) + 1).find((member) => member.metaclass !== 'Expose')
  for (const id of view.exposes) {
    if (covered.has(id) || !now.has(id)) continue
    edit.guarded(label, () => editor(edit).addMember(text, `expose ${nameIn(edit.tree, owner, id)};`, next === undefined ? {} : { before: next }))
  }
}

const editor = (edit: ViewEdit) => edit.editor
