// The panel "Compare with Docker Compose" (J100) for a native editor (#105): what `session_editor` says of a file
// and the containers of a box, and what "Add" and "Update" change, against what the web's panel shows
// (apps/web session/composeCompared.ts), as JSON text. On seeded boxes with containers of the names and images the
// seeded files have (composeFiles.ts). How a file is read is session.compose.spec.ts's and importsCompose.spec.ts's.
// `COMPOSE_PANEL_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { writeFileSync } from 'node:fs'
import { applyEvent, composeDrift, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { composeCompared } from '../../../../apps/web/src/session/composeCompared'
import { canonical, firstDifference } from '../canonical'
import { drawnFor } from './byName'
import type { Random } from './byName'
import { composeText } from './composeFiles'
import { AT, core, handMade, pick } from './sessionWorld'

/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? 'the order of keys'))

const NAMES = ['web', 'API', 'db', 'Cache', 'Ride API', 'Session cache', 'mail sender', 'order-api', 'quoted', "it's", '12', 'wurm', 'Constructor', 'Single-page app']
const TECHNOLOGIES = [undefined, '', 'nginx', 'postgres:16', 'postgres:15', 'acme/shop-api:1.3', 'acme/shop-api:1.4', 'build: ./web', 'build: ./api', 'redis', 'Redis', 'Vue 3', 'acme/web:2']

/** A system with containers some file may have, one of another kind, its inside opened or not, and a second view of it. */
function boxed(random: Random, some = NAMES.filter(() => random() < 0.45)): Workspace {
  const inside = some.map((name, at) => {
    const technology = pick(random, TECHNOLOGIES)
    return { id: `c${at}`, kind: random() < 0.9 ? 'container' : 'component', name, parent: 'shop', ...(technology !== undefined && { technology }) }
  })
  const ws = handMade([{ id: 'shop', kind: 'softwareSystem', name: pick(random, ['Shop', 'Größe 🚲', '**Shop**']) }, ...inside] as Workspace['model']['objects'])
  return random() < 0.5 ? openView(ws, 'inside-shop') : ws
}

/** The box with every service of the file added by the panel's own changes. */
const filled = (ws: Workspace, text: string) =>
  composeCompared(ws, 'shop', { text, read: composeDrift, locked: false })!.lists.flatMap((list) => list.entries).reduce((now, entry) => applyEvent(now, entry.fix!.event), ws)

describe('the panel that compares a box with a Docker Compose file (J100)', () => {
  it('says what the web says, by seed, and each of its fixes is the web\'s change, one undo back', () => {
    const counts = { panels: 0, problems: 0, agree: 0, missing: 0, differing: 0, extra: 0, locked: 0, added: 0, updated: 0, unported: 0 }
    for (let start = 0; start < 3000; start++) {
      const random = drawnFor(`compose panel ${start}`)
      const text = composeText(random, random() < 0.8) || '#'
      // One in eight has every service of the file as the file says it.
      const ws = random() < 0.125 ? filled(boxed(random, []), text) : boxed(random)
      const handle = core.sessions.open({ base: ws })
      if (typeof handle !== 'number') throw new Error(JSON.stringify(handle))
      try {
        const locked = random() < 0.15
        core.sessions.set(handle, { locked })
        const agree = (what: string, now: Workspace, said: string | undefined) => {
          const ours = core.sessions.composeCompared(handle, { box: 'shop', ...(said !== undefined && { text: said }) })
          if (ours && 'unported' in ours) return undefined
          const theirs = composeCompared(now, 'shop', { text: said, read: composeDrift, locked })!
          const difference = same(ours, theirs)
          if (difference) expect.fail(`start ${start}, ${what}: ${difference}\n${said}`)
          return theirs
        }
        agree('no file yet', ws, undefined)
        const shown = agree('the file', ws, text)
        if (!shown) {
          counts.unported++
          continue
        }
        counts.panels++
        if (shown.problem) counts.problems++
        if (shown.none) counts.agree++
        if (locked) counts.locked++
        for (const [title, key] of [['Not in the model', 'missing'], ['Different', 'differing'], ['Not in the file', 'extra']] as const) counts[key] += shown.lists.find((list) => list.title === title)?.entries.length ?? 0
        const fixes = shown.lists.flatMap((list) => list.entries).filter((entry) => entry.fix)
        if (fixes.length === 0) continue
        const { fix } = pick(random, fixes)
        expect(core.sessions.event(handle, fix!.event, AT)).toEqual({ changed: true })
        const after = applyEvent(ws, fix!.event)
        expect(canonical((core.sessions.shown(handle).workspace as Workspace).model)).toBe(canonical(after.model))
        agree('after a fix', after, text)
        counts[fix!.key === 'add' ? 'added' : 'updated']++
        expect(core.sessions.tool(handle, 'move_history', { action: 'undo' }, { at: AT })).toHaveProperty('answer')
        agree('after an undo', ws, text)
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['COMPOSE_PANEL_COUNTS']) writeFileSync(process.env['COMPOSE_PANEL_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(counts.unported).toBeLessThanOrEqual(3)
    expect(core.sessions.kept()).toBe(0)
  })

  it('goes with its box, and leaves a file the core does not read', () => {
    const handle = core.sessions.open({ base: boxed(drawnFor('a box')) }) as number
    try {
      expect(core.sessions.composeCompared(handle, { box: 'gone', text: 'services: {}' })).toBeNull()
      expect(core.sessions.composeCompared(handle, { box: 'shop', text: '%YAML 1.1\n---\nservices: {}' })).toEqual({ unported: 'YAML 1.1' })
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** Half of what ran on 2026-12-30. */
const FLOORS = { panels: 1500, problems: 480, agree: 130, missing: 1450, differing: 610, extra: 2950, locked: 210, added: 500, updated: 240 }
