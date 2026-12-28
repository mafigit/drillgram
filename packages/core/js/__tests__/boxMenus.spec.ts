// What a card's actions offer to pick from for its box (`session_editor`, src/session/box_menus.rs,
// #105, #119), against what the web's dialogs show (apps/web session/boxMenus.ts): the places of
// "Move into…" (J121). For boxes of the corpus's workspaces drawn by each case's own name, and by hand.
// `BOX_MENU_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { ModelObject, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { moveMenu } from '../../../../apps/web/src/session/boxMenus'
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

const AT = '2026-12-28T10:00:00.000Z'
/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

type Counts = Record<string, number>
function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['BOX_MENU_COUNTS']) appendFileSync(process.env['BOX_MENU_COUNTS'], `${what}: ${JSON.stringify(counts)}\n`)
  for (const [name, floor] of Object.entries(floors)) expect(counts[name] ?? 0, `${what}: ${name}`).toBeGreaterThanOrEqual(floor)
}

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

function inSession<T>(base: object, of: (handle: number) => T): T | undefined {
  const handle = core.sessions.open({ base: base as Workspace })
  if (typeof handle !== 'number') return undefined
  try {
    return of(handle)
  } finally {
    core.sessions.free(handle)
  }
}

describe('where "Move into…" can put a box (J121)', () => {
  /** Some boxes put into the one before them, a note and a port among them: the corpus nests few boxes deep. */
  const nested = (ws: Workspace, random: Random): Workspace => {
    const objects = ws.model.objects.map((o, at): ModelObject => {
      const before = ws.model.objects[at - 1]
      const roll = random()
      return {
        ...o,
        ...(o.parent === undefined && before !== undefined && random() < 0.4 && { parent: before.id }),
        ...(roll < 0.05 ? { kind: 'box', shape: 'stickyNote' } : roll < 0.1 && { kind: 'box', uml: { metaclass: 'Port' } }),
      } as ModelObject
    })
    return { ...ws, model: { ...ws.model, objects } }
  }

  it('is the web’s, for boxes of the corpus', () => {
    const counts: Counts = { boxes: 0, none: 0, top: 0, places: 0, nowhere: 0, deep: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      const random = drawnFor(`move ${name}`)
      const drawn = random() < 0.6 ? nested(ws, random) : ws
      inSession(drawn, (handle) => {
        const shown = core.sessions.shown(handle).workspace as Workspace
        for (const { id } of fewOf(shown.model.objects, 6, (o) => o.id)) {
          const theirs = moveMenu(shown, id) ?? null
          const difference = same(core.sessions.moveOffered(handle, id), theirs)
          if (difference) expect.fail(`${file}, box ${id}: ${difference}`)
          counts['boxes']!++
          if (theirs === null) counts['none']!++
          else if (theirs.places.length === 0) counts['nowhere']!++
          else counts['places']!++
          if (theirs?.top) counts['top']!++
          if (theirs?.places.some((place) => place.within.length > 1)) counts['deep']!++
        }
      })
    }
    expectFloors('move', counts, MOVE_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })

  it('offers what the tool then takes, in the web’s words, and nothing for what does not move', () => {
    const objects = [
      { id: 'platform', kind: 'softwareSystem', name: 'Ride Platform' },
      { id: 'api', kind: 'container', name: 'API', parent: 'platform' },
      { id: 'orders', kind: 'component', name: 'Orders', parent: 'api' },
      { id: 'port', kind: 'box', name: 'in', parent: 'api', uml: { metaclass: 'Port' } },
      { id: 'pin', kind: 'box', name: 'fuel', parent: 'api', sysml: { metaclass: 'ItemUsage', isParameter: true, direction: 'in' } },
      { id: 'note', kind: 'box', name: 'Ask legal', shape: 'stickyNote' },
      { id: 'other', kind: 'container', name: 'API' },
    ]
    const ws = { model: { objects, connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const menu = inSession(ws, (handle) => core.sessions.moveOffered(handle, 'orders'))
    if (!menu || !('places' in menu)) throw new Error('not offered')
    expect(menu.title).toBe('Move "Orders" into')
    expect(menu.top?.says).toBe('The top: on the Overview')
    expect(menu.places.map((place) => place.says)).toEqual(['Ride Platform', 'API'])
    for (const into of [undefined, ...menu.places.map((place) => place.id)]) {
      const answer = inSession(ws, (handle) => core.sessions.tool(handle, 'move_box_into', { box_id: 'orders', ...(into !== undefined && { into_box_id: into }) }, { at: AT }))
      expect(answer).toEqual({ answer: { id: 'orders', ...(into !== undefined && { parent: into }) } })
    }
    inSession(ws, (handle) => {
      for (const id of ['note', 'port', 'pin']) expect(core.sessions.moveOffered(handle, id), id).toBeNull()
      expect(core.sessions.moveOffered(handle, 'gone')).toEqual({ refused: 'There is no box gone.' })
      const ask = core.sessions.moveOffered as (handle: number, box?: unknown) => unknown
      expect(ask(handle)).toHaveProperty('refused')
    })
  })
})

// Measured on 2026-12-28: 9,519 boxes, 971 that do not move, 2,439 that can go to the top, 7,848 with places
// to go to, 700 with none, 2,697 with a place two boxes deep or more. About half of that.
const MOVE_FLOORS: Counts = { boxes: 4700, none: 480, top: 1200, places: 3900, nowhere: 350, deep: 1300 }
