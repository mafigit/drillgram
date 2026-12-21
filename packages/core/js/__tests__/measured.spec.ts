// The scene and the display list of a view measured by the core itself (#116, slice 6b): asked
// with `measure: "core"`, the core measures every text with the fonts it carries (src/text), by
// role, and asks the client, in rounds as `text_layout` does, only for the runs no font of it draws
// (emoji, CJK, Arabic, …): `{needs: [[role, run], …]}`, then again with `widths`. It never guesses a
// width for such a run. The reference is apps/web's `sceneOfView` and `displayListOf`, fed the
// core's own widths: a label as labelSize.ts boxes it (`labelBox`), a text in a CSS font of
// drawing.ts as the role of that font. Every view of the scene corpus, then cases made by hand.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfView, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { ClientMeasure, Core, TextRole } from '../index'
import { clientCounting as clientOf, coreMeasured, referenceInput as inputOf, referenceMeasure as measureOf } from './coreMeasure'
import type { CoreMeasured, RouteGiven } from './coreMeasure'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

let core: Core
let measured: CoreMeasured
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

const clientCounting = (perEm?: number) => clientOf(measured, perEm)
const referenceMeasure = (client: ClientMeasure) => measureOf(core, measured, client)
const referenceInput = (ws: Workspace, measure: (text: string, font: string) => number, routes: Record<string, RouteGiven> = {}) => inputOf(ws, measure, {}, routes)

type Point = { x: number; y: number }

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A route the engine might have laid: from the middle of one box's left side, round to the left of both, into the other's, the label beside it. */
function routeBetween(from: Point & { width: number; height: number }, to: Point & { width: number; height: number }): RouteGiven {
  const [a, b] = [{ x: from.x, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  const left = Math.min(a.x, b.x) - 30
  return { route: [a, { x: left, y: a.y }, { x: left, y: b.y }, b], labelAt: { x: left - 20, y: (a.y + b.y) / 2 } }
}

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

/** Whether an answer of the core says it does not draw a view. */
const unportedOf = (answer: unknown) => (typeof answer === 'object' && answer !== null && 'unported' in answer ? String((answer as { unported: string }).unported) : undefined)

describe('the scene and display list measured by the core (#116, slice 6b)', () => {
  it('draws every view of the scene corpus as the reference does with the core\'s widths', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    let compared = 0
    let roundsOfClient = 0
    const perFamily = new Map<string, number>()
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    const differs = (kind: string, said: string, where: string) => {
      const entry = differing.get(`${kind} ${pathKind(said)}`) ?? { count: 0, first: `${where}: ${said}` }
      entry.count++
      differing.set(`${kind} ${pathKind(said)}`, entry)
    }
    for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      const client = clientCounting()
      const measure = referenceMeasure(client.measure)
      for await (const line of lines) {
        if (line === '') continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        // The core first, the widths of the client forgotten: what it needs it asks for.
        core.text.forget()
        const before = client.asked
        const scene = core.sceneOfView({ workspace, view, measure: 'core' }, client.measure)
        const display = core.displayListOf({ workspace, view, measure: 'core' }, client.measure)
        if (client.asked > before) roundsOfClient++
        const shown = workspace.views.find((one) => one.id === view)
        const family = shown?.flow ? 'flow' : shown?.interaction ? 'interaction' : 'boxes'
        const why = unportedOf(scene) ?? unportedOf(display)
        if (why !== undefined) {
          unported.set(why, (unported.get(why) ?? 0) + 1)
          continue
        }
        compared++
        perFamily.set(family, (perFamily.get(family) ?? 0) + 1)
        const theirs = JSON.parse(JSON.stringify(sceneOfView(workspace, view, referenceInput(workspace, measure))))
        if (canonical(scene) !== canonical(theirs)) differs('scene', firstDifference(scene, theirs) ?? '$', `${file} ${view}`)
        const drawn = JSON.parse(JSON.stringify(displayListOf(theirs, { measure })))
        if (canonical(display) !== canonical(drawn)) differs('display', firstDifference(display, drawn) ?? '$', `${file} ${view}`)
      }
    }
    console.log(`measured by the core: ${compared} views compared, ${JSON.stringify(Object.fromEntries(perFamily))}, ${roundsOfClient} with runs asked of the client`)
    const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
    expect(report, `scenes and display lists that differ (core ≠ reference) of ${compared} compared`).toBe('')
    expect(Object.fromEntries(unported), 'views the core does not draw').toEqual({})
    // Each family compared often enough to say something (as scene.spec.ts and display.spec.ts).
    expect(Object.fromEntries(perFamily), 'views compared per family').toEqual({ boxes: expect.any(Number), flow: expect.any(Number), interaction: expect.any(Number) })
    expect(perFamily.get('boxes')).toBeGreaterThan(15_000)
    expect(perFamily.get('flow')).toBeGreaterThan(1_500)
    expect(perFamily.get('interaction')).toBeGreaterThan(700)
    // Views with text the core's fonts do not draw, asked of the client, often enough to say something (82 on 2026-12-21).
    expect(roundsOfClient).toBeGreaterThan(70)
  }, 1_800_000)

  it('draws as the reference with the engine\'s routes and places for the labels, which it then measures', async () => {
    const random = seeded(1162)
    let compared = 0
    let labelled = 0
    const said: string[] = []
    for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      const client = clientCounting()
      const measure = referenceMeasure(client.measure)
      for await (const line of lines) {
        if (line === '' || random() > 0.12) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        const plain = referenceInput(workspace, measure)
        const parts = viewPartsOf(workspace, view, plain)
        const routes: Record<string, RouteGiven> = {}
        for (const { line: drawn } of parts.courses) {
          const [from, to] = [parts.boxes.get(drawn.from), parts.boxes.get(drawn.to)]
          if (from && to && random() < 0.8) routes[drawn.id] = routeBetween(from, to)
        }
        const frameRoutes: Record<string, RouteGiven> = {}
        for (const frameLine of parts.frameLines) {
          const card = parts.boxes.get(frameLine.other)
          if (parts.frame && card && random() < 0.8) frameRoutes[frameLine.key] = frameLine.inwards ? routeBetween(card, parts.frame) : routeBetween(parts.frame, card)
        }
        labelled += parts.courses.filter(({ line: drawn }) => drawn.label && routes[drawn.id]).length + parts.frameLines.filter((frameLine) => frameLine.label && frameRoutes[frameLine.key]).length
        core.text.forget()
        const input = { routes, frameRoutes }
        const scene = core.sceneOfView({ workspace, view, input, measure: 'core' }, client.measure)
        const display = core.displayListOf({ workspace, view, input, measure: 'core' }, client.measure)
        const theirs = JSON.parse(JSON.stringify(sceneOfView(workspace, view, { ...plain, routes: new Map(Object.entries(routes)), frameRoutes: new Map(Object.entries(frameRoutes)) })))
        const drawn = JSON.parse(JSON.stringify(displayListOf(theirs, { measure })))
        compared++
        const differs = firstDifference(scene, theirs) ?? firstDifference(display, drawn)
        if (differs && said.length < 5) said.push(`${file} ${view}: ${differs}`)
      }
    }
    expect(said, `of ${compared} compared`).toEqual([])
    expect(compared).toBeGreaterThan(2_500)
    // Labels placed by the engine, and so measured by the core, often enough to say something.
    expect(labelled).toBeGreaterThan(1_000)
  }, 900_000)
})

describe('runs no font of the core draws, asked of the client (#116, slice 6b)', () => {
  const play = (events: WorkspaceEvent[], ws: Workspace) => events.reduce(applyEvent, ws)
  const added = (name: string, details?: object): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name, ...(details && { details }) }) as WorkspaceEvent
  /** Boxes, a line and a sequence diagram whose names, texts and labels are in scripts and emoji Geist does not draw, beside Latin, Cyrillic and Vietnamese it does. */
  function awkward(): { ws: Workspace; boxes: string; sequence: string } {
    let ws = play(
      [
        added('Shop \u{1f6d2} Kasse', { description: `Takes orders \u{1f4e6}\u{1f4e6} and sends them on: ${'注文を受けて発送します。'.repeat(3)} ${'\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}'.repeat(9)}` }),
        added('注文サービス', { description: 'خدمة الطلبات تستقبل الطلبات وترسلها' }),
        added('บริการสั่งซื้อ', { description: 'Служба заказов, Dịch vụ đặt hàng' }),
        added('שירות הזמנות'),
      ],
      emptyWorkspace(),
    )
    const [shop, orders, thai] = ws.model.objects.map((o) => o.id)
    ws = play(
      [
        { type: 'connected', view: ROOT_VIEW_ID, from: shop!, to: orders!, label: 'Sendet \u{1f69a} 発送' },
        { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Bestellung', lifelines: [shop!, orders!, thai!] } as WorkspaceEvent,
      ],
      ws,
    )
    const sequence = ws.views.at(-1)!.id
    ws = play(
      [
        { type: 'messageAdded', view: sequence, kind: 'sync', from: shop!, to: orders!, text: '注文() \u{1f4e9}' },
        { type: 'messageAdded', view: sequence, kind: 'reply', from: orders!, to: shop!, text: 'ok \u{2705}' },
        { type: 'messageAdded', view: sequence, kind: 'async', from: orders!, to: thai!, text: 'ส่งต่อ' },
      ] as WorkspaceEvent[],
      openView(ws, sequence),
    )
    return { ws, boxes: ROOT_VIEW_ID, sequence }
  }
  /**
   * Routes the engine might lay for a view's lines, round to the left of both cards, with a place
   * for the label: a scene measures a line's label only where the engine placed it.
   */
  function routesOf(ws: Workspace, view: string): Record<string, RouteGiven> {
    const opened = openView(ws, view)
    const parts = viewPartsOf(opened, view, referenceInput(opened, () => 0))
    const routes: Record<string, RouteGiven> = {}
    for (const { line } of parts.courses) {
      const [from, to] = [parts.boxes.get(line.from), parts.boxes.get(line.to)]
      if (!from || !to) continue
      routes[line.id] = routeBetween(from, to)
    }
    return routes
  }
  type Needs = { needs: [TextRole, string][] }
  const isNeeds = (answer: unknown): answer is Needs => typeof answer === 'object' && answer !== null && 'needs' in answer
  /** Every text of a workspace, to find a run in. */
  const textsOf = (ws: Workspace) => JSON.stringify(ws)

  it('asks for every run no font of it draws, and only those, before it answers a scene or a display list', () => {
    const { ws, boxes, sequence } = awkward()
    for (const view of [boxes, sequence]) {
      for (const ask of [() => core.sceneOfView({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' }), () => core.displayListOf({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' })]) {
        core.text.forget()
        const first = ask()
        expect(isNeeds(first), `${view}: the core asks first`).toBe(true)
        const { needs } = first as Needs
        expect(needs.length).toBeGreaterThan(0)
        for (const [role, run] of needs) {
          // A run of a text there, which no font of the core draws, whole.
          expect(textsOf(ws).includes(JSON.stringify(run).slice(1, -1)) || textsOf(ws).includes(run), `${run} is in a text`).toBe(true)
          expect(core.text.runs(role, run), `${role} ${run}`).toEqual([{ run, client: true }])
        }
      }
    }
  })

  it('asks for its scene\'s runs first: a display list names only those of the labels its scene lays out before anything is drawn', () => {
    const { ws, boxes, sequence } = awkward()
    for (const view of [boxes, sequence]) {
      const input = { routes: routesOf(ws, view) }
      core.text.forget()
      const scene = core.sceneOfView({ workspace: ws, view, input, measure: 'core' }) as Needs
      core.text.forget()
      const display = core.displayListOf({ workspace: ws, view, input, measure: 'core' }) as Needs
      expect(scene.needs.length, view).toBeGreaterThan(0)
      expect(display.needs, view).toEqual(scene.needs)
    }
  })

  it('never answers with a width it was not given: one left out, it still needs that one', () => {
    const { ws, boxes, sequence } = awkward()
    for (const view of [boxes, sequence]) {
      core.text.forget()
      const first = core.displayListOf({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' }) as Needs
      const [missing, ...given] = first.needs
      const second = core.displayListOf({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core', widths: given.map(([role, run]) => [role, run, 20]) })
      expect(isNeeds(second), `${view}: still asks`).toBe(true)
      expect((second as Needs).needs, view).toContainEqual(missing)
      // And the scene alike, with no width for a label's run.
      core.text.forget()
      const scene = core.sceneOfView({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' }) as Needs
      const [unmeasured, ...rest] = scene.needs
      const again = core.sceneOfView({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core', widths: rest.map(([role, run]) => [role, run, 20]) })
      expect((again as Needs).needs, view).toContainEqual(unmeasured)
    }
  })

  it('draws with the client\'s widths as the reference does with the same, and they count', () => {
    const { ws, boxes, sequence } = awkward()
    const wide = clientCounting(3).measure
    for (const view of [boxes, sequence]) {
      const answers: unknown[] = []
      for (const client of [clientCounting().measure, wide]) {
        core.text.forget()
        const measure = referenceMeasure(client)
        const opened = openView(ws, view)
        const theirs = JSON.parse(JSON.stringify(sceneOfView(opened, view, referenceInput(opened, measure, routesOf(ws, view)))))
        core.text.forget()
        const scene = core.sceneOfView({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' }, client)
        expect(firstDifference(scene, theirs), `${view} scene`).toBeUndefined()
        const drawn = JSON.parse(JSON.stringify(displayListOf(theirs, { measure })))
        core.text.forget()
        const display = core.displayListOf({ workspace: ws, view, input: { routes: routesOf(ws, view) }, measure: 'core' }, client)
        expect(firstDifference(display, drawn), `${view} display`).toBeUndefined()
        answers.push(display)
      }
      // Runs three times as wide are cut sooner and labels grow: the widths the client gave are the ones drawn with.
      expect(canonical(answers[0]), view).not.toBe(canonical(answers[1]))
    }
  })

  it('keeps the widths it was given until told to forget them', () => {
    const { ws, boxes } = awkward()
    core.text.forget()
    const client = clientCounting()
    core.displayListOf({ workspace: ws, view: boxes, measure: 'core' }, client.measure)
    const asked = client.asked
    expect(asked).toBeGreaterThan(0)
    core.displayListOf({ workspace: ws, view: boxes, measure: 'core' }, client.measure)
    expect(client.asked, 'asked nothing again').toBe(asked)
    expect(isNeeds(core.displayListOf({ workspace: ws, view: boxes, measure: 'core', forget: true }))).toBe(true)
  })

  it('takes no label measure of its own when it measures', () => {
    const { ws, boxes } = awkward()
    expect(() => core.sceneOfView({ workspace: ws, view: boxes, measure: 'core', input: { labelMeasure: { perCharacter: 7, height: 16 } } })).toThrow(/labelMeasure/)
    expect(() => core.displayListOf({ workspace: ws, view: boxes, measure: 'core', input: { labelMeasure: { perCharacter: 7, height: 16 } } })).toThrow(/labelMeasure/)
  })
})
