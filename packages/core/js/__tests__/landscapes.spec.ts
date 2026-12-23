// What a workspace gives a landscape (J99), in the core against the reference (`landscapeOf` in
// packages/model/src/diagram/gather.ts): of every workspace of the corpus, and of the logs of
// seeded teams that are gathered into one workspace, work on, and are gathered again. What was
// gathered goes into the landscape in both, so that an update meets what the ones before it left.
import { ROOT_VIEW_ID, landscapeOf, record, replay, startHistory } from '@drillgram/model'
import type { GatheredSource, History, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { chains, corpusCases } from './corpus'
import { seeded } from './logWorld'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

const AT = '2026-12-23T08:00:00.000Z'
const EMPTY: Workspace = { model: { objects: [], connections: [] }, views: [{ id: ROOT_VIEW_ID, positions: {}, connections: [] }] }

/** The workspaces of the corpus, each once. */
function workspaces(): Workspace[] {
  const seen = new Map<string, Workspace>()
  for (const { line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    const text = JSON.stringify(workspace)
    if (!seen.has(text)) seen.set(text, workspace)
  }
  return [...seen.values()]
}
/** How many boxes stand in one that stands in another. */
const twoDeep = (ws: Workspace) => ws.model.objects.filter((o) => o.parent !== undefined && ws.model.objects.some((p) => p.id === o.parent && p.parent !== undefined)).length

interface Team {
  workspace: string
  name: string
  /** What its log starts from: a workspace of the corpus, or nothing as every log on the server. */
  base?: Workspace
  entries: unknown[]
  history: History
}
const now = (history: History) => history.states[history.cursor]!

const NAMES = ['Shop', ' shop ', 'Shop  front', 'Bank', 'Ledger', 'Fleet Registry', 'Buyer', 'buyer', '__proto__', '1st', 'Café 😀', 'a>b', 'b']
const KINDS = ['person', 'softwareSystem', 'softwareSystem', 'softwareSystem', 'container', 'component', 'box', 'group']
const WORDS = [undefined, undefined, 'Pays', ' pays ', 'Reads', '', ' ']

/** What a team does next: an entry of its log. */
function nextOf(random: () => number, { history, entries }: Team): unknown {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const ws = now(history)
  const ids = ws.model.objects.map((o) => o.id)
  const change = (event: object) => ({ id: `e${entries.length}`, type: 'change', at: AT, event })
  const said = (key: string, word: string | undefined) => (word === undefined ? {} : { [key]: word })
  const roll = random()
  if (ids.length < 3 || roll < 0.3) {
    const view = random() < 0.6 ? ROOT_VIEW_ID : pick(ws.views).id
    return change({ type: 'objectAdded', view, kind: pick(KINDS), name: pick(NAMES), at: { x: Math.floor(random() * 4000), y: Math.floor(random() * 4000) }, details: { ...said('description', pick(WORDS)), ...(random() < 0.25 && { external: true }) } })
  }
  if (roll < 0.64) {
    // Mostly between two boxes a view shows, and those of the Overview more often than others.
    const view = random() < 0.5 ? ws.views[0]! : pick(ws.views)
    const shown = random() < 0.9 ? Object.keys(view.positions) : ids
    if (shown.length < 2) return null
    return change({ type: 'connected', view: view.id, from: pick(shown), to: pick(shown), ...said('label', pick(WORDS)), ...said('technology', pick(WORDS)) })
  }
  if (roll < 0.76) return change({ type: 'objectMovedInto', object: pick(ids), ...(random() < 0.8 && { into: pick(ids) }) })
  if (roll < 0.82) return change({ type: 'objectEdited', object: pick(ids), name: pick(NAMES), details: { ...said('description', pick(WORDS)), ...(random() < 0.3 && { external: true }) } })
  if (roll < 0.86) return change({ type: 'objectKindChanged', object: pick(ids), kind: pick(KINDS) })
  if (roll < 0.9) return change({ type: 'objectsRemoved', objects: [pick(ids)] })
  if (roll < 0.96) return { id: 'w', type: 'wentTo', position: Math.max(0, history.cursor - Math.floor(random() * 3)) }
  if (roll < 0.98) return { id: 'r', type: 'restored', position: Math.floor(random() * (history.log.length + 1)) }
  if (roll < 0.985) return { type: 'cleared' }
  return pick<unknown>([null, { type: 'later' }, { type: 'change', at: AT, event: { type: 'objectRenamed' } }])
}

describe("what a workspace gives a landscape, as `landscapeOf` says it (J99)", () => {
  it('of every workspace of the corpus, word for word', () => {
    const wrong: string[] = []
    let compared = 0
    let refused = 0
    let related = 0
    let nested = 0
    for (const workspace of workspaces()) {
      const answer = core.landscapeOf({ base: workspace, entries: [], workspace: 'w-1', name: 'Team' })
      if ('unported' in answer) {
        refused++
        continue
      }
      const reference = landscapeOf(workspace, 'w-1', 'Team')
      compared++
      if (reference.relationships.length > 0) related++
      if (twoDeep(workspace) > 0) nested++
      if (JSON.stringify(answer.source) !== JSON.stringify(reference)) wrong.push(firstDifference(reference, answer.source) ?? 'the order of the keys')
    }
    if (process.env.CORE_COUNTS) console.log({ compared, refused, related, nested })
    expect(wrong.slice(0, 5)).toEqual([])
    expect(refused, 'workspaces the core does not take').toBe(0)
    // About half of what the corpus had on 2026-12-23: 11,722, of them 856 with a relationship and
    // 1,049 with a box two deep.
    expect(compared).toBeGreaterThan(5800)
    expect(related).toBeGreaterThan(420)
    expect(nested).toBeGreaterThan(520)
  })

  it('of the changes of the corpus as a log on the server has them, with moves in the history between', () => {
    const random = seeded(99)
    const counts = { logs: 0, boxes: 0, relationships: 0, moved: 0 }
    for (const [at, { file, base, events }] of chains().entries()) {
      const entries: unknown[] = [{ type: 'workspaceBrought', workspace: base }, ...events].map((event) => ({ id: 'e', type: 'change', at: AT, event }))
      if (random() < 0.3) {
        entries.splice(1 + Math.floor(random() * entries.length), 0, { id: 'm', type: 'wentTo', position: Math.floor(random() * entries.length) }, null, { type: 'later' })
        counts.moved++
      }
      const reference = landscapeOf(now(replay(entries)), 'w-1', 'Team')
      expect(core.landscapeOf({ entries, workspace: 'w-1', name: 'Team' }), `${file}, chain ${at}`).toEqual({ source: reference })
      counts.logs++
      if (reference.boxes.length > 0) counts.boxes++
      if (reference.relationships.length > 0) counts.relationships++
    }
    if (process.env.CORE_COUNTS) console.log(counts)
    // About half of what the corpus had on 2026-12-23: 2,135, 958, 226 and 637.
    expect(counts.logs).toBeGreaterThan(1060)
    expect(counts.boxes).toBeGreaterThan(470)
    expect(counts.relationships).toBeGreaterThan(110)
    expect(counts.moved).toBeGreaterThan(310)
  })

  it('of the logs of many teams, gathered first and again after they worked on, and the landscape made of them', () => {
    const rich = workspaces().filter((ws) => ws.model.objects.length < 120).sort((a, b) => twoDeep(b) - twoDeep(a)).slice(0, 60)
    const counts = { gathered: 0, updated: 0, changedUpdates: 0, boxes: 0, relationships: 0, external: 0, throughParts: 0, largest: 0 }
    for (let round = 0; round < 120; round++) {
      const random = seeded(9900 + round)
      const teams: Team[] = Array.from({ length: 2 + Math.floor(random() * 23) }, (_, i) => {
        const base = random() < 0.3 ? rich[Math.floor(random() * rich.length)] : undefined
        return { workspace: `w-${i}`, name: `Team ${i % 5}`, ...(base && { base }), entries: [], history: startHistory(base ?? EMPTY) }
      })
      counts.largest = Math.max(counts.largest, teams.length)
      const works = (team: Team, changes: number) => {
        for (let i = 0; i < changes; i++) {
          const entry = nextOf(random, team)
          team.entries.push(entry)
          team.history = replay([entry], team.history)
        }
      }
      for (const team of teams) works(team, Math.floor(random() * 25))
      let landscape = startHistory(EMPTY)
      const handle = core.histories.open()
      try {
        for (let time = 0; time < 4; time++) {
          const chosen = time === 0 ? teams : teams.filter(() => random() < 0.8)
          const sources = chosen.map((team): GatheredSource => {
            const reference = landscapeOf(now(team.history), team.workspace, team.name)
            const answer = core.landscapeOf({ ...(team.base && { base: team.base }), entries: team.entries, workspace: team.workspace, name: team.name })
            expect('source' in answer && JSON.stringify(answer.source), `round ${round}, ${team.workspace}`).toBe(JSON.stringify(reference))
            counts.boxes += reference.boxes.length
            counts.relationships += reference.relationships.length
            const lines = now(team.history).model.connections
            counts.throughParts += reference.relationships.filter((one) => !lines.some((line) => line.from === one.from && line.to === one.to)).length
            counts.external += reference.boxes.filter((box) => box.external).length
            return reference
          })
          const event = { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources, ...(time > 0 && { update: true }) } as WorkspaceEvent
          const before = landscape
          landscape = record(landscape, event, AT)
          core.histories.apply(handle, { op: 'change', id: `e${time}`, event, at: AT })
          expect(firstDifference(now(landscape), core.histories.view(handle).workspace), `round ${round}, gathered ${time}`).toBeUndefined()
          expect(canonical(core.histories.view(handle).workspace)).toBe(canonical(now(landscape)))
          if (time === 0) counts.gathered++
          else {
            counts.updated++
            if (landscape !== before) counts.changedUpdates++
          }
          for (const team of teams) if (random() < 0.6) works(team, 1 + Math.floor(random() * 6))
        }
      } finally {
        core.histories.free(handle)
      }
    }
    if (process.env.CORE_COUNTS) console.log(counts)
    expect(counts.gathered).toBe(120)
    expect(counts.updated).toBe(360)
    // About half of what ran on 2026-12-23: 348, 11,706, 2,192, 197 and 2,959.
    expect(counts.changedUpdates, 'updates that changed the landscape').toBeGreaterThan(170)
    expect(counts.boxes).toBeGreaterThan(5800)
    expect(counts.relationships).toBeGreaterThan(1090)
    expect(counts.throughParts, 'relationships of parts alone').toBeGreaterThan(95)
    expect(counts.external).toBeGreaterThan(1450)
  })
})

describe('by hand (J99)', () => {
  const said = (request: Parameters<SmallCore['landscapeOf']>[0]) => core.landscapeOf(request)
  const box = (id: string, kind: string, more: object = {}) => ({ id, kind, name: id, ...more })
  const of = (objects: object[], connections: object[]) => ({ base: { ...EMPTY, model: { objects, connections } } as Workspace, entries: [], workspace: 'w', name: 'Team' })

  it('gives the people and systems that stand on the Overview, and says of a line between their parts who the systems are', () => {
    const request = of(
      [box('Buyer', 'person', { description: 'Buys', technology: undefined }), box('Shop', 'softwareSystem', { external: false }), box('Bank', 'softwareSystem', { external: true }), box('Web', 'container', { parent: 'Shop' }), box('Cart', 'component', { parent: 'Web' }), box('Loose', 'container'), box('Note', 'box')],
      [
        { id: 'c1', from: 'Buyer', to: 'Cart', label: 'Buys with' },
        { id: 'c2', from: 'Buyer', to: 'Web', label: 'Looks at' },
        { id: 'c3', from: 'Web', to: 'Cart', label: 'Calls' },
        { id: 'c4', from: 'Cart', to: 'Bank', label: 'Pays', technology: 'HTTPS' },
        { id: 'c5', from: 'Shop', to: 'Bank', technology: 'SEPA' },
        { id: 'c6', from: 'Shop', to: 'Bank', label: 'Late' },
        { id: 'c7', from: 'Bank', to: 'Shop' },
        { id: 'c8', from: 'Loose', to: 'Bank' },
        { id: 'c9', from: 'Shop', to: 'Nobody' },
      ],
    )
    const source = {
      workspace: 'w',
      name: 'Team',
      boxes: [{ id: 'Buyer', kind: 'person', name: 'Buyer', description: 'Buys' }, { id: 'Shop', kind: 'softwareSystem', name: 'Shop' }, { id: 'Bank', kind: 'softwareSystem', name: 'Bank', external: true }],
      relationships: [{ from: 'Buyer', to: 'Shop', label: 'Buys with' }, { from: 'Shop', to: 'Bank', technology: 'SEPA' }, { from: 'Bank', to: 'Shop' }],
    }
    expect(landscapeOf(request.base, 'w', 'Team')).toEqual(source)
    expect(said(request)).toEqual({ source })
  })

  it('ends at a box that stands in itself, at one whose box is not there, and takes the last of two of one id', () => {
    const request = of(
      [box('A', 'softwareSystem'), box('B', 'container', { parent: 'C' }), box('C', 'container', { parent: 'B' }), box('D', 'container', { parent: 'gone' }), box('E', 'container', { parent: 'twice' }), box('twice', 'softwareSystem', { parent: 'A' }), box('twice', 'softwareSystem')],
      [{ id: 'c1', from: 'A', to: 'B' }, { id: 'c2', from: 'D', to: 'A' }, { id: 'c3', from: 'A', to: 'E' }],
    )
    expect(landscapeOf(request.base, 'w', 'Team').relationships).toEqual([{ from: 'A', to: 'twice' }])
    expect(said(request)).toEqual({ source: landscapeOf(request.base, 'w', 'Team') })
  })

  it('says the workspace as it is now: after an undo, after a clear, and nothing of an empty log', () => {
    const added = (name: string) => ({ id: name, type: 'change', at: AT, event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name } })
    const names = (entries: unknown[]) => {
      const answer = said({ entries, workspace: 'w', name: 'Team' })
      return 'source' in answer ? answer.source.boxes.map((one) => one.name) : answer
    }
    expect(names([])).toEqual([])
    expect(names([added('A'), added('B')])).toEqual(['A', 'B'])
    expect(names([added('A'), added('B'), { id: 'w', type: 'wentTo', position: 1 }])).toEqual(['A'])
    expect(names([added('A'), { id: 'x', type: 'cleared' }, added('C')])).toEqual(['C'])
  })

  it('says what it cannot take, and keeps nothing', () => {
    const kept = core.histories.kept()
    const icon = { id: 'e1', type: 'change', at: AT, event: { type: 'exampleLoaded', edition: '2' } }
    expect(said({ entries: [icon], workspace: 'w', name: 'Team' })).toEqual({ unported: expect.any(String) })
    expect(() => core.landscapeOf('{"entries": 5}')).toThrow('no log')
    expect(core.histories.kept()).toBe(kept)
  })
})
