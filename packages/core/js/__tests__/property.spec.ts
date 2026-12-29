// The core against the reference on random logs: the corpus only holds what the model's tests
// happen to do, so here fast-check plays seeded logs of the ported events, with awkward text
// (blanks, odd spaces, astral characters, long text), on workspaces taken from the corpus. After
// every step both must hold the same workspace and say alike whether the step changed anything.
// A new ported family adds its events to `eventOf` below.
import { applyEvent, diagramOfView, landscapeOf, parseWorkspace, sanitiseSvg, viewToDiagram } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { largeWorkspace } from '../../../model/src/diagram/testing/largeWorkspace'
import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { among, drawnFor, fewOf, noted, numberOf, picker } from './byName'
import { corpusCases, namesAlone } from './corpus'
import { expectEveryViewToSaySo } from './everyView'
import { below } from './sideBySide'

// Each change made here is made once more with every view gone over (everyView.ts).
vi.mock('../../../model/src/diagram/workspace', async (original) => (await import('./everyView')).everyViewGoneOver(await original()))
afterAll(() => expectEveryViewToSaySo({ changes: 5900, moved: 3000 }))

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

/** One of a list that comes from the corpus, by its name (byName.ts): `fc.constantFrom` takes another for each once the list has one more. */
function fromAll<T>(all: readonly T[]): fc.Arbitrary<T> {
  const chosen = picker(all)
  return fc.noBias(fc.nat({ max: 2 ** 30 - 1 })).map((number) => chosen(() => number / 2 ** 30))
}

/** The seed of the samples made for a workspace, or for a view of it. */
const seedOf = (what: string, ws: Workspace, view = '') => numberOf(`${what} ${view} ${JSON.stringify(ws)}`) | 0

/** The workspaces of the corpus, each once and in its order, read once for the whole file: all of them, and without those of names alone. */
const [EVERY, CORPUS] = (() => {
  const [every, corpus] = [new Map<string, Workspace>(), new Map<string, Workspace>()]
  for (const { file, line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    const text = JSON.stringify(workspace)
    if (!every.has(text)) every.set(text, workspace)
    if (!namesAlone(file) && !corpus.has(text)) corpus.set(text, every.get(text)!)
  }
  return [[...every.values()], [...corpus.values()]]
})()

// Some workspaces of the corpus to start from: the empty one and those with the most objects,
// tags and decisions, so ids that exist come up as often as ids that do not.
const starts: Workspace[] = (() => {
  const richness = (ws: Workspace) => ws.model.objects.length + 5 * (ws.tags ?? []).flatMap((g) => g.tags).length + 5 * (ws.decisions?.length ?? 0) + (ws.iconSets?.length ?? 0)
  return [...CORPUS].sort((a, b) => richness(b) - richness(a)).slice(0, 40)
})()

/** The most boxes of a start among the others; one of more is large (`largeStarts`). */
const LARGE = 300

/** The notations of the drawings of an interaction (J107, J112, J115), which the gate lets through. */
/** Whether the core's box family takes a workspace: no SysML view, nor an interconnection or SysML sequence view (`plain` in events.rs). */
const plain = (ws: Workspace) =>
  ws.model.connections.every((c) => !c.messages && !c.constraints) &&
  ws.views.every((v) => !v.notation || v.notation === 'c4' || v.notation.startsWith('uml') || v.notation.startsWith('sysml'))

/** How much of SysML a workspace holds: boxes and lines with SysML data, typed parts and ports the most. */
const sysmlish = (ws: Workspace) =>
  ws.model.objects.reduce((n, o) => n + (o.sysml ? 1 : 0) + (o.sysml?.metaclass === 'PortUsage' ? 3 : 0) + (o.sysml?.type !== undefined ? 3 : 0) + (o.sysml?.inherited !== undefined ? 3 : 0), 0) +
  ws.model.connections.filter((c) => c.sysml).length

/** How much of UML a workspace holds: boxes and lines with UML data, ports (J109) the most, constraints (#42). */
const umlish = (ws: Workspace) =>
  ws.model.objects.reduce((n, o) => n + (o.uml ? 1 : 0) + (o.uml?.metaclass === 'Port' ? 4 : 0) + (o.uml?.metaclass === 'Constraint' ? 3 : 0), 0) +
  ws.model.connections.filter((c) => c.uml).length

/** How much of interactions a workspace holds: lifelines, fragments, what a timing diagram adds, views of them. */
const interacting = (ws: Workspace) =>
  Object.values(ws.interactions ?? {}).reduce(
    (n, i) => n + i.lifelines.length + JSON.stringify(i.fragments).length / 100 + 3 * (i.stateChanges?.length ?? 0) + 3 * (i.timeConstraints?.length ?? 0),
    0,
  ) + 2 * ws.views.filter((v) => v.interaction !== undefined).length

/** How many frames a workspace's views have. */
const frames = (ws: Workspace) => ws.views.reduce((n, v) => n + (v.groups?.length ?? 0), 0)

// The plain workspaces of the corpus with the most cards, notes, views and flows, for the boxes.
const plainStarts: Workspace[] = (() => {
  const richness = (ws: Workspace) =>
    ws.model.objects.length +
    ws.model.connections.length +
    3 * ws.views.length +
    5 * ws.model.objects.filter((o) => o.shape === 'stickyNote').length +
    5 * ws.views.filter((v) => v.flow || v.attached || v.leftOff).length
  // The richest, and every one with a note stuck on a card: those few would not be among them.
  // Those of over 300 boxes start logs of their own (`largeStarts`): they are the richest, and would
  // take the places of others here.
  const all = CORPUS.filter((ws) => plain(ws) && ws.model.objects.length <= LARGE)
  const stuck = all.filter((ws) => ws.views.some((v) => Object.keys(v.attached ?? {}).length > 0))
  // And those with a flow that has steps, which are few.
  const flowing = all.filter((ws) => ws.views.some((v) => (v.flow?.steps.length ?? 0) > 0))
  // And those with frames, the more frames the better.
  const framed = all.filter((ws) => ws.views.some((v) => (v.groups?.length ?? 0) > 0)).sort((a, b) => frames(b) - frames(a))
  // And those with boxes opened, the more views inside boxes, deployments, neighbours around a
  // frame, System Context views and boundaries the better.
  const opened = (ws: Workspace) =>
    ws.views.reduce((n, v) => n + (v.scope !== undefined ? 2 : 0) + (v.deployed?.length ?? 0) + (v.around?.length ?? 0) + (v.context !== undefined ? 3 : 0) + (v.enclosing !== undefined ? 3 : 0), 0)
  const inside = all.filter((ws) => opened(ws) > 0).sort((a, b) => opened(b) - opened(a))
  const deploying = all.filter((ws) => ws.views.some((v) => v.deployed?.length))
  // And those with interactions (J107, J112, J115): what the keeper after every change keeps.
  const sequenced = all.filter((ws) => interacting(ws) > 0).sort((a, b) => interacting(b) - interacting(a))
  // And those with UML (J105 to J116): ports kept on their boxes after every change the most.
  const modelled = all.filter((ws) => umlish(ws) > 0).sort((a, b) => umlish(b) - umlish(a))
  // And those with an interaction overview's nodes (J116), each opening onto an interaction.
  const overviews = all.filter((ws) => ws.model.objects.some((o) => o.uml?.metaclass === 'InteractionUse' || o.uml?.metaclass === 'Interaction'))
  // And those with SysML (SysML 1/10 to 6/10, J152): parts typed by defs, ports, pins.
  const systems = all.filter((ws) => sysmlish(ws) > 0).sort((a, b) => sysmlish(b) - sysmlish(a))
  const richest = all.sort((a, b) => richness(b) - richness(a))
  const emptyStart = all.find((ws) => ws.model.objects.length === 0 && ws.views.length === 1) ?? richest.at(-1)!
  return [
    ...richest.slice(0, 30),
    ...stuck.slice(0, 30),
    ...flowing.slice(0, 30),
    ...framed.slice(0, 30),
    ...richest.flatMap(framedBy).slice(0, 30),
    ...inside.slice(0, 40),
    ...deploying.slice(0, 20),
    ...[emptyStart, ...richest.slice(0, 9)].flatMap(shopIn),
    ...sequenced.slice(0, 30),
    ...modelled.slice(0, 40),
    ...overviews.slice(0, 15),
    ...systems.slice(0, 40),
    ...[emptyStart, ...richest.slice(0, 4)].flatMap(partsIn),
    ...[emptyStart, ...richest.slice(0, 4)].flatMap(shopIn).flatMap(sequencedIn),
  ]
})()

/**
 * Workspaces of over 300 boxes. The corpus has many, nearly all of them one view that grew box by
 * box: a few of those by their names, and all that have frames, up to four. The rest the model makes
 * on them as it does on the small ones (frames, an opened shop, SysML, an interaction), and one of
 * systems in rows with a view inside each of their boxes that has parts.
 */
const largeStarts: { kind: string; start: Workspace }[] = (() => {
  const large = CORPUS.filter((ws) => plain(ws) && ws.model.objects.length > LARGE)
  const framed = fewOf(large.filter((ws) => frames(ws) > 0), 4)
  const grown = fewOf(large.filter((ws) => frames(ws) === 0), 3)
  const systems = largeWorkspace(20)
  const [first] = grown
  const [shop] = first ? shopIn(first) : []
  const kinds: Record<string, Workspace[]> = {
    grown,
    framed,
    'framed by hand': [...grown.slice(0, 1), systems].flatMap(framedBy),
    systems: [systems],
    'an opened shop': [shop, ...shopIn(systems)].filter((ws) => ws !== undefined),
    SysML: [first, systems].filter((ws) => ws !== undefined).flatMap(partsIn),
    'an interaction': shop ? sequencedIn(shop) : [],
  }
  return Object.entries(kinds).flatMap(([kind, all]) => all.map((start) => ({ kind, start })))
})()

/** The examples of the catalogue (J90). */
const EXAMPLE_IDS = ['bookshop', 'aws-three-tier', 'aws-serverless', 'aws-data-lake', 'gcp-cloud-run', 'gcp-gke', 'gcp-analytics']

/** The empty workspace: what a log empties to load or bring another into it. */
const EMPTY = { model: { objects: [], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] } as Workspace

/** A picture as an icon set keeps it: cleaned. */
const SVG = (sanitiseSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16"/></svg>') as { svg: string }).svg

/**
 * Ways a saved workspace can be wrong, each refused by `validateWorkspace` (or not read by the
 * core: a key it does not know), or of an earlier version. Not a box inside itself: the
 * reference walks such a chain without end before it checks.
 */
const BREAKS: ((w: any) => void)[] = [
  (w) => w.model.objects.push({ id: '1x', kind: 'box', name: 'x' }),
  (w) => w.model.objects.push({ ...w.model.objects[0] }),
  (w) => (w.model.objects[0].kind = 'bogus'),
  (w) => (w.model.objects[0].parent = 'nowhere'),
  (w) => w.model.objects.push({ id: 'Px', kind: 'person', name: 'P', technology: 'Go' }),
  (w) => w.model.objects.push({ id: 'Bx', kind: 'box', name: 'B', instances: '3' }),
  (w) => w.model.objects.push({ id: 'Nx', kind: 'deploymentNode', name: 'N', instances: ' 3' }),
  (w) => (w.model.objects[0].icons = ['Bad']),
  (w) => (w.model.objects[0].icons = []),
  (w) => (w.model.objects[0].icons = ['postgresql', 'postgresql']),
  (w) => w.model.objects.push({ id: 'Cx', kind: 'container', name: 'C', external: true }),
  (w) => (w.model.objects[0].shape = 'bogus'),
  (w) => w.model.objects.push({ id: 'Px', kind: 'person', name: 'P', shape: 'cylinder' }),
  (w) => (w.model.objects[0].fill = 'bogus'),
  (w) => (w.model.objects[0].drawnText = false),
  (w) => (w.model.objects[0].columns = [{ name: 'id' }]),
  (w) => Object.assign(w.model.objects.find((o: any) => o.kind === 'container'), { shape: 'table', columns: [{ name: 'id', key: 'bogus' }] }),
  (w) => (w.model.objects[0].sources = []),
  (w) => (w.model.objects[0].sources = [{ workspace: 'w', workspaceName: 'W', id: '' }]),
  (w) => (w.model.objects[0].tags = ['nope']),
  (w) => w.model.connections.push({ id: 'cz', from: w.model.objects[0].id, to: 'nowhere' }),
  (w) => (w.model.connections[0].colour = 'bogus'),
  (w) => (w.model.connections[0].line = 'solid'),
  (w) => w.model.connections.push({ ...w.model.connections[0] }),
  (w) => (w.views = []),
  (w) => w.views.push({ ...w.views.find((v: any) => v.name && v.context === undefined) }),
  (w) => (w.views.find((v: any) => v.name).scope = 'nowhere'),
  (w) => (w.views[0].scope = w.model.objects.find((o: any) => !w.views.some((v: any) => v.scope === o.id)).id),
  (w) => (w.views[0].id = 'start'),
  (w) => w.views.push({ ...w.views.find((v: any) => v.scope !== undefined && v.name === undefined), id: 'view-97' }),
  (w) => w.views.push(...['view-95', 'view-96'].map((id) => ({ id, name: 'Context', positions: {}, connections: [], context: w.model.objects[0].id }))),
  (w) => {
    const v = w.views[0]
    v.connections.push(w.model.connections.find((c: any) => !(c.from in v.positions && c.to in v.positions)).id)
  },
  (w) => (w.views[0].name = 'Named'),
  (w) => (w.views.find((v: any) => v.name).name = ' '),
  (w) => (w.views[0].notation = 'bogus'),
  (w) => (w.views[0].positions.ghost = { x: 0, y: 0 }),
  (w) => (w.views[0].sizes = { [Object.keys(w.views[0].positions)[0]!]: { width: 0, height: 10 } }),
  (w) => (w.views[0].sizes = { ghost: { width: 10, height: 10 } }),
  (w) => (w.views[0].groups = []),
  (w) => (w.views[0].groups = [{ id: 'g1', name: 'G', members: Object.keys(w.views[0].positions).slice(0, 1), opacity: 50.5 }]),
  (w) => (w.views[0].groups = [{ id: 'g1', name: 'G', members: Object.keys(w.views[0].positions).slice(0, 1), style: 'bogus' }]),
  (w) => (w.views[0].groups = [{ id: 'g1', name: 'G', members: [] }]),
  (w) => (w.views[0].groups = [{ id: 'g1', name: 'G', parent: 'g1', members: Object.keys(w.views[0].positions).slice(0, 1) }]),
  (w) => (w.views[0].attached = {}),
  (w) => w.views[0].connections.push('ghost'),
  (w) => (w.views[0].leftOff = Object.keys(w.views[0].positions).slice(0, 1)),
  (w) => (w.views[0].around = Object.keys(w.views[0].positions).slice(0, 1)),
  (w) => (w.views[0].deployed = Object.keys(w.views[0].positions).slice(0, 1)),
  (w) => (w.views.find((v: any) => v.name).context = 'nowhere'),
  (w) => (w.views.find((v: any) => v.flow).flow.style = 'bogus'),
  (w) => (w.views.find((v: any) => v.flow).connections = [w.model.connections[0].id]),
  (w) => (w.key = { meanings: { person: ' ' } }),
  (w) => (w.key = { meanings: { person: 'x'.repeat(301) } }),
  (w) => (w.tags = []),
  (w) => (w.tags = [{ id: 'g1', name: 'A', tags: [{ id: 't1', name: 'x' }, { id: 't2', name: ' X ' }] }]),
  (w) => (w.decisions = [{ number: 1, title: 'T', status: 'accepted', date: '2026-13-01' }]),
  (w) => (w.decisions = [{ number: 2, title: 'T', status: 'superseded', date: '2026-12-01', supersededBy: 2 }]),
  (w) => (w.lastDecision = 0.5),
  (w) => (w.iconSets = [{ prefix: 'acme', name: 'Acme', licence: 'MIT', icons: { Bad: '<svg/>' } }]),
  (w) => (w.iconSets = [{ prefix: 'acme', name: 'Acme', licence: 'MIT', icons: { Bad: SVG } }]),
  (w) => (w.iconSets = [{ prefix: 'acme', name: 'Acme', licence: 'MIT', icons: { billing: SVG } }]),
  (w) => (w.iconSets = [{ prefix: 'acme', name: 'Acme', licence: 'MIT', icons: { billing: SVG } }, { prefix: 'acme', name: 'Other', licence: 'MIT', icons: {} }]),
  (w) => (w.model.more = 1),
  (w) => (w.views[0].level = 'context'),
  (w) => (w.model.objects[0].technology = null),
]

/** The figures of a drawing (J181), each of the form it keeps: a path, an ellipse, a text, an image. */
const GOOD_FIGURES: unknown[] = [
  { type: 'path', d: 'M0 0 L10 10 C 1,2 3,4 5e1,6 Z', stroke: '#333', strokeWidth: 2, dash: 'dashed' },
  { type: 'ellipse', cx: 20, cy: 20, rx: 10, ry: 5, fill: 'red', opacity: 0.5, stroke: 'currentColor' },
  { type: 'text', x: 2, y: 3, text: 'Hi\nthere', size: 12, align: 'center', colour: '#ffffff80', width: 50 },
  { type: 'image', x: 0, y: 0, width: 10, height: 10, href: 'data:image/png;base64,iVBORw0KGgo=', opacity: 1 },
]
/** A drawing made not of that form, in one place each. */
const ODD_FIGURES: ((svg: { parts: unknown[] }) => unknown)[] = [
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'path', d: 'M0 0 url(x)' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'ellipse', cx: 1, cy: 1, rx: 1, ry: 1, stroke: 'red;x' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'http://example.org/a.png' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'data:image/png;base64,AAA===' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'ellipse', cx: 1, cy: 1, rx: 1, ry: 1, opacity: 2 }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'text', x: 1, y: 1, text: 'x', size: 0 }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'text', x: 1, y: 1, text: 'x', size: 9, align: 'top' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'text', x: 1, y: 1, text: 'x', size: 9, colour: '#12345' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'path', d: 'M0 0', dash: 'wavy' }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'path', d: 'M0 0', strokeWidth: -1 }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'rect', x: 0 }] }),
  (svg) => ({ ...svg, parts: [...svg.parts, { type: 'ellipse', cx: 1, cy: 'a', rx: 1, ry: 1 }] }),
  (svg) => ({ ...svg, width: -1 }),
  (svg) => ({ ...svg, parts: 'none' }),
  () => 'a drawing',
]

/** Values a load may carry where UML, SysML or an interaction says something: some of the right form, most not. */
const ODD_VALUES: unknown[] = [undefined, null, '', ' ', 'x', 'a\nb', 'a\rb', ' two words ', 'x.y-z_1', 'a b!', 'value', 'in', 'flow', 'ref', 'sync', 'public', 'ViewUsage', 'PartUsage', true, false, 0, -1, 2, 1.5, [], ['x'], [''], [3], [0, 2], {}, { name: 'x' }, { name: '' }, { name: 'x', written: ' ' }, { source: 's', path: [0] }]
/** Keys a part of that data may have, on what it may not, or with what it may not hold. */
const DATA_KEYS = [
  'metaclass', 'kind', 'classifier', 'slots', 'applied', 'type', 'multiplicity', 'provided', 'required', 'interaction', 'specification', 'connection', 'visibility', 'isAbstract',
  'taggedValues', 'stereotypes', 'attributes', 'operations', 'literals', 'parameters', 'direction', 'returnType', 'isStatic', 'isQuery', 'defaultValue', 'extensionPoint',
  'trigger', 'guard', 'effect', 'interrupting', 'association', 'source', 'target', 'navigable', 'aggregation', 'role',
  'isReadOnly', 'isDerived', 'shortName', 'isConjugated', 'doc', 'ports', 'origin', 'unmapped', 'inherited', 'flows', 'isParameter', 'isParallel', 'entry', 'do', 'exit', 'payload', 'via', 'receiver',
  'performs', 'subject', 'require', 'assume', 'expression', 'stakeholders', 'concerns', 'frames', 'objective', 'sourceChain', 'targetChain', 'item', 'sourceEnd', 'targetEnd',
  'render', 'within', 'moved', 'filters', 'viewpoints', 'aliases', 'undecided', 'text', 'view', 'layout', 'context', 'files', 'id',
  'lifelines', 'fragments', 'object', 'timeline', 'from', 'to', 'operation', 'at', 'sysml', 'gate', 'operator', 'operands', 'covers', 'stateChanges', 'timeConstraints', 'state', 'lifeline',
]

/**
 * Loads of UML, SysML and interactions (slice 6 of #108): the starts that hold them, a SysML text
 * among them, each with one spot of that data given another value or a key it may not have. A
 * seeded pick, the same on every run: the core must find each well formed or not as the
 * reference does.
 */
const DATA_BROKEN: unknown[] = (() => {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
  const holding = plainStarts.filter((ws) => umlish(ws) + sysmlish(ws) + interacting(ws) > 0 || ws.views.some((v) => v.sysml)).slice(0, 40)
  const texts = holding.slice(0, 4).map((ws) => ({
    ...structuredClone(ws),
    sysmlSources: [
      { id: 's1', text: 'part def A;\npart def B;', view: 'landscape', layout: '{}', context: ['x'], files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 12 }], unmapped: ['comment'] },
      { id: 's2', text: '' },
    ],
  }))
  const bases = [...holding, ...texts]
  /** Each spot of the data a workspace holds, by what holds it and its key there. */
  const spots = (w: any): { holder: any; key: string | number }[] => {
    const found: { holder: any; key: string | number }[] = []
    const walk = (holder: any, key: string | number) => {
      found.push({ holder, key })
      const value = holder[key]
      if (Array.isArray(value)) value.forEach((_, i) => walk(value, i))
      else if (isObject(value)) Object.keys(value).forEach((k) => walk(value, k))
    }
    for (const box of [...w.model.objects, ...w.model.connections]) for (const key of ['uml', 'sysml']) if (box[key] !== undefined) walk(box, key)
    for (const view of w.views) for (const key of ['sysml', 'interaction']) if (view[key] !== undefined) walk(view, key)
    for (const key of ['sysmlSources', 'interactions']) if (w[key] !== undefined) walk(w, key)
    return found
  }
  const made: unknown[] = []
  const base = picker<Workspace>(bases)
  for (let n = 0; n < 1200; n++) {
    const random = drawnFor(`broken ${n}`)
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
    const w = structuredClone(base(random)) as any
    const all = spots(w)
    if (all.length === 0) continue
    const { holder, key } = pick(all)
    const value = pick(ODD_VALUES)
    // A key added where the spot holds an object, else the spot given another value.
    if (isObject(holder[key]) && random() < 0.4) holder[key][pick(DATA_KEYS)] = structuredClone(value)
    else if (value === undefined && !Array.isArray(holder)) delete holder[key]
    else holder[key] = structuredClone(value)
    made.push(w)
  }
  return [...bases, ...made]
})()

/**
 * The same loads swept rather than picked: each kind of spot of that data once (its path, the
 * metaclass or kind of what holds it), in the smallest start that has it, given each value of a
 * kind near its own (a flag turned, a name with a dot, a line break or nothing, a whole number
 * halved, a list emptied or twice the same) or taken off; and a seeded third of the keys that data
 * may have added where it holds none. What the random picks reach seldom: every check of a form.
 */
const DATA_SWEPT: unknown[] = (() => {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
  // Every workspace of the corpus that holds such data, plain or not: the smallest with each kind of spot is taken.
  const holding = CORPUS.filter((ws) => (umlish(ws) + sysmlish(ws) + interacting(ws) > 0 || ws.views.some((v) => v.sysml)) && ws.model.objects.length <= LARGE)
  const texts = holding.slice(0, 2).map((ws) => ({
    ...structuredClone(ws),
    sysmlSources: [{ id: 's1', text: 'part def A;\npart def B;', view: 'landscape', layout: '{}', context: ['x'], files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 12 }], unmapped: ['comment'] }],
  }))
  // A box kept as drawn (J181), every figure in its drawing, on the smallest of them.
  const drawn = holding.slice(0, 1).map((ws) => {
    const w = structuredClone(ws)
    w.model.objects[0] = { ...w.model.objects[0]!, svg: { width: 120, height: 80, parts: structuredClone(GOOD_FIGURES) }, drawnText: true } as (typeof w.model.objects)[number]
    return w
  })
  const bases = [...holding, ...texts, ...drawn].sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)
  type Path = (string | number)[]
  /** What a part of the data is, for its kind of spot: its metaclass, kind, operator or type. */
  const said = (value: unknown) => (isObject(value) ? ['metaclass', 'kind', 'operator', 'type'].map((k) => (typeof value[k] === 'string' ? value[k] : '')).join('/') : '')
  const kinds = new Map<string, { base: unknown; path: Path }>()
  for (const base of bases as any[]) {
    const walk = (value: unknown, path: Path, kind: string) => {
      if (!kinds.has(kind)) kinds.set(kind, { base, path })
      if (Array.isArray(value)) value.forEach((one, i) => walk(one, [...path, i], `${kind}[]${said(one)}`))
      else if (isObject(value)) Object.keys(value).forEach((k) => walk(value[k], [...path, k], `${kind}.${k}${said(value[k])}`))
    }
    for (const [list, of] of [[base.model.objects, 'object'], [base.model.connections, 'line']] as const)
      list.forEach((box: any, i: number) => ['uml', 'sysml', 'svg', 'drawnText'].forEach((key) => box[key] !== undefined && walk(box[key], ['model', of === 'object' ? 'objects' : 'connections', i, key], `${of}.${key}:${said(box[key])}`)))
    base.views.forEach((view: any, i: number) => ['sysml', 'interaction'].forEach((key) => view[key] !== undefined && walk(view[key], ['views', i, key], `view.${key}`)))
    if (base.sysmlSources !== undefined) walk(base.sysmlSources, ['sysmlSources'], 'sources')
    for (const [id, one] of Object.entries(base.interactions ?? {})) walk(one, ['interactions', id], 'interaction')
  }
  const near = (value: unknown): unknown[] => {
    if (typeof value === 'boolean') return [!value, String(value)]
    if (typeof value === 'number') return [value + 0.5, -1, String(value)]
    if (typeof value === 'string') return ['', ' ', 'a\nb', `${value}.x`, ` ${value} `, 3]
    if (Array.isArray(value)) return [[], value.length > 0 ? [value[0], value[0]] : [''], 'x', [null]]
    return [{}, [], 'x', null]
  }
  const made: unknown[] = []
  for (const [kind, { base, path }] of kinds) {
    const random = drawnFor(`swept ${kind}`)
    const at = (w: any) => path.slice(0, -1).reduce((holder, key) => holder[key], w)
    const key = path.at(-1)!
    const value = at(base)[key]
    for (const other of [undefined, ...near(value)]) {
      const w = structuredClone(base) as any
      if (other === undefined && !Array.isArray(at(w))) delete at(w)[key]
      else at(w)[key] = other
      made.push(w)
    }
    if (!isObject(value)) continue
    // A key that says nothing, or two lines, holding what a key there holds: a stereotype, a tag.
    const first = Object.keys(value)[0]
    for (const unsaid of first === undefined ? [] : [' ', 'a\nb']) {
      const w = structuredClone(base) as any
      at(w)[key][unsaid] = structuredClone(value[first!])
      made.push(w)
    }
    for (const extra of DATA_KEYS.filter((k) => !(k in value) && random() < 0.34)) {
      const w = structuredClone(base) as any
      at(w)[key][extra] = structuredClone(ODD_VALUES[Math.floor(random() * ODD_VALUES.length)])
      made.push(w)
    }
  }
  return made
})()

/**
 * What a log loads (`checkpointLoaded`) or brings into an empty workspace (`workspaceBrought`):
 * the plain starts, the empty one, each of them a little wrong, some that hold UML, what is no
 * workspace; and what a version before saved and is mended: a deployment not listed, a step
 * along a connection that is gone.
 */
/** Gathered workspaces whose links or model have their keys in another order than the editor writes. */
const TURNED: object[] = []
/** What they were gathered from. */
const TEAM_0 = {
  workspace: 'team-0',
  name: 'Payments team',
  boxes: [
    { id: 'p1', kind: 'softwareSystem', name: 'Shop' },
    { id: 'p2', kind: 'person', name: 'Buyer', external: true },
  ],
  relationships: [{ from: 'p2', to: 'p1', label: 'Uses' }],
}
const snapshots: unknown[] = (() => {
  const bases = plainStarts.filter((ws) => ws.views.length > 1 && ws.model.connections.length > 0).slice(0, 12)
  const broken = bases.flatMap((base) =>
    BREAKS.flatMap((wrong) => {
      const w = structuredClone(base)
      try {
        wrong(w)
      } catch {
        return []
      }
      return [w]
    }),
  )
  // Each mend of its own, on the starts that have what it mends.
  const mendedBy = (mend: (w: any) => boolean) =>
    plainStarts.flatMap((base) => {
      const w = structuredClone(base) as any
      return mend(w) ? [w] : []
    })
  const undeployed = mendedBy((w) => w.views.filter((v: any) => v.deployed && delete v.deployed).length > 0)
  const stepsGone = mendedBy((w) => w.views.filter((v: any) => v.flow?.steps.length && (v.flow.steps[0].connection = 'gone')).length > 0)
  // A card of a part of another box on a view inside a box, and a frame there around a card from outside it.
  const strayCard = mendedBy((w) => {
    // One the reference takes off: a card the view may not show.
    for (const view of w.views.filter((v: any) => v.scope !== undefined)) {
      for (const stray of w.model.objects.filter((o: any) => !(o.id in view.positions)).slice(0, 40)) {
        view.positions[stray.id] = { x: 90000, y: 90000 }
        try {
          if (!(stray.id in parseWorkspace(JSON.stringify(w)).views.find((v) => v.id === view.id)!.positions)) return true
        } catch {
          // Refused for something else: not this mend.
        }
        delete view.positions[stray.id]
      }
    }
    return false
  })
  const strayMember = mendedBy((w) => {
    const within = (id: string, scope: string): boolean => {
      for (let at = w.model.objects.find((o: any) => o.id === id)?.parent; at !== undefined; at = w.model.objects.find((o: any) => o.id === at)?.parent) if (at === scope) return true
      return false
    }
    for (const view of w.views.filter((v: any) => v.scope !== undefined && v.groups?.length)) {
      const outside = Object.keys(view.positions).find((id) => !within(id, view.scope) && !view.groups.some((g: any) => g.members.includes(id)))
      if (outside === undefined) continue
      view.groups[0].members.push(outside)
      return true
    }
    return false
  })
  const mended = [...undeployed.slice(0, 12), ...stepsGone.slice(0, 12), ...strayCard.slice(0, 12), ...strayMember.slice(0, 12)]
  // Gathered from team-0 (J99), as saved, and with the keys of its links or of its model in
  // another order: gathering it again is a change to the reference, which compares JSON text.
  const gathered = applyEvent(EMPTY, { type: 'workspacesGathered', view: 'landscape', sources: [TEAM_0] } as WorkspaceEvent)
  const linksTurned = {
    ...gathered,
    model: {
      objects: gathered.model.objects.map((o) => ({ ...o, ...(o.sources && { sources: o.sources.map(({ id, ...rest }) => ({ id, ...rest })) }) })),
      connections: gathered.model.connections,
    },
  }
  const modelTurned = { ...gathered, model: { connections: gathered.model.connections, objects: gathered.model.objects } }
  TURNED.push(linksTurned, modelTurned)
  return [EMPTY, gathered, linksTurned, modelTurned, ...plainStarts.filter((ws) => among(JSON.stringify(ws), 1 / 4)), ...broken, ...mended, ...starts.filter((ws) => !plain(ws)).slice(0, 5), ...DATA_BROKEN.filter((load) => among(JSON.stringify(load), 1 / 10)), null, 3, 'x', {}, { model: {} }]
})()
const snapshot = fromAll(snapshots)

/**
 * A start the model makes with its own events, for what the corpus has too little of: a software
 * system of containers, a component and code, with people and another system around it, deployed
 * in two environments (J83, J91), one node also on the Overview. Opened boxes see neighbours above
 * and below, siblings inside the boundary of the box around (J96), three in a row and more.
 */
function shopIn(ws: Workspace): Workspace[] {
  let made = ws
  const add = (view: string, kind: string, name: string) => {
    made = applyEvent(made, { type: 'objectAdded', view, kind, name } as WorkspaceEvent)
    return made.model.objects.at(-1)!.id
  }
  const play = (...events: object[]) => {
    for (const event of events) made = applyEvent(made, event as WorkspaceEvent)
  }
  const nextView = () => `view-${Math.max(0, ...made.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0))) + 1}`
  const root = made.views.some((v) => v.id === 'landscape') ? 'landscape' : made.views[0]?.id
  if (root === undefined) return []
  const shop = add(root, 'softwareSystem', 'Shop')
  const [buyer, admin, clerk] = ['Buyer', 'Admin', 'Clerk'].map((name) => add(root, 'person', name))
  const bank = add(root, 'softwareSystem', 'Bank')
  const [api, store, worker] = ['API', 'Store', 'Worker'].map((name) => add(`inside-${shop}`, 'container', name))
  const handler = add(`inside-${api}`, 'component', 'Handler')
  const parser = add(`inside-${handler}`, 'code', 'Parser')
  const line = (view: string, from: string, to: string) => ({ type: 'connected', view, from, to, label: 'Uses' })
  play(
    line(root, buyer!, shop),
    line(root, admin!, shop),
    line(root, clerk!, shop),
    line(`inside-${shop}`, worker!, api!),
    line(`inside-${shop}`, api!, store!),
    line(`inside-${api}`, handler, store!),
    line(`inside-${handler}`, parser, bank),
  )
  // People and the other system straight at the parts, after the parts' views were opened: no
  // view shows both ends, so the lines go into the model as a file brings them.
  made = { ...made, model: { ...made.model, connections: [...made.model.connections, { id: 'cx1', from: buyer!, to: api! }, { id: 'cx2', from: admin!, to: api! }, { id: 'cx3', from: api!, to: bank }] } }
  const development = nextView()
  play({ type: 'viewAdded', view: root, name: 'Development', copy: false })
  const laptop = add(development, 'deploymentNode', 'Laptop')
  play({ type: 'objectPlaced', view: `inside-${laptop}`, object: api }, { type: 'objectPlaced', view: `inside-${laptop}`, object: store })
  const live = nextView()
  play({ type: 'viewAdded', view: root, name: 'Live', copy: false })
  const server = add(live, 'deploymentNode', 'Server')
  const database = add(live, 'deploymentNode', 'Database server')
  play(
    { type: 'objectPlaced', view: `inside-${server}`, object: api },
    { type: 'objectPlaced', view: `inside-${database}`, object: store },
    // The server on the Overview too: its environment is still the first named view it is on.
    { type: 'objectPlaced', view: root, object: server },
  )
  return [made]
}

/**
 * A start in SysML v2 the model makes with its own events (SysML 1/10, 4/10, 6/10, J152): part
 * defs with parts, ports and a junction inside, lines between them; part usages typed by the defs
 * (one by a qualified name, two defs of one name, one def typed by itself), so each gets copies of
 * what its def owns; a line drawn to such a copy; an action with pins in, out and inout.
 */
function partsIn(ws: Workspace): Workspace[] {
  let made = ws
  const add = (view: string, kind: string, name: string, sysml: object) => {
    const before = new Set(made.model.objects.map((o) => o.id))
    made = applyEvent(made, { type: 'objectAdded', view, kind, name, details: { sysml } } as WorkspaceEvent)
    return made.model.objects.find((o) => !before.has(o.id) && o.sysml?.inherited === undefined)?.id ?? 'gone'
  }
  const play = (...events: object[]) => {
    for (const event of events) made = applyEvent(made, event as WorkspaceEvent)
  }
  const root = made.views.some((v) => v.id === 'landscape') ? 'landscape' : made.views[0]?.id
  if (root === undefined) return []
  const cylinder = add(root, 'box', 'Cylinder', { metaclass: 'PartDefinition' })
  add(`inside-${cylinder}`, 'box', 'spark', { metaclass: 'PortUsage', type: 'Spark' })
  const engine = add(root, 'box', 'Engine', { metaclass: 'PartDefinition', shortName: 'E' })
  const intake = add(`inside-${engine}`, 'box', 'intake', { metaclass: 'PortUsage', type: 'Fuel', isConjugated: true })
  const piston = add(`inside-${engine}`, 'box', 'piston one', { metaclass: 'PartUsage', type: 'Cylinder', multiplicity: '4' })
  const bus = add(`inside-${engine}`, 'box', 'bus', { metaclass: 'ConnectionUsage' })
  play(
    { type: 'connected', view: `inside-${engine}`, from: intake, to: piston, sysml: { metaclass: 'ConnectionUsage', targetChain: "'piston one'.spark" } },
    { type: 'connected', view: `inside-${engine}`, from: bus, to: piston, sysml: { metaclass: 'EndFeatureMembership' } },
  )
  const pkg = add(root, 'box', 'Pkg', { metaclass: 'Package' })
  add(`inside-${pkg}`, 'box', 'Engine', { metaclass: 'PartDefinition' })
  const car = add(root, 'box', 'Car', { metaclass: 'PartDefinition' })
  const own = add(`inside-${car}`, 'box', 'engine', { metaclass: 'PartUsage', type: 'Engine' })
  const spare = add(`inside-${car}`, 'box', 'spare', { metaclass: 'PartUsage', type: 'Pkg::Engine' })
  add(`inside-${car}`, 'box', 'self', { metaclass: 'PartUsage', type: 'Car' })
  const tank = add(`inside-${car}`, 'box', 'tank', { metaclass: 'PartUsage' })
  // A line from a part of its own to what the engine has from its def: it keeps the chain down to it.
  play({ type: 'connected', view: `inside-${car}`, from: tank, to: `${own}__${intake}`, sysml: { metaclass: 'FlowUsage', item: 'Fuel' } })
  play({ type: 'objectPlaced', view: root, object: spare })
  const drive = add(root, 'box', 'drive', { metaclass: 'ActionUsage' })
  for (const [name, direction] of [['speed', 'in'], ['torque', 'out'], ['mode', 'inout'], ['load', 'in']] as const) add(`inside-${drive}`, 'box', name, { metaclass: 'AttributeUsage', isParameter: true, direction })
  add(`inside-${drive}`, 'box', 'start', { metaclass: 'StartNode' })
  // SysML views (SysML 8/10): one on the Overview exposing the defs, one inside the Car within it.
  play(
    { type: 'viewAdded', view: root, name: 'Parts', copy: false, sysml: { metaclass: 'ViewUsage', render: 'asTreeDiagram', filters: ['@SysML::PartDefinition'], doc: 'The defs' }, expose: [cylinder, engine, car] },
    { type: 'viewAdded', view: `inside-${car}`, name: 'Wiring', copy: false, sysml: { metaclass: 'ViewUsage', type: 'InterconnectionView' }, expose: [own, tank] },
  )
  // The same, the Car drawn as an interconnection view (SysML 4/10): its parts' parts in their cards.
  const general = made
  play({ type: 'viewNotationSet', view: `inside-${car}`, notation: 'sysmlInterconnection' }, { type: 'objectPlaced', view: `inside-${car}`, object: `${own}__${piston}` })
  return [general, made]
}

/**
 * A start with an interaction the model makes with its own events, on a start of `shopIn`: a
 * sequence diagram of the people, the shop and the bank, its messages along the lines, one in a
 * fragment, a sticky note on it; the same interaction as a communication diagram and as a timing
 * diagram, with state changes and a constraint. Its lifelines stand on the Overview too.
 */
function sequencedIn(ws: Workspace): Workspace[] {
  let made = ws
  const play = (...events: object[]) => {
    for (const event of events) made = applyEvent(made, event as WorkspaceEvent)
  }
  const named = (name: string) => made.model.objects.find((o) => o.name === name && o.parent === undefined)?.id
  const [buyer, shop, bank] = ['Buyer', 'Shop', 'Bank'].map(named)
  if (!buyer || !shop || !bank) return []
  const root = made.views.some((v) => v.id === 'landscape') ? 'landscape' : made.views[0]!.id
  const nextView = () => `view-${Math.max(0, ...made.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0))) + 1}`
  const sequence = nextView()
  play({ type: 'interactionAdded', view: root, name: 'Order', lifelines: [buyer, shop, bank] })
  const interaction = made.views.find((v) => v.id === sequence)?.interaction
  if (interaction === undefined) return []
  const along = made.model.connections.find((c) => c.from === buyer && c.to === shop)?.id
  play(
    { type: 'messageAdded', view: sequence, kind: 'sync', from: buyer, to: shop, text: 'order()', ...(along && { connection: along }) },
    { type: 'messageAdded', view: sequence, kind: 'async', from: shop, to: bank, text: 'pay()' },
    { type: 'messageAdded', view: sequence, kind: 'reply', from: shop, to: buyer, text: 'done' },
    { type: 'fragmentAdded', view: sequence, operator: 'opt', operands: [{ guard: 'paid', messages: ['m3'] }], covers: [buyer, shop] },
    { type: 'objectAdded', view: sequence, kind: 'box', name: 'Mind the bank', details: { shape: 'stickyNote' } },
  )
  const communication = nextView()
  play(
    { type: 'viewAdded', view: root, name: 'Order, as talk', interaction, notation: 'umlCommunication' },
    { type: 'objectAdded', view: communication, kind: 'box', name: 'Ask the bank', details: { shape: 'stickyNote' } },
  )
  // A note stuck on a lifeline: it lets go when the lifeline's card is taken off.
  play({ type: 'noteAttached', view: communication, note: made.model.objects.at(-1)!.id, object: bank })
  const timing = nextView()
  play(
    { type: 'viewAdded', view: root, name: 'Order, in time', interaction, notation: 'umlTiming' },
    { type: 'stateChangeAdded', view: timing, lifeline: bank, at: 4, state: 'Busy' },
    { type: 'stateChangeAdded', view: timing, lifeline: shop, at: 2, state: 'Waiting' },
    { type: 'stateChangeAdded', view: timing, lifeline: bank, at: 1, state: 'Idle' },
    { type: 'timeConstraintAdded', view: timing, lifeline: bank, from: 1, to: 4, text: '{< 3 s}' },
  )
  const views = made.views.filter((v) => v.interaction === interaction).map((v) => v.id)
  const stuck = made.views.find((v) => v.id === communication)?.attached ?? {}
  return views.includes(communication) && views.includes(timing) && Object.values(stuck).includes(bank) ? [made] : []
}

/**
 * A start with frames the model made, which the corpus has few of: one around the first and third
 * card of a view (the second, between them, goes out of it), one around the fourth and fifth, and
 * that one put in the first (J79). None for a view of fewer than five cards.
 */
function framedBy(ws: Workspace): Workspace[] {
  const view = ws.views.find((v) => !v.flow && Object.keys(v.positions).length >= 5)
  if (!view) return []
  const [a, , c, d, e] = Object.keys(view.positions)
  let framed = applyEvent(ws, { type: 'cardsGrouped', view: view.id, objects: [a!, c!], name: 'Region' })
  framed = applyEvent(framed, { type: 'cardsGrouped', view: view.id, objects: [d!, e!], name: 'Zone' })
  const groups = framed.views.find((v) => v.id === view.id)?.groups ?? []
  const [region, zone] = [groups.find((g) => g.name === 'Region'), groups.find((g) => g.name === 'Zone')]
  if (!region || !zone) return []
  return [applyEvent(framed, { type: 'groupEdited', view: view.id, group: zone.id, name: 'Zone', what: '', parent: region.id })]
}

const awkward = fc.oneof(
  fc.constantFrom('', ' ', '\t', ' ', '﻿', '\u0085', ' ', '  a  b  ', 'Ä', 'ß', 'İ', '😀', 'a😀b', 'x'.repeat(301), '😀'.repeat(160)),
  fc.string({ maxLength: 12 }),
  fc.string({ unit: 'grapheme', maxLength: 6 }),
)
const day = fc.oneof(fc.constantFrom('2026-12-18', '2026-02-30', '2026-1-1', '', ' 2026-12-18'), awkward)
const status = fc.constantFrom('proposed', 'accepted', 'deprecated', 'superseded', 'Accepted', '')
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined })
const strip = <T extends object>(event: T): T => Object.fromEntries(Object.entries(event).filter(([, v]) => v !== undefined)) as T

/**
 * Events of the ported families by family, aimed at what is in `ws` most of the time. Ids are
 * those of the start: a decision's number or a tag's id made in the log is guessed (`t1`, 1, …).
 */
function familiesOf(ws: Workspace): fc.Arbitrary<object>[][] {
  const pick = (known: string[]) => (known.length ? fc.oneof({ arbitrary: fc.constantFrom(...known), weight: 3 }, { arbitrary: awkward, weight: 1 }) : awkward)
  const object = pick(ws.model.objects.slice(0, 3).map((o) => o.id))
  // Tags live in groups; ids the log itself makes (t1, g2, …) come up too, so a tag can be
  // removed and another made in its place within one log.
  const groups = ws.tags ?? []
  const tag = pick([...groups.flatMap((g) => g.tags.flatMap((t) => [t.id, t.name])), 't1', 't2', 't3', 't4'])
  const group = pick([...groups.flatMap((g) => [g.id, g.name]), 'g1', 'g2', 'g3'])
  const known = (ws.decisions ?? []).map((d) => d.number)
  const number = known.length ? fc.oneof(fc.constantFrom(...known), fc.integer({ min: -1, max: 9 }), fc.double()) : fc.integer({ min: -1, max: 9 })
  const ids = fc.array(pick([...ws.model.objects.map((o) => o.id), ...ws.model.connections.map((c) => c.id)]), { maxLength: 3 })
  // A few plain names, so that tagging makes tags and groups often enough to remove them again.
  const names = fc.constantFrom('a', 'b', 'c', 'A', ' b ')
  const groupNames = fc.constantFrom('a', 'b', ' A')
  const ruleSet = fc.oneof(fc.constantFrom('c4', 'uml', 'sysml', 'layout'), awkward)
  const entry = fc.oneof(fc.constantFrom('person', 'container', 'database', 'tag:x'), awkward)
  const svg = fc.constantFrom(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#123456"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '',
  )
  const prefix = fc.constantFrom('acme', 'acme', 'Acme', 'a-b', '')
  return [
    [...boxesOf(ws), ...gatheredOf(ws), ...importsOf(ws)],
    [
      fc.record({
        type: fc.constant('iconsImported'),
        set: fc
          .record({
            prefix,
            name: fc.constantFrom('Acme', ' ', 'Acme symbols'),
            licence: fc.constantFrom('MIT', '', ' Own work '),
            author: maybe(fc.constantFrom('Acme Ltd', ' ')),
          })
          .map(strip),
        icons: fc.dictionary(fc.constantFrom('x', 'y', 'Bad', ''), svg, {
          maxKeys: 3,
        }),
      }),
      fc.record({ type: fc.constant('iconSetRemoved'), prefix }),
      fc.record({
        type: fc.constant('objectIconsSet'),
        object: pick(ws.model.objects.slice(0, 3).map((o) => o.id)),
        icons: fc.array(fc.constantFrom('acme:x', 'acme:y', 'postgresql'), {
          maxLength: 1,
        }),
      }),
    ],
    [
      fc.record({
        type: fc.constant('hintsSwitched'),
        ruleSet,
        on: fc.boolean(),
      }),
      fc.record({ type: fc.constant('hintIgnored'), hint: awkward }),
      fc
        .record({
          type: fc.constant('keyMeaningSet'),
          entry,
          label: awkward,
          meaning: maybe(awkward),
        })
        .map(strip),
    ],
    [
      fc.record({
        type: fc.constant('objectTagged'),
        object,
        group: fc.oneof({ arbitrary: groupNames, weight: 3 }, { arbitrary: group, weight: 1 }),
        tag: fc.oneof({ arbitrary: names, weight: 3 }, { arbitrary: tag, weight: 1 }),
      }),
      fc.record({ type: fc.constant('objectUntagged'), object, tag }),
      fc.record({ type: fc.constant('tagRenamed'), tag, name: awkward }),
      fc.record({ type: fc.constant('tagRemoved'), tag }),
      fc.record({ type: fc.constant('tagGroupRenamed'), group, name: awkward }),
      fc.record({ type: fc.constant('tagGroupRemoved'), group }),
    ],
    [
      fc
        .record({
          type: fc.constant('decisionAdded'),
          title: awkward,
          date: day,
          status: maybe(status),
          context: maybe(awkward),
          decision: maybe(awkward),
          consequences: maybe(awkward),
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant('decisionEdited'),
          number,
          title: maybe(awkward),
          date: maybe(day),
          context: maybe(awkward),
          decision: maybe(awkward),
          consequences: maybe(awkward),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant('decisionStatusSet'),
          number,
          status,
          by: maybe(number),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant('decisionLinked'),
          number,
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant('decisionUnlinked'),
          number,
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc.record({ type: fc.constant('decisionRemoved'), number }),
    ],
    interactionsOf(ws),
  ]
}

/** The kinds of message, and one that is none. */
const messageKind = fc.constantFrom<unknown>('sync', 'async', 'reply', 'create', 'destroy', 'sync', 'bogus')
/** Times as a timing diagram takes them, and what is none: below 0, text, `null`, not finite as JSON can say. */
const time = fc.oneof(
  { arbitrary: fc.integer({ min: 0, max: 6 }), weight: 4 },
  { arbitrary: fc.constantFrom<unknown>(0.5, 2.5, -1, '2', null, 1e21), weight: 1 },
)
/** Rows and places in a list, as events give them. */
const row = fc.oneof({ arbitrary: fc.integer({ min: -2, max: 6 }), weight: 4 }, { arbitrary: fc.constantFrom<unknown>(1.5, -0.5, '1', null, 1e21), weight: 1 })

/**
 * The events of the interactions (J107, J112, J115): sequence diagrams added, their messages and
 * fragments, the drawings of an interaction that is there, what a timing diagram adds. Aimed at
 * what `ws` has and at what a log makes in it (`m1`, `f1`, `s1`, `c1`, the next views).
 */
function interactionsOf(ws: Workspace): fc.Arbitrary<object>[] {
  const pick = (known: unknown[]) => fc.oneof({ arbitrary: fc.constantFrom(...known), weight: 5 }, { arbitrary: awkward, weight: 1 })
  const numbered = Math.max(0, ...ws.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0)))
  const drawings = ws.views.filter((v) => v.interaction !== undefined).map((v) => v.id)
  const view = pick([...drawings, ...drawings, `view-${numbered + 1}`, `view-${numbered + 2}`, ws.views[0]!.id])
  const interactions = Object.values(ws.interactions ?? {})
  const cards = [...new Set(ws.views.filter((v) => v.interaction !== undefined).flatMap((v) => Object.keys(v.positions)))]
  const boxes = ws.model.objects.slice(0, 6).map((o) => o.id)
  const lifeline = pick([...cards, ...cards, ...boxes, 'ghost'])
  const tree = interactions.map((i) => JSON.stringify(i.fragments)).join('')
  const idsOf = (prefix: string) => [...new Set(tree.match(new RegExp(`"id":"${prefix}\\d+"`, 'g')) ?? [])].map((said) => said.slice(6, -1))
  const message = pick([...idsOf('m'), 'm1', 'm2', 'm3', 'm9', 'f1'])
  const fragment = pick([...idsOf('f'), 'f1', 'f2', 'm1'])
  const change = pick([...interactions.flatMap((i) => (i.stateChanges ?? []).map((c) => c.id)), 's1', 's2', 's9'])
  const constraint = pick([...interactions.flatMap((i) => (i.timeConstraints ?? []).map((c) => c.id)), 'c1', 'c2'])
  const connection = pick([...ws.model.connections.slice(0, 4).map((c) => c.id), '', ' ', 'gone'])
  const text = fc.oneof({ arbitrary: fc.constantFrom('go()', ' pay() ', 'ok', 'Busy'), weight: 3 }, { arbitrary: awkward, weight: 2 }, { arbitrary: fc.constantFrom<unknown>(null, 3), weight: 1 })
  const words = fc.oneof({ arbitrary: fc.constantFrom('', ' ', 'getPrice', 'x'), weight: 3 }, { arbitrary: awkward, weight: 1 }, { arbitrary: fc.constantFrom<unknown>(null, 5), weight: 1 })
  const operator = fc.constantFrom<unknown>('alt', 'opt', 'loop', 'par', 'break', 'critical', 'ref', 'opt', 'bogus')
  const interaction = pick([...Object.keys(ws.interactions ?? {}), 'interaction-1', 'interaction-9', 'toString', ''])
  const covers = fc.oneof({ arbitrary: fc.array(lifeline, { maxLength: 3 }), weight: 5 }, { arbitrary: fc.constantFrom<unknown>('x', null, 3), weight: 1 })
  const operand = fc.record({ guard: maybe(fc.oneof(words, fc.constantFrom('[ok]', ' else '))), messages: fc.array(message, { maxLength: 2 }) }).map(strip)
  const operands = fc.oneof({ arbitrary: fc.array(operand, { maxLength: 3 }), weight: 6 }, { arbitrary: fc.constantFrom<unknown>(null, [{}], 'x', [{ messages: 'm1' }]), weight: 1 })
  const name = fc.oneof(fc.constantFrom('Order', ' Pay ', ''), awkward)
  const style = fc.constantFrom<unknown>('state', 'value', 'value', 'bogus', null)
  // Each event mostly as the editor sends it (`well`), now and then with anything in it (`wild`).
  const either = (well: fc.Arbitrary<object>, wild: fc.Arbitrary<object>) => fc.oneof({ arbitrary: well, weight: 3 }, { arbitrary: wild, weight: 1 })
  const drawing = drawings.length > 0 ? fc.constantFrom(...drawings) : view
  const card = cards.length > 0 ? fc.constantFrom(...cards) : lifeline
  const known = (ids: string[], or: fc.Arbitrary<unknown>) => (ids.length > 0 ? fc.constantFrom<unknown>(...ids) : or)
  const aMessage = known(idsOf('m'), message)
  const aFragment = known(idsOf('f'), fragment)
  const kindOk = fc.constantFrom('sync', 'async', 'reply', 'create', 'destroy')
  const textOk = fc.constantFrom('go()', ' pay() ', 'ok', 'done')
  const rowOk = fc.integer({ min: -1, max: 5 })
  const timeOk = fc.integer({ min: 0, max: 6 })
  return [
    fc
      .record({
        type: fc.constant('interactionAdded'),
        view: pick([...ws.views.map((v) => v.id), 'landscape']),
        name,
        lifelines: maybe(fc.oneof({ arbitrary: fc.array(lifeline, { maxLength: 4 }), weight: 6 }, { arbitrary: fc.constantFrom<unknown>('x', null, [3]), weight: 1 })),
        notation: maybe(fc.constantFrom<unknown>('umlSequence', 'sysmlSequence', 'bogus', null)),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('viewAdded'),
        view: pick([...ws.views.map((v) => v.id), 'landscape']),
        name,
        interaction,
        notation: maybe(fc.constantFrom<unknown>('umlCommunication', 'umlTiming', 'umlSequence', 'sysmlSequence', 'bogus', null)),
        copy: maybe(fc.boolean()),
      })
      .map(strip),
    either(
      fc.record({ type: fc.constant('lifelineMoved'), view: drawing, object: card, position: rowOk }),
      fc.record({ type: fc.constant('lifelineMoved'), view, object: lifeline, position: row }),
    ),
    either(
      fc.record({ type: fc.constant('messageAdded'), view: drawing, kind: kindOk, from: card, to: card, text: textOk, position: maybe(rowOk), at: maybe(timeOk) }).map(strip),
      fc
        .record({
          type: fc.constant('messageAdded'),
          view,
          kind: messageKind,
          from: lifeline,
          to: lifeline,
          text,
          operation: maybe(words),
          connection: maybe(connection),
          position: maybe(row),
          fragment: maybe(fc.oneof(fragment, aFragment, fc.constant<unknown>(null))),
          operand: maybe(fc.constantFrom<unknown>(0, 1, 2, -1, 0.5, '0', null)),
          at: maybe(time),
        })
        .map(strip),
    ),
    either(
      fc
        .record({ type: fc.constant('messageEdited'), view: drawing, message: aMessage, kind: maybe(kindOk), from: maybe(card), to: maybe(card), text: maybe(textOk), operation: maybe(fc.constantFrom('', 'pay')) })
        .map(strip),
      fc
        .record({
          type: fc.constant('messageEdited'),
          view,
          message,
          kind: maybe(messageKind),
          from: maybe(lifeline),
          to: maybe(lifeline),
          text: maybe(text),
          operation: maybe(words),
          connection: maybe(connection),
          at: maybe(time),
        })
        .map(strip),
    ),
    either(fc.record({ type: fc.constant('messageMoved'), view: drawing, message: aMessage, position: rowOk }), fc.record({ type: fc.constant('messageMoved'), view, message, position: row })),
    either(fc.record({ type: fc.constant('messageRemoved'), view: drawing, message: aMessage }), fc.record({ type: fc.constant('messageRemoved'), view, message })),
    either(
      fc.oneof(
        fc
          .record({
            type: fc.constant('fragmentAdded'),
            view: drawing,
            operator: fc.constantFrom('alt', 'opt', 'loop', 'par', 'break', 'critical'),
            operands: fc.array(fc.record({ guard: maybe(fc.constantFrom('ok', ' else ', '')), messages: fc.uniqueArray(aMessage, { maxLength: 2 }) }).map(strip), { minLength: 1, maxLength: 2 }),
            covers: maybe(fc.uniqueArray(card, { maxLength: 2 })),
          })
          .map(strip),
        fc.record({ type: fc.constant('fragmentAdded'), view: drawing, operator: fc.constant('ref'), operands: fc.constant([]), text: fc.constantFrom('Pay', ' Ship '), interaction: maybe(interaction) }).map(strip),
      ),
      fc
        .record({
          type: fc.constant('fragmentAdded'),
          view,
          operator,
          operands,
          text: maybe(fc.oneof(words, fc.constantFrom('Pay', ' Pay '))),
          covers: maybe(covers),
          interaction: maybe(interaction),
        })
        .map(strip),
    ),
    either(
      fc
        .record({
          type: fc.constant('fragmentEdited'),
          view: drawing,
          fragment: aFragment,
          operator: maybe(fc.constantFrom('alt', 'opt', 'loop', 'ref')),
          guards: maybe(fc.array(fc.constantFrom('ok', '', ' x '), { maxLength: 2 })),
          text: maybe(fc.constantFrom('Pay', '')),
          covers: maybe(fc.uniqueArray(card, { maxLength: 2 })),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant('fragmentEdited'),
          view,
          fragment,
          operator: maybe(operator),
          guards: maybe(fc.oneof({ arbitrary: fc.array(fc.oneof(words, fc.constantFrom('[a]', ' ')), { maxLength: 3 }), weight: 5 }, { arbitrary: fc.constantFrom<unknown>('ab', null, 3), weight: 1 })),
          text: maybe(fc.oneof(words, fc.constantFrom('Pay', ' '))),
          covers: maybe(covers),
          interaction: maybe(fc.oneof(interaction, fc.constantFrom<unknown>('', ' ', 'a b', null))),
        })
        .map(strip),
    ),
    either(fc.record({ type: fc.constant('fragmentRemoved'), view: drawing, fragment: aFragment }), fc.record({ type: fc.constant('fragmentRemoved'), view, fragment })),
    either(
      fc.record({ type: fc.constant('stateChangeAdded'), view: drawing, lifeline: card, at: timeOk, state: textOk }),
      fc.record({ type: fc.constant('stateChangeAdded'), view, lifeline, at: time, state: text }),
    ),
    fc.record({ type: fc.constant('stateChangeEdited'), view, change, at: maybe(time), state: maybe(text) }).map(strip),
    fc.record({ type: fc.constant('stateChangeRemoved'), view, change }),
    either(
      fc.record({ type: fc.constant('timeConstraintAdded'), view: drawing, lifeline: card, from: fc.integer({ min: 0, max: 3 }), to: maybe(timeOk), text: fc.constantFrom('< 3 s', '{t..t+2}') }).map(strip),
      fc.record({ type: fc.constant('timeConstraintAdded'), view, lifeline, from: time, to: maybe(time), text }).map(strip),
    ),
    fc.record({ type: fc.constant('timeConstraintRemoved'), view, constraint }),
    fc.record({ type: fc.constant('timelineStyled'), view, lifeline, style }),
  ]
}

/** Places as events give them: the grid's slots and near them, and what is no place. */
const place = fc.oneof(
  {
    arbitrary: fc.record({
      x: fc.integer({ min: 0, max: 4 }).map((i) => 40 + i * 320),
      y: fc.integer({ min: 0, max: 3 }).map((j) => 40 + j * 180),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      x: fc.integer({ min: -10, max: 70 }).map((i) => i * 20),
      y: fc.integer({ min: -10, max: 40 }).map((j) => j * 20),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      x: fc.double({ min: -2000, max: 2000, noNaN: true }),
      y: fc.double({ min: -2000, max: 2000, noNaN: true }),
    }),
    weight: 1,
  },
  {
    arbitrary: fc.constantFrom<unknown>(null, 0, {}, { x: '40', y: 40 }, { x: 40 }),
    weight: 1,
  },
)
const size = fc.oneof(
  fc.record({
    width: fc.integer({ min: 40, max: 500 }),
    height: fc.integer({ min: 20, max: 400 }),
  }),
  fc.constantFrom<unknown>(
    { width: 220, height: 120 },
    { width: 220, height: 200 },
    { width: 300, height: 120 },
    { width: 0, height: 120 },
    { width: -5, height: 10 },
    null,
    'big',
  ),
)

const umlText = fc.oneof({ arbitrary: fc.constantFrom('Order', ' Order ', 'a\nb', 'a \r\n b', ''), weight: 3 }, { arbitrary: awkward, weight: 1 })
const multiplicity = maybe(fc.constantFrom<unknown>('0..1', '*', ' 1..* ', '[2]', '1..', 'many', '', 3))
const visibility = maybe(fc.constantFrom<unknown>('public', 'private', 'protected', 'package', 'bogus'))
const flag = maybe(fc.constantFrom<unknown>(true, false, 'yes'))
const attribute = fc.oneof(
  {
    arbitrary: fc
      .record({ name: umlText, type: maybe(umlText), visibility, multiplicity, defaultValue: maybe(umlText), isStatic: flag, isReadOnly: flag, isDerived: flag })
      .map(strip),
    weight: 6,
  },
  { arbitrary: fc.constantFrom<unknown>(null, 'total', { type: 'Money' }), weight: 1 },
)
const operation = fc
  .record({
    name: umlText,
    parameters: maybe(
      fc.array(fc.record({ name: umlText, type: maybe(umlText), direction: maybe(fc.constantFrom<unknown>('in', 'out', 'inout', 'up')), multiplicity, defaultValue: maybe(umlText) }).map(strip), {
        maxLength: 2,
      }),
    ),
    returnType: maybe(umlText),
    visibility,
    isStatic: flag,
    isAbstract: flag,
    isQuery: flag,
  })
  .map(strip)
const stereotypes = fc.array(fc.constantFrom<unknown>('entity', '«entity»', '<<entity>>', ' entity ', 'Entity', '«a\nb»', '', 3), { maxLength: 3 })
/** What a box is in UML (J105 to J116), mostly well formed, now and then not. */
const umlElement = fc.oneof(
  {
    arbitrary: fc
      .record({
        metaclass: fc.constantFrom<unknown>(
          'Class', 'Interface', 'Enumeration', 'Actor', 'State', 'FinalState', 'Pseudostate', 'Pseudostate', 'CallBehaviorAction', 'DecisionNode', 'ForkNode', 'InitialNode',
          'Component', 'Port', 'Port', 'Property', 'Node', 'ExecutionEnvironment', 'Artifact', 'Package', 'Profile', 'Stereotype', 'InstanceSpecification', 'InteractionUse', 'Constraint', 'Bogus',
        ),
        kind: maybe(fc.constantFrom<unknown>('initial', 'fork', 'join', 'choice', 'terminate', 'bogus')),
        visibility,
        isAbstract: flag,
        stereotypes: maybe(stereotypes),
        attributes: maybe(fc.array(attribute, { maxLength: 2 })),
        operations: maybe(fc.array(operation, { maxLength: 2 })),
        literals: maybe(fc.array(umlText, { maxLength: 3 })),
        classifier: maybe(umlText),
        slots: maybe(fc.array(fc.oneof(fc.record({ feature: umlText, value: maybe(umlText) }).map(strip), fc.constantFrom<unknown>(null, { value: '1' })), { maxLength: 2 })),
        taggedValues: maybe(fc.constantFrom<unknown>({ entity: { table: ' orders ', empty: ' ' } }, { '«entity»': { a: '1' }, entity: { b: '2' } }, { other: { a: '1' } }, 'x')),
        applied: flag,
        type: maybe(umlText),
        multiplicity,
        provided: maybe(fc.array(umlText, { maxLength: 2 })),
        required: maybe(fc.array(umlText, { maxLength: 2 })),
        interaction: maybe(fc.constantFrom<unknown>('i1', 'i2', 'nope', ' i1 ', 3)),
        specification: maybe(fc.constantFrom<unknown>('inv: total > 0', ' a\r\nb ', '', 3)),
        connection: maybe(fc.constantFrom<unknown>('c1', ' c1 ', 'a b', '')),
      })
      .map(strip),
    weight: 8,
  },
  { arbitrary: fc.constantFrom<unknown>('Class', null, {}, { metaclass: 3 }, { metaclass: 'Pseudostate' }, []), weight: 1 },
)
const end = maybe(
  fc
    .record({ multiplicity, role: maybe(umlText), navigable: maybe(fc.constantFrom<unknown>(true, false, 'yes')), aggregation: maybe(fc.constantFrom<unknown>('shared', 'composite', 'none')) })
    .map(strip),
)
/** What a line is in UML: a relationship, a transition, a flow, a connector, and what is none. */
const umlConnection = fc.oneof(
  {
    arbitrary: fc
      .record({
        metaclass: fc.constantFrom<unknown>(
          'Association', 'Generalization', 'Dependency', 'Extend', 'Transition', 'Transition', 'ControlFlow', 'ObjectFlow', 'Connector', 'Manifestation', 'CommunicationPath', 'PackageImport', 'Link', 'Extension', 'Bogus',
        ),
        source: end,
        target: end,
        extensionPoint: maybe(umlText),
        trigger: maybe(fc.constantFrom<unknown>('pay', ' pay ', '', 'a\nb')),
        guard: maybe(fc.constantFrom<unknown>('[paid]', ' [ paid ] ', 'paid', '[a\nb]', '[]', '')),
        effect: maybe(fc.constantFrom<unknown>('/ship', ' / ship ', 'ship', '/', '/a\nb')),
        interrupting: flag,
        visibility: maybe(fc.constantFrom<unknown>('private', 'public', 'bogus')),
        association: maybe(umlText),
        kind: maybe(fc.constantFrom<unknown>('assembly', 'delegation', 'bogus')),
      })
      .map(strip),
    weight: 8,
  },
  { arbitrary: fc.constantFrom<unknown>('Association', null, {}, { metaclass: 3 }), weight: 1 },
)
/** OCL as it is written (#42): clauses named and not, in comments and strings, over lines, and what says nothing. */
const ocl = fc.oneof(
  fc.constantFrom(
    'inv: self.total > 0',
    'context Order inv positive: total > 0',
    'inv positive: total > 0\ninv small: total < 9',
    'inv: def: x',
    "-- inv hidden: x\ninv shown: y",
    "'inv quoted: x' inv real: y",
    "'it''s' inv after: y",
    'pre ok: x > 0\npost done: result = x',
    '/* inv block: x */ body b: 1',
    'def: total : Integer = 3',
    'inv  : x',
    ' ',
    '',
    'x'.repeat(90),
    '😀'.repeat(50),
  ),
  awkward,
)

/** A name of SysML, plain, quoted or odd: what a type, a chain or a title is made of. */
const sysmlText = fc.oneof({ arbitrary: fc.constantFrom('Engine', 'Cylinder', 'Pkg::Engine', "'Odd name'", "Pkg::'Engine'", ' Engine ', '::', "'a\\'b'", 'Nope'), weight: 4 }, { arbitrary: awkward, weight: 1 })
/** What a box is in SysML v2 (SysML 1/10 to 6/10), mostly well formed, now and then not. */
const sysmlElement = fc
  .record({
    metaclass: fc.oneof(
      {
        arbitrary: fc.constantFrom<unknown>(
          'PartDefinition', 'PartUsage', 'PartUsage', 'PortUsage', 'PortUsage', 'PortDefinition', 'AttributeUsage', 'ItemUsage', 'Package', 'ActionUsage', 'ActionDefinition', 'StateUsage',
          'SendActionUsage', 'AcceptActionUsage', 'PerformActionUsage', 'StartNode', 'ForkNode', 'DecisionNode', 'ConnectionUsage', 'InterfaceUsage', 'RequirementUsage', 'ConstraintDefinition', 'Bogus',
        ),
        weight: 12,
      },
      { arbitrary: fc.constantFrom<unknown>(3, null), weight: 1 },
    ),
    type: maybe(sysmlText),
    multiplicity,
    shortName: maybe(fc.constantFrom<unknown>('m', 'R1', ' ', '1.2', 3)),
    direction: maybe(fc.constantFrom<unknown>('in', 'out', 'inout', 'in', 'out', 'sideways')),
    isParameter: maybe(fc.constantFrom<unknown>(true, true, false, 'yes')),
    isConjugated: maybe(fc.constantFrom<unknown>(true, false)),
    isAbstract: maybe(fc.constantFrom<unknown>(true, 1)),
    doc: maybe(fc.oneof(fc.constantFrom('Does it', ' '), awkward)),
    payload: maybe(fc.constantFrom<unknown>('Stop()', ' ', '')),
    via: maybe(fc.constantFrom('port1')),
    receiver: maybe(fc.constantFrom('driver')),
    performs: maybe(fc.constantFrom('steer', 'drive.go')),
    inherited: maybe(fc.constantFrom<unknown>('engine', 3)),
    origin: maybe(fc.constantFrom<unknown>({ source: 's1', path: [0, 2], qualifiedName: 'P::E' }, { source: 's1', path: [] }, { source: 's1', element: 'E' }, 'x')),
    attributes: maybe(fc.array(fc.record({ name: fc.constantFrom<unknown>('mass', ' ', 'm2', 3), type: maybe(fc.constantFrom('Real')), direction: maybe(fc.constantFrom('in')) }).map(strip), { maxLength: 2 })),
  })
  .map(strip)
/** What a line is in SysML v2: a relationship of the general view, of the interconnection view, of behaviour. */
const sysmlConnection = fc
  .record({
    metaclass: fc.constantFrom<unknown>(
      'Specialization', 'FeatureTyping', 'Subsetting', 'Redefinition', 'FeatureMembership', 'ConnectionUsage', 'ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage', 'FlowUsage',
      'SuccessionFlowUsage', 'EndFeatureMembership', 'Succession', 'Transition', 'Transition', 'Satisfy', 'Require', 'AllocationUsage', 'Bogus', 3,
    ),
    sourceChain: maybe(fc.constantFrom<unknown>('engine.intake', "engine.'piston one'.spark", 'a.b.c', ' ', 'engine')),
    targetChain: maybe(fc.constantFrom<unknown>('engine.intake', "'piston one'.spark", 'spare.bus', ' ', 3)),
    trigger: maybe(fc.constantFrom('stop', ' ')),
    guard: maybe(fc.constantFrom('x > 0', '')),
    effect: maybe(fc.constantFrom('halt')),
    item: maybe(fc.constantFrom('Fuel')),
    multiplicity,
  })
  .map(strip)

/** The events of boxes, connections and cards, aimed at `ws` and at what a log makes in it (`a`, `a2`, `Note`). */
function boxesOf(ws: Workspace): fc.Arbitrary<object>[] {
  const pick = (known: string[]) => fc.oneof({ arbitrary: fc.constantFrom(...known), weight: 4 }, { arbitrary: awkward, weight: 1 })
  const made = ['a', 'a2', 'b', 'Note', 'Note2', 'Table']
  const object = pick([...ws.model.objects.map((o) => o.id), ...made])
  const arranged = arrangedOf(ws)
  // The notes, stuck or loose, so that detaching and moving them comes up often.
  const notes = [...ws.model.objects.filter((o) => o.shape === 'stickyNote').map((o) => o.id), ...ws.views.flatMap((v) => Object.keys(v.attached ?? {})), 'Note']
  const note = fc.oneof({ arbitrary: fc.constantFrom(...notes), weight: 3 }, { arbitrary: object, weight: 1 })
  const connection = pick(['missing', 'c1', 'c2', 'c3', ...ws.model.connections.map((c) => c.id)])
  const step = pick(['s1', 's2', 's3', ...ws.views.flatMap((v) => v.flow?.steps.map((s) => s.id) ?? [])])
  const position = maybe(fc.oneof(fc.integer({ min: -2, max: 5 }), fc.constantFrom<unknown>(1.5, '1', null)))
  // The views of the start, those a log adds, and the views inside its boxes, opened or not yet.
  // The next views a log adds are numbered after the start's.
  const numbered = Math.max(0, ...ws.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0)))
  const added = [`view-${numbered + 1}`, `view-${numbered + 2}`]
  // Boxes inside others whose own view or the views above are not opened yet.
  const unopened = ws.model.objects.filter((o) => o.parent !== undefined && !ws.views.some((v) => v.scope === o.parent)).slice(0, 4)
  // The views inside a box in another, opened or not yet: those that can draw the box around (J96).
  const enclosed = ws.model.objects.filter((o) => o.parent !== undefined).slice(0, 6).map((o) => ws.views.find((v) => v.scope === o.id && v.name === undefined)?.id ?? `inside-${o.id}`)
  const view = pick([
    ...ws.views.map((v) => v.id),
    'landscape',
    'view-1',
    'view-2',
    ...added,
    'inside-a',
    ...ws.model.objects.slice(0, 8).map((o) => `inside-${o.id}`),
    ...unopened.map((o) => `inside-${o.id}`),
  ])
  // The flows of the start and the views a log adds (a flow among them, once `flowAdded` made it).
  const flowView = pick([...ws.views.filter((v) => v.flow).map((v) => v.id), 'view-1', 'view-2'])
  const objects = fc.array(object, { maxLength: 3 })
  const lines = (id: string) => ws.model.connections.filter((c) => c.from === id || c.to === id).length
  const linked = ws.model.objects.filter((o) => o.parent === undefined && lines(o.id) > 1).sort((a, b) => lines(b.id) - lines(a.id)).slice(0, 3).map((o) => o.id)
  // The middle between two cards of a view: inside the frame around both, where a card moved
  // there stays (it was taken there) and a card put there by the model goes out.
  const between = ws.views.flatMap((v) => {
    const at = Object.values(v.positions).slice(0, 12)
    return at.flatMap((a, i) => at.slice(i + 1).map((b) => ({ x: Math.round((a.x + b.x) / 40) * 20, y: Math.round((a.y + b.y) / 40) * 20 })))
  })
  const name = fc.oneof(fc.constantFrom('a', 'b', 'Note', 'Table', ' a ', ''), awkward)
  const text = fc.oneof(fc.constantFrom('', ' ', 'HTTPS', ' Go '), awkward)
  const shape = fc.constantFrom('stickyNote', 'table', 'cylinder', '', 'bogus', 'finalState')
  const columns = fc.array(
    fc
      .record({
        name: fc.constantFrom('id', ' ', '', 'name'),
        type: maybe(fc.constantFrom('int', ' ')),
        key: maybe(fc.constantFrom('primary', 'bogus')),
      })
      .map(strip),
    { maxLength: 3 },
  )
  const icons = fc.array(fc.constantFrom('postgresql', 'aws-lambda', 'acme:x', 'Bad', ''), { maxLength: 2 })
  const details = fc
    .record({
      description: maybe(text),
      technology: maybe(text),
      external: maybe(fc.constantFrom<unknown>(true, false, 'yes')),
      shape: maybe(shape),
      columns: maybe(columns),
      icons: maybe(icons),
      instances: maybe(fc.constantFrom('1..3', '3', ' 3 ', '', ' ', '[2]', 'a\nb', 'x'.repeat(20), 'x'.repeat(21))),
    })
    .map(strip)
  const kind = fc.constantFrom('box', 'person', 'softwareSystem', 'container', 'component', 'code', 'infrastructureNode', 'deploymentNode', 'bogus')
  const fill = maybe(fc.constantFrom('yellow', 'blue', 'grey', 'bogus'))
  return [
    fc
      .record({
        type: fc.constant('objectAdded'),
        view,
        kind,
        name,
        details: maybe(details),
        at: maybe(place),
        size: maybe(size),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('objectPlaced'),
        view,
        object,
        at: maybe(place),
      })
      .map(strip),
    fc.record({
      type: fc.constant('objectsMoved'),
      view,
      moves: fc.array(fc.record({ object, to: between.length ? fc.oneof({ arbitrary: place, weight: 2 }, { arbitrary: fc.constantFrom(...between), weight: 1 }) : place }), {
        minLength: 1,
        maxLength: 3,
      }),
    }),
    fc
      .record({
        type: fc.constant('noteAttached'),
        view,
        note,
        object,
        to: maybe(place),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('noteDetached'),
        view,
        note,
        to: maybe(place),
      })
      .map(strip),
    fc.record({ type: fc.constant('objectFilled'), object, colour: fill }).map(strip),
    fc
      .record({
        type: fc.constant('cardResized'),
        view,
        object,
        size,
        to: maybe(place),
      })
      .map(strip),
    fc.record({ type: fc.constant('objectRenamed'), object, name }),
    fc
      .record({
        type: fc.constant('objectEdited'),
        object,
        name,
        details,
        card: maybe(fc.record({ view, size, to: maybe(place) }).map(strip)),
      })
      .map(strip),
    fc.record({ type: fc.constant('objectIconsSet'), object, icons }),
    fc.record({ type: fc.constant('objectsRemoved'), objects }),
    fc.record({ type: fc.constant('cardsRemoved'), view, objects }),
    fc
      .record({
        type: fc.constant('connectionLabelled'),
        connection,
        label: text,
        technology: maybe(text),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('connectionColoured'),
        connection,
        colour: maybe(fc.constantFrom('red', 'pink', 'grey')),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('connectionLined'),
        connection,
        line: maybe(fc.constantFrom('dashed', 'dotted', 'solid')),
      })
      .map(strip),
    fc.record({
      type: fc.constant('connectionsRemoved'),
      connections: fc.array(connection, { maxLength: 2 }),
    }),
    fc.record({ type: fc.constant('viewRenamed'), view, name }),
    fc.record({ type: fc.constant('viewRemoved'), view }),
    fc.record({ type: fc.constant('cardsLeftOff'), view, objects }),
    fc.record({ type: fc.constant('cardShownAgain'), view, object }),
    fc.record({ type: fc.constant('connected'), view, from: object, to: object, label: maybe(text), technology: maybe(text) }).map(strip),
    fc.record({ type: fc.constant('viewAdded'), view, name, copy: fc.constantFrom<unknown>(true, false, 1) }),
    fc.record({ type: fc.constant('flowAdded'), view, name }),
    fc
      .record({
        type: fc.constant('flowStepAdded'),
        view: flowView,
        connection,
        text,
        technology: maybe(text),
        reverse: maybe(fc.constantFrom<unknown>(true, false, 'yes')),
        position,
      })
      .map(strip),
    fc.record({ type: fc.constant('flowStepEdited'), view: flowView, step, text, technology: maybe(text), reverse: maybe(fc.constantFrom<unknown>(true, false)) }).map(strip),
    fc.record({ type: fc.constant('flowStepMoved'), view: flowView, step, position: fc.oneof(fc.integer({ min: -2, max: 5 }), fc.constantFrom<unknown>(1.5, Infinity)) }),
    fc.record({ type: fc.constant('flowStepRemoved'), view: flowView, step }),
    fc.record({ type: fc.constant('flowStyleSet'), view: flowView, style: fc.constantFrom('sequence', 'collaboration', 'bogus') }),
    ...framesOf(ws, view, object),
    // Mostly the boxes of the Overview with the most lines: several in each row around it.
    fc.record({ type: fc.constant('contextViewAdded'), object: linked.length ? fc.oneof({ arbitrary: fc.constantFrom(...linked), weight: 3 }, { arbitrary: object, weight: 1 }) : object }),
    fc.record({ type: fc.constant('viewEnclosingSet'), view, shown: maybe(fc.constantFrom<unknown>(true, false, 'yes')) }).map(strip),
    // Again on the views inside a box in another, which draw that box around them (J96): few starts have one.
    fc.record({ type: fc.constant('viewEnclosingSet'), view: enclosed.length ? fc.constantFrom(...enclosed) : view, shown: maybe(fc.constantFrom<unknown>(true, false, 'yes')) }).map(strip),
    fc.record({
      type: fc.constant('objectsCopied'),
      view,
      copies: fc.oneof(
        { arbitrary: fc.array(fc.record({ object, at: maybe(place) }).map(strip), { minLength: 1, maxLength: 3 }), weight: 8 },
        { arbitrary: fc.constantFrom<unknown>([null], ['a'], undefined, {}), weight: 1 },
      ),
    }),
    // A box moved into another or out to the top (J121), made another kind (#58), a view laid out (the engine's answer).
    fc.record({ type: fc.constant('objectMovedInto'), object, into: maybe(fc.oneof({ arbitrary: object, weight: 4 }, { arbitrary: fc.constantFrom<unknown>(null, 3), weight: 1 })) }).map(strip),
    fc
      .record({
        type: fc.constant('objectKindChanged'),
        object,
        kind,
        shape: maybe(fc.constantFrom<unknown>('cylinder', 'stickyNote', 'table', 'bogus', null)),
        technology: maybe(fc.constantFrom<unknown>('Go', ' Rust ', '', ' ', null)),
        icon: maybe(fc.constantFrom<unknown>('postgresql', 'aws-lambda', 3)),
        pseudostate: maybe(fc.constantFrom<unknown>('initial', null)),
      })
      .map(strip),
    // The kind a box has, its shape kept or changed: only the icon, the technology or a little more changes.
    ...(ws.model.objects.length
      ? [
          fc
            .constantFrom(...ws.model.objects)
            .chain((o) =>
              fc.record({
                type: fc.constant('objectKindChanged'),
                object: fc.constant(o.id),
                kind: fc.oneof({ arbitrary: fc.constant(o.kind), weight: 2 }, { arbitrary: kind, weight: 1 }),
                shape: fc.oneof({ arbitrary: fc.constant(o.shape), weight: 2 }, { arbitrary: maybe(fc.constantFrom<unknown>('cylinder', 'table', 'icon')), weight: 1 }),
                technology: maybe(fc.constantFrom<unknown>(o.technology ?? 'Go', 'Go', ' Rust ', '')),
                icon: maybe(fc.constantFrom<unknown>(o.icons?.[0] ?? 'postgresql', 'postgresql', 'aws-lambda')),
              }),
            )
            .map(strip),
        ]
      : []),
    fc.record({
      type: fc.constant('viewArranged'),
      view,
      cards: fc.oneof(
        {
          arbitrary: fc.array(fc.record({ object, to: fc.oneof({ arbitrary: place, weight: 6 }, { arbitrary: fc.constantFrom<unknown>({ x: '1', y: 2 }), weight: 1 }), size }), {
            minLength: 1,
            maxLength: 4,
          }),
          weight: 6,
        },
        { arbitrary: fc.constantFrom<unknown>([null], [{ object: 'a' }], 'x', undefined), weight: 1 },
      ),
    }),
    ...(arranged.length ? [fc.constantFrom(...arranged)] : []),
    // A workspace whole: a checkpoint, this one again, or one brought into an empty workspace.
    fc.record({ type: fc.constant('checkpointLoaded'), workspace: fc.oneof({ arbitrary: snapshot, weight: 6 }, { arbitrary: fc.constant(ws), weight: 1 }) }),
    fc.record({ type: fc.constant('workspaceBrought'), workspace: snapshot }),
    snapshot.map((workspace) => ({ type: 'changesApplied', events: [{ type: 'checkpointLoaded', workspace: EMPTY }, { type: 'workspaceBrought', workspace }] })),
    // An example of the catalogue (J90): loaded into a workspace emptied first, or added to a view.
    fc
      .record({ type: fc.constant('exampleLoaded'), example: maybe(fc.constantFrom<unknown>(...EXAMPLE_IDS, 'nope', null, 3)), edition: maybe(fc.constantFrom<unknown>(1, 2, 3, null, '2')) })
      .map(strip)
      .map((loaded) => ({ type: 'changesApplied', events: [{ type: 'checkpointLoaded', workspace: EMPTY }, loaded] })),
    fc.record({ type: fc.constant('exampleLoaded'), example: fc.constantFrom(...EXAMPLE_IDS) }),
    fc.record({ type: fc.constant('exampleAdded'), view, example: maybe(fc.constantFrom<unknown>(...EXAMPLE_IDS, 'nope', null)), edition: maybe(fc.constantFrom<unknown>(1, 2, null, '1')) }).map(strip),
    // A SysML view moved into a box (SysML 8/10): a plain workspace has none, so nothing moves.
    fc.record({ type: fc.constant('viewMoved'), view, into: maybe(fc.oneof(object, fc.constantFrom<unknown>(null, 3))) }).map(strip),
    // A view drawn in C4 or in no notation (J93); the others of UML and SysML, and what is none.
    fc.record({ type: fc.constant('viewNotationSet'), view, notation: maybe(fc.constantFrom<unknown>('c4', 'c4', 'c4', 'umlClass', 'sysmlGeneral', 'bogus', 3, null)) }).map(strip),
    ...onDrawings(ws, object, name),
    ...umlOf(ws, view, object, name, connection),
    ...sysmlOf(ws, view, object, name, connection),
  ]
}

/**
 * Changes on the drawings of an interaction (J107, J112, J115) and their lifelines, which the
 * keeper after every change keeps alike: a card taken off one, a box deleted, one put on or added,
 * a line its message goes along deleted, a view of it deleted or copied. None without a drawing.
 */
function onDrawings(ws: Workspace, object: fc.Arbitrary<string>, name: fc.Arbitrary<string>): fc.Arbitrary<object>[] {
  const drawings = ws.views.filter((v) => v.interaction !== undefined).map((v) => v.id)
  if (drawings.length === 0) return []
  const drawing = fc.constantFrom(...drawings)
  const cards = [...new Set(ws.views.filter((v) => v.interaction !== undefined).flatMap((v) => Object.keys(v.positions)))]
  const lifeline = cards.length > 0 ? fc.oneof({ arbitrary: fc.constantFrom(...cards), weight: 3 }, { arbitrary: object, weight: 1 }) : object
  const along = Object.values(ws.interactions ?? {}).flatMap((i) => JSON.stringify(i.fragments).match(/"connection":"[^"]*"/g) ?? []).map((said) => said.slice(14, -1))
  const connection = fc.constantFrom(...along, ...ws.model.connections.slice(0, 3).map((c) => c.id), 'gone')
  return [
    fc.record({ type: fc.constant('cardsRemoved'), view: drawing, objects: fc.array(lifeline, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('objectsRemoved'), objects: fc.array(lifeline, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('objectPlaced'), view: drawing, object }),
    fc.record({ type: fc.constant('objectAdded'), view: drawing, kind: fc.constantFrom('box', 'person', 'component'), name }),
    fc.record({ type: fc.constant('connectionsRemoved'), connections: fc.array(connection, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('viewRemoved'), view: drawing }),
    fc.record({ type: fc.constant('viewAdded'), view: drawing, name: fc.constantFrom('Copy', ' '), copy: fc.boolean() }),
  ]
}

/**
 * The events of UML (J105 to J116, #42): ports on boxes and on the frame of the view inside one,
 * constraints on boxes and lines, a profile's stereotypes, an interaction opened from a node, a
 * line typed, a box made a pseudostate, a view drawn in a notation of UML. Aimed at the UML of `ws`.
 */
function umlOf(ws: Workspace, view: fc.Arbitrary<string>, object: fc.Arbitrary<string>, name: fc.Arbitrary<string>, connection: fc.Arbitrary<string>): fc.Arbitrary<object>[] {
  const modelled = ws.model.objects.filter((o) => o.uml)
  const ports = modelled.filter((o) => o.uml?.metaclass === 'Port')
  // The boxes ports stand on, the ports themselves, and the views inside the boxes with ports.
  const owners = [...new Set(ports.flatMap((p) => (p.parent ? [p.parent] : [])))]
  const umlObject = fc.oneof({ arbitrary: fc.constantFrom(...owners, ...ports.map((p) => p.id), ...modelled.slice(0, 6).map((o) => o.id), 'a', 'a2'), weight: 2 }, { arbitrary: object, weight: 2 })
  // Mostly the views there are, the Overview first; the views inside boxes with ports, opened or not.
  const umlView = fc.oneof(
    { arbitrary: fc.constantFrom(...ws.views.slice(0, 4).map((v) => v.id), 'landscape'), weight: 3 },
    { arbitrary: fc.constantFrom(...owners.map((o) => `inside-${o}`), 'inside-a'), weight: 1 },
    { arbitrary: view, weight: 1 },
  )
  const nodes = modelled.filter((o) => o.uml?.metaclass === 'InteractionUse' || o.uml?.metaclass === 'Interaction').map((o) => o.id)
  // What opens onto an interaction: its nodes, and a box or two a log makes one.
  const opener = fc.constantFrom(...nodes, ...ws.model.objects.slice(0, 2).map((o) => o.id), 'a')
  const umlLine = fc.oneof({ arbitrary: fc.constantFrom(...ws.model.connections.filter((c) => c.uml).slice(0, 4).map((c) => c.id), 'c1'), weight: 1 }, { arbitrary: connection, weight: 2 })
  const profile = fc.oneof(fc.constantFrom('Shop', ' Shop ', 'Other', ...modelled.filter((o) => o.uml?.metaclass === 'Profile').map((o) => o.name)), awkward)
  const notation = fc.constantFrom<unknown>('umlClass', 'umlState', 'umlActivity', 'umlComponent', 'umlCompositeStructure', 'umlDeployment', 'umlPackage', 'umlProfile', 'umlTiming', 'umlInteractionOverview', 'c4')
  return [
    fc.record({ type: fc.constant('portAdded'), view: umlView, object: umlObject, name: fc.oneof(fc.constantFrom('p', 'in', ' out '), name), uml: maybe(umlElement), at: maybe(place) }).map(strip),
    fc.record({ type: fc.constant('portAdded'), view: umlView, object: umlObject, name: fc.constantFrom('p', 'q') }),
    fc.record({ type: fc.constant('constraintAdded'), view: umlView, object: umlObject, specification: ocl, name: maybe(fc.oneof(fc.constantFrom('named', ' '), awkward)), at: maybe(place) }).map(strip),
    fc.record({ type: fc.constant('constraintAdded'), view: umlView, connection: umlLine, specification: ocl, name: maybe(fc.constantFrom('named', ' ', '')), at: maybe(place) }).map(strip),
    fc
      .record({
        type: fc.constant('stereotypeDefined'),
        profile,
        stereotype: fc.oneof(fc.constantFrom('Entity', '«Entity»', ' Entity ', 'Audited'), awkward),
        extends: fc.oneof(fc.array(fc.constantFrom<unknown>('Class', 'Component', 'Class', ' Class ', '', 3), { maxLength: 3 }), fc.constantFrom<unknown>('Class', null)),
        tags: maybe(fc.oneof(fc.array(attribute, { maxLength: 2 }), fc.constantFrom<unknown>('x'))),
      })
      .map(strip),
    fc
      .record({
        type: fc.constant('interactionOpened'),
        view: umlView,
        name: fc.oneof(fc.constantFrom('Checkout', ' '), awkward),
        object: maybe(fc.oneof({ arbitrary: opener, weight: 3 }, { arbitrary: umlObject, weight: 1 })),
        interaction: maybe(fc.constantFrom<unknown>(...Object.keys(ws.interactions ?? {}), 'i1', 'nope', 3)),
      })
      .map(strip),
    // A box made a node that opens onto an interaction: the one it names, or a new one the first time.
    fc.record({
      type: fc.constant('objectEdited'),
      object: opener,
      name,
      details: fc.record({ uml: fc.record({ metaclass: fc.constantFrom('InteractionUse', 'Interaction'), interaction: maybe(fc.constantFrom<unknown>(...Object.keys(ws.interactions ?? {}), 'i1', 'nope')) }).map(strip) }),
    }),
    // A box made such a node and opened at once, on a view it is on or not: two steps in a row.
    fc
      .tuple(opener, fc.constantFrom('InteractionUse', 'Interaction'), fc.oneof({ arbitrary: fc.constantFrom(...ws.views.slice(0, 3).map((v) => v.id)), weight: 3 }, { arbitrary: umlView, weight: 1 }))
      .map(([id, metaclass, on]) => [
        { type: 'objectEdited', object: id, name: 'Pay', details: { uml: { metaclass } } },
        { type: 'interactionOpened', view: on, name: 'Pay', object: id },
      ]),
    fc.record({ type: fc.constant('connectionTyped'), connection: umlLine, uml: maybe(umlConnection) }).map(strip),
    fc.record({ type: fc.constant('connected'), view: umlView, from: umlObject, to: umlObject, label: maybe(fc.constantFrom('pay', ' ')), uml: umlConnection }).map(strip),
    fc
      .record({
        type: fc.constant('objectKindChanged'),
        object: umlObject,
        kind: fc.constantFrom('box', 'component', 'code', 'container'),
        shape: maybe(fc.constantFrom<unknown>('stickyNote', 'cylinder', null)),
        uml: maybe(fc.oneof({ arbitrary: fc.constantFrom<unknown>('Class', 'State', 'Pseudostate', 'Pseudostate', 'FinalState', 'Port', 'Component', 'Node', 'Package', 'Bogus'), weight: 6 }, { arbitrary: umlElement, weight: 1 })),
        pseudostate: maybe(fc.constantFrom<unknown>('initial', 'fork', 'join', 'choice', 'bogus', null)),
      })
      .map(strip),
    fc.record({ type: fc.constant('objectAdded'), view: umlView, kind: fc.constantFrom('box', 'component', 'code'), name, details: fc.record({ uml: umlElement }), at: maybe(place) }).map(strip),
    fc.record({ type: fc.constant('objectEdited'), object: umlObject, name, details: fc.record({ uml: umlElement, description: maybe(fc.constantFrom('', 'Pays')) }).map(strip) }),
    fc.record({ type: fc.constant('objectsMoved'), view: umlView, moves: fc.array(fc.record({ object: umlObject, to: place }), { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('cardResized'), view: umlView, object: umlObject, size, to: maybe(place) }).map(strip),
    fc.record({ type: fc.constant('objectsRemoved'), objects: fc.array(umlObject, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('cardsLeftOff'), view: umlView, objects: fc.array(umlObject, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('viewAdded'), view: umlView, name: fc.constantFrom('Inside', ' ') }),
    fc.record({ type: fc.constant('viewNotationSet'), view: umlView, notation: maybe(notation) }).map(strip),
  ]
}

/**
 * The events of SysML v2 on boxes and lines (SysML 1/10, 4/10, 6/10, J152): boxes added, edited
 * and made another kind with SysML data, pins on the frame of an action's view, part usages typed
 * so they get copies of what their defs own, lines drawn and typed. Aimed at the SysML of `ws`.
 */
function sysmlOf(ws: Workspace, view: fc.Arbitrary<string>, object: fc.Arbitrary<string>, name: fc.Arbitrary<string>, connection: fc.Arbitrary<string>): fc.Arbitrary<object>[] {
  const modelled = ws.model.objects.filter((o) => o.sysml)
  const defs = modelled.filter((o) => o.sysml?.metaclass === 'PartDefinition')
  const usages = modelled.filter((o) => o.sysml?.metaclass === 'PartUsage')
  const copies = modelled.filter((o) => o.sysml?.inherited !== undefined)
  // The defs, their parts and ports, the usages typed by them and their copies, the actions with pins.
  const known = [...defs, ...usages, ...copies.slice(0, 6), ...modelled.slice(0, 8)].map((o) => o.id)
  const sysmlObject = fc.oneof({ arbitrary: fc.constantFrom(...known, 'a', 'Engine'), weight: 3 }, { arbitrary: object, weight: 1 })
  const owners = [...new Set(modelled.filter((o) => o.sysml?.metaclass !== 'PortUsage').slice(0, 8).map((o) => o.id))]
  const sysmlView = fc.oneof(
    { arbitrary: fc.constantFrom(...ws.views.slice(0, 4).map((v) => v.id), 'landscape'), weight: 3 },
    { arbitrary: fc.constantFrom(...owners.map((o) => `inside-${o}`), 'inside-a'), weight: 2 },
    { arbitrary: view, weight: 1 },
  )
  const typeOf = fc.oneof({ arbitrary: fc.constantFrom(...defs.map((d) => d.name), 'Engine'), weight: 2 }, { arbitrary: sysmlText, weight: 1 })
  // The SysML views (SysML 8/10), and the next two a log adds.
  const numbered = Math.max(0, ...ws.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0)))
  const sysmlViews = fc.oneof(
    { arbitrary: fc.constantFrom(...ws.views.filter((v) => v.sysml).slice(0, 4).map((v) => v.id), `view-${numbered + 1}`, `view-${numbered + 2}`), weight: 4 },
    { arbitrary: view, weight: 1 },
  )
  const texts = (...said: string[]) => fc.oneof({ arbitrary: fc.array(fc.constantFrom(...said, ' ', 'a\nb'), { maxLength: 3 }), weight: 5 }, { arbitrary: fc.constantFrom<unknown>('x', null, [3]), weight: 1 })
  const named = (...said: unknown[]) => fc.constantFrom<unknown>(...said, '', ' ', 'a\n b', 3)
  const viewType = named('PartsView', 'StandardViewDefinitions::InterconnectionView', 'sv', "'gv'", ' iv ', 'afv', 'constructor', 'a-b')
  const viewRender = named('asTreeDiagram', 'Views::asInterconnectionDiagram', "Views::'asTreeDiagram'", '__proto__', 'toString', 'asX')
  const undecided = fc.oneof(
    { arbitrary: fc.array(fc.constantFrom<unknown>({ box: 'Engine', filter: '@SysML::PartUsage', why: 'no type' }, { box: ' ', filter: 'f', why: 'w' }, { why: 'w', box: 'Car', filter: 'f', more: 1 }, 'x'), { maxLength: 2 }), weight: 4 },
    { arbitrary: fc.constantFrom<unknown>(null, 'ab', 3), weight: 1 },
  )
  const viewData = fc.oneof(
    {
      arbitrary: fc
        .record({
          metaclass: fc.constantFrom<unknown>('ViewUsage', 'ViewUsage', 'ViewDefinition', 'Bogus'),
          type: maybe(viewType),
          render: maybe(viewRender),
          filters: maybe(texts('@SysML::PartUsage', ' @SysML::PortUsage ')),
          viewpoints: maybe(texts('satisfy requirement s : Structure;')),
          doc: maybe(named(' Shows the parts ')),
          aliases: maybe(texts('Eng for Car::engine')),
          unmapped: maybe(texts(' comment /* kept */')),
          origin: maybe(fc.constantFrom<unknown>({ source: 's1', path: [0, 2], qualifiedName: 'P::v' }, { source: 's1', path: [] }, { source: ' ', path: [0] }, { source: 's1', path: [0.5] }, { source: 's1', path: [0], qualifiedName: null }, 'x')),
          within: maybe(fc.oneof(sysmlViews, named())),
          moved: maybe(fc.constantFrom<unknown>(true, false, 'yes')),
          undecided: maybe(undecided),
        })
        .map(strip),
      weight: 8,
    },
    { arbitrary: fc.constantFrom<unknown>(null, 3, 'ViewUsage', []), weight: 1 },
  )
  const viewChange = fc.oneof(
    {
      arbitrary: fc
        .record({
          filters: maybe(texts('@SysML::PartUsage', '@SysML::PortUsage')),
          viewpoints: maybe(texts('satisfy requirement s : Structure;')),
          aliases: maybe(texts('Eng for Car::engine')),
          type: maybe(fc.oneof(viewType, fc.constant(null))),
          render: maybe(fc.oneof(viewRender, fc.constant(null))),
          doc: maybe(fc.oneof(named(' Now this '), fc.constant(null))),
          metaclass: maybe(fc.constantFrom<unknown>('ViewUsage', 'ViewDefinition', 'ViewDefinition', 'Bogus', null)),
        })
        .map(strip),
      weight: 8,
    },
    { arbitrary: fc.constantFrom<unknown>(null, 3, 'x'), weight: 1 },
  )
  const filtered = fc.oneof(
    { arbitrary: fc.record({ shown: fc.oneof({ arbitrary: fc.array(sysmlObject, { maxLength: 4 }), weight: 6 }, { arbitrary: fc.constantFrom<unknown>(null, 'x', [3]), weight: 1 }), undecided: maybe(undecided) }).map(strip), weight: 6 },
    { arbitrary: fc.constantFrom<unknown>(null, 3, []), weight: 1 },
  )
  const sysmlLine = fc.oneof({ arbitrary: fc.constantFrom(...ws.model.connections.filter((c) => c.sysml).slice(0, 6).map((c) => c.id), 'c1'), weight: 2 }, { arbitrary: connection, weight: 1 })
  return [
    fc.record({ type: fc.constant('objectAdded'), view: sysmlView, kind: fc.constantFrom('box', 'component'), name: fc.oneof(fc.constantFrom('send', 'perform action', 'intake', 'piston one'), name), details: fc.record({ sysml: sysmlElement }), at: maybe(place) }).map(strip),
    // A part typed by a def: it gets copies of what the def owns.
    fc.record({ type: fc.constant('objectAdded'), view: sysmlView, kind: fc.constant('box'), name: fc.constantFrom('engine', 'intake', 'other'), details: fc.record({ sysml: fc.record({ metaclass: fc.constant('PartUsage'), type: typeOf }) }) }),
    // A pin on an action's frame, in or out.
    fc.record({ type: fc.constant('objectAdded'), view: sysmlView, kind: fc.constant('box'), name, details: fc.record({ sysml: fc.record({ metaclass: fc.constantFrom('AttributeUsage', 'ItemUsage'), isParameter: fc.constant(true), direction: fc.constantFrom('in', 'out', 'inout') }) }) }),
    fc.record({ type: fc.constant('objectEdited'), object: sysmlObject, name: fc.oneof(fc.constantFrom('engine', 'Engine'), name), details: fc.record({ sysml: fc.oneof({ arbitrary: sysmlElement, weight: 6 }, { arbitrary: fc.constant(null), weight: 1 }), description: maybe(fc.constantFrom('', 'Runs')) }).map(strip) }),
    fc.record({ type: fc.constant('objectEdited'), object: sysmlObject, name: fc.constantFrom('engine', 'spare'), details: fc.record({ sysml: fc.record({ metaclass: fc.constant('PartUsage'), type: typeOf }) }) }),
    fc
      .record({
        type: fc.constant('objectKindChanged'),
        object: sysmlObject,
        kind: fc.constantFrom('box', 'component'),
        shape: maybe(fc.constantFrom<unknown>('stickyNote', 'folder', null)),
        sysml: maybe(fc.constantFrom<unknown>('PartDefinition', 'PartUsage', 'PortUsage', 'PortUsage', 'Package', 'ActionUsage', 'ConnectionUsage', 'StartNode', 'Bogus', null)),
        uml: maybe(fc.constantFrom<unknown>('Class', 'Port')),
      })
      .map(strip),
    fc.record({ type: fc.constant('connected'), view: sysmlView, from: sysmlObject, to: sysmlObject, label: maybe(fc.constantFrom('flows', ' ')), technology: maybe(fc.constantFrom('wire')), sysml: sysmlConnection }).map(strip),
    fc.record({ type: fc.constant('connectionTyped'), connection: sysmlLine, sysml: fc.oneof({ arbitrary: sysmlConnection, weight: 4 }, { arbitrary: fc.constant(null), weight: 1 }), uml: maybe(fc.constantFrom<unknown>({ metaclass: 'Dependency' })) }).map(strip),
    fc.record({ type: fc.constant('objectsRemoved'), objects: fc.array(sysmlObject, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('objectMovedInto'), object: sysmlObject, into: maybe(sysmlObject) }).map(strip),
    fc.record({ type: fc.constant('objectRenamed'), object: sysmlObject, name: fc.oneof(fc.constantFrom('Engine', 'intake', 'Car'), name) }),
    fc.record({ type: fc.constant('objectPlaced'), view: sysmlView, object: sysmlObject }),
    // SysML views (SysML 8/10): one added with its data and what it exposes, its data edited (with
    // what its filters say of its boxes), one moved into another box with the views inside it.
    fc
      .record({
        type: fc.constant('viewAdded'),
        view: sysmlView,
        name: fc.oneof(fc.constantFrom('Parts', ' Wiring '), name),
        copy: fc.boolean(),
        sysml: maybe(viewData),
        expose: maybe(fc.oneof({ arbitrary: fc.array(sysmlObject, { maxLength: 3 }), weight: 6 }, { arbitrary: fc.constantFrom<unknown>(null, 'x', [3]), weight: 1 })),
      })
      .map(strip),
    fc.record({ type: fc.constant('viewSysmlSet'), view: sysmlViews, sysml: viewChange, filtered: maybe(filtered) }).map(strip),
    fc.record({ type: fc.constant('viewMoved'), view: sysmlViews, into: maybe(fc.oneof({ arbitrary: sysmlObject, weight: 5 }, { arbitrary: fc.constantFrom<unknown>(null, 3, 'landscape'), weight: 1 })) }).map(strip),
    // Few starts have a SysML view: one added, then edited or moved, in a row.
    fc.tuple(fc.constantFrom(...ws.views.slice(0, 3).map((v) => v.id)), viewData, fc.array(sysmlObject, { maxLength: 3 })).chain(([on, sysml, expose]) => {
      const added = { type: 'viewAdded', view: on, name: 'Parts', copy: false, sysml, expose }
      const made = `view-${numbered + 1}`
      return fc.oneof(
        fc.record({ type: fc.constant('viewSysmlSet'), view: fc.constant(made), sysml: viewChange, filtered: maybe(filtered) }).map((edit) => [added, strip(edit)]),
        fc.record({ type: fc.constant('viewMoved'), view: fc.constant(made), into: maybe(sysmlObject) }).map((move) => [added, strip(move)]),
      )
    }),
    fc.record({ type: fc.constant('objectsMoved'), view: sysmlView, moves: fc.array(fc.record({ object: sysmlObject, to: place }), { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('cardResized'), view: sysmlView, object: sysmlObject, size, to: maybe(place) }).map(strip),
    fc.record({ type: fc.constant('cardsLeftOff'), view: sysmlView, objects: fc.array(sysmlObject, { minLength: 1, maxLength: 2 }) }),
    fc.record({ type: fc.constant('cardShownAgain'), view: sysmlView, object: sysmlObject }),
    fc.record({ type: fc.constant('objectsCopied'), view: sysmlView, copies: fc.array(fc.record({ object: sysmlObject }), { minLength: 1, maxLength: 1 }) }),
    fc.record({ type: fc.constant('viewNotationSet'), view: sysmlView, notation: maybe(fc.constantFrom<unknown>('sysmlGeneral', 'sysmlActionFlow', 'sysmlStateTransition', 'sysmlInterconnection', 'c4')) }).map(strip),
    fc.record({ type: fc.constant('connectionsRemoved'), connections: fc.array(sysmlLine, { minLength: 1, maxLength: 2 }) }),
  ]
}

const TEAMS = [
  { workspace: 'team-0', name: 'Payments team' },
  { workspace: 'team-1', name: 'Retail team' },
  { workspace: 'team-2', name: 'Fleet team' },
]

/** What the plain starts give a landscape (J99), as `landscapeOf` reads them, each as one of the teams. */
const LANDSCAPES = plainStarts
  .slice(0, 12)
  .map((start) => {
    const team = TEAMS[numberOf(JSON.stringify(start)) % 3]!
    return landscapeOf(start, team.workspace, team.name)
  })
  .filter((source) => source.boxes.length > 0)
const landscape = fromAll(LANDSCAPES)

/**
 * Sources gathered onto the Overview (J99): the starts' landscapes, this workspace's own, and
 * made-up ones of three teams that keep their ids from one gathering to the next, so that boxes
 * are linked, found by their names, added, renamed, held as external and let go.
 */
function gatheredOf(ws: Workspace): fc.Arbitrary<object>[] {
  const named = ws.model.objects.filter((o) => o.parent === undefined).slice(0, 6).map((o) => o.name)
  const names = [...named, ...named.map((n) => ` ${n.toUpperCase()} `), 'Shop', ' shop ', 'Shop  front', 'shop front', '1st', '__proto__', 'Café', 'a-b']
  const often = <T>(good: fc.Arbitrary<T>, odd: unknown[]) => fc.oneof({ arbitrary: good, weight: 20 }, { arbitrary: fc.constantFrom<unknown>(...odd), weight: 1 })
  const boxId = fc.constantFrom('p1', 'p2', 's1', 's2', 's3')
  const box = fc
    .record({
      id: often(boxId, [' ', 3]),
      kind: often(fc.constantFrom('person', 'softwareSystem'), ['container', null]),
      name: often(fc.constantFrom(...names), ['', ' ', null]),
      description: maybe(often(fc.constantFrom('Sells books', ' ', ' Pays ', ''), [3])),
      external: maybe(fc.constantFrom<unknown>(true, true, true, false, 1, '', 'yes')),
    })
    .map(strip)
  const relationship = fc
    .record({
      from: often(boxId, ['']),
      to: often(boxId, ['']),
      label: maybe(often(fc.constantFrom('Pays', ' pays ', 'Reads', ''), [3])),
      technology: maybe(often(fc.constantFrom('HTTPS', ' ', ' JSON '), [null])),
    })
    .map(strip)
  const made = fc
    .record({
      team: fc.constantFrom(...TEAMS),
      name: fc.constantFrom<string | undefined>(undefined, undefined, undefined, 'Renamed team'),
      boxes: fc.array(box, { maxLength: 4 }),
      relationships: fc.array(relationship, { maxLength: 4 }),
    })
    .map(({ team, name, boxes, relationships }) => ({ workspace: team.workspace, name: name ?? team.name, boxes, relationships }))
  const own = TEAMS.map((team) => landscapeOf(ws, team.workspace, team.name))
  const source = fc.oneof(
    { arbitrary: made, weight: 30 },
    { arbitrary: landscape, weight: 12 },
    { arbitrary: fc.constantFrom(...own), weight: 3 },
    // What the gathered snapshots were gathered from, again as it was.
    { arbitrary: fc.constant(TEAM_0), weight: 10 },
    { arbitrary: fc.constantFrom<unknown>(null, { workspace: 'team-0' }, { workspace: ' ', name: 'x', boxes: [], relationships: [] }), weight: 5 },
  )
  const view = fc.oneof({ arbitrary: fc.constant('landscape'), weight: 6 }, { arbitrary: fc.constantFrom(...ws.views.map((v) => v.id), 'inside-a', 'nope'), weight: 1 })
  return [
    fc
      .record({
        type: fc.constant('workspacesGathered'),
        view,
        sources: fc.oneof({ arbitrary: fc.array(source, { maxLength: 3 }), weight: 12 }, { arbitrary: fc.constantFrom<unknown>(null, 'x', {}), weight: 1 }),
        update: maybe(fc.constant(true)),
      })
      .map(strip),
  ]
}

/** Diagrams as the exports write them: of the views of the plain starts, those of UML and SysML too, with and without what the canvas draws. */
const EXPORTED: object[] = [...plainStarts.slice(0, 16), ...plainStarts.filter((ws) => umlish(ws) + sysmlish(ws) > 0).slice(0, 24)].flatMap((start) =>
  start.views.slice(0, 3).flatMap((v) => {
    const made: object[] = []
    for (const write of [diagramOfView, viewToDiagram]) {
      try {
        made.push(JSON.parse(JSON.stringify(write(start, v.id))) as object)
      } catch {
        // A view the export refuses (a flow) gives none.
      }
    }
    return made
  }),
)
const exported = fromAll(EXPORTED)

/** Where an import wants the cards of a diagram: none, apart, on top of each other, sized, or not points at all. */
function placesFor(ids: string[]): fc.Arbitrary<unknown> {
  const apartFrom = (i: number) => ({ x: 40 + (i % 4) * 400, y: 600 + Math.floor(i / 4) * 300 })
  return fc.oneof(
    { arbitrary: fc.constant(undefined), weight: 3 },
    { arbitrary: fc.constant(Object.fromEntries(ids.map((id, i) => [id, apartFrom(i)]))), weight: 3 },
    { arbitrary: fc.constant(Object.fromEntries(ids.map((id) => [id, { x: 40, y: 40 }]))), weight: 2 },
    // Some placed and some not: the ports a file places nowhere go beside those it does.
    { arbitrary: fc.constant(Object.fromEntries(ids.flatMap((id, i) => (i % 2 === 0 ? [[id, apartFrom(i)]] : [])))), weight: 2 },
    { arbitrary: fc.constant(Object.fromEntries(ids.map((id, i) => [id, { ...apartFrom(i), width: 300, height: 90 + i }]))), weight: 2 },
    { arbitrary: fc.constant(Object.fromEntries(ids.map((id, i) => [id, { ...apartFrom(i), width: -1, height: 'x' }]))), weight: 1 },
    { arbitrary: fc.constantFrom<unknown>({ a: { x: '1', y: 2 } }, null, [], { a: 3 }), weight: 1 },
  )
}

/**
 * Diagrams brought onto a view (`diagramImported`): those the exports write of the plain starts,
 * and made-up ones with boxes inside others, a boundary, frames in frames, sticky notes stuck on
 * cards, tables, icons and the odd thing `validateDiagram` refuses; at places, as drawn or not.
 */
/** Imports onto `ws`; with `only`, texts of SysML or deployment diagrams onto that one view of it. */
function importsOf(ws: Workspace, only?: { onto: string; of: 'texts' | 'deployments' }): fc.Arbitrary<object>[] {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const elementId = fc.oneof({ arbitrary: fc.constantFrom(...ids), weight: 20 }, { arbitrary: fc.constantFrom('1st', 'toString', 'B'), weight: 1 })
  const element = fc
    .record({
      id: elementId,
      kind: fc.oneof({ arbitrary: fc.constantFrom('softwareSystem', 'container', 'component', 'person', 'box', 'deploymentNode'), weight: 20 }, { arbitrary: fc.constantFrom<unknown>('bogus', 3), weight: 1 }),
      name: fc.oneof({ arbitrary: fc.constantFrom('Shop', ' Shop ', 'API', 'DB', 'Web App', ...ws.model.objects.slice(0, 3).map((o) => o.name)), weight: 12 }, { arbitrary: fc.constantFrom(' ', ''), weight: 1 }),
      description: maybe(fc.constantFrom('Sells', '', ' x ')),
      technology: maybe(fc.constantFrom('Go', '')),
      external: maybe(fc.constantFrom<unknown>(true, false, 'yes')),
      shape: maybe(fc.oneof({ arbitrary: fc.constantFrom('cylinder', 'table', 'stickyNote', 'queue'), weight: 8 }, { arbitrary: fc.constantFrom<unknown>('bogus', 3), weight: 1 })),
      columns: maybe(fc.constantFrom<unknown>([{ name: 'id', type: 'int', key: 'primary' }, { name: 'name' }], [{ name: ' ' }], [{ name: 'id', extra: 1 }])),
      inside: maybe(fc.oneof({ arbitrary: fc.constantFrom(...ids), weight: 8 }, { arbitrary: fc.constantFrom<unknown>('nope', 3), weight: 1 })),
      attachedTo: maybe(fc.constantFrom(...ids, 'nope')),
      fill: maybe(fc.constantFrom<unknown>('yellow', 'red', 'bogus')),
      icons: maybe(fc.constantFrom<unknown>(['postgresql'], ['postgresql', 'postgresql'], ['Bad'], [], 'x')),
      instances: maybe(fc.constantFrom<unknown>('3', '1..10', ' 3', 'x[')),
    })
    .map(strip)
  // Most elements plain: the extras one at a time.
  const plainer = element.map((e) => {
    const { columns, attachedTo, icons, instances, inside, fill, ...rest } = e as Record<string, unknown>
    const pickOne = [columns, attachedTo, icons, instances, inside, fill]
    const which = (String(rest.name).length + String(rest.id).charCodeAt(0)) % 9
    const keys = ['columns', 'attachedTo', 'icons', 'instances', 'inside', 'fill']
    return which < 6 && pickOne[which] !== undefined ? { ...rest, [keys[which]!]: pickOne[which] } : rest
  })
  const relationship = fc
    .record({
      from: fc.constantFrom(...ids, 'B', 'nope'),
      to: fc.constantFrom(...ids, 'B'),
      label: maybe(fc.constantFrom('Uses', '', ' Reads ')),
      technology: maybe(fc.constantFrom('HTTPS', '')),
      colour: maybe(fc.constantFrom<unknown>('red', 'bogus')),
      line: maybe(fc.constantFrom<unknown>('dashed', 'bogus')),
    })
    .map(strip)
  const made = fc
    .record({
      level: fc.constantFrom('container', 'component', 'context', 'deployment'),
      elements: fc.oneof(
        { arbitrary: fc.uniqueArray(plainer, { selector: (e) => (e as { id: unknown }).id, maxLength: 5 }), weight: 8 },
        { arbitrary: fc.array(element, { maxLength: 4 }), weight: 1 },
      ),
      relationships: fc.array(relationship, { maxLength: 4 }),
      inBoundary: maybe(fc.tuple(fc.constantFrom('softwareSystem', 'container', 'person'), fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }), fc.constantFrom('Shop', 'Inner Shop'))),
      framed: maybe(
        fc.tuple(
          fc.constantFrom(['g1', 'g2'], ['f1', 'f2'], ['g1', 'g1'], ['g7', 'g2']),
          fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
          fc.constantFrom<unknown>(undefined, 'awsVpc', 'bogus'),
          fc.boolean(),
        ),
      ),
      enclosed: fc.constantFrom(false, false, false, true),
    })
    .map(({ level, elements, relationships, inBoundary, framed, enclosed }) => {
      const elementIds = (elements as { id: unknown }[]).map((e) => e.id).filter((id): id is string => typeof id === 'string')
      const boundary = inBoundary && {
        id: 'B',
        kind: inBoundary[0],
        name: inBoundary[2],
        members: elementIds.filter((_, i) => inBoundary[1][i]),
      }
      const frames =
        framed &&
        framed[0].map((id, n) => ({
          id,
          name: n === 0 ? 'VPC' : 'Subnet',
          members: elementIds.filter((_, i) => framed[1][i] === (n === 0)),
          ...(n === 1 && framed[3] && { parent: framed[0][0] }),
          ...(framed[2] !== undefined && { style: framed[2] }),
        }))
      const outside = boundary ? elementIds.filter((id) => !boundary.members.includes(id)).slice(0, 1) : []
      return {
        level,
        elements,
        relationships,
        ...(boundary && { boundary }),
        ...(frames && { frames }),
        ...(enclosed && boundary && { enclosing: { id: 'E', kind: 'softwareSystem', name: 'Around', members: outside } }),
      }
    })
  // Clean ones, which the reference takes: each box inside one before it or none, the relationships
  // between boxes there are.
  const clean = fc
    .record({
      boxes: fc.array(
        fc.record({
          kind: fc.constantFrom('softwareSystem', 'container', 'component', 'person', 'box'),
          name: fc.constantFrom('Shop', 'API', ' DB ', 'Web App', 'Queue', ...ws.model.objects.slice(0, 2).map((o) => o.name)),
          inside: fc.nat({ max: 6 }),
          note: fc.nat({ max: 7 }),
        }),
        { minLength: 1, maxLength: 6 },
      ),
      lines: fc.array(fc.tuple(fc.nat({ max: 5 }), fc.nat({ max: 5 }), maybe(fc.constantFrom('Uses', 'Reads'))), { maxLength: 5 }),
      bounded: fc.option(fc.tuple(fc.constantFrom('softwareSystem', 'container'), fc.nat({ max: 63 })), { nil: undefined }),
      framed: fc.option(fc.nat({ max: 63 }), { nil: undefined }),
    })
    .map(({ boxes, lines, bounded, framed }) => {
      const id = (i: number) => `e${i}`
      const elements = boxes.map((box, i) => {
        // A sticky note stuck on the card before it, now and then.
        const note = box.note === 0 && i > 0
        return {
          id: id(i),
          kind: note ? 'box' : box.kind,
          name: note ? 'Remember' : box.name,
          ...(note && { shape: 'stickyNote', attachedTo: id(i - 1) }),
          ...(!note && box.kind === 'container' && { technology: 'Go' }),
          ...(!note && box.inside < i && box.inside % 2 === 1 && { inside: id(box.inside) }),
        }
      })
      const outer = elements.filter((e) => !('inside' in e)).map((e) => e.id)
      const pick = (mask: number) => outer.filter((_, i) => (mask >> i) % 2 === 1)
      return {
        level: 'container',
        elements,
        relationships: lines.filter(([a, b]) => a < boxes.length && b < boxes.length).map(([a, b, label]) => ({ from: id(a), to: id(b), ...(label && { label }) })),
        ...(bounded && { boundary: { id: 'B', kind: bounded[0], name: 'Around', members: pick(bounded[1]) } }),
        ...(framed !== undefined && { frames: [{ id: 'g1', name: 'Zone', members: pick(framed) }] }),
      }
    })
  // Made-up ones of UML and SysML (#108): boxes of either, ports stuck on the box before them,
  // the regions of a state, the switch of the box around a view, lines of either with the
  // constraints on them, a notation, a boundary in UML; now and then what `validateDiagram` refuses.
  const UML_BOXES = [
    { metaclass: 'Class', attributes: [{ name: 'id', type: 'int' }] },
    { metaclass: 'Component', provided: ['IOrder'] },
    { metaclass: 'State' },
    { metaclass: 'Pseudostate', kind: 'initial' },
    { metaclass: 'Constraint', specification: 'inv: total >= 0' },
    { metaclass: 'Constraint', specification: 'inv: paid' },
    { metaclass: 'Interaction', interaction: 'interaction-1' },
  ]
  const SYSML_BOXES = [
    { metaclass: 'PartDefinition' },
    { metaclass: 'PartUsage', type: 'Engine' },
    { metaclass: 'ActionUsage' },
    { metaclass: 'ItemUsage', isParameter: true, direction: 'in' },
    { metaclass: 'ItemUsage', isParameter: true, direction: 'out' },
  ]
  const PORTS = [{ uml: { metaclass: 'Port' } }, { sysml: { metaclass: 'PortUsage' } }, { sysml: { metaclass: 'PortUsage', type: 'Fuel' }, uml: { metaclass: 'Port', type: 'Fuel' } }, { sysml: { metaclass: 'ItemUsage', isParameter: true, direction: 'out' } }, { sysml: { metaclass: 'AttributeUsage', isParameter: true, direction: 'in' } }]
  const LINES = [
    { uml: { metaclass: 'Association' } },
    { uml: { metaclass: 'Transition', trigger: 'go', guard: 'x > 1' } },
    { uml: { metaclass: 'Connector', kind: 'assembly' } },
    { sysml: { metaclass: 'ConnectionUsage' } },
    { sysml: { metaclass: 'FlowUsage', item: 'Fuel' } },
    { sysml: { metaclass: 'Specialization' } },
    { sysml: { metaclass: 'Succession', guard: 'ok' } },
    {},
  ]
  /** One thing `validateDiagram` refuses, put into a diagram of these. */
  const FAULTS: ((d: { elements: Record<string, unknown>[]; relationships: Record<string, unknown>[] } & Record<string, unknown>) => void)[] = [
    (d) => (d.elements[0]!.uml = { metaclass: 'Bogus' }),
    (d) => (d.elements[0]!.uml = { metaclass: 'Class', kind: 'initial' }),
    (d) => (d.elements[0]!.uml = { metaclass: 'Constraint', specification: 'x', connection: 'c1' }),
    (d) => (d.elements[0]!.sysml = { metaclass: 'PartUsage', shortName: ' ' }),
    (d) => (d.elements[0]!.sysml = { metaclass: 'Nope' }),
    (d) => (d.elements[0]!.region = 'r1'),
    (d) => (d.elements[0]!.viewEnclosing = 'yes'),
    (d) => (d.elements[0]!.attachedTo = d.elements.at(-1)!.id),
    (d) => (d.notation = 'bogus'),
    (d) => d.relationships[0] && (d.relationships[0].uml = { metaclass: 'Association', source: { navigable: 'yes' } }),
    (d) => d.relationships[0] && (d.relationships[0].sysml = { metaclass: 'Specialization', item: 'x' }),
    (d) => d.relationships[0] && (d.relationships[0].constraints = []),
    (d) => d.relationships[0] && (d.relationships[0].constraints = [d.elements[0]!.id]),
    (d) => d.relationships.forEach((r) => (r.constraints = d.elements.filter((e) => (e.uml as { metaclass?: string } | undefined)?.metaclass === 'Constraint').map((e) => e.id))),
  ]
  const modelled = fc
    .record({
      boxes: fc.array(
        fc.record({
          kind: fc.constantFrom('box', 'component', 'container'),
          name: fc.constantFrom('Engine', 'Pump', ' Tank ', 'Idle'),
          data: fc.constantFrom<object>(...UML_BOXES.map((uml) => ({ uml })), ...SYSML_BOXES.map((sysml) => ({ sysml })), {}),
          inside: fc.nat({ max: 6 }),
          port: fc.nat({ max: 7 }),
          region: maybe(fc.constantFrom('r1', 'r2')),
          enclosing: maybe(fc.constantFrom(true, false)),
        }),
        { minLength: 1, maxLength: 7 },
      ),
      lines: fc.array(fc.tuple(fc.nat({ max: 6 }), fc.nat({ max: 6 }), fc.constantFrom(...LINES), fc.boolean()), { maxLength: 6 }),
      notation: maybe(fc.constantFrom<unknown>('umlClass', 'sysmlGeneral', 'umlState', 'sysmlInterconnection')),
      bounded: fc.option(fc.tuple(fc.constantFrom('softwareSystem', 'container'), fc.nat({ max: 63 }), maybe(fc.constantFrom<object>({ metaclass: 'Component' }, { metaclass: 'Bogus' }))), { nil: undefined }),
      fault: fc.nat({ max: 4 * FAULTS.length - 1 }),
    })
    .map(({ boxes, lines, notation, bounded, fault }) => {
      const id = (i: number) => `m${i}`
      // The last box that is no port: the ports after it stick on it, several on one box.
      let owner = -1
      const elements = boxes.map((box, i) => {
        // A port stuck on the box before it, now and then; else a box, inside one before it or none.
        const port = box.port < 3 && owner >= 0
        const inside = !port && box.inside < i && box.inside % 2 === 1
        if (!port) owner = i
        return {
          id: id(i),
          kind: port ? 'box' : box.kind,
          name: port ? `p${i}` : box.name,
          ...(port ? { ...PORTS[(i + box.port) % PORTS.length], attachedTo: id(owner) } : box.data),
          ...(inside && { inside: id(box.inside) }),
          ...(box.region !== undefined && inside && { region: box.region }),
          ...(box.enclosing !== undefined && { viewEnclosing: box.enclosing }),
        } as Record<string, unknown>
      })
      const constraints = elements.filter((e) => (e.uml as { metaclass?: string } | undefined)?.metaclass === 'Constraint').map((e) => e.id)
      const outer = elements.filter((e) => !('inside' in e) && !('attachedTo' in e)).map((e) => e.id as string)
      const made = {
        level: 'component',
        elements,
        relationships: lines
          .filter(([a, b]) => a < boxes.length && b < boxes.length)
          .map(([a, b, data, constrained], n) => ({
            from: id(a),
            to: id(b),
            ...data,
            // The constraints of the diagram on its first line, now and then; on the second too, which is refused.
            ...(constrained && n < 2 && constraints.length > 0 && { constraints }),
          })) as Record<string, unknown>[],
        ...(notation !== undefined && { notation }),
        ...(bounded && { boundary: { id: 'B', kind: bounded[0], name: 'Around', members: outer.filter((_, i) => (bounded[1] >> i) % 2 === 1), ...(bounded[2] && { uml: bounded[2] }) } }),
      }
      // One of four with a fault.
      if (fault < FAULTS.length) FAULTS[fault]!(made)
      return made
    })
  // Deployment diagrams (J91): nodes in nodes, the containers and systems in them named as the
  // start's own now and then (instances of those) or new, relationships the start may have already.
  const containers = ws.model.objects.filter((o) => o.kind === 'container' || o.kind === 'softwareSystem').slice(0, 4)
  const deployed = fc
    .record({
      nodes: fc.array(fc.record({ name: fc.constantFrom('AWS', 'Region', ' EC2 ', 'Pod', ''), inside: fc.nat({ max: 4 }), instances: maybe(fc.constantFrom('3', '1..10')), external: maybe(fc.constant(true)) }), { minLength: 1, maxLength: 4 }),
      boxes: fc.array(
        fc.record({
          // Now and then an instance of a box of the start: its kind and name.
          of: fc.oneof({ arbitrary: fc.constant(-1), weight: 1 }, { arbitrary: fc.nat({ max: 3 }), weight: 2 }),
          kind: fc.constantFrom('container', 'softwareSystem', 'box', 'infrastructureNode', 'component', 'person'),
          name: fc.constantFrom('API', 'Web App', ' DB ', '', ...containers.map((o) => o.name)),
          // In a node, in an earlier box, or on the view.
          node: fc.nat({ max: 5 }),
          inBox: fc.oneof({ arbitrary: fc.constant(false), weight: 4 }, { arbitrary: fc.constant(true), weight: 1 }),
          technology: maybe(fc.constantFrom('Go', 'nginx')),
          more: fc.constantFrom<object>({}, {}, {}, { description: 'Serves' }, { external: true }, { shape: 'cylinder' }, { fill: 'red' }),
        }),
        { maxLength: 5 },
      ),
      lines: fc.array(
        fc.tuple(fc.nat({ max: 8 }), fc.nat({ max: 8 }), maybe(fc.constantFrom('Uses', 'Reads')), maybe(fc.constantFrom('HTTPS', 'SQL')), fc.constantFrom<object>({}, {}, { colour: 'red' }, { line: 'dashed' }), fc.boolean()),
        { maxLength: 5 },
      ),
      // What a deployment diagram has like any other (J91, J187): a boundary, a frame, UML of its
      // boxes, its lines and the view, notes and ports on a box; one diagram in two has none.
      like: fc.option(
        fc.record({
          boundary: fc.option(fc.tuple(fc.constantFrom('softwareSystem', 'container'), fc.nat({ max: 511 }), fc.constantFrom('Cloud', ...containers.map((o) => o.name))), { nil: undefined }),
          framed: fc.option(fc.nat({ max: 511 }), { nil: undefined }),
          notation: maybe(fc.constantFrom('umlDeployment', 'c4')),
          uml: fc.array(fc.constantFrom<object | undefined>(undefined, { metaclass: 'Artifact' }, { metaclass: 'Node', stereotypes: ['Ubuntu'] }, { metaclass: 'Component' }), { minLength: 9, maxLength: 9 }),
          joined: fc.array(fc.constantFrom<object | undefined>(undefined, { metaclass: 'CommunicationPath', source: { multiplicity: '1' } }, { metaclass: 'Deployment' }), { minLength: 10, maxLength: 10 }),
          stuck: fc.array(fc.record({ on: fc.nat({ max: 8 }), port: fc.boolean(), at: fc.nat({ max: 8 }) }), { maxLength: 3 }),
          toBoundary: fc.nat({ max: 8 }),
        }),
        { nil: undefined, freq: 2 },
      ),
    })
    .map(({ nodes, boxes, lines, like }) => {
      const nodeId = (i: number) => `n${i}`
      const elements: Record<string, unknown>[] = [
        ...nodes.map((node, i) => ({ id: nodeId(i), kind: 'deploymentNode', name: node.name, ...(node.inside < i && { inside: nodeId(node.inside) }), ...(node.instances && { instances: node.instances }), ...(node.external && { external: true }) })),
        ...boxes.map((box, i) => {
          const like = box.of >= 0 ? containers[box.of] : undefined
          const inside = box.inBox && i > 0 ? `b${i - 1}` : box.node < nodes.length ? nodeId(box.node) : undefined
          const kind = like?.kind ?? box.kind
          const more = kind === 'person' && 'shape' in box.more ? {} : box.more
          return { id: `b${i}`, kind, name: like?.name ?? box.name, ...(inside && { inside }), ...(box.technology && ['container', 'component', 'infrastructureNode'].includes(kind) && { technology: box.technology }), ...more }
        }),
      ]
      // The boxes first: lines between instances the most.
      const all = [...boxes.map((_, i) => `b${i}`), ...nodes.map((_, i) => nodeId(i))]
      // A line twice now and then, with another technology the second time.
      const relationships = lines
        .filter(([a, b]) => a < all.length && b < all.length)
        .flatMap(([a, b, label, technology, look, twice]) => {
          const one = { from: all[a], to: all[b], ...(label && { label }), ...(technology && { technology }), ...look }
          return twice ? [one, { ...one, technology: 'gRPC' }] : [one]
        })
      if (!like) return { level: 'deployment', elements, relationships }
      const outer = elements.filter((e) => !('inside' in e)).map((e) => e.id as string)
      const pick = (mask: number) => outer.filter((_, i) => (mask >> i) % 2 === 1)
      const boundary = like.boundary && { id: 'B', kind: like.boundary[0], name: like.boundary[2], members: pick(like.boundary[1]) }
      const typed: Record<string, unknown>[] = elements.map((e, i) => ({ ...e, ...(like.uml[i] && e.kind !== 'person' && { uml: like.uml[i] }) }))
      // Each note or port among the boxes, in the box what it is stuck on stands in.
      for (const [i, one] of like.stuck.entries()) {
        const on = elements[one.on % elements.length]!
        const more = { ...(on.inside !== undefined && { inside: on.inside }), attachedTo: on.id }
        typed.splice(one.at % (typed.length + 1), 0, { id: `s${i}`, kind: 'box', name: one.port ? 'http' : 'Nightly', ...more, ...(one.port ? { uml: { metaclass: 'Port' } } : { shape: 'stickyNote' }) })
      }
      return {
        level: 'deployment',
        elements: typed,
        relationships: [
          ...relationships.map((one, i) => ({ ...one, ...(like.joined[i] && { uml: like.joined[i] }) })),
          ...(boundary ? [{ from: all[like.toBoundary % all.length], to: 'B' }] : []),
        ],
        ...(boundary && { boundary }),
        ...(like.framed !== undefined && { frames: [{ id: 'g1', name: 'Zone', members: pick(like.framed) }] }),
        ...(like.notation && { notation: like.notation }),
      }
    })
  // An interaction read from a file (#42, #43): lifelines the boxes of their names, messages, fragments
  // and a ref naming an interaction it brings along, what a timing diagram says; one fault in four.
  const known = ws.model.objects.filter((o) => o.shape !== 'stickyNote').slice(0, 2).map((o) => o.name)
  const interacted = fc
    .record({
      notation: maybe(fc.constantFrom('umlTiming', 'umlCommunication', 'umlSequence', 'sysmlSequence')),
      title: maybe(fc.constantFrom<unknown>('sd Checkout', ' Order ', '', 'sd  ', 'sdk')),
      parts: fc.uniqueArray(fc.constantFrom('Shop', 'Customer', ' Bank ', ...known), { minLength: 1, maxLength: 4 }),
      kinds: fc.constantFrom('person', 'container', 'box'),
      messages: fc.array(fc.record({ from: fc.nat({ max: 3 }), to: fc.nat({ max: 3 }), text: fc.constantFrom('pay()', 'ok', ' ok '), kind: fc.constantFrom('sync', 'async', 'reply'), at: maybe(fc.nat({ max: 9 })), id: fc.constantFrom('m1', 'm7', 'x') }), { maxLength: 5 }),
      fragments: fc.array(fc.record({ operator: fc.constantFrom('alt', 'loop', 'opt', 'ref', 'ref'), covers: maybe(fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 2 })), text: fc.constantFrom('Pay', 'x = Pay(1): ok', 'Refund', 'Checkout'), named: fc.boolean(), inner: fc.boolean() }), { maxLength: 2 }),
      values: fc.array(fc.nat({ max: 3 }), { maxLength: 2 }),
      states: fc.array(fc.record({ lifeline: fc.nat({ max: 3 }), at: fc.nat({ max: 9 }), state: fc.constantFrom('idle', 'busy', ' on ') }), { maxLength: 3 }),
      constraints: fc.array(fc.record({ lifeline: fc.nat({ max: 3 }), from: fc.nat({ max: 9 }), to: maybe(fc.nat({ max: 9 })), text: fc.constantFrom('< 5s', '{d < 3}', ' t < 2 ') }), { maxLength: 2 }),
      referred: fc.array(fc.record({ name: fc.constantFrom('Pay', ' Refund ', ''), sysml: fc.boolean(), owner: maybe(fc.nat({ max: 3 })), parts: fc.uniqueArray(fc.constantFrom('Shop', 'Bank', ...known), { minLength: 1, maxLength: 2 }), message: fc.boolean() }), { maxLength: 2 }),
      fault: fc.oneof({ arbitrary: fc.constant(-1), weight: 3 }, { arbitrary: fc.nat({ max: 9 }), weight: 1 }),
    })
    .map(({ notation, title, parts, kinds, messages, fragments, values, states, constraints, referred, fault }) => {
      const lifeline = (i: number) => `p${i % parts.length}`
      const said = messages.map((m, i) => ({ id: i === 0 ? m.id : `m${i + 1}`, kind: m.kind, from: lifeline(m.from), to: lifeline(m.to), text: m.text, ...(m.at !== undefined && { at: m.at }) }))
      const combined = fragments.map((f, i) => {
        const id = `f${i + 1}`
        const covers = f.covers?.map(lifeline)
        if (f.operator === 'ref') return { id, operator: 'ref', operands: [], text: f.text, ...(f.named && referred.length > 0 && { interaction: 'r0' }), ...(covers && { covers }) }
        return { id, operator: f.operator, operands: [{ ...(f.operator === 'alt' && { guard: 'paid' }), fragments: f.inner ? said.slice(0, 1).map((m) => ({ ...m, id: `${m.id}i${i}` })) : [] }], ...(covers && { covers }) }
      })
      const interaction: Record<string, unknown> = {
        lifelines: parts.map((_, i) => ({ object: lifeline(i), ...(values.includes(i) && { timeline: 'value' }) })),
        fragments: [...said, ...combined],
        ...(states.length > 0 && { stateChanges: states.map((c, i) => ({ id: `s${i + 1}`, lifeline: lifeline(c.lifeline), at: c.at + 10 * i, state: c.state })) }),
        ...(constraints.length > 0 && { timeConstraints: constraints.map((c, i) => ({ id: `c${i + 1}`, lifeline: lifeline(c.lifeline), from: c.from, ...(c.to !== undefined && { to: c.from + c.to }), text: c.text })) }),
      }
      const elements = parts.map((name, i) => ({ id: `p${i}`, kind: kinds, name }))
      const named = Object.fromEntries(
        referred.map((one, i) => [
          `r${i}`,
          {
            name: one.name,
            ...(one.sysml && { notation: 'sysmlSequence' }),
            ...(one.owner !== undefined && one.owner < parts.length && { owner: `p${one.owner}` }),
            boxes: one.parts.map((name, j) => ({ id: `q${j}`, kind: 'box', name })),
            interaction: { lifelines: one.parts.map((_, j) => ({ object: `q${j}` })), fragments: one.message ? [{ id: 'm1', kind: 'sync', from: 'q0', to: `q${one.parts.length - 1}`, text: 'go' }] : [] },
          },
        ]),
      )
      const diagram: Record<string, any> = { level: 'context', elements, relationships: [], interaction, ...(notation && { notation }), ...(title !== undefined && { title }), ...(referred.length > 0 && { referred: named }) }
      // One fault: a lifeline of no element, a message from none, a fragment's id twice, a ref
      // naming an interaction not there, an operand of a ref, a state change at no time; or one
      // more it names with a box twice, a lifeline of a box of the diagram not its own, a notation
      // of none, or an owner not on the diagram.
      if (fault === 0) interaction.lifelines = [...(interaction.lifelines as object[]), { object: 'nobody' }]
      if (fault === 1 && said.length > 0) said[0]!.from = 'nobody'
      if (fault === 2 && combined.length > 0) combined.push({ ...combined[0]! })
      if (fault === 3) diagram.referred = { ...named, r9: { name: 'X', boxes: [{ id: '1q', kind: 'box', name: 'X' }], interaction: { lifelines: [], fragments: [] } } }
      if (fault === 4 && combined.length > 0) combined[0] = { ...combined[0]!, operator: 'ref', operands: [{ fragments: [] }] } as (typeof combined)[number]
      if (fault === 5) interaction.stateChanges = [{ id: 's1', lifeline: 'p0', at: -1, state: 'x' }]
      const more = { name: 'X', boxes: [{ id: 'q0', kind: 'box', name: 'X' }], interaction: { lifelines: [{ object: 'q0' }], fragments: [] } }
      if (fault === 6) diagram.referred = { ...named, r9: { ...more, boxes: [...more.boxes, ...more.boxes] } }
      if (fault === 7) diagram.referred = { ...named, r9: { ...more, interaction: { lifelines: [{ object: 'q0' }, { object: 'p0' }], fragments: [] } } }
      if (fault === 8) diagram.referred = { ...named, r9: { ...more, notation: 'umlNothing' } }
      if (fault === 9) diagram.referred = { ...named, r9: { ...more, owner: 'nobody' } }
      interaction.fragments = [...said, ...combined]
      return diagram
    })
  // A SysML v2 text as its import reads it (SysML 2/10 to 8/10): boxes with their origins in it,
  // nested, with rows of ports and parameters, what C4 says of some; lines of membership, of SysML
  // drawn their own way, plain ones; the views it defines, where they draw their boxes; a sequence
  // view it names; the text with its files and what it keeps. One fault in four.
  const SYSML_TEXT_FAULTS: ((d: Record<string, any>) => unknown)[] = [
    (d) => (d.sysmlSource = { id: 's1' }),
    (d) => (d.sysmlSource.files = [{ name: 'a.sysml', start: 3 }]),
    (d) => (d.sysmlSource.layout = 3),
    (d) => (d.sysmlSource.id = ' '),
    (d) => (d.sysmlViews = [{ name: 'V', exposes: ['nobody'], sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = [{ name: 'V', owner: 'nobody', exposes: [], sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = [{ name: ' ', exposes: [], sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = [{ name: 'V', exposes: [], within: 0, sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = [{ name: 'V', exposes: [], sysml: { metaclass: 'PartUsage' } }]),
    (d) => (d.sysmlViews = [{ name: 'V', exposes: [], notation: 'sysmlNothing', sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = [{ name: 'V', exposes: [], places: [], sysml: { metaclass: 'ViewUsage' } }]),
    (d) => (d.sysmlViews = 'views'),
  ]
  const texted = fc
    .record({
      boxes: fc.array(
        fc.record({
          metaclass: fc.constantFrom('Package', 'PartDefinition', 'PartUsage', 'ActionUsage', 'AttributeUsage', 'StartNode', 'SendActionUsage', 'ConnectionUsage'),
          // Names that are numbers make ids JavaScript walks first in a record.
          name: fc.constantFrom('Vehicle', 'engine', 'Front Wheel', 'a"b\\c', 'Tank', 'start', '7', '12'),
          inside: fc.nat({ max: 6 }),
          origin: fc.constantFrom('own', 'own', 'own', 'none', 'other', 'unnamed'),
          rows: fc.subarray(['p', 'q']),
          c4: fc.oneof(
            { arbitrary: fc.constant({}), weight: 4 },
            {
              arbitrary: fc.constantFrom<object>(
                { description: 'Runs' },
                { description: 'Says "hi"\tthen\u000bstops\\' },
                { fill: 'red' },
                { shape: 'cylinder' },
                { shape: 'folder' },
                { icons: ['postgresql', 'rust'] },
                { icons: [] },
                { kind: 'container', technology: 'Go' },
                { kind: 'container' },
                { kind: 'person' },
                { kind: 'person', sysml: undefined },
                { external: true },
                { external: true, kind: 'softwareSystem' },
              ),
              weight: 2,
            },
          ),
          enclosing: maybe(fc.boolean()),
        }),
        { minLength: 1, maxLength: 7 },
      ),
      lines: fc.array(
        fc.tuple(
          fc.nat({ max: 6 }),
          fc.nat({ max: 6 }),
          fc.constantFrom<object>(
            { sysml: { metaclass: 'FeatureMembership' } },
            { sysml: { metaclass: 'Specialization' }, colour: 'red' },
            { sysml: { metaclass: 'Dependency' }, line: 'dashed', label: 'needs' },
            { sysml: { metaclass: 'Specialization' } },
            { label: 'Uses', technology: 'HTTPS', colour: 'blue' },
            {},
          ),
        ),
        { maxLength: 5 },
      ),
      views: fc.array(
        fc.record({
          name: fc.constantFrom('Overview', 'Parts', ' Inner '),
          owner: maybe(fc.nat({ max: 6 })),
          exposes: fc.subarray([0, 1, 2, 3, 4, 5, 6]),
          within: maybe(fc.nat({ max: 2 })),
          placed: fc.boolean(),
          notation: maybe(fc.constantFrom('sysmlGeneral', 'sysmlInterconnection', 'umlClass')),
          sysml: fc.constantFrom<object>({ metaclass: 'ViewUsage' }, { metaclass: 'ViewUsage', render: 'asInterconnectionDiagram' }, { metaclass: 'ViewDefinition', type: 'GeneralView' }, { metaclass: 'ViewUsage', filters: ['@SysML::PartUsage'] }),
          // Where the text has the view: nowhere, in the box it is of or under it, or that box's own place.
          origin: fc.constantFrom('none', 'apart', 'under', 'under', 'self'),
          undecided: fc.boolean(),
          moved: fc.oneof({ arbitrary: fc.constant(false), weight: 3 }, { arbitrary: fc.constant(true), weight: 1 }),
        }),
        { maxLength: 3 },
      ),
      notation: maybe(fc.constantFrom('sysmlGeneral', 'sysmlInterconnection', 'sysmlActionFlow')),
      sequence: fc.option(
        fc.record({
          owner: maybe(fc.nat({ max: 6 })),
          kinds: fc.array(fc.constantFrom('sync', 'async', 'reply'), { minLength: 1, maxLength: 3 }),
          // One more of the same boxes, or one of none, or one of a box not written.
          more: fc.constantFrom('none', 'none', 'same', 'empty', 'stranger'),
        }),
        { nil: undefined },
      ),
      source: fc.record({ files: fc.boolean(), unmapped: fc.boolean(), context: fc.boolean(), view: fc.boolean(), layout: fc.boolean(), other: fc.boolean(), known: fc.boolean() }),
      fault: fc.nat({ max: 4 * SYSML_TEXT_FAULTS.length - 1 }),
    })
    .map(({ boxes, lines, views, notation, sequence, source, fault }) => {
      const id = (i: number) => `t${i}`
      // The text's own id, now and then one the start has already.
      const own = (source.known && ws.sysmlSources?.[0]?.id) || 's1'
      const paths: number[][] = []
      const elements = boxes.map((box, i) => {
        const inside = box.inside < i && box.inside % 2 === 1
        const path = inside ? [...paths[box.inside]!, i] : [i]
        paths.push(path)
        const origin =
          box.origin === 'own' ? { source: own, path, qualifiedName: box.name } : box.origin === 'other' ? { source: 's7', path: [i] } : box.origin === 'unnamed' ? { source: own, path } : undefined
        const rows = box.rows.map((name) => ({ name }))
        const sysml = {
          metaclass: box.metaclass,
          ...(origin && { origin }),
          ...(rows.length > 0 && ['PartDefinition', 'PartUsage'].includes(box.metaclass) && { ports: rows }),
          ...(rows.length > 0 && box.metaclass === 'ActionUsage' && { parameters: rows }),
        }
        const element: Record<string, unknown> = { id: id(i), kind: 'box', name: box.name, sysml, ...box.c4, ...(inside && { inside: id(box.inside) }), ...(box.enclosing !== undefined && { viewEnclosing: box.enclosing }) }
        if (element.sysml === undefined) delete element.sysml
        return element
      })
      const ids = elements.map((e) => e.id as string)
      const sysmlViews = views.map((view, i) => ({
        name: view.name,
        ...(view.owner !== undefined && view.owner < ids.length && { owner: ids[view.owner] }),
        ...(view.notation !== undefined && { notation: view.notation }),
        exposes: view.exposes.filter((at) => at < ids.length).map((at) => ids[at]),
        ...(view.within !== undefined && view.within < i && { within: view.within }),
        ...(view.placed && {
          places: Object.fromEntries(
            view.exposes.filter((at) => at < ids.length).map((at) => [ids[at], { x: at === 3 ? -12.345 : 30 + 210.5 * at, y: at === 5 ? -0.004 : 40.25, width: 160, height: at % 2 === 0 ? 80 : 99.999 }]),
          ),
        }),
        sysml: {
          ...view.sysml,
          ...(view.moved && { moved: true }),
          ...(view.origin !== 'none' && {
            origin: {
              source: own,
              path: view.origin === 'apart' ? [9, i] : view.origin === 'self' ? paths[(view.owner ?? 0) % paths.length]! : [...paths[(view.owner ?? 0) % paths.length]!, 9 + i],
            },
          }),
          ...(view.undecided && ids.length > 0 && { undecided: [{ box: ids[0], filter: '@SysML::PartUsage', why: 'the text was not read' }] }),
        },
      }))
      const diagram: Record<string, any> = {
        level: 'context',
        ...(notation !== undefined && { notation }),
        elements,
        relationships: lines.filter(([a, b]) => a < ids.length && b < ids.length && a !== b).map(([a, b, data]) => ({ from: ids[a], to: ids[b], ...data })),
        sysmlSource: {
          id: source.other ? 's7' : own,
          text: 'package Vehicles {\n    part def Vehicle;\n}\n',
          ...(source.files && { files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 20 }] }),
          ...(source.unmapped && { unmapped: ['calc def Drive;'] }),
          ...(source.context && { context: ['package Other;'] }),
          ...(source.view && { view: 'somewhere' }),
          ...(source.layout && { layout: 'package DiagramLayouts {}' }),
        },
        ...(sysmlViews.length > 0 && { sysmlViews }),
        ...(sequence && {
          referred: {
            r1: {
              name: 'Drive',
              notation: 'sysmlSequence',
              ...(sequence.owner !== undefined && sequence.owner < ids.length && { owner: ids[sequence.owner] }),
              boxes: boxes.slice(0, 2).map((box, j) => ({ id: `q${j}`, kind: 'box', name: box.name })),
              interaction: {
                lifelines: boxes.slice(0, 2).map((_, j) => ({ object: `q${j}` })),
                fragments: sequence.kinds.map((kind, j) => ({ id: `m${j + 1}`, kind, from: 'q0', to: `q${Math.min(1, boxes.length - 1)}`, text: `go${j}()` })),
              },
            },
            ...(sequence.more !== 'none' && {
              r2: {
                name: 'Stop',
                notation: 'sysmlSequence',
                ...(sequence.owner !== undefined && sequence.owner < ids.length && { owner: ids[sequence.owner] }),
                boxes: sequence.more === 'empty' ? [] : sequence.more === 'stranger' ? [{ id: 'q0', kind: 'box', name: 'Stranger' }] : boxes.slice(0, 2).map((box, j) => ({ id: `q${j}`, kind: 'box', name: box.name })),
                interaction: {
                  lifelines: sequence.more === 'empty' ? [] : sequence.more === 'stranger' ? [{ object: 'q0' }] : boxes.slice(0, 2).map((_, j) => ({ object: `q${j}` })),
                  fragments: sequence.more === 'same' ? [{ id: 'm1', kind: 'sync', from: 'q0', to: `q${Math.min(1, boxes.length - 1)}`, text: 'halt()' }] : sequence.more === 'stranger' ? [{ id: 'm1', kind: 'sync', from: 'q0', to: 'q0', text: 'hi()' }] : [],
                },
              },
            }),
          },
        }),
      }
      if (fault < SYSML_TEXT_FAULTS.length) SYSML_TEXT_FAULTS[fault]!(diagram)
      return diagram
    })
  // Boxes kept as drawn (J181) and text a drawing's (J180), as a drawing's import brings them; one
  // figure in four not of the form a drawing keeps.
  const drawnDiagram = fc
    .record({
      boxes: fc.array(
        fc.record({
          name: fc.constantFrom('Cloud', ' Sketch ', 'Logo', ''),
          parts: fc.subarray([0, 1, 2, 3], { minLength: 1 }),
          drawnText: maybe(fc.constant(true)),
          drawn: fc.boolean(),
        }),
        { minLength: 1, maxLength: 4 },
      ),
      lines: fc.array(fc.tuple(fc.nat({ max: 3 }), fc.nat({ max: 3 })), { maxLength: 3 }),
      // The fault, in one diagram in four: a figure not of its form, or text a drawing's said otherwise.
      fault: fc.oneof({ arbitrary: fc.constant(-1), weight: 3 }, { arbitrary: fc.nat({ max: ODD_FIGURES.length + 1 }), weight: 1 }),
    })
    .map(({ boxes, lines, fault }) => {
      const elements = boxes.map((box, i) => {
        const parts: unknown[] = box.parts.map((at) => GOOD_FIGURES[at])
        let svg: unknown = { width: 120, height: 80, parts }
        if (i === 0 && fault >= 0 && fault < ODD_FIGURES.length) (box.drawn = true), (svg = ODD_FIGURES[fault]!(structuredClone(svg) as { parts: unknown[] }))
        if (i === 0 && fault >= ODD_FIGURES.length) box.drawnText = [false, 'yes'][fault - ODD_FIGURES.length] as true
        return { id: `d${i}`, kind: 'box', name: box.name, ...(box.drawn && { svg }), ...(box.drawnText !== undefined && { drawnText: box.drawnText }) }
      })
      return { level: 'context', elements, relationships: lines.filter(([a, b]) => a < elements.length && b < elements.length && a !== b).map(([a, b]) => ({ from: `d${a}`, to: `d${b}` })) }
    })
  const diagram = only ? (only.of === 'texts' ? texted : deployed) : fc.oneof(
    { arbitrary: texted, weight: 4 },
    { arbitrary: drawnDiagram, weight: 3 },
    { arbitrary: interacted, weight: 4 },
    { arbitrary: made, weight: 3 },
    { arbitrary: clean, weight: 4 },
    { arbitrary: modelled, weight: 4 },
    { arbitrary: deployed, weight: 3 },
    { arbitrary: exported, weight: 3 },
  )
  const view = only ? fc.constant(only.onto) : fc.oneof(
    { arbitrary: fc.constant('landscape'), weight: 4 },
    { arbitrary: fc.constantFrom(...ws.views.map((v) => v.id), ...ws.model.objects.slice(0, 4).map((o) => `inside-${o.id}`), 'nope'), weight: 3 },
  )
  const imported = diagram
      .chain((d) => {
        const elementIds = ((d as { elements?: { id: unknown }[] }).elements ?? []).map((e) => String(e.id))
        return fc.record({
          type: fc.constant('diagramImported'),
          view,
          diagram: fc.constant(d),
          places: placesFor(elementIds),
          inside: maybe(placesFor(elementIds)),
          asDrawn: maybe(fc.constantFrom<unknown>(true, true, false, 'yes')),
        })
      })
      .map(strip)
  // Two of the boxes' family: imports come up as often as the edits they follow.
  return [imported, imported]
}

/**
 * Layouts as the engine answers them: every card of a start's view, or the first few, spread on a
 * wide grid with room between, keeping or swapping sizes; so arranging is taken, not refused. And
 * one that lists a card twice, which is refused.
 */
function arrangedOf(ws: Workspace): object[] {
  return ws.views.flatMap((v) => {
    const ids = Object.keys(v.positions)
    if (!ids.length) return []
    const spread = (few: string[], wide: boolean) => ({
      type: 'viewArranged',
      view: v.id,
      cards: few.map((object, i) => {
        const was = v.sizes?.[object] ?? { width: 220, height: 120 }
        return {
          object,
          to: { x: 40 + (i % 5) * 1200 + 4000, y: 40 + Math.floor(i / 5) * 900 },
          size: wide ? { width: was.width + 20, height: was.height } : was,
        }
      }),
    })
    return [spread(ids, false), spread(ids, true), spread(ids.slice(0, 2), false), spread([...ids, ids[0]!], false)]
  })
}

/** The events of frames (J52, J79), aimed at the frames of `ws` and those a log makes (`g1`, `g2`). */
function framesOf(ws: Workspace, view: fc.Arbitrary<string>, object: fc.Arbitrary<string>): fc.Arbitrary<object>[] {
  const known = ws.views.flatMap((v) => (v.groups ?? []).flatMap((g) => [g.id, g.name]))
  const group = fc.oneof({ arbitrary: fc.constantFrom(...known, 'g1', 'g2', 'g3'), weight: 4 }, { arbitrary: awkward, weight: 1 })
  // Cards of the start's views, several at once, so frames hold more than one and come over others.
  const cards = [...new Set(ws.views.flatMap((v) => Object.keys(v.positions)))]
  const card = cards.length ? fc.oneof({ arbitrary: fc.constantFrom(...cards), weight: 4 }, { arbitrary: object, weight: 1 }) : object
  // The cards of a frame of the start, with one more now and then: grouped again, they join it
  // twice over or wrap it whole in a new frame (J79).
  const members = ws.views.flatMap((v) => (v.groups ?? []).map((g) => g.members))
  const framed = members.length
    ? fc.tuple(fc.constantFrom(...members), fc.array(card, { maxLength: 1 })).map(([some, more]) => [...some, ...more])
    : fc.array(card, { minLength: 1, maxLength: 4 })
  const objects = fc.oneof(
    { arbitrary: fc.array(card, { minLength: 1, maxLength: 4 }), weight: 5 },
    { arbitrary: framed, weight: 4 },
    { arbitrary: fc.constantFrom<unknown>(undefined, null, [], 'ab', [1]), weight: 1 },
  )
  const name = fc.oneof(fc.constantFrom('VPC', 'Region', ' VPC ', ''), group, awkward)
  const what = maybe(fc.constantFrom<unknown>('Subnet', ' ', '', null, 3))
  const style = maybe(fc.constantFrom<unknown>('awsVpc', 'k8sCluster', '', 'bogus', null))
  const colour = maybe(fc.constantFrom<unknown>('red', 'teal', '', 'grey', null))
  const opacity = maybe(fc.oneof(fc.integer({ min: -20, max: 130 }), fc.constantFrom<unknown>(49.5, -0.4, 0.5, Infinity, '50', null)))
  const parent = maybe(fc.oneof({ arbitrary: group, weight: 4 }, { arbitrary: fc.constantFrom<unknown>('', null), weight: 1 }))
  return [
    fc.record({ type: fc.constant('cardsGrouped'), view, objects, name, what, style, colour, opacity }).map(strip),
    fc.record({ type: fc.constant('cardsGrouped'), view, objects, name: fc.constantFrom('VPC', 'Region', 'Cloud') }),
    fc.record({ type: fc.constant('cardsUngrouped'), view, objects }).map(strip),
    fc.record({ type: fc.constant('groupEdited'), view, group, name, what: fc.oneof(fc.constantFrom<unknown>('Subnet', '', ' x '), what), style, parent, colour, opacity }).map(strip),
    fc.record({ type: fc.constant('groupRemoved'), view, group }),
    // A frame put in another, then taken away: its cards are the outer frame's.
    fc.record({ type: fc.constant('groupEdited'), view, group, name: fc.constantFrom('VPC', 'Region'), what: fc.constant(''), parent: group }),
  ]
}

/**
 * A start and a log of up to 16 events: mostly of one family, so its events meet each other
 * (make a tag, remove it, make another), now and then of any family.
 */
/** The plain starts that draw an interaction: where the interactions' family (5) starts. */
const drawnStarts = plainStarts.filter((ws) => ws.views.some((v) => v.interaction !== undefined))

const logs = fc.tuple(fromAll(starts), fromAll(plainStarts), fromAll(drawnStarts), fc.nat()).chain(([rich, plainOne, drawn, n]) => {
  // The boxes (family 0) come up in three logs of eight, from a plain workspace, which the
  // core takes; the interactions (family 5) in one of eight, from one that draws an interaction;
  // the other families in one of eight each, from the richest workspaces.
  const pickFamily = n % 8 < 3 ? 0 : (n % 8) - 2
  return logFrom(pickFamily === 0 ? plainOne : pickFamily === 5 ? drawn : rich, pickFamily, 16)
})

/** A log of a start, up to so many steps, most of them of one family. */
function logFrom(start: Workspace, pickFamily: number, most: number): fc.Arbitrary<[Workspace, WorkspaceEvent[]]> {
  const families = familiesOf(start)
  const family = families[pickFamily]!
  const event = fc.oneof({ arbitrary: fc.oneof(...family), weight: 4 }, { arbitrary: fc.oneof(...families.flat()), weight: 1 }) as fc.Arbitrary<WorkspaceEvent | WorkspaceEvent[]>
  // A generator may give steps that go together, in a row.
  return fc.tuple(fc.constant(start), fc.array(event, { minLength: 1, maxLength: most }).map((events) => events.flat()))
}

/** A log played in both, which must agree at every step; how many steps of each kind they took, and how many of those changed it. */
function playedAlike(start: Workspace, log: readonly WorkspaceEvent[], compared: Record<string, number>): number {
  const ported = new Set(core.ported())
  let changed = 0
  let reference = start
  let ours = start
  for (const event of log) {
    if (!ported.has(event.type)) continue
    const answer = core.apply(JSON.stringify({ workspace: ours, event }))
    let after: Workspace
    try {
      after = applyEvent(reference, event)
    } catch (refused) {
      // The reference refuses what is not well formed; the core must refuse it too, or not take it yet.
      if ('odd' in answer || 'unported' in answer) continue
      throw new Error(`${JSON.stringify(event)}: the reference refused it (${String(refused)}), the core said ${JSON.stringify(answer).slice(0, 200)}`)
    }
    // What the core does not take yet (a box opened, UML) ends the log: the two part there.
    if ('unported' in answer) return changed
    if ('odd' in answer || 'error' in answer) {
      throw new Error(`${event.type}: the core said ${JSON.stringify(answer)} for ${JSON.stringify(event)}`)
    }
    if ((after === reference) !== 'same' in answer) {
      throw new Error(`${JSON.stringify(event)}: the reference ${after === reference ? 'changed nothing' : 'changed it'}, the core did not agree`)
    }
    if ('workspace' in answer) {
      if (canonical(answer.workspace) !== canonical(after)) throw new Error(`${JSON.stringify(event)}: ${firstDifference(after, answer.workspace)}`)
      ours = answer.workspace as Workspace
      changed++
    }
    compared[event.type] = (compared[event.type] ?? 0) + 1
    reference = after
  }
  return changed
}

describe('the core against the reference, on random logs', () => {
  it('takes a workspace whose keys come in another order: gathering it again is no change, in both', () => {
    expect(TURNED).toHaveLength(2)
    for (const workspace of TURNED) {
      const event = { type: 'checkpointLoaded', workspace } as WorkspaceEvent
      const [answer, reference] = [core.apply(JSON.stringify({ workspace: EMPTY, event })), applyEvent(EMPTY, event)]
      expect('workspace' in answer && canonical(answer.workspace)).toBe(canonical(reference))
      const again = { type: 'workspacesGathered', view: 'landscape', sources: [TEAM_0] } as WorkspaceEvent
      expect(applyEvent(reference, again)).toBe(reference)
      expect(core.apply(JSON.stringify({ workspace: reference, event: again }))).toEqual({ same: true })
    }
  })

  it('finds UML, SysML and interactions in a load well formed or not as the reference does', () => {
    const answers = { loaded: 0, refused: 0, unported: 0 }
    for (const workspace of [...DATA_BROKEN, ...DATA_SWEPT]) {
      const event = { type: 'checkpointLoaded', workspace } as WorkspaceEvent
      const answer = core.apply(JSON.stringify({ workspace: EMPTY, event }))
      if ('unported' in answer) {
        answers.unported++
        continue
      }
      const after = applyEvent(EMPTY, event)
      expect('same' in answer, JSON.stringify(workspace).slice(0, 300)).toBe(after === EMPTY)
      if ('workspace' in answer) expect(canonical(answer.workspace)).toBe(canonical(after))
      answers[after === EMPTY ? 'refused' : 'loaded']++
    }
    // Most are read and compared, of both kinds; a `null` the core reads as nothing is not ported.
    // About 8,400 load and 6,400 do not, 110 are not ported (2026-12-20).
    expect(answers.loaded).toBeGreaterThan(2500)
    expect(answers.refused).toBeGreaterThan(2500)
    expect(answers.unported).toBeLessThan((DATA_BROKEN.length + DATA_SWEPT.length) / 20)
  })

  it('imports diagrams of UML, SysML and deployments as the reference does', () => {
    // On starts of UML and SysML and on plain ones, imports drawn from the boxes' family: those
    // that carry UML or SysML and deployment diagrams, each on the start as it is.
    const on = [...plainStarts.filter((ws) => umlish(ws) + sysmlish(ws) > 0).slice(0, 6), ...plainStarts.slice(0, 3)]
    const seen = { changed: 0, same: 0, unported: 0 }
    for (const start of on) {
      const events = fc.sample(importsOf(start)[0]!, { seed: seedOf('uml', start), numRuns: 400 }) as WorkspaceEvent[]
      const wanted = (diagram: unknown) => /"(uml|sysml)"/.test(JSON.stringify(diagram)) || (diagram as { level?: unknown } | undefined)?.level === 'deployment'
      for (const event of events.filter((e) => wanted((e as { diagram?: unknown }).diagram))) {
        const answer = core.apply(JSON.stringify({ workspace: start, event }))
        if ('unported' in answer) {
          seen.unported++
          continue
        }
        const after = applyEvent(start, event)
        expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
        if ('workspace' in answer) expect(canonical(answer.workspace), JSON.stringify(event).slice(0, 400)).toBe(canonical(after))
        seen[after === start ? 'same' : 'changed']++
      }
    }
    // About 830 change the start and 530 do not (2026-12-20); the corpus moves the counts a little.
    expect(seen.changed).toBeGreaterThan(500)
    expect(seen.same).toBeGreaterThan(300)
  }, 300_000)

  it('imports interactions and those they name as the reference does', () => {
    // On starts that draw interactions and on plain ones, the interactions drawn from the boxes'
    // family (`interacted`), each on the start as it is: into a view of one, else beside it.
    const on = [...plainStarts.filter((ws) => interacting(ws) > 0).slice(0, 5), ...plainStarts.slice(0, 3)]
    const seen = { changed: 0, same: 0, unported: 0, named: 0 }
    for (const start of on) {
      const events = fc.sample(importsOf(start)[0]!, { seed: seedOf('interactions', start), numRuns: 700 }) as WorkspaceEvent[]
      for (const event of events.filter((e) => (e as { diagram?: { interaction?: unknown } }).diagram?.interaction)) {
        const answer = core.apply(JSON.stringify({ workspace: start, event }))
        let after: Workspace
        try {
          after = applyEvent(start, event)
        } catch {
          expect('unported' in answer || 'odd' in answer).toBe(true)
          continue
        }
        if ('unported' in answer) {
          seen.unported++
          continue
        }
        expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
        if ('workspace' in answer) expect(canonical(answer.workspace), JSON.stringify(event).slice(0, 400)).toBe(canonical(after))
        seen[after === start ? 'same' : 'changed']++
        if (after !== start && (event as { diagram?: { referred?: unknown } }).diagram?.referred) seen.named++
      }
    }
    // About 560 change the start, 360 of them with interactions they name, and 220 do not (2026-12-23).
    expect(seen.changed).toBeGreaterThan(300)
    expect(seen.named).toBeGreaterThan(150)
    expect(seen.same).toBeGreaterThan(80)
    expect(seen.unported).toBeLessThan(seen.changed / 10)
  }, 300_000)

  it('imports drawings kept as drawn as the reference does', () => {
    // On plain starts and those of UML, the diagrams of boxes kept as drawn (J181) and text a
    // drawing's (J180) drawn from the boxes' family, a figure in four not of a drawing's form.
    const on = [...plainStarts.filter((ws) => umlish(ws) > 0).slice(0, 2), ...plainStarts.slice(0, 4)]
    const seen = { changed: 0, same: 0, unported: 0, drawn: 0 }
    const drawing = (diagram: unknown) => /"(svg|drawnText)"/.test(JSON.stringify(diagram))
    for (const start of on) {
      const events = fc.sample(importsOf(start)[0]!, { seed: seedOf('drawings', start), numRuns: 1700 }) as WorkspaceEvent[]
      for (const event of events.filter((e) => drawing((e as { diagram?: unknown }).diagram))) {
        const answer = core.apply(JSON.stringify({ workspace: start, event }))
        if ('unported' in answer) {
          // Only places the import's own random keys make odd are not ported, never a drawing.
          expect(answer.unported, JSON.stringify(event).slice(0, 400)).toMatch(/place/)
          seen.unported++
          continue
        }
        const after = applyEvent(start, event)
        expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
        if ('workspace' in answer) expect(canonical(answer.workspace), JSON.stringify(event).slice(0, 400)).toBe(canonical(after))
        seen[after === start ? 'same' : 'changed']++
        if (after.model.objects.some((o) => o.svg !== undefined && !start.model.objects.includes(o))) seen.drawn++
      }
    }
    // About 650 change the start, 490 of them with a box kept as drawn, and 270 do not (2026-12-23).
    expect(seen.changed).toBeGreaterThan(300)
    expect(seen.drawn).toBeGreaterThan(250)
    expect(seen.same).toBeGreaterThan(100)
  }, 300_000)

  it('imports SysML v2 texts with their views as the reference does', () => {
    // On starts that hold SysML, its texts and views among them, and on plain ones, the texts
    // drawn from the boxes' family (`texted`): what the export would write at the end of each
    // text, its layout, must come out as the reference writes it.
    const texts = plainStarts.filter((ws) => (ws.sysmlSources?.length ?? 0) > 0).slice(0, 3)
    const on = [...texts, ...plainStarts.filter((ws) => sysmlish(ws) > 0).slice(0, 3), ...plainStarts.slice(0, 3)]
    const seen = { changed: 0, same: 0, unported: 0, viewed: 0, again: 0 }
    const written: Record<string, number> = { DiagramView: 0, DiagramBox: 0, DiagramLine: 0, DiagramRow: 0, DiagramMessage: 0 }
    for (const start of on) {
      const events = fc.sample(importsOf(start)[0]!, { seed: seedOf('texts', start), numRuns: 750 }) as WorkspaceEvent[]
      for (const event of events.filter((e) => (e as { diagram?: { sysmlSource?: unknown } }).diagram?.sysmlSource !== undefined)) {
        const answer = core.apply(JSON.stringify({ workspace: start, event }))
        if ('unported' in answer) {
          seen.unported++
          continue
        }
        const after = applyEvent(start, event)
        expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
        if ('workspace' in answer && canonical(answer.workspace) !== canonical(after)) expect.fail(`${firstDifference(after, answer.workspace)} :: ${JSON.stringify(event)}`)
        seen[after === start ? 'same' : 'changed']++
        if (after !== start && after.views.length > start.views.length + 1) seen.viewed++
        if (after !== start && (start.sysmlSources?.length ?? 0) > 0) seen.again++
        const layout = after === start ? '' : (after.sysmlSources?.at(-1)?.layout ?? '')
        for (const kind of Object.keys(written)) if (layout.includes(`metadata ${kind} {`)) written[kind]!++
      }
    }
    // About 510 change the start, 340 of them a start with texts already, 470 with views made, and
    // 350 do not (2026-12-23); every kind of usage the layout writes is written.
    expect(seen.changed).toBeGreaterThan(250)
    expect(seen.again).toBeGreaterThan(150)
    expect(seen.viewed).toBeGreaterThan(150)
    expect(seen.same).toBeGreaterThan(100)
    for (const [kind, count] of Object.entries(written)) expect(count, kind).toBeGreaterThan(30)
  }, 300_000)

  it('imports SysML v2 texts onto every kind of view as the reference does', () => {
    // The layout is written of the view the text comes onto: its title after a System Context,
    // a deployment or a box opened, the SysML views and sequences of the start written with it,
    // the inherited boxes and lines left out. So every view of the starts that hold those.
    const all = EVERY.filter((ws) => plain(ws) && ws.model.objects.length <= LARGE)
    const has = (test: (v: Workspace['views'][number], ws: Workspace) => boolean) => all.filter((ws) => ws.views.some((v) => test(v, ws)))
    const deploymentOf = (v: Workspace['views'][number], ws: Workspace) => v.name === undefined && ws.model.objects.some((o) => o.id === v.scope && o.kind === 'deploymentNode')
    const on = [
      ...new Set([
        ...all.filter((ws) => (ws.sysmlSources?.length ?? 0) > 0),
        ...has((v) => v.sysml !== undefined || (v.name !== undefined && v.notation?.startsWith('sysml') === true) || v.notation === 'sysmlSequence'),
        ...all.filter((ws) => [...ws.model.objects, ...ws.model.connections].some((o) => o.sysml?.inherited !== undefined)),
        ...has((v) => v.context !== undefined).slice(0, 8),
        ...has(deploymentOf).slice(0, 8),
        ...has((v) => v.flow !== undefined).slice(0, 4),
      ]),
    ]
    const count = { changed: 0, same: 0, unported: 0, context: 0, deployment: 0, written: 0, messages: 0 }
    for (const start of on) {
      // The views that write something of their own first, then the rest, a few of each start.
      const special = (v: Workspace['views'][number]) => v.context !== undefined || deploymentOf(v, start) || v.sysml !== undefined || v.notation?.startsWith('sysml') === true || v.scope !== undefined
      const views = [...start.views.filter(special), ...start.views.filter((v) => !special(v))].slice(0, 8)
      for (const view of views) {
        const events = fc.sample(importsOf(start, { onto: view.id, of: 'texts' })[0]!, { seed: seedOf('texts', start, view.id), numRuns: 14 }) as WorkspaceEvent[]
        for (const event of events) {
          const answer = core.apply(JSON.stringify({ workspace: start, event }))
          if ('unported' in answer) {
            count.unported++
            continue
          }
          let after: Workspace
          try {
            after = applyEvent(start, event)
          } catch (refused) {
            if ('odd' in answer) continue
            expect.fail(`the reference refused it (${String(refused)}), the core said ${JSON.stringify(answer).slice(0, 200)} :: ${JSON.stringify(event).slice(0, 400)}`)
          }
          expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
          if ('workspace' in answer && canonical(answer.workspace) !== canonical(after)) expect.fail(`${firstDifference(after, answer.workspace)} :: ${JSON.stringify(event).slice(0, 400)}`)
          count[after === start ? 'same' : 'changed']++
          if (after === start) continue
          const layout = after.sysmlSources?.at(-1)?.layout ?? ''
          if (view.context !== undefined) count.context++
          if (deploymentOf(view, start)) count.deployment++
          if (start.views.some((v) => v.sysml?.origin !== undefined && layout.includes(`${String(v.sysml.origin.source)}@`))) count.written++
          if (layout.includes('metadata DiagramMessage {')) count.messages++
        }
      }
    }
    // About 1640 change the start, 60 of them onto a System Context, 55 a deployment, 370 with the
    // start's SysML views written, 800 with messages; 1300 do not; 520 have places not well formed,
    // which the core does not take (2026-12-20).
    expect(count.changed).toBeGreaterThan(1200)
    expect(count.same).toBeGreaterThan(900)
    expect(count.context).toBeGreaterThan(40)
    expect(count.deployment).toBeGreaterThan(40)
    expect(count.written).toBeGreaterThan(250)
    expect(count.messages).toBeGreaterThan(500)
    expect(count.unported).toBeLessThan(700)
  }, 600_000)

  it('imports deployment diagrams onto every kind of view as the reference does', () => {
    // Instances of the start's containers and systems deployed once more, so lines between them
    // come onto the views that hold both ends, flows and boxes opened among them.
    const on = plainStarts.filter((ws) => ws.model.objects.some((o) => o.kind === 'container' || o.kind === 'softwareSystem')).slice(0, 40)
    const count = { changed: 0, same: 0, unported: 0, elsewhere: 0, instances: 0, bounded: 0, uml: 0, attached: 0, flows: 0 }
    for (const start of on) {
      // A flow shows no line: one of those is enough.
      const views = [...start.views.filter((v) => !v.flow), ...start.views.filter((v) => v.flow).slice(0, 1)].slice(0, 6)
      for (const view of views) {
        const events = fc.sample(importsOf(start, { onto: view.id, of: 'deployments' })[0]!, { seed: seedOf('deployments', start, view.id), numRuns: 15 }) as WorkspaceEvent[]
        for (const event of events) {
          const answer = core.apply(JSON.stringify({ workspace: start, event }))
          if ('unported' in answer) {
            count.unported++
            continue
          }
          let after: Workspace
          try {
            after = applyEvent(start, event)
          } catch (refused) {
            if ('odd' in answer) continue
            expect.fail(`the reference refused it (${String(refused)}), the core said ${JSON.stringify(answer).slice(0, 200)} :: ${JSON.stringify(event).slice(0, 400)}`)
          }
          expect('same' in answer, JSON.stringify(event).slice(0, 400)).toBe(after === start)
          if ('workspace' in answer && canonical(answer.workspace) !== canonical(after)) expect.fail(`${firstDifference(after, answer.workspace)} :: ${JSON.stringify(event).slice(0, 400)}`)
          count[after === start ? 'same' : 'changed']++
          if (after === start) continue
          const { boundary, elements: read } = (event as { diagram: { boundary?: object; elements: { uml?: object; attachedTo?: string }[] } }).diagram
          if (boundary) count.bounded++
          if (view.flow) count.flows++
          if (read.some((e) => e.uml !== undefined)) count.uml++
          if (read.some((e) => e.attachedTo !== undefined)) count.attached++
          if (after.views.some((v) => v.id !== view.id && v.connections.length > (start.views.find((s) => s.id === v.id)?.connections.length ?? 0))) count.elsewhere++
          if (after.model.objects.length - start.model.objects.length < (event as { diagram: { elements: unknown[] } }).diagram.elements.length) count.instances++
        }
      }
    }
    // 1291 change the start, 233 of them with instances of its boxes, 119 with lines on other views
    // than the one imported onto, 532 with a boundary, 625 with UML and 461 with notes or ports;
    // 384 are refused, most onto a flow; 215 have places with more than where or not well formed,
    // which the core does not take (2026-12-29; the corpus is recorded on one seed, so the same
    // everywhere: corpus/record.setup.ts).
    expect(count.changed).toBeGreaterThan(400)
    expect(count.instances).toBeGreaterThan(100)
    expect(count.elsewhere).toBeGreaterThan(4)
    expect(count.bounded).toBeGreaterThan(100)
    expect(count.uml).toBeGreaterThan(200)
    expect(count.attached).toBeGreaterThan(100)
    // Until 2026-12-29 a flow took none, and these were most of what stayed the same.
    expect(count.flows).toBeGreaterThan(200)
    expect(count.unported).toBeLessThan(450)
  }, 600_000)

  it('has workspaces to start from', () => {
    expect(starts.length).toBeGreaterThan(10)
    expect(plainStarts.length).toBeGreaterThan(10)
    // The interactions the model made for the keeper: each drawn three ways, with a note on one.
    const drawnThreeWays = plainStarts.filter((ws) => ws.model.objects.some((o) => o.name === 'Mind the bank') && ws.views.some((v) => v.interaction !== undefined && v.notation === 'umlTiming'))
    expect(drawnThreeWays).toHaveLength(5)
  })

  it('plays every random log of the ported events as the reference does', () => {
    const compared: Record<string, number> = {}
    let played = 0
    fc.assert(
      fc.property(logs, ([start, log]) => {
        noted(`log ${played++}`, () => JSON.stringify([start, log]))
        playedAlike(start, log, compared)
      }),
      { seed: 20261218, numRuns: 6_000 },
    )
    // Each ported kind was played, not only ended on: the boxes' too.
    const rare = core.ported().filter((kind) => kind !== 'changesApplied' && (compared[kind] ?? 0) < 100)
    expect(rare).toEqual([])
    // 6,000 logs of up to 16 steps take about two minutes on a quick machine; a slow one gets ten.
  }, 600_000)

  it('plays random logs on workspaces of over 300 boxes as the reference does', () => {
    const [compared, kinds]: Record<string, number>[] = [{}, {}]
    for (const { kind, start } of largeStarts) {
      expect(start.model.objects.length).toBeGreaterThan(LARGE)
      // Of the boxes for the most part: what a change of one family does not touch is large here.
      const log = fc.nat({ max: 7 }).chain((n) => logFrom(start, n < 6 ? 0 : n - 5, 8))
      for (const [, events] of fc.sample(log, { seed: seedOf('large', start), numRuns: 80 })) {
        noted(`large ${kind}`, () => JSON.stringify([start, events]))
        kinds![kind] = (kinds![kind] ?? 0) + playedAlike(start, events, compared!)
      }
    }
    // Half of what changed something on 2026-12-23, by what the start is, and of the steps that make frames or move what they may come over.
    expect(below(kinds!, { grown: 115, framed: 78, 'framed by hand': 85, systems: 42, 'an opened shop': 80, SysML: 200, 'an interaction': 48 })).toEqual([])
    expect(below(compared!, { cardsGrouped: 36, groupEdited: 32, cardResized: 55, objectAdded: 92, objectsMoved: 68, viewArranged: 32 })).toEqual([])
  }, 600_000)
})
