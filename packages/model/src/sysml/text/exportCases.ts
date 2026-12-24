import { CASE_BOXES, caseObjective, includeLine, messageOrderPairs, messageSuccession, sysmlMessage } from './importCases'
import { featureIn, nameIn, partTexts } from './exportRequirements'
import { sysmlComment, sysmlName } from './writer'
import { isSysmlUsage } from '../model'
import { isSysmlCase, isVerificationCase } from '../cases'
import { parseSysmlMessage, sysmlFollowPairs, sysmlMessageOrder, sysmlMessagesByOwner, sysmlSequences } from '../sequence'
import type { SysmlMessageEvents, SysmlSequenceWritten } from '../sequence'
import { DiagramFormatError } from '../../diagram/model'
import type { RequirementEdit } from './exportRequirements'
import type { SysmlRequirementParts } from '../requirements'
import type { SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { Relationship } from '../../diagram/model'

export { sysmlSequences }
export type { SysmlSequenceWritten }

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

/** Whether a line is a verify from a verification case: written in its objective, not as a statement of requirements. */
export function isCaseVerify(tree: SysmlTree, line: Relationship): boolean {
  return line.sysml?.metaclass === 'Verify' && isVerificationCase(tree.nodes.get(line.from)?.element.sysml?.metaclass)
}

/** The objective of a case as its member writes it: its doc, its concerns and frames, its verifies; none when it says nothing. */
function objectiveText(tree: SysmlTree, node: SysmlTreeNode, lines: Relationship[]): string | undefined {
  const sysml = node.element.sysml
  const doc = sysml?.objective
  const verifies = lines.filter((line) => line.from === node.element.id && isCaseVerify(tree, line) && tree.nodes.has(line.to)).map((line) => `    verify ${featureIn(tree, node, line.to)};`)
  const rows = sysml === undefined || !isSysmlCase(sysml.metaclass) ? [] : (['concerns', 'frames'] as const).flatMap((part) => partTexts(sysml, part)).flatMap((row) => row.split('\n').map((line) => `    ${line}`))
  if (doc === undefined && verifies.length === 0 && rows.length === 0) return undefined
  const written = doc === undefined ? [] : `doc ${sysmlComment(doc)}`.split('\n').map((line) => `    ${line}`)
  return ['objective {', ...written, ...rows, ...verifies, '}'].join('\n')
}

/** A case's stakeholders, concerns and frames, as compared. */
const caseRows = (parts: Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'> | undefined) => ({ stakeholders: parts?.stakeholders, concerns: parts?.concerns, frames: parts?.frames })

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

/**
 * A message as written: `then message start of StartCmd from driver to car;`; one of no ends (#103)
 * with none, `message setSpeed of SetSpeed;`, while its lifelines' boxes still say where it starts
 * and ends (`event setSpeed.sourceEvent;`, kept in their text).
 */
function messageStatement(tree: SysmlTree, owner: SysmlTreeNode | undefined, message: SysmlSequenceWritten['messages'][number], then: boolean): string {
  const text = message.text === '' ? '' : `${message.text} `
  if (message.events?.byEvents && saysEnd(tree, message.from, message.text, 'sourceEvent') && saysEnd(tree, message.to, message.text, 'targetEvent')) return `${then ? 'then ' : ''}message ${message.text};`
  // An end at an event occurrence names it after its lifeline: `driver.turnKey`.
  const end = (box: string, event: string | undefined) => [featureIn(tree, owner, box), ...(event === undefined ? [] : event.split('.').map(sysmlName))].join('.')
  return `${then ? 'then ' : ''}message ${text}from ${end(message.from, message.events?.fromEvent)} to ${end(message.to, message.events?.toEvent)};`
}

/** Whether a lifeline's box says, in its kept text, where a message starts or ends: `event setSpeed.sourceEvent;`. */
function saysEnd(tree: SysmlTree, lifeline: string, text: string, end: 'sourceEvent' | 'targetEvent'): boolean {
  const name = parseSysmlMessage(text).name
  if (name === undefined) return false
  const kept = tree.nodes.get(lifeline)?.element.sysml?.unmapped ?? []
  return kept.some((one) => one.replace(/\s+/g, ' ').trim() === `event ${sysmlName(name)}.${end};`)
}

/** The name of a message, as its text says it. */
const messageName = (message: { text: string }) => parseSysmlMessage(message.text).name

/** The successions the order of these messages keeps, as their statements: `first pong then ping;`, of each message after one it follows. */
function successionsKept(messages: SysmlSequenceWritten['messages']): { first: string; then: string; text: string }[] {
  const named = messages.map((message) => ({ name: messageName(message), follows: message.follows }))
  return sysmlFollowPairs(named).flatMap(([first, then]) => {
    if (first >= then) return []
    const [a, b] = [named[first]!.name!, named[then]!.name!]
    return [{ first: a, then: b, text: `first ${sysmlName(a)} then ${sysmlName(b)};` }]
  })
}

/** The statements of cases and sequences standing in an owner (undefined: the top), as members of a fresh text: its includes, then its messages and the successions between them. */
export function caseStatements(tree: SysmlTree, owner: SysmlTreeNode | undefined, lines: Relationship[], sequences: SysmlSequenceWritten[]): SysmlMemberDescription[] {
  const includes = owner === undefined ? [] : lines.filter((line) => isInclude(tree, line) && line.from === owner.element.id).map((line) => includeText(tree, owner, line))
  const messages = sequences.filter((one) => one.owner === owner).flatMap((one) => one.messages)
  const written = messages.map((message, at) => messageStatement(tree, owner, message, at > 0 && takesThen(owner)))
  return [...includes, ...written, ...successionsKept(messages).map((one) => one.text)].map((text) => ({ kind: 'text', text }))
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * The objectives, includes and messages of an imported text, edited (SysML 7/10), as the
 * statements of requirements are (`editRequirementStatements`).
 */
export function editCaseStatements(edit: RequirementEdit, sequences: SysmlSequenceWritten[]): void {
  const { document, editor, tree, lines } = edit
  const box = (reference: SysmlTextReference) => edit.boxNow(document.resolveTo(reference, (one) => edit.boxNow(one) !== undefined))
  const inBox = (element: SysmlTextElement) => element.owner === undefined || edit.isBoxText(element.owner)

  // Objectives: written anew where one changed.
  for (const element of document.all()) {
    if (!/Case(Definition|Usage)$/.test(element.metaclass) || CASE_BOXES[element.metaclass] === undefined || !edit.isBoxText(element)) continue
    const id = edit.boxNow(element)
    const node = id === null || id === undefined ? undefined : tree.nodes.get(id)
    if (node === undefined) continue
    const read = element.members.map((member) => ({ member, objective: caseObjective(member, element, box, document.text) })).find((one) => one.objective !== undefined)
    const now = { doc: node.element.sysml?.objective, rows: caseRows(node.element.sysml), verifies: lines.filter((line) => line.from === id && isCaseVerify(tree, line) && tree.nodes.has(line.to)).map((line) => line.to) }
    if (read !== undefined && same({ doc: read.objective!.doc, rows: caseRows(read.objective!.rows), verifies: read.objective!.verifies }, now)) continue
    if (read === undefined && now.doc === undefined && now.verifies.length === 0 && Object.values(now.rows).every((rows) => rows === undefined)) continue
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

  // Messages: the same as far as they are the same and in order (the order their successions give,
  // as the import reads it); the rest anew after them. A succession between them stays where the
  // order drawn keeps it, goes where it does not, and is written where the order drawn has a new one.
  type Read = { element: SysmlTextElement; from: string | null | undefined; to: string | null | undefined; text: string; events: SysmlMessageEvents | undefined }
  const read = new Map<SysmlTreeNode | undefined, Read[]>()
  const owners = new Map<SysmlTreeNode | undefined, SysmlTextElement | undefined>()
  const resolve = (reference: SysmlTextReference) => document.resolveTo(reference, edit.isBoxText) ?? document.resolve(reference)
  const isMessage = (one: SysmlTextElement) => sysmlMessage(one, resolve, edit.isBoxText, document.elements) !== undefined
  const successions = new Map<SysmlTextElement | undefined, { element: SysmlTextElement; first: SysmlTextElement; then: SysmlTextElement }[]>()
  for (const element of document.all()) {
    if (!inBox(element)) continue
    const succession = messageSuccession(element, resolve, isMessage)
    if (succession !== undefined) successions.set(element.owner, [...(successions.get(element.owner) ?? []), { element, ...succession }])
  }
  for (const element of document.all()) {
    if (!inBox(element)) continue
    const message = sysmlMessage(element, resolve, edit.isBoxText, document.elements)
    if (message === undefined) continue
    const ownerId = element.owner === undefined ? undefined : edit.boxNow(element.owner)
    if (ownerId === null) continue
    const owner = ownerId === undefined ? undefined : tree.nodes.get(ownerId)
    if (element.owner !== undefined && owner === undefined) continue
    owners.set(owner, element.owner)
    read.set(owner, [...(read.get(owner) ?? []), { element, from: edit.boxNow(message.from), to: edit.boxNow(message.to), text: message.text, events: message.events }])
  }
  const now = sysmlMessagesByOwner(sequences)
  for (const owner of new Set([...read.keys(), ...now.keys()])) {
    const written = read.get(owner) ?? []
    const statements = successions.get(owners.get(owner)) ?? []
    const was = sysmlMessageOrder(written, messageOrderPairs(written, statements))
    const wantedHere = now.get(owner) ?? []
    const kept = successionsKept(wantedHere)
    const left = new Set(kept)
    for (const statement of statements) {
      const still = [...left].find((one) => one.first === statement.first.name && one.then === statement.then.name)
      if (still !== undefined) left.delete(still)
      else edit.guarded('A succession', () => editor.removeMember(statement.element))
    }
    const target = owner === undefined ? undefined : edit.handle(owner)
    const addSuccessions = () => {
      for (const one of kept) if (left.has(one)) edit.guarded('A succession', () => editor.addMember(target, one.text, target === undefined ? edit.atTop() : {}))
    }
    let held = 0
    const alike = (one: (typeof was)[number], other: (typeof wantedHere)[number]) => one.from === other.from && one.to === other.to && one.text === other.text && same(one.events, other.events)
    while (held < was.length && held < wantedHere.length && alike(was[held]!, wantedHere[held]!)) held++
    const gone = new Set(was.slice(held).map((one) => one.element))
    for (const element of gone) edit.guarded('A message', () => editor.removeMember(element))
    if (held === wantedHere.length) {
      addSuccessions()
      continue
    }
    // `then` after a message only: the last message kept, where it is the last member that stays.
    const text = owners.get(owner)
    const last = text?.members.filter((member) => !gone.has(member) && !statements.some((one) => one.element === member && !kept.some((k) => k.first === one.first.name && k.then === one.then.name))).at(-1)
    let after = held > 0 && last === was[held - 1]!.element
    for (const message of wantedHere.slice(held)) {
      const statement = messageStatement(tree, owner, message, after && takesThen(owner))
      edit.guarded('A message', () => editor.addMember(target, statement, target === undefined ? edit.atTop() : {}))
      after = true
    }
    addSuccessions()
  }
}
