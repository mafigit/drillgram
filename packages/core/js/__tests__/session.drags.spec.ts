// The session in the core against the reference (#105, sessionWorld.ts): cards dragged and pulled
// as a person does in the editor (session/landing.ts), the tools drag_boxes, where_box_lands and
// pull_box.
import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID } from '@drillgram/model'
import type { Size, Workspace } from '@drillgram/model'
import { framedWorld, nestedWorld } from './arrangeWorlds'
import { seeded } from './byName'
import { chainOf } from './corpus'
import { AT, core, handMade, inBoth, measured, pick, placeOf, runFamilies } from './sessionWorld'
import type { FamilyOf } from './sessionWorld'
import { around } from './sessionFamilies'
import { clientCounting, coreFitting } from './coreMeasure'

/**
 * Cards dragged and pulled as a person does in the editor (#105, session/landing.ts): where one
 * would land, several let go together, a corner or side pulled, on the corpus's views and on views
 * with frames, frames in frames and the box around, mixed with what makes more of those.
 */
describe('the tools of dragging and pulling (#105)', () => {
  const near = (random: () => number, view: { positions: Record<string, { x: number; y: number }> }, id: string) => {
    const at = view.positions[id]
    if (!at || random() < 0.05) return placeOf(random)
    return { x: at.x + Math.round((random() - 0.5) * 700) + (random() < 0.4 ? 7 : 0), y: at.y + Math.round((random() - 0.5) * 500) + (random() < 0.3 ? 3 : 0) }
  }
  const drags: FamilyOf = (random, ws, open) => {
    const { view, cards, box, boxes } = around(random, ws, open)
    const roll = random()
    if (roll < 0.25) {
      const id = box()
      return { name: 'where_box_lands', args: { box_id: id, ...near(random, view, id) } }
    }
    if (roll < 0.55) {
      const ids = random() < 0.6 ? [box()] : [...new Set(boxes())]
      return { name: 'drag_boxes', args: { moves: ids.map((id) => ({ box_id: id, ...near(random, view, id) })) } }
    }
    if (roll < 0.8) {
      const id = box()
      const at = view.positions[id] ?? placeOf(random)
      const size = (view as { sizes?: Record<string, Size> }).sizes?.[id] ?? CARD
      const by = () => Math.round((random() - 0.5) * (random() < 0.5 ? 120 : 400)) + (random() < 0.3 ? 9 : 0)
      const pulled = { x: at.x, y: at.y, width: size.width, height: size.height }
      for (const side of ['left', 'top', 'right', 'bottom'] as const) {
        if (random() > 0.45) continue
        const d = by()
        if (side === 'left') (pulled.x += d), (pulled.width -= d)
        if (side === 'top') (pulled.y += d), (pulled.height -= d)
        if (side === 'right') pulled.width += d
        if (side === 'bottom') pulled.height += d
      }
      return { name: 'pull_box', args: { box_id: id, ...pulled, width: Math.max(1, pulled.width), height: Math.max(1, pulled.height) } }
    }
    if (roll < 0.88) {
      const nested = ws.model.objects.filter((one) => ws.model.objects.some((inner) => inner.parent === one.id)).map((one) => one.id)
      return { name: 'open_view', args: nested.length > 0 && random() < 0.8 ? { inside_box_id: pick(random, nested) } : { view_id: ROOT_VIEW_ID } }
    }
    if (roll < 0.93 && cards.length > 1) return { name: 'group_boxes', args: { box_ids: boxes(), name: 'Frame' } }
    if (roll < 0.97) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return { name: 'read_diagram', args: {} }
  }
  const dragArguments: FamilyOf = (random, ws, open) => {
    const { box } = around(random, ws, open)
    const odd = [undefined, null, '', 'x', -1, 0, 1.5, 5001, 2e6, -2e6, true, [], {}, [{ box_id: 'a', x: 0, y: 0 }, { box_id: 'a', x: 1, y: 1 }]]
    const name = pick(random, ['drag_boxes', 'where_box_lands', 'pull_box', 'drag_box'])
    const args: Record<string, unknown> = {}
    for (const key of ['box_id', 'x', 'y', 'width', 'height', 'moves', 'extra']) if (random() < 0.4) args[key] = random() < 0.5 ? pick(random, [box(), 40, 300, [{ box_id: box(), x: 40, y: 60 }]]) : pick(random, odd)
    return { name, args }
  }
  const DRAGS = { corpus: drags, framed: drags, nested: drags, dragArguments } satisfies Record<string, FamilyOf>
  /** Measured 2026-12-22, then set a little below; never lowered. */
  const DRAG_FLOORS: Record<keyof typeof DRAGS, number> = { corpus: 1500, framed: 1500, nested: 1500, dragArguments: 1500 }

  it('drags, lands and pulls cards as the editor does, on seeded sequences', async () => {
    const made = (world: (random: () => number) => Workspace, seed: number, name: string) => {
      const random = seeded(seed)
      return Array.from({ length: 300 }, (_, at) => chainOf(`${name} ${at}`, world(random)))
    }
    const bases = { framed: made(framedWorld, 1051, 'framed'), nested: made(nestedWorld, 1052, 'nested') }
    const { compared, answered, unported, report } = await runFamilies(DRAGS, 105, 800, {}, { bases })
    console.log(`session drags: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session drags answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(DRAG_FLOORS)) expect(compared.get(family as keyof typeof DRAGS), family).toBeGreaterThan(floor)
    for (const tool of ['drag_boxes', 'where_box_lands', 'pull_box']) expect(answered.get(tool), tool).toBeGreaterThan(200)
    expect(Object.fromEntries(unported), 'nothing of it is not ported').toEqual({})
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('leaves a card where it is that no place is near for, and says why', async () => {
    const base = handMade([{ id: 'wall', kind: 'box', name: 'Wall' }, { id: 'shop', kind: 'box', name: 'Shop' }, { id: 'bank', kind: 'box', name: 'Bank' }])
    const view = base.views[0]!
    const walled = { ...base, views: [{ ...view, positions: { wall: { x: 0, y: 0 }, shop: { x: -600, y: 0 }, bank: { x: -600, y: 300 } }, sizes: { wall: { width: 5000, height: 5000 } } }] }
    const [shop, bank] = [{ box_id: 'shop', x: 2400, y: 2400 }, { box_id: 'bank', x: -1200, y: 300 }]
    const drag = (...moves: (typeof shop)[]) => ({ name: 'drag_boxes', args: { moves } })
    const said = await inBoth(walled, [], [{ name: 'where_box_lands', args: shop }, drag(shop), drag(bank, shop), drag(bank)])
    expect(said).toMatchObject([
      { answer: { x: -600, y: 0 } },
      { refused: 'There is no free place near there, so the card stays where it was.' },
      { refused: 'There is no free place near there for each of the cards, so they stay where they were.' },
      { answer: { changed: true, moved: [bank] } },
    ])
  })

  it('pulls a card in as a hand on its corner does, no further than all that it says shows, its SysML too', async () => {
    const sysml = { metaclass: 'PartDefinition' as const, attributes: ['mass', 'power', 'torque', 'displacement'].map((name) => ({ name, type: 'Real' })) }
    const engine = { id: 'engine', kind: 'box' as const, name: 'Engine', sysml }
    const base = handMade([engine])
    const large = { x: 0, y: 0, width: 400, height: 400 }
    const small = { x: 0, y: 0, width: 100, height: 60 }
    const client = clientCounting(measured).measure
    const pull = (box: typeof large) => ({ name: 'pull_box', args: { box_id: 'engine', ...box } })
    const [grown, shrunk, again] = await inBoth(base, [], [pull(large), pull(small), pull(small)])
    expect([grown, shrunk, again]).toEqual([{ answer: { changed: true } }, { answer: { changed: true } }, { answer: { changed: false } }])
    const pulledBy = (hand: (handle: number) => unknown) => {
      const handle = core.sessions.open({ base }) as number
      core.sessions.resize(handle, 'engine', large, AT, client)
      hand(handle)
      const { positions, sizes } = core.sessions.shown(handle).workspace.views[0]!
      core.sessions.free(handle)
      return { at: positions.engine, size: sizes!.engine! }
    }
    const tool = pulledBy((handle) => core.sessions.tool(handle, 'pull_box', pull(small).args, { at: AT }, client))
    expect(tool).toEqual(pulledBy((handle) => core.sessions.resize(handle, 'engine', small, AT, client)))
    const { id: _, ...text } = engine
    expect(coreFitting(core, client)({ ...text, icons: 0 }, tool.size), 'all of its text shows').toBe(true)
  })
})
