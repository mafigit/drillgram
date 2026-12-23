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
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { pictureOfView } from '../../../../apps/web/src/scene/picture'
import type { Picture } from '../../../../apps/web/src/scene/picture'
import { CORPUS_MEASURE } from '../../../../apps/web/src/scene/__tests__/corpusMeasure'
import { PICTURE_CASES, itemsIn, pictureFaults, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'
import { drawnFor } from './byName'
import { iconRatio, iconRatiosOf, iconsNamed, routeOf } from './pictureInput'
import type { RouteGiven } from './pictureInput'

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

const plainJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const refusedOf = (answer: unknown): string | undefined => (answer as { unported?: string }).unported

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
        const random = drawnFor(`${view} ${JSON.stringify(workspace)}`)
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
        const reference = plainJson(pictureOfView(workspace, view, { ...plain, iconRatio, routes, frameRoutes }, { measure: CORPUS_MEASURE, icons: new Set(icons) }))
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
            iconRatios: iconRatiosOf(named),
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
            if ((item.type === 'text' || item.type === 'group') && item.full !== undefined) cut++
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
    const plain: SceneInput = { reader, labelSize: (text) => ({ width: 7 * text.length, height: 16 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle, iconRatio, locked }
    const named = iconsNamed(sceneOfParts(opened, view, plain, viewPartsOf(opened, view, plain)))
    const input = { ...(group && { perspective: group }), locked, iconTitles: Object.fromEntries([...named].map((name) => [name, iconTitle(name)])), iconRatios: iconRatiosOf(named) }
    const reference = plainJson(pictureOfView(opened, view, plain, { measure: CORPUS_MEASURE, icons: new Set(icons) }))
    const answer = core.pictureOf({ workspace, view, input: { ...input, labelMeasure: LABEL_MEASURE }, measure: MEASURE, icons })
    expect(firstDifference(answer, reference)).toBeUndefined()
    // And measured by the core, as the reference is with the core's widths.
    core.text.forget()
    const client = clientCounting(measured).measure
    const measure = referenceMeasure(core, measured, client)
    const theirs = plainJson(pictureOfView(opened, view, referenceInput(opened, measure, { reader, iconTitle, iconRatio, locked }), { measure, icons: new Set(icons) }))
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

describe('a card\'s Markdown (#116, #119)', () => {
  /** Pieces of Markdown generated texts are made of: what is a link, what looks like one, and what stands beside it; blocks, and what else breaks a line. */
  const PIECES = [
    'word', 'Two words', 'émoji 😀', ' ', ' ', ' ', '\n', '\n\n', '  \n', '\\\n', '*', '**', '_', '`', '\\', '(', ')', '[', ']', '<', '&', '"', "'", ',', '.', ':', '/', '!', '?',
    '\\ ', '\\w', '\\/', '- ', '1. ', '> ', '# ', '- [ ] ', '&amp;', '&lt;', '&copy;', '**bold**', '*slanted*', '`code`', '`http://in.code`',
    '[a](http://x.io)', '[two words](https://x.io/a?b=c#d)', '[**b** c](/local "title")', '[mail](mailto:a@b.co)', '[none]()', '[anchor](#there)', '[run](javascript:alert(1))', '![run](javascript:1)', '![pic](p.png)', '[![pic](p.png)](http://x.io)', '[a [b] c](u)', '[a](<b c>)', '[a](b(c)d)',
    'http://example.com/path', 'HTTP://Example.COM/Path', 'https://x.io/a?b=c#d', 'http://x.io/(a)', 'http://x.io/a_b_c', 'http://x.io:8080/', 'http://localhost/a', 'http://192.0.2.1/x', 'http://a.b/%20c', 'ftp://f.org/file', '//x.io/a',
    'www.example.org', 'example.com', 'a@b.co', 'first.last+tag@mail.example.org', 'mailto:a@b.co', 'a@b', '@', '://', 'http://', 'http:', 'x.io', 'http://x', 'http://x.io.', 'http://x.io/a...b', 'http://x.io/a--b', 'http://x.io/a,b', "http://x.io/'q'", 'http://x.io/"q"', 'http://x.io/a!', 'http://x.io/a?',
    '\n- ', '\n  - ', '\n1. ', '\n12) ', '\n> ', '\n> - ', '\n## ', '\n### ', '\n#### ', '\n- [x] ', '\n---\n', '\n```\n', '\t', '\n    ', '~~', '***', '\n\n| a | **b** |\n|---|:-:|\n| ', ' | ', '|\n|', '\n\n|a|b|c|\n|:--|---|--:|\n',
    'a-hyphen', 'unbreakablyLongWordThatIsWiderThanACard', '東京', '。', '「京」', '서울', '👨‍👩‍👧', '\u{1f6d2}', 'soft\u00adhyphen', '\u2003', '\u200b', '\u00a0', '—', '…', '(', '“q”', '$5', '50%', 'ภาษาไทย', 'العربية', 'e\u0301',
  ]
  /** The looks a card's text is written in. */
  const LOOKS: object[] = [{}, {}, { shape: 'stickyNote' }, { shape: 'table', columns: [{ name: 'id' }] }, { uml: { metaclass: 'Class' } }, { kind: 'code', technology: 'Go struct' }, { fill: 'blue', kind: 'person' }, { shape: 'cylinder' }]
  const SIZES = [{ width: 1600, height: 1600 }, { width: 320, height: 700 }, { width: 140, height: 120 }]

  it('is drawn as the reference draws it: each run where it stands, how wide, where it leads, whole and cut off', () => {
    const met = { links: 0, cut: 0, wide: 0, pictures: 0, bold: 0, rounds: 0, circles: 0 }
    const said: string[] = []
    for (let i = 0; i < 24_000; i++) {
      const random = drawnFor(`links ${i}`)
      const glue = random() < 0.4 ? '' : random() < 0.8 ? ' ' : '\n'
      const text = Array.from({ length: 1 + Math.floor(random() * 12) }, () => PIECES[Math.floor(random() * PIECES.length)]!).join(glue)
      const size = SIZES[Math.floor(random() * SIZES.length)]!
      const look = LOOKS[Math.floor(random() * LOOKS.length)]!
      const ws = workspaceOf([{ id: 'c', kind: 'box', name: 'c', description: text, ...look }], [], { view: { sizes: { c: size } } })
      const opened = openView(ws, ROOT_VIEW_ID)
      // One in four measured by the core, the client asked for what its fonts do not draw.
      const byCore = random() < 0.25
      if (byCore) core.text.forget()
      const client = clientCounting(measured)
      const measure = byCore ? referenceMeasure(core, measured, client.measure) : CORPUS_MEASURE
      const input = byCore ? referenceInput(opened, measure) : referenceInput(opened, measure, { labelSize: (label) => ({ width: 7 * label.length, height: 16 }) })
      const reference = plainJson(pictureOfView(opened, ROOT_VIEW_ID, input, { measure, icons: new Set() }))
      const answer = byCore ? core.pictureOf({ workspace: ws, view: ROOT_VIEW_ID, measure: 'core' }, client.measure) : core.pictureOf({ workspace: ws, view: ROOT_VIEW_ID, input: { labelMeasure: LABEL_MEASURE }, measure: MEASURE })
      if (client.asked > 0) met.rounds++
      for (const piece of reference.pieces)
        for (const { item } of itemsIn(piece.items)) {
          if (item.type === 'text') {
            met.links += item.links?.length ?? 0
            if (item.font.weight === 700) met.bold++
          } else if (item.type === 'circle') met.circles++
          else if (item.type === 'group') {
            if (item.unported) met.pictures++
            if (item.full !== undefined) met.cut++
            else if (item.clip) met.wide++
          }
        }
      const differs = firstDifference(answer, reference) ?? pictureFaults(reference as Picture)[0]
      if (differs && said.length < 25) said.push(`${JSON.stringify(text)}: ${differs}`)
    }
    expect(said).toEqual([])
    // About half of what ran on 2026-12-23.
    const FLOORS: typeof met = { links: 18_000, cut: 1_800, wide: 160, pictures: 1_000, bold: 1_500, rounds: 1_100, circles: 12_000 }
    const few = Object.entries(FLOORS).filter(([what, floor]) => met[what as keyof typeof met] < floor)
    expect(few, `met too seldom, of ${JSON.stringify(met)}`).toEqual([])
  }, 300_000)
})
