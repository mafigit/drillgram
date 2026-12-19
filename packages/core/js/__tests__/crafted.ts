// Cases written by hand for what neither the corpus nor the random logs reach. Each is played
// like a case of the corpus: the reference (`applyEvent`) says what is right, the core must agree.
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'

export interface Crafted {
  why: string
  workspace: Workspace
  event: WorkspaceEvent
}

const box = (id: string, extra: object = {}) => ({
  id,
  kind: 'box' as const,
  name: id,
  ...extra,
})

/** A workspace made by the reference from the empty one, event by event. */
const played = (...events: object[]): Workspace =>
  events.reduce<Workspace>((made, event) => applyEvent(made, event as WorkspaceEvent), {
    model: { objects: [], connections: [] },
    views: [{ id: 'landscape', positions: {}, connections: [] }],
  } as Workspace)

const added = (view: string, kind: string, name: string, extra: object = {}) =>
  ({ type: 'objectAdded', view, kind, name, ...extra }) as WorkspaceEvent
const line = (view: string, from: string, to: string) =>
  ({ type: 'connected', view, from, to, label: 'Uses' }) as WorkspaceEvent

/** `workspacesGathered` onto the Overview, of sources written as [workspace, name, boxes, relationships]. */
const gathered = (...sources: [string, string, object[], object[]][]) =>
  ({
    type: 'workspacesGathered',
    view: 'landscape',
    sources: sources.map(([workspace, name, boxes, relationships]) => ({ workspace, name, boxes, relationships })),
  }) as WorkspaceEvent
const person = (id: string, name: string, extra: object = {}) => ({ id, kind: 'person', name, ...extra })
const system = (id: string, name: string, extra: object = {}) => ({ id, kind: 'softwareSystem', name, ...extra })

/** `diagramImported` of a diagram with these elements and relationships, and more of it. */
const imported = (view: string, elements: object[], relationships: object[] = [], more: object = {}) =>
  ({ type: 'diagramImported', view, diagram: { level: 'container', elements, relationships, ...more } }) as WorkspaceEvent
const el = (id: string, kind: string, name: string, extra: object = {}) => ({ id, kind, name, ...extra })

/** A sequence diagram "Order" beside the Overview of boxes A, B and C, its lifelines, with a message each way. */
const ordered = (...more: object[]): Workspace =>
  played(
    added('landscape', 'box', 'A'),
    added('landscape', 'box', 'B'),
    added('landscape', 'box', 'C'),
    { type: 'interactionAdded', view: 'landscape', name: 'Order', lifelines: ['A', 'B', 'C'] },
    { type: 'messageAdded', view: 'view-1', kind: 'sync', from: 'A', to: 'B', text: 'ask()' },
    { type: 'messageAdded', view: 'view-1', kind: 'reply', from: 'B', to: 'A', text: 'answer' },
    ...more,
  )

/** The same workspace with its interaction changed by hand, as no event makes it. */
const withInteraction = (ws: Workspace, change: (interaction: any) => void): Workspace => {
  const copy = structuredClone(ws) as any
  change(copy.interactions['interaction-1'])
  return copy
}

/** A port added on a view to a box (J109). */
const port = (view: string, object: string, name: string) => ({ type: 'portAdded', view, object, name }) as WorkspaceEvent
/** Box C with ports p1 and p2 on the frame of the view inside it, left off the Overview, and an added view inside it. */
const portsOnFrames = (): Workspace =>
  played(
    added('landscape', 'box', 'C'),
    port('inside-C', 'C', 'p1'),
    port('inside-C', 'C', 'p2'),
    { type: 'cardsLeftOff', view: 'landscape', objects: ['C'] },
    { type: 'viewAdded', view: 'inside-C', name: 'Runtime' },
  )

export const CRAFTED: Crafted[] = [
  {
    why: 'an added view of no SysML moved into a box: only SysML views move',
    workspace: played(added('landscape', 'softwareSystem', 'Shop'), added('landscape', 'box', 'Other'), { type: 'viewAdded', view: 'inside-Shop', name: 'Runtime' }),
    event: { type: 'viewMoved', view: 'view-1', into: 'Other' } as WorkspaceEvent,
  },
  {
    why: 'a meaning taken off an entry named as what every object has: the reference finds a function there, not nothing',
    workspace: played(),
    event: { type: 'keyMeaningSet', entry: 'toString', label: '' } as WorkspaceEvent,
  },
  {
    why: 'a meaning of the entry __proto__, which is no key of a plain object',
    workspace: played({ type: 'keyMeaningSet', entry: 'person', label: 'Person', meaning: 'A user' }),
    event: { type: 'keyMeaningSet', entry: '__proto__', label: 'x', meaning: 'Odd' } as WorkspaceEvent,
  },
  {
    why: 'a diagram imported inside a box whose boundary is that box: its members are its parts, the rest outside it',
    workspace: played(added('landscape', 'softwareSystem', 'Shop'), added('landscape', 'person', 'Buyer')),
    event: imported('inside-Shop', [el('api', 'container', 'API', { technology: 'Go' }), el('user', 'person', 'User')], [{ from: 'user', to: 'api', label: 'Uses' }, { from: 'api', to: 'B' }], {
      boundary: { id: 'B', kind: 'softwareSystem', name: 'Shop', members: ['api'] },
    }),
  },
  {
    why: 'a boundary of another kind than the opened box is a new box, with a view of its own showing its members',
    workspace: played(added('landscape', 'box', 'Shop')),
    event: imported('landscape', [el('api', 'container', 'API'), el('db', 'container', 'DB', { shape: 'cylinder' }), el('user', 'person', 'User')], [{ from: 'api', to: 'db' }, { from: 'user', to: 'B', label: 'Buys' }], {
      boundary: { id: 'B', kind: 'container', name: ' Inner Shop ', members: ['api', 'db'] },
    }),
  },
  {
    why: 'boxes inside others go on the views inside them, at the places given for them there',
    workspace: played(),
    event: {
      ...imported('landscape', [el('sys', 'softwareSystem', 'Sys'), el('web', 'container', 'Web', { inside: 'sys' }), el('cmp', 'component', 'Cmp', { inside: 'web' })], [{ from: 'web', to: 'cmp' }]),
      places: { sys: { x: 400, y: 200, width: 300, height: 150 } },
      inside: { web: { x: 1000, y: 40 }, cmp: { x: 40, y: 700 } },
    } as WorkspaceEvent,
  },
  {
    why: 'frames in frames of the file keep its ids g1 and g2, made innermost first, with their styles',
    workspace: played(),
    event: imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B'), el('c', 'box', 'C')], [], {
      frames: [
        { id: 'g2', name: 'Region', members: ['a'], style: 'awsRegion' },
        { id: 'g1', name: 'VPC', members: ['b'], parent: 'g2', colour: 'red' },
      ],
    }),
  },
  {
    why: 'frames of the file keep their ids only where the view has none of them',
    workspace: played(added('landscape', 'box', 'X'), added('landscape', 'box', 'Y'), { type: 'cardsGrouped', view: 'landscape', objects: ['X', 'Y'], name: 'Old' }),
    event: imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B')], [], { frames: [{ id: 'g1', name: 'New', members: ['a', 'b'] }] }),
  },
  {
    why: 'a sticky note stuck on a card lies over its top right corner, or where it is wanted; its yellow is no fill',
    workspace: played(),
    event: {
      ...imported('landscape', [
        el('a', 'box', 'A'),
        el('n', 'box', 'Remember', { shape: 'stickyNote', attachedTo: 'a', fill: 'yellow' }),
        el('b', 'box', 'B', { fill: 'red' }),
        el('m', 'box', 'Also', { shape: 'stickyNote', attachedTo: 'b' }),
      ]),
      places: { b: { x: 900, y: 40 }, m: { x: 0, y: 0 } },
    } as WorkspaceEvent,
  },
  {
    why: 'cards wanted on top of one another: the first where wanted, the others on free slots; as drawn, all where wanted',
    workspace: played(added('landscape', 'box', 'Here')),
    event: {
      ...imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B'), el('c', 'box', 'C')], [{ from: 'a', to: 'a', label: 'Itself' }]),
      places: { a: { x: 40, y: 40 }, b: { x: 600, y: 600 }, c: { x: 610, y: 610, width: 50, height: 50 } },
    } as WorkspaceEvent,
  },
  {
    why: 'a card wanted at the size of every card keeps none of its own; a note over a card of another size, and one on no card',
    workspace: played(),
    event: {
      ...imported('landscape', [
        el('a', 'box', 'A'),
        el('b', 'box', 'B'),
        el('n', 'box', 'On B', { shape: 'stickyNote', attachedTo: 'b' }),
        el('m', 'box', 'Loose', { shape: 'stickyNote' }),
        el('c', 'container', 'C', { icons: [] }),
      ]),
      places: { a: { x: 40, y: 40, width: 220, height: 120 }, b: { x: 600, y: 40, width: 400, height: 200 } },
    } as WorkspaceEvent,
  },
  {
    why: 'frames keep the file ids only when every frame of the file was made: one of no name is not',
    workspace: played(),
    event: imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B')], [], {
      frames: [
        { id: 'g3', name: 'VPC', members: ['a'] },
        { id: 'g4', name: ' ', members: ['b'] },
      ],
    }),
  },
  {
    why: 'as drawn, every card lies where the drawing has it, over others too',
    workspace: played(added('landscape', 'box', 'Here')),
    event: {
      ...imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B')]),
      places: { a: { x: 40, y: 40 }, b: { x: 60, y: 60, width: 400, height: 30 } },
      asDrawn: true,
    } as WorkspaceEvent,
  },
  {
    why: 'a table with its columns, icons it may carry, and new relationships numbered after the taken ones',
    workspace: played(added('landscape', 'box', 'P'), added('landscape', 'box', 'Q'), line('landscape', 'P', 'Q'), line('landscape', 'Q', 'P'), { type: 'connectionsRemoved', connections: ['c1'] }),
    event: imported('landscape', [el('t', 'container', 'Orders', { shape: 'table', columns: [{ name: 'id', type: 'int', key: 'primary' }, { name: 'total' }] }), el('f', 'component', 'Fn', { icons: ['aws-lambda'], external: true })], [
      { from: 't', to: 'f', technology: 'SQL', colour: 'red', line: 'dashed' },
      { from: 'f', to: 't' },
    ]),
  },
  {
    why: 'a diagram onto a flow brings its boxes, no connections and no frames',
    workspace: played(added('landscape', 'box', 'Shop'), { type: 'flowAdded', view: 'landscape', name: 'Checkout' }),
    event: imported('view-1', [el('a', 'box', 'A'), el('b', 'box', 'B')], [{ from: 'a', to: 'b' }], { frames: [{ id: 'g1', name: 'Zone', members: ['a', 'b'] }] }),
  },
  {
    why: 'an empty diagram changes the workspace as the reference sees it: a new one, the same in every part',
    workspace: played(added('landscape', 'box', 'Shop')),
    event: imported('landscape', []),
  },
  {
    why: 'what validateDiagram refuses changes nothing: a technology of a person, ids twice, members out of order, an end that is none',
    workspace: played(),
    event: {
      type: 'changesApplied',
      events: [
        imported('landscape', [el('p', 'person', 'P', { technology: 'Go' })]),
        imported('landscape', [el('a', 'box', 'A'), el('a', 'box', 'B')]),
        imported('landscape', [el('a', 'box', 'A'), el('b', 'box', 'B')], [], { boundary: { id: 'B', kind: 'container', name: 'X', members: ['b', 'a'] } }),
        imported('landscape', [el('a', 'box', 'A')], [{ from: 'a', to: 'nope' }]),
        imported('landscape', [el('a', 'box', 'A', { inside: 'b' }), el('b', 'box', 'B', { inside: 'a' })]),
        imported('landscape', [el('a', 'box', 'A', { attachedTo: 'b' }), el('b', 'box', 'B')]),
        imported('landscape', [el('a', 'box', 'A')], [{ from: 'a', to: 'nope' }], { boundary: { id: 'B', kind: 'container', name: 'X', members: ['a'] } }),
        imported('landscape', [el('a', 'container', 'A', { instances: '3' })]),
        imported('landscape', [el('a', 'container', 'A', { shape: 'cylinder', columns: [{ name: 'id' }] })]),
        imported('landscape', [el('a', 'box', 'A')], [], { frames: [{ id: 'g1', name: 'Zone', members: ['a'], parent: 'g9' }] }),
        imported('landscape', [el('a', 'container', 'A', { icons: ['Bad'] })]),
      ],
    } as WorkspaceEvent,
  },
  {
    why: 'a box two teams have, one as its own and one as external, is one box with two sources; the owner names it',
    workspace: played(),
    event: gathered(
      ['team-a', 'Team A', [system('fleet', ' fleet  registry ', { external: true, description: 'Mentioned' })], []],
      ['team-b', 'Team B', [system('reg', 'Fleet Registry', { description: ' Owns it ' }), person('ops', 'Ops')], [{ from: 'ops', to: 'reg', label: ' Runs ' }]],
    ),
  },
  {
    why: 'a box found on the Overview by its kind and its name, case and spaces aside; a part of a box is not',
    workspace: played(added('landscape', 'softwareSystem', 'Web  Shop'), added('inside-WebShop', 'softwareSystem', 'Billing'), added('landscape', 'person', 'Billing')),
    event: gathered(['team-a', 'Team A', [system('shop', ' web shop '), system('billing', 'BILLING')], [{ from: 'billing', to: 'shop' }]]),
  },
  {
    why: 'new boxes take ids of their names: digits first, no letters, and __proto__ are numbered or prefixed',
    workspace: played(added('landscape', 'box', 'Caf')),
    event: gathered(['team-a', 'Team A', [system('a', '1st'), system('b', '__proto__'), system('c', 'Café'), person('d', '€€')], []]),
  },
  {
    why: 'a new relationship takes the first free number after those there are',
    workspace: played(added('landscape', 'box', 'A'), added('landscape', 'box', 'B'), line('landscape', 'A', 'B'), line('landscape', 'B', 'A'), { type: 'connectionsRemoved', connections: ['c1'] }),
    event: gathered(['team-a', 'Team A', [person('x', 'X'), system('y', 'Y')], [{ from: 'x', to: 'y', technology: ' HTTPS ' }]]),
  },
  {
    why: 'a relationship found between the same two boxes by its label; one of another label is new',
    workspace: played(added('landscape', 'person', 'Customer'), added('landscape', 'softwareSystem', 'Shop'), line('landscape', 'Customer', 'Shop')),
    event: gathered(['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop')], [{ from: 'c', to: 's', label: ' uses ' }, { from: 's', to: 'c', label: 'Mails' }]]),
  },
  {
    why: 'a relationship of another label between the same two boxes is a new one beside it',
    workspace: played(added('landscape', 'person', 'Customer'), added('landscape', 'softwareSystem', 'Shop'), line('landscape', 'Customer', 'Shop')),
    event: gathered(['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop')], [{ from: 'c', to: 's', label: 'Pays' }]]),
  },
  {
    why: 'a relationship whose source says no label and no technology now loses them',
    workspace: played(gathered(['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop')], [{ from: 'c', to: 's', label: 'Uses', technology: 'HTTPS' }]])),
    event: gathered(['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop')], [{ from: 'c', to: 's', label: ' ' }]]),
  },
  {
    why: 'gathered again as it was: nothing changes',
    workspace: played(gathered(['team-a', 'Team A', [person('c', 'Customer', { external: true }), system('s', 'Shop')], [{ from: 'c', to: 's', label: 'Uses' }]])),
    event: gathered(['team-a', 'Team A', [person('c', 'Customer', { external: true }), system('s', 'Shop')], [{ from: 'c', to: 's', label: 'Uses' }]]),
  },
  {
    why: 'a box its source no longer has goes with its relationships, unless another source has it; a source renamed renames its links',
    workspace: played(
      gathered(
        ['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop'), system('p', 'Payments')], [{ from: 'c', to: 's' }, { from: 's', to: 'p' }]],
        ['team-b', 'Team B', [system('pay', 'Payments', { external: true })], []],
      ),
    ),
    event: gathered(['team-a', 'Team A renamed', [system('s', 'Shop')], []]),
  },
  {
    why: 'a box its source names by another id now is a new one: the box linked to the old id is no match by its name',
    workspace: played(gathered(['team-a', 'Team A', [system('p1', 'Shop')], []])),
    event: gathered(['team-a', 'Team A', [system('p2', 'Shop')], []]),
  },
  {
    why: 'a box one source lets go and another gathers in the same change stays',
    workspace: played(gathered(['team-a', 'Team A', [system('p', 'Payments')], []])),
    event: gathered(['team-a', 'Team A', [], []], ['team-b', 'Team B', [system('q', 'payments')], []]),
  },
  {
    why: 'the owner lets a box go: what only mentions it says its name and makes it external',
    workspace: played(
      gathered(['team-a', 'Team A', [system('p', 'Payments', { description: 'Pays' })], []], ['team-b', 'Team B', [system('pay', 'payments', { external: true })], []]),
    ),
    event: gathered(['team-a', 'Team A', [], []]),
  },
  {
    why: 'a gathered box stays where it is when its source gathers it again into a box: its links find it',
    workspace: played(
      gathered(['team-a', 'Team A', [system('s', 'Shop')], []]),
      added('landscape', 'softwareSystem', 'Outer'),
      { type: 'objectMovedInto', object: 'Shop', into: 'Outer' },
    ),
    event: gathered(['team-a', 'Team A', [system('s', 'Shop'), system('t', 'Shop')], [{ from: 's', to: 't' }]]),
  },
  {
    why: 'a note taken off the middle of its card is as far from free room above as below: the upper place wins',
    workspace: {
      model: {
        objects: [box('Card'), box('Note', { shape: 'stickyNote' })],
        connections: [],
      },
      views: [
        {
          id: 'landscape',
          positions: { Card: { x: 200, y: 200 }, Note: { x: 230, y: 180 } },
          connections: [],
          sizes: { Note: { width: 160, height: 160 } },
          attached: { Note: 'Card' },
        },
      ],
    } as Workspace,
    event: { type: 'noteDetached', view: 'landscape', note: 'Note' },
  },
  {
    why: 'Delete on an added view of a box takes a part off only that view while another view of the box shows it',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('inside-Shop', 'container', 'API'),
      { type: 'viewAdded', view: 'inside-Shop', name: 'Layer', copy: true },
    ),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['API'] },
  },
  {
    why: 'Delete on an added view of a box deletes a part no other view of the box shows',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('inside-Shop', 'container', 'API'),
      { type: 'viewAdded', view: 'inside-Shop', name: 'Layer', copy: false },
      added('view-1', 'container', 'Cache'),
    ),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['Cache'] },
  },
  {
    why: 'a container shown around a node, deployed there now, is no longer one the view put around it',
    workspace: played(
      added('landscape', 'deploymentNode', 'Laptop'),
      added('landscape', 'container', 'Web'),
      added('landscape', 'container', 'Api'),
      line('landscape', 'Web', 'Api'),
      { type: 'objectPlaced', view: 'inside-Laptop', object: 'Web' },
    ),
    event: { type: 'objectPlaced', view: 'inside-Laptop', object: 'Api' },
  },
  {
    why: 'inside a container its sibling comes next to the frame, a person beyond the boundary of the system around',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('landscape', 'person', 'Buyer'),
      added('inside-Shop', 'container', 'API'),
      added('inside-Shop', 'container', 'Worker'),
      line('inside-Shop', 'Worker', 'API'),
      { type: 'objectPlaced', view: 'inside-Shop', object: 'Buyer' },
      line('inside-Shop', 'Buyer', 'API'),
    ),
    event: added('inside-API', 'component', 'Handler'),
  },
  {
    why: 'the view inside code of a component draws the component around it, as C4 does',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('inside-Shop', 'container', 'API'),
      added('inside-Shop', 'container', 'Store'),
      added('inside-API', 'component', 'Handler'),
      added('inside-Handler', 'code', 'Parser'),
      { type: 'objectPlaced', view: 'inside-Handler', object: 'Store' },
      line('inside-Handler', 'Parser', 'Store'),
    ),
    event: added('inside-Parser', 'box', 'Step'),
  },
  {
    why: 'opening a box inside boxes never opened makes their views too, the outermost first',
    workspace: {
      model: {
        objects: [box('Z'), box('Y', { parent: 'Z' }), box('X', { parent: 'Y' })],
        connections: [],
      },
      views: [{ id: 'landscape', positions: { Z: { x: 40, y: 40 } }, connections: [] }],
    } as Workspace,
    event: added('inside-X', 'box', 'a'),
  },
  {
    why: 'a sticky note over the frame of an opened box that is a note no more goes out of the frame, though the view is as it was',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('inside-Shop', 'container', 'API'),
      added('landscape', 'box', 'Note', { details: { shape: 'stickyNote' } }),
      { type: 'objectPlaced', view: 'inside-Shop', object: 'Note', at: { x: 280, y: 40 } },
    ),
    event: { type: 'objectEdited', object: 'Note', name: 'Note', details: { shape: '' } },
  },
  {
    why: 'a card moved out of the box a view is inside stays on its other view as a neighbour, but leaves the frame it was in',
    workspace: played(
      added('landscape', 'softwareSystem', 'Shop'),
      added('inside-Shop', 'container', 'API'),
      added('inside-Shop', 'container', 'Worker'),
      line('inside-Shop', 'Worker', 'API'),
      { type: 'cardsGrouped', view: 'inside-Shop', objects: ['API', 'Worker'], name: 'Cluster' },
      { type: 'viewAdded', view: 'inside-Shop', name: 'Copy', copy: true },
    ),
    event: { type: 'objectMovedInto', object: 'API' } as WorkspaceEvent,
  },
  {
    why: 'a container deployed on a node that is made a plain box is deployed there no more',
    workspace: played(
      added('landscape', 'deploymentNode', 'Laptop'),
      added('landscape', 'container', 'Web'),
      added('landscape', 'container', 'Api'),
      line('landscape', 'Web', 'Api'),
      { type: 'objectPlaced', view: 'inside-Laptop', object: 'Web' },
      { type: 'objectPlaced', view: 'inside-Laptop', object: 'Api' },
    ),
    event: { type: 'objectKindChanged', object: 'Web', kind: 'box' } as WorkspaceEvent,
  },
  {
    why: 'an external system made a container, a table made a cylinder, a node made infrastructure: what the new kind cannot carry goes',
    workspace: played(
      added('landscape', 'softwareSystem', 'Bank', { details: { external: true } }),
      added('landscape', 'container', 'Orders', { details: { shape: 'table', columns: [{ name: 'id' }] } }),
      added('landscape', 'deploymentNode', 'Server', { details: { instances: '3' } }),
    ),
    event: {
      type: 'changesApplied',
      events: [
        { type: 'objectKindChanged', object: 'Bank', kind: 'container' },
        { type: 'objectKindChanged', object: 'Orders', kind: 'container', shape: 'cylinder' },
        { type: 'objectKindChanged', object: 'Server', kind: 'infrastructureNode' },
      ],
    } as WorkspaceEvent,
  },
  {
    why: 'a box that keeps its kind takes another icon, or another technology',
    workspace: played(added('landscape', 'container', 'Store', { details: { technology: 'Go', shape: 'icon', icons: ['postgresql'] } })),
    event: {
      type: 'changesApplied',
      events: [
        { type: 'objectKindChanged', object: 'Store', kind: 'container', shape: 'icon', icon: 'aws-lambda' },
        { type: 'objectKindChanged', object: 'Store', kind: 'container', shape: 'icon', technology: 'Rust' },
      ],
    } as WorkspaceEvent,
  },
  // The examples of the catalogue (J90), each built step by step in the core as in the model.
  ...['bookshop', 'aws-three-tier', 'aws-serverless', 'aws-data-lake', 'gcp-cloud-run', 'gcp-gke', 'gcp-analytics'].flatMap((example) =>
    [1, 2].map((edition) => ({
      why: `the example ${example} in its edition ${edition}, loaded into an empty workspace`,
      workspace: played(),
      event: { type: 'exampleLoaded', example, edition } as WorkspaceEvent,
    })),
  ),
  {
    why: 'an example added beside the cards of a view, its frames renamed where the view has their names and its views numbered on',
    workspace: played(
      added('landscape', 'box', 'Shop'),
      added('landscape', 'box', 'Bank'),
      { type: 'cardsGrouped', view: 'landscape', objects: ['Shop'], name: 'AWS Cloud' },
      { type: 'viewAdded', view: 'landscape', name: 'Page request', copy: false },
      { type: 'flowAdded', view: 'landscape', name: 'Checkout' },
    ),
    event: { type: 'exampleAdded', view: 'landscape', example: 'aws-three-tier' } as WorkspaceEvent,
  },
  {
    why: 'an example added inside a box: its boxes become parts of it, the views of its Overview views of the box',
    workspace: played(added('landscape', 'softwareSystem', 'Shop'), added('inside-Shop', 'container', 'API')),
    event: { type: 'exampleAdded', view: 'inside-Shop', example: 'bookshop' } as WorkspaceEvent,
  },
  {
    why: 'an example whose ids the workspace has already: they take numbers',
    workspace: played(added('landscape', 'person', 'Customer'), added('landscape', 'softwareSystem', 'Web Shop'), line('landscape', 'Customer', 'Web_Shop')),
    event: { type: 'exampleAdded', view: 'landscape', example: 'bookshop', edition: 1 } as WorkspaceEvent,
  },
  {
    why: 'no example comes onto a flow',
    workspace: played(added('landscape', 'box', 'Shop'), { type: 'flowAdded', view: 'landscape', name: 'Checkout' }),
    event: { type: 'exampleAdded', view: 'view-1', example: 'gcp-gke' } as WorkspaceEvent,
  },
  {
    why: 'a workspace brought whole keeps its views as they were saved: no frame of an opened box moves a card out',
    workspace: played(),
    event: { type: 'workspaceBrought', workspace: played({ type: 'exampleLoaded', example: 'bookshop', edition: 1 }) } as WorkspaceEvent,
  },
  {
    why: 'a checkpoint whose added view of a node says it deploys: only the first view of a node deploys',
    workspace: played(),
    event: {
      type: 'checkpointLoaded',
      workspace: (() => {
        const w = played(
          added('landscape', 'deploymentNode', 'Laptop'),
          added('landscape', 'container', 'Web'),
          { type: 'objectPlaced', view: 'inside-Laptop', object: 'Web' },
          { type: 'viewAdded', view: 'inside-Laptop', name: 'Copy', copy: true },
        )
        return { ...w, views: w.views.map((v) => (v.name === 'Copy' ? { ...v, deployed: ['Web'] } : v)) }
      })(),
    } as WorkspaceEvent,
  },
  {
    why: 'an example loaded where there is no box keeps the interactions: the example knows none of them',
    workspace: played({ type: 'interactionAdded', view: 'landscape', name: 'Order' }),
    event: { type: 'exampleLoaded', example: 'bookshop', edition: 1 } as WorkspaceEvent,
  },
  {
    why: 'a workspace brought where there is no box keeps the interactions, which it has none of',
    workspace: played({ type: 'interactionAdded', view: 'landscape', name: 'Order' }),
    event: { type: 'workspaceBrought', workspace: played(added('landscape', 'box', 'Shop')) } as WorkspaceEvent,
  },
  {
    why: 'a box deleted takes its lifeline along from an interaction no view shows: every view of none has its card',
    workspace: ordered({ type: 'viewRemoved', view: 'view-1' }),
    event: { type: 'objectsRemoved', objects: ['A'] } as WorkspaceEvent,
  },
  {
    why: 'a lifeline that goes leaves the fragments that covered it covering the others, or what their messages say',
    workspace: ordered(
      { type: 'messageAdded', view: 'view-1', kind: 'async', from: 'B', to: 'C', text: 'note' },
      { type: 'fragmentAdded', view: 'view-1', operator: 'opt', operands: [{ guard: 'ok', messages: ['m2'] }], covers: ['A', 'B'] },
      { type: 'fragmentAdded', view: 'view-1', operator: 'loop', operands: [{ messages: ['m3'] }], covers: ['A'] },
    ),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['A'] } as WorkspaceEvent,
  },
  {
    why: 'the state changes left of a lifeline that goes are put in the order of their times, alike times as they were',
    workspace: withInteraction(ordered(), (interaction) => {
      interaction.stateChanges = [
        { id: 's1', lifeline: 'B', at: 5, state: 'Late' },
        { id: 's2', lifeline: 'C', at: 1, state: 'Gone' },
        { id: 's3', lifeline: 'B', at: 2, state: 'Early' },
        { id: 's4', lifeline: 'A', at: 2, state: 'Tied' },
      ]
      interaction.timeConstraints = [{ id: 'c1', lifeline: 'C', from: 1, text: '{1}' }]
    }),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['C'] } as WorkspaceEvent,
  },
  {
    why: 'a card taken off a drawing of an interaction because it is no lifeline any more lets go of the note stuck on it',
    workspace: played(
      added('landscape', 'box', 'A'),
      added('landscape', 'box', 'B'),
      { type: 'interactionAdded', view: 'landscape', name: 'Order', lifelines: ['A', 'B'] },
      { type: 'viewAdded', view: 'landscape', name: 'Talk', interaction: 'interaction-1', notation: 'umlCommunication' },
      added('view-2', 'box', 'Mind B', { details: { shape: 'stickyNote' } }),
      { type: 'noteAttached', view: 'view-2', note: 'MindB', object: 'B' },
    ),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['B'] } as WorkspaceEvent,
  },
  {
    why: 'a message on a gate keeps its gate when it is changed (#45)',
    workspace: withInteraction(ordered(), (interaction) => {
      interaction.fragments[0].gate = { end: 'to', name: 'g' }
    }),
    event: { type: 'messageEdited', view: 'view-1', message: 'm1', text: 'ask again()' } as WorkspaceEvent,
  },
  {
    why: 'a message changed to say what it said, its keys in another order, is changed: the model compares JSON text',
    workspace: withInteraction(ordered(), (interaction) => {
      const { id, kind, from, to, text } = interaction.fragments[0]
      interaction.fragments[0] = { text, id, kind, from, to }
    }),
    event: { type: 'messageEdited', view: 'view-1', message: 'm1', text: 'ask()' } as WorkspaceEvent,
  },
  {
    why: 'a guard said again moves to the end of its operand, so the fragment is changed',
    workspace: ordered({ type: 'fragmentAdded', view: 'view-1', operator: 'opt', operands: [{ guard: 'ok', messages: ['m1'] }] }),
    event: { type: 'fragmentEdited', view: 'view-1', fragment: 'f1', guards: ['ok'] } as WorkspaceEvent,
  },
  {
    why: 'a ref deleted leaves the messages on its gates on none (#45)',
    workspace: withInteraction(
      ordered({ type: 'fragmentAdded', view: 'view-1', operator: 'ref', operands: [], text: 'Pay' }),
      (interaction) => {
        interaction.fragments[0].gate = { end: 'to', name: 'g', ref: 'f1' }
      },
    ),
    event: { type: 'fragmentRemoved', view: 'view-1', fragment: 'f1' } as WorkspaceEvent,
  },
  {
    why: 'a time constraint opened by a brace and not closed is put in braces of its own',
    workspace: ordered(),
    event: { type: 'timeConstraintAdded', view: 'view-1', lifeline: 'A', from: 1, text: '{soon' } as WorkspaceEvent,
  },
  {
    why: 'a message put in an operand past the last of its fragment is refused',
    workspace: ordered({ type: 'fragmentAdded', view: 'view-1', operator: 'opt', operands: [{ guard: 'ok', messages: ['m1'] }] }),
    event: { type: 'messageAdded', view: 'view-1', kind: 'sync', from: 'A', to: 'B', text: 'more()', fragment: 'f1', operand: 1 } as WorkspaceEvent,
  },
  {
    why: 'a port moved as far beyond its box sideways as downwards goes to the side (J109)',
    workspace: played(added('landscape', 'box', 'A'), port('landscape', 'A', 'p')),
    event: { type: 'objectsMoved', view: 'landscape', moves: [{ object: 'p', to: { x: 258, y: 158 } }] } as WorkspaceEvent,
  },
  {
    why: 'two ports that come onto the frame of a new view at once take a step each (J109)',
    workspace: played(added('landscape', 'box', 'C'), port('inside-C', 'C', 'p1'), port('inside-C', 'C', 'p2'), { type: 'cardsLeftOff', view: 'landscape', objects: ['C'] }),
    event: { type: 'viewAdded', view: 'inside-C', name: 'Runtime' } as WorkspaceEvent,
  },
  {
    why: 'a port on the frame of an added view is not left off: it stands on its box wherever the box is (J109)',
    workspace: portsOnFrames(),
    event: { type: 'cardsLeftOff', view: 'view-1', objects: ['p1'] } as WorkspaceEvent,
  },
  {
    why: 'a port taken off the frame of an added view is deleted (J109)',
    workspace: portsOnFrames(),
    event: { type: 'cardsRemoved', view: 'view-1', objects: ['p1'] } as WorkspaceEvent,
  },
  {
    why: 'the view inside a box opened the first time has its ports, and the lines from them to its neighbours (J109)',
    workspace: played(added('landscape', 'box', 'C'), added('landscape', 'box', 'E'), port('landscape', 'C', 'p'), line('landscape', 'p', 'E')),
    event: added('inside-C', 'box', 'D'),
  },
  {
    why: 'the boundary of the box around stands around the frame, not around the ports on it (J96, J109)',
    workspace: played(
      added('landscape', 'softwareSystem', 'B'),
      added('landscape', 'box', 'E'),
      added('inside-B', 'container', 'C'),
      port('inside-B', 'C', 'p'),
      added('inside-C', 'box', 'D'),
    ),
    event: { type: 'objectPlaced', view: 'inside-C', object: 'E', at: { x: 40, y: 40 } } as WorkspaceEvent,
  },
  {
    why: 'the view inside a UML state is drawn as a state machine (J105)',
    workspace: played(added('landscape', 'box', 'S', { details: { uml: { metaclass: 'State' } } })),
    event: added('inside-S', 'box', 'Inner'),
  },
  {
    why: 'a UML artifact put in a deployment node is deployed there (J110)',
    workspace: played(added('landscape', 'deploymentNode', 'N'), added('landscape', 'box', 'Jar', { details: { uml: { metaclass: 'Artifact' } } })),
    event: { type: 'objectPlaced', view: 'inside-N', object: 'Jar' } as WorkspaceEvent,
  },
  {
    why: 'an example added beside a box with a port: a port stuck on its box is a workspace (J109)',
    workspace: played(added('landscape', 'box', 'A'), port('landscape', 'A', 'p')),
    event: { type: 'exampleAdded', view: 'landscape', example: 'bookshop' } as WorkspaceEvent,
  },
  {
    why: 'a tag said twice when a stereotype is defined again: the last said wins (J111)',
    workspace: played({ type: 'stereotypeDefined', profile: 'Shop', stereotype: 'Entity', extends: ['Class'], tags: [{ name: 't' }] }),
    event: { type: 'stereotypeDefined', profile: 'Shop', stereotype: 'Entity', extends: ['Class'], tags: [{ name: 't', type: 'A' }, { name: 't', type: 'B' }] } as WorkspaceEvent,
  },
  {
    why: 'an interaction opened from a node goes beside a view of it there is, inside its box (J116)',
    workspace: played(
      added('landscape', 'box', 'B'),
      added('inside-B', 'box', 'A1'),
      added('inside-B', 'box', 'A2'),
      { type: 'interactionAdded', view: 'inside-B', name: 'Order', lifelines: ['A1', 'A2'] },
      { type: 'viewNotationSet', view: 'view-1', notation: 'umlCommunication' },
      added('landscape', 'box', 'N', { details: { uml: { metaclass: 'InteractionUse', interaction: 'interaction-1' } } }),
    ),
    event: { type: 'interactionOpened', view: 'landscape', name: 'Seq', object: 'N' } as WorkspaceEvent,
  },
  {
    why: 'a constraint names the connection it constrains by an id with a dot in it (#42)',
    workspace: played(),
    event: added('landscape', 'box', 'K', { details: { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'x > 0', connection: 'a.b' } } }),
  },
  {
    why: 'a box that stands in no other is not made a port: a port stands on a box (J109)',
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'objectKindChanged', object: 'A', kind: 'box', uml: 'Port' } as WorkspaceEvent,
  },
  {
    why: 'a star in a block comment does not end it: the clause in the comment names nothing (#42)',
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'constraintAdded', view: 'landscape', object: 'A', specification: '/* a * inv hidden: x */ inv shown: y' } as WorkspaceEvent,
  },
  {
    why: "a constraint named by OCL's quoted name, `_'…'`, which is no string (#42)",
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'constraintAdded', view: 'landscape', object: 'A', specification: "inv _'my name': x > 0" } as WorkspaceEvent,
  },
  {
    why: 'a definition names a constraint by what it defines (#42)',
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'constraintAdded', view: 'landscape', object: 'A', specification: 'def: total : Integer = 3' } as WorkspaceEvent,
  },
  {
    why: 'a clause right after a quote is none: the constraint is named by its text (#42)',
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'constraintAdded', view: 'landscape', object: 'A', specification: "'inv hidden: x" } as WorkspaceEvent,
  },
  {
    why: 'a constraint named by its long text takes its first 80 characters (#42)',
    workspace: played(added('landscape', 'box', 'A')),
    event: { type: 'constraintAdded', view: 'landscape', object: 'A', specification: 'x'.repeat(90) } as WorkspaceEvent,
  },
]
