// What "Export" offers and writes (J5, J135; #105, #119), against the web's own. What the menu offers, in which
// words and under which file names (`session_editor`, src/session/export_menu.rs; apps/web session/exportMenu.ts)
// is alike as JSON text, on the corpus's workspaces with notations, hidden tags and awkward names by seed from
// each case's own name. What `export_diagram` writes (src/export) is the web's to the letter, on the same
// workspaces with more said of their boxes. `EXPORT_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, VIEW_NOTATIONS, applyEvent, deploymentDiagramOfView, diagramOfView, flowSequence, stateDiagramOfView, viewTitle, workspaceAsMarkdown } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { fileName } from '../../../../apps/web/src/export/fileName'
import type { TextFormat } from '../../../../apps/web/src/export/download'
import { textOf } from '../../../../apps/web/src/export/text'
import { hiddenOf } from '../../../../apps/web/src/scene/reader'
import { exportMenu } from '../../../../apps/web/src/session/exportMenu'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core, ExportsOffered } from '../index'
import { drawnFor, fewOf } from './byName'
import { DAY, NAMES, drawn, fitting, one, someOf, tagged, told, workspaces } from './exportWorlds'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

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
