// A workspace that an earlier version of the app wrote, read in the core as the reference reads it
// (`upgrade` in packages/model's workspace.ts): the start view called `context`, a C4 level on every
// view, a System Context view beside the view inside a system, up to six icons on a card, and an
// interaction held by its view. A browser may keep one from before the app had a server (J61), and a
// log on the server one that was brought then.
//
// First as those versions wrote them (earlierForms.json; docs/agents/core.md, "What earlier versions
// wrote", says how they were found), by every way they can come in; then the workspaces of the corpus,
// made old.
import { ROOT_VIEW_ID, landscapeOf, parseWorkspace, replay } from '@drillgram/model'
import type { LogEntry, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { checked } from '../logCheck'
import { WorkspaceLog } from '../workspaceLog'
import type { LogDeps } from '../workspaceLog'
import { loadBuild } from './builds'
import { drawnFor } from './byName'
import { corpusCases } from './corpus'
import earlier from './earlierForms.json'
import { wholeOf } from './logWorld'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

/** The workspaces of the corpus that are read as they are, each once. */
const workspaces = (() => {
  const seen = new Set<string>()
  const found: string[] = []
  for (const { line } of corpusCases()) {
    const text = JSON.stringify((JSON.parse(line) as { workspace: Workspace }).workspace)
    if (seen.has(text) || text.length > 200_000) continue
    seen.add(text)
    found.push(text)
  }
  return found
})()

/** The workspace read, in both alike, or refused in both; what it says of them. */
function both(workspace: unknown, where: string): Workspace | undefined {
  const text = JSON.stringify(workspace)
  let theirs: Workspace | undefined
  try {
    theirs = parseWorkspace(text)
  } catch {
    theirs = undefined
  }
  const answer = core.parseHistory(`{"base":${text},"log":[],"cursor":0}`)
  if ('unported' in answer) throw new Error(`${where}: not ported: ${answer.unported}`)
  const ours = 'history' in answer ? answer.history.base : undefined
  if (canonical(ours ?? null) !== canonical(theirs ?? null)) throw new Error(`${where}: ${firstDifference(theirs, ours)}`)
  return theirs
}

type Any = Record<string, any>

/** Something an earlier version wrote: `from` says when, in which commit, and in which of its tests. */
interface Written {
  from: string
  workspace?: unknown
  /** A change it made to that workspace. */
  event?: unknown
  /** A history as it was kept in the browser. */
  history?: unknown
}
const FORMS = earlier as Written[]
const AT = '2026-12-02T12:00:00.000Z'
const change = (id: string, event: unknown) => ({ id, type: 'change', at: AT, event }) as LogEntry
const SHOP = change('shop', { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'A shop of its own' })

/**
 * Those of a workspace that can be read: a broken one is in no log, as the app reads what it brings
 * before it writes it. (The reference passes over one in a log; the core says it cannot tell.)
 */
const WHOLE = FORMS.filter(({ workspace }) => {
  try {
    return parseWorkspace(JSON.stringify(workspace)) !== undefined
  } catch {
    return false
  }
})

/** The logs a form can stand in: brought into an empty workspace, or loaded over what is there, as a course's checkpoint is. */
const logsOf = ({ workspace, event }: Written): LogEntry[][] => {
  const then = event === undefined ? [SHOP] : [change('then', event), SHOP]
  return [
    [change('brought', { type: 'workspaceBrought', workspace }), ...then],
    [SHOP, change('loaded', { type: 'checkpointLoaded', tutorial: 'c4', module: 1, workspace }), ...then, { id: 'back', type: 'wentTo', position: 1 }],
  ]
}

describe('what an earlier version wrote, as it wrote it', () => {
  it('is read from a browser that kept it as the reference reads it', () => {
    let read = 0
    for (const { from, workspace, history, event } of FORMS) {
      const kept = { history: JSON.stringify(history ?? { base: workspace, log: event === undefined ? [] : [{ at: AT, event }], cursor: 0 }) }
      expect(checked(core, kept), from).toEqual(expect.toBeOneOf(['alike', 'refused']))
      if (checked(core, kept) === 'alike') read++
    }
    // Of 33 on 2026-12-23; the others are broken in both.
    expect(read).toBeGreaterThanOrEqual(24)
  })

  it('opens from a log that holds it, and from a log that went on from version to version', () => {
    expect(WHOLE.length).toBeGreaterThanOrEqual(24)
    const logs = WHOLE.flatMap(logsOf)
    for (const log of [...logs, logs.flat(), logs.flatMap((log) => [...log, { type: 'cleared' } as LogEntry])]) expect(checked(core, { log }), JSON.stringify(log[0]).slice(0, 200)).toBe('alike')
  })

  it('gives a landscape what the reference says it does (J99)', () => {
    let boxes = 0
    for (const entries of WHOLE.flatMap(logsOf)) {
      const history = replay(entries)
      const theirs = landscapeOf(history.states[history.cursor]!, 'w', 'Team')
      const ours = core.landscapeOf({ entries, workspace: 'w', name: 'Team' })
      expect('source' in ours && canonical(ours.source)).toBe(canonical(theirs))
      boxes += theirs.boxes.length
    }
    expect(boxes).toBeGreaterThan(0)
  })

  it('is taken from what waited in the browser, from a page still open that sends it, and from what the server says it has', async () => {
    const say = async (open: (deps: LogDeps) => Promise<Pick<WorkspaceLog, 'history' | 'tentative' | 'received' | 'pull'>>, [first, ...more]: LogEntry[]) => {
      const entries = [{ seq: 1, entry: first! }]
      const deps: LogDeps = {
        server: { read: async (after) => ({ head: entries.length, entries: entries.slice(after) }), append: async () => ({ ok: false, head: entries.length }), clear: async () => ({ head: 0 }) },
        outbox: { load: () => ({ after: 0, entries: [SHOP] }), save: () => {} },
        onHistory: () => {},
        onProblem: () => {},
        newId: () => 'new',
        wait: () => new Promise(() => {}),
      }
      const log = await open(deps)
      const said = [wholeOf(log.history)]
      log.tentative(1, more)
      said.push(wholeOf(log.history))
      more.forEach((entry) => entries.push({ seq: entries.length + 1, entry }))
      log.received(entries.length, entries.slice(1))
      await log.pull()
      said.push(wholeOf(log.history))
      return said
    }
    for (const log of WHOLE.flatMap(logsOf)) {
      const [ours, theirs] = [await say((deps) => WorkspaceLog.open(core, deps), log), await say((deps) => Reference.open(deps), log)]
      expect(ours).toEqual(theirs)
      expect(new Set(theirs).size).toBeGreaterThan(1)
    }
  })
})

describe('a workspace of an earlier version', () => {
  it('is read as the reference reads it, whatever it was written with', () => {
    const counts = { read: 0, refused: 0, levels: 0, contexts: 0, started: 0, icons: 0, interactions: 0 }
    workspaces.forEach((text, at) => {
      const random = drawnFor(`made old: ${text}`)
      const ws = JSON.parse(text) as Any
      const made: (keyof typeof counts)[] = []
      if (random() < 0.8) {
        made.push('levels')
        for (const view of ws.views) if (random() < 0.9) view.level = view.id === ROOT_VIEW_ID ? 'context' : ['container', 'component', 'code', 'context', 5][Math.floor(random() * 5)]
      }
      if (random() < 0.5 && ws.views.length > 0) {
        made.push('started')
        const start = ws.views.find((view: Any) => view.id === ROOT_VIEW_ID) ?? ws.views[0]
        start.id = 'context'
        if (random() < 0.9) start.level = 'context'
      }
      const systems = ws.model.objects.filter((object: Any) => object.kind === 'softwareSystem')
      if (systems.length > 0 && random() < 0.5) {
        made.push('contexts')
        ws.views.push({ id: `context-${systems[0].id}`, level: 'context', scope: systems[0].id, positions: { [systems[0].id]: { x: 0, y: 0 } }, connections: [] })
      }
      if (ws.model.objects.length > 0 && random() < 0.5) {
        made.push('icons')
        for (const object of ws.model.objects) if (random() < 0.5) object.icons = ['postgresql', 'redis', 'kafka', 'Bad'].slice(Math.floor(random() * 2), 2 + Math.floor(random() * 3))
      }
      const drawn = ws.views.filter((view: Any) => typeof view.interaction === 'string' && ws.interactions?.[view.interaction])
      if (drawn.length > 0) {
        made.push('interactions')
        for (const view of drawn) if (random() < 0.8) view.interaction = structuredClone(ws.interactions[view.interaction])
        if (random() < 0.5) delete ws.interactions
      }
      if (both(ws, `workspace ${at} with ${made.join(', ')}`)) {
        counts.read++
        for (const one of made) counts[one]++
      } else counts.refused++
    })
    if (process.env.CORE_COUNTS) console.log(counts)
    // About half of what ran on 2026-12-23.
    expect(counts.read).toBeGreaterThan(5_800)
    expect(counts.refused).toBeGreaterThan(60)
    expect(counts.levels).toBeGreaterThan(4_600)
    expect(counts.contexts).toBeGreaterThan(1_250)
    expect(counts.started).toBeGreaterThan(2_900)
    expect(counts.icons).toBeGreaterThan(2_900)
    expect(counts.interactions).toBeGreaterThan(330)
  })

  it('says what each of it became', () => {
    const shop = { id: 'Shop', kind: 'softwareSystem', name: 'Shop', icons: ['postgresql', 'redis'] }
    const api = { id: 'Api', kind: 'container', name: 'Api', parent: 'Shop' }
    const view = (id: string, more: object) => ({ id, positions: {}, connections: [], ...more })
    const interaction = { lifelines: [], messages: [], fragments: [] }
    const read = both(
      {
        model: { objects: [shop, api], connections: [] },
        views: [view('context', { level: 'context', positions: { Shop: { x: 1, y: 2 } } }), view('context-shop', { level: 'context', scope: 'Shop' }), view('inside-shop', { level: 'container', scope: 'Shop', positions: { Api: { x: 3, y: 4 } } })],
      },
      'by hand',
    )
    expect(read?.views).toEqual([view(ROOT_VIEW_ID, { positions: { Shop: { x: 1, y: 2 } } }), view('inside-shop', { scope: 'Shop', positions: { Api: { x: 3, y: 4 } } })])
    expect(read?.model.objects[0]!.icons).toEqual(['postgresql'])
    // Of no level, a view called so is one of any name.
    expect(both({ model: { objects: [], connections: [] }, views: [view('context', {})] }, 'no level')?.views.map(({ id }) => id)).not.toEqual([ROOT_VIEW_ID])
    both({ model: { objects: [], connections: [] }, views: [view(ROOT_VIEW_ID, {}), view('view-2', { name: 'Buy', interaction, notation: 'umlSequence' })], interactions: { 'interaction-7': interaction } }, 'an interaction in its view')
  })
})
