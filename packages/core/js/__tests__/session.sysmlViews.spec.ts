// The session in the core against the reference (#119, sessionWorld.ts): SysML views made with
// filters and changed after they are made.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { parseSysml, readSysmlDiagram } from '@drillgram/model/sysml-text'
import { corpusViews, filterOf, importedViews, namesOf } from './sysmlTexts'
import { asked } from './sysmlWorker'
import { core, seeded, Reference, pick, someOf, runFamilies, inBoth, answerOf } from './sessionWorld'
import type { Said, Chain, FamilyOf } from './sessionWorld'
import { around, mostly, STORY_STARTS } from './sessionFamilies'

describe('SysML views with filters, and their data changed after they are made (SysML 8/10, #119)', () => {
  /** What a filter of a workspace may name: metadata and features of its SysML texts, and SysML's metaclasses. */
  const known = new Map<string, ReturnType<typeof namesOf>>()
  const vocabularyOf = (ws: Workspace) => {
    const texts = (ws.sysmlSources ?? []).map(({ text }) => {
      if (!known.has(text)) {
        try {
          known.set(text, namesOf(parseSysml(text)))
        } catch {
          known.set(text, { names: [], features: [] })
        }
      }
      return known.get(text)!
    })
    return { names: [...texts.flatMap((one) => one.names), 'SysML::PartUsage', 'SysML::PartDefinition', 'SysML::Usage', 'Safety'], features: [...texts.flatMap((one) => one.features), 'isMandatory'] }
  }
  /** What the seeded edits did, seen in the reference's log: views filtered, boxes a filter took off or brought, views with boxes left undecided. */
  const did = { filtered: 0, off: 0, brought: 0, undecided: 0 }
  const seen = new WeakSet<object>()
  const look = (reference: Reference) => {
    const { log, cursor, states } = reference.store.history.value
    const entry = log[cursor - 1]
    if (entry === undefined || seen.has(entry) || entry.event.type !== 'viewSysmlSet') return
    seen.add(entry)
    const { view, filtered } = entry.event
    if (filtered === undefined) return
    const cards = (ws: Workspace | undefined) => Object.keys(ws?.views.find((one) => one.id === view)?.positions ?? {})
    const [before, after] = [cards(states[cursor - 1]), cards(states[cursor])]
    did.filtered++
    if (before.some((id) => !after.includes(id))) did.off++
    if (after.some((id) => !before.includes(id))) did.brought++
    if (filtered.undecided !== undefined) did.undecided++
  }

  const views: FamilyOf = (random, ws, open, _length, reference) => {
    look(reference)
    const { cards, all, box, boxes } = around(random, ws, open)
    const made = ws.views.filter((one) => one.sysml !== undefined)
    const target = () => (made.length > 0 && random() < 0.95 ? pick(random, made).id : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const { names, features } = vocabularyOf(ws)
    const written = made.flatMap((one) => one.sysml?.filters ?? [])
    const filter = () => {
      const roll = random()
      if (roll < 0.35) return pick(random, ['@SysML::PartUsage', '@SysML::Usage', 'not (@SysML::PartUsage)', '@SysML::PartDefinition or @SysML::PartUsage', 'true', 'false', ' @Safety ', 'istype SysML::ActionUsage'])
      if (roll < 0.55 && written.length > 0) return pick(random, written)
      return filterOf(random, names, features)
    }
    const filters = () => Array.from({ length: pick(random, [0, 1, 1, 1, 2]) }, filter)
    const data = () => ({
      ...(random() < 0.55 && { filters: filters() }),
      ...(random() < 0.15 && { viewpoints: [mostly(random, ['satisfy requirement s : Structure;', 'satisfy r;', ' viewpoint v : V; '], ['part p;', 'satisfy r; satisfy s;', 'satisfy'])] }),
      ...(random() < 0.15 && { aliases: [mostly(random, ['Eng for Car::engine', ' E  for x ', '<E> Eng for x'], ['E', 'for for for', 'E for x; alias F for y'])] }),
      ...(random() < 0.2 && { type: pick(random, ['StandardViewDefinitions::InterconnectionView', 'StandardViewDefinitions::ActionFlowView', ' Base ', "'My view'"]) }),
      ...(random() < 0.2 && { render: pick(random, ['Views::asTreeDiagram', 'Views::asInterconnectionDiagram', 'asElementTable']) }),
      ...(random() < 0.2 && { doc: pick(random, [null, ' About ', '', 'Two\nlines']) }),
      ...(random() < 0.12 && { metaclass: pick(random, ['ViewDefinition', 'ViewUsage']) }),
    })
    const roll = random()
    if (roll < 0.22) {
      const expose = random() < 0.8 && cards.length > 0 ? someOf(random, random() < 0.6 ? cards : all, 5) : random() < 0.5 ? undefined : boxes()
      return { name: 'create_view', args: { name: mostly(random, ['Structure', ' Parts '], [''], 0.03), sysml: { ...data(), ...(expose !== undefined && { expose }), filters: filters() }, ...(random() < 0.1 && { copy: true }) } }
    }
    if (roll < 0.62) return { name: 'create_view', args: { view_id: target(), sysml: { ...data(), ...(random() < 0.03 && { expose: boxes() }) }, ...(random() < 0.12 && { inside_box_id: random() < 0.3 ? '' : random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' }) } }
    if (roll < 0.68) return { name: 'open_view', args: { view_id: target() } }
    if (roll < 0.74) return { name: 'place_box', args: { box_id: all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.78) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.83) return { name: 'edit_box', args: { box_id: box(), ...(random() < 0.5 ? { name: pick(random, ['Engine', 'Renamed']) } : { sysml: random() < 0.2 ? null : { metaclass: pick(random, ['PartUsage', 'PartDefinition', 'ActionUsage']) } }) } }
    if (roll < 0.89) return { name: 'read_diagram', args: {} }
    if (roll < 0.91) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  }

  /** Arguments of a SysML view the schema refuses, mixed with ones it takes. */
  const viewArguments: FamilyOf = (random, ws) => {
    const odd = [null, '', ' ', 'x'.repeat(201), 'x'.repeat(5001), 5, true, [], [''], [' '], ['x'.repeat(201)], [5], ['a', 'a'], {}, 'nope', '@SysML::PartUsage', ['@SysML::PartUsage'], ['('], ['satisfy r;'], ['E for x'], 'ViewUsage', 'ViewDefinition']
    const sysml: Record<string, unknown> = {}
    for (const key of ['metaclass', 'expose', 'type', 'render', 'filters', 'viewpoints', 'doc', 'aliases', 'extra']) if (random() < 0.22) sysml[key] = pick(random, odd)
    const made = ws.views.filter((one) => one.sysml !== undefined).map((one) => one.id)
    const args: Record<string, unknown> = { sysml }
    if (made.length > 0 && random() < 0.6) args['view_id'] = pick(random, made)
    else args['name'] = 'Parts'
    for (const key of ['name', 'copy', 'context_of', 'interaction_id', 'notation', 'view_id', 'inside_box_id']) if (random() < 0.03) args[key] = pick(random, odd)
    return { name: 'create_view', args }
  }

  const VIEWS = { importedTexts: views, corpusSysml: views, corpusHistories: views, viewArguments } satisfies Record<string, FamilyOf>
  type Views = keyof typeof VIEWS
  /** The fewest calls compared per family, and the fewest edits that did each thing, below what was measured on 2026-12-22 (3600 of 3600 in each family; 2658 views filtered, 808 lost a box, 87 got one, 673 have one undecided), what comes by luck well below: never lowered. */
  const VIEW_FLOORS: Record<Views, number> = { importedTexts: 3580, corpusSysml: 3580, corpusHistories: 3580, viewArguments: 3580 }
  const DID_FLOORS = { filtered: 2100, off: 660, brought: 50, undecided: 510 }

  it('runs seeded sequences that make SysML views with filters and change their data, on the texts of the reference\'s tests imported and on the corpus, as the reference does', async () => {
    const start = (file: string) => (base: Workspace, at: number): Chain => ({ file: `${file} ${at}`, base, events: [] })
    const before = asked.count
    const bases = { importedTexts: importedViews(seeded(1198)).map(start('imported')), corpusSysml: corpusViews().map(start('corpus')) }
    const { compared, answered, unported, report } = await runFamilies(VIEWS, 1197, 1440, { corpusHistories: STORY_STARTS.sysmlViews!, viewArguments: STORY_STARTS.sysmlViews! }, { bases })
    console.log(`session SysML views: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session SysML views answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; the worker asked ${asked.count - before} times; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(VIEW_FLOORS)) expect(compared.get(family as Views), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what as keyof typeof did], what).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  const CAR = [
    'package Car {',
    '    metadata def Safety {',
    '        attribute isMandatory : Boolean;',
    '    }',
    '    part engine {',
    '        @Safety {',
    '            isMandatory = true;',
    '        }',
    '    }',
    '    part seat {',
    '        @Safety {',
    '            isMandatory = false;',
    '        }',
    '    }',
    '    part radio;',
    '    view safe {',
    '        expose Car::*;',
    '        filter @Safety;',
    '    }',
    '}',
    '',
  ].join('\n')
  /** The car on the Overview, imported, with what its parts, its package and its view are named by. */
  const car = () => {
    const read = readSysmlDiagram(CAR)
    const base = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places } as WorkspaceEvent)
    const named = (name: string) => base.model.objects.find((one) => one.name === name)!.id
    return { base, engine: named('engine'), seat: named('seat'), radio: named('radio'), pack: named('Car'), safe: base.views.find((one) => one.sysml !== undefined)! }
  }
  const boxesOf = (said: Said | undefined) => [...(answerOf(said)['boxes'] as string[])].sort()

  it('makes a view with filters: a box they leave out is not on it, one they cannot say of stays, and what does not read makes no view', async () => {
    const { base, engine, seat, radio } = car()
    const unread = (filter: string) => ({ refused: `The filter '${filter}' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory` })
    const expose = [engine, seat, radio]
    const said = await inBoth(base, [], [
      { name: 'create_view', args: { name: 'Mandatory', sysml: { expose, filters: ['@Car::Safety and (as Car::Safety).isMandatory'] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Undecided', sysml: { expose, filters: ['@Car::Safety', 'somebody::knows'] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Nothing', sysml: { metaclass: 'ViewDefinition', filters: ['@SysML::PartUsage'], doc: 'About' } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'S', sysml: { expose, filters: ['@Safety', ' @Safety and '] } } },
      { name: 'create_view', args: { name: 'S', sysml: { expose: ['nobody'], filters: ['('] } } },
      { name: 'create_view', args: { name: 'S', sysml: { filters: [''] } } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect((answerOf(said[1])['boxes'] as { id: string }[]).map((one) => one.id)).toEqual([engine])
    expect((answerOf(said[4])['boxes'] as { id: string }[]).map((one) => one.id).sort()).toEqual([engine, seat].sort())
    expect(said[6]).toMatchObject({ answer: { name: 'Nothing', sysml: { metaclass: 'ViewDefinition', filters: ['@SysML::PartUsage'], doc: 'About' } } })
    expect(said[8]).toEqual(unread('@Safety and'))
    expect(said[9]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: sysml.filters.0: Too small: expected string to have >=1 characters' })
  })

  it('changes a view\'s filters: boxes they leave out go, boxes its text exposes come back, and a change that changes nothing says so', async () => {
    const { base, engine, seat, radio, safe } = car()
    const edit = (sysml: object) => ({ name: 'create_view', args: { view_id: safe.id, sysml } })
    const said = await inBoth(base, [], [
      edit({ filters: ['(as Safety).isMandatory'] }),
      edit({ filters: [] }),
      edit({ filters: ['@Safety', '@SysML::PartUsage'] }),
      edit({ filters: ['@Safety', '@SysML::PartUsage'] }),
      edit({ filters: ['not (@Safety)'] }),
      edit({ filters: ['@Nobody'] }),
      edit({}),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'open_view', args: { view_id: safe.id } },
      { name: 'remove_boxes_from_view', args: { box_ids: [radio] } },
      edit({ filters: ['true'] }),
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(boxesOf(said[0])).toEqual([engine])
    expect(boxesOf(said[1])).toEqual(expect.arrayContaining([engine, seat, radio]))
    expect(boxesOf(said[2])).toEqual([engine, seat].sort())
    expect(said[3]).toMatchObject({ answer: { changed: false } })
    expect(boxesOf(said[4])).toEqual(expect.arrayContaining([radio]))
    expect(boxesOf(said[4])).not.toContain(engine)
    expect(said[6]).toMatchObject({ answer: { changed: false } })
  })

  it('changes a view\'s viewpoints, type, rendering, doc, aliases and metaclass, each alone and together, with a move', async () => {
    const { base, engine, pack, safe } = car()
    const edit = (sysml: object, more: object = {}) => ({ name: 'create_view', args: { view_id: safe.id, sysml, ...more } })
    const empty = applyEvent(base, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Empty', copy: false, sysml: { metaclass: 'ViewUsage', type: 'Base' }, expose: [] } as WorkspaceEvent)
    const bare = empty.views.at(-1)!.id
    const said = await inBoth(empty, [], [
      edit({ viewpoints: ['satisfy requirement s : Structure;', ' viewpoint v : V; '] }),
      edit({ type: 'StandardViewDefinitions::InterconnectionView' }),
      edit({ render: 'Views::asTreeDiagram' }),
      edit({ doc: ' About ' }),
      edit({ doc: null }),
      edit({ doc: null }),
      edit({ aliases: ['Eng for Car::engine', ' E2 for engine '] }),
      edit({ metaclass: 'ViewUsage' }),
      edit({ metaclass: 'ViewDefinition' }),
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewDefinition' } } },
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewDefinition', filters: ['true'], viewpoints: [], type: 'T', render: 'R', doc: 'D', aliases: ['A for B'] } } },
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewUsage' } } },
      // Changed by its data alone, by the move alone, by both, by neither.
      edit({ doc: 'x' }, { inside_box_id: safe.scope ?? '' }),
      edit({ doc: 'x' }, { inside_box_id: engine }),
      edit({ doc: 'y' }, { inside_box_id: '' }),
      edit({ doc: 'y' }, { inside_box_id: '' }),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'create_view', args: { view_id: bare, inside_box_id: pack } },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, sysml: { viewpoints: ['satisfy requirement s : Structure;', 'viewpoint v : V;'] } } })
    expect(said.slice(1, 8).map((one) => answerOf(one)['changed'])).toEqual([true, true, true, true, false, true, false])
    expect(said[8]).toEqual({ refused: 'A view def exposes nothing in SysML 2.0: take the boxes off the view "safe" first, or keep it a view.' })
    expect(said[9]).toMatchObject({ answer: { changed: true, sysml: { metaclass: 'ViewDefinition', type: 'Base' } } })
    expect(said.slice(12, 16).map((one) => answerOf(one)['changed'])).toEqual([true, true, true, false])
  })

  it('refuses a change of a view in the reference\'s words and order, and changes nothing', async () => {
    const { base, engine, safe } = car()
    const edit = (sysml: object, more: object = {}) => ({ name: 'create_view', args: { view_id: safe.id, sysml, ...more } })
    const noted = applyEvent(base, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Note' }, at: { x: 0, y: 2000 } } as WorkspaceEvent)
    const note = noted.model.objects.find((one) => one.shape === 'stickyNote')!.id
    const viewpoint = (text: string) => ({ refused: `The viewpoint '${text}' does not read as one statement: satisfy requirement s : Structure;` })
    const alias = (text: string) => ({ refused: `The alias '${text}' does not read as SysML writes one after alias: Eng for Car::engine` })
    const said = await inBoth(noted, [], [
      { name: 'create_view', args: { view_id: ROOT_VIEW_ID, sysml: { doc: 'x' } } },
      { name: 'create_view', args: { view_id: 'nowhere', sysml: { filters: ['('] } } },
      edit({ expose: [engine], filters: ['('] }, { inside_box_id: 'nobody' }),
      edit({ expose: [engine], filters: ['('] }, { inside_box_id: note }),
      edit({ expose: [engine], filters: ['('], metaclass: 'ViewDefinition' }),
      edit({ filters: ['('], metaclass: 'ViewDefinition' }),
      edit({ filters: ['true', '('], viewpoints: ['part p;'], aliases: ['E'] }),
      edit({ viewpoints: ['satisfy r;', 'part p;'], aliases: ['E'] }),
      edit({ viewpoints: ['satisfy r; satisfy s;'] }),
      edit({ viewpoints: ['satisfy'] }),
      edit({ aliases: ['E for x', 'E'] }),
      edit({ aliases: ['E for x; alias F for y'] }),
      edit({ aliases: ['E for x { }'] }),
      edit({ aliases: ['<E> Eng for x'] }),
      edit({ type: '' }),
      edit({ doc: 'x'.repeat(100_001) }),
      edit({ aliases: ['x'.repeat(201)] }),
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'landscape is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[1]).toEqual({ refused: 'nowhere is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[3]).toEqual({ refused: 'safe cannot move there: only an added SysML view moves, into a box that is no port or sticky note.' })
    expect(said[4]).toEqual({ refused: 'expose names the boxes of a new view: place_box and remove_boxes_from_view change the boxes on this one.' })
    expect(said[5]).toMatchObject({ refused: expect.stringMatching(/^A view def exposes nothing/) })
    expect(said[6]).toMatchObject({ refused: expect.stringMatching(/^The filter '\(' does not read/) })
    expect(said.slice(7, 14)).toEqual([viewpoint('part p;'), viewpoint('satisfy r; satisfy s;'), viewpoint('satisfy'), alias('E'), alias('E for x; alias F for y'), alias('E for x { }'), alias('<E> Eng for x')])
    for (const one of said.slice(14, 17)) expect(one).toMatchObject({ refused: expect.stringMatching(/^Input validation error/) })
  })

  it('takes the words of a filter, a viewpoint and an alias in UTF-16, as the reference counts them', async () => {
    const { base, safe } = car()
    await inBoth(base, [], [
      ...["'😀 é' for x", "é for x", "'a' for 'b\\'c'"].map((text) => ({ name: 'create_view', args: { view_id: safe.id, sysml: { aliases: [text] } } })),
      ...["@'😀'", '@😀', "@Safety /* 😀 */ and (as Safety).'isMandatory'"].map((text) => ({ name: 'create_view', args: { view_id: safe.id, sysml: { filters: [text] } } })),
    ])
  })

  it('makes a view with filters of boxes from more texts of SysML than the parser keeps read', async () => {
    let base = car().base
    for (let n = 0; n < 6; n++) {
      const { diagram, places } = readSysmlDiagram(`part other${n};`)
      base = applyEvent(base, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram, places } as WorkspaceEvent)
    }
    const idOf = (name: string) => base.model.objects.find((one) => one.name === name)!.id
    const boxes = ['other0', 'other1', 'other2', 'other3', 'other4', 'other5', 'engine'].map(idOf)
    const said = await inBoth(base, [], [
      { name: 'create_view', args: { name: 'All', sysml: { expose: boxes, filters: ['@Safety'] } } },
      { name: 'read_diagram', args: {} },
    ])
    expect(Object.keys(answerOf(said[1])['positions'] as object)).toEqual([idOf('engine')])
  })
})
