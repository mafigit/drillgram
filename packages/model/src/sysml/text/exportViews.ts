import { nameIn } from './exportRequirements'
import { aliasText, exposingSubviews, filtered, filtersOfTexts, inheritedFilters, isPlainAlias, isSysmlViewElement, ownFilters, shownBy, viewFiltersOf } from './importViews'
import { sysmlComment, sysmlName } from './writer'
import { samePlace } from './filterContext'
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
// - A box added by hand that the view's own filters leave out would drop off at the next import:
//   SysML 2.0 applies a view's filters to every element its exposes bring (`exposedElement`, its
//   `viewCondition`s), and an expose of its own or of one membership is no way past them. So the
//   view's own filters go into brackets on each of its other exposes (`expose Car::*[@Hazard];`),
//   where they keep the same elements, and the box gets a plain `expose`. The filters of a view def
//   it is typed by cannot be moved, nor can filters changed in the same export: a box they leave out
//   is exposed by an unnamed view inside the view (`view { expose radio; }`), a subview that SysML
//   2.0 types by `View` alone, which none of them applies to; the import reads its exposes as the
//   view's own (`isExposingSubview`).

/** The views of the diagram a tree was made of, for the fresh text. */
const VIEWS = new WeakMap<SysmlTree, readonly SysmlDiagramView[]>()

/** Notes the views of a diagram with its tree, for `viewMembers`. */
export function rememberViews(tree: SysmlTree, diagram: Diagram): void {
  VIEWS.set(tree, diagram.sysmlViews ?? [])
}

/** A view as its fresh text writes it, in its owner, with the views inside it (`within`) of `all`. */
function viewText(tree: SysmlTree, owner: SysmlTreeNode | undefined, view: SysmlDiagramView, all: readonly SysmlDiagramView[] = []): string {
  const { render, type } = sysmlViewWritten(view.sysml, view.notation)
  const body = [
    ...(view.sysml.doc !== undefined ? [`doc ${sysmlComment(view.sysml.doc)}`] : []),
    ...(view.sysml.aliases ?? []).map((alias) => `alias ${alias};`),
    ...view.exposes.filter((id) => tree.nodes.has(id)).map((id) => `expose ${nameIn(tree, owner, id)};`),
    ...(view.sysml.filters ?? []).map((filter) => `filter ${filter};`),
    ...(view.sysml.viewpoints ?? []),
    ...(render !== undefined ? [`render ${render};`] : []),
    ...(view.sysml.unmapped ?? []),
    ...all.filter((one) => one.within !== undefined && all[one.within] === view).map((one) => viewText(tree, owner, one, all)),
  ]
  // A view is typed by its type (`:`), a view def specializes it (`:>`).
  const definition = view.sysml.metaclass === 'ViewDefinition'
  const header = `${definition ? 'view def' : 'view'} ${sysmlName(view.name)}${type !== undefined ? ` ${definition ? ':>' : ':'} ${type}` : ''}`
  if (body.length === 0) return `${header};`
  const indented = body.map((text) => text.split('\n').map((line) => (line === '' ? line : `    ${line}`)).join('\n'))
  return [`${header} {`, ...indented, '}'].join('\n')
}

/** The views a box owns (undefined: the top of the text), as members of a fresh text. */
export function viewMembers(tree: SysmlTree, owner: SysmlTreeNode | undefined): SysmlMemberDescription[] {
  const ownerId = owner?.element.id
  const all = VIEWS.get(tree) ?? []
  return all.filter((view) => view.owner === ownerId && view.within === undefined).map((view) => ({ kind: 'text', text: viewText(tree, owner, view, all) }))
}

/** What the edit of an imported text needs of the export. */
export interface ViewEdit {
  document: SysmlTextDocument
  /** The text read with the other texts of the workspace, where the views' filters find names too (#103; `withContext`). */
  context: SysmlTextDocument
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
  const ofText = (view: SysmlDiagramView) => (view.sysml.origin?.source === edit.source ? base.get(key(view)!) : undefined)
  // The views of the text still there; a view inside one that goes goes with its text, and is new.
  const there = new Set(edit.now.flatMap((view) => (ofText(view) === undefined ? [] : [key(view)!])))
  const inside = (view: SysmlDiagramView, at: string) => key(view)!.startsWith(`${at}.`)
  const kept = new Set<string>()
  const fresh = new Set<SysmlDiagramView>()
  for (const view of edit.now) {
    const goesWith = ofText(view) !== undefined && ([...base.keys()].some((at) => !there.has(at) && inside(view, at)) || inGoneBox(edit, view))
    const was = goesWith ? undefined : ofText(view)
    const text = was === undefined ? undefined : edit.at(view.sysml.origin!.path)
    const owner = view.owner === undefined ? undefined : tree.nodes.get(view.owner)
    if (was === undefined || text === undefined || !isSysmlViewElement(text)) {
      // Inside a view written anew: in its text already.
      const around = view.within === undefined ? undefined : edit.now[view.within]
      if (around !== undefined && fresh.has(around)) {
        fresh.add(view)
        continue
      }
      fresh.add(view)
      // Inside a view of the text: written in it.
      const aroundText = around === undefined || ofText(around) === undefined ? undefined : edit.at(around.sysml.origin!.path)
      if (around !== undefined && aroundText !== undefined && isSysmlViewElement(aroundText) && there.has(key(around)!)) {
        edit.guarded(`The view "${view.name}"`, () => editor.addMember(aroundText, viewText(tree, owner, view, edit.now)))
        continue
      }
      // New: written in its owner, else at the top.
      const target = owner === undefined ? undefined : edit.handle(owner)
      edit.guarded(`The view "${view.name}"`, () => editor.addMember(target, viewText(tree, owner, view, edit.now), target === undefined ? edit.atTop() : {}))
      continue
    }
    kept.add(key(view)!)
    const label = `The view "${view.name}"`
    // Moved to another box, or out of the view it stood in: its text goes there, its names are kept found (`keepNamesFound`).
    const ownerBefore = was.owner === undefined ? undefined : edit.idNow(was.owner)
    if (view.within === undefined && (view.owner !== ownerBefore || was.within !== undefined)) {
      const target = owner === undefined ? undefined : edit.handle(owner)
      edit.guarded(label, () => editor.moveMember(text, target, target === undefined ? edit.atTop() : {}))
    }
    if (view.name !== was.name) edit.guarded(label, () => editor.rename(text, view.name))
    if (view.sysml.doc !== was.sysml.doc) edit.guarded(label, () => editor.setDoc(text, view.sysml.doc))
    editStatements(edit, view, text, ALIASES, was.sysml.aliases, view.sysml.aliases)
    const subview = editExposes(edit, view, was, text, owner)
    editStatements(edit, view, text, FILTERS, was.sysml.filters, view.sysml.filters)
    editStatements(edit, view, text, VIEWPOINTS, was.sysml.viewpoints, view.sysml.viewpoints)
    writeSubview(edit, view, text, owner, subview)
    const [written, before] = [sysmlViewWritten(view.sysml, view.notation), sysmlViewWritten(was.sysml, was.notation)]
    if (view.sysml.metaclass !== was.sysml.metaclass) {
      // `view v : T` and `view def v :> T`: its type taken off as the one, and written as the other.
      if (before.type !== undefined) edit.guarded(label, () => editor.setReferences(text, typeRole(was), []))
      edit.guarded(label, () => editor.setDefinition(text, view.sysml.metaclass === 'ViewDefinition'))
      if (written.type !== undefined) edit.guarded(label, () => editor.setReferences(text, typeRole(view), [written.type!]))
    } else if (written.type !== before.type) edit.guarded(label, () => editor.setReferences(text, typeRole(view), written.type === undefined ? [] : [written.type]))
    if (written.render !== before.render) {
      const rendered = text.members.find((member) => member.metaclass === 'RenderingUsage' && member.membership === 'render')
      if (rendered !== undefined) edit.guarded(label, () => editor.removeMember(rendered))
      if (written.render !== undefined) edit.guarded(label, () => editor.addMember(text, `render ${written.render};`))
    }
  }
  for (const [at, view] of base) {
    // One inside a view that goes is taken out with it; one in a box that goes, with the box.
    if (kept.has(at) || [...base.keys()].some((around) => !kept.has(around) && at.startsWith(`${around}.`)) || inGoneBox(edit, view)) continue
    const text = edit.at(view.sysml.origin!.path)
    if (text !== undefined) edit.guarded(`The view "${view.name}"`, () => editor.removeMember(text))
  }
}

/** Whether a view's text stands in a box that is gone, and went from the text with it. */
function inGoneBox(edit: ViewEdit, view: SysmlDiagramView): boolean {
  for (let around = edit.at(view.sysml.origin!.path)?.owner; around !== undefined; around = around.owner) if (edit.boxNow(around) === null) return true
  return false
}

/** What `editExposes` leaves to write after the view's statements: the boxes an unnamed view inside it exposes, and that view where it is kept. */
interface SubviewEdit {
  ids: string[]
  kept: SysmlTextElement | undefined
}

/**
 * A view's `expose`s, changed only where the boxes on it changed. Gives the boxes the view's filters
 * would leave out, for an unnamed view inside it (`writeSubview`).
 */
function editExposes(edit: ViewEdit, view: SysmlDiagramView, was: SysmlDiagramView, text: SysmlTextElement, owner: SysmlTreeNode | undefined): SubviewEdit {
  const before = new Set(was.exposes.flatMap((id) => edit.idNow(id) ?? []))
  const now = new Set(view.exposes.filter((id) => edit.tree.nodes.has(id)))
  const subviews = exposingSubviews(text)
  if (before.size === now.size && [...now].every((id) => before.has(id))) return { ids: [], kept: subviews[0] }
  const label = `The view "${view.name}"`
  const exposes = text.members.filter((member) => member.metaclass === 'Expose')
  const covered = new Set<string>()
  const { context } = edit
  const filters = viewFiltersNow(context, inContext(edit, text), view, was)
  const removed = new Set<SysmlTextElement>()
  /** Whether an expose stays: it brings only boxes still on the view, or none (a name of the standard library). */
  const stays = (expose: SysmlTextElement, applied: readonly ReturnType<typeof viewFiltersOf>[number][]) => {
    const boxes = shownBy(context, inContext(edit, expose), applied)
      .map((shown) => edit.boxNow(samePlace(context, shown.element, edit.document)))
      .filter((id): id is string | null => id !== undefined)
    if (boxes.length === 0) return true
    if (!boxes.every((id) => id !== null && now.has(id))) return false
    for (const id of boxes) covered.add(id!)
    return true
  }
  for (const expose of exposes) {
    if (stays(expose, filters)) continue
    removed.add(expose)
    edit.guarded(label, () => editor(edit).removeMember(expose))
  }
  // An unnamed view inside it: its exposes meet no filter; one left with none goes.
  let kept: SysmlTextElement | undefined
  for (const subview of subviews) {
    const gone = subview.members.filter((expose) => !stays(expose, []))
    if (gone.length === subview.members.length) edit.guarded(label, () => editor(edit).removeMember(subview))
    else {
      kept ??= subview
      for (const expose of gone) edit.guarded(label, () => editor(edit).removeMember(expose))
    }
  }
  const adding = view.exposes.filter((id) => !covered.has(id) && now.has(id))
  const moved = keptPastOwnFilters(edit, view, was, text, adding, exposes.filter((expose) => !removed.has(expose)))
  // The filters a plain expose meets after this edit: none of its own where they went into brackets.
  const after = moved.size > 0 ? inheritedFilters(context, inContext(edit, text)) : filters
  const passes = (id: string) => {
    if (after.length === 0) return true
    const element = elementOfBox(edit, id)
    return element !== undefined && filtered(context, inContext(edit, element), after) !== undefined
  }
  // After the last expose, before what follows it (but the filters moved into the exposes); at the end when nothing does.
  const members = text.members.filter((member) => !moved.has(member))
  const last = exposes.at(-1)
  const next = last === undefined ? members.find((member) => member.metaclass !== 'Documentation') : members.slice(members.indexOf(last) + 1).find((member) => member.metaclass !== 'Expose')
  const subview: string[] = []
  for (const id of adding) {
    if (!passes(id)) subview.push(id)
    else edit.guarded(label, () => editor(edit).addMember(text, `expose ${nameIn(edit.tree, owner, id)};`, next === undefined ? {} : { before: next }))
  }
  return { ids: subview, kept }
}

/** The boxes the view's filters would leave out, exposed by an unnamed view inside it: the one there, else a new one at the end of its body. */
function writeSubview(edit: ViewEdit, view: SysmlDiagramView, text: SysmlTextElement, owner: SysmlTreeNode | undefined, subview: SubviewEdit): void {
  if (subview.ids.length === 0) return
  const label = `The view "${view.name}"`
  const exposes = subview.ids.map((id) => `expose ${nameIn(edit.tree, owner, id)};`)
  if (subview.kept !== undefined) {
    for (const expose of exposes) edit.guarded(label, () => editor(edit).addMember(subview.kept, expose))
    return
  }
  edit.guarded(label, () => editor(edit).addMember(text, ['view {', ...exposes.map((expose) => `    ${expose}`), '}'].join('\n')))
}

/** An element of the text at its place in the text read with the others (`withContext`). */
function inContext(edit: ViewEdit, element: SysmlTextElement): SysmlTextElement {
  return samePlace(edit.document, element, edit.context) ?? element
}

/** The element of the imported text a box was read from; undefined for a box new in the diagram, or of another text. */
function elementOfBox(edit: ViewEdit, id: string): SysmlTextElement | undefined {
  const origin = edit.tree.nodes.get(id)?.element.sysml?.origin
  return origin === undefined || origin.source !== edit.source ? undefined : edit.at(origin.path)
}

const editor = (edit: ViewEdit) => edit.editor

/**
 * Where a box added by hand is one the view's own filters leave out (and those of its view def let
 * through), the own filters go into brackets on the view's other exposes and out of its body, so
 * the box's plain `expose` keeps it there at the next import. Gives the filter statements taken out.
 */
function keptPastOwnFilters(edit: ViewEdit, view: SysmlDiagramView, was: SysmlDiagramView, text: SysmlTextElement, adding: readonly string[], exposes: readonly SysmlTextElement[]): Set<SysmlTextElement> {
  const { context } = edit
  const own = ownFilters(context, inContext(edit, text))
  const taken = new Set<SysmlTextElement>()
  // Filters changed in the same edit are written by `editStatements`, as before.
  if (own.length === 0 || adding.length === 0 || !sameList(view.sysml.filters, was.sysml.filters)) return taken
  const inherited = inheritedFilters(context, inContext(edit, text))
  // A box new in the diagram has no text to judge: the filters are moved for it too, where the view takes none from its type.
  const leftOut = (id: string) => {
    const element = elementOfBox(edit, id)
    return element === undefined || filtered(context, inContext(edit, element), own) === undefined
  }
  const through = (id: string) => {
    const element = elementOfBox(edit, id)
    return element === undefined ? inherited.length === 0 : filtered(context, inContext(edit, element), inherited) !== undefined
  }
  if (!adding.some((id) => leftOut(id) && through(id))) return taken
  const brackets = own.map((filter) => `[${filter.text}]`).join('')
  const label = `The view "${view.name}"`
  for (const expose of exposes) edit.guarded(label, () => edit.editor.replaceMember(expose, `${expose.text.replace(/\s*;$/, '')}${brackets};`))
  for (const member of text.members) {
    if (!isFilter(member)) continue
    taken.add(member)
    edit.guarded(label, () => edit.editor.removeMember(member))
  }
  return taken
}

/** A kind of statement of a view's body that the view's data lists: how one is found, read and written. */
interface Statements {
  is: (member: SysmlTextElement) => boolean
  read: (member: SysmlTextElement) => string
  write: (item: string) => string
  /** The kinds of statement it is written after, itself last. */
  after: ((member: SysmlTextElement) => boolean)[]
}

const isExpose = (member: SysmlTextElement) => member.metaclass === 'Expose'
const isFilter = (member: SysmlTextElement) => member.metaclass === 'ElementFilter'
const isViewpoint = (member: SysmlTextElement) => member.metaclass === 'SatisfyRequirementUsage' || member.metaclass === 'ViewpointUsage'
const FILTERS: Statements = { is: isFilter, read: (member) => member.text.replace(/^filter\s+/, '').replace(/\s*;$/, ''), write: (filter) => `filter ${filter};`, after: [isExpose, isFilter] }
const VIEWPOINTS: Statements = { is: isViewpoint, read: (member) => member.text, write: (viewpoint) => viewpoint, after: [isExpose, isFilter, isViewpoint] }

/**
 * A view's filters or viewpoints, changed only where the list changed: one taken off goes from the
 * text, one added is written after the last of its kind (a filter after the exposes, a viewpoint
 * after the filters).
 */
function editStatements(edit: ViewEdit, view: SysmlDiagramView, text: SysmlTextElement, kind: Statements, before: readonly string[] | undefined, now: readonly string[] | undefined): void {
  if (sameList(before, now)) return
  const label = `The view "${view.name}"`
  const wanted = new Set(now ?? [])
  const had = new Set(before ?? [])
  for (const member of text.members) if (kind.is(member) && !wanted.has(kind.read(member))) edit.guarded(label, () => edit.editor.removeMember(member))
  const members = text.members
  const last = members.reduce((found, member, at) => (kind.after.some((is) => is(member)) ? at : found), -1)
  const next = members.slice(last + 1).find((member) => member.metaclass !== 'Documentation' || last >= 0)
  for (const item of now ?? []) {
    if (had.has(item)) continue
    edit.guarded(label, () => edit.editor.addMember(text, kind.write(item), next === undefined ? {} : { before: next }))
  }
}

const ALIASES: Statements = { is: isPlainAlias, read: aliasText, write: (alias) => `alias ${alias};`, after: [isPlainAlias] }

/** How a view names its type: a view is typed by it, a view def specializes it. */
const typeRole = (view: SysmlDiagramView) => (view.sysml.metaclass === 'ViewDefinition' ? 'specialization' : 'typing')

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/** The filters a view has now: as the text says while they are unchanged, else as the view says them, with those it takes from its type. */
function viewFiltersNow(document: SysmlTextDocument, text: SysmlTextElement, view: SysmlDiagramView, was: SysmlDiagramView) {
  if (sameList(view.sysml.filters, was.sysml.filters)) return viewFiltersOf(document, text)
  return [...filtersOfTexts(document, view.sysml.filters ?? []), ...inheritedFilters(document, text)]
}
