import { isSysmlToken, isTrivia } from './cst'
import { isStakeholderRow, isSubjectRow, requirementLines, stakeholderRows } from './importRequirements'
import { isVerificationCase } from '../cases'
import { printSysmlMessage } from '../sequence'
import type { SysmlMessageEvents } from '../sequence'
import type { SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlCaseParts } from '../cases'
import type { SysmlRequirementParts } from '../requirements'
import { tidySysmlFeature } from '../model'
import type { SysmlFeature, SysmlMetaclass } from '../model'

// Cases and sequences read into boxes, lines and messages (SysML 7/10), for the import
// (`import.ts`) and for the export of an imported text (`exportCases.ts`), which must read a text
// exactly as the import does.
//
// - A use case, an analysis case and a verification case, each a definition or a usage, is a box;
//   an actor (`actor driver : Driver;`) a box inside its case. A stakeholder stays text: no view
//   draws one yet. The anonymous `verification { objective { verify R; } }` that the export of
//   requirements writes in a box (SysML 5/10) is no box: it is a verify from that box.
// - A case's first `subject v : Vehicle;` is its subject, as a requirement's is. Its first
//   `objective` that holds no more than a doc, concerns and frames (rows of the case, as a
//   requirement's) and, in a verification case, `verify R;` statements whose requirements are boxes,
//   is its objective (the doc) and a line `Verify` from the case to each requirement. An objective
//   that says more (a stakeholder too, a parameter) stays text, whole.
// - `include use case name : Start;`, `include start;` and `include use case name :> start;` in a
//   box, with no body, are a line `Include` from that box to Start (or start), labelled with the
//   name, where the target is a box; else text.
// - `message name of Payload from a to b;` (also after `then`) whose ends are boxes that stand in
//   the same owner as the message, or event occurrences in them, is a message of that owner's
//   sequence, in the order of the text; else text. A succession between two such messages of one
//   owner (`first pong then ping;`, no name and no body) orders them, as the view draws them.

/** The cases' metaclasses of the text that are boxes, for `BOXES`. */
export const CASE_BOXES: Readonly<Record<string, SysmlMetaclass>> = {
  UseCaseDefinition: 'UseCaseDefinition',
  UseCaseUsage: 'UseCaseUsage',
  AnalysisCaseDefinition: 'AnalysisCaseDefinition',
  AnalysisCaseUsage: 'AnalysisCaseUsage',
  VerificationCaseDefinition: 'VerificationCaseDefinition',
  VerificationCaseUsage: 'VerificationCaseUsage',
  // The owners and lifelines of a sequence (sysml/occurrences.ts).
  OccurrenceDefinition: 'OccurrenceDefinition',
  OccurrenceUsage: 'OccurrenceUsage',
}

/** The metaclass of the box an element is by its membership: an actor is a part usage owned as an actor. */
export function caseBoxMetaclass(element: SysmlTextElement): SysmlMetaclass | undefined {
  return element.membership === 'actor' && element.metaclass === 'PartUsage' ? 'ActorUsage' : undefined
}

/** Whether an element the box list names is a box here: not a stakeholder, not the requirements' anonymous verification of a verify. */
export function caseIsBox(element: SysmlTextElement): boolean {
  if (element.membership === 'stakeholder') return false
  if (element.metaclass === 'VerificationCaseUsage' && element.name === undefined && requirementLines(element, 'owner', () => 'box') !== undefined) return false
  return true
}

/** Whether an element of the text is a case's: its box keeps a subject and an objective. */
const isCaseText = (element: SysmlTextElement | undefined) => element !== undefined && /Case(Definition|Usage)$/.test(element.metaclass) && CASE_BOXES[element.metaclass] !== undefined

/** Whether a body holds no expression, only its members and its braces. */
const noExpression = (element: SysmlTextElement) => (element.body?.children ?? []).every((child) => isSysmlToken(child) || child.element === true)
/** Whether a body holds nothing at all: `;` or `{ }`. */
const empty = (element: SysmlTextElement) => element.members.length === 0 && (element.body?.children ?? []).every((child) => isSysmlToken(child) && (isTrivia(child) || ['{', '}', ';'].includes(child.text)))

/** Whether nothing modifies an element: no prefix, no short name, no multiplicity, no value. */
function plain(element: SysmlTextElement): boolean {
  const m = element.modifiers
  return (
    element.visibility === undefined &&
    element.shortName === undefined &&
    element.multiplicity === undefined &&
    element.value === undefined &&
    m.direction === undefined &&
    !(m.isAbstract || m.isVariation || m.isIndividual || m.isDerived || m.isConstant || m.isReference || m.isEnd || m.isOrdered || m.isNonunique || m.isNegated) &&
    m.portion === undefined
  )
}

/** Whether a member is `verify R;`, and no more. */
const isVerify = (element: SysmlTextElement) =>
  element.metaclass === 'RequirementUsage' &&
  element.membership === 'verify' &&
  /^verify\s/.test(element.text) &&
  element.name === undefined &&
  plain(element) &&
  empty(element) &&
  element.references.length === 1 &&
  element.references[0]!.role === 'referenceSubsetting'

/** An objective as a case's box reads it: its doc and the requirements it verifies, each a box (`box`); undefined when it says more, or names what is no box. */
export interface CaseObjective {
  doc?: string
  /** Its stakeholders, concerns and frames, as the case's rows keep them. */
  rows: Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'>
  /** The boxes of the requirements it verifies, in order; null for one no longer there. */
  verifies: (string | null)[]
  /** Its `verify R;` statements, in order. */
  statements: SysmlTextElement[]
}

/** A case's first objective, read: its doc, its stakeholders, concerns and frames, and its verifies; undefined when it is none of its rows. */
export function caseObjective(element: SysmlTextElement, owner: SysmlTextElement, box: (reference: SysmlTextReference) => string | null | undefined, text = ''): CaseObjective | undefined {
  if (!isCaseText(owner) || element.membership !== 'objective' || element.metaclass !== 'RequirementUsage') return undefined
  if (owner.members.find((member) => member.membership === 'objective') !== element) return undefined
  if (element.name !== undefined || element.references.length > 0 || !plain(element) || !noExpression(element)) return undefined
  const [first, ...rest] = element.members
  const doc = first?.metaclass === 'Documentation' && first.annotation?.locale === undefined ? first : undefined
  const members = doc === undefined ? element.members : rest
  // Its concerns and frames are the case's rows; a stakeholder (a parameter) is none, and keeps the objective text.
  const statements = members.filter((member) => !isStakeholderRow(member) || member.membership === 'stakeholder')
  if (!statements.every(isVerify) || (statements.length > 0 && !isVerificationCase(CASE_BOXES[owner.metaclass]))) return undefined
  const verifies = statements.map((statement) => box(statement.references[0]!))
  if (verifies.some((id) => id === undefined)) return undefined
  return { ...(doc !== undefined && { doc: doc.annotation!.body }), rows: caseRowsOf(stakeholderRows(element, text)), verifies: verifies as (string | null)[], statements }
}

/** A case's rows of its objective's: its concerns and frames. */
const caseRowsOf = ({ stakeholders: _stakeholders, ...rows }: Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'>) => rows

/** Whether a member of an owner is one of the parts of a case the import reads into its box: its subject, its objective. */
export function isCaseRow(element: SysmlTextElement, owner: SysmlTextElement, box: (reference: SysmlTextReference) => string | null | undefined): boolean {
  if (!isCaseText(owner)) return false
  return isSubjectRow(element, owner) || caseObjective(element, owner, box) !== undefined
}

/** The parts of a case's box read from its text: its subject, as a requirement's is read, and its objective. */
export function caseData(element: SysmlTextElement, box: (reference: SysmlTextReference) => string | null | undefined, text = ''): SysmlCaseParts & Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'> & { subject?: SysmlFeature } {
  if (!isCaseText(element)) return {}
  const objective = element.members.map((member) => caseObjective(member, element, box, text)).find((one) => one !== undefined)
  const subject = caseSubject(element)
  return {
    ...(subject !== undefined && { subject: tidySysmlFeature({ name: subject.name, type: subject.references[0]?.text }) }),
    ...(objective?.doc !== undefined && { objective: objective.doc }),
    ...objective?.rows,
  }
}

/** A case's subject, read: the first `subject` of a case that says a name and at most a type. */
export function caseSubject(element: SysmlTextElement): SysmlTextElement | undefined {
  return isCaseText(element) ? element.members.find((member) => isSubjectRow(member, element)) : undefined
}

/** An include as read: from the use case it stands in to the one it includes, by their ids. */
export interface IncludeLine {
  from: string
  to: string
  label?: string
}

/**
 * The line an include draws, its end resolved to a box by `box` (`undefined`: no box, `null`: a
 * box no longer there); undefined when it is no include of ours. `owner` is the box it stands in.
 */
export function includeLine(element: SysmlTextElement, owner: string | undefined, box: (reference: SysmlTextReference) => string | null | undefined): IncludeLine | null | undefined {
  if (element.metaclass !== 'IncludeUseCaseUsage' || owner === undefined || !plain(element) || !empty(element) || element.references.length !== 1) return undefined
  const [reference] = element.references
  const declared = /^include\s+use\s+case\b/.test(element.text)
  const fits = declared ? ['typing', 'subsetting', 'specialization'].includes(reference!.role) : reference!.role === 'referenceSubsetting' && element.name === undefined
  if (!fits) return undefined
  const to = box(reference!)
  if (to === undefined) return undefined
  return to === null ? null : { from: owner, to, ...(element.name !== undefined && { label: element.name }) }
}

/** A message as read: between two lifelines, by the elements of the text they are, with its text and the event occurrences it starts and ends at. */
export interface SysmlTextMessage {
  /** The message's own element of the text. */
  element: SysmlTextElement
  from: SysmlTextElement
  to: SysmlTextElement
  text: string
  /** By their names in their lifelines (`turnKey`), where an end names one. */
  events?: SysmlMessageEvents
}

/**
 * A message of a sequence (`message name of Payload from a to b;`), its ends the elements of the
 * text they are: the boxes `isBox` says, which stand in the owner of the message, or in a box there
 * at any depth (#103: `vehicle.cruiseController`), or event occurrences in them; undefined when it is
 * no such message. A message of no ends (`message m of M;`, #103) runs between the boxes whose event
 * occurrences say where it starts and ends (`event m.sourceEvent;`, `event m.targetEvent;`), one of
 * each there; `top`: the members of the file, where the message stands at the top.
 */
export function sysmlMessage(
  element: SysmlTextElement,
  resolve: (reference: SysmlTextReference) => SysmlTextElement | undefined,
  isBox: (element: SysmlTextElement) => boolean,
  top: readonly SysmlTextElement[] = [],
): SysmlTextMessage | undefined {
  if (element.metaclass !== 'FlowUsage' || !/^(then\s+)?message\b/.test(element.text) || !plain(element) || !empty(element)) return undefined
  const ends = element.references.filter((reference) => reference.role === 'end')
  const payloads = element.references.filter((reference) => reference.role === 'payload')
  if ((ends.length !== 2 && ends.length !== 0) || payloads.length > 1 || ends.length + payloads.length !== element.references.length) return undefined
  // A lifeline stands in the message's owner, or in boxes there; one nested deeper is the only box of
  // its name there (a lifeline is found by its name), and no port, which a view shows only with its box.
  const here = element.owner?.members ?? top
  const standsHere = (box: SysmlTextElement) => {
    let at = box
    while (at.owner !== element.owner) {
      if (at.owner === undefined || !isBox(at.owner)) return false
      at = at.owner
    }
    return box.owner === element.owner || (box.metaclass !== 'PortUsage' && boxesNamed(here, nameOf(box), isBox) === 1)
  }
  const lifeline = (reference: SysmlTextReference): { box: SysmlTextElement; event?: string } | undefined => {
    let found = resolve(reference)
    // An event occurrence a message starts or ends at stands on the lifeline it is in: kept by its name there.
    const event: string[] = []
    while (found !== undefined && found.metaclass === 'EventOccurrenceUsage' && !isBox(found)) {
      if (found.name === undefined) return undefined
      event.unshift(found.name)
      found = found.owner
    }
    if (found === undefined || !isBox(found) || !standsHere(found)) return undefined
    return { box: found, ...(event.length > 0 && { event: event.join('.') }) }
  }
  const text = printSysmlMessage({ ...(element.name !== undefined && { name: element.name }), ...(payloads[0] !== undefined && { payload: payloadText(element, payloads[0]) }) })
  if (ends.length === 0) {
    const [from, to] = (['sourceEvent', 'targetEvent'] as const).map((end) => eventLifeline(element, end, isBox, top))
    return from === undefined || to === undefined || !standsHere(from) || !standsHere(to) ? undefined : { element, from, to, text, events: { byEvents: true } }
  }
  const [from, to] = ends.map(lifeline)
  if (from === undefined || to === undefined) return undefined
  const events: SysmlMessageEvents = { ...(from.event !== undefined && { fromEvent: from.event }), ...(to.event !== undefined && { toEvent: to.event }) }
  return {
    element,
    from: from.box,
    to: to.box,
    text,
    ...(Object.keys(events).length > 0 && { events }),
  }
}

/** What a box of the text is named by. */
const nameOf = (box: SysmlTextElement) => box.name ?? box.effectiveName

/** How many boxes among these members, at any depth through boxes, are named so. */
function boxesNamed(members: readonly SysmlTextElement[], name: string | undefined, isBox: (element: SysmlTextElement) => boolean): number {
  return members.reduce((count, member) => (isBox(member) ? count + (nameOf(member) === name ? 1 : 0) + boxesNamed(member.members, name, isBox) : count), 0)
}

/** A message's payload as written, with how many of it where the text says so (#103: `Publish[1]`). */
function payloadText(element: SysmlTextElement, payload: SysmlTextReference): string {
  const at = element.text.indexOf(payload.text, element.text.search(/\bof\b/))
  const after = at < 0 ? null : /^\s*\[[^\[\]]*\]/.exec(element.text.slice(at + payload.text.length))
  return after === null ? payload.text : `${payload.text}${after[0]}`
}

/** Whether a member is `event m.sourceEvent;` (or `.targetEvent`) of a message by its name, and no more. */
function isEndEvent(member: SysmlTextElement, message: string, end: 'sourceEvent' | 'targetEvent'): boolean {
  const [reference] = member.references
  if (member.metaclass !== 'EventOccurrenceUsage' || member.name !== undefined || member.members.length > 0 || member.references.length !== 1) return false
  const path = reference!.path
  return reference!.role === 'referenceSubsetting' && path.length === 2 && path[0]!.length === 1 && path[0]![0] === message && path[1]!.length === 1 && path[1]![0] === end
}

/**
 * The box whose event occurrence says where a message of no ends starts (`sourceEvent`) or ends
 * (`targetEvent`): one box in the message's owner, or in boxes there at any depth; none where no box
 * or more than one says it.
 */
function eventLifeline(element: SysmlTextElement, end: 'sourceEvent' | 'targetEvent', isBox: (element: SysmlTextElement) => boolean, top: readonly SysmlTextElement[]): SysmlTextElement | undefined {
  const name = element.name
  if (name === undefined) return undefined
  const found: SysmlTextElement[] = []
  const walk = (members: readonly SysmlTextElement[]) => {
    for (const member of members) {
      if (!isBox(member)) continue
      if (member.members.some((one) => isEndEvent(one, name, end))) found.push(member)
      walk(member.members)
    }
  }
  walk(element.owner?.members ?? top)
  return found.length === 1 ? found[0] : undefined
}


/**
 * A succession between two messages of a sequence, `first pong then ping;`, and no more (no name, no
 * guard, no body), each end a message (`isMessage`) that stands where the succession stands; undefined
 * when it is no such succession.
 */
export function messageSuccession(element: SysmlTextElement, resolve: (reference: SysmlTextReference) => SysmlTextElement | undefined, isMessage: (element: SysmlTextElement) => boolean): { first: SysmlTextElement; then: SysmlTextElement } | undefined {
  if (element.metaclass !== 'SuccessionAsUsage' || !/^first\s/.test(element.text) || element.name !== undefined || !plain(element) || !empty(element) || element.afterThen) return undefined
  const ends = element.references.filter((reference) => reference.role === 'end')
  if (ends.length !== 2 || ends.length !== element.references.length) return undefined
  const [first, then] = ends.map(resolve)
  if (first === undefined || then === undefined || first === then) return undefined
  const fits = (one: SysmlTextElement) => one.owner === element.owner && one.name !== undefined && isMessage(one)
  return fits(first) && fits(then) ? { first, then } : undefined
}

/**
 * The order of a sequence's messages as pairs of their indexes, the first before the second: a
 * message written `then message …` after the message before it, and each succession between two of
 * them (`messageSuccession`).
 */
export function messageOrderPairs(messages: readonly { element: SysmlTextElement }[], successions: readonly { first: SysmlTextElement; then: SysmlTextElement }[]): (readonly [number, number])[] {
  const index = new Map(messages.map((message, at) => [message.element, at]))
  const thens = messages.flatMap((message, at): [number, number][] => (at > 0 && message.element.afterThen ? [[at - 1, at]] : []))
  return [...thens, ...successions.flatMap(({ first, then }) => (index.has(first) && index.has(then) ? [[index.get(first)!, index.get(then)!] as const] : []))]
}
