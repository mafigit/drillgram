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

export const CRAFTED: Crafted[] = [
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
    workspace: played(added('landscape', 'softwareSystem', 'Web  Shop'), added('inside-Web__Shop', 'softwareSystem', 'Billing'), added('landscape', 'person', 'Billing')),
    event: gathered(['team-a', 'Team A', [system('shop', ' web shop '), system('billing', 'BILLING')], [{ from: 'billing', to: 'shop' }]]),
  },
  {
    why: 'new boxes take ids of their names: digits first, no letters, and __proto__ are numbered or prefixed',
    workspace: played(added('landscape', 'box', 'Caf')),
    event: gathered(['team-a', 'Team A', [system('a', '1st'), system('b', '__proto__'), system('c', 'Café'), person('d', '€€')], []]),
  },
  {
    why: 'a new relationship takes the first free number after those there are',
    workspace: played(added('landscape', 'box', 'A'), added('landscape', 'box', 'B'), line('landscape', 'A', 'B'), line('landscape', 'B', 'A'), { type: 'connectionRemoved', connection: 'c1' }),
    event: gathered(['team-a', 'Team A', [person('x', 'X'), system('y', 'Y')], [{ from: 'x', to: 'y', technology: ' HTTPS ' }]]),
  },
  {
    why: 'a relationship found between the same two boxes by its label; one of another label is new',
    workspace: played(added('landscape', 'person', 'Customer'), added('landscape', 'softwareSystem', 'Shop'), line('landscape', 'Customer', 'Shop')),
    event: gathered(['team-a', 'Team A', [person('c', 'Customer'), system('s', 'Shop')], [{ from: 'c', to: 's', label: ' uses ' }, { from: 's', to: 'c', label: 'Mails' }]]),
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
]
