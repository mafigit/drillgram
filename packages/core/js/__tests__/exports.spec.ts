// What "Export" offers and writes (J5, J135; #105, #119), against the web's own. What the menu offers, in which
// words and under which file names (`session_editor`, src/session/export_menu.rs; apps/web session/exportMenu.ts)
// is alike as JSON text, on the corpus's workspaces with notations, hidden tags and awkward names by seed from
// each case's own name. What `export_diagram` writes (src/export) is the web's to the letter, on the same
// workspaces with more said of their boxes. `EXPORT_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, VIEW_NOTATIONS, applyEvent, deploymentDiagramOfView, diagramOfView, flowSequence, stateDiagramOfView, viewTitle, workspaceAsMarkdown } from '@drillgram/model'
import type { Connection, ModelObject, Workspace } from '@drillgram/model'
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
  }
  /** Half of what ran on 2026-12-29. */
  const FLOORS: Record<string, Record<string, number>> = {
    mermaid: { views: 3050, refused: 690, context: 1160, container: 133, component: 554, deployment: 63, classes: 20, states: 19, activity: 33, communication: 33, sequence: 338 },
  }

  it.each(Object.keys(DIALECTS) as TextFormat[])('is what the web writes in %s, to the letter, of the corpus’s views', (format) => {
    const counts: Record<string, number> = { views: 0, refused: 0, ...Object.fromEntries(DIALECTS[format]!.map(([dialect]) => [dialect, 0])) }
    for (const { file, name, ws } of workspaces(0.3)) {
      const random = drawnFor(`${format} ${name}`)
      let base = random() < 0.5 ? told(ws, random) : ws
      for (const view of ws.views) if (random() < 0.25) base = applyEvent(base, { type: 'viewNotationSet', view: view.id, notation: one(random, VIEW_NOTATIONS) })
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
