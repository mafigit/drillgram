import { parseSysml } from './document'
import { SysmlEditError, SysmlTextEditor } from './editor'
import { SysmlSyntaxError, sysmlProblemText } from './errors'
import { readSysmlDocument } from './import'
import { asEnd, editInterconnections, interconnectionMembers, junctionStatement, withoutWrittenChains } from './exportInterconnection'
import { keepNamesFound } from './exportNames'
import type { SysmlWrittenName } from './exportNames'
import { sysmlLayoutTarget, writeSysmlDrawing } from './layout'
import { sysmlName, writeSysml } from './writer'
import { behaviourElement, behaviourLines, behaviourMembers, editBehaviourLines, editBehaviourParts, elseLinesAfter, isImpliedNode, isWrittenNode, pinPlace, withBehaviourNames } from './exportBehaviour'
import { editRequirementParts, editRequirementStatements, isRequirementStatement, requirementMembers, requirementStatements } from './exportRequirements'
import { allocationStatements, editAllocations } from './exportAllocation'
import { editSysmlViews, rememberViews, viewMembers } from './exportViews'
import { withContext } from './filterContext'
import { caseMembers, caseStatements, editCaseStatements, sysmlSequences } from './exportCases'
import type { SysmlSequenceWritten } from './exportCases'
import { sysmlDrawingOf, sysmlReferenceName, sysmlTree, sysmlTreeName } from '../tree'
import { DiagramFormatError } from '../../diagram/model'
import { isInterconnectionJunction } from '../interconnection'
import type { SysmlNode } from './cst'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlEditRole, SysmlEditTarget } from './editor'
import type { SysmlElementDescription, SysmlMemberDescription, SysmlWrittenMetaclass } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { SysmlFeature } from '../model'
import type { Diagram, DiagramElement, Relationship } from '../../diagram/model'

// The export of SysML v2 text (SysML 3/10, #95), and the format's reading.
//
// - A diagram without a text of its own (`Diagram.sysmlSource`) is written fresh with `writeSysml`:
//   each box a definition, a usage or a package by its metaclass (a box with no SysML data a part),
//   nested as `sysmlTree` nests it; its compartments' rows, its doc, its kept text as members; the
//   lines of a header (`:>`, `:>>`) and its type there, the dependencies and plain lines at the end
//   of the text; the package of `sysmlDrawingOf` last.
// - A diagram with one is written from that text with `SysmlTextEditor`, changed only where the
//   diagram differs from what the text says. What changed is found by comparing, not by history:
//   each box that names an element of the text (`SysmlElement.origin`, else its qualified name)
//   against that element as the import reads it, and the lines between such boxes against those
//   the import reads. A renamed element is renamed with every name in the text that points to it;
//   a box of the text that is gone is taken out; a box that is new goes in its owner's text, or at
//   the end of the file; the package at the end is written anew only when it says something else
//   than the text's, or than the import put in place (`SysmlSource.layout`). Unedited, the text
//   comes back byte for byte.

/** A box's type as the text writes it, `~FuelPort` conjugated; a line of feature typing says it where the box says none. */
function typeOf(node: SysmlTreeNode, tree: SysmlTree, lines: Relationship[]): string | undefined {
  const sysml = node.element.sysml
  if (sysml?.type !== undefined) return `${sysml.isConjugated ? '~' : ''}${sysml.type}`
  const typing = lines.find((line) => line.from === node.element.id && line.sysml?.metaclass === 'FeatureTyping' && tree.nodes.has(line.to))
  return typing === undefined ? undefined : sysmlReferenceName(tree, node, tree.nodes.get(typing.to)!)
}

const SPECIALIZING = new Set(['Specialization', 'Subsetting'])
const isDeclared = (node: SysmlTreeNode) => node.element.sysml?.metaclass !== 'Package'

/** A row of a compartment as the text writes it. */
function rowDescription(row: SysmlFeature, metaclass: 'AttributeUsage' | 'PortUsage'): SysmlElementDescription {
  return {
    kind: 'element',
    metaclass,
    name: row.name,
    ...(row.shortName !== undefined && { shortName: row.shortName }),
    ...(row.direction !== undefined && { direction: row.direction }),
    ...(row.type !== undefined && { type: row.type, ...(row.isConjugated && { isConjugated: true }) }),
    ...(row.multiplicity !== undefined && { multiplicity: row.multiplicity }),
  }
}

/** A box as the writer describes it: its header, its doc, its rows, and its members (boxes too, unless `alone`). */
function describe(node: SysmlTreeNode, tree: SysmlTree, lines: Relationship[], alone = false, sequences: SysmlSequenceWritten[] = []): SysmlMemberDescription {
  // The junction of an n-ary connection (SysML 4/10): its statement.
  const junction = junctionStatement(tree, lines, node)
  if (junction !== undefined) return { kind: 'text', text: junction }
  const { element } = node
  const sysml = element.sysml
  const metaclass = sysml?.metaclass ?? 'PartUsage'
  const from = (metaclasses: Set<string>) =>
    isDeclared(node) ? lines.filter((line) => line.from === element.id && metaclasses.has(line.sysml?.metaclass ?? '') && tree.nodes.has(line.to)).map((line) => sysmlReferenceName(tree, node, tree.nodes.get(line.to)!)) : []
  const specializes = from(SPECIALIZING)
  const redefines = from(new Set(['Redefinition']))
  const type = isDeclared(node) ? typeOf(node, tree, lines) : undefined
  const requirement = requirementMembers(sysml)
  const members: SysmlMemberDescription[] = [
    ...requirement.first,
    ...caseMembers(tree, node, lines),
    ...(sysml?.attributes ?? []).map((row) => rowDescription(row, 'AttributeUsage')),
    ...(sysml?.ports ?? []).map((row) => rowDescription(row, 'PortUsage')),
    ...requirement.rows,
    // Behaviour (SysML 6/10): parameters, a state's actions, the boxes in it and its successions and transitions.
    ...behaviourMembers(node, tree, lines, alone, (child) => asEnd(node, child, describe(child, tree, lines, false, sequences))),
    // The interconnection view (SysML 4/10): connections and flows written in this box.
    ...(alone ? [] : interconnectionMembers(tree, lines, node)),
    ...(alone ? [] : requirementStatements(tree, node, lines)),
    ...(alone ? [] : allocationStatements(tree, node, lines)),
    ...(alone ? [] : viewMembers(tree, node)),
    ...(alone ? [] : caseStatements(tree, node, lines, sequences)),
    ...(sysml?.unmapped ?? []).map((text): SysmlMemberDescription => ({ kind: 'text', text })),
    ...requirement.last,
  ]
  const description: SysmlElementDescription = {
    kind: 'element',
    metaclass: metaclass as SysmlWrittenMetaclass,
    name: element.name,
    ...(sysml?.shortName !== undefined && { shortName: sysml.shortName }),
    ...(sysml?.isAbstract && { isAbstract: true }),
    ...(sysml?.direction !== undefined && { direction: sysml.direction }),
    ...(type !== undefined && { type: type.replace(/^~/, ''), ...(type.startsWith('~') && { isConjugated: true }) }),
    ...(sysml?.multiplicity !== undefined && { multiplicity: sysml.multiplicity }),
    ...(specializes.length > 0 && { specializes }),
    ...(redefines.length > 0 && { redefines }),
    ...(sysml?.doc !== undefined && { doc: sysml.doc }),
    ...(members.length > 0 && { members }),
  }
  return behaviourElement(node, description) ?? description
}

/** Whether a line is written as a dependency: one of SysML, or a plain one (no SysML data). */
const isDependency = (line: Relationship) => line.sysml === undefined || line.sysml.metaclass === 'Dependency'

/** A dependency as written at the top of the text: `dependency Needs from A to B;`. */
function dependencyText(tree: SysmlTree, line: Relationship): string {
  const [from, to] = [sysmlReferenceName(tree, undefined, tree.nodes.get(line.from)!), sysmlReferenceName(tree, undefined, tree.nodes.get(line.to)!)]
  return `dependency ${line.label === undefined ? '' : `${sysmlName(line.label)} `}from ${from} to ${to};`
}

/** A diagram drawn in the app, as fresh SysML v2 text. */
function fresh(drawn: Diagram): string {
  // A new box of behaviour named by its keyword alone gets a name of its own where a line names it (SysML 6/10).
  const diagram = withBehaviourNames(drawn)
  const tree = sysmlTree(diagram)
  rememberViews(tree, diagram)
  const lines = diagram.relationships
  const sequences = sysmlSequences(diagram, tree)
  const members: SysmlMemberDescription[] = tree.roots.filter(isWrittenNode).flatMap((node) => [describe(node, tree, lines, false, sequences), ...elseLinesAfter(node, tree, lines)])
  members.push(...interconnectionMembers(tree, lines, undefined))
  members.push(...behaviourLines(undefined, tree, lines))
  for (const line of lines) if (isDependency(line)) members.push({ kind: 'text', text: dependencyText(tree, line) })
  members.push(...requirementStatements(tree, undefined, lines))
  members.push(...allocationStatements(tree, undefined, lines))
  members.push(...viewMembers(tree, undefined))
  members.push(...caseStatements(tree, undefined, lines, sequences))
  const drawing = sysmlDrawingOf(diagram)
  if (drawing !== undefined) members.push({ kind: 'text', text: drawing })
  return writeSysml(members)
}

/** The element of a text at a path of member indexes. */
function follow(document: SysmlTextDocument, path: number[]): SysmlTextElement | undefined {
  let members = document.elements
  let found: SysmlTextElement | undefined
  for (const index of path) {
    found = members[index]
    if (found === undefined) return undefined
    members = found.members
  }
  return found
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** One box of the diagram that names an element of the text, with what the import reads of that element. */
interface Claim {
  node: SysmlTreeNode
  text: SysmlTextElement
  base: DiagramElement
}

/** A diagram imported from a text, written from that text. */
function edited(drawn: Diagram): string {
  const diagram = withBehaviourNames(drawn)
  const source = diagram.sysmlSource!
  const document = parseSysml(source.text)
  const { read, paths, title } = readSysmlDocument(document, source.context)
  const base = read.diagram
  const tree = sysmlTree(diagram)
  const lines = diagram.relationships
  const editor = new SysmlTextEditor(document)
  const key = (path: number[]) => path.join('.')

  // Which box names which element: by its origin, else a box of no origin by the element's qualified name.
  const baseAt = new Map<string, { element: DiagramElement; text: SysmlTextElement }>()
  for (const element of base.elements) {
    const path = paths.get(element.id)
    const text = path === undefined ? undefined : follow(document, path)
    if (path !== undefined && text !== undefined) baseAt.set(key(path), { element, text })
  }
  const claims = new Map<SysmlTreeNode, Claim>()
  const taken = new Set<string>()
  const fits = (node: SysmlTreeNode, element: DiagramElement) => !node.boundary && node.element.sysml?.metaclass === element.sysml?.metaclass
  for (const node of tree.order) {
    const origin = node.element.sysml?.origin
    if (origin === undefined || origin.source !== source.id) continue
    const found = baseAt.get(key(origin.path))
    if (found === undefined || taken.has(key(origin.path)) || !fits(node, found.element)) continue
    taken.add(key(origin.path))
    claims.set(node, { node, text: found.text, base: found.element })
  }
  const byName = new Map<string, string>()
  for (const [at, { text }] of baseAt) if (!taken.has(at) && text.qualifiedName !== undefined && !byName.has(text.qualifiedName)) byName.set(text.qualifiedName, at)
  for (const node of tree.order) {
    if (claims.has(node) || node.element.sysml?.origin !== undefined) continue
    const names: string[] = []
    for (let at: SysmlTreeNode | undefined = node; at !== undefined; at = at.parent) names.unshift(at.element.name)
    const at = byName.get(names.join('::'))
    const found = at === undefined ? undefined : baseAt.get(at)
    if (found === undefined || taken.has(at!) || !fits(node, found.element)) continue
    taken.add(at!)
    claims.set(node, { node, text: found.text, base: found.element })
  }
  const claimOf = new Map<string, SysmlTreeNode>([...claims.values()].map((claim) => [claim.base.id, claim.node]))
  /** The id of the box the import read of an element of the text, if it read one. */
  const baseIdAt = new Map([...paths].map(([id, path]) => [key(path), id]))
  const baseParent = (claim: Claim) => (claim.base.inside === undefined ? undefined : claimOf.get(claim.base.inside))

  const guarded = (what: string, edit: () => void) => {
    try {
      edit()
    } catch (error) {
      if (error instanceof SysmlEditError) throw new DiagramFormatError(`${what} could not be written into its SysML v2 text: ${error.message}`)
      throw error
    }
  }

  // Renamed elements, and rows of a compartment, whose names in the text follow them.
  const renamed = new Map<SysmlTextElement, string>()
  // The names written into a header, each read again in the text once all is edited (6b).
  const writtenNames: SysmlWrittenName[] = []
  const handles = new Map<SysmlTreeNode, SysmlEditTarget>()
  const handled = new Set<SysmlTextReference>()
  /** A reference as written once the renames are made. */
  const renamedText = (reference: SysmlTextReference): string => {
    const changes = renamesIn(reference)
    if (changes.length === 0) return reference.text
    let index = 0
    const steps = reference.path.map((step) =>
      step
        .map((name) => {
          const here = index++
          const change = changes.find((one) => one.index === here)
          return sysmlName(change === undefined ? name : change.name)
        })
        .join('::'),
    )
    return `${reference.conjugated ? '~' : ''}${reference.global ? '$::' : ''}${steps.join('.')}`
  }
  const renamesIn = (reference: SysmlTextReference): { index: number; name: string }[] => {
    const found: { index: number; name: string }[] = []
    let index = 0
    reference.path.forEach((step, at) => {
      step.forEach((name, depth) => {
        const here = index++
        if (![...renamed.keys()].some((element) => element.name === name)) return
        const prefix = { ...reference, path: [...reference.path.slice(0, at), step.slice(0, depth + 1)] }
        const target = document.resolve(prefix)
        if (target !== undefined && renamed.has(target)) found.push({ index: here, name: renamed.get(target)! })
      })
    })
    return found
  }

  const boxPaths = new Set([...paths.values()].map(key))
  const pathOf = (element: SysmlTextElement): number[] => {
    const path: number[] = []
    for (let at: SysmlTextElement | undefined = element; at !== undefined; at = at.owner) path.unshift((at.owner === undefined ? document.elements : at.owner.members).indexOf(at))
    return path
  }
  const isBoxText = (element: SysmlTextElement) => boxPaths.has(key(pathOf(element)))

  // 1. What each box says of itself: name, type, multiplicity, abstract, direction, doc, rows.
  const rowEdits: (() => void)[] = []
  for (const claim of claims.values()) {
    const { node, text, base: was } = claim
    const now = node.element
    const target: SysmlEditTarget = text
    const label = `"${now.name}"`
    if (now.name !== was.name) renamed.set(text, now.name)
    const [a, b] = [now.sysml, was.sysml]
    if (a !== undefined && b !== undefined && a.shortName !== b.shortName) guarded(label, () => editor.setShortName(target, a.shortName))
    if (a === undefined || b === undefined || a.metaclass === 'Package') {
      if (a?.doc !== b?.doc) guarded(label, () => editor.setDoc(target, a?.doc))
      continue
    }
    const typeNow = typeOf(node, tree, lines)
    const typeWas = b.type === undefined ? undefined : `${b.isConjugated ? '~' : ''}${b.type}`
    // A junction's type (SysML 4/10) is written with its statement (`editJunctions`).
    if (typeNow !== typeWas && !isInterconnectionJunction(a.metaclass)) {
      guarded(label, () => editor.setReferences(target, 'typing', typeNow === undefined ? [] : [typeNow]))
      for (const reference of text.references) if (reference.role === 'typing') handled.add(reference)
      // A type a line of feature typing gives is a box: its name is read again in the text.
      const typing = a.type === undefined ? lines.find((line) => line.from === now.id && line.sysml?.metaclass === 'FeatureTyping' && tree.nodes.has(line.to)) : undefined
      if (typing !== undefined) for (const name of editor.referenceNodes(target, 'typing')) writtenNames.push({ name, target: () => handles.get(tree.nodes.get(typing.to)!) })
    }
    if (a.multiplicity !== b.multiplicity) guarded(label, () => editor.setMultiplicity(target, a.multiplicity))
    if (!!a.isAbstract !== !!b.isAbstract) guarded(label, () => editor.setAbstract(target, !!a.isAbstract))
    if (a.direction !== b.direction) guarded(label, () => editor.setDirection(target, a.direction))
    if (a.doc !== b.doc) guarded(label, () => editor.setDoc(target, a.doc))
    editBehaviourParts(text, a, b, { editor, guarded, label, renamed, isBoxText })
    rowEdits.push(() => editRows(claim, a.attributes ?? [], b.attributes ?? [], 'AttributeUsage'))
    rowEdits.push(() => editRows(claim, a.ports ?? [], b.ports ?? [], 'PortUsage'))
    rowEdits.push(() => guarded(label, () => editRequirementParts(editor, text, a, b)))
  }

  /**
   * The rows of a compartment edited in place: by their order when as many as before, else by their
   * names; new ones after the last row (a port's after the last port, else after the attributes).
   */
  const editRows = (claim: Claim, now: SysmlFeature[], was: SysmlFeature[], metaclass: 'AttributeUsage' | 'PortUsage') => {
    if (same(now, was)) return
    const rowsOf = (kind: string) => claim.text.members.filter((member) => member.metaclass === kind && !isBoxText(member))
    const texts = rowsOf(metaclass)
    const label = `"${claim.node.element.name}"`
    const editRow = (text: SysmlTextElement, row: SysmlFeature, old: SysmlFeature) => {
      if (row.name !== old.name) renamed.set(text, row.name)
      if (row.shortName !== old.shortName) guarded(label, () => editor.setShortName(text, row.shortName))
      if (!!row.isConjugated !== !!old.isConjugated && row.type === old.type && row.type !== undefined) {
        guarded(label, () => editor.setReferences(text, 'typing', [`${row.isConjugated ? '~' : ''}${row.type}`]))
        for (const reference of text.references) if (reference.role === 'typing') handled.add(reference)
      }
      if (row.type !== old.type) {
        guarded(label, () => editor.setReferences(text, 'typing', row.type === undefined ? [] : [`${row.isConjugated ? '~' : ''}${row.type}`]))
        for (const reference of text.references) if (reference.role === 'typing') handled.add(reference)
      }
      if (row.multiplicity !== old.multiplicity) guarded(label, () => editor.setMultiplicity(text, row.multiplicity))
      if (row.direction !== old.direction) guarded(label, () => editor.setDirection(text, row.direction))
    }
    const gone = new Set<SysmlTextElement>()
    if (now.length === was.length && texts.length === was.length) now.forEach((row, at) => editRow(texts[at]!, row, was[at]!))
    else {
      const left = new Set(texts.map((_, at) => at))
      for (const row of now) {
        const at = was.findIndex((old, index) => left.has(index) && old.name === row.name)
        if (at < 0 || texts[at] === undefined) continue
        left.delete(at)
        editRow(texts[at]!, row, was[at]!)
      }
      for (const at of left) {
        gone.add(texts[at]!)
        guarded(label, () => editor.removeMember(texts[at]!))
      }
    }
    // After the last row that stays (a port's after the last port, a box too, else the last attribute), else before the first member that is no doc.
    const members = claim.text.members
    const ports = claim.text.members.filter((member) => member.metaclass === 'PortUsage')
    const anchors = texts.some((text) => !gone.has(text)) || metaclass === 'AttributeUsage' ? texts : ports.length > 0 ? ports : rowsOf('AttributeUsage')
    const last = [...anchors].reverse().find((text) => !gone.has(text))
    const next = last === undefined ? members.find((member) => member.metaclass !== 'Documentation') : members.slice(members.indexOf(last) + 1).find((member) => !gone.has(member))
    const place = next === undefined ? {} : { before: next }
    for (const row of now) {
      if (was.some((old) => old.name === row.name) || (now.length === was.length && texts.length === was.length)) continue
      guarded(label, () => editor.addMember(claim.text, rowDescription(row, metaclass), place))
    }
  }

  // 2. Lines of a header: what a definition specializes, a usage subsets or redefines.
  const baseLines = base.relationships
  for (const claim of claims.values()) {
    if (!isDeclared(claim.node)) continue
    for (const [role, metaclasses, roles] of [
      ['specialization', SPECIALIZING, ['specialization', 'subsetting']],
      ['redefinition', new Set(['Redefinition']), ['redefinition']],
    ] as [SysmlEditRole, Set<string>, string[]][]) {
      const was = baseLines.filter((line) => line.from === claim.base.id && metaclasses.has(line.sysml?.metaclass ?? '')).map((line) => claimOf.get(line.to)?.element.id ?? `gone:${line.to}`)
      const now = lines.filter((line) => line.from === claim.node.element.id && metaclasses.has(line.sysml?.metaclass ?? '') && tree.nodes.has(line.to)).map((line) => line.to)
      if (same([...was].sort(), [...now].sort())) continue
      const wanted = [...now]
      const names: string[] = []
      // What each name is written for: an element of the text, a box, or nothing the text has (the standard library's).
      const targets: (() => { readonly node: SysmlNode } | undefined)[] = []
      for (const reference of claim.text.references) {
        if (!roles.includes(reference.role)) continue
        handled.add(reference)
        const resolved = document.resolveTo(reference, isBoxText) ?? document.resolve(reference)
        const box = resolved === undefined ? undefined : baseIdAt.get(key(pathOf(resolved)))
        if (box === undefined) {
          names.push(renamedText(reference))
          targets.push(() => resolved)
          continue
        }
        const to = claimOf.get(box)?.element.id
        const at = to === undefined ? -1 : wanted.indexOf(to)
        if (at < 0) continue
        wanted.splice(at, 1)
        names.push(renamedText(reference))
        targets.push(() => resolved)
      }
      for (const to of wanted) {
        names.push(sysmlReferenceName(tree, claim.node, tree.nodes.get(to)!))
        targets.push(() => handles.get(tree.nodes.get(to)!))
      }
      rowEdits.push(() =>
        guarded(`"${claim.node.element.name}"`, () => {
          editor.setReferences(claim.text, role, names)
          editor.referenceNodes(claim.text, role).forEach((name, at) => targets[at] !== undefined && writtenNames.push({ name, target: targets[at]! }))
        }),
      )
    }
  }
  // The renames first known, the header's names are written with them.
  for (const edit of rowEdits) edit()

  /** The names a new box's header gives to boxes, as `describe` writes them: each read again in the text (6b). */
  const noteHeader = (node: SysmlTreeNode) => {
    const added = handles.get(node)
    if (added === undefined || !isDeclared(node)) return
    const to = (metaclasses: Set<string>) => lines.filter((line) => line.from === node.element.id && metaclasses.has(line.sysml?.metaclass ?? '') && tree.nodes.has(line.to)).map((line) => line.to)
    const typing = node.element.sysml?.type === undefined ? to(new Set(['FeatureTyping'])).slice(0, 1) : []
    for (const [role, ids] of [['typing', typing], ['specialization', to(SPECIALIZING)], ['redefinition', to(new Set(['Redefinition']))]] as [SysmlEditRole, string[]][]) {
      if (ids.length === 0) continue
      let names: SysmlEditTarget[]
      try {
        names = editor.referenceNodes(added, role)
      } catch (error) {
        // Written as something with no header of names (an end, a step of behaviour).
        if (error instanceof SysmlEditError) continue
        throw error
      }
      names.forEach((name, at) => ids[at] !== undefined && writtenNames.push({ name, target: () => handles.get(tree.nodes.get(ids[at]!)!) }))
    }
  }

  // 3. Boxes moved and new, in the order of the tree: each in its owner, at its end.
  const layout = sysmlLayoutTarget(editor)
  const atTop = (): { before?: SysmlEditTarget } => (layout === undefined ? {} : { before: layout })
  const placeIn = (owner: SysmlTreeNode | undefined) => (owner === undefined ? atTop() : {})
  for (const node of tree.order) {
    const owner = node.parent === undefined ? undefined : handles.get(node.parent)
    const claim = claims.get(node)
    if (claim !== undefined) {
      handles.set(node, claim.text)
      if (baseParent(claim) !== node.parent) {
        guarded(`"${node.element.name}"`, () => editor.moveMember(claim.text, owner, placeIn(node.parent)))
      }
      continue
    }
    // A start or a done of no element is named by its successions alone (SysML 6/10).
    if (isImpliedNode(node, (owner) => handles.has(owner) && claims.has(owner))) continue
    const description = asEnd(node.parent, node, describe(node, tree, lines, true))
    // A new pin goes after the parameters of its action's text (SysML 6/10).
    const place = pinPlace(node, node.parent === undefined ? undefined : claims.get(node.parent)?.text, editor, owner) ?? placeIn(node.parent)
    guarded(`"${node.element.name}"`, () => handles.set(node, editor.addMember(owner, description, place)))
    noteHeader(node)
  }

  // 4. Dependencies: a statement whose lines are all still there stays; the others go, and the lines new are written at the end.
  const wantedLines = lines.filter((line) => isDependency(line) && tree.nodes.has(line.from) && tree.nodes.has(line.to))
  const left = new Set(wantedLines)
  for (const element of document.all()) {
    // Those the import read as lines: at the top of the file or in a box, not inside kept text.
    if (element.metaclass !== 'Dependency' || isRequirementStatement(element) || (element.owner !== undefined && !isBoxText(element.owner))) continue
    const ends = (role: string) =>
      element.references.filter((reference) => reference.role === role).map((reference) => {
        const resolved = document.resolveTo(reference, isBoxText)
        const box = resolved === undefined ? undefined : baseIdAt.get(key(pathOf(resolved)))
        return box === undefined ? undefined : (claimOf.get(box)?.element.id ?? null)
      })
    const [clients, suppliers] = [ends('client'), ends('supplier')]
    // A dependency to a name the file does not have is no line: kept text.
    if (clients.length === 0 || suppliers.length === 0 || [...clients, ...suppliers].some((id) => id === undefined)) continue
    const pairs = clients.flatMap((from) => suppliers.map((to) => ({ from, to })))
    const found = pairs.map((pair) => [...left].find((line) => line.from === pair.from && line.to === pair.to && line.label === element.name))
    if (found.every((line) => line !== undefined)) {
      for (const line of found) left.delete(line!)
      continue
    }
    guarded('A dependency', () => editor.removeMember(element))
  }
  for (const line of wantedLines) if (left.has(line)) guarded('A dependency', () => editor.addMember(undefined, dependencyText(tree, line), atTop()))
  // Satisfy, verify, derivation and refinement (SysML 5/10), as the dependencies.
  const statementEdit = {
    document,
    editor,
    tree,
    lines,
    isBoxText,
    boxNow: (element: SysmlTextElement | undefined) => {
      const box = element === undefined ? undefined : baseIdAt.get(key(pathOf(element)))
      return box === undefined ? undefined : (claimOf.get(box)?.element.id ?? null)
    },
    handle: (node: SysmlTreeNode) => handles.get(node),
    atTop,
    guarded,
  }
  editRequirementStatements(statementEdit)
  // Objectives, includes and messages (SysML 7/10), likewise.
  editCaseStatements(statementEdit, sysmlSequences(diagram, tree))

  // Allocations (SysML 8/10), as the dependencies.
  editAllocations({
    document,
    editor,
    tree,
    lines,
    isBoxText,
    boxNow: (element) => {
      const box = element === undefined ? undefined : baseIdAt.get(key(pathOf(element)))
      return box === undefined ? undefined : (claimOf.get(box)?.element.id ?? null)
    },
    handle: (node) => handles.get(node),
    atTop,
    guarded,
  })

  // SysML's views (SysML 8/10): edited in place, new ones in their owners.
  editSysmlViews({
    document,
    context: withContext(document, source.context),
    editor,
    tree,
    source: source.id,
    base: base.sysmlViews ?? [],
    now: diagram.sysmlViews ?? [],
    at: (path) => follow(document, path),
    boxNow: (element) => {
      const box = element === undefined ? undefined : baseIdAt.get(key(pathOf(element)))
      return box === undefined ? undefined : (claimOf.get(box)?.element.id ?? null)
    },
    idNow: (id) => claimOf.get(id)?.element.id,
    handle: (node) => handles.get(node),
    atTop,
    guarded,
  })

  // 4b. Successions and transitions (SysML 6/10).
  editBehaviourLines({ editor, base, tree, lines, claimOf, handles, guarded, atTop, textOf: (node) => claims.get(node)?.text })

  // 4b. Connections, interfaces, bindings and flows (SysML 4/10), the same way, each in its context.
  editInterconnections({
    document, editor, tree, lines, guarded, atTop,
    baseId: (element) => baseIdAt.get(key(pathOf(element))),
    nowId: (id) => claimOf.get(id)?.element.id,
    nodeOf: (element) => {
      const id = baseIdAt.get(key(pathOf(element)))
      return id === undefined ? undefined : claimOf.get(id)
    },
    isRead: (element) => element.owner === undefined || isBoxText(element.owner),
    handleOf: (node) => handles.get(node),
  })

  // 5. Boxes of the text that are gone, with what is in them (what moved out of them has moved).
  for (const [at, { text }] of baseAt) {
    if (taken.has(at)) continue
    let inGone = false
    for (let owner = text.owner; owner !== undefined; owner = owner.owner) if (boxPaths.has(key(pathOf(owner))) && !taken.has(key(pathOf(owner)))) inGone = true
    if (!inGone) guarded('A deleted box', () => editor.removeMember(text))
  }

  // 6. The names that point to a renamed element.
  if (renamed.size > 0) {
    for (const element of document.all()) {
      for (const reference of element.references) {
        if (handled.has(reference)) continue
        for (const change of renamesIn(reference)) {
          try {
            editor.renameInReference(reference, change.index, change.name)
          } catch (error) {
            // Inside an element taken out.
            if (!(error instanceof SysmlEditError)) throw error
          }
        }
      }
    }
    for (const [element, name] of renamed) guarded(`"${name}"`, () => editor.rename(element, name))
  }
  // 6b. Each name of the text still finds what it found: one that no longer does (its element moved or got another short name, or a rename made another hide it) is written anew.
  if (writtenNames.length > 0 || editor.print() !== source.text) keepNamesFound(document, editor, writtenNames)

  // 7. The package at the end: anew where boxes moved, or where it names a box that was renamed or moved.
  const drawing = sysmlDrawingOf(diagram)
  const existing = layout === undefined ? undefined : editor.print().slice(editor.span(layout).start, editor.span(layout).end)
  // A box renamed or moved, by its names from the top as the diagram and as the text's reading nest it: a box of no name has its keyword in both.
  const baseTree = sysmlTree(base)
  const renamedBox = [...claims.values()].some((claim) => {
    const was = baseTree.nodes.get(claim.base.id)
    return was === undefined || sysmlTreeName(was) !== sysmlTreeName(claim.node)
  })
  // What the text's own package said, each box by what stays the same through a rename: as the
  // import put it in place (`SysmlSource.layout`), else as the text reads (`readSysmlFormat`). Where
  // the diagram says something else, the package is written anew, or taken out where it would say
  // nothing (a port's row gone with its port).
  const said =
    source.layout ??
    sysmlDrawingOf(withBehaviourNames({ ...base, ...(title !== undefined && { title }), ...(Object.keys(read.places).length > 0 && { layout: { boxes: read.places, lines: [] } }) }), true) ??
    ''
  const unchanged = (sysmlDrawingOf(diagram, true) ?? '') === said && (existing === undefined || !renamedBox)
  if (!unchanged && drawing !== existing) guarded('The layout', () => writeSysmlDrawing(editor, drawing))
  return editor.print()
}

/** A diagram as SysML v2 text: fresh, or from the text it was imported from. */
export function writeSysmlDiagram(diagram: Diagram): string {
  return diagram.sysmlSource === undefined ? fresh(diagram) : edited(diagram)
}

/**
 * A SysML v2 text read as the import reads it (`readSysmlDiagram`), with the places of its layout
 * (`Diagram.layout`, each box on the view it stands on) and the name of its view (`title`). A text
 * the model says in full, which `writeSysmlDiagram` writes the same from the model alone, keeps no
 * copy of itself (`sysmlSource`, `SysmlElement.origin`). Throws `DiagramFormatError` with the line
 * where it does not read, and for a text with nothing in it.
 */
export function readSysmlFormat(text: string): Diagram {
  if (text.trim() === '') throw new DiagramFormatError('The SysML v2 text is empty')
  let document: SysmlTextDocument
  try {
    document = parseSysml(text)
  } catch (error) {
    if (error instanceof SysmlSyntaxError) throw new DiagramFormatError(sysmlProblemText(error), error.line)
    throw error
  }
  const { read, title } = readSysmlDocument(document)
  const diagram = read.diagram
  if (title !== undefined) diagram.title = title
  if (Object.keys(read.places).length > 0) diagram.layout = { boxes: read.places, lines: [] }
  const { sysmlSource: _source, ...bare } = diagram
  const model: Diagram = withoutWrittenChains({
    ...bare,
    elements: bare.elements.map((element) => {
      if (element.sysml?.origin === undefined) return element
      const { origin: _origin, ...sysml } = element.sysml
      return { ...element, sysml }
    }),
    // SysML's views (SysML 8/10) as the model says them, without where they were read from.
    ...(bare.sysmlViews !== undefined && { sysmlViews: bare.sysmlViews.map(({ sysml: { origin: _origin, ...sysml }, ...view }) => ({ ...view, sysml })) }),
  })
  return fresh(model) === text ? model : diagram
}
