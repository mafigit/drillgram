// The panel of the hints (J87) for a native editor (#105): `session_editor`'s `hints` against what the web's
// panel shows (apps/web session/hintMenu.ts), as JSON text; and its events, "Ignore here" and a rule set's
// switch, given to `session_event`: what the workspace, the panel, the history and an undo then say. On the
// corpus's workspaces and on seeded ones of C4, UML, OCL and SysML (worlds.ts).
// `HINT_MENU_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { ROOT_VIEW_ID, addObject, checkWorkspace, emptyWorkspace, ruleSetsOf, startHistory } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { hintsMenu } from '../../../../apps/web/src/session/hintMenu'
import { canonical, firstDifference } from '../canonical'
import { among, drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'
import { AT, bothOf, core, coreSaid, pick } from './sessionWorld'
import { worldOf } from './worlds'

const menuOf = (ws: Workspace, locked = false) => hintsMenu(checkWorkspace(ws), ruleSetsOf(ws), locked)
const NO_WIDTHS = () => []

type Counts = Record<string, number>
const zero = (): Counts => ({ panels: 0, hints: 0, locked: 0, none: 0, off: 0, ignored: 0, onView: 0, lines: 0, switchedOff: 0, switchedOn: 0, undone: 0, unported: 0 })
function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['HINT_MENU_COUNTS']) appendFileSync(process.env['HINT_MENU_COUNTS'], `${what}: ${JSON.stringify(counts)}\n`)
  for (const [name, floor] of Object.entries(floors)) expect(counts[name] ?? 0, `${what}: ${name}`).toBeGreaterThanOrEqual(floor)
  expect(counts['unported'], what).toBe(0)
}

/** The panel of a workspace in both, before and after some of what it offers was pressed, and undone. */
async function pressed(name: string, ws: Workspace, random: Random, counts: Counts) {
  const { reference, handle } = bothOf(startHistory(ws), NO_WIDTHS)
  try {
    const both = (locked = false) => {
      core.sessions.set(handle, { locked })
      const ours = core.sessions.hintsOffered(handle)
      core.sessions.set(handle, { locked: false })
      if ('unported' in ours) {
        counts['unported']!++
        return undefined
      }
      const theirs = menuOf(reference.state().workspace, locked)
      if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${name}: ${firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? 'the order of keys'}`)
      counts['panels']!++
      counts['hints']! += theirs.hints.length
      if (theirs.none !== undefined) counts['none']!++
      if (theirs.says === 'Hints off' && theirs.ruleSets.length > 0) counts['off']!++
      return theirs
    }
    if (both(true)?.ruleSets.length) counts['locked']!++
    let menu = both()
    for (let i = 0; i < 4 && menu; i++) {
      const ignore = random() < 0.7 ? pick(random, menu.hints.length > 0 ? menu.hints : [undefined]) : undefined
      const event = ignore ? ignore.ignore!.event : menu.ruleSets.length > 0 ? pick(random, menu.ruleSets).event! : undefined
      if (!event) break
      const before = canonical(reference.state().workspace)
      expect(core.sessions.event(handle, event, AT), name).toEqual({ changed: true })
      reference.store.dispatch(event)
      menu = both()
      expect(canonical(core.sessions.shown(handle).workspace), name).toBe(canonical(reference.editor.workspace()))
      const after = JSON.stringify(menu)
      // The history's sentence, and that an undo brings the hint back.
      const said = coreSaid(core.sessions.tool(handle, 'read_history', { after: i, limit: 1 }, { at: AT }))
      expect(canonical(said), name).toBe(canonical(await reference.call('read_history', { after: i, limit: 1 })))
      for (const action of ['undo', 'redo'] as const) {
        coreSaid(core.sessions.tool(handle, 'move_history', { action }, { at: AT }))
        await reference.call('move_history', { action })
        const then = both()
        if (action === 'undo') expect(canonical(reference.state().workspace)).toBe(before)
        else expect(JSON.stringify(then)).toBe(after)
      }
      counts['undone']!++
      if (event.type === 'hintsSwitched') counts[event.on ? 'switchedOn' : 'switchedOff']!++
      else if (ignore) {
        counts['ignored']!++
        if (ignore.view !== undefined) counts['onView']!++
        if (ignore.element.kind === 'connection') counts['lines']!++
      }
    }
  } finally {
    core.sessions.free(handle)
  }
}

describe('the panel of the hints in a session (J87, #119)', () => {
  it('is the web’s on workspaces of the corpus, and does what the web’s does', async () => {
    const counts = zero()
    const seen = new Set<string>()
    for (const { file, line } of corpusCases()) {
      if (namesAlone(file)) continue
      const name = line.slice(0, line.lastIndexOf(',"event":'))
      if (seen.has(name)) continue
      seen.add(name)
      if (!among(name, 0.1)) continue
      await pressed(file, (JSON.parse(line) as { workspace: Workspace }).workspace, drawnFor(`hints ${name}`), counts)
    }
    expectFloors('corpus', counts, CORPUS_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  }, 300_000)

  it('is the web’s on seeded workspaces of every notation', async () => {
    const counts = zero()
    const random = seeded(2087)
    for (let world = 0; world < 1_500; world++) await pressed(`world ${world}`, worldOf(random, random() < 0.3), random, counts)
    expectFloors('worlds', counts, WORLD_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  }, 300_000)

  it('changes nothing twice, and forgets what was ignored on a box that is deleted', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    const { handle } = bothOf(startHistory({ ...ws, views: ws.views.map((view) => ({ ...view, notation: 'c4' as const })) }), NO_WIDTHS)
    try {
      const offered = () => {
        const menu = core.sessions.hintsOffered(handle)
        if (!('hints' in menu)) throw new Error(JSON.stringify(menu))
        return menu
      }
      const ignore = offered().hints[0]!.ignore!
      expect(ignore).toMatchObject({ says: 'Ignore here', event: { type: 'hintIgnored', hint: 'c4.description:object:Shop' } })
      expect(core.sessions.event(handle, ignore.event, AT)).toEqual({ changed: true })
      expect(core.sessions.event(handle, ignore.event, AT)).toEqual({ changed: false })
      expect(offered()).toMatchObject({ says: 'No hints', count: '0 hints', hints: [], none: 'No hints: the diagrams keep the rules of their notation.' })
      expect(core.sessions.event(handle, { type: 'objectsRemoved', objects: ['Shop'] } as WorkspaceEvent, AT)).toEqual({ changed: true })
      expect(core.sessions.shown(handle).workspace).not.toHaveProperty('hints')
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** About half of what ran on 2026-12-30 (HINT_MENU_COUNTS=<file> writes it there). */
const CORPUS_FLOORS: Counts = { panels: 2300, hints: 750, locked: 100, none: 2000, off: 540, ignored: 70, lines: 2, switchedOff: 190, switchedOn: 165, undone: 430 }
const WORLD_FLOORS: Counts = { panels: 9900, hints: 42_000, locked: 700, none: 3100, off: 1950, ignored: 1430, onView: 75, lines: 270, switchedOff: 810, switchedOn: 560, undone: 2800 }
