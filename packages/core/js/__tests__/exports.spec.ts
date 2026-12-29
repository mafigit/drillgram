// What "Export" offers and writes (J5, J135; #105, #119), against the web's own. What the menu offers, in which
// words and under which file names (`session_editor`, src/session/export_menu.rs; apps/web session/exportMenu.ts)
// is alike as JSON text, on the corpus's workspaces with notations, hidden tags and awkward names by seed from
// each case's own name. What `export_diagram` writes (src/export) is the web's to the letter, on the same
// workspaces with more said of their boxes. `EXPORT_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { BOX_SHAPES, CONNECTION_PARTS, DiagramFormatError, PSEUDOSTATE_KINDS, UML_CONNECTION_METACLASSES, UML_METACLASSES, VIEW_NOTATIONS, applyEvent, deploymentDiagramOfView, diagramOfView, elementHas, flowSequence, stateDiagramOfView, viewTitle, workspaceAsMarkdown } from '@drillgram/model'
import type { Connection, ModelObject, UmlConnection, UmlConnectionMetaclass, UmlConnectionPart, UmlElement, UmlEnd, UmlMetaclass, View, ViewGroup, ViewNotation, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { fileName } from '../../../../apps/web/src/export/fileName'
import type { TextFormat } from '../../../../apps/web/src/export/download'
import { textOf } from '../../../../apps/web/src/export/text'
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

const SAID = ['', ' ', 'One line.', '  Two\nlines  ', 'A\n\n\tthird\r\nafter a blank', '- a\n- b\n', 'Größe\u00a0über\u2028alles', '日本 🚲']
const TITLES = ['API', 'API', ' API ', 'Web  Shop', 'Web Shop', 'two\nlines', '*starred* `code`', '日本 🚲']
const TECHNOLOGY = ['', ' ', 'Go  1.25', 'HTTPS\nJSON', 'record']
const DAY = '2026-12-29'

/** More said of the boxes and lines than most of the corpus says, awkward names among it, and decisions about them. */
function told(ws: Workspace, random: Random): Workspace {
  const now = tagged(ws, random)
  const boxes = now.model.objects.map((o) => o.id)
  const parentOf = new Map(now.model.objects.map((o) => [o.id, o.parent]))
  /** Another box it can be a part of: none that is a part of it. */
  const moved = (id: string) => {
    const into = one(random, boxes)
    for (let at: string | undefined = into; at !== undefined; at = parentOf.get(at)) if (at === id) return {}
    parentOf.set(id, into)
    return { parent: into }
  }
  const object = (o: ModelObject): ModelObject => ({
    ...o,
    ...(random() < 0.2 && { name: one(random, TITLES) }),
    ...(random() < 0.4 && { description: one(random, SAID) }),
    ...(random() < 0.3 && { technology: one(random, TECHNOLOGY) }),
    ...(random() < 0.1 && { external: true as const }),
    ...(random() < 0.1 && { icons: ['postgresql', 'own:queue'].slice(0, Math.floor(random() * 3)) }),
    ...(random() < 0.1 && { instances: one(random, ['', '3', '1..*']) }),
    ...(random() < 0.1 && { columns: [{ name: 'id', type: 'uuid', key: 'primary' as const }, { name: 'a  name' }, { name: ' ', type: 'text' }] }),
    ...(random() < 0.1 && { sources: ['Shop', 'Bank', ' Shop'].map((workspaceName, i) => ({ workspace: `w${i}`, workspaceName, id: 'x' })) }),
    ...(random() < 0.2 && moved(o.id)),
    ...(random() < 0.15 && {
      uml: {
        metaclass: one(random, ['Class', 'Interface', 'Enumeration'] as const),
        ...(random() < 0.5 && { stereotypes: ['entity', 'root'].slice(0, Math.floor(random() * 3)) }),
        attributes: [{ name: 'total', type: 'Money', visibility: 'private' as const, ...(random() < 0.5 && { isStatic: true as const }), ...(random() < 0.5 && { isDerived: true as const }), multiplicity: '0..1', defaultValue: '0', ...(random() < 0.5 && { isReadOnly: true as const }) }, { name: 'bare' }].slice(0, Math.floor(random() * 3)),
        operations: [{ name: 'place', visibility: 'public' as const, ...(random() < 0.5 && { isStatic: true as const }), ...(random() < 0.5 && { isAbstract: true as const }), ...(random() < 0.5 && { isQuery: true as const }), parameters: [{ name: 'items', type: 'Item', multiplicity: '*', direction: 'inout' as const }, { name: 'x' }], returnType: 'Order' }, { name: 'run' }].slice(0, Math.floor(random() * 3)),
        ...(random() < 0.3 && { literals: ['OPEN', 'PAID'] }),
      },
    }),
  })
  const line = (c: Connection): Connection => ({
    ...c,
    ...(random() < 0.3 && { label: one(random, SAID) }),
    ...(random() < 0.3 && { technology: one(random, TECHNOLOGY) }),
    ...(random() < 0.1 && { uml: { metaclass: 'Association' as const } }),
  })
  let next: Workspace = { ...now, model: { ...now.model, objects: now.model.objects.map(object), connections: now.model.connections.map(line) } }
  for (let left = Math.floor(random() * 4); left > 0; left--) {
    next = applyEvent(next, { type: 'decisionAdded', title: one(random, ['Use  PostgreSQL', 'Queue']), date: DAY, context: one(random, SAID), decision: one(random, SAID), consequences: one(random, SAID), boxes: someOf(random, boxes).slice(0, 3), connections: someOf(random, next.model.connections).slice(0, 2).map((c) => c.id) })
  }
  if ((next.decisions?.length ?? 0) > 1 && random() < 0.5) next = applyEvent(next, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 })
  return next
}

const WORDS = ['IOrders', 'IStock', 'IOrders', 'Größe & Maß', 'a "quoted" {name}', 'two\nlines']
const MANY = ['1', '0..1', '1..*', '*']
const KINDS = UML_METACLASSES.filter((metaclass) => !['Constraint', 'Port', 'Interaction', 'InteractionUse'].includes(metaclass))

/** What a view in some notations is of, that enough of what each writer writes comes up. */
const THEMES: { notations: ViewNotation[]; boxes: UmlMetaclass[]; lines: UmlConnectionMetaclass[]; hubs?: UmlElement[] }[] = [
  { notations: ['umlClass', 'umlPackage'], boxes: ['Class', 'Interface', 'Enumeration', 'Package'], lines: ['Association', 'Association', 'Generalization', 'Realization', 'PackageImport'] },
  { notations: ['umlObject'], boxes: ['InstanceSpecification', 'InstanceSpecification', 'Class'], lines: ['Link'] },
  { notations: ['umlUseCase'], boxes: ['Actor', 'UseCase', 'UseCase'], lines: ['Include', 'Extend', 'Association'] },
  { notations: ['umlState'], boxes: ['State', 'Pseudostate', 'Pseudostate', 'FinalState'], lines: ['Transition'], hubs: [{ metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Pseudostate', kind: 'choice' }] },
  { notations: ['umlActivity', 'umlInteractionOverview'], boxes: ['Action', 'CallBehaviorAction', 'ObjectNode', 'InitialNode', 'ActivityFinalNode', 'DecisionNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'JoinNode', 'InteractionUse'], lines: ['ControlFlow', 'ControlFlow', 'ObjectFlow'], hubs: [{ metaclass: 'DecisionNode' }, { metaclass: 'ForkNode' }] },
  { notations: ['umlComponent', 'umlCompositeStructure'], boxes: ['Component', 'Component', 'Interface', 'Property'], lines: ['Connector', 'Connector', 'Dependency'] },
  { notations: ['umlDeployment'], boxes: ['Node', 'ExecutionEnvironment', 'Artifact', 'Component'], lines: ['Manifestation', 'Deployment', 'CommunicationPath'] },
]

/** Every kind of UML on its boxes and lines, shapes, colours and frames: more than the corpus draws. */
function drawn(ws: Workspace, random: Random): Workspace {
  const theme = one(random, THEMES)
  const interactions = Object.keys(ws.interactions ?? {})
  const some = <T>(of: T, share = 0.5): Partial<T> => (random() < share ? of : {})
  const end = (): UmlEnd => ({ ...some({ multiplicity: one(random, MANY) }), ...some({ role: one(random, WORDS) }), ...some({ navigable: random() < 0.5 }), ...some({ aggregation: one(random, ['shared', 'composite'] as const) }, 0.3) })
  const box = (): UmlElement => {
    const metaclass = one(random, random() < 0.7 ? theme.boxes : KINDS)
    const has = (part: 'kind' | 'interaction' | 'type' | 'multiplicity' | 'provided' | 'classifier' | 'slots') => elementHas(metaclass, part)
    return {
      metaclass,
      ...some({ stereotypes: [one(random, WORDS)] }, 0.3),
      ...(has('kind') && { kind: one(random, PSEUDOSTATE_KINDS) }),
      ...(has('interaction') && interactions.length > 0 && { interaction: one(random, interactions) }),
      ...(has('type') && some({ type: one(random, WORDS) })),
      ...(has('multiplicity') && some({ multiplicity: one(random, MANY) })),
      ...(has('provided') && { ...some({ provided: ['IOrders', 'IStock'].slice(0, 1 + Math.floor(random() * 2)) }), ...some({ required: ['IOrders', one(random, WORDS)] }) }),
      ...(has('classifier') && { ...some({ classifier: one(random, WORDS) }), ...some({ slots: [{ feature: 'total', value: one(random, WORDS) }, { feature: 'open' }] }) }),
      ...some({ taggedValues: { Entity: { table: one(random, WORDS) } } }, 0.1),
    }
  }
  const line = (): UmlConnection => {
    const metaclass = one(random, random() < 0.7 ? theme.lines : UML_CONNECTION_METACLASSES)
    const given: Record<UmlConnectionPart, () => object> = {
      source: () => ({ source: end() }),
      target: () => ({ target: end() }),
      trigger: () => ({ trigger: 'paid' }),
      guard: () => ({ guard: one(random, ['ok; now', 'x > (1)', 'two\nlines']) }),
      effect: () => ({ effect: 'ship()' }),
      extensionPoint: () => ({ extensionPoint: 'Discount' }),
      interrupting: () => ({ interrupting: true }),
      visibility: () => ({ visibility: 'private' }),
      association: () => ({ association: one(random, WORDS) }),
      kind: () => ({ kind: one(random, ['assembly', 'assembly', 'delegation']) }),
    }
    return Object.assign({ metaclass }, ...CONNECTION_PARTS[metaclass].map((part) => (random() < 0.5 ? given[part]() : {}))) as UmlConnection
  }
  const isPlain = (o: ModelObject) => o.shape !== 'stickyNote' && !o.sysml && o.uml?.metaclass !== 'Port'
  /** On some views a box that lines run from to three others: a start, a choice, a decision or a fork that branches. */
  const plain = new Set(ws.model.objects.filter(isPlain).map((o) => o.id))
  const hubs = new Map<string, UmlElement>()
  const fans = new Map<string, Connection[]>()
  for (const view of ws.views) {
    const cards = Object.keys(view.positions).filter((id) => plain.has(id) && !view.attached?.[id] && !hubs.has(id))
    if (!theme.hubs || view.flow || view.interaction || cards.length < 4 || random() < 0.5) continue
    const [from] = cards.splice(Math.floor(random() * cards.length), 1) as [string]
    hubs.set(from, one(random, theme.hubs))
    fans.set(view.id, cards.slice(0, 3).map((to, i): Connection => ({ id: `${view.id}Fan${i}`, from, to, uml: { metaclass: theme.lines[0] as 'ControlFlow', ...some({ guard: `way ${i}` }) } })))
  }
  const object = (o: ModelObject): ModelObject => {
    if (!isPlain(o)) return o
    const hub = hubs.get(o.id)
    if (hub) return { ...o, uml: hub }
    const shape = one(random, random() < 0.3 ? (['table'] as const) : BOX_SHAPES.filter((each) => each !== 'stickyNote'))
    return {
      ...o,
      ...some({ uml: box() }, 0.7),
      ...(o.kind === 'box' && some({ shape, ...(shape === 'table' && { columns: [{ name: 'id', type: 'uuid', key: 'primary' as const }, { name: 'shop', key: 'foreign' as const }, { name: 'code', type: 'text', key: 'unique' as const }, { name: 'a  "name"' }] }) }, 0.3)),
    }
  }
  const connection = (c: Connection): Connection => ({
    ...c,
    ...(!c.sysml && some({ uml: line() }, 0.7)),
    ...(ids.has(`${c.id}Back`) && some({ uml: { metaclass: 'Connector' as const, kind: 'assembly' as const } })),
    ...some({ colour: one(random, ['red', 'teal'] as const) }, 0.2),
    ...some({ line: one(random, ['dashed', 'dotted'] as const) }, 0.2),
    ...some({ label: one(random, ['[ok]', 'pays\n[later]', 'a; b (c)']) }, 0.1),
  })
  const framed = (view: View): View => {
    if (view.groups || view.flow || view.interaction || random() < 0.5) return view
    const cards = Object.keys(view.positions).filter((id) => !view.attached?.[id])
    const groups: ViewGroup[] = []
    for (let i = 1; i <= 4 && cards.length > 0; i++) {
      const members = cards.splice(Math.floor(random() * cards.length), 1 + Math.floor(random() * 3))
      groups.push({ id: `group${i}`, name: one(random, WORDS), members, ...some({ style: one(random, ['umlPartition', 'umlPartition', 'umlInterruptibleRegion'] as const) }), ...(i > 1 && some({ parent: `group${1 + Math.floor(random() * (i - 1))}` })) })
    }
    return groups.length > 0 ? { ...view, groups } : view
  }
  /** Lines that run back beside others, some of them assemblies, which then close a ring. */
  const back = ws.model.connections.filter((c) => !c.sysml && c.from !== c.to && random() < 0.2).map((c): Connection => ({ id: `${c.id}Back`, from: c.to, to: c.from }))
  const ids = new Set(back.map((c) => c.id))
  const shown = (view: View): View => ({ ...view, connections: [...view.connections.flatMap((id) => (ids.has(`${id}Back`) ? [id, `${id}Back`] : [id])), ...(fans.get(view.id) ?? []).map((c) => c.id)] })
  /** A constraint on a line, a note beside it (#42), and the notation of what the workspace is of. */
  const rules: ModelObject[] = []
  const ruled = (view: View): View => {
    const about = view.flow || view.interaction ? undefined : view.connections[Math.floor(random() * view.connections.length * 2)]
    const notation = view.flow || random() < 0.3 ? {} : { notation: one(random, theme.notations) }
    if (about === undefined) return { ...view, ...notation }
    const id = `Rule${rules.length + 1}`
    rules.push({ id, kind: 'box', name: 'Rule', shape: 'stickyNote', ...(view.scope !== undefined && { parent: view.scope }), uml: { metaclass: 'Constraint', specification: 'inv: self.total > 0\n  and "paid"', connection: about } })
    return { ...view, ...notation, positions: { ...view.positions, [id]: { x: 20, y: -400 } } }
  }
  const views = ws.views.map(framed).map(shown).map(ruled)
  return { ...ws, model: { ...ws.model, objects: [...ws.model.objects.map(object), ...rules], connections: [...ws.model.connections.map(connection), ...back, ...[...fans.values()].flat()] }, views }
}

/** Without what no box of its kind has: a diagram that says it is refused, and nothing written. */
function fitting(ws: Workspace): Workspace {
  const object = ({ technology, instances, columns, ...o }: ModelObject): ModelObject => ({
    ...o,
    ...(technology !== undefined && o.kind !== 'box' && o.kind !== 'person' && o.kind !== 'softwareSystem' && { technology: technology.replace(/\s+/g, ' ') }),
    ...(instances !== undefined && o.kind === 'deploymentNode' && { instances }),
    ...(columns !== undefined && o.shape === 'table' && { columns }),
    name: o.name.replace(/\s+/g, ' '),
  })
  const connection = (c: Connection): Connection => ({ ...c, ...(c.technology !== undefined && { technology: c.technology.replace(/\s+/g, ' ') }), ...(c.label !== undefined && !c.uml && { label: c.label.replace(/\s+/g, ' ') }) })
  return { ...ws, model: { ...ws.model, objects: ws.model.objects.map(object), connections: ws.model.connections.map(connection) } }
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

describe('the workspace as Markdown for a language model (J135)', () => {
  /** Half of what ran on 2026-12-29. */
  const FLOORS = { workspaces: 1620, boxes: 225000, inside: 45000, members: 78000, blocks: 22000, twice: 49000, lines: 1590, flows: 33, interactions: 140, tagged: 4900, decisions: 2490, superseded: 385 }

  it('is what the web writes, to the letter, of the corpus’s workspaces', () => {
    const counts = { workspaces: 0, boxes: 0, inside: 0, members: 0, blocks: 0, twice: 0, lines: 0, flows: 0, interactions: 0, tagged: 0, decisions: 0, superseded: 0 }
    for (const { file, name, ws } of workspaces(0.3)) {
      const random = drawnFor(`markdown ${name}`)
      const handle = core.sessions.open({ base: told(ws, random) })
      if (typeof handle !== 'number') continue
      try {
        const called = random() < 0.8 ? one(random, NAMES) : undefined
        if (called !== undefined) core.sessions.set(handle, { name: called })
        const { workspace, view, name: title } = core.sessions.shown(handle)
        const text = workspaceAsMarkdown({ name: called ?? title, view, workspace })
        const said = core.sessions.tool(handle, 'export_diagram', { format: 'markdown' }, { at: `${DAY}T10:00:00.000Z` })
        const difference = same(said, { answer: { file_name: fileName(called ?? title, 'llm'), format: 'markdown', text } })
        if (difference) expect.fail(`${file}: ${difference}`)
        const has = (pattern: RegExp) => [...text.matchAll(pattern)].length
        counts.workspaces++
        counts.boxes += workspace.model.objects.length
        counts.inside += has(/^ {2,}- \*\*/gm)
        counts.members += has(/^ *- (Attributes|Operations|Literals|Columns): /gm)
        counts.blocks += has(/\)\n {2,}[^ -]/g)
        counts.twice += has(/ \(`[^`]+`\)/g)
        counts.lines += workspace.model.connections.length
        counts.flows += workspace.views.filter((v) => v.flow?.steps.length).length
        counts.interactions += has(/Sequence diagram of the interaction/g)
        counts.tagged += has(/^ *- Tags: /gm)
        counts.decisions += workspace.decisions?.length ?? 0
        counts.superseded += has(/^Status: superseded by ADR-002/gm)
      } finally {
        core.sessions.free(handle)
      }
    }
    written('markdown', counts, FLOORS)
  })
})

/** What the web answers for a format, or why it refuses: as an agent's `export_diagram` and the File menu write it. */
function theWebs(ws: Workspace, view: string, format: TextFormat): { answer: unknown } | { refused: string } {
  try {
    const text = textOf(diagramOfView(ws, view), format, flowSequence(ws, view), deploymentDiagramOfView(ws, view), stateDiagramOfView(ws, view))
    return { answer: { file_name: fileName(viewTitle(ws, view), format), format, text } }
  } catch (error) {
    if (!(error instanceof DiagramFormatError)) throw error
    return { refused: error.message }
  }
}

describe('a view as a text of another tool (J5, J15, J89, J91, J105, J106, J107, J112)', () => {
  /** What a text is, by its first line that says so. */
  const DIALECTS: Record<string, [string, RegExp][]> = {
    mermaid: [
      ['context', /^C4Context$/m],
      ['container', /^C4Container$/m],
      ['component', /^C4Component$/m],
      ['deployment', /^C4Deployment$/m],
      ['classes', /^classDiagram$/m],
      ['states', /^stateDiagram-v2$/m],
      ['activity', /^flowchart TD$/m],
      ['communication', /^flowchart LR$/m],
      ['sequence', /^sequenceDiagram$/m],
    ],
    d2: [
      ['cards', /^direction: right$/m],
      ['flows', /^flow: \{$/m],
      ['interactions', /^sequence: \{$/m],
      ['boundaries', /stroke-dash: 4; font-color: "#444444"\}$/m],
      ['frames', /^ *# UML frame/m],
      ['classes', /^ *shape: class$/m],
      ['tables', /^ *shape: sql_table$/m],
      ['notes', /^ *# UML note on /m],
      ['relationships', /-arrowhead: /m],
      ['assemblies', /style\.opacity: 0$/m],
      ['turned', /^ *# UML drawn back$/m],
      ['lollipops', /-provides-1"/m],
      ['outlines', /^# UML interaction \{/m],
      ['sysml', /^ *# SysML /m],
    ],
    plantuml: [
      ['classes', /^hide circle$/m],
      ['packages', /^ *package /m],
      ['objects', /^object /m],
      ['compartments', /^  --$/m],
      ['linkNotes', /^note on link : /m],
      ['notes', /^note bottom of /m],
      ['ends', /^\w+ ".*" \S*(--|\.\.)/m],
      ['useCases', /^usecase /m],
      ['subjects', /^rectangle .* \{$/m],
      ['components', /^ *component /m],
      ['ports', /^ *port /m],
      ['lollipops', /^\(\) /m],
      ['sockets', / --\( /m],
      ['assemblies', / -0\)- /m],
      ['nodes', /^ *node /m],
      ['sequences', /^participant /m],
      ['activations', /^ *activate /m],
      ['refs', /^ *ref over /m],
      ['timing', /^(robust|concise) /m],
      ['composites', /^ *state .* \{$/m],
      ['starts', /\[\*\] -->/m],
      ['steps', /^ *:.*;/m],
      ['lanes', /^\|/m],
      ['decisions', /^ *if \(/m],
      ['switches', /^ *switch \(/m],
      ['forks', /^ *fork$/m],
      ['loops', /^ *' then on to /m],
      ['unwritten', /^' not written: /m],
      ['interactions', /^ *:(ref|sd) /m],
      ['title', /^title /m],
    ],
  }
  /** Half of what ran on 2026-12-29. */
  const FLOORS: Record<string, Record<string, number>> = {
    mermaid: { views: 3050, refused: 690, context: 1160, container: 133, component: 554, deployment: 63, classes: 80, states: 120, activity: 93, communication: 42, sequence: 349 },
    d2: { views: 3050, refused: 588, cards: 2100, flows: 251, interactions: 110, boundaries: 902, frames: 303, classes: 587, tables: 32, notes: 17, relationships: 222, assemblies: 60, turned: 18, lollipops: 96, outlines: 6, sysml: 227 },
    plantuml: { views: 3050, refused: 1400, classes: 426, packages: 56, objects: 55, compartments: 29, linkNotes: 10, notes: 246, ends: 41, useCases: 35, subjects: 73, components: 143, ports: 39, lollipops: 61, sockets: 54, assemblies: 38, nodes: 93, sequences: 59, activations: 29, refs: 1, timing: 9, composites: 52, starts: 3, steps: 188, lanes: 41, decisions: 15, switches: 1, forks: 37, loops: 31, unwritten: 8, interactions: 6, title: 1640 },
  }

  it.each(Object.keys(DIALECTS) as TextFormat[])('is what the web writes in %s, to the letter, of the corpus’s views', (format) => {
    const counts: Record<string, number> = { views: 0, refused: 0, ...Object.fromEntries(DIALECTS[format]!.map(([dialect]) => [dialect, 0])) }
    for (const { file, name, ws } of workspaces(0.3)) {
      const random = drawnFor(`${format} ${name}`)
      let base = random() < 0.5 ? told(ws, random) : ws
      if (random() < 0.5) base = drawn(base, random)
      if (random() < 0.9) base = fitting(base)
      for (const view of base.views) if (view.notation === undefined && random() < (format === 'plantuml' ? 0.9 : 0.5)) base = applyEvent(base, { type: 'viewNotationSet', view: view.id, notation: one(random, VIEW_NOTATIONS) })
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      try {
        for (const { id } of fewOf(base.views, 4, (view) => view.id)) {
          core.sessions.set(handle, { view: id })
          const { workspace, view } = core.sessions.shown(handle)
          const theirs = theWebs(workspace, view, format)
          const ours = core.sessions.tool(handle, 'export_diagram', { format }, { at: `${DAY}T10:00:00.000Z` })
          const difference = same(ours, theirs)
          if (difference) expect.fail(`${file}, view ${view}, ${workspace.views.find((v) => v.id === view)!.notation}: ${difference}`)
          counts['views']!++
          if ('refused' in theirs) counts['refused']!++
          else for (const [dialect, said] of DIALECTS[format]!) if (said.test((theirs.answer as { text: string }).text)) counts[dialect]!++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    written(format, counts, FLOORS[format]!)
  })
})
