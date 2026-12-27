// What a native app needs to offer the examples (J90) and "From other workspaces" (J99), beside the tools
// that bring them in (#105, #119), against what the web's dialogs go by: the catalogue with each example's
// picture (`example_rule`, src/catalogue.rs; apps/web lib/exampleCatalogue.ts and lib/previews.ts), and
// what the two dialogs say and offer on the open view (`session_editor`, src/session/bring_menus.rs;
// apps/web session/bringMenus.ts). On workspaces of the corpus drawn by each case's own name, and by hand.
// `BRING_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { EXAMPLES, ROOT_VIEW_ID, applyEvent, emptyWorkspace, workspaceSources } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { exampleCatalogue } from '../../../../apps/web/src/lib/exampleCatalogue'
import { PREVIEW_BOXES, PREVIEW_LINES, previewFrame, previewOfWorkspace } from '../../../../apps/web/src/lib/previews'
import { examplesMenu, gatherMenu, gatherOffered, gatherSaid } from '../../../../apps/web/src/session/bringMenus'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const AT = '2026-12-27T10:00:00.000Z'
/** Alike to the letter, the order of keys and how numbers are written too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

type Counts = Record<string, number>
function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['BRING_COUNTS']) appendFileSync(process.env['BRING_COUNTS'], `${what} ${JSON.stringify(counts)}\n`)
  for (const [each, floor] of Object.entries(floors)) expect(counts[each] ?? 0, `${what}: ${each}`).toBeGreaterThanOrEqual(floor)
}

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

/** Every view of a workspace, opened in a session of its own. */
function eachView(ws: Workspace, of: (handle: number, opened: Workspace, view: string) => void) {
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') return
  try {
    for (const { id } of ws.views) {
      core.sessions.set(handle, { view: id })
      const shown = core.sessions.shown(handle)
      of(handle, shown.workspace as Workspace, shown.view)
    }
  } finally {
    core.sessions.free(handle)
  }
}

/** The small picture the web draws of a workspace, with its frame. */
function pictured(ws: Workspace) {
  const preview = previewOfWorkspace(ws)
  return preview ? { preview, frame: previewFrame(preview) } : {}
}

describe('the catalogue of examples (J90)', () => {
  it('is the web’s: its sections, and of each example its words, views, icons and picture', () => {
    const ours = core.examples.catalogue()
    expect(same(ours, exampleCatalogue())).toBeUndefined()
    expect(ours.flatMap(({ examples }) => examples)).toHaveLength(EXAMPLES.length)
  })

  it('is what the tool then takes: each comes in by its id, with the views it names', () => {
    for (const { id, views, says } of core.examples.catalogue().flatMap(({ examples }) => examples)) {
      const handle = core.sessions.open({}) as number
      try {
        expect(core.sessions.tool(handle, 'load_example', { example: id }, { at: AT }), says.add).toEqual({ answer: { view_id: ROOT_VIEW_ID } })
        const { workspace } = core.sessions.shown(handle)
        const named = (workspace as Workspace).views.filter((view) => view.scope === undefined).map((view) => view.name ?? 'Structure')
        expect(views, id).toEqual(named)
      } finally {
        core.sessions.free(handle)
      }
    }
  })
})

describe('the small picture of a workspace (J160)', () => {
  /** Cards moved off whole pixels and below zero, and others given a size, now and then. */
  const varied = (ws: Workspace, random: Random): Workspace => ({
    ...ws,
    views: ws.views.map((view) =>
      view.id !== ROOT_VIEW_ID || random() < 0.4
        ? view
        : {
            ...view,
            positions: Object.fromEntries(Object.entries(view.positions).map(([id, at]) => [id, { x: at.x + Math.round(random() * 4000 - 2000) / 8, y: at.y - Math.round(random() * 4000) / 8 }])),
            sizes: { ...view.sizes, ...Object.fromEntries(Object.keys(view.positions).filter(() => random() < 0.3).map((id) => [id, { width: 100 + Math.round(random() * 2000) / 8, height: 60 + Math.round(random() * 800) / 8 }])) },
          },
    ),
  })

  it('is the web’s, on workspaces of the corpus', () => {
    const counts: Counts = { pictures: 0, none: 0, lines: 0, cut: 0, small: 0, large: 0 }
    for (const { file, name, ws } of workspaces(0.3)) {
      const drawn = varied(ws, drawnFor(`preview ${name}`))
      const theirs = pictured(drawn)
      const difference = same(core.examples.preview(drawn), theirs)
      if (difference) expect.fail(`${file}: ${difference}`)
      if (!theirs.preview) {
        counts['none']!++
        continue
      }
      counts['pictures']!++
      if (theirs.preview.lines.length > 0) counts['lines']!++
      if (theirs.preview.boxes.length === PREVIEW_BOXES) counts['cut']!++
      counts[theirs.frame.width === 1800 ? 'small' : 'large']!++
    }
    expectFloors('previews', counts, PREVIEW_FLOORS)
  })

  it('has the first cards and lines alone, and no line to a card it leaves out', () => {
    const cards = Array.from({ length: PREVIEW_BOXES + 20 }, (_, at) => `o${at}`)
    // Two lines from each card: to the next one, and to one that is left out.
    const lines = cards.flatMap((from, at) => [
      { id: `far${at}`, from, to: cards.at(-1)! },
      { id: `next${at}`, from, to: cards[(at + 1) % cards.length]! },
      { id: `on${at}`, from, to: cards[(at + 2) % cards.length]! },
    ])
    const ws = {
      model: { objects: cards.map((id) => ({ id, kind: 'softwareSystem', name: id })), connections: lines },
      views: [{ id: ROOT_VIEW_ID, positions: Object.fromEntries(cards.map((id, at) => [id, { x: (at % 10) * 300.5, y: Math.floor(at / 10) * 200.25 }])), connections: ['gone', ...lines.map(({ id }) => id)] }],
    } as unknown as Workspace
    const ours = core.examples.preview(ws)
    expect(same(ours, pictured(ws))).toBeUndefined()
    expect(ours.preview?.boxes).toHaveLength(PREVIEW_BOXES)
    expect(ours.preview?.lines).toHaveLength(PREVIEW_LINES)
    expect(core.examples.preview(emptyWorkspace()), 'an empty Overview').toEqual({})
  })
})

describe('what "Examples" says of where one goes (J90)', () => {
  it('is the web’s, on views of the corpus, and refuses where the tool does', () => {
    const counts: Counts = {}
    for (const { file, name, ws } of workspaces(0.15)) {
      // The corpus has few drawings of an interaction that are no sequence diagram.
      const random = drawnFor(`examples ${name}`)
      const drawings = ['umlSequence', 'umlCommunication', 'umlTiming', 'sysmlSequence'] as const
      const redrawn: Workspace = { ...ws, views: ws.views.map((view) => (view.interaction !== undefined && random() < 0.5 ? { ...view, notation: drawings[Math.floor(random() * drawings.length)]! } : view)) }
      eachView(redrawn, (handle, opened, view) => {
        const theirs = examplesMenu(opened, view)
        const difference = same(core.sessions.examplesOffered(handle), theirs)
        if (difference) expect.fail(`${file}, view ${view}: ${difference}`)
        const said = theirs.here ? 'here' : (theirs.refused?.replace(/^.*boxes: (.*?)[.,] .*$/, '$1') ?? 'beside')
        counts[said] = (counts[said] ?? 0) + 1
        if (theirs.refused !== undefined) expect(core.sessions.tool(handle, 'load_example', {}, { at: AT }), `${file}, view ${view}`).toHaveProperty('refused')
      })
    }
    expectFloors('examples', counts, EXAMPLES_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })
})

describe('what "From other workspaces" offers and says (J99)', () => {
  /** Boxes and lines said to come from other workspaces, a team's name now one and now another: the corpus has few. */
  const linked = (ws: Workspace, random: Random): Workspace => {
    const teams = ['w1', 'w2', 'w3', 'other0'].filter(() => random() < 0.6)
    const from = <T extends { id: string }>(item: T): T => {
      const sources = teams.filter(() => random() < 0.3).map((workspace) => ({ workspace, workspaceName: `Team ${workspace}${random() < 0.2 ? ', before' : ''}`, id: item.id }))
      return sources.length > 0 ? { ...item, sources } : item
    }
    return { ...ws, model: { ...ws.model, objects: ws.model.objects.map(from), connections: ws.model.connections.map(from) } }
  }

  it('is the web’s, on views of the corpus and for lists of workspaces made by seed', () => {
    const counts: Counts = { asked: 0, hidden: 0, guest: 0, none: 0, sources: 0, gathered: 0, renamed: 0, gone: 0 }
    for (const { file, name, ws } of workspaces(0.1)) {
      const random = drawnFor(`gather ${name}`)
      eachView(random() < 0.6 ? linked(ws, random) : ws, (handle, opened, view) => {
        const sources = workspaceSources(opened)
        const names = ['Core team', 'Payments team', '  ', 'Ökologie "1"', 'Core team']
        // The sources as they are now, some renamed, some gone, among others; the open one, and one listed twice.
        const known = [
          { id: 'open', name: 'Landscape' },
          ...sources.filter(() => random() < 0.7).map((source) => ({ id: source.workspace, name: random() < 0.4 ? `${source.name}, renamed` : source.name })),
          ...names.filter(() => random() < 0.3).map((each, at) => ({ id: `other${at % 3}`, name: each })),
        ].sort(() => random() - 0.5)
        const current = sources.length > 0 && random() < 0.1 ? sources[0]!.workspace : 'open'
        const guest = random() < 0.2
        const theirs = gatherOffered(view, guest) ? gatherMenu(current, sources, known) : null
        const difference = same(core.sessions.gatherOffered(handle, { guest, current, workspaces: known }), theirs)
        if (difference) expect.fail(`${file}, view ${view}: ${difference}`)
        counts['asked']!++
        if (theirs === null) counts[guest ? 'guest' : 'hidden']!++
        if (theirs?.none) counts['none']!++
        if (theirs?.sources.length) counts['sources']!++
        if (theirs?.workspaces.some((one) => one.gathered)) counts['gathered']!++
        if (theirs?.sources.some((source) => source.now !== source.name)) counts['renamed']!++
        if (theirs?.sources.some((source) => !theirs.workspaces.some((one) => one.id === source.workspace))) counts['gone']!++
      })
    }
    expectFloors('gather', counts, GATHER_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })

  it('says what became of the reading in the web’s words, whatever was not read', () => {
    const some = [[], ['Core team'], ['Core team', 'Payments team'], ['Ökologie "1"', '', 'Core team']]
    const handle = core.sessions.open({}) as number
    try {
      for (const read of [0, 1, 2]) {
        for (const unread of some) {
          // Left out where there is none, as the web has it.
          for (const later of [undefined, ...some.slice(1)]) {
            for (const broken of [undefined, ...some.slice(1)]) {
              const asked = { read, unread, ...(later && { later }), ...(broken && { broken }) }
              expect(same(core.sessions.gatherSaid(handle, asked), gatherSaid(asked)), JSON.stringify(asked)).toBeUndefined()
            }
          }
        }
      }
    } finally {
      core.sessions.free(handle)
    }
  })

  it('goes with the event the web makes: those read come in where another could not be, which the agent’s tool refuses', () => {
    const team = (name: string): Workspace => {
      const event: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name, at: { x: 0, y: 0 } }
      return applyEvent(emptyWorkspace(), event)
    }
    const log = (ws: Workspace) => [{ id: 'e1', type: 'change', at: AT, event: { type: 'checkpointLoaded', workspace: ws } }]
    const handle = core.sessions.open({}) as number
    try {
      core.sessions.set(handle, { person: true })
      const others = [{ id: 'w1', name: 'Payments team' }, { id: 'w2', name: 'Core team' }]
      const offered = () => {
        const menu = core.sessions.gatherOffered(handle, { guest: false, current: 'w0', workspaces: others })
        if (menu === null || !('words' in menu)) throw new Error('not offered')
        return menu
      }
      expect(offered().workspaces.map((one) => one.gathered)).toEqual([false, false])
      const read = core.landscapeOf({ entries: log(team('Shop')), workspace: 'w1', name: 'Payments team' })
      if (!('source' in read)) throw new Error('not read')
      expect(core.sessions.event(handle, { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [read.source] }, AT)).toEqual({ changed: true })
      expect(offered().workspaces.map((one) => one.gathered)).toEqual([true, false])
      expect(offered().sources).toEqual([{ workspace: 'w1', name: 'Payments team', now: 'Payments team' }])
      expect(core.sessions.gatherSaid(handle, { read: 1, unread: ['Core team'] })).toEqual({ cards: ['Core team could not be read: it is gone, or no longer shared with you. What came from it stays as it was.'] })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('refuses a question that lacks what it goes by, instead of an answer that is wrong', () => {
    const handle = core.sessions.open({}) as number
    try {
      const ask = core.sessions.gatherOffered as (handle: number, asked: unknown) => unknown
      for (const asked of [{}, { guest: false, current: 'w0' }, { current: 'w0', workspaces: [] }, { guest: false, workspaces: [] }, { guest: false, current: 'w0', workspaces: [{ id: 'w1' }] }]) {
        expect(ask(handle, asked), JSON.stringify(asked)).toHaveProperty('refused')
      }
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** Half of what ran on 2026-12-27 (`BRING_COUNTS=<file>`). */
const PREVIEW_FLOORS: Counts = { pictures: 1563, none: 61, lines: 550, cut: 426, small: 1269, large: 294 }
const EXAMPLES_FLOORS: Counts = { beside: 1606, here: 15, 'a flow shows its steps': 139, 'a System Context view fills itself': 16, 'a sequence diagram draws an interaction': 48, 'a communication diagram draws an interaction': 11, 'a timing diagram draws an interaction': 15 }
const GATHER_FLOORS: Counts = { asked: 1231, hidden: 550, guest: 251, none: 36, sources: 238, gathered: 211, renamed: 142, gone: 118 }
