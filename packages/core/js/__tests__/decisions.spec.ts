// What the panel of decisions lists, offers, says and saves (J101; `session_editor`, src/session/decision_menu.rs,
// #105, #119), against what the web's shows (apps/web session/decisionMenu.ts), alike as JSON text: on the
// corpus's workspaces with decisions made by seed from each case's own name, and by hand that the tools and
// `session_event` take what is offered. `DECISION_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DECISION_STATUSES, applyEvent } from '@drillgram/model'
import type { DecisionStatus, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { decisionBadges, decisionForm, decisionMenu, decisionSaved, decisionsFile, decisionsMenu } from '../../../../apps/web/src/session/decisionMenu'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor, fewOf } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const AT = '2026-12-29T10:00:00.000Z'
const DAY = '2026-12-29'
/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

/** The workspaces of the corpus, each once, this share of them, picked by its own text. */
function* workspaces(share: number): Generator<{ file: string; name: string; ws: Workspace }> {
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    if (among(name, share)) yield { file, name, ws: (JSON.parse(line) as { workspace: Workspace }).workspace }
  }
}

const one = <T>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!
const TITLES = ['Use PostgreSQL', '  Two   blanks ', 'Größe "über" alles', '', ' \n\t', '日本 🚲', 'x'.repeat(250), 'A\u00a0b', '\ufeff']
const TEXTS = ['', ' ', 'We use **PostgreSQL**.', '- one\n- two\n', '# Heading\n\n`code`', '  kept  ']
const DAYS = ['2026-01-01', '2025-12-31', '', '2026-13-01']
const written = (random: Random) => ({ title: one(random, TITLES), date: one(random, DAYS), context: one(random, TEXTS), decision: one(random, TEXTS), consequences: one(random, TEXTS) })
const someOf = (random: Random, ids: readonly string[]) => ids.filter(() => random() < 0.3).slice(0, 4)

/** Decisions recorded, linked, superseded and deleted, up to so many changes. */
function decided(ws: Workspace, random: Random): Workspace {
  const boxes = ws.model.objects.map((o) => o.id)
  const connections = ws.model.connections.map((c) => c.id)
  let now = ws
  for (let left = Math.floor(random() * 14); left > 0; left--) {
    const number = 1 + Math.floor(random() * 6)
    const about = { boxes: someOf(random, boxes), connections: someOf(random, connections) }
    const roll = random()
    const event: WorkspaceEvent =
      roll < 0.5
        ? { type: 'decisionAdded', ...written(random), title: `Decision ${left}`, date: DAY, ...about }
        : roll < 0.75
          ? { type: 'decisionStatusSet', number, status: one(random, DECISION_STATUSES), by: 1 + Math.floor(random() * 6) }
          : roll < 0.85
            ? { type: 'decisionRemoved', number }
            : { type: roll < 0.93 ? 'decisionLinked' : 'decisionUnlinked', number, ...about }
    now = applyEvent(now, event)
  }
  return now
}

/** Half of what ran on 2026-12-29. */
const FLOORS = { views: 1540, locked: 310, none: 820, filtered: 240, about: 750, decisions: 4800, superseded: 73, orphaned: 4, nowhere: 13, elsewhere: 1820, lines: 1480, unlinked: 950, linkable: 3700, alone: 180, gone: 1540, forms: 980, selected: 150, badge: 180, saved: 1050, blank: 490, badges: 5380 }

describe('the panel of decisions (J101)', () => {
  it('lists, offers, says and saves what the web’s does, on workspaces of the corpus', () => {
    const counts = { views: 0, locked: 0, none: 0, filtered: 0, about: 0, decisions: 0, superseded: 0, orphaned: 0, nowhere: 0, elsewhere: 0, lines: 0, unlinked: 0, linkable: 0, alone: 0, gone: 0, forms: 0, selected: 0, badge: 0, saved: 0, blank: 0, badges: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      const random = drawnFor(`decisions ${name}`)
      const base = decided(ws, random)
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      try {
        for (const { id } of fewOf(base.views, 2, (view) => view.id)) {
          const locked = random() < 0.2
          core.sessions.set(handle, { view: id, locked })
          const shown = core.sessions.shown(handle)
          const opened = shown.workspace as Workspace
          const alike = (what: string, ours: unknown, theirs: unknown) => {
            const difference = same(ours, theirs ?? null)
            if (difference) expect.fail(`${file}, view ${shown.view}, ${what}: ${difference}`)
          }
          const boxes = opened.model.objects.map((o) => o.id)
          const all = opened.decisions ?? []
          const listed: { about?: string; status?: DecisionStatus } = {
            ...(random() < 0.5 && boxes.length > 0 && { about: random() < 0.05 ? 'no-such-box' : one(random, boxes) }),
            ...(random() < 0.4 && { status: one(random, DECISION_STATUSES) }),
          }
          const list = decisionsMenu(opened, { ...listed, locked })
          alike('the list', core.sessions.decisionsOffered(handle, listed), list)
          alike('every one', core.sessions.decisionsOffered(handle), decisionsMenu(opened, { locked }))
          for (const number of [...all.map((d) => d.number), 99]) {
            const theirs = decisionMenu(opened, shown.view, number, locked)
            alike(`decision ${number}`, core.sessions.decisionOffered(handle, number), theirs)
            if (!theirs) {
              counts.gone++
              continue
            }
            counts.decisions++
            if (theirs.supersededBy) counts.superseded++
            else if (theirs.status === 'superseded') counts.orphaned++
            for (const box of theirs.boxes) if ('nowhere' in box) counts.nowhere++
            else if (box.view !== shown.view) counts.elsewhere++
            counts.lines += theirs.connections.length
            if (theirs.none) counts.unlinked++
            if (theirs.link) counts.linkable++
            if (theirs.statuses?.some((status) => !status.can)) counts.alone++
          }
          // The form: about boxes given, those selected, or the box listed; or of a decision there is or is not.
          core.sessions.look(handle, { do: 'select', cards: random() < 0.5 ? someOf(random, boxes) : [] })
          const selected = core.sessions.shown(handle).selection.cards
          const number = random() < 0.4 ? 1 + Math.floor(random() * 6) : undefined
          const given = random() < 0.3 ? someOf(random, [...boxes, 'no-such-box']) : undefined
          const about = listed.about
          const form = decisionForm(opened, DAY, { number, given, selected, about, locked })
          alike('the form', core.sessions.decisionForm(handle, { day: DAY, number, boxes: given, about }), form)
          if (form) counts.forms++
          if (form?.boxes?.length && !given) counts[selected.length > 0 ? 'selected' : 'badge']++
          const typed = written(random)
          const saved = decisionSaved(opened, DAY, typed, { number, boxes: form?.boxes })
          alike('what is saved', core.sessions.decisionSaved(handle, { day: DAY, written: typed, number, boxes: form?.boxes }), saved)
          counts[saved ? 'saved' : 'blank']++
          const badges = decisionBadges(opened)
          alike('the badges', core.sessions.decisionBadges(handle), { badges })
          counts.badges += badges.length
          alike('the document', core.sessions.decisionsFile(handle), decisionsFile(opened))
          counts.views++
          if (locked) counts.locked++
          if (list.none) counts.none++
          if (list.about) counts.about++
          if (list.decisions.length > 0 && list.decisions.length < all.length) counts.filtered++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['DECISION_COUNTS']) appendFileSync(process.env['DECISION_COUNTS'], `${JSON.stringify(counts)}\n`)
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    expect(Object.keys(FLOORS).sort()).toEqual(Object.keys(counts).sort())
    expect(core.sessions.kept()).toBe(0)
  })

  it('offers what its own tools and session_event then take', () => {
    const handle = core.sessions.open({ notes: true }) as number
    core.sessions.set(handle, { person: true })
    const tool = (name: string, args: unknown) => {
      const said = core.sessions.tool(handle, name, args, { at: AT })
      if (!('answer' in said)) throw new Error(`${name}: ${JSON.stringify(said)}`)
      return said.answer as Record<string, unknown>
    }
    const opened = (number: number) => {
      const menu = core.sessions.decisionOffered(handle, number)
      if (menu === null || !('statuses' in menu)) throw new Error(`no decision ${number}: ${JSON.stringify(menu)}`)
      return menu
    }
    const add = (title: string, boxes?: string[]) => {
      const form = core.sessions.decisionForm(handle, { day: DAY, boxes })
      if (form === null || !('text' in form)) throw new Error(JSON.stringify(form))
      const saved = core.sessions.decisionSaved(handle, { day: DAY, written: { ...form.text, title, date: '2026-05-05' }, boxes: form.boxes })
      if (saved === null || !('event' in saved)) throw new Error(JSON.stringify(saved))
      expect(core.sessions.event(handle, saved.event, AT)).toEqual({ changed: true })
      return saved.opens
    }
    try {
      const [api, database] = ['API', 'Database'].map((name) => tool('add_box', { name })['id'] as string) as [string, string]
      const line = tool('add_relationship', { from: api, to: database, label: 'Reads from' })['id'] as string
      core.sessions.look(handle, { do: 'select', cards: [api] })
      expect(add('Use PostgreSQL')).toBe(1)
      expect(opened(1)).toMatchObject({ says: 'ADR-001: Use PostgreSQL', date: '2026-05-05', boxes: [{ id: api, view: 'landscape' }], statuses: [{ picked: true }, {}, {}, { status: 'superseded', can: false }] })
      // Alone it cannot be superseded; every other status is taken.
      for (const { status, can } of opened(1).statuses!) if (can) tool('edit_decision', { number: 1, status })
      expect(opened(1).status).toBe('deprecated')
      expect(add('Use a managed one', [database])).toBe(2)
      const by = opened(1).by!.choices
      expect(by).toEqual([{ number: 2, says: 'ADR-002: Use a managed one', picked: false }])
      tool('supersede_decision', { number: 1, by: by[0]!.number })
      expect(opened(1)).toMatchObject({ statusSays: 'Superseded by ADR-002', supersededBy: { number: 2 } })
      expect(opened(2).supersedes).toEqual([{ number: 1, says: 'Supersedes ADR-001' }])
      // All it can be about, and off it again.
      const link = opened(2).link!
      expect(link).toMatchObject({ boxes: [{ id: api, name: 'API' }], connections: [{ id: line, says: 'API to Database: Reads from' }] })
      tool('link_decision', { number: 2, box_ids: [api], relationship_ids: [line] })
      expect(opened(2)).not.toHaveProperty('link')
      expect(core.sessions.decisionBadges(handle)).toMatchObject({ badges: [{ box: api, says: '2 decisions' }, { box: database, says: '1 decision' }] })
      tool('unlink_decision', { number: 2, relationship_ids: [line] })
      expect(opened(2).connections).toEqual([])
      tool('delete_decision', { number: 2 })
      expect(core.sessions.decisionOffered(handle, 2)).toBeNull()
      expect(opened(1)).toMatchObject({ status: 'superseded', statusSays: 'Superseded' })
      expect(add('Try a queue'), 'a deleted number is never given again').toBe(3)
      // Locked nothing is written; all reads.
      core.sessions.set(handle, { locked: true })
      expect(core.sessions.decisionForm(handle, { day: DAY })).toBeNull()
      expect(core.sessions.decisionsOffered(handle)).not.toHaveProperty('add')
      expect(core.sessions.decisionOffered(handle, 1)).not.toHaveProperty('statuses')
    } finally {
      core.sessions.free(handle)
    }
  })

  it('says what it is asked with', () => {
    const handle = core.sessions.open({}) as number
    try {
      const bad = <T>(what: T) => what as never
      expect(core.sessions.decisionOffered(handle, bad('1'))).toEqual({ refused: 'This is asked with number, a decision’s.' })
      expect(core.sessions.decisionForm(handle, bad({}))).toEqual({ refused: 'This is asked with day, today: 2026-01-01.' })
      expect(core.sessions.decisionSaved(handle, bad({ day: DAY }))).toEqual({ refused: 'This is asked with written, what the form says.' })
    } finally {
      core.sessions.free(handle)
    }
  })
})
