// The canvas build of the core (bin/build, the crate's feature `canvas`): the small build and what a
// page needs to draw a diagram and to edit on it. The page loads it after it has drawn, so what is
// in it and how much that weighs is held here; and that it answers what the full build answers,
// which the specs of each part hold to the reference.
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import { PICTURE_CASES } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { loadCanvasCore, loadCore } from '../index'
import type { CanvasCore, ClientMeasure, LookStep, PictureLook } from '../index'
import { SMALL_FUNCTIONS, functionsOf, moduleOf, pathsIn } from './builds'

/** What it answers beside the small build: `CanvasCore` of js/index.ts, function for function. */
const CANVAS_FUNCTIONS = [
  'log_fill',
  ...['picture_keep', 'picture_pieces', 'picture_more', 'picture_held', 'picture_free', 'picture_kept'],
  ...['session_open', 'session_free', 'session_set', 'session_state', 'session_event', 'session_look', 'session_noted', 'session_kept'],
  ...['canvas_rule', 'text_roles'],
]

/**
 * In kB, a little above what it was on 2026-12-30, without what no page asks. It is not in the offline copy, and no page waits
 * for it: what is in it, and what it would take to make it smaller, is in docs/agents/core.md, Four builds.
 */
const BUDGET = { gzip: 1360, whole: 4100 }

const canvas = await moduleOf('canvas')
const full = await moduleOf('full')

describe('the canvas build of the core', () => {
  it('answers what the small build does and what drawing a diagram and editing on it need, and no more', () => {
    expect(functionsOf(canvas).sort()).toEqual([...SMALL_FUNCTIONS, ...CANVAS_FUNCTIONS].sort())
  })

  it('answers nothing the full build does not', () => {
    const all = functionsOf(full)
    expect(functionsOf(canvas).filter((name) => !all.includes(name))).toEqual([])
    expect(all.length).toBeGreaterThan(functionsOf(canvas).length)
  })

  it('says nothing of the machine it was built on', () => {
    expect(pathsIn(canvas)).toBeNull()
  })

  // Past this, first look at what came in: what an agent's tools alone need (src/wasm/full.rs) is
  // drawn in by one call from what a canvas asks.
  it('stays within what it may weigh', () => {
    const kB = (bytes: Uint8Array) => Math.ceil(bytes.length / 1000)
    const weighs = { gzip: kB(gzipSync(canvas, { level: 9 })), whole: kB(canvas) }
    if (process.env.CORE_SIZE) console.log({ ...weighs, brotli: kB(brotliCompressSync(canvas, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })) })
    expect(weighs.gzip).toBeLessThanOrEqual(BUDGET.gzip)
    expect(weighs.whole).toBeLessThanOrEqual(BUDGET.whole)
  })
})

const at = '2026-12-23T10:00:00.000Z'
const CANVAS = { width: 1280, height: 800 }
/** A client for the runs the core has no font for, which says so wide a character. */
const measure: ClientMeasure = (runs) => runs.map(([, run]) => [...run].length * 13)

/** What a page has a core do with a diagram, from first drawn to edited, and all it hears. */
function played(core: CanvasCore): unknown[] {
  const heard: unknown[] = [core.text.roles(), core.canvas.edgePan({ x: 5, y: 400 }, CANVAS), core.canvas.edgePan({ x: 640, y: 400 }, CANVAS)]
  for (const { workspace, view, icons, locked } of PICTURE_CASES) {
    const look: PictureLook = { view, measure: 'core', icons, input: { locked } }
    const picture = core.pictures.keep({ workspace, ...look }, measure)
    heard.push(picture)
    if ('handle' in picture) {
      for (const zoom of [1, 0.6, 0.2]) heard.push(core.pictures.pieces(picture.handle, {}, zoom, measure))
      heard.push(core.pictures.rest(picture.handle, measure), core.pictures.light(picture.handle, { lines: [], pointed: ['line:c1'] }, 0.6, measure))
      core.pictures.free(picture.handle)
    }
    const session = core.sessions.open({ base: workspace })
    if (typeof session !== 'number') {
      heard.push(session)
      continue
    }
    core.sessions.set(session, { view, locked, person: true })
    const card = workspace.model.objects[0]!.id
    heard.push(core.sessions.look(session, { do: 'select', cards: [card] }))
    const from = { x: 0, y: 0 }
    const to = { x: 47, y: 133 }
    heard.push(core.sessions.drag(session, { card, from, to }, measure), core.sessions.drop(session, { card, from, to }, at, measure))
    const line = { card, to: { x: 900, y: 80 } }
    const drawn = core.sessions.connect(session, line, measure)
    heard.push(drawn, core.sessions.connected(session, { ...line, left: true }, at, measure))
    for (const item of [{ type: 'message' as const, id: 'm1' }, { type: 'stateChange' as const, id: 's1' }]) {
      heard.push(core.sessions.dragItem(session, { item, from, to }, measure), core.sessions.dropItem(session, { item, from, to }, at, measure))
    }
    const pulled = core.sessions.pull(session, { card, grip: 'bottom-right', from, to }, measure)
    heard.push(pulled)
    if (pulled && !('unported' in pulled)) heard.push(core.sessions.resize(session, card, pulled, at, measure), core.sessions.sameSizes(session, card, pulled))
    // Ids are drawn anew each time: of what the event made only that it did.
    heard.push(core.sessions.event(session, { type: 'objectRenamed', object: card, name: 'Said anew' }, at))
    const { workspace: now, length } = core.sessions.state(session)
    const kept = core.pictures.keep({ session }, measure)
    heard.push(now, length, kept)
    if ('handle' in kept) core.pictures.free(kept.handle)
    core.sessions.free(session)
  }
  return heard
}
const text = (value: unknown) => JSON.stringify(value, (_, one: unknown) => (one instanceof Set ? [...one] : one))

describe('what a page has it do', () => {
  it('is answered as the full build does, to the letter', async () => {
    const [ours, theirs] = [played(await loadCanvasCore(canvas)), played(await loadCanvasCore(full))]
    expect(ours.length).toBeGreaterThan(PICTURE_CASES.length * 11)
    // Not a list of refusals: most of it was drawn, dragged and dropped.
    expect(ours.filter((one) => typeof one === 'object' && one !== null && 'unported' in one)).toEqual([])
    for (const [index, one] of ours.entries()) expect(text(one), `answer ${index}`).toBe(text(theirs[index]))
  })

  it('is all done by one core: the log of the workspace, a session on it and its picture', async () => {
    const core = await loadCanvasCore(canvas)
    const opened = core.logs.open({ head: 0, entries: [] })
    if (!('log' in opened)) throw new Error(opened.unported)
    const given = core.logs.give(opened.log, { do: 'change', at, id: '1', event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' } })
    expect(given.odd ?? given.unported).toBeUndefined()
    const card = `card:${core.logs.state(opened.log, 1).model.objects[0]!.id}`
    const session = core.sessions.open({ log: opened.log }) as number
    for (const source of [{ session }, { log: opened.log, view: ROOT_VIEW_ID, measure: 'core' as const }]) {
      expect(core.pictures.keep(source, measure)).toMatchObject({ gone: [], put: [{ id: card }] })
    }
    expect([core.logs.kept(), core.sessions.kept(), core.pictures.kept()]).toEqual([1, 1, 2])
  })

  // A page moves the view, selects and answers keys by itself: what a client without the web's code asks
  // for that is some 100 kB of what a page loads.
  it('leaves what no page asks to the full build: how a view is looked at, what "Connect to…" lists, the canvas\'s other rules, text laid out', async () => {
    const [ours, theirs] = [await loadCanvasCore(canvas), await loadCore(full)]
    expect(Object.keys(ours.canvas)).toEqual(['edgePan'])
    for (const { workspace } of PICTURE_CASES.slice(0, 3)) {
      const card = workspace.model.objects[0]!.id
      const steps: LookStep[] = [{ do: 'fit', canvas: CANVAS }, { do: 'pan', by: { x: 1, y: 2 } }, { do: 'press', card }, { do: 'clear' }]
      const [here, there] = [ours, theirs].map((core) => core.sessions.open({ base: workspace }) as number)
      for (const step of steps) {
        expect(theirs.sessions.look(there!, step, measure)).toHaveProperty('camera')
        expect(() => ours.sessions.look(here!, step as { do: 'select'; cards: string[] }), step.do).toThrow(`no step is called "${step.do}"`)
      }
      expect(theirs.sessions.connectTargets(there!, card, measure)).not.toBeUndefined()
      expect(ours.sessions).not.toHaveProperty('connectTargets')
      expect(() => ours.sessions.look(here!, { do: 'connectTargets', card } as never)).toThrow('no step is called "connectTargets"')
      ours.sessions.free(here!)
      theirs.sessions.free(there!)
    }
  })

  it('leaves the agent their tools: they are the full build alone', async () => {
    const core = await loadCanvasCore(canvas)
    expect(Object.keys(core.sessions)).not.toContain('tool')
    expect(Object.keys(core)).not.toContain('sceneOfView')
  })
})
