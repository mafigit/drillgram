// The session in the core against the reference (#119, sessionWorld.ts): opening views, the
// history, the lens and exports (slice 1), boxes, lines, tags and groups (slice 2), headless.spec.ts's
// cases, and that the core runs every tool the reference has.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, startHistory } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
import { agentTools } from '../../../../apps/web/src/lib/agentTools'
import { fileName } from '../../../../apps/web/src/export/download'
import { canonical } from '../canonical'
import { core, AT, bothOf, historyOf, pick, runFamilies, inBoth, shop, ids, handMade } from './sessionWorld'
import type { Answered, Call, FamilyOf, Prepare } from './sessionWorld'
import { FAMILIES, EDITS, EDIT_TOOLS } from './sessionFamilies'

type Family = keyof typeof FAMILIES
type Edit = keyof typeof EDITS

/**
 * The fewest calls compared per family of slice 2, a little below the 1600 there are of each: no
 * sequence ends early, so nothing here comes by luck, but for the calls of tags that only set the
 * lens. Never lowered; raised as slices port more.
 */
const EDIT_FLOORS: Record<Edit, number> = { boxes: 1570, lines: 1570, tags: 1450, groups: 1570, views: 1570, editArguments: 1570 }

/** Boxes given tags of two groups, for a lens to focus on and hide: hardly a workspace of the corpus has any. */
const tagged: Prepare = (random, ws) =>
  ws.model.objects
    .filter(() => random() < 0.5)
    .slice(0, 6)
    .map((object) => {
      const [group, tag] = pick(random, [['Team', 'Red'], ['Team', 'Blue'], ['Stage', 'Now']] as const)
      return { type: 'objectTagged', object: object.id, group, tag } as WorkspaceEvent
    })

/** A system with a container in it, whatever else there is. */
const nestedOnce: Prepare = (_random, ws) => {
  const system = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop' } as WorkspaceEvent
  const id = applyEvent(ws, system).model.objects.at(-1)!.id
  return [system, { type: 'objectAdded', view: `inside-${id}`, kind: 'container', name: 'Web app' } as WorkspaceEvent]
}
/** The view inside that container, whose boundary (J96) hardly a sequence on the corpus's workspaces comes to: opened, its boundary taken off and drawn, among the tools of views. */
const boundary: FamilyOf = (random, ws, open, length, reference) => {
  const inner = ws.model.objects.filter((one) => one.kind === 'container' && one.name === 'Web app').at(-1)
  if (inner === undefined || random() < 0.4) return EDITS.views(random, ws, open, length, reference)
  if (open !== `inside-${inner.id}`) return { name: 'open_view', args: { inside_box_id: inner.id } }
  return { name: 'set_enclosing_boundary', args: { shown: random() < 0.4 } }
}
/** The fewest boundaries taken off and drawn, about half of what was measured on 2026-12-23. */
const BOUNDARIES = 50

describe('the session in the core against sessionEditor (#119)', () => {
  it('runs seeded sequences of tool calls on the corpus\'s histories as the reference does', async () => {
    const { compared, unported, report, shown } = await runFamilies(FAMILIES, 119, 1080, { lens: tagged })
    console.log(`session shown: ${JSON.stringify(shown)}`)
    console.log(`session: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    // Every family compared often enough to say something; set from what was measured on 2026-12-21.
    const families = Object.keys(FAMILIES) as Family[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(FLOORS)) expect(compared.get(family as Family), family).toBeGreaterThan(floor)
    // What the session shows was compared inside boxes, with boxes hidden and on views opened anew
    // (about half of what was measured on 2026-12-22).
    expect(shown.inside, 'shown inside a box').toBeGreaterThan(450)
    expect(shown.hidden, 'shown with boxes hidden').toBeGreaterThan(120)
    expect(shown.anew, 'shown on a view opened anew').toBeGreaterThan(400)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('runs seeded sequences of the tools of boxes and lines, mixed with slice 1\'s, as the reference does (slice 2)', async () => {
    const { compared, answered, unported, report } = await runFamilies(EDITS, 1192, 960)
    console.log(`session edits: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session edits answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(EDITS) as Edit[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(EDIT_FLOORS)) expect(compared.get(family as Edit), family).toBeGreaterThan(floor)
    const inside = await runFamilies({ boundary }, 11_920, 30, { boundary: nestedOnce })
    console.log(`session boundaries: ${JSON.stringify(Object.fromEntries([...inside.answered].sort()))}`)
    expect(inside.report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(inside.answered.get('set_enclosing_boundary')).toBeGreaterThan(BOUNDARIES)
    // Each other tool of the slice did its work at least once too, not only refused.
    expect(EDIT_TOOLS.filter((tool) => !answered.has(tool) && !inside.answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/**
 * The fewest calls compared per family, a little below what was measured on 2026-12-23 where every
 * call of 1800 is, well below it for lens (1190) and export, which stop at an export the core does
 * not write yet: a tool that stops being ported, or a family that stops being drawn, fails here.
 * Never lowered; raised as slices port more.
 */
const FLOORS: Record<Family, number> = { navigate: 1750, history: 1750, workspace: 1750, lens: 800, export: 580, arguments: 1750 }

describe('each tool of slice 1 by hand, with its refusals (#119)', () => {
  it('opens a view by its id and the view inside a box, and refuses what is not there', async () => {
    const [shopId] = ids()
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'open_view', args: { inside_box_id: shopId } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'open_view', args: { view_id: 'nowhere' } },
      { name: 'open_view', args: { inside_box_id: 'nobody' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID, inside_box_id: shopId } },
      { name: 'open_view', args: {} },
      { name: 'open_view', args: { view_id: 'v'.repeat(500) } },
      { name: 'open_view', args: { view_id: 'v'.repeat(501) } },
    ])
    expect(said.at(-6)).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said.at(-5)).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said.at(-3)).toEqual({ refused: 'Input validation error: Invalid arguments for tool open_view: Supply either a view ID or a box ID.' })
    expect(said.at(-2)).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said.at(-1)).toEqual({ refused: 'Input validation error: Invalid arguments for tool open_view: view_id: Too big: expected string to have <=500 characters' })
  })

  it('tells apart ids that differ only in case, as the formats read them', async () => {
    const ws = handMade([{ id: 'Shop', kind: 'box', name: 'Shop' }, { id: 'shop', kind: 'box', name: 'shop' }])
    const said = await inBoth(ws, [], [{ name: 'read_diagram', args: {} }])
    expect(((said[0] as Answered).answer['elements'] as { id: string }[]).map((e) => e.id)).toEqual(['Shop', 'shop2'])
  })

  it('measures an id in characters as zod does, not in UTF-16 units', async () => {
    const astral = '😀'.repeat(300)
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'open_view', args: { view_id: astral } },
      { name: 'open_view', args: { view_id: '😀'.repeat(501) } },
    ])
    expect(said[0]).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said[1]).toMatchObject({ refused: expect.stringContaining('view_id: Too big: expected string to have <=500 characters') })
  })

  it('reads the frames of a view in a UML notation outer ones first', async () => {
    const ws = handMade([{ id: 'A', kind: 'box', name: 'A' }, { id: 'B', kind: 'box', name: 'B' }])
    const overview = ws.views[0]!
    ws.views[0] = { ...overview, notation: 'umlClass', groups: [{ id: 'inner', name: 'Inner', parent: 'outer', members: ['A'] }, { id: 'outer', name: 'Outer', members: ['A', 'B'] }] }
    const said = await inBoth(ws, [], [{ name: 'read_diagram', args: {} }])
    expect(((said[0] as Answered).answer['frames'] as { id: string }[]).map((f) => f.id)).toEqual(['outer', 'inner'])
  })

  it('reads the interactions a sequence diagram\'s refs name, and those their refs name in turn', async () => {
    const lifelines = [{ object: 'A' }, { object: 'B' }]
    const ref = (id: string, text: string, interaction: string) => ({ id, operator: 'ref', text, interaction, covers: ['A', 'B'], operands: [{ fragments: [] }] })
    const sequence = (id: string, name: string, interaction: string) => ({ id, name, positions: { A: { x: 0, y: 0 }, B: { x: 300, y: 0 } }, connections: [], interaction, notation: 'umlSequence' as const })
    const ws = handMade(
      [{ id: 'A', kind: 'box', name: 'A' }, { id: 'B', kind: 'box', name: 'B' }],
      [sequence('one', 'One', 'i1'), sequence('two', 'Two', 'i2'), sequence('three', 'Three', 'i3')],
      {
        interactions: {
          i1: { lifelines, fragments: [ref('r1', 'Two', 'i2')] },
          i2: { lifelines, fragments: [ref('r2', 'Three', 'i3')] },
          i3: { lifelines, fragments: [{ id: 'm1', kind: 'sync', from: 'A', to: 'B', text: 'hello' }] },
        },
      } as Partial<Workspace>,
    )
    const said = await inBoth(ws, [], [
      { name: 'open_view', args: { view_id: 'one' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(Object.keys((said[1] as Answered).answer['referred'] as object).sort()).toEqual(['i2', 'i3'])
  })

  it('lists every node a box is deployed in', async () => {
    const inside = (node: string) => ({ id: `in-${node}`, scope: node, positions: { C: { x: 0, y: 0 } }, connections: [], deployed: ['C'] })
    const ws = handMade(
      [{ id: 'N1', kind: 'deploymentNode', name: 'Node one' }, { id: 'N2', kind: 'deploymentNode', name: 'Node two' }, { id: 'C', kind: 'container', name: 'Api' }],
      [inside('N1'), inside('N2')],
    )
    const said = await inBoth(ws, [], [
      { name: 'read_workspace', args: {} },
      { name: 'read_diagram', args: {} },
    ])
    const api = ((said[0] as Answered).answer['boxes'] as { id: string; deployed_in?: string[] }[]).find((box) => box.id === 'C')
    expect(api?.deployed_in).toEqual(['N1', 'N2'])
  })

  it('opens a node of an interaction overview onto its sequence diagram, made the first time as the agent\'s change', async () => {
    const node: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Checkout', at: { x: 0, y: 0 }, details: { uml: { metaclass: 'InteractionUse' } } } as WorkspaceEvent
    const base = applyEvent(emptyWorkspace(), node)
    const id = base.model.objects[0]!.id
    const said = await inBoth(base, [], [
      { name: 'open_view', args: { inside_box_id: id } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { view: { kind: 'interaction' } } })
    expect(said[2]).toMatchObject({ answer: { total: 1 } })
  })

  it('shows the open view: the workspace with it opened, its titles, the way down to it, the lens and what it hides (#116)', () => {
    const team = { id: 'team', name: 'Team', tags: [{ id: 'red', name: 'Red' }, { id: 'blue', name: 'Blue' }] } as NonNullable<Workspace['tags']>[number]
    const base = handMade(
      [
        { id: 'shop', name: 'Shop', kind: 'softwareSystem', external: false, tags: ['red'] },
        { id: 'mail', name: 'Mail', kind: 'softwareSystem', external: true, tags: ['blue'] },
        { id: 'web', name: 'Web', kind: 'container', external: false, parent: 'shop' },
      ] as Workspace['model']['objects'],
      [],
      { tags: [team] },
    )
    const start = startHistory(base)
    const { reference, handle } = bothOf(start, () => [])
    try {
      const first = core.sessions.shown(handle)
      expect(canonical(first)).toBe(canonical(reference.shown()))
      expect(first).toMatchObject({ view: ROOT_VIEW_ID, name: 'Overview', breadcrumb: [{ viewId: ROOT_VIEW_ID, label: 'Overview' }], lens: { focus: [], hidden: [] }, notesHidden: false, locked: false, hidden: [] })
      // Inside the shop, whose view is made as it is opened; focused on the blue ones, looked through the teams.
      const settings = { view: 'inside-shop', lens: { focus: ['blue', 'gone'], hidden: [], perspective: 'team' }, notesHidden: true, locked: true }
      reference.view = settings.view
      Object.assign(reference, { lens: settings.lens, notesHidden: true, locked: true })
      core.sessions.set(handle, settings)
      const inside = core.sessions.shown(handle)
      expect(canonical(inside)).toBe(canonical(reference.shown()))
      expect(inside).toMatchObject({ view: 'inside-shop', name: 'Shop', breadcrumb: [{ label: 'Overview' }, { viewId: 'inside-shop', label: 'Shop' }], lens: settings.lens, notesHidden: true, locked: true, hidden: ['shop', 'web'] })
      // A view that is not there is the Overview, and says so.
      reference.view = 'gone'
      core.sessions.set(handle, { view: 'gone' })
      expect(core.sessions.shown(handle).view).toBe(ROOT_VIEW_ID)
      expect(canonical(core.sessions.shown(handle))).toBe(canonical(reference.shown()))
    } finally {
      core.sessions.free(handle)
    }
    expect(() => core.sessions.shown(handle), 'a session let go').toThrow(`no session ${handle}`)
  })

  it('reads the diagram with its key and the workspace, under a lens, with notes hidden and locked', async () => {
    const tagged: WorkspaceEvent[] = [...shop, { type: 'objectTagged', object: ids()[0]!, group: 'Team', tag: 'Red' } as WorkspaceEvent]
    await inBoth(emptyWorkspace(), tagged, [
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: null },
      { set: { lens: { focus: ['nothing'], hidden: [] }, notesHidden: true, locked: true } },
      { name: 'read_diagram', args: {} },
      { name: 'read_diagram', args: 'x' },
      { name: 'read_workspace', args: [] },
    ])
  })

  it('reads the history and travels in it, refusing a place that is none', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'read_history', args: {} },
      { name: 'read_history', args: { after: 1, limit: 1 } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'move_history', args: { action: 'go_to', position: 2 } },
      { name: 'move_history', args: { action: 'go_to', position: 3 } },
      { name: 'move_history', args: { action: 'go_to' } },
      { name: 'read_history', args: { after: -1, limit: 1.5 } },
    ])
    expect(said[2]).toEqual({ answer: { position: 1, total: 2 } })
    expect(said[4]).toEqual({ refused: 'No history entry at that position.' })
    expect(said[7]).toEqual({ refused: 'No history entry at that position.' })
  })

  it('goes back in the history and forward again (headless.spec.ts, its boxes added as a log)', async () => {
    await inBoth(emptyWorkspace(), shop, [
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('exports the open view as SVG, with the faces its texts use and the pictures of its icons', async () => {
    const iconic: WorkspaceEvent[] = [...shop, { type: 'objectIconsSet', object: ids()[0]!, icons: ['aws'] } as WorkspaceEvent]
    const said = await inBoth(emptyWorkspace(), iconic, [
      { name: 'export_diagram', args: { format: 'svg' } },
      { set: { given: { iconTitles: { aws: 'Amazon & Co' }, icons: { aws: 'data:image/svg+xml;base64,QQ==' } } } },
      { name: 'export_diagram', args: { format: 'svg' } },
      { name: 'export_diagram', args: { format: 'bmp' } },
    ])
    expect(said[0]).toMatchObject({ answer: { file_name: 'overview.svg', format: 'svg' } })
    expect((said[1] as { answer: { text: string } }).answer.text).toContain('href="data:image/svg+xml;base64,QQ=="')
  })

  it('draws a part of the open view, by its boxes or an area, and says which it is (J201)', async () => {
    const [shopId] = ids()
    const drawn = (part: object) => ({ name: 'export_diagram', args: { format: 'svg', ...part } })
    const said = await inBoth(emptyWorkspace(), [...shop, { type: 'objectAdded', view: `inside-${shopId}`, kind: 'container', name: 'Shop window', at: { x: 0, y: 0 } } as WorkspaceEvent], [
      { name: 'read_diagram', args: {} },
      drawn({}),
      drawn({ boxes: ['shop'] }),
      drawn({ boxes: [shopId, ' BUY '] }),
      drawn({ area: { x: 0.5, y: -300, width: 100, height: 330 }, size: 'full' }),
      drawn({ area: { x: 50_000, y: 0, width: 10, height: 10 } }),
      drawn({ boxes: ['Shop window'] }),
      drawn({ boxes: ['Nobody'] }),
      drawn({ boxes: ['Shop'], area: { x: 0, y: 0, width: 10, height: 10 } }),
      { name: 'export_diagram', args: { format: 'd2', boxes: ['Shop'] } },
      { name: 'open_view', args: { inside_box_id: shopId } },
      drawn({ boxes: ['shop'] }),
      drawn({ boxes: ['Shop window'] }),
    ])
    const areas = said.map((one) => 'answer' in one && (one.answer as { area?: unknown }).area !== undefined)
    expect(areas).toEqual([false, true, true, true, true, false, false, false, false, false, false, true, true])
    expect(said.filter((one) => 'refused' in one)).toHaveLength(5)
  })

  it('says it does not run what is not ported yet, and refuses a tool that is none in the reference\'s words', () => {
    const handle = core.sessions.open() as number
    try {
      expect(core.sessions.tool(handle, 'export_diagram', { format: 'png' }, { at: AT })).toMatchObject({ unported: expect.stringContaining('png') })
      expect(core.sessions.tool(handle, 'nope', {}, { at: AT })).toEqual({ refused: 'Tool nope not found' })
    } finally {
      core.sessions.free(handle)
    }
  })
})

describe('each tool of slice 2 by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  /** The Shop and the Buyer, and a container inside the Shop with a component inside it. */
  const nested: WorkspaceEvent[] = [
    ...shop,
    { type: 'objectAdded', view: `inside-${s}`, kind: 'container', name: 'Web app', at: { x: 0, y: 0 } } as WorkspaceEvent,
  ]
  const inner = () => historyOf(emptyWorkspace(), nested).states.at(-1)!.model.objects.find((o) => o.name === 'Web app')!.id

  it('adds boxes of every kind, at a place on the grid and off it, and nowhere, as the editor does', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 100, y: 60 } } },
      { name: 'add_box', args: { name: '  Buyer  ', kind: 'person', at: { x: 407, y: 13 } } },
      { name: 'add_box', args: { name: 'Bank' } },
      { name: 'add_box', args: { name: 'Db', kind: 'container', technology: ' Postgres ', shape: 'cylinder', at: { x: 0, y: 300 } } },
      { name: 'add_box', args: { name: 'Mail', kind: 'softwareSystem', external: true, description: 'Sends the mail of the shop to every buyer who ordered, each morning at six.', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'x', kind: 'box', shape: 'stickyNote', description: '# Remember\nthe **bank**', at: { x: 600, y: 300 } } },
      { name: 'add_box', args: { name: 'Node', kind: 'deploymentNode', instances: '1..3' } },
      { name: 'add_box', args: { name: 'Edge', kind: 'infrastructureNode', shape: '' } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'add_box', args: { name: '' } },
      { name: 'add_box', args: { name: 'A', kind: 'nope', at: { x: 2e6, y: 0 } } },
      { name: 'add_box', args: { name: 'A', shape: 'blob', technology: 'x'.repeat(201), external: 'yes' } },
      { name: 'add_box', args: { name: 'A', columns: [{ name: '' }, 4] } },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Shop', kind: 'softwareSystem' } })
    expect(said[1]).toMatchObject({ answer: { name: 'Buyer', kind: 'person' } })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: name: Too small: expected string to have >=1 characters' })
  })

  it('edits a box, its card growing and shrinking with its text, and refuses a box that is none', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'edit_box', args: { box_id: s, name: 'Bookshop', description: 'Sells books, takes the orders, pays them through the bank and ships them to the buyer in the morning.' } },
      { name: 'read_diagram', args: {} },
      { name: 'edit_box', args: { box_id: s, description: '' } },
      { name: 'edit_box', args: { box_id: s, technology: 'Go' } },
      { name: 'edit_box', args: { box_id: s, technology: '' } },
      { name: 'edit_box', args: { box_id: s, shape: 'stickyNote', description: '- first\n- second' } },
      { name: 'edit_box', args: { box_id: b } },
      { name: 'edit_box', args: { box_id: 'nobody', name: 'A' } },
      { name: 'edit_box', args: { box_id: s, uml: null } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ answer: { changed: true } })
    expect(said[6]).toEqual({ answer: { changed: false } })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('refuses to change what a SysML part has from its definition, as the editor does (J152, headless.spec.ts)', async () => {
    const read = readSysmlDiagram('part def Engine {\n    part piston : Piston;\n}\npart def Piston;\npart engine : Engine;\n')
    const base = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places } as WorkspaceEvent)
    const copy = base.model.objects.find((object) => object.sysml?.inherited !== undefined)!
    const said = await inBoth(base, [], [
      { name: 'set_box_color', args: { box_id: copy.id, color: 'blue' } },
      { name: 'tag_box', args: { box_id: copy.id, group: 'Team', tag: 'Red' } },
      { name: 'delete_boxes', args: { box_ids: [copy.id] } },
      { name: 'open_view', args: { inside_box_id: copy.parent! } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ refused: expect.stringContaining('has from its definition "Engine": change it there.') })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('change it there.') })
  })

  it('deletes boxes and colours them, refusing ids that are none or named twice', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_box_color', args: { box_id: s, color: null } },
      { name: 'set_box_color', args: { box_id: s, color: 'black' } },
      { name: 'set_box_color', args: { box_id: s } },
      { name: 'delete_boxes', args: { box_ids: [s, s] } },
      { name: 'delete_boxes', args: { box_ids: [] } },
      { name: 'delete_boxes', args: { box_ids: [s, 'nobody'] } },
      { name: 'delete_boxes', args: { box_ids: [s] } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
    ])
    expect(said[1]).toEqual({ answer: { changed: false } })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids: Use each ID once.' })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('resizes a card where it fits and refuses one that would reach into another card', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'resize_box', args: { box_id: s, width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 600, height: 200 } },
      { name: 'resize_box', args: { box_id: 'nobody', width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 39, height: 5001 } },
      { name: 'resize_box', args: { box_id: s, width: 240.5, height: 120 } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[2]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
    expect(said[3]).toEqual({ refused: 'Box nobody is not on this view.' })
  })

  it('refuses to resize a card into a box that opening the view places', async () => {
    // The Overview as stored has two cards; opening it places the third beside them (syncView).
    const two = handMade([{ id: 'A', kind: 'person', name: 'Customer' }, { id: 'S', kind: 'softwareSystem', name: 'Shop' }] as Workspace['model']['objects'])
    const base = { ...two, model: { ...two.model, objects: [...two.model.objects, { id: 'O', kind: 'softwareSystem', name: 'Order' }] as Workspace['model']['objects'] } }
    const said = await inBoth(base, [], [
      { name: 'resize_box', args: { box_id: 'S', width: 600, height: 120 } },
      { name: 'read_history', args: {} },
      { name: 'resize_box', args: { box_id: 'S', width: 240, height: 140 } },
      { name: 'resize_box', args: { box_id: 'S', width: 600, height: 120 } },
    ])
    // Once a change is stored, the view is as opening it leaves it.
    for (const n of [0, 3]) expect(said[n]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
  })

  it('resizes a card inside the frame of the opened box only where the frame stays clear of the boxes around it', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c, label: 'Uses' } },
      { name: 'read_diagram', args: {} },
      { name: 'resize_box', args: { box_id: c, width: 400, height: 400 } },
      { name: 'resize_box', args: { box_id: c, width: 2000, height: 120 } },
      { name: 'resize_box', args: { box_id: c, width: 220, height: 140 } },
    ])
    expect(said[0]).toMatchObject({ answer: { view: { scope: s } } })
  })

  it('keeps the top of the frame of the opened box, room for its name, clear of a box above it', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      // The Buyer, a neighbour, above the frame: at y 148 with the Web app at y 400, and no lower.
      // The view was never saved, so the log places its cards as the change goes along: at y 210 the
      // Buyer would lie elsewhere than asked, though not on the view as it is shown (openView).
      { name: 'move_boxes', args: { moves: [{ box_id: c, x: 400, y: 400 }, { box_id: b, x: 400, y: 210 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: c, x: 400, y: 400 }, { box_id: b, x: 400, y: 148 }] } },
      { name: 'read_diagram', args: {} },
      // The frame reaches 72 px above its card (FRAME.top): the Buyer grown to 180 px comes into its gap, to 160 px it does not.
      { name: 'resize_box', args: { box_id: b, width: 220, height: 180 } },
      { name: 'resize_box', args: { box_id: b, width: 220, height: 160 } },
    ])
    expect(said[1]).toEqual({ refused: 'The requested positions do not fit on this view.' })
    expect(said[2]).toEqual({ answer: { changed: true } })
    expect((said[3] as Answered).answer['positions']).toEqual({ [c]: { x: 400, y: 400 }, [b]: { x: 400, y: 148 } })
    expect(said[4]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
    expect(said[5]).toEqual({ answer: { changed: true } })
  })

  it('moves boxes where they fit, refusing places that do not and a box named twice', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 400 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 10, y: 410 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 400, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 0 }, { box_id: s, x: 0, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: 'nobody', x: 0, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 2e6, y: 1.5 }] } },
    ])
    expect(said[2]).toEqual({ refused: 'The requested positions do not fit on this view.' })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool move_boxes: moves: Use each box ID once.' })
  })

  it('sticks a sticky note on a box and takes it off, refusing what is no note', async () => {
    const note: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Remember' }, at: { x: 0, y: 300 } } as WorkspaceEvent
    const n = historyOf(emptyWorkspace(), [...shop, note]).states.at(-1)!.model.objects.at(-1)!.id
    const said = await inBoth(emptyWorkspace(), [...shop, note], [
      { name: 'detach_note', args: { note_id: n } },
      { name: 'attach_note', args: { note_id: n, box_id: s } },
      { name: 'attach_note', args: { note_id: n, box_id: s } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 600 }] } },
      { name: 'read_diagram', args: {} },
      { name: 'detach_note', args: { note_id: n } },
      { name: 'attach_note', args: { note_id: s, box_id: b } },
      { name: 'attach_note', args: { note_id: n, box_id: n } },
      { name: 'attach_note', args: { note_id: n, box_id: 'nobody' } },
      { name: 'detach_note', args: { note_id: 'nobody' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'That sticky note is not stuck on a box.' })
    expect(said[6]).toEqual({ refused: `Box ${s} is no sticky note.` })
    expect(said[7]).toEqual({ refused: 'A sticky note sticks on a box that is no sticky note.' })
  })

  it('adds ports to a box and to the frame of the opened box, refusing a note', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_port', args: { box_id: s, name: 'api' } },
      { name: 'add_port', args: { box_id: s, name: ' in ', at: { x: 0, y: 60 }, uml: { type: ' Api ', multiplicity: '1..*', provided: ['IOrder'], required: [' IPay '] } } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_port', args: { box_id: s, name: 'out', at: { x: 500, y: 500 } } },
      { name: 'read_diagram', args: {} },
      { name: 'add_port', args: { box_id: b, name: 'x' } },
      { name: 'add_port', args: { box_id: 'nobody', name: 'x' } },
      { name: 'add_port', args: { box_id: s, name: '', uml: { type: '', provided: 'IOrder' } } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'api', box_id: s } })
    expect(said[5]).toEqual({ refused: `Box ${b} is not on this view.` })
  })

  it('tags boxes, renames and deletes tags and their groups (J12)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'tag_box', args: { box_id: s, group: ' Team ', tag: ' Red ' } },
      { name: 'tag_box', args: { box_id: b, group: 'Team', tag: 'Blue' } },
      { name: 'tag_box', args: { box_id: s, group: 'Team', tag: 'Blue' } },
      { name: 'tag_box', args: { box_id: s, group: 'Layer', tag: 'Edge' } },
      { name: 'read_workspace', args: {} },
      { name: 'rename_tag', args: { tag_id: 't1', name: 'Green' } },
      { name: 'rename_tag_group', args: { group_id: 'g1', name: 'Layer' } },
      { name: 'rename_tag_group', args: { group_id: 'g1', name: 'Owners' } },
      { name: 'untag_box', args: { box_id: s, tag_id: 't2' } },
      { name: 'untag_box', args: { box_id: s, tag_id: 'nope' } },
      { name: 'delete_tag', args: { tag_id: 't1' } },
      { name: 'delete_tag_group', args: { group_id: 'g2' } },
      { name: 'delete_tag', args: { tag_id: 'nope' } },
      { name: 'delete_tag_group', args: { group_id: 'nope' } },
      { name: 'tag_box', args: { box_id: 'nobody', group: 'A', tag: 'B' } },
      { name: 'tag_box', args: { box_id: s, group: '', tag: 'x'.repeat(201) } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, box_id: s, tags: [{ group: 'Team', tag: 'Red' }] } })
    expect(said[9]).toEqual({ refused: 'Unknown tag: nope. read_workspace lists tag_groups with their tag IDs.' })
    expect(said[13]).toEqual({ refused: 'Unknown group of tags: nope. read_workspace lists tag_groups.' })
  })

  it('leaves boxes off a view and shows them again, and takes boxes off an added view (J71, J91)', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'leave_off_view', args: { box_ids: [b] } },
      { name: 'read_diagram', args: {} },
      { name: 'show_on_view_again', args: { box_id: b } },
      { name: 'show_on_view_again', args: { box_id: b } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c } },
      { name: 'leave_off_view', args: { box_ids: [b] } },
      { name: 'leave_off_view', args: { box_ids: [c] } },
      { name: 'remove_boxes_from_view', args: { box_ids: [c] } },
      { name: 'create_view', args: { name: 'Only the app', copy: true } },
      { name: 'remove_boxes_from_view', args: { box_ids: [c] } },
      { name: 'read_diagram', args: {} },
      { name: 'leave_off_view', args: { box_ids: ['nobody'] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ answer: { left_off: [b] } })
    expect(said[3]).toEqual({ refused: `Box ${b} is not left off this view. read_diagram lists left_off.` })
    expect(said[8]).toEqual({ refused: 'This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.' })
  })

  it('takes off a deployment node\'s first view only the instances deployed in it (J91)', async () => {
    const server: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Server', at: { x: 0, y: 400 } } as WorkspaceEvent
    const node = historyOf(emptyWorkspace(), [...shop, server]).states.at(-1)!.model.objects.at(-1)!.id
    const said = await inBoth(emptyWorkspace(), [...shop, server], [
      { name: 'open_view', args: { inside_box_id: node } },
      { name: 'place_box', args: { box_id: s } },
      { name: 'add_box', args: { name: 'Disk', kind: 'infrastructureNode' } },
      { name: 'read_diagram', args: {} },
      { name: 'remove_boxes_from_view', args: { box_ids: [s, 'Disk'] } },
      { name: 'remove_boxes_from_view', args: { box_ids: [s] } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { id: s } })
    expect(said[4]).toEqual({ refused: 'This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.' })
    expect(said[5]).toEqual({ answer: { changed: true } })
  })

  it('places a box on another view, duplicates boxes beside their originals and moves a box into another (J121)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'create_view', args: { name: 'Sales' } },
      { name: 'place_box', args: { box_id: s, at: { x: 40, y: 40 } } },
      { name: 'place_box', args: { box_id: s } },
      { name: 'place_box', args: { box_id: b } },
      { name: 'place_box', args: { box_id: 'nobody' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'duplicate_boxes', args: { box_ids: [s, b] } },
      { name: 'duplicate_boxes', args: { box_ids: ['nobody'] } },
      { name: 'move_box_into', args: { box_id: b, into_box_id: s } },
      { name: 'move_box_into', args: { box_id: b, into_box_id: s } },
      { name: 'move_box_into', args: { box_id: s, into_box_id: b } },
      { name: 'move_box_into', args: { box_id: b } },
      { name: 'move_box_into', args: { box_id: s } },
      { name: 'move_box_into', args: { box_id: 'nobody' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[2]).toEqual({ refused: 'That box is already on this view or cannot be placed here.' })
    expect(said[9]).toEqual({ refused: `Box ${b} cannot move into ${s}: not into itself, a box inside it, or the box it stands in already.` })
    expect(said[12]).toEqual({ refused: `Box ${s} cannot move out to the top: it stands there already.` })
  })

  it('draws relationships, labels them right after (one change), colours and dashes them and deletes them', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: b, to: s } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', label: ' Buys from ', technology: 'HTTPS' } },
      { name: 'read_history', args: {} },
      { name: 'add_relationship', args: { from: s, to: s, label: 'Retries' } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', label: '' } },
      { name: 'edit_relationship', args: { relationship_id: 'c2' } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', label: 'Pays', sysml: null } },
      { name: 'set_relationship_color', args: { relationship_id: 'c1', color: 'red' } },
      { name: 'set_relationship_color', args: { relationship_id: 'c1', color: null } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'dashed' } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'solid' } },
      { name: 'read_diagram', args: {} },
      { name: 'add_relationship', args: { from: b, to: 'nobody' } },
      { name: 'edit_relationship', args: { relationship_id: 'nope', label: 'x' } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'wavy' } },
      { name: 'delete_relationships', args: { relationship_ids: ['c1', 'nope'] } },
      { name: 'delete_relationships', args: { relationship_ids: ['c1', 'c2'] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: 'c1', from: b, to: s } })
    expect(said[13]).toEqual({ refused: 'These boxes cannot be connected on this view. Check the diagram and their IDs.' })
    expect(said[14]).toEqual({ refused: 'Unknown relationship: nope.' })
  })

  it('groups boxes in frames, edits and nests them, takes boxes out and deletes frames', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'group_boxes', args: { box_ids: [s, b], name: ' Ours ', description: 'What we run', color: 'teal' } },
      { name: 'group_boxes', args: { box_ids: [s], style: 'awsRegion', opacity: 40 } },
      { name: 'read_diagram', args: {} },
      { name: 'edit_group', args: { group_id: 'g1', parent_group_id: 'g2' } },
      { name: 'edit_group', args: { group_id: 'g2', name: 'Region one', style: '', color: '', opacity: 0, parent_group_id: '' } },
      { name: 'edit_group', args: { group_id: 'nope' } },
      { name: 'edit_group', args: { group_id: 'g1', parent_group_id: 'nope' } },
      { name: 'ungroup_boxes', args: { box_ids: [s] } },
      { name: 'delete_group', args: { group_id: 'g1' } },
      { name: 'delete_group', args: { group_id: 'g1' } },
      { name: 'group_boxes', args: { box_ids: [s] } },
      { name: 'group_boxes', args: { box_ids: ['nobody'], name: 'X' } },
      { name: 'group_boxes', args: { box_ids: [s], name: 'X', opacity: 101, style: 'nope' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toMatchObject({ answer: { name: 'Region', style: 'awsRegion' } })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool group_boxes: Supply a name or a style.' })
    expect(said[11]).toEqual({ refused: 'These boxes cannot all be grouped on this view.' })
  })

  it('makes views and System Context views, renames and deletes them, and sets their notation and boundary', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), nested, [
      { name: 'create_view', args: { name: ' Sales ', copy: true } },
      { name: 'rename_view', args: { view_id: 'view-1', name: 'Selling' } },
      { name: 'set_view_notation', args: { notation: 'umlClass' } },
      { name: 'set_view_notation', args: { notation: 'none' } },
      { name: 'set_view_notation', args: { notation: 'c4' } },
      { name: 'delete_view', args: { view_id: 'view-1' } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'create_view', args: { context_of: c } },
      { name: 'rename_view', args: { view_id: ROOT_VIEW_ID, name: 'X' } },
      { name: 'delete_view', args: { view_id: 'nowhere' } },
      { name: 'create_view', args: {} },
      { name: 'create_view', args: { name: 'A', context_of: s } },
      { name: 'create_view', args: { name: 'A', inside_box_id: s } },
      { name: 'open_view', args: { inside_box_id: c } },
      { name: 'set_enclosing_boundary', args: { shown: false } },
      { name: 'set_enclosing_boundary', args: { shown: true } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'set_enclosing_boundary', args: { shown: true } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Sales', kind: 'view' } })
    expect(said[9]).toMatchObject({ refused: expect.stringContaining('does not stand on the Overview by itself') })
    expect(said[10]).toEqual({ refused: 'Choose an added view. Its first view cannot be renamed or deleted.' })
    expect(said[19]).toEqual({ refused: 'Open the view inside a box that stands in another box: only there is a box around to draw.' })
  })

  it('says what an entry of the key means, and takes it off (J92)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_key_meaning', args: { entry_id: 'kind:person', meaning: ' The buyers ' } },
      { name: 'set_key_meaning', args: { entry_id: 'fill:blue', meaning: 'Changes in this release' } },
      { name: 'read_diagram', args: {} },
      { name: 'set_key_meaning', args: { entry_id: 'kind:person', meaning: '' } },
      { name: 'set_key_meaning', args: { entry_id: 'kind:nope', meaning: 'x' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { id: 'kind:person', label: 'Person', meaning: 'The buyers' } })
    expect(said[5]).toEqual({ refused: 'The key of this diagram has no entry kind:nope: read_diagram lists its entries.' })
  })

  it('changes the kind of a box, saying what it dropped, and refuses in the model\'s words (#58, J122)', async () => {
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'objectEdited', object: s, name: 'Shop', details: { technology: 'Go', external: true } } as WorkspaceEvent], [
      { name: 'change_box_kind', args: { box_id: s, kind: 'box' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'container', shape: 'cylinder', technology: ' Postgres ' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'container', shape: 'cylinder', technology: 'Postgres' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'person', shape: 'cylinder' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', shape: 'stickyNote' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'person', technology: 'Go' } },
      { name: 'change_box_kind', args: { box_id: 'nobody', kind: 'box' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'nope' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'person' } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: s, kind: 'box', dropped: ['"external"'] } })
    expect(said[8]).toMatchObject({ answer: { id: b, kind: 'person', dropped: ['its technology "Postgres"'] } })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('already') })
    expect(said[4]).toMatchObject({ refused: expect.stringContaining('holds 1 box, and a sticky note holds none.') })
    expect(said[6]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('changes a box into a UML or SysML element by its metaclass, a pseudostate with its kind', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Class' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate', kind: 'initial' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartDefinition' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartUsage' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', uml: { metaclass: 'Class' }, sysml: { metaclass: 'PartUsage' } } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: b, kind: 'box', uml: { metaclass: 'Class' } } })
    expect(said[3]).toMatchObject({ answer: { id: s, sysml: { metaclass: 'PartDefinition' } } })
  })

  it('says in the history all a kind change dropped, the last after "and"', async () => {
    const node: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Host', details: { technology: 'Linux', instances: '2' }, at: { x: 0, y: 400 } } as WorkspaceEvent
    const said = await inBoth(emptyWorkspace(), [node], [
      { name: 'change_box_kind', args: { box_id: 'Host', kind: 'box' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { dropped: ['its technology "Linux"', 'its instances "2"'] } })
    expect(JSON.stringify(said[1])).toContain('without its technology \\"Linux\\" and its instances \\"2\\"')
  })

  it('names a sticky note by its first line cut at 80, and measures texts in characters as zod does', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'x', shape: 'stickyNote', description: `> ${'Remember the bank. '.repeat(6)}\nmore`, at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'é'.repeat(200) } },
      { name: 'add_box', args: { name: '😀'.repeat(200) } },
      { name: 'add_box', args: { name: '😀'.repeat(201) } },
      { name: 'delete_boxes', args: { box_ids: ['a', 'a', 5] } },
      { name: 'delete_boxes', args: { box_ids: ['a', 'a', ''] } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[1]).toMatchObject({ answer: { name: 'é'.repeat(200) } })
    expect(said[2]).toMatchObject({ answer: { name: '😀'.repeat(200) } })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: name: Too big: expected string to have <=200 characters' })
    expect(said[4]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids.2: Invalid input: expected string, received number' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids.2: Too small: expected string to have >=1 characters, box_ids: Use each ID once.' })
    expect(JSON.stringify(said[6])).toContain(`"${'Remember the bank. '.repeat(4)}Reme"`)
  })

  it('finds where a box is used: its views, relationships, flows and deployments (J88)', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s, label: 'Buys' } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c, label: 'Uses' } },
      { name: 'find_usages', args: { box_id: s } },
      { name: 'find_usages', args: { box_id: c } },
      { name: 'find_usages', args: { box_id: b } },
      { name: 'find_usages', args: { box_id: 'nobody' } },
    ])
    expect(said[2]).toMatchObject({ answer: { box: { id: s, name: 'Shop', kind: 'softwareSystem' } } })
    expect(said[5]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('names the file of a view titled beyond ASCII as the reference does, its letters decomposed (NFKD)', async () => {
    const titles = ['Café Größe', 'ﬁnance ½ ²', '東京 map', '🙂 shop 🙂', 'İstanbul Ǆemal', 'Ångström — naïve', 'ＦＵＬＬ ｗｉｄｔｈ', 'Ⅻ ℌ ㎏', '한국어', 'ᾅ ǖ ṩ', '😀😀', 'Zalgo z̷̢a̶l̴g̵o', 'Σίσυφος']
    const calls: Call[] = titles.flatMap((name) => [
      { name: 'create_view', args: { name } },
      { name: 'export_diagram', args: { format: 'svg' } },
    ])
    const said = await inBoth(emptyWorkspace(), shop, calls)
    const names = said.filter((one, i) => i % 2 === 1).map((one) => (one as { answer: { file_name: string } }).answer.file_name)
    // An added view of the Overview is titled "Overview: <its name>".
    expect(names).toEqual(titles.map((title) => fileName(`Overview: ${title}`, 'svg')))
    expect(names.slice(0, 3)).toEqual(['overview-cafe-gro-e.svg', 'overview-finance-1-2-2.svg', 'overview-map.svg'])
    expect(fileName('😀 東京 ²', 'svg')).toBe('2.svg')
  })
})

/** headless.spec.ts's cases that start with add_box (#114), on the core too: the same calls in both, compared after each. */
describe('a session with no editor, on the core (headless.spec.ts, #119)', () => {
  it('adds a box as the editor does: on the open view, logged as the agent\'s', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 100, y: 60 } } }])
    expect(said[0]).toMatchObject({ answer: { name: 'Shop', kind: 'softwareSystem' } })
  })

  it('places a box asked for nowhere in particular on the grid', async () => {
    await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop' } }, { name: 'read_diagram', args: {} }])
  })

  it('edits, connects and reads the diagram, with the key of what is on it', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'read_workspace', args: {} },
    ])
    const [shopAt, buyerAt] = [(said[0] as Answered).answer['id'], (said[1] as Answered).answer['id']]
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'edit_box', args: { box_id: shopAt, name: 'Bookshop', description: 'Sells books' } },
      { name: 'add_relationship', args: { from: buyerAt, to: shopAt, label: 'Buys from' } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('grows a card whose new text needs more room, as the core measures it', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'edit_box', args: { box_id: 'Shop', description: 'A long text' } },
    ])
    const id = (said[0] as Answered).answer['id']
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'edit_box', args: { box_id: id, description: 'A long text that needs a second line, and a third, and more lines still, as the card grows with it to hold all of it.' } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('opens the view inside a box, and works there', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } }])
    const id = (said[0] as Answered).answer['id']
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'open_view', args: { inside_box_id: id } },
      { name: 'add_box', args: { name: 'Web app', kind: 'container', at: { x: 0, y: 0 } } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('duplicates beside the originals, clear of each other', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'A', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'B', at: { x: 0, y: 200 } } },
    ])
    const [a, b] = said.map((one) => (one as Answered).answer['id'])
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'A', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'B', at: { x: 0, y: 200 } } },
      { name: 'duplicate_boxes', args: { box_ids: [a, b] } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('goes back in the history and forward again', async () => {
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', at: { x: 400, y: 0 } } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('connects what it added and exports the view as SVG (mermaid and XMI are not ported yet)', async () => {
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'read_workspace', args: {} },
      { name: 'export_diagram', args: { format: 'svg' } },
    ])
  })
})

describe('the tools of the session (#119)', () => {
  it('are the reference\'s, each of them, in its order: a new one of the web app\'s is ported with it', () => {
    expect(core.sessions.ported()).toEqual(Object.keys(agentTools))
  })
})
