// The session in the core against the reference (#119, sessionWorld.ts): `arrange_diagram`, the
// layout engine linked into the core, the reference with the engine's own module.
import { describe, expect, it, vi } from 'vitest'
import { CARD, ROOT_VIEW_ID, emptyWorkspace, nestedCards } from '@drillgram/model'
import type { Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { canonical } from '../canonical'
import type { ToolOptions } from '../index'
import { clientCounting } from './coreMeasure'
import { corpusViews, importedViews } from './sysmlTexts'
import type { Outside } from './outside'
import { flatWorld, framedWorld, nestedWorld, ruledIn } from './arrangeWorlds'
import { seeded } from './byName'
import { chainOf } from './corpus'
import { core, measured, arranged, AT, bothOf, historyOf, pick, someOf, placeOf, runFamilies, inBoth, shop, ids, handMade, coreUnported, answerOf } from './sessionWorld'
import type { FamilyOf, Prepare } from './sessionWorld'
import { around, STORY_STARTS } from './sessionFamilies'

describe('arrange_diagram, with the layout engine linked into the core (#119)', () => {
  /** As many cards as are arranged at once here: the engine takes seconds for some thirty, in both. */
  const FEW = 14
  /** What the open view had that Arrange has a rule for, at the last arrange asked. */
  let ruled: string[] = []
  const seen: Record<string, number> = {}

  /** The open view arranged, whole or some of it; other views opened, cards moved, framed and stuck, and changes undone between. */
  const arranges: FamilyOf = (random, ws, open, _length, reference) => {
    const { view, cards, all, box, boxes } = around(random, ws, open)
    const roll = random()
    const inside = random() < 0.6 && cards.length > 0
    if (roll < 0.2 || (cards.length < 2 && roll < 0.6)) {
      // The view there is most to say of, now and then: the sessions open on the Overview.
      if (random() < 0.5) return { name: 'open_view', args: { view_id: [...ws.views].sort((a, b) => ruledIn(ws, b).length - ruledIn(ws, a).length)[0]!.id } }
      return { name: 'open_view', args: inside ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    }
    if (roll < 0.74) {
      const args: Record<string, unknown> = {}
      if (random() < 0.3) args['short_paths'] = random() < 0.6
      if (cards.length > FEW || random() < 0.35) args['box_ids'] = random() < 0.9 ? someOf(random, cards, FEW - 2) : [...someOf(random, cards), 'nobody']
      ruled = [...ruledIn(ws, view), ...(args['box_ids'] ? ['a selection'] : []), ...((args['short_paths'] ?? reference.outside.shortPaths) === true ? ['short lines'] : []), ...(reference.lens.hidden.length + reference.lens.focus.length > 0 ? ['a lens'] : [])]
      return { name: 'arrange_diagram', args }
    }
    if (roll < 0.8) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.84) return { name: 'group_boxes', args: { box_ids: boxes(), name: 'Frame' } }
    if (roll < 0.87) return { name: 'add_port', args: { box_id: view.scope !== undefined && random() < 0.4 ? view.scope : box(), name: 'port' } }
    if (roll < 0.9) return { name: 'add_box', args: { name: 'Note', kind: 'box', shape: random() < 0.6 ? 'stickyNote' : 'cylinder', description: 'Ask', at: placeOf(random) } }
    if (roll < 0.92) return { name: 'place_box', args: { box_id: pick(random, all.length > 0 ? all : ['nobody']), at: placeOf(random) } }
    if (roll < 0.95) {
      const tags = (ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
      return { set: { lens: { focus: [], hidden: tags.filter(() => random() < 0.3) }, notesHidden: random() < 0.4, locked: random() < 0.4 } }
    }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes, on every kind of view. */
  const arrangeArguments: FamilyOf = (random, ws, open) => {
    const { cards } = around(random, ws, open)
    if (random() < 0.2) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    const few = cards.slice(0, 5)
    const one = few[0] ?? 'nobody'
    const odd = [undefined, null, [], [''], ['nobody'], ['nobody', 'nobody'], few.slice(0, 1), [one, one], [one, 'nobody'], 'a', 5, true, {}, few, [...few, 5]]
    const args: Record<string, unknown> = {}
    if (cards.length > 8 || random() < 0.8) args['box_ids'] = pick(random, cards.length > 8 ? odd.slice(1) : odd)
    if (random() < 0.5) args['short_paths'] = pick(random, [undefined, null, true, false, 0, 'yes', [], {}])
    if (random() < 0.1) args['extra'] = 1
    return { name: 'arrange_diagram', args: random() < 0.03 && cards.length <= 8 ? undefined : args }
  }

  const ARRANGES = { flat: arranges, framed: arranges, nested: arranges, corpus: arranges, sysmlTexts: arranges, stories: arranges, arrangeArguments } satisfies Record<string, FamilyOf>
  type Arranges = keyof typeof ARRANGES
  /**
   * Below what was measured on 2026-12-22: 1930 to 2000 calls a family, none left out. Of what the arranged
   * views had in them, half: 4059 arranges, 1528 with notes, 1703 with notes stuck to a box, 1436 with short
   * lines, 477 of a frame and its neighbours, 128 with the box around, 1130 of a selection, 248 with parts in
   * parts, 162 with parts in those, 1162 with frames, 345 with frames in frames, 266 with lanes, 100 with a
   * frame that holds nothing, 23 of a flow, 34 of an interaction. Never lowered.
   */
  const ARRANGE_FLOORS: Record<Arranges, number> = { flat: 1850, framed: 1850, nested: 1850, corpus: 1850, sysmlTexts: 1850, stories: 1850, arrangeArguments: 1950 }
  const RULE_FLOORS: Record<string, number> = {
    'notes': 760, 'stuck': 850, 'short lines': 720, 'a frame and neighbours': 240, 'the box around': 64, 'a selection': 560, 'parts in parts': 120, 'parts in parts in parts': 80,
    'frames': 580, 'frames in frames': 170, 'lanes': 130, 'a frame with nothing in it': 50, 'a flow': 11, 'an interaction': 17,
  }

  it('runs seeded sequences that arrange diagrams, whole and in part, among other changes, as the reference does', async () => {
    const made = (world: (random: () => number) => Workspace, seed: number, name: string) => {
      const random = seeded(seed)
      return Array.from({ length: 400 }, () => chainOf(name, world(random)))
    }
    const bases = {
      flat: made(flatWorld, 1311, 'flat'),
      framed: made(framedWorld, 1312, 'framed'),
      nested: made(nestedWorld, 1313, 'nested'),
      sysmlTexts: [...importedViews('arranged'), ...corpusViews()].map((base) => chainOf('text', base)),
    }
    const before = { ...arranged }
    const stories: Prepare = (random, ws) => pick(random, [STORY_STARTS.flows!, STORY_STARTS.interactions!, STORY_STARTS.timing!])(random, ws)
    const { compared, answered, unported, report } = await runFamilies(ARRANGES, 131, 1400, { stories }, {
      bases,
      outside: (random) => (random() < 0.6 ? { shortPaths: random() < 0.4 } : {}),
      saw: (name) => {
        if (name === 'arrange_diagram') for (const one of ruled) seen[one] = (seen[one] ?? 0) + 1
      },
    })
    console.log(`session arranges: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session arranges answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; of these with ${JSON.stringify(seen)}; the engine asked ${arranged.asked - before.asked} times, refusing ${arranged.refused - before.refused}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(ARRANGE_FLOORS)) expect(compared.get(family as Arranges), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(RULE_FLOORS)) expect(seen[what], what).toBeGreaterThan(floor)
    expect(answered.get('arrange_diagram'), 'arranged, not refused').toBeGreaterThan(2000)
    expect(Object.fromEntries(unported), 'nothing of it is not ported').toEqual({})
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 900_000)
  /** A flow of the shop in a style, a sequence and a timing diagram, each a view of its own: their ids. */
  const drawn = (events: readonly WorkspaceEvent[]) => historyOf(emptyWorkspace(), events).states.at(-1)!.views.map((view) => view.id)
  const arrange = (args: Record<string, unknown> = {}) => ({ name: 'arrange_diagram', args })
  const open = (view: string) => ({ name: 'open_view', args: { view_id: view } })

  it('refuses in the reference\'s words and order, and changes nothing', async () => {
    const [shopId, buyerId] = ids() as [string, string]
    const line = { type: 'connected', view: ROOT_VIEW_ID, from: buyerId, to: shopId, label: 'Buys' } as WorkspaceEvent
    const interaction = { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Told', copy: false } as WorkspaceEvent
    const flow = { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Buying' } as WorkspaceEvent
    const flowId = drawn([...shop, line, flow]).at(-1)!
    const said = await inBoth(emptyWorkspace(), [...shop, line, flow, interaction], [
      arrange({ box_ids: [shopId] }),
      arrange({ box_ids: ['nobody'] }),
      arrange({ box_ids: [shopId, 'nobody'] }),
      arrange({ box_ids: [shopId, shopId] }),
      arrange({ box_ids: [] }),
      arrange({ box_ids: 'all', short_paths: 1 }),
      open(flowId),
      arrange(),
      { name: 'set_flow_style', args: { style: 'sequence' } },
      arrange(),
      arrange({ box_ids: [shopId] }),
      { name: 'create_interaction', args: { name: 'Buying' } },
      arrange(),
      (before) => ({ name: 'create_view', args: { name: 'Timed', interaction_id: answerOf(before[11])['interaction_id'], notation: 'umlTiming' } }),
      arrange({ short_paths: true }),
      { name: 'create_view', args: { name: 'Empty' } },
      arrange(),
      { name: 'place_box', args: { box_id: shopId } },
      arrange(),
      arrange({ box_ids: [shopId, shopId] }),
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'Choose at least two boxes to arrange a selection.' })
    expect(said[2]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[9]).toEqual({ refused: 'A flow drawn as a sequence lays itself out: set_flow_style collaboration to arrange its cards.' })
    expect(said[10]).toEqual({ refused: expect.stringContaining('is not on this view') })
    expect(said[12]).toEqual({ refused: 'A sequence diagram lays itself out: its lifelines stand in their order, its messages in theirs.' })
    expect(said[14]).toEqual({ refused: 'A timing diagram lays itself out: its lifelines are bands in their order, along its time axis.' })
    expect(said[16]).toEqual({ refused: 'Arrange needs a diagram with cards and an idle layout engine.' })
    expect(said[18]).toEqual(said[16])
  })

  it('arranges a view that opening completes', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: 'part car { part engine; }' } },
      { name: 'add_box', args: { name: 'Driver', at: { x: 600, y: 40 } } },
      (before) => ({ name: 'add_relationship', args: { from: answerOf(before[1])['id'], to: 'car', label: 'drives' } }),
      { name: 'open_view', args: { inside_box_id: 'car' } },
      arrange(),
      arrange({ box_ids: ['nobody', 'engine'] }),
      { name: 'add_box', args: { name: 'Beside', at: { x: 0, y: 0 } } },
      arrange(),
    ])
    for (const n of [4, 7]) expect(said[n]).toHaveProperty('answer')
  })

  it('leaves every part in its owner\'s card where parts stand in parts, and comes to rest', async () => {
    const random = seeded(1313)
    const seen = { nested: 0, moved: 0, again: 0, still: 0 }
    for (let n = 0; n < 90; n++) {
      const base = nestedWorld(random)
      const view = base.views.at(-1)!
      const holds = nestedCards(base, view)
      if (holds.size === 0 || Object.keys(view.positions).length > FEW) continue
      seen.nested++
      const args = { short_paths: false }
      const said = await inBoth(base, [], [open(view.id), { name: 'read_diagram', args: {} }, ...Array.from({ length: 3 }, () => [arrange(args), { name: 'read_diagram', args: {} }]).flat()])
      const [before, once, twice, thrice] = [1, 3, 5, 7].map((at) => answerOf(said[at]) as { positions: Record<string, { x: number; y: number }>; sizes: Record<string, Size> })
      const boxOf = (id: string) => ({ ...once!.positions[id]!, ...(once!.sizes[id] ?? CARD) })
      for (const [part, owner] of holds) {
        const [a, b] = [boxOf(part), boxOf(owner)]
        expect(a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height, `${n}: ${part} in ${owner}`).toBe(true)
      }
      if (canonical(before!.positions) !== canonical(once!.positions)) seen.moved++
      if (canonical(once!.positions) !== canonical(twice!.positions)) seen.again++
      if (canonical(twice!.positions) !== canonical(thrice!.positions)) seen.still++
    }
    console.log(`session arranges parts in parts: ${JSON.stringify(seen)}`)
    // Measured on 2026-12-22: 41 views with parts in parts, 39 of them moved, 2 again by a second press:
    // a container whose port goes elsewhere on its border, made shorter, is given the engine with other
    // room around it. By a third press none.
    expect(seen.nested, 'views with parts in parts').toBeGreaterThan(35)
    expect(seen.moved, 'arranged, not left as they were').toBeGreaterThan(33)
    expect(seen.again, 'moved by a second press').toBeLessThan(3)
    expect(seen.still, 'moved by a third press').toBe(0)
  }, 120_000)

  // The engine moves cards by whole pixels, and found no layout for any of these as large as they are (a
  // drawing's cards keep such sizes): it is given each up to the next half pixel.
  it('arranges cards whose sizes are parts of a pixel, alone, in a frame and around one, each as large as it was', async () => {
    const arranging = async (base: Workspace, view: string) => {
      const before = { ...arranged }
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const read = { name: 'read_diagram', args: {} }
        const said = await inBoth(base, [], [open(view), read, arrange({ short_paths: false }), read])
        expect(said[2]).toHaveProperty('answer')
        expect([arranged.refused - before.refused, warned.mock.calls]).toEqual([0, []])
        const [was, is] = [said[1], said[3]].map((one) => answerOf(one) as { positions: Record<string, { x: number; y: number }>; sizes: Record<string, Size> })
        expect(is!.sizes).toEqual(was!.sizes)
        return { asked: arranged.asked - before.asked, moved: Object.keys(is!.positions).filter((id) => canonical(is!.positions[id]) !== canonical(was!.positions[id])) }
      } finally {
        warned.mockRestore()
      }
    }
    // Three boxes whose heights are no whole numbers, and a line.
    const three = { a: { width: 240, height: 234.8 }, b: { width: 260, height: 141.7 }, c: { width: 260, height: 179.1 } }
    const flat = (ids: readonly string[], rest: Partial<Workspace['views'][number]> = {}): Workspace => {
      const base = handMade(ids.map((id) => ({ id, kind: 'box', name: id })))
      return { ...base, model: { ...base.model, connections: [{ id: 'c1', from: 'a', to: 'c' }] }, views: [{ ...base.views[0]!, sizes: three, connections: ['c1'], ...rest }] }
    }
    const alone = await arranging(flat(['a', 'b', 'c']), ROOT_VIEW_ID)
    expect(alone.asked).toBe(1)
    expect(alone.moved).not.toEqual([])
    // The same three in a frame, with a card beside it: the frame is a block as large as its cards need.
    const framed = await arranging(flat(['a', 'b', 'c', 'd'], { groups: [{ id: 'g1', name: 'Three', members: ['a', 'b', 'c'] }] }), ROOT_VIEW_ID)
    expect(framed.asked).toBe(2)
    expect(framed.moved).not.toEqual([])

    /** A box opened with one card in it and two around it: around the frame, the frame's siblings or its boundary. */
    const opened = (deep: boolean, siblings: boolean, [a, x, y]: readonly [number, number][]) => {
      const other = { kind: siblings ? 'container' : 'person', ...(siblings && { parent: 'S' }) }
      const objects = [
        { id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'C', kind: 'container', name: 'C', parent: 'S' }, { id: 'a', kind: deep ? 'component' : 'container', name: 'a', parent: deep ? 'C' : 'S' },
        { id: 'x', name: 'x', ...other }, { id: 'y', name: 'y', ...other },
      ] as Workspace['model']['objects']
      const size = ([width, height]: [number, number]) => ({ width, height })
      const view = { id: deep ? 'inside-C' : 'inside-S', scope: deep ? 'C' : 'S', positions: { a: { x: 0, y: 0 }, x: { x: 800, y: 0 }, y: { x: 1400, y: 0 } }, sizes: { a: size(a!), x: size(x!), y: size(y!) }, connections: ['c1'] }
      return { ...emptyWorkspace(), model: { objects, connections: [{ id: 'c1', from: 'a', to: 'y' }] }, views: [emptyWorkspace().views[0]!, view] }
    }
    // The cards around stayed where they stood, and only the console said why.
    for (const [base, view] of [
      [opened(false, false, [[160, 76.6], [220, 126.1], [280, 158.3]]), 'inside-S'],
      [opened(true, true, [[120, 70.6], [200, 120.1], [220, 177.8]]), 'inside-C'],
      [opened(true, false, [[180, 71.8], [240, 98.4], [260, 119.6]]), 'inside-C'],
    ] as const) expect((await arranging(base, view)).moved).toEqual(expect.arrayContaining(['x', 'y']))
  })

  it('wants the user\'s own choice of short lines where the argument is missing, after every refusal, and before it changes anything', () => {
    const [shopId, buyerId] = ids() as [string, string]
    // A card far off, so that Arrange has something to change.
    const far = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Far', at: { x: 3000, y: 2000 } } as WorkspaceEvent
    const events = [...shop, far, { type: 'connected', view: ROOT_VIEW_ID, from: buyerId, to: shopId, label: '供应' } as WorkspaceEvent]
    const { reference, handle } = bothOf(historyOf(emptyWorkspace(), events), clientCounting(measured).measure)
    try {
      const tool = (args: unknown, options: Partial<ToolOptions> = {}) => core.sessions.tool(handle, 'arrange_diagram', args, { at: AT, ...options })
      const before = core.sessions.state(handle)
      expect(tool({})).toEqual({ wants: [{ want: 'shortPaths' }] })
      expect(tool({ box_ids: [shopId] })).toEqual({ refused: 'Choose at least two boxes to arrange a selection.' })
      // Then the width of what a line says, where no font of the core draws it.
      expect(tool({}, { shortPaths: true })).toEqual({ needs: [['label', '供应']] })
      expect(tool({ short_paths: false })).toEqual({ needs: [['label', '供应']] })
      expect(core.sessions.state(handle)).toEqual(before)
      expect(reference.state().length).toBe(before.length)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('makes loose notes clear of the cards arranged under them and of each other, each in its turn', async () => {
    const note = (name: string, x: number): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, details: { shape: 'stickyNote' }, at: { x, y: 460 } }) as WorkspaceEvent
    const box = (name: string, x: number, y: number): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, at: { x, y } }) as WorkspaceEvent
    // Four cards far apart come together in a column over the first note, which then takes the place of the second.
    const boxes = [box('A', 0, 0), box('B', 900, 0), box('C', 0, 900), box('D', 900, 900), note('One', 0), note('Two', -180)]
    const said = await inBoth(emptyWorkspace(), boxes, [{ name: 'read_diagram', args: {} }, arrange({ short_paths: false }), { name: 'read_diagram', args: {} }])
    const [before, after] = [said[0], said[2]].map((one) => answerOf(one)['positions'] as Record<string, { x: number; y: number }>)
    const moved = Object.keys(after!).filter((id) => /One|Two/.test(id) && JSON.stringify(before![id]) !== JSON.stringify(after![id]))
    expect([moved.length, after!['One']], JSON.stringify([before, after])).toEqual([2, before!['Two']])
  })

  it('takes a client that has no such choice as one that has not chosen, and the argument before the choice', async () => {
    const random = seeded(77)
    const placesOf = async (outside: Outside, args: Record<string, unknown>, base: Workspace) => {
      const said = await inBoth(base, [], [arrange(args), { name: 'read_diagram', args: {} }], outside)
      return JSON.stringify(answerOf(said[1])['positions'])
    }
    let differ = 0
    for (let n = 0; n < 24; n++) {
      const base = flatWorld(random)
      if (Object.keys(base.views[0]!.positions).length < 5) continue
      const [long, short] = [await placesOf({}, {}, base), await placesOf({ shortPaths: true }, {}, base)]
      expect(await placesOf({ shortPaths: true }, { short_paths: false }, base)).toBe(long)
      expect(await placesOf({ shortPaths: false }, { short_paths: true }, base)).toBe(short)
      if (long !== short) differ++
    }
    expect(differ, 'diagrams the choice makes another of').toBeGreaterThan(1)
  })

  it('says that a diagram beyond the bounds is not arranged, before the engine is asked, and leaves the session as it was', () => {
    const boxes = (count: number, width = 100, apart = 200) => {
      const base = handMade(Array.from({ length: count }, (_, at) => ({ id: `b${at}`, kind: 'box', name: `Box ${at}` })))
      const view = base.views[0]!
      const each = <T,>(of: (at: number) => T) => Object.fromEntries(Array.from({ length: count }, (_, at) => [`b${at}`, of(at)]))
      return { ...base, views: [{ ...view, positions: each((at) => ({ x: at * apart, y: 0 })), sizes: each(() => ({ width, height: 60 })) }] }
    }
    const why = (base: Workspace, args: Record<string, unknown> = {}) => coreUnported(base, 'arrange_diagram', { short_paths: false, ...args })
    expect(why(boxes(101))).toBe('101 cards for the layout engine at once: the core asks it for 100 at most')
    expect(why(boxes(2, 60_000, 70_000))).toMatch(/^cards 120000 px long together/)
    expect(why(boxes(2, 100, 20_000_000))).toMatch(/too far out for the layout engine/)
    // Some of the cards of such a diagram are arranged.
    const some = core.sessions.open({ base: boxes(101) }) as number
    expect(core.sessions.tool(some, 'arrange_diagram', { short_paths: false, box_ids: ['b0', 'b7', 'b99'] }, { at: AT })).toHaveProperty('answer')
    core.sessions.free(some)
  })
})
