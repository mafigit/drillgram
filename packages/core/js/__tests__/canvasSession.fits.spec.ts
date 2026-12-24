// How a session's open view is fitted (src/session/look.rs, #119): every view of the scene corpus as
// the web shows it when it opens, its labels where the engine's routes put them.
import { expect, it } from 'vitest'
import { CANVASES, corpusViews, seeded } from './canvasWorld'
import { fitOf, partsOf } from './lookModel'
import { client, core, labelSize, looked, nameWidth, roomOf, routesOf, text } from './lookWorld'
import { below, counted, printed } from './sideBySide'
import type { Counts } from './sideBySide'

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const FITS = { 'a part': 630, 'all of it': 8_000, enclosure: 380, fits: 8_600, frame: 3_000, interaction: 390, sequence: 14, timing: 48, 'with a label to the frame': 360, 'with labels': 1_600 }

it('fits every view of the scene corpus as the web shows it when it opens', async () => {
  const random = seeded(45)
  const counts: Counts = {}
  const said: string[] = []
  let slowest = 0
  for await (const { name, workspace, view } of corpusViews()) {
    const handle = core.sessions.open({ base: workspace })
    if (typeof handle !== 'number') throw new Error(`${name}: ${JSON.stringify(handle)}`)
    const routes = random() < 0.5 ? routesOf(random, workspace, view) : {}
    core.sessions.set(handle, { view, locked: random() < 0.2, platform: { routes } })
    const parts = partsOf(core.sessions.shown(handle), labelSize, routes)
    for (const canvas of random() < 0.5 ? [CANVASES.phone, CANVASES.desktop] : [CANVASES.upright, CANVASES.lying]) {
      const room = random() < 0.5 ? roomOf(random) : {}
      const from = performance.now()
      const answer = looked(core.sessions.look(handle, { do: 'fit', canvas, room }, client.measure))
      slowest = Math.max(slowest, performance.now() - from)
      const { x, y, zoom, whole } = fitOf(parts, canvas, room, nameWidth)
      counted(counts, 'fits')
      counted(counts, whole ? 'all of it' : 'a part')
      for (const what of ['sequence', 'interaction', 'timing', 'frame', 'enclosure'] as const) if (parts[what]) counted(counts, what)
      if (parts.labels.length > 0) counted(counts, 'with labels')
      if (parts.frameLines.some((line) => line.label)) counted(counts, 'with a label to the frame')
      if (text(answer.camera) !== text({ x, y, zoom }) && said.length < 5) said.push(`${name} at ${canvas.width}: ${text(answer.camera)}, the reference ${text({ x, y, zoom })}`)
    }
    core.sessions.free(handle)
  }
  printed('fits of sessions', { ...counts, 'slowest, ms': Math.round(slowest * 100) / 100 })
  expect(said).toEqual([])
  expect(below(counts, FITS)).toEqual([])
}, 1_800_000)
