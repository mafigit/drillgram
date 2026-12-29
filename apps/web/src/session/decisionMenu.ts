import { DECISION_STATUSES, DECISION_STATUS_LABEL, adrName, decisionCounts, decisionsMarkdown, decisionsOf, nextDecisionNumber, statusText, supersededBy } from '@drillgram/model'
import type { Decision, DecisionStatus, Workspace, WorkspaceEvent } from '@drillgram/model'
import { KIND_LABEL } from '../scene/kinds'
import { connectionOffer } from './menus'

// The architecture decisions of a workspace (J101) as their panel shows them: the list, one opened with
// what can be done to it, the form that writes one and what it saves, the badge on a card, the document
// they export as. The core says the same (`session_editor`, packages/core/src/session/decision_menu.rs),
// for the native apps.

/** The words of boxes and connections, each looked up once made. */
function namesOf(ws: Workspace) {
  const boxes = new Map(ws.model.objects.map((o) => [o.id, o]))
  const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
  const box = (id: string) => boxes.get(id)?.name ?? id
  return {
    box,
    /** With its kind, as the document has it: "API (Container)". */
    boxOfKind: (id: string) => (boxes.has(id) ? `${box(id)} (${KIND_LABEL[boxes.get(id)!.kind]})` : id),
    connection: (id: string) => (connections.has(id) ? connectionOffer(connections.get(id)!, box).says : id),
  }
}

const counted = (n: number) => `${n} ${n === 1 ? 'decision' : 'decisions'}`
const headed = (d: Decision) => `${adrName(d.number)}: ${d.title}`

/** A decision named by another, or offered in its place. */
export interface DecisionNamed {
  number: number
  says: string
}

export interface DecisionsMenu {
  title: string
  /** The statuses to list alone, every one first; the one that is on `picked`. */
  filters: { status?: DecisionStatus; says: string; picked: boolean }[]
  /** The box whose decisions alone are listed, and what lists all again. */
  about?: { box: string; says: string; all: string; allSays: string }
  decisions: { number: number; adr: string; title: string; status: DecisionStatus; says: string }[]
  /** What is said where none is listed. */
  none?: string
  /** Not while the workspace is locked. */
  add?: { says: string }
  /** `ready`: there is something to export. */
  export: { says: string; about: string; ready: boolean }
  words: { filter: string; list: string }
}

/** The list: every decision by number, of one status, about one box. */
export function decisionsMenu(ws: Workspace, { about, status, locked = false }: { about?: string; status?: DecisionStatus; locked?: boolean } = {}): DecisionsMenu {
  const all = decisionsOf(ws)
  const shown = all.filter((d) => (status === undefined || d.status === status) && (about === undefined || d.boxes?.includes(about)))
  return {
    title: 'Decisions',
    filters: [
      { says: 'Every status', picked: status === undefined },
      ...DECISION_STATUSES.map((one) => ({ status: one, says: DECISION_STATUS_LABEL[one], picked: status === one })),
    ],
    ...(about !== undefined && { about: { box: about, says: `About ${namesOf(ws).box(about)}`, all: 'All boxes', allSays: 'The decisions about every box' } }),
    decisions: shown.map((d) => ({ number: d.number, adr: adrName(d.number), title: d.title, status: d.status, says: statusText(d) })),
    ...(shown.length === 0 && { none: all.length === 0 ? 'No decisions yet. A decision records why the boxes are as they are.' : `None of the ${counted(all.length)} here.` }),
    ...(!locked && { add: { says: 'New decision' } }),
    export: { says: 'Export as Markdown', about: 'Every decision as one Markdown document of ADRs', ready: all.length > 0 },
    words: { filter: 'Filter by status', list: 'Decision records' },
  }
}

/** Where a box of a decision opens: the open view if it stands there, else the first that has it; else why it does not. */
export type BoxOpens = { view: string } | { nowhere: string }

export function boxOpens(ws: Workspace, viewId: string, id: string, name = namesOf(ws).box(id)): BoxOpens {
  const has = (v: Workspace['views'][number]) => Object.hasOwn(v.positions, id)
  const on = ws.views.find((v) => v.id === viewId && has(v)) ?? ws.views.find(has)
  return on ? { view: on.id } : { nowhere: `"${name}" stands on no view yet: add it to one with "Add existing object".` }
}

/** What takes a box or a connection off a decision. */
interface Unlink {
  says: string
  about: string
}

export interface DecisionMenu {
  number: number
  adr: string
  title: string
  /** Its heading: "ADR-001: Use PostgreSQL for orders". */
  says: string
  status: DecisionStatus
  statusSays: string
  date: string
  /** What its status can become, each from any other: superseded once there is another decision to do it (`can`), and only `by` one. Not while locked. */
  statuses?: { status: DecisionStatus; says: string; picked: boolean; can: boolean }[]
  /** Those that can supersede it, asked for once "Superseded" is picked. Not while locked. */
  by?: { label: string; asks: string; choices: (DecisionNamed & { picked: boolean })[] }
  /** The decision that took its place, those it took the place of: each opens. */
  supersededBy?: DecisionNamed
  supersedes: DecisionNamed[]
  /** Each is Markdown; `none` is said where nothing is written. */
  sections: { heading: string; text?: string; none?: string }[]
  /** What it is about. A box opens where it stands. */
  boxes: ({ id: string; name: string; says: string; unlink?: Unlink } & BoxOpens)[]
  connections: { id: string; says: string; unlink?: Unlink }[]
  none?: string
  /** What it is not about yet. Not while locked, nor where that is nothing. */
  link?: { label: string; asks: string; boxes: { id: string; name: string }[]; connections: { id: string; says: string }[] }
  /** Not while locked. */
  edit?: { says: string }
  remove?: { says: string }
  words: { back: string; about: string; boxes: string; connections: string }
}

/** One decision, opened; none where it is gone (deleted, undone): the list is shown again. */
export function decisionMenu(ws: Workspace, viewId: string, number: number, locked = false): DecisionMenu | undefined {
  const all = decisionsOf(ws)
  const d = all.find((one) => one.number === number)
  if (!d) return undefined
  const names = namesOf(ws)
  const others = all.filter((one) => one.number !== number)
  const unlinks = (says: string, what: string) => !locked && { unlink: { says: `Unlink ${says}`, about: `Not about this ${what}` } }
  const [had, joined] = [new Set(d.boxes), new Set(d.connections)]
  const link = {
    label: 'Link a box',
    asks: 'Link a box or connection…',
    boxes: ws.model.objects.filter((o) => !had.has(o.id)).map((o) => ({ id: o.id, name: o.name })),
    connections: ws.model.connections.filter((c) => !joined.has(c.id)).map((c) => ({ id: c.id, says: names.connection(c.id) })),
  }
  return {
    number,
    adr: adrName(number),
    title: d.title,
    says: headed(d),
    status: d.status,
    statusSays: statusText(d),
    date: d.date,
    ...(!locked && {
      statuses: DECISION_STATUSES.map((status) => ({ status, says: DECISION_STATUS_LABEL[status], picked: d.status === status, can: status !== 'superseded' || others.length > 0 })),
      by: { label: 'Superseded by', asks: 'By…', choices: others.map((one) => ({ number: one.number, says: headed(one), picked: d.supersededBy === one.number })) },
    }),
    ...(d.supersededBy !== undefined && { supersededBy: { number: d.supersededBy, says: `Superseded by ${adrName(d.supersededBy)}` } }),
    supersedes: supersededBy(ws, number).map((one) => ({ number: one, says: `Supersedes ${adrName(one)}` })),
    sections: ([['Context', d.context], ['Decision', d.decision], ['Consequences', d.consequences]] as const).map(([heading, text]) => (text ? { heading, text } : { heading, none: 'Not written yet.' })),
    boxes: (d.boxes ?? []).map((id) => {
      const name = names.box(id)
      return { id, name, says: `Open where ${name} stands`, ...unlinks(name, 'box'), ...boxOpens(ws, viewId, id, name) }
    }),
    connections: (d.connections ?? []).map((id) => {
      const says = names.connection(id)
      return { id, says, ...unlinks(says, 'connection') }
    }),
    ...(!d.boxes?.length && !d.connections?.length && { none: 'About no box yet.' }),
    ...(!locked && (link.boxes.length > 0 || link.connections.length > 0) && { link }),
    ...(!locked && { edit: { says: 'Edit' }, remove: { says: 'Delete' } }),
    words: { back: 'All decisions', about: 'About', boxes: 'Boxes', connections: 'Connections' },
  }
}

/** What a person writes of a decision. */
export interface DecisionWritten {
  title: string
  /** A day: 2026-01-01; empty: today. */
  date: string
  context: string
  decision: string
  consequences: string
}

export interface DecisionForm {
  /** What stands in it before anything is typed. */
  text: DecisionWritten
  /** The boxes a new decision is about, and what is said of them. */
  boxes?: string[]
  about?: string
  /** What its fields are called, in order; the sections are Markdown. */
  fields: { field: keyof DecisionWritten; label: string; placeholder?: string }[]
  /** Not to be pressed while the title is blank. */
  save: string
  cancel: string
}

const FIELDS: DecisionForm['fields'] = [
  { field: 'title', label: 'Title', placeholder: 'Use PostgreSQL for orders' },
  { field: 'date', label: 'Date' },
  { field: 'context', label: 'Context' },
  { field: 'decision', label: 'Decision' },
  { field: 'consequences', label: 'Consequences' },
]

/**
 * The form of a new decision: about the boxes `given` (a card's "Record decision"), else those selected,
 * else the box whose decisions are listed. With `number` the form of that one; none where it is gone, and
 * none at all while locked.
 */
export function decisionForm(ws: Workspace, today: string, { number, given, selected = [], about, locked = false }: { number?: number; given?: readonly string[]; selected?: readonly string[]; about?: string; locked?: boolean }): DecisionForm | undefined {
  if (locked) return undefined
  if (number !== undefined) {
    const d = decisionsOf(ws).find((one) => one.number === number)
    if (!d) return undefined
    const text = { title: d.title, date: d.date, context: d.context ?? '', decision: d.decision ?? '', consequences: d.consequences ?? '' }
    return { text, fields: FIELDS, save: 'Save', cancel: 'Cancel' }
  }
  const there = new Set(ws.model.objects.map((o) => o.id))
  const named = (given ?? selected).filter((id) => there.has(id))
  const boxes = named.length > 0 ? named : about === undefined ? [] : [about]
  return {
    text: { title: '', date: today, context: '', decision: '', consequences: '' },
    boxes,
    about: boxes.length > 0 ? `About: ${boxes.map(namesOf(ws).box).join(', ')}` : 'About no box yet: select cards first, or link boxes afterwards.',
    fields: FIELDS,
    save: 'Add',
    cancel: 'Cancel',
  }
}

/** The change a form makes, and the decision it then opens; none while the title is blank. */
export function decisionSaved(ws: Workspace, today: string, written: DecisionWritten, { number, boxes = [] }: { number?: number; boxes?: readonly string[] } = {}): { event: WorkspaceEvent; opens: number } | undefined {
  if (written.title.trim() === '') return undefined
  const { title, date, context, decision, consequences } = written
  const text = { title, date: date || today, context, decision, consequences }
  if (number !== undefined) return { event: { type: 'decisionEdited', number, ...text }, opens: number }
  return { event: { type: 'decisionAdded', ...text, ...(boxes.length > 0 && { boxes: [...boxes] }) }, opens: nextDecisionNumber(ws) }
}

/** The badge on a card whose box has decisions, which lists them: "2 decisions". */
export const badgeSays = counted
export const badgeAbout = (name: string) => `Decisions about ${name}: why it is so`

/** The badges of the cards that have one, by their boxes. */
export function decisionBadges(ws: Workspace): { box: string; count: number; says: string; about: string }[] {
  const names = namesOf(ws)
  return [...decisionCounts(ws)].map(([box, count]) => ({ box, count, says: badgeSays(count), about: badgeAbout(names.box(box)) }))
}

/** Every decision as one Markdown document of ADRs, and the file it is saved as. */
export function decisionsFile(ws: Workspace): { name: string; text: string } {
  const names = namesOf(ws)
  return { name: 'decisions.md', text: decisionsMarkdown(ws, { box: names.boxOfKind, connection: names.connection }) }
}
