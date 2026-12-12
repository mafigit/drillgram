import { CASE_BOXES, caseObjective, includeLine, sysmlMessage } from './importCases'
import { featureIn, nameIn } from './exportRequirements'
import { sysmlComment, sysmlName } from './writer'
import { isSysmlUsage } from '../model'
import { isVerificationCase } from '../cases'
import { parseSysmlMessage, printSysmlMessage } from '../sequence'
import type { SysmlMessageEvents } from '../sequence'
import { DiagramFormatError } from '../../diagram/model'
import type { RequirementEdit } from './exportRequirements'
import type { SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { Diagram, Relationship } from '../../diagram/model'

// Cases and sequences written as SysML v2 text (SysML 7/10), for the export (`export.ts`): a case's
// objective, with the verifies of a verification case in it; an include in the use case that
// includes; the messages of a sequence view in their order. A drawn model is written fresh; an
// imported text is edited only where the workspace differs from what the import reads of it.
//
// - An objective is `objective { doc /* … */ verify R; }`, after the case's subject. A verify from a
//   verification case is its objective's; one from any other box stays the requirements' (SysML 5/10).
// - An include to a definition is `include use case name : Start;`, to a usage `include start;`
//   (`include use case name :> start;` with a name), in the use case that includes.
// - A sequence's messages stand in the box all their lifelines stand in (else at the top of the
//   file), at its end: `message start of StartCmd from driver to car;`, each after the first with
//   `then` in a definition's or a usage's body, where SysML takes it (not in a package's).
// - Edited, an objective that changed is written anew where it stood; an include whose line is
//   still there stays as written, one whose line is gone goes, a new one is written in its use
//   case; the messages stay as written as far as they are the same and in the same order, and the
//   rest are written anew after them.

/** A sequence as the export writes it: the box its messages stand in (none: the top) and its messages in order. */
export interface SysmlSequenceWritten {
  owner: SysmlTreeNode | undefined
  messages: { from: string; to: string; text: string; events?: SysmlMessageEvents }[]
}

/** A message's text as SysML writes it: its name quoted where needed. */
const messageText = (text: string) => printSysmlMessage(parseSysmlMessage(text))

/** The box all of these stand in, the innermost one; none at the top. */
function around(tree: SysmlTree, ids: string[]): SysmlTreeNode | undefined {
  const chains = ids.map((id) => {
    const chain: SysmlTreeNode[] = []
    for (let at = tree.nodes.get(id)?.parent; at !== undefined; at = at.parent) chain.unshift(at)
    return chain
  })
  let owner: SysmlTreeNode | undefined
  for (let depth = 0; chains.every((chain) => chain[depth] !== undefined && chain[depth] === chains[0]![depth]); depth++) owner = chains[0]![depth]
  return owner
}

/** The sequences of a diagram (`Diagram.referred`, those drawn as SysML's sequence view) whose lifelines all are boxes of the text. */
export function sysmlSequences(diagram: Diagram, tree: SysmlTree): SysmlSequenceWritten[] {
  return Object.values(diagram.referred ?? {}).flatMap((one) => {
    if (one.notation !== 'sysmlSequence') return []
    const lifelines = one.interaction.lifelines.map((lifeline) => lifeline.object)
    if (lifelines.length === 0 || !lifelines.every((id) => tree.nodes.has(id))) return []
    const messages = one.interaction.fragments.flatMap((fragment) =>
      'from' in fragment && tree.nodes.has(fragment.from) && tree.nodes.has(fragment.to) ? [{ from: fragment.from, to: fragment.to, text: messageText(fragment.text), ...(fragment.sysml !== undefined && { events: fragment.sysml }) }] : [],
    )
    return messages.length === 0 ? [] : [{ owner: around(tree, lifelines), messages }]
  })
}

/** Whether a line is a verify from a verification case: written in its objective, not as a statement of requirements. */
export function isCaseVerify(tree: SysmlTree, line: Relationship): boolean {
  return line.sysml?.metaclass === 'Verify' && isVerificationCase(tree.nodes.get(line.from)?.element.sysml?.metaclass)
}

/** The objective of a case as its member writes it; none when it says nothing. */
function objectiveText(tree: SysmlTree, node: SysmlTreeNode, lines: Relationship[]): string | undefined {
  const doc = node.element.sysml?.objective
  const verifies = lines.filter((line) => line.from === node.element.id && isCaseVerify(tree, line) && tree.nodes.has(line.to)).map((line) => `    verify ${featureIn(tree, node, line.to)};`)
  if (doc === undefined && verifies.length === 0) return undefined
  const written = doc === undefined ? [] : `doc ${sysmlComment(doc)}`.split('\n').map((line) => `    ${line}`)
  return ['objective {', ...written, ...verifies, '}'].join('\n')
}

/** What a case writes as members of its box, fresh, after its subject: its objective. */
export function caseMembers(tree: SysmlTree, node: SysmlTreeNode, lines: Relationship[]): SysmlMemberDescription[] {
  const objective = objectiveText(tree, node, lines)
  return objective === undefined ? [] : [{ kind: 'text', text: objective }]
}

/** An include as its use case writes it. */
function includeText(tree: SysmlTree, owner: SysmlTreeNode, line: Relationship): string {
  const target = tree.nodes.get(line.to)!
  const label = line.label === undefined ? undefined : sysmlName(line.label)
  if (isSysmlUsage(target.element.sysml?.metaclass)) return label === undefined ? `include ${featureIn(tree, owner, line.to)};` : `include use case ${label} :> ${featureIn(tree, owner, line.to)};`
  return `include use case ${label === undefined ? '' : `${label} `}: ${nameIn(tree, owner, line.to)};`
}

const isInclude = (tree: SysmlTree, line: Relationship) => line.sysml?.metaclass === 'Include' && tree.nodes.has(line.from) && tree.nodes.has(line.to)

/** Whether `then` may stand before a message in an owner: in a definition's or a usage's body, not a package's nor the file's. */
const takesThen = (owner: SysmlTreeNode | undefined) => owner !== undefined && owner.element.sysml?.metaclass !== 'Package' && !owner.boundary

/** A message as written: `then message start of StartCmd from driver to car;`. */
function messageStatement(tree: SysmlTree, owner: SysmlTreeNode | undefined, message: SysmlSequenceWritten['messages'][number], then: boolean): string {
  const text = message.text === '' ? '' : `${message.text} `
  // An end at an event occurrence names it after its lifeline: `driver.turnKey`.
  const end = (box: string, event: string | undefined) => [featureIn(tree, owner, box), ...(event === undefined ? [] : event.split('.').map(sysmlName))].join('.')
  return `${then ? 'then ' : ''}message ${text}from ${end(message.from, message.events?.fromEvent)} to ${end(message.to, message.events?.toEvent)};`
}

/** The statements of cases and sequences standing in an owner (undefined: the top), as members of a fresh text: its includes, then its messages. */
export function caseStatements(tree: SysmlTree, owner: SysmlTreeNode | undefined, lines: Relationship[], sequences: SysmlSequenceWritten[]): SysmlMemberDescription[] {
  const includes = owner === undefined ? [] : lines.filter((line) => isInclude(tree, line) && line.from === owner.element.id).map((line) => includeText(tree, owner, line))
  const messages = sequences.filter((one) => one.owner === owner).flatMap((one) => one.messages)
  const written = messages.map((message, at) => messageStatement(tree, owner, message, at > 0 && takesThen(owner)))
  return [...includes, ...written].map((text) => ({ kind: 'text', text }))
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * The objectives, includes and messages of an imported text, edited (SysML 7/10), as the
 * statements of requirements are (`editRequirementStatements`).
 */
export function editCaseStatements(edit: RequirementEdit, sequences: SysmlSequenceWritten[]): void {
  const { document, editor, tree, lines } = edit
  const box = (reference: SysmlTextReference) => edit.boxNow(document.resolve(reference))
  const inBox = (element: SysmlTextElement) => element.owner === undefined || edit.isBoxText(element.owner)

  // Objectives: written anew where one changed.
  for (const element of document.all()) {
    if (!/Case(Definition|Usage)$/.test(element.metaclass) || CASE_BOXES[element.metaclass] === undefined || !edit.isBoxText(element)) continue
    const id = edit.boxNow(element)
    const node = id === null || id === undefined ? undefined : tree.nodes.get(id)
    if (node === undefined) continue
    const read = element.members.map((member) => ({ member, objective: caseObjective(member, element, box) })).find((one) => one.objective !== undefined)
    const now = { doc: node.element.sysml?.objective, verifies: lines.filter((line) => line.from === id && isCaseVerify(tree, line) && tree.nodes.has(line.to)).map((line) => line.to) }
    if (read !== undefined && same({ doc: read.objective!.doc, verifies: read.objective!.verifies }, now)) continue
    if (read === undefined && now.doc === undefined && now.verifies.length === 0) continue
    const text = objectiveText(tree, node, lines)
    const label = `"${node.element.name}"`
    if (read === undefined) {
      if (element.members.some((member) => member.membership === 'objective')) throw new DiagramFormatError(`${label} could not be written into its SysML v2 text: its objective says more than a doc and verifies, and is kept as written`)
      // After its subject and its doc, before the rest.
      const next = element.members.find((member) => member.metaclass !== 'Documentation' && member.membership !== 'subject')
      edit.guarded(label, () => editor.addMember(element, text!, next === undefined ? {} : { before: next }))
      continue
    }
    const next = element.members[element.members.indexOf(read.member) + 1]
    edit.guarded(label, () => {
      editor.removeMember(read.member)
      if (text !== undefined) editor.addMember(element, text, next === undefined ? {} : { before: next })
    })
  }

  // Includes: as the statements of requirements.
  const wanted = lines.filter((line) => isInclude(tree, line))
  const left = new Set(wanted)
  for (const element of document.all()) {
    if (!inBox(element)) continue
    const owner = element.owner === undefined ? undefined : edit.boxNow(element.owner)
    const read = includeLine(element, owner ?? undefined, box)
    if (read === undefined) continue
    const found = read === null ? undefined : [...left].find((line) => line.from === read.from && line.to === read.to && line.label === read.label)
    if (found !== undefined) {
      left.delete(found)
      continue
    }
    edit.guarded('An include', () => editor.removeMember(element))
  }
  for (const line of wanted) {
    if (!left.has(line)) continue
    const owner = tree.nodes.get(line.from)!
    const target = edit.handle(owner)
    edit.guarded('An include', () => editor.addMember(target, includeText(tree, owner, line), target === undefined ? edit.atTop() : {}))
  }

  // Messages: the same as far as they are the same and in order; the rest anew after them.
  const read = new Map<SysmlTreeNode | undefined, { element: SysmlTextElement; from: string | null | undefined; to: string | null | undefined; text: string; events: SysmlMessageEvents | undefined }[]>()
  const owners = new Map<SysmlTreeNode | undefined, SysmlTextElement | undefined>()
  for (const element of document.all()) {
    if (!inBox(element)) continue
    const message = sysmlMessage(element, (reference) => document.resolve(reference), edit.isBoxText)
    if (message === undefined) continue
    const ownerId = element.owner === undefined ? undefined : edit.boxNow(element.owner)
    if (ownerId === null) continue
    const owner = ownerId === undefined ? undefined : tree.nodes.get(ownerId)
    if (element.owner !== undefined && owner === undefined) continue
    owners.set(owner, element.owner)
    read.set(owner, [...(read.get(owner) ?? []), { element, from: edit.boxNow(message.from), to: edit.boxNow(message.to), text: message.text, events: message.events }])
  }
  const now = new Map<SysmlTreeNode | undefined, SysmlSequenceWritten['messages']>()
  for (const one of sequences) now.set(one.owner, [...(now.get(one.owner) ?? []), ...one.messages])
  for (const owner of new Set([...read.keys(), ...now.keys()])) {
    const was = read.get(owner) ?? []
    const wantedHere = now.get(owner) ?? []
    let kept = 0
    const alike = (one: (typeof was)[number], other: (typeof wantedHere)[number]) => one.from === other.from && one.to === other.to && one.text === other.text && same(one.events, other.events)
    while (kept < was.length && kept < wantedHere.length && alike(was[kept]!, wantedHere[kept]!)) kept++
    const gone = new Set(was.slice(kept).map((one) => one.element))
    for (const element of gone) edit.guarded('A message', () => editor.removeMember(element))
    if (kept === wantedHere.length) continue
    // `then` after a message only: the last message kept, where it is the last member that stays.
    const text = owners.get(owner)
    const last = text?.members.filter((member) => !gone.has(member)).at(-1)
    let after = kept > 0 && last === was[kept - 1]!.element
    const target = owner === undefined ? undefined : edit.handle(owner)
    for (const message of wantedHere.slice(kept)) {
      const statement = messageStatement(tree, owner, message, after && takesThen(owner))
      edit.guarded('A message', () => editor.addMember(target, statement, target === undefined ? edit.atTop() : {}))
      after = true
    }
  }
}
