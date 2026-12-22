// The session in the core against the reference (#119, sessionWorld.ts), slice 3c: cards of every
// kind, each room the core gives one held to apps/web's cardRoom.ts in Chromium.
import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { CardKind } from './cardProbe'
import { markdownOf, sysmlOf, umlOf } from './cardKinds'
import { core, roomed, roomsAsTheWebApp, pick, placeOf, runFamilies, inBoth, handMade, coreUnported, answerOf, expectWebAppRooms } from './sessionWorld'
import type { FamilyOf, Prepare } from './sessionWorld'
import { FAMILIES, DESCRIPTIONS, around, EDITS, ABOUT } from './sessionFamilies'

/** A card's text: Markdown of a few blocks, or a plain one long enough to wrap. */
const cardText = (random: () => number) => (random() < 0.6 ? markdownOf(random) : pick(random, DESCRIPTIONS.slice(0, -1)))
/** The columns of a table, as add_box takes them: some with a type or a key, now and then none. */
const columnsOf = (random: () => number) =>
  Array.from({ length: Math.floor(random() * 7) }, (_, i) => ({ name: `${pick(random, ['id', 'total', 'created_at', 'customer_id', 'Ümlaut'])}${i}`, ...(random() < 0.5 && { type: pick(random, ['int', 'text', 'uuid']) }), ...(random() < 0.3 && { key: pick(random, ['primary', 'foreign', 'unique']) }) }))

/** A card of a kind as add_box gets it (slice 3c): Markdown, a UML classifier with its compartments, a SysML part, a code element, a table. */
function cardArgs(random: () => number): Record<string, unknown> {
  const args: Record<string, unknown> = { name: pick(random, ['Order', 'Payment Service', 'Order Fulfilment Service Gateway', 'Ümlaut café', 'Stock']), ...(random() < 0.7 && { at: placeOf(random) }) }
  const text = () => (random() < 0.6 ? { description: cardText(random) } : {})
  switch (pick(random, ['markdown', 'uml', 'sysml', 'code', 'table'] as const)) {
    case 'markdown':
      return { ...args, kind: pick(random, ['container', 'component', 'box', 'softwareSystem']), description: markdownOf(random) }
    case 'uml':
      return { ...args, kind: pick(random, ['box', 'component', 'code']), uml: umlOf(random), ...text() }
    case 'sysml':
      return { ...args, kind: 'box', sysml: sysmlOf(random), ...text() }
    case 'code':
      return { ...args, kind: 'code', ...(random() < 0.8 && { technology: pick(random, ['Go struct', 'Rust trait', 'Python class', 'Java interface', '']) }), ...text() }
    case 'table':
      return { ...args, kind: pick(random, ['container', 'component']), shape: 'table', columns: columnsOf(random), ...text() }
  }
}

/** The families of slice 3c: cards of every kind added, edited, resized, made another kind and stereotyped, mixed with the slices before. */
/** Cards of every kind added, their text, data and columns edited, resized, of another kind, stereotyped. */
const cardsFamily: FamilyOf = (random, ws, open) => {
  const { box } = around(random, ws, open)
  const roll = random()
  if (roll < 0.3) return { name: 'add_box', args: cardArgs(random) }
  if (roll < 0.45) {
    const args: Record<string, unknown> = { box_id: box() }
    if (random() < 0.6) args['description'] = cardText(random)
    if (random() < 0.2) args['name'] = pick(random, ['Order', 'Order Fulfilment Service Gateway Of The Shop', 'a'])
    if (random() < 0.2) args['uml'] = random() < 0.9 ? umlOf(random) : null
    if (random() < 0.15) args['sysml'] = random() < 0.9 ? sysmlOf(random) : null
    if (random() < 0.15) args['columns'] = columnsOf(random)
    if (random() < 0.1) args['shape'] = pick(random, ['table', '', 'cylinder'])
    if (random() < 0.1) args['technology'] = pick(random, ['Go struct', '', 'Rust'])
    return { name: 'edit_box', args }
  }
  if (roll < 0.6) return { name: 'resize_box', args: { box_id: box(), width: pick(random, [220, 240, 300, 600]), height: pick(random, [120, 140, 160, 200, 260, 480]) } }
  if (roll < 0.72) {
    const into = random()
    const args = into < 0.35 ? { uml: { metaclass: pick(random, ['Class', 'Interface', 'Enumeration', 'InstanceSpecification', 'Component']) } } : into < 0.65 ? { sysml: { metaclass: pick(random, ['PartUsage', 'PartDefinition', 'ActorUsage', 'UseCaseUsage', 'RequirementUsage']) } } : into < 0.85 ? { shape: 'table' } : {}
    return { name: 'change_box_kind', args: { box_id: box(), kind: into >= 0.85 ? 'code' : pick(random, ['box', 'component', 'container']), ...args } }
  }
  if (roll < 0.76) return { name: 'define_stereotype', args: { profile: 'Persistence', name: pick(random, ['Entity', 'Service']), extends: ['Class', 'Interface', 'Component'], ...(random() < 0.5 && { tags: [{ name: 'table', type: 'String' }] }) } }
  if (roll < 0.84) return { name: 'apply_stereotype', args: { box_id: box(), stereotype: pick(random, ['Entity', 'Service']), ...(random() < 0.4 && { tagged_values: { table: pick(random, ['orders', 'a long name of a table of orders']) } }) } }
  if (roll < 0.88) return { name: 'duplicate_boxes', args: { box_ids: [box()] } }
  if (roll < 0.94) return { name: 'read_diagram', args: {} }
  return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
}

const CARDS = {
  cards: cardsFamily,
  /** The calls of cards, now and then one of the families before that edits boxes or what they are. */
  cardsMixed: (random, ws, open, length, reference) => {
    const roll = random()
    const before: FamilyOf = roll < 0.65 ? EDITS.boxes : roll < 0.75 ? EDITS.lines : roll < 0.85 ? ABOUT.stereotypes : ABOUT.umlSysmlData
    if (roll < 0.5) return cardsFamily(random, ws, open, length, reference)
    if (roll < 0.95) return before(random, ws, open, length, reference)
    return FAMILIES.navigate(random, ws, open)
  },
} satisfies Record<string, FamilyOf>
type Cards = keyof typeof CARDS

/** Cards of each kind on the Overview at a start, with no size yet, for the calls to edit, resize and stereotype. */
const CARD_STARTS: Partial<Record<Cards, Prepare>> = {
  cards: (random) =>
    Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i): WorkspaceEvent => {
      const { name, kind, at, ...details } = cardArgs(random)
      return { type: 'objectAdded', view: ROOT_VIEW_ID, kind: kind ?? 'box', name: `${name as string} ${i}`, details, at: (at as { x: number; y: number } | undefined) ?? { x: 1400 + i * 300, y: 900 } } as unknown as WorkspaceEvent
    }),
}

/**
 * The fewest calls compared per family of slice 3c, well below 2026-12-22's (cards 1790, cardsMixed
 * 2335, of 3200 each), as each new test of the model moves the draws: never lowered. A sequence stops where a
 * card's text is one the core does not lay out (textBrowser.spec.ts lists what): mostly Markdown
 * that markdown-it reads otherwise than the core's reader (a link found in plain text next to
 * marks, ~~ between marks), a text slanted or bold in a font the core does not draw, code in a
 * code element's text.
 */
const CARD_FLOORS: Record<Cards, number> = { cards: 1530, cardsMixed: 1980 }

describe('the session in the core against sessionEditor, slice 3c (#119)', () => {
  it('runs seeded sequences that add, edit, resize, change and stereotype cards of every kind, mixed with the slices before, as the reference does, each room as cardRoom.ts gives it', async () => {
    const from = roomed.length
    const { compared, answered, unported, report } = await runFamilies(CARDS, 1195, 720, CARD_STARTS)
    console.log(`session cards: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session cards answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(CARDS) as Cards[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(CARD_FLOORS)) expect(compared.get(family as Cards), family).toBeGreaterThan(floor)
    for (const tool of ['add_box', 'edit_box', 'resize_box', 'change_box_kind', 'apply_stereotype', 'duplicate_boxes']) expect(answered.get(tool) ?? 0, tool).toBeGreaterThan(10)
    const { compared: rooms, differ } = await roomsAsTheWebApp(from)
    console.log(`session cards: rooms compared with cardRoom.ts by kind ${JSON.stringify(Object.fromEntries(rooms))}`)
    expect(differ, 'rooms the core gives otherwise than cardRoom.ts in Chromium').toEqual([])
    for (const [kind, floor] of Object.entries(CARD_ROOM_FLOORS)) expect(rooms.get(kind as CardKind) ?? 0, kind).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/**
 * The fewest cards of each kind the family sized, compared with cardRoom.ts, some below what was
 * measured on 2026-12-22 (plain 223, markdown 153, uml 203, sysml 163, code 90, table 189).
 */
const CARD_ROOM_FLOORS: Record<CardKind, number> = { plain: 205, markdown: 145, uml: 230, sysml: 158, code: 88, table: 180 }

describe('each kind of card by hand, placed, resized and added (#119, slice 3c)', () => {
  const MARKDOWN = '# Orders\n\nTakes the **orders** and pays them, *each* once:\n\n- by card\n- by `invoice`, sent at night\n  1. checked\n  2. paid\n\n> never twice\n\n```\nlet paid = true\n```\n\n---\n\n- [x] shipped'
  const CLASS = { metaclass: 'Class', attributes: [{ name: 'id', type: 'int', visibility: 'private' }, { name: 'total', type: 'Money [0..1]' }, { name: 'veryLongAttributeNameThatRunsOnAndOn', type: 'List<Order>' }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Money' }], returnType: 'void' }, { name: 'cancel' }] }
  const PART = { metaclass: 'PartUsage', type: 'Engine', attributes: [{ name: 'mass', type: 'Real' }, { name: 'power', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort' }] }
  /** A card of each kind, on the Overview side by side, as a workspace written by hand. */
  const cards = () =>
    handMade([
      { id: 'M', kind: 'container', name: 'Orders', description: MARKDOWN },
      { id: 'C', kind: 'box', name: 'Order', uml: CLASS },
      { id: 'S', kind: 'box', name: 'engine', sysml: PART },
      { id: 'K', kind: 'code', name: 'OrderRepository', technology: 'Go struct', description: 'id: int\n---\nsave(o Order): error' },
      { id: 'T', kind: 'container', name: 'orders', shape: 'table', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total', type: 'int' }, { name: 'customer_id', key: 'foreign' }] },
      { id: 'N', kind: 'box', name: 'Plain' },
    ] as Workspace['model']['objects'])

  it('adds a card of each kind at the height its text needs', async () => {
    const from = roomed.length
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Orders', kind: 'container', description: MARKDOWN, at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Order', kind: 'box', uml: CLASS, at: { x: 300, y: 0 } } },
      { name: 'add_box', args: { name: 'Payment', kind: 'box', uml: { metaclass: 'Interface', stereotypes: ['service'], operations: [{ name: 'pay' }] } } },
      { name: 'add_box', args: { name: 'first', kind: 'box', uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '1' }, { feature: 'total', value: '20 EUR' }] } } },
      { name: 'add_box', args: { name: 'Kind', kind: 'box', uml: { metaclass: 'Enumeration', literals: ['RED', 'GREEN', 'BLUE', 'A_VERY_LONG_LITERAL_OF_THE_ENUMERATION'] } } },
      { name: 'add_box', args: { name: 'engine', kind: 'box', sysml: PART, at: { x: 600, y: 0 } } },
      { name: 'add_box', args: { name: 'driver', kind: 'box', sysml: { metaclass: 'ActorUsage' } } },
      { name: 'add_box', args: { name: 'drive', kind: 'box', sysml: { metaclass: 'UseCaseUsage', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'get there' } } },
      { name: 'add_box', args: { name: 'OrderRepository', kind: 'code', technology: 'Go struct', description: 'id: int\ntotal: Money\nitems: Item[]\n---\nsave(o Order): error\nfind(id int): Order', at: { x: 900, y: 0 } } },
      { name: 'add_box', args: { name: 'a_name_of_a_piece_of_code_that_wraps_anywhere_in_its_row', kind: 'code', technology: 'Rust trait' } },
      { name: 'add_box', args: { name: 'orders', kind: 'container', shape: 'table', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total' }, { name: 'customer_id', key: 'foreign' }, { name: 'created_at' }, { name: 'paid_at' }], at: { x: 1200, y: 0 } } },
      { name: 'add_box', args: { name: 'empty', kind: 'container', shape: 'table' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 12)) expect(one).toMatchObject({ answer: expect.anything() })
    // Each grew past the least card: its room is cardRoom.ts's, not the card's own size.
    const read = answerOf(said[12]) as { boxes: { id: string; name: string }[]; sizes: Record<string, Size> }
    const height = (name: string) => read.sizes[read.boxes.find((box) => box.name === name)!.id]?.height ?? CARD.height
    expect(['Orders', 'Order', 'engine', 'OrderRepository', 'orders'].map((name) => [name, height(name) > CARD.height])).toEqual([['Orders', true], ['Order', true], ['engine', true], ['OrderRepository', true], ['orders', true]])
    await expectWebAppRooms(from, ['markdown', 'uml', 'sysml', 'code', 'table'])
  })

  it('resizes a card of each kind, no smaller than its text needs', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      ...['M', 'C', 'S', 'K', 'T', 'N'].flatMap((id) => [
        { name: 'resize_box', args: { box_id: id, width: 220, height: 120 } },
        { name: 'resize_box', args: { box_id: id, width: 240, height: 480 } },
        { name: 'resize_box', args: { box_id: id, width: 260, height: 140 } },
      ]),
      { name: 'read_diagram', args: {} },
    ])
    expect(said.at(-1)).toMatchObject({ answer: expect.anything() })
    // A resize asks no room: the card takes the size it is given where that fits.
    await expectWebAppRooms(from, [])
  })

  it('edits a card of each kind, its card growing and shrinking with its text, data and columns', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'edit_box', args: { box_id: 'M', description: `${MARKDOWN}\n\n${MARKDOWN}` } },
      { name: 'edit_box', args: { box_id: 'M', description: '**bold** only' } },
      { name: 'edit_box', args: { box_id: 'C', uml: { ...CLASS, attributes: [...CLASS.attributes, { name: 'createdAt', type: 'Date' }, { name: 'items', type: 'List<Item>' }] } } },
      { name: 'edit_box', args: { box_id: 'C', description: 'An order of the shop, paid once and shipped when it is paid.' } },
      { name: 'edit_box', args: { box_id: 'C', uml: { metaclass: 'Class' } } },
      { name: 'edit_box', args: { box_id: 'S', sysml: { ...PART, attributes: [...PART.attributes, { name: 'torque', type: 'Real' }] } } },
      { name: 'edit_box', args: { box_id: 'K', description: '- a list\n- in a code element\n\n**bold**' } },
      { name: 'edit_box', args: { box_id: 'K', name: 'a_name_of_a_piece_of_code_that_wraps_anywhere_in_its_row', technology: '' } },
      { name: 'edit_box', args: { box_id: 'T', columns: Array.from({ length: 12 }, (_, i) => ({ name: `column_${i}` })) } },
      { name: 'edit_box', args: { box_id: 'T', columns: [] } },
      { name: 'edit_box', args: { box_id: 'N', description: MARKDOWN } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 11)) expect(one).toEqual({ answer: { changed: true } })
    await expectWebAppRooms(from, ['markdown', 'uml', 'sysml', 'code', 'table'])
  })

  it('changes the kind of a box into a class, a part, a code element and a table, keeping its size, sized anew by its next edit', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'change_box_kind', args: { box_id: 'M', kind: 'box', uml: { metaclass: 'Class' } } },
      { name: 'change_box_kind', args: { box_id: 'N', kind: 'box', sysml: { metaclass: 'PartDefinition' } } },
      { name: 'change_box_kind', args: { box_id: 'C', kind: 'code' } },
      { name: 'change_box_kind', args: { box_id: 'S', kind: 'container', shape: 'table' } },
      { name: 'change_box_kind', args: { box_id: 'T', kind: 'component', sysml: { metaclass: 'ActorUsage' } } },
      { name: 'change_box_kind', args: { box_id: 'K', kind: 'box', uml: { metaclass: 'InstanceSpecification' } } },
      { name: 'read_workspace', args: {} },
      ...['M', 'N', 'C', 'S', 'T', 'K'].map((id) => ({ name: 'edit_box', args: { box_id: id, description: 'Takes the orders of the shop and pays them through the bank, then ships them.' } })),
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 6)) expect(one).toMatchObject({ answer: expect.anything() })
    // A kind change asks no room: the card keeps its size until its text is edited.
    expect(roomed.length).toBeGreaterThan(from)
    await expectWebAppRooms(from, ['uml', 'sysml', 'code', 'table'])
  })

  it('applies a stereotype to a class on the open view, its card grown by the keyword and the tagged values', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }] } },
      { name: 'apply_stereotype', args: { box_id: 'C', stereotype: 'Entity', tagged_values: { table: 'orders of the shop, kept for ten years', rows: '12' } } },
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Class'] } },
      { name: 'apply_stereotype', args: { box_id: 'C', stereotype: 'Audited' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 4)) expect(one).toMatchObject({ answer: expect.anything() })
    await expectWebAppRooms(from, ['uml'])
  })

  it('sizes cards whose text ends on the edge of a line or a step as cardRoom.ts does', async () => {
    // Each found where a change to the room went unseen by the cases above (2026-12-21): the
    // keywords' line of 12.59375 px with lines of Geist Mono under it, a code element's icons
    // that overlap by 8 px each after the first, a task's box of 12 px, and a line in the font
    // the browser falls back to that is wider than the room by less than 1/64 px and still fits.
    const coded = handMade([{ id: 'R', kind: 'code', name: 'OrderFulfilmentSer', icons: ['aws-lambda', 'aws-s3', 'aws-sqs'] }] as Workspace['model']['objects'])
    const from = roomed.length
    const said = await inBoth(coded, [], [
      { name: 'add_box', args: { name: 'Order', kind: 'code', uml: { metaclass: 'Class', stereotypes: ['entity'], attributes: [{ name: 'a0' }, { name: 'a1' }], operations: [{ name: 'op0' }] }, description: '# A\n\na\nb\nc\nd\ne\nf\ng\nh' } },
      { name: 'edit_box', args: { box_id: 'R', description: 'a\nb\nc' } },
      { name: 'add_box', args: { name: 'Shop', kind: 'box', description: 'a\nb\nc\n- [ ] Reads every invoice once checks its' } },
      { name: 'add_box', args: { name: 'Shop', kind: 'container', shape: 'table', columns: ['created_at1', 'id', '3', '5', 'created_at'].map((name) => ({ name })), description: 'bank xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx Ümlaut Москва Ümlaut café the Москва long-lived bank Αθήνα' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 4)) expect(one).toMatchObject({ answer: expect.anything() })
    await expectWebAppRooms(from, ['uml', 'code', 'markdown', 'table'])
  })

  it('says it does not size a card whose text the core does not lay out, the session left as it was', () => {
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', description: 'See ![the plan](/plan.png)' })).toContain('a picture')
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', kind: 'code', description: 'calls `pay()` once' })).toContain('code in a code element')
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', description: 'to **Αθήνα**' })).toContain('slanted or bold')
  })
})
