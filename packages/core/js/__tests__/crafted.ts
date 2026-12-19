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

export const CRAFTED: Crafted[] = [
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
]
