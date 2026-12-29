// The file for the viewer (J15, J80; #105, #119) of the core's `viewerFile` (src/session/export_menu.rs), against
// the web's (`writeDiagramFile`, packages/model diagram/diagramFile.ts) to the letter, on the corpus's workspaces by
// seed as the session shows them (which session.spec.ts holds to the web's), and read back as the viewer reads it.
// `EXPORT_COUNTS=<file>` writes what was compared.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { readDiagramFile, writeDiagramFile } from '@drillgram/model'
import type { DiagramFile } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { fileName } from '../../../../apps/web/src/export/fileName'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { drawnFor, fewOf } from './byName'
import { DAY, NAMES, drawn, one, told, workspaces } from './exportWorlds'

let core: Core
const AT = `${DAY}T10:00:00.000Z`

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** What the viewer opens of a file; none where a seed says of a box what no workspace read from a file may say. */
function opened(text: string): DiagramFile | undefined {
  try {
    return readDiagramFile(text)
  } catch {
    return undefined
  }
}

/** Half of what ran on 2026-12-29. */
const FLOORS = { files: 2294, read: 1060, named: 1850, decided: 906, awkward: 1630 }

describe('the file for the viewer (J15, J80)', () => {
  it('is what the web writes, and opens on the open view', () => {
    const counts = { files: 0, read: 0, named: 0, decided: 0, awkward: 0 }
    for (const { file, name, ws } of workspaces(0.3)) {
      const random = drawnFor(`viewer ${name}`)
      let base = random() < 0.5 ? told(ws, random) : ws
      if (random() < 0.5) base = drawn(base, random)
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      try {
        const called = random() < 0.8 ? one(random, NAMES) : undefined
        if (called !== undefined) core.sessions.set(handle, { name: called })
        for (const { id } of fewOf(base.views, 2, (view) => view.id)) {
          core.sessions.set(handle, { view: id })
          const { workspace, view, name: title } = core.sessions.shown(handle)
          const theirs = writeDiagramFile({ name: called ?? title, view, workspace }, AT)
          const ours = core.sessions.viewerFile(handle, AT) as { name: string; text: string }
          expect(Object.keys(ours), file).toEqual(['name', 'text'])
          expect(ours.name, file).toBe(fileName(title, 'viewer'))
          expect(ours.text === theirs, `${file}, view ${view}: ${firstDifference(JSON.parse(ours.text), JSON.parse(theirs)) ?? 'written in another way'}`).toBe(true)
          const read = opened(ours.text)
          if (read) {
            expect({ view: read.view, boxes: read.workspace.model.objects.length }, file).toEqual({ view, boxes: workspace.model.objects.length })
            counts.read++
          }
          counts.files++
          if (called !== undefined) counts.named++
          if (workspace.decisions?.length) counts.decided++
          if (/\\[nu"\\]/.test(theirs)) counts.awkward++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['EXPORT_COUNTS']) appendFileSync(process.env['EXPORT_COUNTS'], `viewer ${JSON.stringify(counts)}\n`)
    for (const [each, floor] of Object.entries(FLOORS)) expect(counts[each as keyof typeof counts], each).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  }, 300_000)

  it('needs its time', () => {
    const handle = core.sessions.open({}) as number
    try {
      expect(core.sessions.viewerFile(handle, undefined as unknown as string)).toEqual({ refused: 'A file for the viewer needs its time.' })
    } finally {
      core.sessions.free(handle)
    }
  })
})
