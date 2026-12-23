// A view as a live canvas paints it, in the core against the reference (#116, #119): `pictureOf`
// gives what `pictureOfView` of apps/web scene/picture.ts gives, as canonical JSON: the views of the
// scene corpus (`pnpm scene:record` in apps/web) with the reader's lens, a lock, the engine's routes
// and the reader's icons varied, the views made by hand with what only a live picture says
// (apps/web scene/__tests__/pictureCases.ts), measured as the corpus measures and by the core, and
// the links of generated Markdown. Each case draws from a stream of its own, seeded by what it is:
// a case more moves no other's draws.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, decisionCounts, openView } from '@drillgram/model'
import type { TagGroup, Workspace } from '@drillgram/model'
import { sceneOfParts, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { Scene, SceneInput } from '../../../../apps/web/src/scene/scene'
import { pictureOfView } from '../../../../apps/web/src/scene/picture'
import type { Picture } from '../../../../apps/web/src/scene/picture'
import { CORPUS_MEASURE } from '../../../../apps/web/src/scene/__tests__/corpusMeasure'
import { PICTURE_CASES, itemsIn, pictureFaults, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))
/** CORPUS_MEASURE and the label measure of the scene corpus, as the core is asked. */
const MEASURE = { perEm: 0.6 }
const LABEL_MEASURE = { perCharacter: 7, height: 16 }

let core: Core
let measured: CoreMeasured
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

/** A stream of numbers in [0, 1) of this name's own: FNV-1a of it, then mulberry32. */
function drawsOf(name: string): () => number {
  let a = 0x811c9dc5
  for (let i = 0; i < name.length; i++) a = Math.imul(a ^ name.charCodeAt(i), 0x01000193) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const plainJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const refusedOf = (answer: unknown): string | undefined => (answer as { unported?: string }).unported

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type RouteGiven = { route: Point[]; labelAt?: Point }

/** Every icon a view names: on its cards, on its frames' clouds, the workspace's own. */
const iconsNamed = (scene: Scene): Set<string> =>
  new Set([...scene.cards.flatMap((card) => card.icons), ...(scene.groups ?? []).flatMap((group) => (group.style?.icon ? [group.style.icon] : [])), ...Object.keys(scene.customIcons ?? {})])

/** A route as the engine might lay it, round to the left of both boxes; stale ones moved off; some lines none (as display.spec.ts). */
function routeOf(random: () => number, from: Box, to: Box): RouteGiven | undefined {
  const r = random()
  if (r >= 0.75) return undefined
  const [a, b] = [{ x: from.x, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  const left = Math.min(a.x, b.x) - 30
  const route = [a, { x: left, y: a.y }, { x: left, y: b.y }, b]
  const labelAt = { x: left - 20, y: (a.y + b.y) / 2 }
  if (r < 0.5) return { route, labelAt }
  if (r < 0.65) return { route: route.map((p) => ({ x: p.x + 500, y: p.y + 500 })), labelAt }
  return { route }
}

describe('a view as a live canvas paints it (#116, #119)', () => {
  it('is the reference\'s for the views of the scene corpus, whatever the reader hides, looks through, locks and has pictures of', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    let compared = 0
    let routed = 0
    let withIcons = 0
    let faded = 0
    const of = new Map<string, number>()
    let cut = 0
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    const faults: string[] = []
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    for (const file of files) {
      for await (const line of createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })) {
        if (line === '') continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        if (!workspace.views.some((one) => one.id === view)) continue
        const random = drawsOf(`${view} ${JSON.stringify(workspace)}`)
        // One in three as it is; the others with everything around them drawn.
        const varied = random() < 0.67
        const now = (share: number) => varied && random() < share
        const hidden = workspace.model.objects.map((object) => object.id).filter(() => now(0.15))
        const perspective: TagGroup | undefined = now(0.5) ? workspace.tags?.[Math.floor(random() * workspace.tags.length)] : undefined
        const [notesHidden, locked] = [now(0.3), now(0.3)]
        const plain: SceneInput = {
          reader: { hidden: new Set(hidden), notesHidden, perspective },
          labelSize: (text) => ({ width: 7 * text.length, height: 16 }),
          routes: new Map(),
          frameRoutes: new Map(),
          decisions: decisionCounts(workspace),
          iconTitle: (name) => `Icon ${name}`,
          locked,
        }
        const parts = viewPartsOf(workspace, view, plain)
        const [routes, frameRoutes] = [new Map<string, RouteGiven>(), new Map<string, RouteGiven>()]
        if (varied) {
          for (const { line: drawn } of parts.courses) {
            const [from, to] = [parts.boxes.get(drawn.from), parts.boxes.get(drawn.to)]
            const route = from && to ? routeOf(random, from, to) : undefined
            if (route) routes.set(drawn.id, route)
          }
          for (const frameLine of parts.frameLines) {
            const card = parts.boxes.get(frameLine.other)
            const route = parts.frame && card ? (frameLine.inwards ? routeOf(random, card, parts.frame) : routeOf(random, parts.frame, card)) : undefined
            if (route) frameRoutes.set(frameLine.key, route)
          }
        }
        // The reader has pictures of most icons.
        const named = iconsNamed(sceneOfParts(workspace, view, plain, parts))
        const icons = [...named].filter(() => random() < 0.8)
        const reference = plainJson(pictureOfView(workspace, view, { ...plain, routes, frameRoutes }, { measure: CORPUS_MEASURE, icons: new Set(icons) }))
        const answer = core.pictureOf({
          workspace,
          view,
          input: {
            hidden,
            notesHidden,
            ...(perspective && { perspective }),
            labelMeasure: LABEL_MEASURE,
            routes: Object.fromEntries(routes),
            frameRoutes: Object.fromEntries(frameRoutes),
            iconTitles: Object.fromEntries([...named].map((name) => [name, `Icon ${name}`])),
            locked,
          },
          measure: MEASURE,
          icons,
        })
        const why = refusedOf(answer)
        if (why !== undefined) {
          unported.set(why, (unported.get(why) ?? 0) + 1)
          continue
        }
        compared++
        routed += routes.size + frameRoutes.size
        if (icons.length > 0) withIcons++
        for (const piece of reference.pieces) {
          of.set(piece.of, (of.get(piece.of) ?? 0) + 1)
          if (piece.faded) faded++
          for (const { item } of itemsIn(piece.items)) {
            if (item.type === 'text' && item.full !== undefined) cut++
          }
        }
        if (faults.length < 5) faults.push(...pictureFaults(answer as Picture).map((fault) => `${file} ${view}: ${fault}`))
        const said = firstDifference(answer, reference)
        if (said === undefined) continue
        const kind = said.split(':')[0]!.replace(/\[\d+\]/g, '[]')
        const entry = differing.get(kind) ?? { count: 0, first: `${file} ${view}: ${said}` }
        entry.count++
        differing.set(kind, entry)
      }
    }
    const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
    expect(report, `pictures that differ (core ≠ reference) of ${compared} compared`).toBe('')
    expect(faults, 'what no picture may have').toEqual([])
    expect(Object.fromEntries(unported), 'views the core does not draw').toEqual({})
    // Enough of each to say something: about half of what ran on 2026-12-23 (of a text with a link
    // the corpus has none: the cases by hand and the generated Markdown have them).
    expect(compared).toBeGreaterThan(12_000)
    expect(routed).toBeGreaterThan(3_000)
    expect(withIcons).toBeGreaterThan(5)
    expect(faded).toBeGreaterThan(5)
    expect(cut).toBeGreaterThan(25)
    const FLOORS: Partial<Record<string, number>> = {
      card: 700_000, line: 6_000, frame: 4_500, port: 1_400, frameLine: 900, enclosing: 750, group: 290, note: 350, tether: 45,
      lifeline: 950, message: 850, activation: 230, fragment: 100, destroyed: 30, timeline: 110, stateChange: 130, constraint: 40, axis: 50,
    }
    const few = Object.entries(FLOORS).filter(([kind, floor]) => (of.get(kind) ?? 0) < floor!)
    expect(few, `kinds of pieces met too seldom, of ${JSON.stringify(Object.fromEntries(of))}`).toEqual([])
  }, 900_000)

  it.each(PICTURE_CASES)('$why', ({ workspace, view, perspective, icons = [], locked = false }) => {
    const group = workspace.tags?.find((one) => one.id === perspective)
    const opened = openView(workspace, view)
    const reader = { hidden: new Set<string>(), notesHidden: false, perspective: group }
    const iconTitle = (name: string) => `Icon ${name}`
    const plain: SceneInput = { reader, labelSize: (text) => ({ width: 7 * text.length, height: 16 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle, locked }
    const named = iconsNamed(sceneOfParts(opened, view, plain, viewPartsOf(opened, view, plain)))
    const input = { ...(group && { perspective: group }), locked, iconTitles: Object.fromEntries([...named].map((name) => [name, iconTitle(name)])) }
    const reference = plainJson(pictureOfView(opened, view, plain, { measure: CORPUS_MEASURE, icons: new Set(icons) }))
    const answer = core.pictureOf({ workspace, view, input: { ...input, labelMeasure: LABEL_MEASURE }, measure: MEASURE, icons })
    expect(firstDifference(answer, reference)).toBeUndefined()
    // And measured by the core, as the reference is with the core's widths.
    core.text.forget()
    const client = clientCounting(measured).measure
    const measure = referenceMeasure(core, measured, client)
    const theirs = plainJson(pictureOfView(opened, view, referenceInput(opened, measure, { reader, iconTitle, locked }), { measure, icons: new Set(icons) }))
    core.text.forget()
    const mine = core.pictureOf({ workspace, view, input, measure: 'core', icons }, client)
    expect(firstDifference(mine, theirs), 'measured by the core').toBeUndefined()
    expect(pictureFaults(mine as Picture)).toEqual([])
  })
})

describe('a picture measured by the core with text its fonts do not draw (#116, #119)', () => {
  it('asks for the runs of the labels first, those its scene asks for, then for the rest, and is drawn once it has them', () => {
    const ws = workspaceOf(
      [{ id: 'a', kind: 'box', name: '🛒 shop', description: '📦 [ships 🚚](https://a.example) all' }, { id: 'b', kind: 'box', name: '発送' }],
      [{ id: 'c', from: 'a', to: 'b', label: '荷物 out' }],
    )
    // Its label is laid out where the engine put it.
    const boxes = viewPartsOf(ws, ROOT_VIEW_ID, referenceInput(ws, () => 0)).boxes
    const route = routeOf(() => 0, boxes.get('a')!, boxes.get('b')!)!
    const request = { workspace: ws, view: ROOT_VIEW_ID, input: { routes: { c: route } }, measure: 'core' as const }
    core.text.forget()
    const scene = core.sceneOfView(request) as { needs: [string, string][] }
    core.text.forget()
    const first = core.pictureOf(request) as { needs: [string, string][] }
    expect(first.needs.map(([, run]) => run)).toEqual(['荷物'])
    expect(first).toEqual(scene)
    core.text.forget()
    const asked: string[][] = []
    const picture = core.pictureOf(request, (runs) => {
      asked.push(runs.map(([, run]) => run))
      return runs.map(([, run]) => run.length * 10)
    }) as Picture
    expect(asked[0]).toEqual(['荷物'])
    expect(new Set(asked.slice(1).flat())).toEqual(new Set(['🛒', '📦', '🚚', '発送', '発', '送']))
    expect(pictureFaults(picture)).toEqual([])
  })
})

describe('the links of a card\'s Markdown (#116, #119)', () => {
  /** Pieces of Markdown generated texts are made of: what is a link, what looks like one, and what stands beside it. */
  const PIECES = [
    'word', 'Two words', 'émoji 😀', ' ', ' ', ' ', '\n', '\n\n', '  \n', '\\\n', '*', '**', '_', '`', '\\', '(', ')', '[', ']', '<', '&', '"', "'", ',', '.', ':', '/', '!', '?',
    '\\ ', '\\w', '\\/', '- ', '1. ', '> ', '# ', '- [ ] ', '&amp;', '&lt;', '&copy;', '**bold**', '*slanted*', '`code`', '`http://in.code`',
    '[a](http://x.io)', '[two words](https://x.io/a?b=c#d)', '[**b** c](/local "title")', '[mail](mailto:a@b.co)', '[none]()', '[anchor](#there)', '[run](javascript:alert(1))', '![run](javascript:1)', '![pic](p.png)', '[![pic](p.png)](http://x.io)', '[a [b] c](u)', '[a](<b c>)', '[a](b(c)d)',
    'http://example.com/path', 'HTTP://Example.COM/Path', 'https://x.io/a?b=c#d', 'http://x.io/(a)', 'http://x.io/a_b_c', 'http://x.io:8080/', 'http://localhost/a', 'http://192.0.2.1/x', 'http://a.b/%20c', 'ftp://f.org/file', '//x.io/a',
    'www.example.org', 'example.com', 'a@b.co', 'first.last+tag@mail.example.org', 'mailto:a@b.co', 'a@b', '@', '://', 'http://', 'http:', 'x.io', 'http://x', 'http://x.io.', 'http://x.io/a...b', 'http://x.io/a--b', 'http://x.io/a,b', "http://x.io/'q'", 'http://x.io/"q"', 'http://x.io/a!', 'http://x.io/a?',
  ]
  const SIZES = [{ width: 1600, height: 1600 }, { width: 320, height: 700 }, { width: 200, height: 160 }]

  it('are the reference\'s: where each is in its line, how wide, where it leads, in lines whole and cut', () => {
    let compared = 0
    let links = 0
    let unread = 0
    const said: string[] = []
    for (let i = 0; i < 20_000; i++) {
      const random = drawsOf(`links ${i}`)
      const glue = random() < 0.4 ? '' : random() < 0.8 ? ' ' : '\n'
      const text = Array.from({ length: 1 + Math.floor(random() * 10) }, () => PIECES[Math.floor(random() * PIECES.length)]!).join(glue)
      const size = SIZES[Math.floor(random() * SIZES.length)]!
      const ws = workspaceOf([{ id: 'c', kind: 'box', name: 'c', description: text }], [], { view: { sizes: { c: size } } })
      const answer = core.pictureOf({ workspace: ws, view: ROOT_VIEW_ID, input: { labelMeasure: LABEL_MEASURE }, measure: MEASURE })
      // What the core says it does not read as the reference does (markdown.rs) is half of these.
      if (refusedOf(answer) !== undefined) {
        unread++
        continue
      }
      compared++
      const opened = openView(ws, ROOT_VIEW_ID)
      const reference = plainJson(pictureOfView(opened, ROOT_VIEW_ID, { reader: { hidden: new Set(), notesHidden: false }, labelSize: (label) => ({ width: 7 * label.length, height: 16 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle: (name) => name }, { measure: CORPUS_MEASURE, icons: new Set() }))
      for (const piece of reference.pieces) for (const { item } of itemsIn(piece.items)) if (item.type === 'text') links += item.links?.length ?? 0
      const differs = firstDifference(answer, reference)
      if (differs && said.length < 25) said.push(`${JSON.stringify(text)}: ${differs}`)
    }
    expect(said, `of ${compared} compared, ${unread} not read`).toEqual([])
    expect(compared).toBeGreaterThan(6_000)
    expect(links).toBeGreaterThan(10_000)
  }, 300_000)
})
