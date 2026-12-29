// What "Export" offers and writes (J5, J135; #105, #119), against the web's own. What the menu offers, in which
// words and under which file names (`session_editor`, src/session/export_menu.rs; apps/web session/exportMenu.ts)
// is alike as JSON text, on the corpus's workspaces with notations, hidden tags and awkward names by seed from
// each case's own name. `EXPORT_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { VIEW_NOTATIONS, applyEvent } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { hiddenOf } from '../../../../apps/web/src/scene/reader'
import { exportMenu } from '../../../../apps/web/src/session/exportMenu'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core, ExportsOffered } from '../index'
import { among, drawnFor, fewOf } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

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
const someOf = <T>(random: Random, all: readonly T[]) => all.filter(() => random() < 0.3)
const NAMES = ['Online Shop', 'Büro & Co.', '???', '', '  ', '日本 🚲', 'ﬁne ½ Å', 'İstanbul', '-a--b-', 'a\nb'] as const

/** Some of the boxes with tags of two groups: few workspaces of the corpus have any. */
function tagged(ws: Workspace, random: Random): Workspace {
  const some = someOf(random, ws.model.objects).slice(0, 8)
  return some.reduce((now, { id }) => applyEvent(now, { type: 'objectTagged', object: id, group: one(random, ['Team', 'State']), tag: one(random, ['Red', 'Blue', 'Old  one']) }), ws)
}

const written = (what: string, counts: Record<string, number>, floors: Record<string, number>) => {
  if (process.env['EXPORT_COUNTS']) appendFileSync(process.env['EXPORT_COUNTS'], `${what} ${JSON.stringify(counts)}\n`)
  for (const [each, floor] of Object.entries(floors)) expect(counts[each], each).toBeGreaterThanOrEqual(floor)
  expect(Object.keys(floors).sort()).toEqual(Object.keys(counts).sort())
  expect(core.sessions.kept()).toBe(0)
}

describe('what "Export" offers (J5)', () => {
  /** Half of what ran on 2026-12-29. */
  const FLOORS = { views: 1850, named: 1470, empty: 130, hidden: 360, allHidden: 175, flows: 135, plantuml: 295, xmi: 580, sysml: 195 }

  it('is what the web’s menu offers, on views of the corpus', () => {
    const counts = { views: 0, named: 0, empty: 0, hidden: 0, allHidden: 0, flows: 0, plantuml: 0, xmi: 0, sysml: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      const random = drawnFor(`exports ${name}`)
      let base = ws
      for (const view of ws.views) if (random() < 0.1) base = applyEvent(base, { type: 'viewNotationSet', view: view.id, notation: one(random, VIEW_NOTATIONS) })
      base = tagged(base, random)
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      let called: string | undefined
      try {
        for (const { id } of fewOf(base.views, 3, (view) => view.id)) {
          const tags = (base.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
          const lens = { focus: random() < 0.3 ? someOf(random, tags) : [], hidden: random() < 0.5 ? someOf(random, tags) : [] }
          const notesHidden = random() < 0.3
          core.sessions.set(handle, { view: id, lens, notesHidden })
          const { workspace, view } = core.sessions.shown(handle)
          const hidden = hiddenOf(workspace, lens)
          // Until the client says what the workspace is called it goes by the view's title, as on the web.
          if (random() < 0.7) core.sessions.set(handle, { name: (called = one(random, NAMES)) })
          const theirs = exportMenu(workspace, view, called, { hidden, notesHidden })
          const difference = same(core.sessions.exportsOffered(handle), theirs)
          if (difference) expect.fail(`${file}, view ${view}: ${difference}`)
          counts.views++
          if (called !== undefined) counts.named++
          if (!theirs.ready) counts[hidden.size > 0 || notesHidden ? 'allHidden' : 'empty']++
          else if (hidden.size > 0) counts.hidden++
          if (workspace.views.find((v) => v.id === view)!.flow) counts.flows++
          for (const { format } of theirs.formats) if (format === 'plantuml' || format === 'xmi' || format === 'sysml') counts[format]++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    written('offered', counts, FLOORS)
  })

  it('names Markdown after the workspace, once the client said what it is called', () => {
    const handle = core.sessions.open({}) as number
    const files = () => Object.fromEntries((core.sessions.exportsOffered(handle) as ExportsOffered).formats.map(({ format, file }) => [format, file]))
    try {
      expect(files()).toMatchObject({ llm: 'overview.md', viewer: 'overview.json' })
      core.sessions.set(handle, { name: 'Online Shop' })
      core.sessions.set(handle, { locked: true })
      expect(files()).toMatchObject({ llm: 'online-shop.md', viewer: 'overview.json' })
    } finally {
      core.sessions.free(handle)
    }
  })
})
