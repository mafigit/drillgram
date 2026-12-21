// How a view is drawn, in the core against the reference (#116, slice 6a): every view of the scene
// corpus (`pnpm scene:record` in apps/web) drawn by the core gives the display list recorded with it
// (`displayListOf` of apps/web scene/drawing.ts), as canonical JSON, its text measured as the corpus
// measures it (CORPUS_MEASURE of apps/web scene/__tests__/corpus.spec.ts: a text 0.6 of its font's
// size a UTF-16 unit). Then views of the corpus with what it holds fixed varied, against the
// reference called live; then what the corpus has none of, made by hand.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, decisionCounts, emptyWorkspace, interactionMessages, openView } from '@drillgram/model'
import type { Interaction, TagGroup, Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfView, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { plainLines } from '../../../../apps/web/src/lib/markdown'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

/** How the corpus measures a text (CORPUS_MEASURE in apps/web scene/__tests__/corpus.spec.ts): 0.6 of its font's size a character. */
const CORPUS_MEASURE = (text: string, font: string) => text.length * Number(/([\d.]+)px/.exec(font)![1]) * 0.6
/** The same, as the core is asked. */
const MEASURE = { perEm: 0.6 }
/** The label measure the scene corpus is recorded with (CORPUS_INPUT). */
const LABEL_MEASURE = { perCharacter: 7, height: 16 }

let core: Core
let measured: CoreMeasured
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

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

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

/** The lines of the scene corpus, one after the other. */
async function* corpus(): AsyncGenerator<{ file: string; line: string }> {
  const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
  for (const file of files) {
    const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
    for await (const line of lines) if (line !== '') yield { file, line }
  }
}

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type RouteGiven = { route: Point[]; labelAt?: Point }

/** A route as the engine might lay it (scene.spec.ts): round to the left of both boxes; stale ones moved off; some lines none. */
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

describe('the display list of a view (#116, slice 6a)', () => {
  it('draws every view of the scene corpus as recorded', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    let compared = 0
    const perFamily = new Map<string, number>()
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    for await (const { file, line } of corpus()) {
      const { workspace, view, display } = JSON.parse(line) as { workspace: Workspace; view: string; display: unknown }
      const answer = core.displayListOf({ workspace, view, input: { labelMeasure: LABEL_MEASURE }, measure: MEASURE })
      const shown = workspace.views.find((one) => one.id === view)
      const family = shown?.flow ? 'flow' : shown?.interaction ? 'interaction' : 'boxes'
      if (typeof answer === 'object' && answer !== null && 'unported' in answer) {
        const why = String((answer as { unported: string }).unported)
        unported.set(why, (unported.get(why) ?? 0) + 1)
        continue
      }
      compared++
      perFamily.set(family, (perFamily.get(family) ?? 0) + 1)
      if (canonical(answer) === canonical(display)) continue
      const said = firstDifference(answer, display) ?? '$'
      const kind = pathKind(said)
      const entry = differing.get(kind) ?? { count: 0, first: `${file} ${view}: ${said}` }
      entry.count++
      differing.set(kind, entry)
    }
    const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
    expect(report, `display lists that differ (core ≠ reference) of ${compared} compared`).toBe('')
    expect(Object.fromEntries(unported), 'views the core does not draw').toEqual({})
    // Each family compared often enough to say something (as scene.spec.ts: 22,745, 2,123 and 983 on 2026-12-21).
    expect(Object.fromEntries(perFamily), 'views compared per family').toEqual({ boxes: expect.any(Number), flow: expect.any(Number), interaction: expect.any(Number) })
    expect(perFamily.get('boxes')).toBeGreaterThan(15_000)
    expect(perFamily.get('flow')).toBeGreaterThan(1_500)
    expect(perFamily.get('interaction')).toBeGreaterThan(700)
  }, 900_000)

  it('draws as the reference with what the reader hides and looks through, a lock, the engine\'s routes and the icons the reader has', async () => {
    const random = seeded(1166)
    let compared = 0
    let withIcons = 0
    let images = 0
    let credits = 0
    let routed = 0
    const said: string[] = []
    for await (const { file, line } of corpus()) {
      // A view in eight, and every one with icons: on its cards, of its frames' clouds, its workspace's own.
      const hasIcons = line.includes('"customIcons"') || line.includes('"icons":["') || line.includes('"icon":"')
      if (random() > 0.12 && !hasIcons) continue
      const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
      const found = workspace.views.find((one) => one.id === view)
      if (!found) continue
      const hidden = workspace.model.objects.map((object) => object.id).filter(() => random() < 0.15)
      const perspective: TagGroup | undefined = random() < 0.5 ? workspace.tags?.[Math.floor(random() * workspace.tags.length)] : undefined
      const notesHidden = random() < 0.3
      const locked = random() < 0.3
      const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
      const plain: SceneInput = { reader: { hidden: new Set(hidden), notesHidden, perspective }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(workspace), iconTitle: (name) => `Icon ${name}`, locked }
      const parts = viewPartsOf(workspace, view, plain)
      const routes = new Map<string, RouteGiven>()
      for (const { line: drawn } of parts.courses) {
        const [from, to] = [parts.boxes.get(drawn.from), parts.boxes.get(drawn.to)]
        const route = from && to ? routeOf(random, from, to) : undefined
        if (route) routes.set(drawn.id, route)
      }
      const frameRoutes = new Map<string, RouteGiven>()
      for (const frameLine of parts.frameLines) {
        const card = parts.boxes.get(frameLine.other)
        const route = parts.frame && card ? (frameLine.inwards ? routeOf(random, card, parts.frame) : routeOf(random, parts.frame, card)) : undefined
        if (route) frameRoutes.set(frameLine.key, route)
      }
      routed += routes.size + frameRoutes.size
      const scene = JSON.parse(JSON.stringify(sceneOfView(workspace, view, { ...plain, routes, frameRoutes })))
      // The icons the reader has pictures of: most of those on the cards, of the frames' clouds and
      // the workspace's own, and one nobody draws.
      const named = new Set<string>([
        ...(scene.cards as { icons: string[] }[]).flatMap((card) => card.icons),
        ...(scene.groups as { style?: { icon?: string } }[]).flatMap((group) => (group.style?.icon ? [group.style.icon] : [])),
        ...Object.keys(scene.customIcons ?? {}),
      ])
      const icons = [...named].filter(() => random() < 0.8)
      if (random() < 0.5) icons.push('nobody-draws-this')
      if (icons.length > 0) withIcons++
      const reference = JSON.parse(JSON.stringify(displayListOf(scene, { measure: CORPUS_MEASURE, icons: new Set(icons) })))
      images += JSON.stringify(reference).split('"type":"image"').length - 1
      credits += reference.credits.length
      const icon = Object.fromEntries(named.size > 0 ? [...named].map((name) => [name, `Icon ${name}`]) : [])
      const answer = core.displayListOf({
        workspace,
        view,
        input: { hidden, notesHidden, ...(perspective && { perspective }), labelMeasure: LABEL_MEASURE, routes: Object.fromEntries(routes), frameRoutes: Object.fromEntries(frameRoutes), iconTitles: icon, locked },
        measure: MEASURE,
        icons,
      })
      compared++
      const differs = firstDifference(answer, reference)
      if (differs && said.length < 5) said.push(`${file} ${view}: ${differs}`)
    }
    expect(said, `of ${compared} compared`).toEqual([])
    expect(compared).toBeGreaterThan(2_500)
    // Icons drawn, and credits written, often enough to say something.
    expect(withIcons).toBeGreaterThan(50)
    expect(images).toBeGreaterThan(100)
    expect(credits).toBeGreaterThan(3)
    expect(routed).toBeGreaterThan(1_000)
  }, 900_000)
})

describe('the plain lines of a card\'s Markdown (#116, slice 6a)', () => {
  /** Pieces of Markdown, plain and marked, that generated texts are made of. */
  const PIECES = [
    'word', 'Two words', 'émoji 😀', ' ', '  ', '\t', '\n', '\n', '\n\n', '  \n', '\\\n',
    '*', '**', '_', '__', '`', '``', '~~', '\\', '\\*', '[', ']', '(', ')', '[a](http://x.io)', '![pic](p.png)',
    '# ', '## ', '###### ', '- ', '* ', '+ ', '1. ', '2) ', '> ', '    ', '```', '```js\n', '---', '***', '___', '- - -', '-',
    '[ ] ', '[x] ', '[X] ', '- [ ] ', '- [x] ', '&amp;', '&lt;', '&#35;', '&#x1F600;', '&copy', '&nbsp;',
    'http://example.com/path', 'www.example.org', 'a@b.co', 'HTTP://Example.COM/Path', 'see https://x.io/a?b=c#d.', '3 < 4', '[ref]', '"q"', "'s'", '-->', '!', '#tag', '1.5', '0)', '\u00a0', '\u200b',
  ]
  /** Pieces the core answers "not ported" for (markdown.rs says why), now and then. */
  const UNREAD = ['~', '~~~\n', '===', '=', '|', '|---|', '<b>', '<http://x.y>', '<!-- c -->', 'a<b', '&#0;', 'xn--bcher-kva.de', 'http://a.b/%20c', '\r\n', '![a *b*](p.png)', '[ref]: /url', 'x~~y', 'http://x.io*a*', '`a\nb`']
  /** A text of a few blocks the generator writes whole: a task list, a fenced block, a quote. */
  const BLOCKS = [
    '- [ ] open\n- [x] done\n- [X] done too',
    '1. [ ] numbered\n2. not a task',
    '- [ ]\n- [ ]  two spaces\n-  [x] spaced\n- [ ] \n- [ ]\tafter a tab',
    '- # [ ] heading\n- > [ ] quoted\n- \\[ ] escaped\n- &#91; ] entity',
    '```\ncode line\n  indented\n```',
    '    indented code\n    more',
    '> quoted\n> - list in it\n>   continued',
    '* one\n\n* loose\n\n  para two',
    '# Heading #\nText under it\n***\nAfter the rule',
    'Setext?\n---\nnot a heading',
  ]

  it('says what markdown-it says, or that the core does not read it yet', () => {
    const random = seeded(4242)
    let compared = 0
    let unported = 0
    const said: string[] = []
    for (let i = 0; i < 60_000; i++) {
      const parts: string[] = []
      const length = 1 + Math.floor(random() * 24)
      for (let j = 0; j < length; j++) {
        const pool = random() < 0.1 ? BLOCKS : random() < 0.02 ? UNREAD : PIECES
        parts.push(pool[Math.floor(random() * pool.length)]!)
      }
      const text = parts.join(random() < 0.3 ? '' : random() < 0.5 ? ' ' : '\n')
      const answer = core.plainLines(text)
      if (!Array.isArray(answer)) {
        unported++
        continue
      }
      compared++
      const reference = plainLines(text)
      if (JSON.stringify(answer) !== JSON.stringify(reference) && said.length < 5) said.push(`${JSON.stringify(text)}: ${JSON.stringify(answer)} ≠ ${JSON.stringify(reference)}`)
    }
    expect(said, `of ${compared} compared, ${unported} not read`).toEqual([])
    expect(compared).toBeGreaterThan(15_000)
  })
})

describe('what the scene corpus has none of, made by hand (#116, slice 6a)', () => {
  const at = (x: number, y: number) => ({ x, y })
  /** A workspace of these boxes and lines, each box on the Overview where given, in rows otherwise. */
  const workspace = (objects: object[], connections: object[] = [], more: { view?: object; workspace?: object } = {}): Workspace =>
    ({
      model: { objects, connections },
      views: [
        {
          id: 'landscape',
          positions: Object.fromEntries(objects.map((o, i) => [(o as { id: string }).id, at(40 + (i % 4) * 320, 40 + Math.floor(i / 4) * 300)])),
          connections: connections.map((c) => (c as { id: string }).id),
          ...more.view,
        },
      ],
      ...more.workspace,
    }) as unknown as Workspace
  const box = (id: string, extra: object = {}) => ({ id, kind: 'box', name: id, ...extra })
  const sysml = (id: string, metaclass: string, extra: object = {}, more: object = {}) => box(id, { sysml: { metaclass, ...extra }, ...more })
  const uml = (id: string, metaclass: string, extra: object = {}, more: object = {}) => box(id, { uml: { metaclass, ...extra }, ...more })
  const line = (id: string, from: string, to: string, extra: object = {}) => ({ id, from, to, ...extra })

  /** Each case: why, its workspace, the reader's perspective and icons, and what its picture must show. */
  const CASES: { why: string; workspace: Workspace; view?: string; perspective?: string; icons?: string[]; shows: string[] }[] = [
    {
      why: 'a table: its keys, names and types, cut where long, the rows it has no room for left out',
      workspace: workspace([
        box('orders', {
          shape: 'table',
          columns: [
            { name: 'id', type: 'uuid', key: 'primary' },
            { name: 'customer_id', type: 'uuid', key: 'foreign' },
            { name: 'an_email_address_that_runs_on_and_on', type: 'varchar(255) not null default nothing', key: 'unique' },
            { name: 'note' },
            ...Array.from({ length: 30 }, (_, i) => ({ name: `c${i}`, type: 'int' })),
          ],
        }),
      ]),
      shows: ['"PK"', '"FK"', '"UQ"', '…'],
    },
    {
      why: 'a SysML case with its subject, objective and stakeholders, and an actor with its stick figure',
      workspace: workspace([
        sysml('drive', 'UseCaseUsage', { subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'get there', stakeholders: [{ name: 'driver', type: 'Person' }], concerns: [{ written: 'concern safety;' }], frames: ['comfort'] }),
        sysml('driver', 'ActorUsage', { type: 'Person' }),
      ], [], { view: { sizes: { drive: { width: 300, height: 400 } } } }),
      shows: ['"sysml-subject"', '"stick-figure"', '"objective"', '"stakeholders"', '"frames"', '"concerns"'],
    },
    {
      why: 'a SysML action with parameters as pins in, out and both, a state with its actions, a send and an accept in their outlines',
      workspace: workspace([
        sysml('Refuel', 'ActionDefinition', { parameters: [{ name: 'fuel', direction: 'in', type: 'Fuel' }, { name: 'level', direction: 'out', type: 'Real' }, { name: 'log', direction: 'inout' }, { name: 'plain' }] }),
        sysml('Running', 'StateUsage', { entry: 'start()', do: 'run()', exit: 'stop()', isAbstract: true }),
        sysml('send', 'SendActionUsage', { payload: 'Stop()', receiver: 'driver' }, { shape: 'tag' }),
        sysml('accept', 'AcceptActionUsage', { payload: 'Go', via: 'port' }, { shape: 'odd' }),
      ]),
      shows: ['"pin":"in"', '"pin":"out"', '"pin":"inout"', '"actions"', '«send»', '«accept»'],
    },
    {
      why: 'SysML control nodes by UML\'s signs, and the junction of an n-ary connection with its type and flows',
      workspace: workspace([
        sysml('start', 'StartNode'),
        sysml('done', 'DoneNode'),
        sysml('fork', 'ForkNode'),
        sysml('decide', 'DecisionNode'),
        sysml('hub', 'InterfaceUsage', { type: 'Hub', multiplicity: '2', flows: [{ kind: 'flow', name: 'fuel', type: 'FuelFlow', item: 'Fuel' }, { kind: 'message', item: 'Ping' }] }),
        sysml('connection', 'ConnectionUsage'),
      ]),
      shows: ['"sysml-node":"StartNode"', '"sysml-node":"InterfaceUsage"', '«interface» hub : Hub[2]'],
    },
    {
      why: 'a SysML connection carrying flows and messages, a small arrow each, and requirements with every compartment',
      workspace: workspace(
        [
          sysml('engine', 'PartUsage', { type: 'Engine' }),
          sysml('tank', 'PartUsage', { type: 'Tank', multiplicity: '1..2' }),
          sysml('Mass', 'RequirementDefinition', {
            doc: 'The mass shall stay under its limit.',
            subject: { name: 'v', type: 'Vehicle' },
            require: [{ name: 'limit', expression: 'mass < 2000' }, { written: 'require constraint {   mass   >  0 }' }],
            assume: [{ type: 'Rule', expression: 'true' }],
            stakeholders: [{ name: 'se', type: "'Systems Engineer'" }],
            concerns: [{ name: 'cost' }],
            expression: 'mass <= limit',
          }),
        ],
        [line('feed', 'tank', 'engine', { sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', name: 'level', direction: 'reverse' }] } })],
        { view: { sizes: { Mass: { width: 360, height: 520 } } } },
      ),
      shows: ['"sysml-flow"', '"require constraints"', '"assume constraints"', '"doc"', '"expression"'],
    },
    {
      why: 'a node of an interaction overview that is an inline interaction: its name beside "sd"',
      workspace: workspace([uml('Checkout', 'Interaction'), uml('Pay', 'InteractionUse')]),
      shows: ['"interaction-node":"Interaction"', '"sd"', '"ref"'],
    },
    {
      why: 'a perspective: a badge on each tagged card, cut where long, the others faded, its entries in the key, and what the entries mean',
      workspace: workspace(
        [box('Tagged', { tags: ['t1'] }), box('Long', { tags: ['t2'] }), box('Untagged'), box('Note', { shape: 'stickyNote' })],
        [],
        {
          workspace: {
            tags: [{ id: 'g1', name: 'Status!', tags: [{ id: 't1', name: 'Done (v2)' }, { id: 't2', name: 'A tag with a name far too long for its badge' }] }],
            key: { meanings: { 'kind:box': 'A box: anything at all, drawn with a name and nothing else, which this meaning goes on about long enough to wrap over several lines and be cut at the last one it may have, as the key allows six of them and no more than that, which is a lot of words.', 'untagged:status': 'Not yet looked at' } },
          },
        },
      ),
      perspective: 'g1',
      shows: ['"perspective"', '"faded"', '"key-sign":"untagged:status"', '"key-sign":"perspective:status"', '"key-sign":"tag:status:done-v2"', '"key-meaning"', 'Perspective: Status! - Done (v2)'],
    },
    {
      why: 'Markdown in a card\'s text: headings, tasks, code, marks, links, as plain lines; a code element\'s rules as lines',
      workspace: workspace([
        box('Notes', { description: '# Title\n- [ ] open task\n- [x] done task\n\n```\nfn main() {}\n```\n**bold** and _em_ and `code` and [a link](https://example.com)\n\n> quoted' }),
        uml('Order', 'Class', { attributes: [{ name: 'id', type: 'UUID', visibility: 'private', isStatic: true }], operations: [{ name: 'place', parameters: [{ name: 'items', type: 'Item', multiplicity: '*', direction: 'in' }], returnType: 'Order', isAbstract: true, isQuery: true }] }, { description: 'An *order*:\n1. placed\n2. paid' }),
        box('Repo', { kind: 'code', technology: 'Go struct', description: 'ID string\nName string\n---\nSave() error\n***\nLoad(id string) (*Repo, error)\n- - -\n' + Array.from({ length: 20 }, (_, i) => `Field${i} int`).join('\n') }),
      ], [], { view: { sizes: { Notes: { width: 420, height: 320 }, Order: { width: 300, height: 260 } } } }),
      shows: ['☐ open task', '☑ done task', 'fn main() {}', 'bold and em and code and a link', '"…"', 'quoted', '"x1"'],
    },
    {
      why: 'a state machine: every pseudostate by its sign, a final state, states and transitions, each in the key',
      workspace: workspace(
        [
          ...['initial', 'fork', 'join', 'shallowHistory', 'deepHistory', 'entryPoint', 'exitPoint', 'terminate', 'choice'].map((kind) => uml(kind, 'Pseudostate', { kind })),
          uml('end', 'FinalState'),
          uml('Idle', 'State'),
          uml('Busy', 'State'),
        ],
        [line('t1', 'Idle', 'Busy', { uml: { metaclass: 'Transition', trigger: 'go', guard: 'ready', effect: 'start()' }, label: 'go [ready] / start()' })],
      ),
      shows: ['"key-sign":"uml:pseudostate:deephistory"', '"key-sign":"uml:pseudostate:terminate"', '"key-sign":"uml:pseudostate:final"', '"key-sign":"uml:transition"'],
    },
    {
      why: 'lines in every colour and style, cards in every fill, frames in a colour of their own, plain and a cloud\'s',
      workspace: workspace(
        [...['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'grey'].map((fill) => box(`f-${fill}`, { fill })), box('hub')],
        [
          ...['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'].map((colour) => line(`l-${colour}`, 'hub', `f-${colour}`, { colour })),
          line('dashed', 'f-grey', 'hub', { line: 'dashed' }),
          line('dotted', 'f-red', 'f-orange', { line: 'dotted', colour: 'blue' }),
        ],
        {
          view: {
            groups: [
              { id: 'g1', name: 'Plain in red', members: ['f-red', 'f-orange'], colour: 'red', opacity: 60 },
              { id: 'g2', name: 'A VPC', members: ['f-yellow'], style: 'awsVpc', colour: 'green' },
              { id: 'g3', name: 'A region', members: ['f-green'], style: 'awsRegion', type: 'Region: eu-central-1' },
            ],
          },
        },
      ),
      shows: ['"key-sign":"line-colour:purple"', '"key-sign":"fill:grey"', 'frame-colour:', '"key-sign":"line:dashed"'],
    },
    {
      why: 'a use case diagram, a component\'s required interfaces and delegation, an abstract class, tagged values and a profile',
      workspace: workspace(
        [
          box('Clerk', { kind: 'person', uml: { metaclass: 'Actor' } }),
          uml('Sell', 'UseCase', {}, { shape: 'circle' }),
          uml('Pay', 'UseCase', {}, { shape: 'circle' }),
          uml('Shop', 'Component', { provided: ['IOrders', 'IStock'], required: ['IPayments'], stereotypes: ['service'], taggedValues: { service: { port: 8080, secure: true } } }),
          uml('Base', 'Class', { isAbstract: true, stereotypes: ['entity', 'audited'], taggedValues: { entity: { table: 'orders' }, audited: { since: '2024' } } }),
        ],
        [line('i', 'Sell', 'Pay', { uml: { metaclass: 'Include' } }), line('e', 'Pay', 'Sell', { uml: { metaclass: 'Extend' } }), line('a', 'Clerk', 'Sell', { uml: { metaclass: 'Association', source: { multiplicity: '1', role: 'clerk' }, target: { multiplicity: '0..*', aggregation: 'shared' } } })],
      ),
      shows: ['"key-sign":"uml:include"', '"key-sign":"uml:use-case"', '"uml-required":"IPayments"', '"tagged-values"'],
    },
    {
      why: 'icons on cards, an icon node with its icon and one without, a cloud\'s frame with its icon, and custom icons with their credits',
      workspace: workspace(
        [box('Lambda', { icons: ['aws-aws-lambda'] }), box('Node', { shape: 'icon', icons: ['aws-amazon-rds'] }), box('Bare', { shape: 'icon' }), box('Mine', { icons: ['acme:billing'] }), box('Code', { kind: 'code', technology: 'Go struct', icons: ['go'] })],
        [],
        {
          view: { groups: [{ id: 'g1', name: 'Cloud', members: ['Lambda'], style: 'awsCloud' }] },
          workspace: { iconSets: [{ prefix: 'acme', name: 'Acme symbols', licence: 'CC BY 4.0', author: 'Acme Inc.', icons: { billing: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>' } }] },
        },
      ),
      icons: ['aws-aws-lambda', 'aws-amazon-rds', 'acme:billing', 'go', 'aws-cloud'],
      shows: ['"type":"image"', '"dash":"6 4"', 'acme:billing: '],
    },
  ]

  CASES.push({
    why: 'names, texts and a label of clusters of many UTF-16 units, broken and cut between clusters, never inside one (slice 6b)',
    workspace: workspace(
      [
        box('families', { name: `Family ${'\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}'.repeat(14)}`, description: `${'\u{1f44d}\u{1f3fd}'.repeat(30)} ${'e\u{301}'.repeat(60)}`, technology: 'x'.repeat(30) + '\u{1f1e9}\u{1f1ea}'.repeat(6) }),
        box('flags', { name: `Flags ${'\u{1f1e9}\u{1f1ea}\u{1f1eb}\u{1f1f7}'.repeat(12)}` }),
        box('marks', { name: 'a\u{301}'.repeat(40) }),
      ],
      [line('l', 'families', 'flags', { label: `Sends ${'\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}'.repeat(3)}` })],
    ),
    shows: ['\u{1f467}…', '\u{1f1e9}\u{1f1ea}…', '\u{1f3fd}…', 'a\u{301}…', '\u{1f1e9}\u{1f1ea}\u{1f1eb}\u{1f1f7}\u{1f1e9}\u{1f1ea}'],
  })

  const play = (events: WorkspaceEvent[], ws: Workspace) => events.reduce(applyEvent, ws)

  /** SysML's sequence view (as scene.spec.ts makes it): event occurrences of its messages, and those its boxes declare, nested boxes' too. */
  function sysmlEvents(): { workspace: Workspace; view: string } {
    const part = (name: string, view = ROOT_VIEW_ID): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'box', name, details: { sysml: { metaclass: 'PartUsage' } } }) as WorkspaceEvent
    let ws = play([part('Driver'), part('Car')], emptyWorkspace())
    const [driver, car] = ws.model.objects.map((o) => o.id)
    ws = play([part('engine start', `inside-${car}`)], ws)
    const engine = ws.model.objects.find((o) => o.name === 'engine start')!
    ws = play([part('part', `inside-${engine.id}`)], ws)
    const inner = ws.model.objects.find((o) => o.name === 'part')!
    ws = play([{ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Start', lifelines: [driver!, car!], notation: 'sysmlSequence' }], ws)
    const view = ws.views.at(-1)!.id
    ws = play(
      [
        { type: 'messageAdded', view, kind: 'sync', from: driver!, to: car!, text: 'start of StartCmd' },
        { type: 'messageAdded', view, kind: 'async', from: car!, to: car!, text: 'warm' },
        { type: 'messageAdded', view, kind: 'reply', from: car!, to: driver!, text: 'started' },
      ],
      openView(ws, view),
    )
    const events = [{ fromEvent: 'pressed', toEvent: 'ignited' }, { toEvent: 'done' }, { fromEvent: 'started' }]
    const id = ws.views.find((v) => v.id === view)!.interaction!
    ws = { ...ws, interactions: { ...ws.interactions, [id]: { ...ws.interactions![id]!, fragments: ws.interactions![id]!.fragments.map((f, i) => ({ ...f, sysml: events[i] })) } as Interaction } }
    const declared: Record<string, string[]> = {
      [driver!]: ['event occurrence waiting;'],
      [car!]: ['event occurrence started;', "then event occurrence 'stopped engine' : Stop { }", 'event occurrence ignited;'],
      [engine.id]: ['event occurrence sparked;'],
      [inner.id]: ['event occurrence turned;'],
    }
    ws = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (declared[o.id] ? { ...o, sysml: { ...o.sysml!, unmapped: declared[o.id] } } : o)) } }
    return { workspace: ws, view }
  }

  /** An interaction overview's inline interaction: a line per message of the interaction it draws, more of them than it has room for, one too long. */
  function inlineInteraction(): Workspace {
    const systems = ['Shop', 'Customer'].map((name): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name }))
    let ws = play([...systems, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Refund', lifelines: ['Shop', 'Customer'] }], emptyWorkspace())
    const view = ws.views.at(-1)!.id
    const [shop, customer] = ws.model.objects.map((o) => o.id)
    ws = play(
      [
        { type: 'messageAdded', view, kind: 'sync', from: shop!, to: customer!, text: 'refund()' },
        { type: 'messageAdded', view, kind: 'reply', from: customer!, to: shop!, text: `thanks, and a reply that runs on ${'and on '.repeat(12)}` },
        ...Array.from({ length: 9 }, (_, i): WorkspaceEvent => ({ type: 'messageAdded', view, kind: 'async', from: shop!, to: customer!, text: `note${i}()` })),
      ],
      openView(ws, view),
    )
    const interaction = ws.views.find((v) => v.id === view)!.interaction!
    expect(interactionMessages(ws.interactions![interaction]!)).toHaveLength(11)
    const node = { id: 'refund-inline', kind: 'box', name: 'Refund inline, a name too long for its frame', uml: { metaclass: 'Interaction', interaction } }
    return {
      ...ws,
      model: { ...ws.model, objects: [...ws.model.objects, node] },
      views: ws.views.map((v) => (v.id === ROOT_VIEW_ID ? { ...v, positions: { ...v.positions, [node.id]: at(40, 400) }, sizes: { ...v.sizes, [node.id]: { width: 260, height: 150 } } } : v)),
    } as Workspace
  }

  const events = sysmlEvents()
  CASES.push(
    {
      why: "SysML's sequence view: the event occurrences of its messages and those its boxes declare, nested boxes' too, on their lifelines",
      workspace: events.workspace,
      view: events.view,
      shows: ['"event-occurrence":"pressed"', '"event-occurrence":"waiting"', `"event-occurrence":"'engine start'.'part'.turned"`],
    },
    {
      why: 'an inline interaction of an interaction overview: its name beside "sd", a line per message as far as there is room, a long one cut',
      workspace: inlineInteraction(),
      shows: ['"inline-message"', 'Shop → Customer: refund()', '"sd"', 'note3()', '…"'],
    },
  )

  it.each(CASES)('$why', ({ workspace: ws, view = 'landscape', perspective, icons = [], shows }) => {
    const group = perspective ? ws.tags?.find((one) => one.id === perspective) : undefined
    const opened = openView(ws, view)
    const plain: SceneInput = { reader: { hidden: new Set(), notesHidden: false, perspective: group }, labelSize: (text) => ({ width: 7 * text.length, height: 16 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle: (name) => `Icon ${name}`, locked: false }
    const scene = JSON.parse(JSON.stringify(sceneOfView(opened, view, plain)))
    const reference = JSON.parse(JSON.stringify(displayListOf(scene, { measure: CORPUS_MEASURE, icons: new Set(icons) })))
    const said = JSON.stringify(reference)
    // First: the reference shows what the case is for.
    for (const sign of shows) expect(said, `the reference shows ${sign}`).toContain(sign)
    const iconTitles = Object.fromEntries(((scene.key.icons ?? []) as { name: string }[]).map(({ name }) => [name, `Icon ${name}`]))
    const answer = core.displayListOf({
      workspace: ws,
      view,
      input: { ...(group && { perspective: group }), labelMeasure: LABEL_MEASURE, iconTitles },
      measure: MEASURE,
      icons,
    })
    expect(firstDifference(answer, reference)).toBeUndefined()
    // And measured by the core (slice 6b), as the reference is with the core's widths.
    core.text.forget()
    const client = clientCounting(measured).measure
    const measure = referenceMeasure(core, measured, client)
    const theirScene = JSON.parse(JSON.stringify(sceneOfView(opened, view, referenceInput(opened, measure, { reader: plain.reader, iconTitle: plain.iconTitle }))))
    const theirs = JSON.parse(JSON.stringify(displayListOf(theirScene, { measure, icons: new Set(icons) })))
    core.text.forget()
    const mine = core.displayListOf({ workspace: ws, view, input: { ...(group && { perspective: group }), iconTitles }, measure: 'core', icons }, client)
    expect(firstDifference(mine, theirs), 'measured by the core').toBeUndefined()
  })
})
