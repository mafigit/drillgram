// The session in the core against the reference (#119, sessionWorld.ts), slice 4a: the examples of
// the catalogue (J90) and landscapes gathered from other workspaces (J99).
import { describe, expect, it } from 'vitest'
import { EXAMPLES, ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { canonical } from '../canonical'
import type { ToolOptions } from '../index'
import type { OtherWorkspace } from './outside'
import { core, AT, historyOf, pick, someOf, runFamilies, inBoth, shop, ids, changeOf, boxAdded, joined } from './sessionWorld'
import type { Said, Call, FamilyOf, Prepare, Answered } from './sessionWorld'
import { around, earlier } from './sessionFamilies'

const TEAM = (name: string, events: WorkspaceEvent[]) => ({ name, log: events.map(changeOf) })

/** The other workspaces, made anew for each session: a team's log changes under it (`TEAM_NEWS`). */
const otherWorkspaces = (): OtherWorkspace[] => [
  { id: 'w-pay', ...TEAM('Payments team', [boxAdded('person', 'Buyer', 0, { description: 'Buys books' }), boxAdded('softwareSystem', 'Payments', 400), boxAdded('softwareSystem', 'Bank', 800, { external: true }), joined('Buyer', 'Payments', 'Pays', 'HTTPS'), joined('Payments', 'Bank', 'Charges')]) },
  { id: 'w-shop', ...TEAM('Retail team', [boxAdded('softwareSystem', 'Shop', 0), boxAdded('person', ' buyer ', 400), boxAdded('container', 'Web app', 0, undefined, 'inside-Shop'), boxAdded('box', 'Not gathered', 800), joined('buyer', 'Webapp', 'Buys with')]) },
  { id: 'w-empty', name: 'Empty', log: [] },
  { id: 'w-twin', ...TEAM('Payments team', [boxAdded('softwareSystem', 'Ledger', 0)]) },
  { id: 'w-gone', name: 'Gone' },
  { id: 'w-lost', name: 'Löst & fünd' },
]
/** Changes a team makes to its workspace while the session goes on. */
const TEAM_NEWS: WorkspaceEvent[] = [
  { type: 'objectEdited', object: 'Payments', name: 'Payment service', details: { description: 'Takes the money' } } as WorkspaceEvent,
  boxAdded('softwareSystem', 'Fraud', 1200),
  { type: 'objectsRemoved', objects: ['Bank'] } as WorkspaceEvent,
  { type: 'objectsRemoved', objects: ['Payments'] } as WorkspaceEvent,
]

const EXAMPLE_IDS = EXAMPLES.map((example) => example.id)

/** The families of slice 4a, mixed with those of the slices before. */
const BRINGS = {
  /** Examples loaded into an empty workspace and onto views of every kind, undone and loaded again. */
  examples: (random, ws, open, length, reference) => {
    const roll = random()
    const small = ws.model.objects.length < 150
    if (roll < (small ? 0.4 : 0.04)) return { name: 'load_example', args: random() < 0.25 ? {} : { example: pick(random, random() < 0.93 ? EXAMPLE_IDS : ['nope', '', null, 5, 'Bookshop']) } }
    if (roll < 0.5) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.58) return { name: 'open_view', args: { inside_box_id: around(random, ws, open).box() } }
    if (roll < 0.63) return { name: 'create_view', args: { context_of: around(random, ws, open).box() } }
    if (roll < 0.68) return { name: 'create_flow', args: { name: 'Checkout' } }
    if (roll < 0.72) return { name: 'delete_boxes', args: { box_ids: ws.model.objects.filter((o) => o.parent === undefined).slice(0, 100).map((o) => o.id) } }
    if (roll < 0.78) return { name: 'read_diagram', args: {} }
    if (roll < 0.86) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return earlier(random, ws, open, length, reference)
  },
  /** Landscapes gathered by name and by id, their sources changed, brought up to date, boxes of them edited here. */
  landscapes: (random, ws, open, length, reference) => {
    const others = reference.outside.workspaces!
    const roll = random()
    if (roll < 0.28) {
      const readable = others.filter((one) => one.log)
      const asked = someOf(random, random() < 0.85 ? readable : others, 3).map((one) => (random() < 0.5 ? one.id : random() < 0.8 ? one.name : ` ${one.name} `))
      if (random() < 0.1) asked.push(pick(random, ['Nobody', '', ' ', 'x'.repeat(201), 'payments team']))
      return { name: 'gather_workspaces', args: { workspaces: random() < 0.96 ? asked : pick(random, [[], 'Payments team', Array(51).fill('Empty'), undefined]) } }
    }
    if (roll < 0.42) return { name: 'update_from_sources', args: random() < 0.95 ? {} : { extra: 1 } }
    if (roll < 0.62) {
      // The team works on: its next answer is another.
      const team = pick(random, others.filter((one) => one.log))
      if (random() < 0.12) delete team.log
      else team.log!.push(changeOf(pick(random, TEAM_NEWS)))
      return { name: 'update_from_sources', args: {} }
    }
    if (roll < 0.7) return { name: 'read_workspace', args: {} }
    if (roll < 0.76) return { name: 'delete_boxes', args: { box_ids: [around(random, ws, open).box()] } }
    if (roll < 0.84) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>
type Brings = keyof typeof BRINGS

/** Half the starts of the examples from an empty workspace, one of them with a view opened by name. */
const BRING_STARTS: Partial<Record<Brings, Prepare>> = {
  examples: (random, ws) => (random() < 0.5 ? [{ type: 'objectsRemoved', objects: ws.model.objects.map((o) => o.id) } as WorkspaceEvent] : []),
}
const BRING_TOOLS = ['load_example', 'gather_workspaces', 'update_from_sources'] as const
/** The fewest calls compared per family, a little below what was measured on 2026-12-22 (examples 1497, landscapes 1500, of 1500 each): never lowered. */
const BRING_FLOORS: Record<Brings, number> = { examples: 1470, landscapes: 1480 }

describe('the session in the core against sessionEditor, slice 4a: examples and landscapes (#119)', () => {
  it('runs seeded sequences of examples loaded and landscapes gathered, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(BRINGS, 1196, 300, BRING_STARTS, { outside: () => ({ workspaces: otherWorkspaces() }) })
    console.log(`session brings: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session brings answered: ${JSON.stringify(Object.fromEntries([...answered].filter(([tool]) => (BRING_TOOLS as readonly string[]).includes(tool))))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(BRING_FLOORS)) expect(compared.get(family as Brings), family).toBeGreaterThan(floor)
    expect(BRING_TOOLS.filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/** The id an answer gives what it made. */
const madeId = (said: Said[], n: number) => (said[n] as Answered).answer['id'] as string

describe('each tool of slice 4a by hand, with its refusals (#119)', () => {
  const [s, b] = ids() as [string, string]

  it('loads each example into an empty workspace, the bookshop where none is named', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'load_example', args: {} },
      { name: 'read_diagram', args: {} },
      ...EXAMPLE_IDS.flatMap((example): Call[] => [
        { name: 'move_history', args: { action: 'go_to', position: 0 } },
        { name: 'load_example', args: { example } },
        { name: 'read_history', args: {} },
      ]),
    ])
    expect(said[0]).toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    expect((said[1] as Answered).answer['elements']).not.toEqual([])
    // Each is a set of its own, and a log keeps which one it loaded, in which edition.
    expect(new Set(said.slice(4).filter((_, i) => i % 3 === 0).map((one) => canonical(one))).size).toBe(EXAMPLE_IDS.length)
  })

  it('fills an empty workspace whatever view is open, and says the view that was', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'create_view', args: { name: 'Mine' } },
      { name: 'load_example', args: { example: 'aws-serverless' } },
      { name: 'read_diagram', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'create_flow', args: { name: 'Nothing yet' } },
      { name: 'load_example', args: { example: 'bookshop' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { view_id: madeId(said, 0) } })
    expect(said[1]).not.toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    expect(said[5]).toMatchObject({ answer: { view_id: expect.any(String) } })
  })

  it('adds an example beside what is there: on the Overview, twice, inside a box and inside a deployment node', async () => {
    await inBoth(emptyWorkspace(), [...shop, boxAdded('deploymentNode', 'Cloud', 800)], [
      { name: 'load_example', args: { example: 'gcp-gke' } },
      { name: 'load_example', args: {} },
      { name: 'load_example', args: {} },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'load_example', args: { example: 'aws-three-tier' } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: 'Cloud' } },
      { name: 'load_example', args: { example: 'gcp-analytics' } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('loads no example onto a flow, a System Context view or a drawing of an interaction, and none it does not know', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, joined(b, s, 'Buys')], [
      { name: 'create_flow', args: { name: 'Checkout' } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'Sequence', lifeline_box_ids: [b, s] } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Timing', interaction_id: 'interaction-1', notation: 'umlTiming' } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Communication', interaction_id: 'interaction-1', notation: 'umlCommunication' } },
      { name: 'load_example', args: {} },
      { name: 'load_example', args: { example: 'nope' } },
      { name: 'load_example', args: { example: null } },
      { name: 'load_example', args: 5 },
    ])
    const flow = { refused: 'An example goes onto a diagram of boxes, not a flow or a System Context view. Open another view.' }
    const drawing = (what: string) => ({ refused: `An example goes onto a diagram of boxes: a ${what} draws an interaction, its cards are its lifelines. Open another view.` })
    expect(said[1]).toEqual(flow)
    expect(said[4]).toEqual(flow)
    expect(said[7]).toEqual(drawing('sequence diagram'))
    expect(said[10]).toEqual(drawing('timing diagram'))
    expect(said[13]).toEqual(drawing('communication diagram'))
    expect(said[14]).toEqual({ refused: `Input validation error: Invalid arguments for tool load_example: example: Invalid option: expected one of ${EXAMPLE_IDS.map((id) => `"${id}"`).join('|')}` })
    expect(said[16]).toEqual({ refused: 'Input validation error: Invalid arguments for tool load_example: Invalid input: expected object, received number' })
  })

  it('gathers other workspaces by id, by name and padded, the first of a name, and brings their news in', async () => {
    const outside = { workspaces: otherWorkspaces() }
    const news = (event: WorkspaceEvent, call: Call) => () => {
      outside.workspaces[0]!.log!.push(changeOf(event))
      return call
    }
    const update: Call = { name: 'update_from_sources', args: {} }
    const said = await inBoth(emptyWorkspace(), [boxAdded('person', 'BUYER', 0), boxAdded('softwareSystem', 'Own', 400)], [
      update,
      { name: 'gather_workspaces', args: { workspaces: [' Payments team '] } },
      { name: 'gather_workspaces', args: { workspaces: ['Payments team'] } },
      { name: 'gather_workspaces', args: { workspaces: ['w-twin', 'w-shop', 'Empty'] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_diagram', args: {} },
      update,
      news(TEAM_NEWS[0]!, update),
      news(TEAM_NEWS[1]!, update),
      news(TEAM_NEWS[2]!, update),
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_diagram', args: {} },
    ], outside)
    expect(said[0]).toEqual({ refused: 'Nothing was gathered from another workspace yet: use gather_workspaces.' })
    expect(said[1]).toMatchObject({ answer: { sources: [{ workspace: 'w-pay', name: 'Payments team' }], boxes: [{ name: 'Buyer' }, { name: 'Payments' }, { name: 'Bank', external: true }] } })
    expect(said[2]).toEqual({ answer: { changed: false } })
    // The boxes of the workspaces asked for now, those of the one gathered before left out unless they share them.
    expect(((said[3] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).not.toContain('Payments')
    expect(((said[3] as Answered).answer['sources'] as unknown[]).length).toBe(3)
    expect(said[6]).toEqual({ answer: { changed: false } })
    expect(((said[7] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).toContain('Payment service')
    expect(((said[9] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).not.toContain('Bank')
  })

  it('refuses a workspace that is none, names the others, and says which could not be read', async () => {
    const outside = { workspaces: otherWorkspaces() }
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'gather_workspaces', args: { workspaces: ['Payments team', 'Nobody'] } },
      { name: 'gather_workspaces', args: { workspaces: ['payments team'] } },
      { name: 'gather_workspaces', args: { workspaces: ['Gone', 'w-pay', 'w-lost'] } },
      { name: 'read_history', args: {} },
      { name: 'gather_workspaces', args: { workspaces: ['w-pay'] } },
      () => {
        delete outside.workspaces[0]!.log
        return { name: 'update_from_sources', args: {} }
      },
      { name: 'gather_workspaces', args: { workspaces: [] } },
      { name: 'gather_workspaces', args: { workspaces: ['  ', 'x'.repeat(201)] } },
      { name: 'gather_workspaces', args: { workspaces: Array(51).fill('') } },
      { name: 'gather_workspaces', args: {} },
      () => {
        outside.workspaces[1]!.later = true
        return { name: 'gather_workspaces', args: { workspaces: ['Empty', 'w-shop'] } }
      },
      () => {
        Object.assign(outside.workspaces[1]!, { later: false, breaks: true })
        return { name: 'gather_workspaces', args: { workspaces: ['Empty', 'w-shop'] } }
      },
    ], outside)
    const names = 'Payments team, Retail team, Empty, Payments team, Gone, Löst & fünd'
    expect(said[0]).toEqual({ refused: `Unknown workspace: Nobody. The others are: ${names}.` })
    expect(said[1]).toEqual({ refused: `Unknown workspace: payments team. The others are: ${names}.` })
    expect(said[2]).toEqual({ refused: 'Could not read Gone, Löst & fünd: it is gone, or no longer shared with you.' })
    expect(said[5]).toEqual({ refused: 'Could not read Payments team: it is gone, or no longer shared with you.' })
    expect(said[6]).toEqual({ refused: 'Input validation error: Invalid arguments for tool gather_workspaces: workspaces: Too small: expected array to have >=1 items' })
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool gather_workspaces: workspaces: Invalid input: expected array, received undefined' })
    expect(said[10]).toEqual({ refused: 'Could not read Retail team: it holds a change that this version of Drillgram cannot read.' })
    expect(said[11]).toEqual({ refused: 'Could not read Retail team: something in Drillgram broke over it.' })
  })

  it('knows no other workspace where the client has none, and reads none it cannot', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'gather_workspaces', args: { workspaces: ['A'] } }])
    expect(said[0]).toEqual({ refused: 'Unknown workspace: A. The others are: none.' })
    const linked = historyOf(emptyWorkspace(), [{ type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [{ workspace: 'w-1', name: 'Team', boxes: [{ id: 'A', kind: 'person', name: 'A' }], relationships: [] }] } as WorkspaceEvent]).states.at(-1)!
    expect((await inBoth(linked, [], [{ name: 'update_from_sources', args: {} }]))[0]).toEqual({ refused: 'Could not read Team: it is gone, or no longer shared with you.' })
  })

  it('says what it wants of the client before it changes anything, one round after the other', () => {
    const handle = core.sessions.open()
    if (typeof handle !== 'number') throw new Error('no session')
    try {
      const ask = (options: ToolOptions) => core.sessions.tool(handle, 'gather_workspaces', { workspaces: ['Team'] }, { at: AT, ...options })
      const workspaces = [{ id: 'w-1', name: 'Team' }]
      expect(ask({})).toEqual({ wants: [{ want: 'workspaces' }] })
      expect(ask({ workspaces })).toEqual({ wants: [{ want: 'landscapes', chosen: [{ workspace: 'w-1', name: 'Team' }] }] })
      expect(core.sessions.state(handle).length).toBe(0)
      const sources = [{ workspace: 'w-1', name: 'Team', boxes: [{ id: 'A', kind: 'person', name: 'A' }], relationships: [] }]
      expect(ask({ workspaces, landscapes: { sources, unread: [] } })).toMatchObject({ answer: { sources: [{ workspace: 'w-1', name: 'Team' }] } })
      expect(core.sessions.state(handle).length).toBe(1)
    } finally {
      core.sessions.free(handle)
    }
  })
})
