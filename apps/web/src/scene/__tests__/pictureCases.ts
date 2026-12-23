import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import type { Arrowhead, DisplayItem } from '../display'
import type { Box, Picture, Piece } from '../picture'

// Views made by hand with everything a live picture says and the export does not (picture.ts), and
// what every picture must hold, for the reference (picture.spec.ts) and for the core against it
// (packages/core js/__tests__/picture.spec.ts).

export interface PictureCase {
  why: string
  workspace: Workspace
  view: string
  perspective?: string
  icons?: string[]
  locked?: boolean
}

const at = (x: number, y: number) => ({ x, y })
const box = (id: string, extra: object = {}) => ({ id, kind: 'box', name: id, ...extra })
const line = (id: string, from: string, to: string, extra: object = {}) => ({ id, from, to, ...extra })

/** A workspace of these boxes and lines, each box on the Overview in rows. */
export const workspaceOf = (objects: object[], connections: object[] = [], more: { view?: object; workspace?: object } = {}): Workspace =>
  ({
    model: { objects, connections },
    views: [
      {
        id: ROOT_VIEW_ID,
        positions: Object.fromEntries(objects.filter((o) => !('parent' in o)).map((o, i) => [(o as { id: string }).id, at(40 + (i % 4) * 320, 40 + Math.floor(i / 4) * 300)])),
        connections: connections.map((c) => (c as { id: string }).id),
        ...more.view,
      },
    ],
    ...more.workspace,
  }) as unknown as Workspace

const play = (events: WorkspaceEvent[], ws: Workspace) => events.reduce(applyEvent, ws)

/** Two systems and a sequence or a timing diagram of theirs, opened, with these changes made to it. */
function diagramOf(notation: 'umlTiming' | undefined, changes: (view: string, shop: string, customer: string) => WorkspaceEvent[]): { workspace: Workspace; view: string } {
  const systems = ['Shop', 'Customer'].map((name): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name }))
  let ws = play(systems, emptyWorkspace())
  const [shop, customer] = ws.model.objects.map((o) => o.id)
  ws = play([{ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Refund', lifelines: [shop!, customer!] }], ws)
  const { id: sequence, interaction } = ws.views.at(-1)!
  if (notation) ws = play([{ type: 'viewAdded', view: sequence, name: 'Refund timing', copy: false, interaction, notation }], ws)
  const view = ws.views.at(-1)!.id
  return { workspace: play(changes(view, shop!, customer!), openView(ws, view)), view }
}

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** Something of everything a card's Markdown can have. */
const MARKDOWN = [
  'Some **bold**, _slanted_, ~~struck~~ and **_both_** with `code` and a **[bold link](https://bold.example)**.',
  '# First `x`\n## Second\n### **Third**\n#### Fourth',
  '- one\n- two\n  1. inner\n  2. more\n- [x] done\n- [ ] to do, over a line or more than that\n\n9. nine\n10. ten',
  '> said by _someone_ `else`\n> - in a list',
  '```\nfunc main() {\n\treturn aCallThatIsMuchTooLongForAnyCardThereIs(1, 2, 3)\n}\n```',
  '---',
  '| Name | **Count** | |\n|:--|:-:|--:|\n| apples `x` | 3 | a |\n| pears that go on | 12 | |',
  '![a plan](https://plan.example/a.png)',
].join('\n\n')

export const PICTURE_CASES: PictureCase[] = [
  {
    why: 'the kind of each card in its colour, where it opens and how many parts it has, and none of it on a plain box, a note, a port, a control node',
    workspace: workspaceOf(
      [
        box('Shop', { kind: 'softwareSystem' }),
        box('Web', { kind: 'container', parent: 'Shop' }),
        box('Api', { kind: 'container', parent: 'Shop' }),
        box('Bank', { kind: 'softwareSystem', external: true }),
        box('Ann', { kind: 'person', fill: 'blue' }),
        box('Plain'),
        box('Note', { shape: 'stickyNote' }),
        box('Start', { uml: { metaclass: 'InitialNode' } }),
        box('end', { uml: { metaclass: 'FinalState' }, shape: 'finalState' }),
        box('Repo', { kind: 'code', technology: 'Go struct', description: 'ID string' }),
        box('Order', { uml: { metaclass: 'Class', attributes: [{ name: 'id' }] } }),
        box('Pump', { sysml: { metaclass: 'PartDefinition' }, kind: 'component' }),
        box('p', { uml: { metaclass: 'Port' } }),
        box('Pack', { kind: 'container', shape: 'cylinder' }),
        box('Pay', { kind: 'container', technology: 'Vue and a technology that runs on far past the width of its card' }),
      ],
      [line('l', 'Ann', 'Shop', { label: 'Buys from' })],
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'links in Markdown: written and found, over a line break, in a list, a table and code, cut where the text is',
    workspace: workspaceOf(
      [
        box('Links', { description: 'See [the shop](https://shop.example/a?b=c) or https://docs.example/start here.\n- [ ] mail me@example.org\n- [two\nlines](/there)\n\n`https://no.example`' }),
        box('Long', { description: `Starts [with a link that goes on and on over the lines of the card](https://long.example) ${'and more words '.repeat(20)}` }),
        box('Cut', { description: `${'words '.repeat(26)} [a link at the very end where the text is cut short](https://cut.example)` }),
        box('Order', { uml: { metaclass: 'Class' }, description: 'An [order](https://order.example)' }),
        box('Repo', { kind: 'code', technology: 'Go struct', description: 'ID [string](https://go.example)\n---\nSave() [error](https://err.example)' }),
        box('Note', { shape: 'stickyNote', description: 'Ask [Ann](https://ann.example)\nbefore the *meeting*' }),
        box('No', { description: 'www.example.org, [none]() and [bad](javascript:alert)' }),
      ],
      [],
      { view: { sizes: { Links: { width: 420, height: 260 } } } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'Markdown as it is written, on every look a card has: bold, slanted, struck, code, headings, lists in lists, tasks, quotes, code that scrolls, rules, tables, a picture',
    workspace: workspaceOf(
      [
        box('Card', { description: MARKDOWN }),
        box('Class', { uml: { metaclass: 'Class', attributes: [{ name: 'id' }] }, description: MARKDOWN, kind: 'component' }),
        box('Table', { shape: 'table', columns: [{ name: 'id' }], description: MARKDOWN }),
        box('Note', { shape: 'stickyNote', description: MARKDOWN }),
        box('Code', { kind: 'code', technology: 'Go struct', description: MARKDOWN }),
        box('Paper', { fill: 'yellow', description: MARKDOWN }),
        // Too low for what is on them, and too narrow for so many columns.
        box('Low', { description: MARKDOWN }),
        box('LowClass', { uml: { metaclass: 'Class' }, description: MARKDOWN }),
        box('LowCode', { kind: 'code', technology: 'Go struct', description: MARKDOWN }),
        box('LowTable', { shape: 'table', columns: [{ name: 'id' }, { name: 'total' }], description: MARKDOWN }),
        box('Narrow', { description: `${'|head'.repeat(12)}|\n${'|:-:'.repeat(12)}|\n${'|cell'.repeat(12)}|` }),
        box('Other', { description: '東京 と 大阪, \u{1f6d2}\u{1f600} **서울** soft\u00adhyphenated\u00adwords and a\u2003space, Ελληνικά' }),
      ],
      [],
      {
        view: {
          sizes: {
            ...Object.fromEntries(['Card', 'Class', 'Table', 'Note', 'Code', 'Paper'].map((id) => [id, { width: 280, height: 900 }])),
            ...Object.fromEntries(['Low', 'LowClass', 'LowCode', 'LowTable'].map((id) => [id, { width: 220, height: 140 }])),
            Narrow: { width: 100, height: 200 },
          },
        },
      },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'groups in a colour, a style and neither, with a fill of their own and without, pale and strong, with a type and an icon',
    workspace: workspaceOf(
      ['a', 'b', 'c', 'd', 'e'].map((id) => box(id)),
      [],
      {
        view: {
          groups: [
            { id: 'plain', name: 'Plain', members: ['a'] },
            { id: 'pale', name: 'Pale', members: ['b'], colour: 'green', opacity: 30, type: 'Zone' },
            { id: 'strong', name: 'Strong', members: ['c'], colour: 'red', opacity: 80, type: 'A zone with a longer type than its name' },
            { id: 'grey', name: 'Grey', members: ['d'], opacity: 50 },
            { id: 'cloud', name: 'Cloud', members: ['e'], style: 'awsCloud', opacity: 20 },
          ],
        },
      },
    ),
    view: ROOT_VIEW_ID,
    icons: ['aws-cloud'],
  },
  {
    why: 'texts cut short, each with all it says: names, types, keywords, members, rows, columns, frames',
    workspace: workspaceOf(
      [
        box('n', { name: 'A name that goes on for far longer than the two lines there are on a card for it', kind: 'container', technology: 'A technology that is as long as the name is' }),
        box('t', { name: 'A table with a name too long for its head', shape: 'table', columns: [{ name: 'a_column_with_a_name_that_is_too_long', type: 'varchar(255) not null default', key: 'primary' }, ...Array.from({ length: 20 }, (_, i) => ({ name: `c${i}`, type: 'int' }))] }),
        box('u', { name: 'AClassWithANameThatIsTooLongForOneLineOfItsCard', uml: { metaclass: 'Class', stereotypes: ['aStereotype', 'andAnother', 'andOneMoreThatIsLong'], attributes: Array.from({ length: 20 }, (_, i) => ({ name: `attribute_number_${i}_is_long`, type: 'String' })) } }),
        box('c', { name: 'Repo', kind: 'code', technology: 'Go struct', description: Array.from({ length: 30 }, (_, i) => `Field${i} int`).join('\n') }),
        box('d', { description: 'word '.repeat(200) }),
        box('s', { shape: 'stickyNote', description: 'note '.repeat(200) }),
        box('o', { uml: { metaclass: 'Constraint', specification: `context Order inv: ${'self.total > 0 and '.repeat(20)}` }, shape: 'stickyNote' }),
      ],
      [],
      { view: { groups: [{ id: 'g1', name: 'A group whose name is longer than its frame is wide, which takes some words to say', type: 'A type that is as long as that name, near enough, to be cut as well', members: ['n'] }] } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'cards without room for all they hold: rows, compartments, columns, a text, messages, what runs inside; some said on the last row, some where no row is',
    workspace: workspaceOf(
      [
        ...['some', 'none'].flatMap((id) => [
          box(`${id}Class`, {
            uml: { metaclass: 'Class', attributes: ['id', 'total', 'paidAt'].map((name) => ({ name, type: 'String' })), operations: [{ name: 'pay' }, { name: 'refund' }] },
            description: 'Kept for ten years.',
          }),
          box(`${id}Part`, { sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }, { name: 'length', type: 'Real' }] }, description: 'Built twice.' }),
          box(`${id}Table`, { shape: 'table', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'customer', type: 'uuid', key: 'foreign' }, { name: 'total' }], description: 'One row an order.' }),
          box(`${id}Talk`, { uml: { metaclass: 'Interaction', interaction: 'talk' } }),
        ]),
        box('host', { kind: 'deploymentNode' }),
        ...['The first of the services', 'The second of the services', 'The third of the services', 'The fourth of the services', 'The fifth', 'The sixth'].map((name, i) => box(`run${i}`, { name, kind: 'container', parent: 'host' })),
      ],
      [],
      {
        view: {
          sizes: {
            someClass: { width: 220, height: 62 }, someTable: { width: 220, height: 96 }, someTalk: { width: 220, height: 62 }, somePart: { width: 220, height: 74 },
            ...Object.fromEntries(['noneClass', 'nonePart', 'noneTable', 'noneTalk'].map((id) => [id, { width: 220, height: 40 }])),
            host: { width: 200, height: 140 },
          },
        },
        workspace: { interactions: { talk: { lifelines: [{ object: 'someClass' }, { object: 'someTable' }], fragments: ['find()', 'found', 'keep()'].map((text, i) => ({ id: `m${i}`, kind: 'sync', from: 'someClass', to: 'someTable', text })) } } },
      },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'names longer than a line of their card: over all the lines they take, broken where one of their words begins, a word too long cut off, but on a code element',
    workspace: workspaceOf(
      [
        ...['A name that goes on for far longer than the two lines there are on a card for it', 'Donaudampfschifffahrtsgesellschaft', 'Orders', 'CustomerRelationshipPlatformGateway', 'the-payment/settlement_service.of.everyone in the north'].flatMap((name, i) => [
          box(`box${i}`, { name, kind: 'container', technology: 'Go', description: 'Sells.' }),
          box(`code${i}`, { name, kind: 'code', technology: i % 2 === 0 ? 'Go struct' : 'Java interface', icons: ['go'] }),
          box(`class${i}`, { name, uml: { metaclass: 'Class', ...(i % 2 === 0 && { isAbstract: true }), attributes: [{ name: 'id' }] }, ...(i === 1 && { icons: ['go'] }) }),
          box(`table${i}`, { name, shape: 'table', columns: [{ name: 'id', type: 'int', key: 'primary' }], description: 'Kept.' }),
          box(`iconed${i}`, { name, icons: ['go', 'rust'] }),
        ]),
        box('codeClass', { name: 'Order', kind: 'code', technology: 'Java class', uml: { metaclass: 'Class', attributes: [{ name: 'id' }] }, description: 'id\n---\nsave()' }),
        box('codeAbstract', { name: 'APaymentOfAnOrderInTheShop', kind: 'code', technology: 'Java interface', uml: { metaclass: 'Class', stereotypes: ['entity'], operations: [{ name: 'pay', isAbstract: true }] }, icons: ['go'] }),
        box('codePart', { name: 'engine', kind: 'code', technology: 'Go struct', sysml: { metaclass: 'PartUsage', type: 'Engine' } }),
        box('digits', { name: 'PaymentsOfYear2026PlatformGateway' }),
        // As wide as the sign in the corner lets them be, and up to all their line has.
        ...['PAYMENT of my HOUSE', 'Payments of one house', 'Payments of a whole day'].flatMap((name, i) => [box(`near${i}`, { name, uml: { metaclass: 'Class', attributes: [{ name: 'id' }] } }), box(`nearTable${i}`, { name, shape: 'table', columns: i < 2 ? [{ name: 'id', type: 'int' }] : [] })]),
        box('codeTwo', { name: 'Shop', kind: 'code', technology: 'Go struct', icons: ['go', 'rust'] }),
      ],
      [],
    ),
    view: ROOT_VIEW_ID,
    icons: ['go', 'rust'],
  },
  {
    why: 'lines from a card to itself: a loop at its corner, also of a cylinder and with a constraint on it',
    workspace: workspaceOf(
      [box('shop', { name: 'Shop' }), box('store', { name: 'Store', shape: 'cylinder' }), box('rule', { name: '', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'at most 3', connection: 'again' } })],
      [{ id: 'again', from: 'shop', to: 'shop', label: 'Retries' }, { id: 'keeps', from: 'store', to: 'store' }, { id: 'reads', from: 'shop', to: 'store', label: 'Reads' }],
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'containers on an interconnection view: what stands in them shows through, unless they have a colour, and their name is at the top',
    workspace: workspaceOf(
      [
        box('car', { sysml: { metaclass: 'PartUsage', type: 'Car' } }),
        box('engine', { parent: 'car', sysml: { metaclass: 'PartUsage' } }),
        box('trailer', { name: 'A trailer with a name that runs on for longer than its card is wide', fill: 'blue' }),
        box('wheel', { parent: 'trailer', sysml: { metaclass: 'PartUsage' } }),
        box('plain', { kind: 'softwareSystem', name: 'A plain box with a name that runs on for longer than its card is wide', external: true }),
        box('part', { parent: 'plain' }),
      ],
      [],
      {
        view: {
          notation: 'sysmlInterconnection',
          positions: { car: at(0, 0), engine: at(30, 60), trailer: at(500, 0), wheel: at(530, 60), plain: at(1000, 0), part: at(1030, 60) },
          sizes: Object.fromEntries(['car', 'trailer', 'plain'].map((id) => [id, { width: 300, height: 220 }])),
        },
      },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'other containers whose name is longer than their card is wide: a class, a code element, a table and one with icons; and one whose name just fits',
    workspace: workspaceOf(
      [
        box('class', { name: 'A class with a name that runs on for longer than its card is wide', uml: { metaclass: 'Class' } }),
        box('code', { name: 'ACodeElementWithANameThatRunsOnForLongerThanItsCardIsWide', kind: 'code', technology: 'Go struct' }),
        box('table', { name: 'A table with a name that runs on for longer than its card is wide', shape: 'table' }),
        box('iconed', { name: 'A box with icons and a name that runs on for longer than its card is wide', icons: ['go', 'rust'] }),
        box('hardly', { name: 'Shop WITH ITS OWN WAREHOUSES' }),
        ...['class', 'code', 'table', 'iconed', 'hardly'].map((parent) => box(`${parent}Part`, { parent })),
      ],
      [],
      {
        view: {
          notation: 'sysmlInterconnection',
          positions: Object.fromEntries(['class', 'code', 'table', 'iconed', 'hardly'].flatMap((id, i) => [[id, at(i * 500, 0)], [`${id}Part`, at(i * 500 + 30, 60)]])),
          sizes: Object.fromEntries(['class', 'code', 'table', 'iconed', 'hardly'].map((id) => [id, { width: 300, height: 220 }])),
        },
      },
    ),
    view: ROOT_VIEW_ID,
    icons: ['go', 'rust'],
  },
  {
    why: 'tables: icons beside the name, no columns yet, a text under the columns and what it is at the bottom',
    workspace: workspaceOf(
      [
        box('orders', { kind: 'component', technology: 'PostgreSQL', shape: 'table', icons: ['postgresql', 'gone'], columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total' }], description: 'Every [order](https://o.example) ever made.' }),
        box('empty', { shape: 'table' }),
        box('said', { shape: 'table', description: 'Nothing in it yet.', kind: 'container' }),
        box('full', { shape: 'table', columns: Array.from({ length: 30 }, (_, i) => ({ name: `c${i}` })), description: 'more words '.repeat(60) }),
      ],
      [],
      { view: { sizes: { orders: { width: 240, height: 180 } } } },
    ),
    view: ROOT_VIEW_ID,
    icons: ['postgresql'],
  },
  {
    why: 'boxes in the outline of what they are, their keywords over their name, a node with how many there are of it',
    workspace: workspaceOf(
      [
        box('Server', { kind: 'deploymentNode', technology: 'Linux', instances: '4', description: 'In the cellar.' }),
        box('Runtime', { uml: { metaclass: 'ExecutionEnvironment' }, shape: 'cube', description: 'Runs them.' }),
        box('Orders', { uml: { metaclass: 'Package', stereotypes: ['domain', 'aStereotypeThatIsLongerThanItsFolderIsWide'] }, shape: 'folder' }),
        box('Stop', { sysml: { metaclass: 'SendActionUsage' }, shape: 'tag' }),
      ],
      [],
      { view: { sizes: Object.fromEntries(['Server', 'Runtime', 'Orders', 'Stop'].map((id) => [id, { width: 220, height: 140 }])) } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'icons nobody has a picture of, an icon node without one, and icons on a classifier and a code element',
    workspace: workspaceOf([
      box('Two', { icons: ['redis', 'gone'] }),
      box('Bare', { shape: 'icon' }),
      box('Lost', { shape: 'icon', icons: ['gone'] }),
      box('Found', { shape: 'icon', icons: ['redis'] }),
      box('Order', { uml: { metaclass: 'Class' }, icons: ['redis'] }),
      box('Repo', { kind: 'code', technology: 'Go struct', icons: ['go', 'gone'] }),
    ]),
    view: ROOT_VIEW_ID,
    icons: ['redis', 'go'],
  },
  {
    why: 'grounds and borders: what is not ours, on every look a card has, also with a colour; a pseudostate, a bar and a device of a network, plain, not ours and in a colour; a cloud with its icon; an object node and an interaction, with corners of their own',
    workspace: workspaceOf(
      [
        box('Bank', { kind: 'softwareSystem', external: true }),
        box('Ann', { kind: 'person', external: true }),
        box('Bob', { kind: 'person', fill: 'yellow' }),
        box('Repo', { kind: 'code', technology: 'Go struct', icons: ['go'] }),
        box('Order', { kind: 'softwareSystem', uml: { metaclass: 'Class' }, external: true }),
        box('Pump', { kind: 'softwareSystem', sysml: { metaclass: 'PartDefinition' }, external: true }),
        box('orders', { kind: 'softwareSystem', shape: 'table', external: true, columns: [{ name: 'id' }, { name: 'total' }] }),
        box('Store', { kind: 'softwareSystem', shape: 'cylinder', external: true }),
        box('Start', { shape: 'filledCircle' }),
        box('Fork', { kind: 'softwareSystem', shape: 'bar', external: true }),
        box('Join', { shape: 'bar', fill: 'green' }),
        box('Router', { shape: 'router' }),
        box('Logo', { shape: 'icon', icons: ['go'] }),
        box('Host', { kind: 'deploymentNode' }),
        box('Runs', { parent: 'Host', kind: 'container' }),
        box('Data', { kind: 'softwareSystem', uml: { metaclass: 'ObjectNode' }, external: true }),
        box('Pay', { uml: { metaclass: 'InteractionUse' } }),
      ],
      [],
      { view: { groups: [{ id: 'cloud', name: 'Cloud', members: ['Bank'], style: 'awsCloud' }] } },
    ),
    view: ROOT_VIEW_ID,
    icons: ['go', 'aws-group-aws-cloud'],
  },
  {
    why: 'notes of every size and colour, with their shadow',
    workspace: workspaceOf(
      [
        box('Wide', { shape: 'stickyNote' }),
        box('Small', { shape: 'stickyNote' }),
        box('Tall', { shape: 'stickyNote' }),
        box('Pink', { shape: 'stickyNote', fill: 'pink' }),
        box('rule', { name: '', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'at most 3' } }),
        box('Shop'),
        box('Store', { shape: 'cylinder' }),
      ],
      [],
      { view: { sizes: { Wide: { width: 260, height: 160 }, Small: { width: 80, height: 60 }, Tall: { width: 110, height: 240 } } } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'what was gathered from other workspaces says from where, on every look a card has',
    workspace: workspaceOf(
      [
        box('Card', { kind: 'container', description: 'Said under it.' }),
        box('Order', { uml: { metaclass: 'Class', attributes: [{ name: 'id' }] } }),
        box('Repo', { kind: 'code', technology: 'Go struct', description: 'ID string' }),
        box('orders', { shape: 'table', columns: [{ name: 'id' }] }),
        box('Note', { shape: 'stickyNote', description: 'Remember.' }),
      ].map((one) => ({ ...one, sources: ['Payments team', 'Core team'].map((workspaceName) => ({ workspace: workspaceName, workspaceName, id: 'x' })) })),
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'texts of a drawing on every look a card has, of one line and longer than their card',
    workspace: workspaceOf(
      ['One line', Array.from({ length: 12 }, (_, i) => `- line ${i} of [many](https://a.example)`).join('\n')].flatMap((description, i) =>
        [{}, { kind: 'code', technology: 'Go struct' }, { uml: { metaclass: 'Class' } }, { sysml: { metaclass: 'PartUsage' } }, { shape: 'table' }, { shape: 'cylinder', fill: 'yellow' }].map((look, at) => box(`t${i}${at}`, { kind: 'box', name: 'Requirements', description, drawnText: true, ...look })),
      ),
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'cards kept as drawn: a path, an ellipse, texts, an image, dashed and pale, larger and thinner than their card',
    workspace: workspaceOf(
      [
        box('sketch', {
          svg: {
            width: 100,
            height: 80,
            parts: [
              { type: 'path', d: 'M0 0L100 80', stroke: 'currentColor', strokeWidth: 2, dash: 'dashed' },
              { type: 'ellipse', cx: 50, cy: 40, rx: 30, ry: 20, stroke: '#ff0000', fill: 'none', dash: 'dotted', opacity: 0.5 },
              { type: 'text', x: 10, y: 10, text: 'two\n\nlines', size: 20, width: 80, align: 'center', colour: '#00f' },
              { type: 'text', x: 10, y: 50, text: 'right', size: 12, width: 80, align: 'right', opacity: 0.4 },
              { type: 'text', x: 0, y: 60, text: 'left', size: 9 },
              { type: 'image', x: 5, y: 5, width: 20, height: 20, href: PNG, opacity: 0.9 },
            ],
          },
        }),
        box('thin', { kind: 'container', svg: { width: 100, height: 0, parts: [{ type: 'path', d: 'M0 0H100', stroke: 'black' }] } }),
      ],
      [],
      { view: { sizes: { sketch: { width: 200, height: 120 } } } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'notes and ports lie over the other cards, each with its line and its pin; two notes stuck on one card',
    workspace: workspaceOf(
      [box('First', { shape: 'stickyNote' }), box('Second', { shape: 'stickyNote', fill: 'pink' }), box('port', { uml: { metaclass: 'Port' }, parent: 'Shop' }), box('Shop', { uml: { metaclass: 'Component', provided: ['IOrders'], required: ['IPay'] } }), box('Last', { fill: 'green', description: 'On paper.' })],
      [line('l', 'Shop', 'Last', { uml: { metaclass: 'Association', source: { multiplicity: '1', role: 'shop' }, target: { multiplicity: '0..*' } }, colour: 'red' })],
      { view: { attached: { First: 'Shop', Second: 'Shop', port: 'Shop' }, positions: { First: at(0, 0), Second: at(700, 0), port: at(310, 340), Shop: at(320, 300), Last: at(800, 300) } } },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'names beside a sign on a ground of their own: ports on each side of a component and of a part, one standing alone, a junction',
    workspace: workspaceOf(
      [
        box('Shop', { uml: { metaclass: 'Component' }, description: 'Its words go on under the names of its ports, line after line, as far as the card is wide' }),
        ...['right', 'left', 'top', 'bottom'].map((side) => box(side, { uml: { metaclass: 'Port', type: 'IOrders' }, parent: 'Shop' })),
        box('pump', { sysml: { metaclass: 'PartUsage', type: 'Pump' } }),
        ...['east', 'west', 'north', 'south'].map((side) => box(side, { sysml: { metaclass: 'PortUsage', type: 'Water', direction: 'in' }, parent: 'pump' })),
        box('alone', { uml: { metaclass: 'Port' } }),
        box('hub', { sysml: { metaclass: 'InterfaceUsage', type: 'Hub' } }),
      ],
      [],
      {
        view: {
          attached: { right: 'Shop', left: 'Shop', top: 'Shop', bottom: 'Shop', east: 'pump', west: 'pump', north: 'pump', south: 'pump' },
          positions: { Shop: at(100, 100), right: at(308, 160), left: at(88, 160), top: at(200, 88), bottom: at(200, 228), pump: at(600, 100), east: at(808, 160), west: at(588, 160), north: at(700, 88), south: at(700, 228), alone: at(100, 400), hub: at(600, 400) },
          sizes: { ...Object.fromEntries(['right', 'left', 'top', 'bottom', 'east', 'west', 'north', 'south', 'alone', 'hub'].map((id) => [id, { width: 24, height: 24 }])), Shop: { width: 220, height: 140 }, pump: { width: 220, height: 140 } },
        },
      },
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'a perspective: badges and faded cards, a group in a colour and one in a style, lines dashed, lifted and coloured; locked',
    workspace: workspaceOf(
      [box('Tagged', { tags: ['t1'] }), box('Untagged'), box('Third', { tags: ['t2'] })],
      [line('a', 'Tagged', 'Untagged', { colour: 'blue', line: 'dotted', label: 'Calls' }), line('b', 'Untagged', 'Third', { sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }] } })],
      {
        view: { groups: [{ id: 'g1', name: 'Red', members: ['Tagged'], colour: 'red', opacity: 60 }, { id: 'g2', name: 'Cloud', members: ['Untagged'], style: 'awsCloud' }] },
        workspace: { tags: [{ id: 'g1', name: 'Status', tags: [{ id: 't1', name: 'Done' }, { id: 't2', name: 'A tag with a name far too long for its badge' }] }] },
      },
    ),
    view: ROOT_VIEW_ID,
    perspective: 'g1',
    icons: ['aws-cloud'],
    locked: true,
  },
  {
    why: 'inside a system: its frame, the lines of its neighbours to the frame, and a deployment node with what runs in it',
    workspace: openView(
      play(
        [
          { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop' },
          { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' },
        ] as WorkspaceEvent[],
        emptyWorkspace(),
      ),
      ROOT_VIEW_ID,
    ),
    view: ROOT_VIEW_ID,
  },
  {
    why: 'a sequence diagram: fragments with a guard and a text, activations, a destroyed lifeline, calls with filled heads and the rest open',
    ...diagramOf(undefined, (view, shop, customer) => [
      { type: 'messageAdded', view, kind: 'sync', from: shop, to: customer, text: 'refund()' },
      { type: 'messageAdded', view, kind: 'reply', from: customer, to: shop, text: 'thanks' },
      { type: 'messageAdded', view, kind: 'async', from: shop, to: shop, text: 'log' },
      { type: 'fragmentAdded', view, operator: 'alt', operands: [{ guard: 'paid', messages: ['m1', 'm2'] }, { guard: 'else', messages: ['m3'] }] },
      { type: 'fragmentAdded', view, operator: 'ref', operands: [], text: 'Refund elsewhere' },
      { type: 'messageAdded', view, kind: 'destroy', from: shop, to: customer, text: 'gone' },
    ] as WorkspaceEvent[]),
  },
  {
    why: 'a timing diagram: a state line and values, the points where a state changes, constraints, the axis, a message at its time',
    ...diagramOf('umlTiming', (view, shop, customer) => [
      { type: 'stateChangeAdded', view, lifeline: shop, at: 0, state: 'Idle' },
      { type: 'stateChangeAdded', view, lifeline: shop, at: 3, state: 'Busy' },
      { type: 'stateChangeAdded', view, lifeline: customer, at: 1, state: 'Waiting' },
      { type: 'stateChangeAdded', view, lifeline: customer, at: 4, state: 'Served' },
      { type: 'timelineStyled', view, lifeline: customer, style: 'value' },
      { type: 'timeConstraintAdded', view, lifeline: shop, from: 0, to: 3, text: '{d < 4}' },
      { type: 'timeConstraintAdded', view, lifeline: customer, from: 1, text: '{t}' },
      { type: 'messageAdded', view, kind: 'sync', from: shop, to: customer, text: 'serve', at: 4 },
    ] as WorkspaceEvent[]),
  },
]

// Inside the system of its case: a part in the frame, and a line to the frame from outside.
{
  const inside = PICTURE_CASES.find((one) => one.why.startsWith('inside a system'))!
  const [shop, customer] = inside.workspace.model.objects.map((o) => o.id)
  const view = `inside-${shop}`
  const ws = play(
    [
      { type: 'connected', view: ROOT_VIEW_ID, from: customer!, to: shop!, label: 'Buys from' },
      { type: 'objectAdded', view, kind: 'container', name: 'Web' },
    ] as WorkspaceEvent[],
    inside.workspace,
  )
  inside.workspace = openView(ws, view)
  inside.view = view
}

type Seen = Pick<Box, 'x' | 'y'> & { right: number; bottom: number }
const EVERYWHERE: Seen = { x: -Infinity, y: -Infinity, right: Infinity, bottom: Infinity }

/** Every item of a piece with where on the plane it is seen, groups gone through: what a group cuts off, at its edge. */
export function* itemsIn(items: readonly DisplayItem[], origin = at(0, 0), scale = 1, seen = EVERYWHERE): Generator<{ item: DisplayItem; x: (x: number) => number; y: (y: number) => number }> {
  for (const item of items) {
    yield { item, x: (x) => Math.min(Math.max(origin.x + x * scale, seen.x), seen.right), y: (y) => Math.min(Math.max(origin.y + y * scale, seen.y), seen.bottom) }
    if (item.type !== 'group') continue
    const from = at(origin.x + (item.at?.x ?? 0) * scale, origin.y + (item.at?.y ?? 0) * scale)
    const its = scale * (item.scale ?? 1)
    const { clip } = item
    const left = clip && { x: from.x + clip.x * its, y: from.y + clip.y * its, right: from.x + (clip.x + clip.width) * its, bottom: from.y + (clip.y + clip.height) * its }
    yield* itemsIn(item.items, from, its, left ? { x: Math.max(seen.x, left.x), y: Math.max(seen.y, left.y), right: Math.min(seen.right, left.right), bottom: Math.min(seen.bottom, left.bottom) } : seen)
  }
}

/** The points a path runs through, the ends of its curves' handles left out: `d` read command by command. */
export function pathPoints(d: string): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = []
  let [x, y, startX, startY] = [0, 0, 0, 0]
  for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const numbers = [...rest!.matchAll(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g)].map(Number)
    const upper = command!.toUpperCase()
    const own = command === upper
    const size = { M: 2, L: 2, T: 2, H: 1, V: 1, S: 4, Q: 4, C: 6, A: 7, Z: 0 }[upper]!
    if (upper === 'Z') [x, y] = [startX, startY]
    for (let i = 0; size > 0 && i + size <= numbers.length; i += size) {
      const step = numbers.slice(i, i + size)
      if (upper === 'H') x = own ? step[0]! : x + step[0]!
      else if (upper === 'V') y = own ? step[0]! : y + step[0]!
      else [x, y] = own ? [step.at(-2)!, step.at(-1)!] : [x + step.at(-2)!, y + step.at(-1)!]
      if (upper === 'M' && i === 0) [startX, startY] = [x, y]
      points.push(at(x, y))
    }
  }
  return points
}

const within = (box: Box, x: number, y: number) => x >= box.x - 0.01 && x <= box.x + box.width + 0.01 && y >= box.y - 0.01 && y <= box.y + box.height + 0.01

/** What is wrong with a piece whatever it is of: a text without its width, a link out of its text, an item out of the piece's room. */
function faultsOf(piece: Piece): string[] {
  const faults: string[] = []
  const reach = (what: string, x: number, y: number) => {
    if (!within(piece.box, x, y)) faults.push(`${piece.id}: ${what} at ${x} ${y} is out of ${JSON.stringify(piece.box)}`)
  }
  for (const { item, x, y } of itemsIn(piece.items)) {
    if (item.type === 'text') {
      const { width, links = [], full } = item
      if (item.middle) faults.push(`${piece.id}: "${item.text}" stands by its middle, which every font has elsewhere`)
      if (width === undefined) faults.push(`${piece.id}: "${item.text}" has no width`)
      if (full === item.text) faults.push(`${piece.id}: "${item.text}" says it is cut and is not`)
      for (const link of links) if (link.from < 0 || link.from >= link.to || link.to > item.text.length || link.x < 0 || link.x + link.width > width! + 0.01 || link.href === '') faults.push(`${piece.id}: a link out of "${item.text}": ${JSON.stringify(link)}`)
      const left = item.anchor === 'end' ? item.x - width! : item.anchor === 'middle' ? item.x - width! / 2 : item.x
      reach(`"${item.text}"`, x(left), y(item.y))
      reach(`"${item.text}"`, x(left + width!), y(item.y))
    } else if (item.type === 'path') {
      const points = pathPoints(item.d).map((p) => at(x(p.x + (item.at?.x ?? 0)), y(p.y + (item.at?.y ?? 0))))
      for (const p of points) reach(`a path ${item.d}`, p.x, p.y)
      // An arrowhead is 5 long, 8 wide and 1 thick, in 0.8 of the line's strokes (svg.ts, `marker`).
      const head = 6 * 0.8 * (item.strokeWidth ?? 1)
      const end = item.end && points.at(-1)
      if (end) for (const [dx, dy] of [[-head, -head], [head, head]] as const) reach(`the head of ${item.d}`, end.x + dx, end.y + dy)
    } else if (item.type === 'rect' || item.type === 'image') {
      reach(item.type, x(item.x), y(item.y))
      reach(item.type, x(item.x + item.width), y(item.y + item.height))
    } else if (item.type === 'circle') {
      reach('a circle', x(item.cx - item.r), y(item.cy - item.r))
      reach('a circle', x(item.cx + item.r), y(item.cy + item.r))
    } else if (item.type === 'group' && item.full !== undefined && !item.clip) faults.push(`${piece.id}: a text says it is cut off and is not`)
  }
  if (piece.rect && (!within(piece.box, piece.rect.x, piece.rect.y) || !within(piece.box, piece.rect.x + piece.rect.width, piece.rect.y + piece.rect.height))) faults.push(`${piece.id}: its rectangle is out of its room`)
  return faults
}

/** What is wrong with a picture whatever its view is: two pieces of one id, an arrowhead nobody ends in or not said, and `faultsOf` each piece. */
export function pictureFaults(picture: Picture): string[] {
  const faults: string[] = []
  const ids = new Set<string>()
  const heads = new Set<string>()
  for (const piece of picture.pieces) {
    if (ids.has(piece.id)) faults.push(`two pieces ${piece.id}`)
    ids.add(piece.id)
    if (piece.items.length === 0) faults.push(`${piece.id} draws nothing`)
    faults.push(...faultsOf(piece))
    for (const { item } of itemsIn(piece.items)) if (item.type === 'path' && item.end) heads.add(JSON.stringify(item.end))
  }
  const said = picture.arrowheads.map((head: Arrowhead) => JSON.stringify(head))
  if (new Set(said).size !== said.length || said.length !== heads.size || said.some((head) => !heads.has(head))) faults.push(`arrowheads ${said.join(' ')} for ${[...heads].join(' ')}`)
  return faults
}
