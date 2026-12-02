import { DiagramFormatError } from './model'
import type { Workspace } from './workspace'

// Architecture decisions (J101): diagrams show the outcome of decisions, not the why (C4,
// chapter 12). The why is kept beside them as architecture decision records in Michael Nygard's
// format: a number, a title, a status and a date, then Context, Decision and Consequences. They
// are part of the workspace's model, unlike comments: every change to one is a `WorkspaceEvent`,
// in the history and under undo. Each is about some boxes and connections of the model.

/** Where a decision stands. A superseded one names the decision that took its place. */
export const DECISION_STATUSES = ['proposed', 'accepted', 'deprecated', 'superseded'] as const
export type DecisionStatus = (typeof DECISION_STATUSES)[number]

export const DECISION_STATUS_LABEL: Record<DecisionStatus, string> = {
  proposed: 'Proposed',
  accepted: 'Accepted',
  deprecated: 'Deprecated',
  superseded: 'Superseded',
}

/** The text of a section of a decision, at most. */
export const MAX_DECISION_TEXT = 20_000
const MAX_TITLE = 200
/** A day as ISO 8601 writes it: 2026-01-01. */
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** One architecture decision record. */
export interface Decision {
  /** Its number: 1 is ADR-001. Given in order, the next after the highest there is. */
  number: number
  title: string
  status: DecisionStatus
  /** The decision that took its place, when its status is superseded (and that one is still there). */
  supersededBy?: number
  /** When it was made, as a day: 2026-01-01. */
  date: string
  /** Each section is Markdown; absent when nothing is written. */
  context?: string
  decision?: string
  consequences?: string
  /** Ids of the boxes it is about, in the order they were linked. Absent when none. */
  boxes?: string[]
  /** Ids of the connections it is about. Absent when none. */
  connections?: string[]
}

/** What a decision says, as a form or an agent gives it. Left out: as it was (or empty, when it is new). */
export interface DecisionText {
  title?: string
  date?: string
  context?: string
  decision?: string
  consequences?: string
}

/** How a decision is called: ADR-001. */
export function adrName(number: number): string {
  return `ADR-${String(number).padStart(3, '0')}`
}

/** The decisions of a workspace, in the order of their numbers. */
export function decisionsOf(ws: Workspace): readonly Decision[] {
  return ws.decisions ?? []
}

/** The numbers of the decisions about a box, in order. */
export function decisionsAbout(ws: Workspace, objectId: string): number[] {
  return decisionsOf(ws).flatMap((d) => (d.boxes?.includes(objectId) ? [d.number] : []))
}

/** How many decisions there are about each box that has one, by object id. */
export function decisionCounts(ws: Workspace): Map<string, number> {
  const counts = new Map<string, number>()
  for (const decision of decisionsOf(ws)) for (const box of decision.boxes ?? []) counts.set(box, (counts.get(box) ?? 0) + 1)
  return counts
}

/** The numbers of the decisions a decision superseded. */
export function supersededBy(ws: Workspace, number: number): number[] {
  return decisionsOf(ws).flatMap((d) => (d.supersededBy === number ? [d.number] : []))
}

const clip = (text: string, max: number) => [...text].slice(0, max).join('')
const titleOf = (said: unknown) => (typeof said === 'string' ? clip(said.trim().replace(/\s+/g, ' '), MAX_TITLE) : '')
const sectionOf = (said: unknown) => (typeof said === 'string' ? clip(said.trim(), MAX_DECISION_TEXT) : '')
const isStatus = (said: unknown): said is DecisionStatus => typeof said === 'string' && (DECISION_STATUSES as readonly string[]).includes(said)

/** The workspace with these decisions, sorted by number; without the field when there are none. */
function withDecisions(ws: Workspace, decisions: readonly Decision[]): Workspace {
  const { decisions: _old, ...rest } = ws
  return decisions.length === 0 ? rest : { ...rest, decisions: [...decisions].sort((a, b) => a.number - b.number) }
}

function change(ws: Workspace, number: number, edit: (decision: Decision) => Decision | undefined): Workspace {
  const decision = decisionsOf(ws).find((d) => d.number === number)
  const edited = decision && edit(decision)
  if (!edited || same(edited, decision)) return ws
  return withDecisions(ws, decisionsOf(ws).map((d) => (d === decision ? edited : d)))
}

const same = (a: Decision, b: Decision) => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b))
/** A decision with its fields in one order and no empty ones, as it is kept. */
function tidy(d: Decision): Decision {
  return {
    number: d.number,
    title: d.title,
    status: d.status,
    ...(d.supersededBy !== undefined && { supersededBy: d.supersededBy }),
    date: d.date,
    ...(d.context && { context: d.context }),
    ...(d.decision && { decision: d.decision }),
    ...(d.consequences && { consequences: d.consequences }),
    ...(d.boxes?.length && { boxes: d.boxes }),
    ...(d.connections?.length && { connections: d.connections }),
  }
}

/** The ids of the list that the model has, each once, after those already there. */
function joined(had: readonly string[] | undefined, more: readonly unknown[] | undefined, known: ReadonlySet<string>): string[] {
  const list = [...(had ?? [])]
  for (const id of more ?? []) if (typeof id === 'string' && known.has(id) && !list.includes(id)) list.push(id)
  return list
}

const objectIds = (ws: Workspace) => new Set(ws.model.objects.map((o) => o.id))
const connectionIds = (ws: Workspace) => new Set(ws.model.connections.map((c) => c.id))

/** The number the next decision gets: after the highest ever given, never one a deleted decision had (J101). */
export function nextDecisionNumber(ws: Workspace): number {
  return decisionsOf(ws).reduce((highest, d) => Math.max(highest, d.number), ws.lastDecision ?? 0) + 1
}

/**
 * A new decision, numbered after the highest ever given (`Workspace.lastDecision`, or the highest
 * there is in a workspace from before it was kept): a deleted decision's number is never given
 * again. Proposed unless said otherwise (never
 * superseded: that needs the one that supersedes it), about the boxes and connections named
 * that the model has. Without a title, or without a day, nothing is added.
 */
export function addDecision(
  ws: Workspace,
  text: DecisionText,
  about: { boxes?: readonly string[]; connections?: readonly string[] } = {},
  status: DecisionStatus = 'proposed',
): Workspace {
  const title = titleOf(text.title)
  if (title === '' || typeof text.date !== 'string' || !DAY.test(text.date) || !isStatus(status) || status === 'superseded') return ws
  const number = nextDecisionNumber(ws)
  const decision = tidy({
    number,
    title,
    status,
    date: text.date,
    context: sectionOf(text.context),
    decision: sectionOf(text.decision),
    consequences: sectionOf(text.consequences),
    boxes: joined([], Array.isArray(about.boxes) ? about.boxes : [], objectIds(ws)),
    connections: joined([], Array.isArray(about.connections) ? about.connections : [], connectionIds(ws)),
  })
  return { ...withDecisions(ws, [...decisionsOf(ws), decision]), lastDecision: number }
}

/** A decision's title, day and sections; what is left out stays. An empty title or a day that is none changes nothing. */
export function editDecision(ws: Workspace, number: number, text: DecisionText): Workspace {
  return change(ws, number, (d) => {
    const title = text.title === undefined ? d.title : titleOf(text.title)
    if (title === '' || (text.date !== undefined && (typeof text.date !== 'string' || !DAY.test(text.date)))) return undefined
    return tidy({
      ...d,
      title,
      date: text.date ?? d.date,
      context: text.context === undefined ? d.context : sectionOf(text.context),
      decision: text.decision === undefined ? d.decision : sectionOf(text.decision),
      consequences: text.consequences === undefined ? d.consequences : sectionOf(text.consequences),
    })
  })
}

/**
 * A decision's status. Superseded needs `by`, another decision that is there; any other status
 * takes the one that superseded it away.
 */
export function setDecisionStatus(ws: Workspace, number: number, status: DecisionStatus, by?: number): Workspace {
  if (!isStatus(status)) return ws
  if (status === 'superseded' && (by === number || !decisionsOf(ws).some((d) => d.number === by))) return ws
  return change(ws, number, ({ supersededBy: _old, ...d }) => tidy({ ...d, status, ...(status === 'superseded' && { supersededBy: by }) }))
}

/** More boxes and connections a decision is about; those the model does not have, and those it has already, are passed over. */
export function linkDecision(ws: Workspace, number: number, about: { boxes?: readonly string[]; connections?: readonly string[] }): Workspace {
  return change(ws, number, (d) =>
    tidy({
      ...d,
      boxes: joined(d.boxes, Array.isArray(about.boxes) ? about.boxes : [], objectIds(ws)),
      connections: joined(d.connections, Array.isArray(about.connections) ? about.connections : [], connectionIds(ws)),
    }),
  )
}

/** Boxes and connections a decision is no longer about. */
export function unlinkDecision(ws: Workspace, number: number, about: { boxes?: readonly string[]; connections?: readonly string[] }): Workspace {
  const boxes = new Set(Array.isArray(about.boxes) ? about.boxes : [])
  const connections = new Set(Array.isArray(about.connections) ? about.connections : [])
  return change(ws, number, (d) =>
    tidy({ ...d, boxes: d.boxes?.filter((id) => !boxes.has(id)), connections: d.connections?.filter((id) => !connections.has(id)) }),
  )
}

/** A decision deleted. Those it superseded stay superseded, by none that is there any more. */
export function removeDecision(ws: Workspace, number: number): Workspace {
  if (!decisionsOf(ws).some((d) => d.number === number)) return ws
  const left = decisionsOf(ws)
    .filter((d) => d.number !== number)
    .map(({ supersededBy: by, ...d }) => (by === number ? d : tidy({ ...d, ...(by !== undefined && { supersededBy: by }) })))
  return withDecisions(ws, left)
}

/**
 * The decisions after any other change: the ones it had, which a change of the model does not
 * touch, without the boxes and connections that are gone.
 */
export function keptDecisions(before: Workspace, after: Workspace): Workspace {
  // The highest number given goes along, as the decisions do.
  if (!Object.hasOwn(after, 'lastDecision') && before.lastDecision !== undefined) {
    after = { ...after, lastDecision: (after.decisions ?? []).reduce((highest, d) => Math.max(highest, d.number), before.lastDecision) }
  }
  const had = Object.hasOwn(after, 'decisions') ? after.decisions : before.decisions
  if (had === undefined) return after
  const [objects, connections] = [objectIds(after), connectionIds(after)]
  const kept = had.map((d) => {
    const boxes = d.boxes?.filter((id) => objects.has(id))
    const lines = d.connections?.filter((id) => connections.has(id))
    return boxes?.length === d.boxes?.length && lines?.length === d.connections?.length ? d : tidy({ ...d, boxes, connections: lines })
  })
  const unchanged = after.decisions === had && kept.every((d, i) => d === had[i])
  return unchanged ? after : withDecisions(after, kept)
}

/** Throws `DiagramFormatError` when the decisions of a workspace are not as they are kept. */
export function validateDecisions(ws: Workspace): void {
  const last: unknown = ws.lastDecision
  if (last !== undefined && (!Number.isInteger(last) || (last as number) < 1)) throw new DiagramFormatError('The highest number of a decision is no number')
  if (ws.decisions === undefined) return
  if (!Array.isArray(ws.decisions)) throw new DiagramFormatError('The decisions are no list')
  const numbers = new Set<number>()
  const [objects, connections] = [objectIds(ws), connectionIds(ws)]
  const ids = (list: unknown, known: Set<string>) => list === undefined || (Array.isArray(list) && list.length > 0 && new Set(list).size === list.length && list.every((id) => typeof id === 'string' && known.has(id)))
  const text = (said: unknown) => said === undefined || (typeof said === 'string' && said !== '')
  for (const d of ws.decisions as unknown[]) {
    const decision = d as Decision
    if (typeof d !== 'object' || d === null || !Number.isInteger(decision.number) || decision.number < 1) throw new DiagramFormatError('A decision has no number')
    const name = adrName(decision.number)
    if (numbers.has(decision.number)) throw new DiagramFormatError(`Two decisions are ${name}`)
    numbers.add(decision.number)
    if (typeof last === 'number' && decision.number > last) throw new DiagramFormatError(`${name} has a number higher than any given`)
    if (typeof decision.title !== 'string' || decision.title.trim() === '') throw new DiagramFormatError(`${name} has no title`)
    if (!isStatus(decision.status)) throw new DiagramFormatError(`${name} has an unknown status`)
    if (typeof decision.date !== 'string' || !DAY.test(decision.date)) throw new DiagramFormatError(`${name} has no day it was made`)
    if (![decision.context, decision.decision, decision.consequences].every(text)) throw new DiagramFormatError(`${name} has a section that is no text`)
    if (!ids(decision.boxes, objects)) throw new DiagramFormatError(`${name} is about a box that is not there`)
    if (!ids(decision.connections, connections)) throw new DiagramFormatError(`${name} is about a connection that is not there`)
  }
  for (const decision of ws.decisions) {
    const by = decision.supersededBy
    if (by !== undefined && (decision.status !== 'superseded' || by === decision.number || !numbers.has(by))) {
      throw new DiagramFormatError(`${adrName(decision.number)} is superseded by a decision that is not there`)
    }
  }
}

/** A decision's status in words: "Accepted", "Superseded by ADR-002". */
export function statusText(decision: Decision): string {
  return decision.supersededBy === undefined ? DECISION_STATUS_LABEL[decision.status] : `Superseded by ${adrName(decision.supersededBy)}`
}

/** How a box and a connection a decision is about are named in words. */
export interface DecisionNames {
  box: (id: string) => string
  connection: (id: string) => string
}

/**
 * Every decision of the workspace as one Markdown document of ADRs: each with its number and
 * title, status, date and what it is about, then its sections.
 */
export function decisionsMarkdown(ws: Workspace, names: DecisionNames): string {
  const parts = decisionsOf(ws).map((d) => {
    const about = [...(d.boxes ?? []).map(names.box), ...(d.connections ?? []).map(names.connection)]
    const supersedes = supersededBy(ws, d.number).map(adrName)
    const lines = [
      `## ${adrName(d.number)}: ${d.title}`,
      '',
      `- Status: ${statusText(d)}`,
      ...(supersedes.length > 0 ? [`- Supersedes: ${supersedes.join(', ')}`] : []),
      `- Date: ${d.date}`,
      ...(about.length > 0 ? [`- About: ${about.join(', ')}`] : []),
    ]
    for (const [heading, text] of [['Context', d.context], ['Decision', d.decision], ['Consequences', d.consequences]] as const) {
      lines.push('', `### ${heading}`, '', text ?? '_Not written yet._')
    }
    return lines.join('\n')
  })
  return ['# Architecture decisions', '', ...(parts.length > 0 ? [parts.join('\n\n')] : ['No decisions yet.'])].join('\n') + '\n'
}

/** A moment as the day it is where the clock is, as a decision is dated: 2026-01-01. */
export function dayOf(moment: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())}`
}
