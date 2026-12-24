import { SysmlEditError } from './editor'
import { isBareEntry, isParameterText, stateAction, sysmlBehaviourStatement } from './importBehaviour'
import { sysmlName, writeSysmlMember } from './writer'
import { isSysmlBehaviourLine, isSysmlElse, isSysmlPin, isSysmlState, SYSML_BEHAVIOUR_KEYWORD } from '../behaviour'
import { sameSysml, SYSML_KEYWORD } from '../model'
import { isKeywordNamed, sysmlFoundFor, sysmlNameFinds, sysmlReferenceName, sysmlTree } from '../tree'
import { DiagramFormatError } from '../../diagram/model'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextElement } from './document'
import type { SysmlElementDescription, SysmlMemberDescription } from './writer'
import type { SysmlElement, SysmlFeature } from '../model'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { Diagram, Relationship } from '../../diagram/model'

// Behaviour written as SysML v2 text (SysML 6/10, #98), for `export.ts`: fresh, and into an
// imported text. What the export does for the general view, it does here for the boxes and lines
// of behaviour; the rules are in docs/agents/sysml.md, "Behaviour".
//
// - Fresh: an action, a state and a perform with their parameters (`in item fuel : Fuel;`), a
//   state's `entry`, `do` and `exit`, a send and an accept with what they say, a control node as
//   `fork f;`, an action's start as `first start;` and a state's as `entry;` with its successions
//   right after it (`then Off;`), a done as nothing (`then done;` names it). Each succession and
//   transition is a statement of the owner of its source: `first a then b;`, `first a if g then
//   b;`, `transition first A accept S if g do e then B;`.
// - Into an imported text: the lines are compared with those the import read, each by its
//   statement. A statement whose line is still there stays; one whose line changed its parts is
//   written anew in its place; one whose line is gone is taken out; a new line is a statement at the
//   end of its owner. Parameters and a state's actions are edited in place. A start or a done that
//   is no element of the text (`first start then a;`) is never written as one.

const STATE_ACTIONS = ['entry', 'do', 'exit'] as const

const metaclassOf = (node: SysmlTreeNode | undefined) => node?.element.sysml?.metaclass
const inState = (node: SysmlTreeNode) => isSysmlState(metaclassOf(node.parent))

/** Whether a box is written as a member of the fresh text: all but a done, which is named by its successions alone. */
export function isWrittenNode(node: SysmlTreeNode): boolean {
  return metaclassOf(node) !== 'DoneNode'
}

/** Whether a box stands for no element of an imported text, and is never added to it: a done, a start of no element in an owner of the text. */
export function isImpliedNode(node: SysmlTreeNode, inText: (node: SysmlTreeNode) => boolean): boolean {
  const metaclass = metaclassOf(node)
  if (metaclass === 'DoneNode') return true
  return metaclass === 'StartNode' && node.element.sysml?.origin === undefined && node.parent !== undefined && inText(node.parent)
}

/** A parameter as written: `in item fuel : Fuel;`. */
function parameterDescription(row: SysmlFeature): SysmlElementDescription {
  return {
    kind: 'element',
    metaclass: 'ItemUsage',
    name: row.name,
    ...(row.shortName !== undefined && { shortName: row.shortName }),
    direction: row.direction ?? 'in',
    ...(row.type !== undefined && { type: row.type }),
    ...(row.multiplicity !== undefined && { multiplicity: row.multiplicity }),
  }
}

/** How a statement in `owner` names a box: `start` and `done` as they are, else as briefly as it is found from there. */
function nameIn(tree: SysmlTree, owner: SysmlTreeNode | undefined, target: SysmlTreeNode): string {
  const metaclass = metaclassOf(target)
  if ((metaclass === 'StartNode' || metaclass === 'DoneNode') && target.parent === owner) return metaclass === 'StartNode' ? 'start' : 'done'
  const here: SysmlTreeNode = { element: { id: '\u0000', kind: 'box', name: '\u0000' }, children: [], ...(owner !== undefined && { parent: owner }) }
  return sysmlReferenceName(tree, here, target)
}

/** The owner a line's statement is written in: its source's. */
const ownerOf = (tree: SysmlTree, line: Relationship) => tree.nodes.get(line.from)?.parent

/**
 * A succession or a transition as a statement in its owner: with its name where it had one
 * (`transition toOn first …`, `succession feed first …`); as a target succession (`if g then b;`,
 * `then b;`) where it stands right after what it follows; an else succession always so, `else b;`.
 */
function statementText(tree: SysmlTree, line: Relationship, name?: string, target = false, naming: Naming = (owner, node) => nameIn(tree, owner, node), lines: readonly Relationship[] = []): string {
  const owner = ownerOf(tree, line)
  const sysml = line.sysml!
  // The source is named only where the statement says it.
  const to = naming(owner, tree.nodes.get(line.to)!, 'to', line)
  if (isSysmlElse(sysml) && isStateElse(tree, line)) {
    // SysML has no `else` in a state's body: a transition taken where none of the other guards from its state holds.
    const guard = elseGuard(line, lines)
    return `transition ${name === undefined ? '' : `${name} `}first ${naming(owner, tree.nodes.get(line.from)!, 'from', line)}${guard === undefined ? '' : ` if ${guard}`} then ${to};`
  }
  if (isSysmlElse(sysml)) return `else ${to};`
  const targetForm = sysml.metaclass === 'Succession' && name === undefined && target
  const from = targetForm ? '' : naming(owner, tree.nodes.get(line.from)!, 'from', line)
  if (sysml.metaclass === 'Transition') {
    return `transition ${name === undefined ? '' : `${name} `}first ${from}${sysml.trigger !== undefined ? ` accept ${sysml.trigger}` : ''}${sysml.guard !== undefined ? ` if ${sysml.guard}` : ''}${sysml.effect !== undefined ? ` do ${sysml.effect}` : ''} then ${to};`
  }
  const guard = sysml.guard !== undefined ? ` if ${sysml.guard}` : ''
  if (name !== undefined) return `succession ${name} first ${from}${guard} then ${to};`
  if (target) return `${guard.trim()}${guard === '' ? '' : ' '}then ${to};`
  return `first ${from}${guard} then ${to};`
}

/** Whether an else succession stands in a state's body, where SysML's grammar takes no `else` (the pilot refuses it, 2026-12-12): it is written as a transition. */
const isStateElse = (tree: SysmlTree, line: Relationship) => isSysmlElse(line.sysml) && isSysmlState(metaclassOf(ownerOf(tree, line)))

/**
 * The guard of an else in a state's body: none of the guards of the other lines from its state,
 * `not warm`, `not ((warm and ready) or cold)`; undefined where it has none, a transition of no guard.
 */
function elseGuard(line: Relationship, lines: readonly Relationship[]): string | undefined {
  const guards = lines.filter((one) => one !== line && one.from === line.from && isSysmlBehaviourLine(one.sysml?.metaclass) && one.sysml?.guard !== undefined && !isSysmlElse(one.sysml)).map((one) => one.sysml!.guard!)
  if (guards.length === 0) return undefined
  const parts = guards.map((guard) => (/\s/.test(guard) ? `(${guard})` : guard))
  return parts.length === 1 ? `not ${parts[0]}` : `not (${parts.join(' or ')})`
}

/** How a statement in `owner` names an end of its line. */
type Naming = (owner: SysmlTreeNode | undefined, node: SysmlTreeNode, end: 'from' | 'to', line: Relationship) => string

/** A name for a box of no name of its own: its keyword's first word and a number, `accept1`, that none of `taken` has. */
export function nameFor(metaclass: string | undefined, taken: (name: string) => boolean): string {
  const base = SYSML_BEHAVIOUR_KEYWORD[metaclass as keyof typeof SYSML_BEHAVIOUR_KEYWORD]?.split(' ')[0] ?? 'action'
  let at = 1
  while (taken(`${base}${at}`)) at++
  return `${base}${at}`
}

/**
 * Gives a box of the tree a name, `accept1`, that nothing finds yet from where it stands, as SysML
 * finds names (owned, inherited, further out: #95's `sysmlNameFinds`), nor `alsoTaken`; the tree's
 * box has it from then on, so that `sysmlReferenceName` names the box by it.
 */
function giveName(tree: SysmlTree, node: SysmlTreeNode, alsoTaken: (name: string) => boolean = () => false): string {
  const name = nameFor(metaclassOf(node), (one) => alsoTaken(one) || sysmlNameFinds(tree, node.parent, one, node))
  ;(node as { element: SysmlTreeNode['element'] }).element = { ...node.element, name }
  return name
}

/** The lines the header of the box they come from says: it names the other end alone. */
const HEADER_LINES = new Set(['Specialization', 'Subsetting', 'Redefinition', 'FeatureTyping'])

/**
 * A diagram whose new boxes of behaviour named by their keyword alone (`accept`, written `accept go;`
 * with no name) get a name of their own where the text could not name a box else: one a succession or
 * a transition names, one whose own header names a box inside it, and one any other line names or
 * goes through that nothing finds; but a `perform steer;` is called steer (#119). So does one that
 * is found in place of another, by what it performs or redefines. A box of an imported text keeps its
 * name (`editBehaviourLines` and `keepNamesFound` name it in the text when a new line needs it).
 */
export function withBehaviourNames(diagram: Diagram): Diagram {
  const named = new Set(diagram.relationships.filter((line) => isSysmlBehaviourLine(line.sysml?.metaclass)).flatMap((line) => [line.from, line.to]))
  const tree = sysmlTree(diagram)
  // The boxes the other lines name, and all those they stand in: a name goes through its owners.
  const passed = new Set<SysmlTreeNode>()
  for (const line of diagram.relationships) {
    const isHeader = HEADER_LINES.has(line.sysml?.metaclass ?? '')
    for (const id of isHeader ? [line.to] : [line.from, line.to]) {
      for (let at = tree.nodes.get(id); at !== undefined; at = at.parent) {
        passed.add(at)
        if (isHeader && at.element.id === line.from) named.add(line.from)
      }
    }
  }
  const given = new Map<string, string>()
  const isNew = (node: SysmlTreeNode | undefined): node is SysmlTreeNode => node !== undefined && isKeywordNamed(node.element) && node.element.sysml?.origin === undefined
  const name = (node: SysmlTreeNode) => given.set(node.element.id, giveName(tree, node))
  for (const node of tree.order) if (named.has(node.element.id) && isNew(node)) name(node)
  // Until each is found by its name: one that gets a name may be found in place of another in turn.
  for (let before = -1; before !== given.size; ) {
    before = given.size
    for (const node of passed) {
      const found = sysmlFoundFor(tree, node)
      if (found === node) continue
      if (isNew(node)) name(node)
      else if (isNew(found)) name(found)
    }
  }
  if (given.size === 0) return diagram
  return { ...diagram, elements: diagram.elements.map((element) => (given.has(element.id) ? { ...element, name: given.get(element.id)! } : element)) }
}

/** The name a statement is declared with, as written: `toOn`, `<t1> toOn`; undefined for none. */
function declaredName(element: SysmlTextElement): string | undefined {
  if (element.name === undefined && element.shortName === undefined) return undefined
  return [element.shortName === undefined ? undefined : `<${sysmlName(element.shortName)}>`, element.name === undefined ? undefined : sysmlName(element.name)].filter((part) => part !== undefined).join(' ')
}

/** Whether a statement follows the member before it: no `first`, no name (`then b;`, `if g then b;`, `else b;`). */
const isTargetStatement = (element: SysmlTextElement) => element.references.every((reference) => reference.role !== 'source') && element.references.filter((reference) => reference.role === 'end').length < 2 && element.name === undefined

/** A line from a state's start, written right after its `entry;`: `then Off;`. */
const isEntryLine = (tree: SysmlTree, line: Relationship) => {
  const source = tree.nodes.get(line.from)
  return source !== undefined && metaclassOf(source) === 'StartNode' && inState(source) && !isSysmlElse(line.sysml)
}

/** The statements that follow a member without naming it: what an else succession goes after. */
const FOLLOWING = new Set(['TransitionUsage', 'SuccessionAsUsage'])

const isBehaviourLine = (tree: SysmlTree, line: Relationship) => isSysmlBehaviourLine(line.sysml?.metaclass) && tree.nodes.has(line.from) && tree.nodes.has(line.to)

/** The lines whose statements stand in an owner (undefined: the top of the text), but those right after a state's `entry;` and the else successions. */
export function behaviourLines(owner: SysmlTreeNode | undefined, tree: SysmlTree, lines: Relationship[]): SysmlMemberDescription[] {
  return lines
    .filter((line) => isBehaviourLine(tree, line) && ownerOf(tree, line) === owner && !isEntryLine(tree, line) && (!isSysmlElse(line.sysml) || isStateElse(tree, line)))
    .map((line) => ({ kind: 'text', text: statementText(tree, line, undefined, false, undefined, lines) }))
}

/** The else successions from a box, written right after it: `else b;`; not in a state's body, where they are transitions. */
export function elseLinesAfter(node: SysmlTreeNode, tree: SysmlTree, lines: Relationship[]): SysmlMemberDescription[] {
  return lines.filter((line) => line.from === node.element.id && isBehaviourLine(tree, line) && isSysmlElse(line.sysml) && !isStateElse(tree, line)).map((line) => ({ kind: 'text', text: statementText(tree, line) }))
}

/**
 * The members behaviour writes in a box: its parameters, a state's actions; unless `alone`, its
 * boxes (`describe` writes each) with a state's start followed by its successions, and the
 * statements of the lines that start in it.
 */
export function behaviourMembers(node: SysmlTreeNode, tree: SysmlTree, lines: Relationship[], alone: boolean, describe: (child: SysmlTreeNode) => SysmlMemberDescription): SysmlMemberDescription[] {
  const sysml = node.element.sysml
  const members: SysmlMemberDescription[] = (sysml?.parameters ?? []).map(parameterDescription)
  /** The initial transitions of a state machine, from its start: `then Off;`, each right after its entry. */
  const initial = (start: SysmlTreeNode): SysmlMemberDescription[] =>
    lines.filter((line) => line.from === start.element.id && isBehaviourLine(tree, line) && !isSysmlElse(line.sysml)).map((line) => ({ kind: 'text', text: `then ${nameIn(tree, node, tree.nodes.get(line.to)!)};` }))
  // A state whose entry action says more than `entry;` starts there: its start is written as no `entry;` of its own.
  const startAfterEntry = sysml?.entry !== undefined ? node.children.find((child) => metaclassOf(child) === 'StartNode' && inState(child)) : undefined
  for (const which of STATE_ACTIONS) {
    if (sysml?.[which] === undefined) continue
    members.push({ kind: 'text', text: `${which} ${sysml[which]};` })
    if (which === 'entry' && startAfterEntry !== undefined && !alone) members.push(...initial(startAfterEntry))
  }
  if (alone) return members
  for (const child of node.children) {
    if (!isWrittenNode(child) || child === startAfterEntry) continue
    members.push(describe(child))
    if (metaclassOf(child) === 'StartNode' && inState(child)) members.push(...initial(child))
    members.push(...elseLinesAfter(child, tree, lines))
  }
  return [...members, ...behaviourLines(node, tree, lines)]
}

/** The header and body of a box the writer has no description for: written as text, the body as the writer writes one. */
function withBody(header: string, element: SysmlElementDescription): SysmlMemberDescription {
  const body = writeSysmlMember({ kind: 'element', metaclass: 'ActionUsage', ...(element.doc !== undefined && { doc: element.doc }), ...(element.members !== undefined && { members: element.members }) })
  return { kind: 'text', text: header + body.slice('action'.length) }
}

/** `<'s1'> name :> a :>> b`, or no name for a box named as its keyword says (`fork`). */
function named(element: SysmlElementDescription, keyword: string, typed = ''): string {
  const name = element.name === undefined || element.name === keyword ? '' : sysmlName(element.name)
  const short = element.shortName === undefined ? '' : `<${sysmlName(element.shortName)}>`
  const lines = [
    element.specializes !== undefined && element.specializes.length > 0 ? `:> ${element.specializes.join(', ')}` : '',
    element.redefines !== undefined && element.redefines.length > 0 ? `:>> ${element.redefines.join(', ')}` : '',
  ]
  return [([short, name].filter((part) => part !== '').join(' ') + typed).trim(), ...lines].filter((part) => part !== '').join(' ')
}

/** A box of behaviour the writer's descriptions do not say, as text: a perform, a send, an accept, a control node, a parallel state. Undefined for the rest. */
export function behaviourElement(node: SysmlTreeNode, element: SysmlElementDescription): SysmlMemberDescription | undefined {
  const sysml: SysmlElement | undefined = node.element.sysml
  if (sysml === undefined) return undefined
  const join = (...parts: (string | undefined)[]) => parts.filter((part) => part !== undefined && part !== '').join(' ')
  switch (sysml.metaclass) {
    case 'StartNode':
      return { kind: 'text', text: inState(node) ? 'entry;' : 'first start;' }
    case 'ForkNode':
    case 'JoinNode':
    case 'DecisionNode':
    case 'MergeNode': {
      const keyword = SYSML_BEHAVIOUR_KEYWORD[sysml.metaclass]
      return withBody(join(keyword, named(element, keyword)), element)
    }
    case 'PerformActionUsage': {
      const typed = element.type === undefined ? '' : ` : ${element.type}`
      const many = element.multiplicity === undefined ? '' : `[${element.multiplicity}]`
      // `perform steer;` names what it performs alone; a perform of its own name says it after `::>`.
      const own = (element.name !== undefined && element.name !== 'perform action') || element.shortName !== undefined || typed !== '' || many !== ''
      if (sysml.performs !== undefined && !own) return withBody(join('perform', sysml.performs, named(element, 'perform action')), element)
      return withBody(join('perform action', named(element, 'perform action', `${typed}${many}`), sysml.performs === undefined ? undefined : `::> ${sysml.performs}`), element)
    }
    case 'SendActionUsage': {
      const name = named(element, 'send')
      return withBody(join(name === '' ? undefined : `action ${name}`, 'send', sysml.payload ?? '()', sysml.via === undefined ? undefined : `via ${sysml.via}`, sysml.receiver === undefined ? undefined : `to ${sysml.receiver}`), element)
    }
    case 'AcceptActionUsage': {
      const name = named(element, 'accept')
      return withBody(join(name === '' ? undefined : `action ${name}`, 'accept', sysml.payload ?? 'when true', sysml.via === undefined ? undefined : `via ${sysml.via}`), element)
    }
    case 'StateDefinition':
    case 'StateUsage': {
      if (!sysml.isParallel) return undefined
      const text = writeSysmlMember(element)
      // SysML's parallel state has a body, an empty one too: `state On parallel { }`.
      return { kind: 'text', text: text.replace(/^([^\n]*?)( \{|;)(\n|$)/, (_, head: string, end: string, eol: string) => `${head} parallel${end === ';' ? ' { }' : end}${eol}`) }
    }
    default:
      return undefined
  }
}

// --- into an imported text

/** What the export's editing of an imported text gives this file. */
export interface SysmlBehaviourEdit {
  editor: SysmlTextEditor
  /** What the import reads of the text. */
  base: Diagram
  tree: SysmlTree
  lines: Relationship[]
  /** By the ids of the boxes the import read: the box of the diagram that names its element. */
  claimOf: ReadonlyMap<string, SysmlTreeNode>
  /** Where each box is in the editor's text, once the boxes are in place; an action's start written for an else is noted here. */
  handles: Map<SysmlTreeNode, SysmlEditTarget>
  guarded: (what: string, edit: () => void) => void
  atTop: () => { before?: SysmlEditTarget }
  /** The element of the text a box names, if it names one. */
  textOf: (node: SysmlTreeNode) => SysmlTextElement | undefined
}

/** The parts of behaviour of a box of the text edited in place: its parameters, a state's actions. What has no place in the text is refused in words. */
export function editBehaviourParts(
  text: SysmlTextElement,
  now: SysmlElement,
  was: SysmlElement,
  edit: { editor: SysmlTextEditor; guarded: (what: string, edit: () => void) => void; label: string; renamed: Map<SysmlTextElement, string>; isBoxText: (element: SysmlTextElement) => boolean },
): void {
  const { editor, guarded, label, renamed } = edit
  if (!!now.isParallel !== !!was.isParallel) guarded(label, () => editor.setParallel(text, !!now.isParallel))
  // What a send or an accept says, each part in its place; one with nothing to say says what the fresh text says.
  for (const part of ['payload', 'via', 'receiver'] as const) {
    if (now[part] === was[part]) continue
    const value = part === 'payload' && now.payload === undefined ? (now.metaclass === 'SendActionUsage' ? '()' : 'when true') : now[part]
    guarded(label, () => editor.setActionPart(text, part === 'receiver' ? 'to' : part, value))
  }
  if (now.performs !== was.performs) guarded(label, () => editor.setPerformed(text, now.performs))
  // A state's entry, do and exit: written anew where they were, or before the first member that is no doc.
  for (const which of STATE_ACTIONS) {
    if (now[which] === was[which]) continue
    const old = text.members.find((member) => member.membership === which && !isBareEntry(member) && stateAction(member) !== undefined)
    const place = old !== undefined ? { before: old } : (() => {
      const next = text.members.find((member) => member.metaclass !== 'Documentation')
      return next === undefined ? {} : { before: next }
    })()
    if (now[which] !== undefined) guarded(label, () => editor.addMember(text, `${which} ${now[which]};`, place))
    if (old !== undefined) guarded(label, () => editor.removeMember(old))
  }
  // Parameters: by their order when as many as before, else by their names; new ones after the last.
  const [rows, before] = [now.parameters ?? [], was.parameters ?? []]
  if (sameSysml(rows, before)) return
  const texts = text.members.filter((member) => isParameterText(member) && !edit.isBoxText(member))
  const editRow = (row: SysmlFeature, old: SysmlFeature, element: SysmlTextElement) => {
    if (row.name !== old.name) renamed.set(element, row.name)
    if (row.type !== old.type) guarded(label, () => editor.setReferences(element, 'typing', row.type === undefined ? [] : [row.type]))
    if (row.multiplicity !== old.multiplicity) guarded(label, () => editor.setMultiplicity(element, row.multiplicity))
    if (row.direction !== old.direction) guarded(label, () => editor.setDirection(element, row.direction ?? 'in'))
  }
  const kept = new Set<SysmlTextElement>()
  const fresh: SysmlFeature[] = []
  if (rows.length === before.length && texts.length === before.length) rows.forEach((row, at) => editRow(row, before[at]!, texts[at]!))
  else {
    const left = new Set(texts.map((_, at) => at))
    for (const row of rows) {
      const at = before.findIndex((old, index) => left.has(index) && old.name === row.name)
      if (at < 0 || texts[at] === undefined) {
        fresh.push(row)
        continue
      }
      left.delete(at)
      kept.add(texts[at]!)
      editRow(row, before[at]!, texts[at]!)
    }
    for (const at of left) guarded(label, () => editor.removeMember(texts[at]!))
  }
  if (rows.length === before.length && texts.length === before.length) return
  const last = [...texts].reverse().find((one) => kept.has(one))
  const members = text.members
  const next = last === undefined ? members.find((member) => member.metaclass !== 'Documentation' && !texts.includes(member)) : members.slice(members.indexOf(last) + 1).find((member) => !texts.includes(member) || kept.has(member))
  for (const row of fresh) guarded(label, () => editor.addMember(text, parameterDescription(row), next === undefined ? {} : { before: next }))
}

/**
 * Where a new pin goes in the text of its action (SysML 6/10): right after the parameters there, or
 * before the first member that is no doc where it has none; undefined for a box that is no pin, or
 * an owner of no text, where it goes at the end as any new box. A member that went from the owner
 * (moved out) is no place.
 */
export function pinPlace(node: SysmlTreeNode, owner: SysmlTextElement | undefined, editor: SysmlTextEditor, handle: SysmlEditTarget | undefined): SysmlPlace | undefined {
  if (!isSysmlPin(node.element.sysml) || owner === undefined || handle === undefined) return undefined
  const there = new Set(editor.members(handle).map((member) => editor.span(member).start))
  const members = owner.members.filter((member) => there.has(editor.span(member).start))
  const last = members.reduce((at, member, index) => (isParameterText(member) ? index : at), -1)
  const next = last >= 0 ? members[last + 1] : members.find((member) => member.metaclass !== 'Documentation')
  return next === undefined ? {} : { before: next }
}

/** The successions and transitions of an imported text, written where the lines changed. */
export function editBehaviourLines(edit: SysmlBehaviourEdit): void {
  const { editor, base, tree, lines, claimOf, handles, guarded, atTop, textOf } = edit
  /**
   * How a new statement names a box: as the tree names it, but a box whose element has no name in
   * the text (`accept go;`) is given one there first (`action accept1 accept go;`); one in another
   * owner than the statement's is refused in words, as no name written here would find it.
   */
  const given = new Set<SysmlTreeNode>()
  const naming: Naming = (owner, node, end, line) => {
    const text = textOf(node)
    const metaclass = metaclassOf(node)
    // A box renamed in the app is named in the text by that name (the renames are written later).
    const keywordNamed = metaclass !== undefined && node.element.name === SYSML_KEYWORD[metaclass as keyof typeof SYSML_KEYWORD]
    if (text === undefined || text.effectiveName !== undefined || !keywordNamed || metaclass === 'StartNode' || metaclass === 'DoneNode') return nameIn(tree, owner, node)
    if (given.has(node) && node.parent === owner) return nameIn(tree, owner, node)
    const what = `The ${line.sysml?.metaclass === 'Transition' ? 'transition' : 'succession'} ${end} "${node.element.name}"`
    if (node.parent !== owner) {
      throw new DiagramFormatError(`${what} could not be written into its SysML v2 text: "${node.element.name}" has no name there and stands in "${node.parent?.element.name ?? 'the top of the text'}", not in "${owner?.element.name ?? 'the top of the text'}", where the ${line.sysml?.metaclass === 'Transition' ? 'transition' : 'succession'} is written`)
    }
    // Not a name of the text's owner either (a member that is no box: an attribute, a kept statement).
    const texts = new Set((text.owner?.members ?? []).flatMap((one) => (one.calledName === undefined ? [] : [one.calledName])))
    const name = giveName(tree, node, (one) => texts.has(one))
    guarded(what, () => editor.rename(text, name))
    given.add(node)
    return nameIn(tree, owner, node)
  }
  const baseById = new Map(base.elements.map((element) => [element.id, element]))
  /** The box of the diagram a box the import read is: its claim, or the start or done of the same owner. */
  const mapped = (id: string): string | undefined => {
    const claim = claimOf.get(id)
    if (claim !== undefined) return claim.element.id
    const box = baseById.get(id)
    const metaclass = box?.sysml?.metaclass
    if (box?.inside === undefined || (metaclass !== 'StartNode' && metaclass !== 'DoneNode')) return undefined
    return claimOf.get(box.inside)?.children.find((child) => metaclassOf(child) === metaclass && child.element.sysml?.origin === undefined)?.element.id
  }
  const wanted = lines.filter((line) => isBehaviourLine(tree, line))
  const left = new Set(wanted)
  const stale: { line: Relationship; from?: string; to?: string; element: SysmlTextElement; header: boolean }[] = []
  for (const line of base.relationships) {
    if (!isSysmlBehaviourLine(line.sysml?.metaclass)) continue
    const statement = sysmlBehaviourStatement(line)
    if (statement === undefined) continue
    const [from, to] = [mapped(line.from), mapped(line.to)]
    const same = [...left].find((one) => one.from === from && one.to === to && sameSysml(one.sysml, line.sysml))
    if (same !== undefined) {
      left.delete(same)
      continue
    }
    stale.push({ line, ...(from !== undefined && { from }), ...(to !== undefined && { to }), ...statement })
  }
  /** Where an else succession goes: right after its source and the target successions that follow it (`if … then …;`). */
  const afterSource = (handle: SysmlEditTarget | undefined, source: SysmlTreeNode): SysmlPlace => {
    let own = handles.get(source)
    // An action's start of no element (`first start then a;`): `first start;` of its own at the end of the action, the else after it.
    if (own === undefined && metaclassOf(source) === 'StartNode' && !inState(source) && handle !== undefined) {
      guarded('An else succession', () => {
        own = editor.addMember(handle, 'first start;')
        handles.set(source, own)
      })
    }
    if (own === undefined) throw new DiagramFormatError(`The else succession from "${source.element.name}" could not be written into its SysML v2 text: "${source.element.name}" is no element of it`)
    const members = editor.members(handle)
    const start = editor.span(own).start
    let at = members.findIndex((member) => editor.span(member).start === start) + 1
    const first = at
    while (at > 0 && at < members.length && FOLLOWING.has(members[at]!.node.kind)) at++
    // Indented as the statements before it that follow the source, if there are any.
    const like = at > first ? { indentAs: members[at - 1]! } : {}
    return at > 0 && at < members.length ? { before: members[at]!, ...like } : like
  }
  const add = (line: Relationship, before?: SysmlEditTarget, name?: string, target = false) => {
    const owner = ownerOf(tree, line)
    const handle = owner === undefined ? undefined : handles.get(owner)
    if (owner !== undefined && handle === undefined) return
    const source = tree.nodes.get(line.from)!
    // After a state's own `entry;`: `then Off;`, right after it.
    if (isEntryLine(tree, line) && source.element.sysml?.origin !== undefined && handles.get(source) !== undefined) {
      const members = editor.members(handle)
      const start = editor.span(handles.get(source)!).start
      const after = members[members.findIndex((member) => editor.span(member).start === start) + 1]
      guarded('A succession', () => editor.addMember(handle, `then ${naming(owner, tree.nodes.get(line.to)!, 'to', line)};`, after === undefined ? {} : { before: after }))
      return
    }
    // From a state machine's start of no element: `then Off;` right after its entry action (`entry action init { … }`) and the `then`s that follow it, or after an `entry;` of its own.
    if (isEntryLine(tree, line) && source.element.sysml?.origin === undefined && handle !== undefined && owner !== undefined) {
      const entry = textOf(owner)?.members.find((member) => member.membership === 'entry' && !isBareEntry(member))
      const written = `then ${naming(owner, tree.nodes.get(line.to)!, 'to', line)};`
      guarded('A succession', () => {
        if (entry === undefined) {
          editor.addMember(handle, 'entry;')
          editor.addMember(handle, written)
          return
        }
        const members = editor.members(handle)
        const start = editor.span(entry).start
        let at = members.findIndex((member) => editor.span(member).start === start) + 1
        while (at > 0 && at < members.length && members[at]!.node.kind === 'SuccessionAsUsage') at++
        editor.addMember(handle, written, at > 0 && at < members.length ? { before: members[at]! } : {})
      })
      return
    }
    const place = isSysmlElse(line.sysml) && !isStateElse(tree, line) ? afterSource(handle, source) : before !== undefined ? { before } : owner === undefined ? atTop() : {}
    // A target succession only where it reads as one: in an action, not a state (there `if g then b;` is a transition).
    const asTarget = target && !isSysmlState(metaclassOf(owner))
    guarded(line.sysml?.metaclass === 'Transition' || isStateElse(tree, line) ? 'A transition' : 'A succession', () => editor.addMember(handle, statementText(tree, line, name, asTarget, naming, lines), place))
  }
  for (const { line, from, to, element, header } of stale) {
    // A state machine's initial `then Off;` (after `entry;` or an entry action) to another state: its name written anew in place.
    const source = from === undefined ? undefined : tree.nodes.get(from)
    const ends = element.references.filter((reference) => reference.role === 'end')
    if (!header && source !== undefined && metaclassOf(source) === 'StartNode' && inState(source) && element.afterThen && ends.length === 1) {
      const retarget = [...left].find((one) => one.from === from && isEntryLine(tree, one) && sameSysml(one.sysml, line.sysml))
      const name = retarget === undefined ? undefined : naming(ownerOf(tree, retarget), tree.nodes.get(retarget.to)!, 'to', retarget)
      if (retarget !== undefined && name !== undefined && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && ends[0]!.node.kind === 'QualifiedName') {
        left.delete(retarget)
        guarded('A succession', () => editor.replaceReference(ends[0]!, [name]))
        continue
      }
    }
    const instead = from === undefined || to === undefined ? undefined : [...left].find((one) => one.from === from && one.to === to && one.sysml?.metaclass === line.sysml?.metaclass && !isEntryLine(tree, one))
    if (header) {
      // The `then` of a box's own header goes with its box; a box still there loses its `then`, and a line changed is written before it.
      if (to === undefined) continue
      guarded(`"${tree.nodes.get(to)?.element.name}"`, () => editor.setThen(element, false))
      if (instead !== undefined) {
        left.delete(instead)
        add(instead, element)
      }
      continue
    }
    if (instead !== undefined) {
      left.delete(instead)
      add(instead, element, declaredName(element), isTargetStatement(element))
    }
    try {
      editor.removeMember(element)
    } catch (error) {
      // Inside a box already taken out.
      if (!(error instanceof SysmlEditError)) throw error
    }
  }
  for (const line of wanted) if (left.has(line)) add(line)
}
