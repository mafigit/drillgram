// Cases written by hand for what neither the corpus nor the random logs reach. Each is played
// like a case of the corpus: the reference (`applyEvent`) says what is right, the core must agree.
import { applyEvent } from '@drillgram/model'
import type { View, Workspace, WorkspaceEvent } from '@drillgram/model'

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

/** A port of UML on a box. */
const stuckPort = (id: string, on: string, extra: object = {}) => el(id, 'box', id.toUpperCase(), { attachedTo: on, uml: { metaclass: 'Port' }, ...extra })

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

/** The id of the box of its own with this name (not a copy a part has from its definition). */
const idOf = (ws: Workspace, name: string): string => ws.model.objects.find((o) => o.name === name && o.sysml?.inherited === undefined)!.id

/** A box with SysML data added on a view. */
const sysmlBox = (view: string, name: string, sysml: object) => added(view, 'box', name, { details: { sysml } })

/**
 * SysML parts (J152): a def Engine with a port, a part typed by another def and a junction, lines
 * between them; a def Car with a part `engine` typed by nothing yet, and one of its own named as
 * the engine's port.
 */
const engines = (...more: ((ws: Workspace) => object[])[]): Workspace => {
  let ws = played(sysmlBox('landscape', 'Cylinder', { metaclass: 'PartDefinition' }))
  ws = applyEvent(ws, sysmlBox(`inside-${idOf(ws, 'Cylinder')}`, 'spark', { metaclass: 'PortUsage' }))
  ws = applyEvent(ws, sysmlBox('landscape', 'Engine', { metaclass: 'PartDefinition', shortName: 'E' }))
  const engine = idOf(ws, 'Engine')
  ws = [
    sysmlBox(`inside-${engine}`, 'intake', { metaclass: 'PortUsage', type: 'Fuel', shortName: 'in1' }),
    sysmlBox(`inside-${engine}`, 'piston one', { metaclass: 'PartUsage', type: 'Cylinder' }),
    sysmlBox(`inside-${engine}`, 'bus', { metaclass: 'ConnectionUsage' }),
    sysmlBox('landscape', 'Car', { metaclass: 'PartDefinition' }),
  ].reduce<Workspace>((made, event) => applyEvent(made, event), ws)
  const [intake, piston, car] = ['intake', 'piston one', 'Car'].map((name) => idOf(ws, name))
  ws = [
    { type: 'connected', view: `inside-${engine}`, from: intake, to: piston, sysml: { metaclass: 'ConnectionUsage', targetChain: "'piston one'.spark" } },
    sysmlBox(`inside-${car}`, 'engine', { metaclass: 'PartUsage' }),
    sysmlBox(`inside-${car}`, 'tank', { metaclass: 'PartUsage' }),
  ].reduce<Workspace>((made, event) => applyEvent(made, event as WorkspaceEvent), ws)
  for (const step of more) ws = step(ws).reduce<Workspace>((made, event) => applyEvent(made, event as WorkspaceEvent), ws)
  return ws
}
/** The part `engine` typed by a name. */
const typed = (type: string) => (ws: Workspace) => [{ type: 'objectEdited', object: idOf(ws, 'engine'), name: 'engine', details: { sysml: { metaclass: 'PartUsage', type } } }]

/** Defs D1 to D10, each with a part `p` typed by the next: copies of copies, as deep as they go. */
const deepDefs = (): Workspace => {
  let ws = played()
  for (let n = 1; n <= 10; n++) ws = applyEvent(ws, sysmlBox('landscape', `D${n}`, { metaclass: 'PartDefinition' }))
  for (let n = 1; n <= 10; n++) ws = applyEvent(ws, sysmlBox(`inside-D${n}`, 'p', { metaclass: 'PartUsage', ...(n < 10 && { type: `D${n + 1}` }) }))
  return ws
}

/** Parts x in x in x under a def X, a port y in the second and the third. */
const xxx = (ws: Workspace): Workspace =>
  [
    sysmlBox('landscape', 'X', { metaclass: 'PartDefinition' }),
    sysmlBox('inside-X', 'x', { metaclass: 'PartUsage' }),
    sysmlBox('inside-x', 'x', { metaclass: 'PartUsage' }),
    sysmlBox('inside-x', 'y', { metaclass: 'PortUsage' }),
    sysmlBox('inside-x2', 'x', { metaclass: 'PartUsage' }),
    sysmlBox('inside-x2', 'y', { metaclass: 'PortUsage' }),
    sysmlBox('inside-x3', 'y', { metaclass: 'PortUsage' }),
  ].reduce<Workspace>((made, event) => applyEvent(made, event), ws)

/** The engine's copies placed on the view inside it, the line between them taken off that view. */
const placedWithoutLine = (): Workspace => {
  const ws = engines(typed('Engine'), (w) => [
    { type: 'objectPlaced', view: `inside-${idOf(w, 'engine')}`, object: `${idOf(w, 'engine')}__${idOf(w, 'intake')}` },
    { type: 'objectPlaced', view: `inside-${idOf(w, 'engine')}`, object: `${idOf(w, 'engine')}__${idOf(w, 'piston one')}` },
  ])
  return { ...ws, views: ws.views.map((v) => ({ ...v, connections: v.connections.filter((c) => !c.includes('__')) })) }
}

/** Port usages on four sides of a part B in a def A, with long names, one of them UML's port too when `uml`. */
const namedPorts = (uml: boolean): Workspace =>
  played(
    sysmlBox('landscape', 'A', { metaclass: 'PartDefinition' }),
    sysmlBox('inside-A', 'B', { metaclass: 'PartUsage' }),
    ...['right of it', 'below it', 'left of it', 'above it'].map((side) =>
      added('inside-B', 'box', `a long name of the port ${side}`, { details: { sysml: { metaclass: 'PortUsage' }, ...(uml && side === 'right of it' && { uml: { metaclass: 'Port' } }) } }),
    ),
  )

/** The engine's copies on a flow inside it, with a junction's line between two of them. */
const onFlow = (): Workspace => {
  let ws = engines((w) => [{ type: 'connected', view: `inside-${idOf(w, 'Engine')}`, from: idOf(w, 'bus'), to: idOf(w, 'piston one'), sysml: { metaclass: 'EndFeatureMembership' } }], typed('Engine'))
  ws = applyEvent(ws, { type: 'flowAdded', view: `inside-${idOf(ws, 'engine')}`, name: 'Flow' } as WorkspaceEvent)
  return applyEvent(ws, { type: 'objectPlaced', view: ws.views.at(-1)!.id, object: `${idOf(ws, 'engine')}__${idOf(ws, 'bus')}` } as WorkspaceEvent)
}


/** The Car's view drawn as an interconnection view (SysML 4/10). */
const asInterconnection = (view: string) => () => [{ type: 'viewNotationSet', view, notation: 'sysmlInterconnection' }]
/** Where a card stands on a view. */
const placeOf = (ws: Workspace, view: string, id: string) => ws.views.find((v) => v.id === view)!.positions[id]!
/** A move of one card on a view, by some steps from where it stands. */
const nudged = (ws: Workspace, view: string, id: string, dx: number, dy: number) =>
  ({ type: 'objectsMoved', view, moves: [{ object: id, to: { x: placeOf(ws, view, id).x + dx, y: placeOf(ws, view, id).y + dy } }] }) as WorkspaceEvent
/** The engine typed, a second part of the def's, the copies placed on the view inside the engine, the Car drawn as an interconnection view. */
const anchored = (): Workspace =>
  engines(
    (ws) => [sysmlBox(`inside-${idOf(ws, 'Engine')}`, 'crank', { metaclass: 'PartUsage' })],
    typed('Engine'),
    (ws) => ['piston one', 'crank'].map((name) => ({ type: 'objectPlaced', view: `inside-${idOf(ws, 'engine')}`, object: `${idOf(ws, 'engine')}__${idOf(ws, name)}` })),
    (ws) => [{ type: 'objectsMoved', view: `inside-${idOf(ws, 'engine')}`, moves: [{ object: `${idOf(ws, 'engine')}__${idOf(ws, 'crank')}`, to: { x: 700, y: 500 } }] }],
    asInterconnection('inside-Car'),
  )
/** A def Ctl drawn as an interconnection view, a box of the given SysML in it holding a part, the part not on the view yet. */
const holding = (name: string, sysml: object): Workspace =>
  played(
    sysmlBox('landscape', 'Ctl', { metaclass: 'PartDefinition' }),
    { type: 'viewNotationSet', view: 'landscape', notation: 'sysmlInterconnection' },
    sysmlBox('inside-Ctl', name, sysml),
  )
const holdingPart = (name: string, sysml: object): Workspace => {
  const ws = holding(name, sysml)
  const id = ws.model.objects.at(-1)!.id
  return applyEvent(ws, sysmlBox(`inside-${id}`, 'p', { metaclass: 'PartUsage' }))
}

/** A part ring in the def Cylinder, with a port of a long name: parts three deep on the Car's interconnection view. */
const ringed = (...more: ((ws: Workspace) => object[])[]): Workspace =>
  engines(
    () => [sysmlBox('inside-Cylinder', 'ring', { metaclass: 'PartUsage' })],
    () => [sysmlBox('inside-ring', 'a pin with a long name', { metaclass: 'PortUsage' })],
    typed('Engine'),
    asInterconnection('inside-Car'),
    ...more,
  )

/** The rings saved with the Car's interconnection view laid out by hand, brought into a workspace with no such view. */
const ringedSaved = (cards: Record<string, { x: number; y: number } | undefined>, more: View[] = [], touch: (view: View) => View = (view) => view): WorkspaceEvent => {
  const ws = ringed()
  const views = ws.views.map(touch).map((view) => {
    if (view.id !== 'inside-Car') return view
    const [positions, sizes] = [{ ...view.positions }, { ...view.sizes }]
    const gone = (id: string) => id in cards && cards[id] === undefined
    const attached = Object.fromEntries(Object.entries(view.attached ?? {}).filter(([port, on]) => !gone(port) && !gone(on)))
    for (const [id, at] of Object.entries(cards)) {
      if (at !== undefined) positions[id] = at
      else [delete positions[id], delete sizes[id]]
    }
    const ends = (id: string) => ws.model.connections.find((one) => one.id === id)
    const connections = view.connections.filter((id) => [ends(id)?.from, ends(id)?.to].every((end) => end !== undefined && end in positions))
    return { ...view, positions, sizes, attached, connections }
  })
  return { type: 'workspaceBrought', workspace: { ...ws, views: [...views, ...more] } } as WorkspaceEvent
}

/** A def Tank with a small part valve on its view, the Car drawn as an interconnection view; the tank not typed yet. */
const tanked = (...more: ((ws: Workspace) => object[])[]): Workspace =>
  engines(
    () => [sysmlBox('landscape', 'Tank', { metaclass: 'PartDefinition' })],
    () => [sysmlBox('inside-Tank', 'valve', { metaclass: 'PartUsage' })],
    () => [{ type: 'cardResized', view: 'inside-Tank', object: 'valve', size: { width: 100, height: 60 } }],
    asInterconnection('inside-Car'),
    ...more,
  )
const typedTank = { type: 'objectEdited', object: 'tank', name: 'tank', details: { sysml: { metaclass: 'PartUsage', type: 'Tank' } } } as WorkspaceEvent

/** SysML views (SysML 8/10): `view-1` on the Overview exposing the defs, `view-2` inside the Car within it. */
const viewed = (...more: ((ws: Workspace) => object[])[]): Workspace =>
  engines(
    () => [
      {
        type: 'viewAdded',
        view: 'landscape',
        name: 'Parts',
        copy: false,
        sysml: { metaclass: 'ViewUsage', render: 'asTreeDiagram', filters: ['@SysML::PartDefinition'], undecided: [{ box: 'Engine', filter: '@SysML::PartDefinition', why: 'it is read from no text' }] },
        expose: ['Cylinder', 'Engine', 'Car'],
      },
      { type: 'viewAdded', view: 'inside-Car', name: 'Wiring', copy: false, sysml: { metaclass: 'ViewUsage', type: 'iv', within: 'view-1' }, expose: ['engine', 'tank'] },
    ],
    ...more,
  )
const viewSet = (view: string, sysml: unknown, filtered?: unknown) => ({ type: 'viewSysmlSet', view, sysml, ...(filtered !== undefined && { filtered }) }) as WorkspaceEvent

const SYSML_CRAFTED: Crafted[] = [
  // SysML views (SysML 8/10).
  {
    why: "a SysML view added with data written loosely: tidied as the model keeps it, its notation by its type, what it exposes on a grid",
    workspace: engines(),
    event: {
      type: 'viewAdded',
      view: 'landscape',
      name: ' Loose ',
      copy: true,
      sysml: { metaclass: 'ViewUsage', type: ' StandardViewDefinitions::\n ActionFlowView ', filters: [' @SysML::PartUsage ', ' ', 3], viewpoints: ['satisfy s;'], doc: '  The doc  ', unmapped: [' kept as written '], origin: { source: 's1', path: [0, 2], qualifiedName: 'P::v', more: 1 }, moved: 'yes', within: 'a\r\nb', undecided: [{ why: 'w', box: 'Car', filter: 'f', more: 1 }, { box: ' ', filter: 'f', why: 'w' }, 'x'] },
      expose: ['Car', 'Engine', 'Car', 'nothing', 3, 'Cylinder', 'tank', 'engine'],
    } as unknown as WorkspaceEvent,
  },
  {
    why: 'a SysML view keeps neither an origin nor an undecided box said over two lines',
    workspace: engines(),
    event: { type: 'viewAdded', view: 'landscape', name: 'Lines', copy: false, sysml: { metaclass: 'ViewUsage', origin: { source: 's1\nmore', path: [0] }, undecided: [{ box: 'Car', filter: 'f', why: 'one\ntwo' }] }, expose: ['Car'] } as WorkspaceEvent,
  },
  { why: 'a view type with a character no name has draws the general view', workspace: engines(), event: { type: 'viewAdded', view: 'landscape', name: 'Dashed', copy: false, sysml: { metaclass: 'ViewUsage', type: 'Std-Views::iv' }, expose: ['Car'] } as WorkspaceEvent },
  { why: 'an origin at a place before the first keeps no origin', workspace: engines(), event: { type: 'viewAdded', view: 'landscape', name: 'Before', copy: false, sysml: { metaclass: 'ViewUsage', origin: { source: 's1', path: [-1] } }, expose: ['Car'] } as WorkspaceEvent },
  { why: 'a SysML view inside a box shows neither that box nor one around it', workspace: engines(), event: { type: 'viewAdded', view: 'inside-Car', name: 'Own', copy: false, sysml: null, expose: ['Car', 'engine'] } as unknown as WorkspaceEvent },
  { why: 'a SysML view whose origin names no element and whose render is no name keeps neither', workspace: engines(), event: { type: 'viewAdded', view: 'landscape', name: 'Odd', copy: false, sysml: { metaclass: 'ViewDefinition', render: 'as-Tree', origin: { source: 's1', path: [0.5] } } } as WorkspaceEvent },
  { why: 'a rendering named as what every object has is none the view knows', workspace: viewed(), event: viewSet('view-2', { render: 'Views::constructor', type: 'afv' }) },
  { why: "a rendering in quotes is its name", workspace: viewed(), event: viewSet('view-1', { render: "Views::'asInterconnectionDiagram'" }) },
  { why: 'a type taken off and filters given: the general view, the undecided boxes kept', workspace: viewed(), event: viewSet('view-2', { type: null, filters: ['@SysML::PartUsage'] }) },
  { why: 'a view that exposes boxes stays a view, the rest of the change made', workspace: viewed(), event: viewSet('view-1', { metaclass: 'ViewDefinition', doc: 'Defs' }) },
  { why: 'a view that exposes nothing becomes a view def', workspace: viewed((ws) => [{ type: 'cardsRemoved', view: 'view-2', objects: ['engine', 'tank'] }]), event: viewSet('view-2', { metaclass: 'ViewDefinition', aliases: ['E for Car::engine'] }) },
  { why: 'a change of nothing changes nothing', workspace: viewed(), event: viewSet('view-1', { filters: ['@SysML::PartDefinition'], render: 'asTreeDiagram' }) },
  { why: 'what the filters say: a card they leave out goes, a box they bring comes, the undecided ones noted', workspace: viewed(), event: viewSet('view-1', { filters: ['@SysML::PartUsage'] }, { shown: ['Engine', 'piston one', 'pistonone', 'tank', 'Car'], undecided: [{ box: 'tank', filter: '@SysML::PartUsage', why: 'untyped' }] }) },
  { why: 'what the filters say with no undecided boxes takes those noted off', workspace: viewed(), event: viewSet('view-1', {}, { shown: ['Cylinder'], undecided: [] }) },
  { why: 'a change of a view of no SysML data changes nothing', workspace: viewed(), event: viewSet('landscape', { doc: 'x' }) },
  { why: 'a change of a view that leaves its type and rendering keeps the notation it was drawn in', workspace: viewed(() => [{ type: 'viewNotationSet', view: 'view-2', notation: 'sysmlGeneral' }]), event: viewSet('view-2', { doc: 'Drawn as it was' }) },
  { why: 'what the filters say never puts on a view the box it is inside, nor one around that', workspace: viewed(), event: viewSet('view-2', {}, { shown: ['Car', 'engine', 'tank'], undecided: [] }) },
  {
    why: 'the first view inside a box does not move, SysML data or not',
    workspace: ((ws: Workspace) => ({ ...ws, views: ws.views.map((view) => (view.id === 'inside-Car' ? { ...view, sysml: { metaclass: 'ViewUsage' } } : view)) }))(engines()),
    event: { type: 'viewMoved', view: 'inside-Car', into: 'Engine' } as WorkspaceEvent,
  },
  { why: 'a SysML view moved into a box, the view within it with it, without the cards it cannot show there', workspace: viewed(), event: { type: 'viewMoved', view: 'view-1', into: 'Engine' } as WorkspaceEvent },
  { why: 'a SysML view moved to the Overview', workspace: viewed(), event: { type: 'viewMoved', view: 'view-2' } as WorkspaceEvent },
  { why: 'a SysML view moved into a port does not move', workspace: viewed(), event: { type: 'viewMoved', view: 'view-1', into: 'intake' } as WorkspaceEvent },
  { why: 'a SysML view moved into a sticky note does not move', workspace: viewed(() => [added('landscape', 'box', 'Note', { details: { shape: 'stickyNote' } })]), event: { type: 'viewMoved', view: 'view-1', into: 'Note' } as WorkspaceEvent },
  { why: 'a SysML view moved into the box it is of does not move', workspace: viewed(), event: { type: 'viewMoved', view: 'view-2', into: 'Car' } as WorkspaceEvent },
  { why: 'a SysML sequence view is a sequence diagram in its notation', workspace: engines(), event: { type: 'interactionAdded', view: 'landscape', name: 'Start', notation: 'sysmlSequence', lifelines: ['Engine', 'Car'] } as WorkspaceEvent },

  // Interconnection views (SysML 4/10): parts in their owners' cards.
  { why: 'a view drawn as an interconnection view takes the copies of a typed part into its card, its ports where they stand on the def', workspace: engines(typed('Engine')), event: asInterconnection('inside-Car')()[0] as WorkspaceEvent },
  { why: 'a part typed on an interconnection view brings its copies into its card', workspace: engines(asInterconnection('inside-Car')), event: typed('Engine')(engines())[0] as WorkspaceEvent },
  {
    why: 'a card a container grew over goes below it, and a sticky note stays',
    workspace: engines(typed('Engine'), (ws) => [
      { type: 'objectsMoved', view: 'inside-Car', moves: [{ object: idOf(ws, 'tank'), to: { x: placeOf(ws, 'inside-Car', idOf(ws, 'engine')).x + 60, y: placeOf(ws, 'inside-Car', idOf(ws, 'engine')).y + 160 } }] },
      added('inside-Car', 'box', 'Mind the fuel', { details: { shape: 'stickyNote' }, at: { x: placeOf(ws, 'inside-Car', idOf(ws, 'engine')).x + 240, y: placeOf(ws, 'inside-Car', idOf(ws, 'engine')).y } }),
    ]),
    event: asInterconnection('inside-Car')()[0] as WorkspaceEvent,
  },
  {
    why: 'a flow of an interconnection view nests nothing',
    workspace: engines(typed('Engine'), asInterconnection('inside-Car'), () => [{ type: 'flowAdded', view: 'inside-Car', name: 'Fuel' }], (ws) => [{ type: 'objectPlaced', view: ws.views.at(-1)!.id, object: 'engine' }]),
    event: { type: 'objectPlaced', view: engines(typed('Engine'), asInterconnection('inside-Car'), () => [{ type: 'flowAdded', view: 'inside-Car', name: 'Fuel' }]).views.at(-1)!.id, object: 'engine__pistonone' } as WorkspaceEvent,
  },
  { why: 'a part three deep moved inside its containers is in the way of neither', workspace: ringed(), event: nudged(ringed(), 'inside-Car', 'engine__pistonone__ring', 40, 0) },
  { why: "a container moved takes the parts it holds along, not their parts' ports", workspace: ringed(), event: nudged(ringed(), 'inside-Car', 'engine', 0, 900) },
  {
    why: "a sticky note of a part's stands in no card and holds none",
    workspace: engines(typed('Engine'), asInterconnection('inside-Car'), (ws) => [added(`inside-${idOf(ws, 'engine')}`, 'box', 'Mind the oil', { details: { shape: 'stickyNote' } })]),
    event: { type: 'objectPlaced', view: 'inside-Car', object: 'Mindtheoil' } as WorkspaceEvent,
  },
  {
    why: "a UML port's name stands in its box: the part does not go right by it",
    workspace: engines(
      () => [{ type: 'objectEdited', object: 'spark', name: 'spark', details: { sysml: { metaclass: 'PortUsage' }, uml: { metaclass: 'Port' } } }],
      (ws) => [{ type: 'objectsMoved', view: 'landscape', moves: [{ object: 'spark', to: { x: placeOf(ws, 'landscape', 'Cylinder').x - 8, y: placeOf(ws, 'landscape', 'Cylinder').y + 50 } }] }],
      typed('Engine'),
    ),
    event: asInterconnection('inside-Car')()[0] as WorkspaceEvent,
  },
  {
    why: 'a container moved with a part it holds: the part stands where it was moved to',
    workspace: ringed(),
    event: { type: 'objectsMoved', view: 'inside-Car', moves: [
      { object: 'engine', to: { x: placeOf(ringed(), 'inside-Car', 'engine').x, y: placeOf(ringed(), 'inside-Car', 'engine').y + 900 } },
      { object: 'engine__pistonone', to: { x: placeOf(ringed(), 'inside-Car', 'engine__pistonone').x + 10, y: placeOf(ringed(), 'inside-Car', 'engine__pistonone').y + 900 } },
    ] } as WorkspaceEvent,
  },
  {
    why: 'containers moved at once, one in the other: what the inner holds goes with the inner',
    workspace: ringed(),
    event: { type: 'objectsMoved', view: 'inside-Car', moves: [
      { object: 'engine__pistonone', to: { x: placeOf(ringed(), 'inside-Car', 'engine__pistonone').x + 40, y: placeOf(ringed(), 'inside-Car', 'engine__pistonone').y + 900 } },
      { object: 'engine', to: { x: placeOf(ringed(), 'inside-Car', 'engine').x, y: placeOf(ringed(), 'inside-Car', 'engine').y + 900 } },
    ] } as WorkspaceEvent,
  },
  {
    why: 'an interconnection view added with its parts deepest first places the outer ones first',
    workspace: ringed(),
    event: { type: 'viewAdded', view: 'inside-Car', name: 'Deep', copy: false, sysml: { metaclass: 'ViewUsage', type: 'iv' }, expose: ['engine__pistonone__ring', 'engine__pistonone', 'engine', 'tank'] } as WorkspaceEvent,
  },
  { why: 'a container moved onto what it holds three deep is in its way no more', workspace: ringed(), event: nudged(ringed(), 'inside-Car', 'engine', 20, 20) },
  { why: "a part saved on its container's left border stands in it", workspace: played(), event: ringedSaved({ engine__bus: { x: 40, y: 240 } }) },
  { why: "a part saved on its container's bottom border stands in it", workspace: played(), event: ringedSaved({ engine__bus: { x: 64, y: 288 } }) },
  { why: 'a part saved in its container where it was put by hand stays there', workspace: played(), event: ringedSaved({ engine__bus: { x: 300, y: 250 } }) },
  {
    why: "a part held through a box the view leaves off goes below what its container holds, not where the container's own view has it",
    workspace: played(),
    event: ringedSaved({ engine__pistonone: undefined, engine__pistonone__spark: undefined, engine__pistonone__apinwithalongname: undefined, engine__pistonone__ring: { x: 700, y: 40 } }, [
      { id: 'inside-engine', scope: 'engine', connections: [], positions: { engine__bus: { x: 40, y: 40 }, engine__pistonone__ring: { x: 400, y: 40 } } } as View,
    ]),
  },
  { why: 'a sticky note beside a container is in its way no more than anywhere', workspace: ringed(), event: added('inside-Car', 'box', 'Mind the fuel', { details: { shape: 'stickyNote' }, at: { x: 552, y: 40 } }) as WorkspaceEvent },
  {
    why: 'a copy arriving goes right of all the cards, widths and all: next to its owner, not into it',
    workspace: tanked(() => [{ type: 'cardResized', view: 'inside-Car', object: 'tank', size: { width: 600, height: 300 } }], () => [{ type: 'objectsMoved', view: 'inside-Car', moves: [{ object: 'tank', to: { x: 300, y: 400 } }] }]),
    event: typedTank,
  },
  { why: 'a copy arriving goes well right of all the cards: next to its owner, not into it', workspace: tanked(() => [{ type: 'objectsMoved', view: 'inside-Car', moves: [{ object: 'tank', to: { x: 700, y: 40 } }] }]), event: typedTank },
  {
    why: "a box a port arrives on is as large as its own card and the card of the port's box: the larger of both",
    workspace: tanked(() => [sysmlBox('inside-Tank', 'inlet', { metaclass: 'PortUsage' })], () => [{ type: 'cardResized', view: 'inside-Car', object: 'tank', size: { width: 400, height: 100 } }]),
    event: typedTank,
  },
  {
    why: "a port arriving on a copy stands where its member stands on its box, the copy as large as that box",
    workspace: engines(
      () => [sysmlBox('inside-Cylinder', 'ring', { metaclass: 'PartUsage' })],
      () => [sysmlBox('inside-ring', 'pin', { metaclass: 'PortUsage' })],
      () => [{ type: 'cardResized', view: 'inside-Cylinder', object: 'ring', size: { width: 300, height: 200 } }],
      (ws) => [{ type: 'objectsMoved', view: 'inside-Cylinder', moves: [{ object: 'pin', to: { x: placeOf(ws, 'inside-Cylinder', 'ring').x - 12, y: placeOf(ws, 'inside-Cylinder', 'ring').y + 100 } }] }],
      asInterconnection('inside-Car'),
    ),
    event: typed('Engine')(engines())[0] as WorkspaceEvent,
  },
  {
    why: 'a copy left off the view stays off when the view is drawn as an interconnection view again',
    workspace: ((ws: Workspace) => ({
      ...ws,
      views: ws.views.map((view) => {
        if (view.id !== 'inside-Car') return view
        const gone = ['engine__pistonone__ring', 'engine__pistonone__apinwithalongname']
        const keep = <T,>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([id]) => !gone.includes(id)))
        return { ...view, notation: 'sysmlGeneral', positions: keep(view.positions), sizes: keep(view.sizes), attached: keep(view.attached), leftOff: ['engine__pistonone__ring'] } as View
      }),
    }))(ringed()),
    event: asInterconnection('inside-Car')()[0] as WorkspaceEvent,
  },
  { why: 'a container moved takes what it holds along', workspace: engines(typed('Engine'), asInterconnection('inside-Car')), event: nudged(engines(typed('Engine'), asInterconnection('inside-Car')), 'inside-Car', 'engine', 0, 700) },
  { why: 'a part moved inside its container is in neither its way nor its ports', workspace: engines(typed('Engine'), asInterconnection('inside-Car')), event: nudged(engines(typed('Engine'), asInterconnection('inside-Car')), 'inside-Car', 'engine__pistonone', 20, -20) },
  { why: 'a container moved onto what it holds is in its way no more', workspace: engines(typed('Engine'), asInterconnection('inside-Car')), event: nudged(engines(typed('Engine'), asInterconnection('inside-Car')), 'inside-Car', 'engine', 20, 20) },
  { why: 'a part new to the def comes into the card of each part typed by it, below what it holds', workspace: engines(typed('Engine'), asInterconnection('inside-Car')), event: sysmlBox(`inside-${idOf(engines(), 'Engine')}`, 'valve', { metaclass: 'PartUsage' }) },
  { why: 'a part placed again stands where the view inside its owner has it, from a part there already', workspace: (() => { const ws = anchored(); return applyEvent(ws, { type: 'cardsRemoved', view: 'inside-Car', objects: ['engine__pistonone'] } as WorkspaceEvent) })(), event: { type: 'objectPlaced', view: 'inside-Car', object: 'engine__pistonone' } as WorkspaceEvent },
  { why: 'a container is as wide as its long title on one line', workspace: engines(typed('Engine'), (ws) => [{ type: 'objectRenamed', object: idOf(ws, 'engine'), name: 'the engine that drives all four wheels of it' }]), event: asInterconnection('inside-Car')()[0] as WorkspaceEvent },
  {
    why: "a part's port on its left side has its name in the card too: the part goes right by it",
    workspace: engines((ws) => [{ type: 'objectsMoved', view: 'landscape', moves: [{ object: 'spark', to: { x: placeOf(ws, 'landscape', 'Cylinder').x - 8, y: placeOf(ws, 'landscape', 'Cylinder').y + 50 } }] }], typed('Engine')),
    event: asInterconnection('inside-Car')()[0] as WorkspaceEvent,
  },
  { why: 'a send says what it sends in its title, as wide as that', workspace: holdingPart('send', { metaclass: 'SendActionUsage', payload: 'StopEverythingRightNow(urgently)', receiver: 'the driver of the car' }), event: { type: 'objectPlaced', view: 'inside-Ctl', object: 'p' } as WorkspaceEvent },
  { why: 'a perform says what it performs in its title, as wide as that', workspace: holdingPart('perform action', { metaclass: 'PerformActionUsage', performs: 'drive.everything.at.once.and.then.some' }), event: { type: 'objectPlaced', view: 'inside-Ctl', object: 'p' } as WorkspaceEvent },
  { why: "a requirement's title starts with its short name", workspace: holdingPart('a requirement wide enough', { metaclass: 'RequirementUsage', shortName: 'REQ-000001' }), event: { type: 'objectPlaced', view: 'inside-Ctl', object: 'p' } as WorkspaceEvent },
  { why: "a box of its own with the id a copy of a typed part would have: no copies of it either", workspace: engines((ws) => [sysmlBox('landscape', 'engine__pistonone', { metaclass: 'PartUsage' })]), event: typed('Engine')(engines())[0] as WorkspaceEvent },
  {
    why: "a def's line made no interconnection line: its copies go from the views that show them",
    workspace: engines(typed('Engine'), (ws) => [
      { type: 'objectPlaced', view: `inside-${idOf(ws, 'engine')}`, object: `${idOf(ws, 'engine')}__${idOf(ws, 'intake')}` },
      { type: 'objectPlaced', view: `inside-${idOf(ws, 'engine')}`, object: `${idOf(ws, 'engine')}__${idOf(ws, 'piston one')}` },
    ]),
    event: { type: 'connectionTyped', connection: 'c1', sysml: { metaclass: 'Dependency' } } as WorkspaceEvent,
  },
  { why: 'a type in quotes with an escaped quote', workspace: engines((ws) => [sysmlBox('landscape', "Eng'ine", { metaclass: 'PartDefinition' })], (ws) => [sysmlBox(`inside-${ws.model.objects.at(-1)!.id}`, 'valve', { metaclass: 'PortUsage' })]), event: typed("'Eng\\'ine'")(engines())[0] as WorkspaceEvent },
  { why: 'a line between copies taken off a view does not come back with a change of the views alone', workspace: placedWithoutLine(), event: { type: 'viewAdded', view: 'landscape', name: 'Other', copy: false } as WorkspaceEvent },
  { why: 'no line between copies comes onto a flow', workspace: onFlow(), event: { type: 'objectPlaced', view: onFlow().views.at(-1)!.id, object: `${idOf(engines(), 'engine')}__${idOf(engines(), 'piston one')}` } as WorkspaceEvent },
  {
    why: "port usages' names outside on all four sides make the frame larger",
    workspace: [
      { type: 'objectsMoved', view: 'inside-A', moves: [{ object: 'alongnameoftheportleftofit', to: { x: 28, y: 80 } }] },
      { type: 'objectsMoved', view: 'inside-A', moves: [{ object: 'alongnameoftheportaboveit', to: { x: 100, y: 28 } }] },
    ].reduce<Workspace>((made, event) => applyEvent(made, event as WorkspaceEvent), namedPorts(false)),
    event: { type: 'portAdded', view: 'inside-A', object: 'A', name: 'p', at: { x: -400, y: 100 } } as WorkspaceEvent },
  { why: "a port usage that is UML's port too keeps its name inside", workspace: namedPorts(true), event: { type: 'portAdded', view: 'inside-A', object: 'A', name: 'p' } as WorkspaceEvent },
  {
    why: "an inherited port's name outside is marked ^",
    workspace: engines(typed('Engine'), (ws) => [{ type: 'objectsMoved', view: `inside-${idOf(ws, 'Car')}`, moves: [{ object: idOf(ws, 'tank'), to: { x: 40, y: 400 } }] }]),
    event: { type: 'portAdded', view: `inside-${idOf(engines(), 'Car')}`, object: idOf(engines(), 'Car'), name: 'p' } as WorkspaceEvent,
  },
  {
    why: "a new pin counts the pins of its own box on its side, not a part's",
    workspace: played(sysmlBox('landscape', 'drive', { metaclass: 'ActionUsage' }), sysmlBox('inside-drive', 'go', { metaclass: 'ActionUsage' }), sysmlBox('inside-go', 'speed', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' }), sysmlBox('inside-go', 'rate', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' })),
    event: sysmlBox('inside-drive', 'torque', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' }),
  },
  { why: 'the SysML texts imported stay when an example is loaded', workspace: { ...played(), sysmlSources: [{ id: 's1', text: 'part def P;' }] } as Workspace, event: { type: 'exampleLoaded', example: 'bookshop' } as WorkspaceEvent },
  { why: 'copies of copies go eight deep and no deeper', workspace: deepDefs(), event: sysmlBox('landscape', 'u', { metaclass: 'PartUsage', type: 'D1' }) },
  {
    why: 'a copy keeps nothing of the text its member was imported from',
    workspace: engines(typed('Engine')),
    event: { type: 'objectEdited', object: idOf(engines(), 'intake'), name: 'intake', details: { sysml: { metaclass: 'PortUsage', origin: { source: 's1', path: [0, 1], qualifiedName: 'Engine::intake' } } } } as WorkspaceEvent,
  },
  { why: "a box of its own with a copy's id: no copy then", workspace: engines((ws) => [sysmlBox('landscape', 'engine__intake', { metaclass: 'PartUsage' })]), event: typed('Engine')(engines())[0] as WorkspaceEvent },
  { why: "a member's own parts are copied with it", workspace: engines(typed('Engine')), event: sysmlBox(`inside-${idOf(engines(), 'piston one')}`, 'ring', { metaclass: 'PortUsage' }) },
  { why: "a def's line made no line of the interconnection view: its copies go", workspace: engines(typed('Engine')), event: { type: 'connectionTyped', connection: 'c1', sysml: { metaclass: 'Dependency' } } as WorkspaceEvent },
  {
    why: 'a line of its own from a copy keeps the chain up to it',
    workspace: engines(typed('Engine')),
    event: { type: 'connected', view: `inside-${idOf(engines(), 'Car')}`, from: `${idOf(engines(), 'engine')}__${idOf(engines(), 'intake')}`, to: idOf(engines(), 'tank'), sysml: { metaclass: 'ConnectionUsage' } } as WorkspaceEvent,
  },
  {
    why: "a chain to a copy whose name is no basic name quotes it",
    workspace: engines(typed('Engine'), (ws) => [{ type: 'objectPlaced', view: `inside-${idOf(ws, 'Car')}`, object: `${idOf(ws, 'engine')}__${idOf(ws, 'piston one')}` }]),
    event: { type: 'connected', view: `inside-${idOf(engines(), 'Car')}`, from: idOf(engines(), 'tank'), to: `${idOf(engines(), 'engine')}__${idOf(engines(), 'piston one')}`, sysml: { metaclass: 'ConnectionUsage' } } as WorkspaceEvent,
  },
  {
    why: 'a chain whose steps repeat a name: the end stands for the last step its owners say',
    workspace: xxx(engines(typed('Engine'))),
    event: { type: 'connected', view: 'inside-x', from: 'y', to: 'x2', sysml: { metaclass: 'ConnectionUsage', targetChain: 'x.x.y' } } as WorkspaceEvent,
  },
  {
    why: 'a chain names a copy by its short name',
    workspace: engines(typed('Engine')),
    event: { type: 'connected', view: `inside-${idOf(engines(), 'Car')}`, from: idOf(engines(), 'tank'), to: idOf(engines(), 'engine'), sysml: { metaclass: 'ConnectionUsage', targetChain: 'engine.in1' } } as WorkspaceEvent,
  },
  {
    why: 'a qualified type: the def whose owner the name says, not one in another package',
    workspace: engines(
      (ws) => [sysmlBox('landscape', 'Other', { metaclass: 'Package' }), sysmlBox('landscape', 'Pkg', { metaclass: 'Package' })],
      (ws) => [sysmlBox(`inside-${idOf(ws, 'Other')}`, 'Engine', { metaclass: 'PartDefinition' }), sysmlBox(`inside-${idOf(ws, 'Pkg')}`, 'Engine', { metaclass: 'PartDefinition' })],
      (ws) => ws.model.objects.filter((o) => o.name === 'Engine' && o.parent !== undefined).map((o) => sysmlBox(`inside-${o.id}`, `valve of ${o.parent}`, { metaclass: 'PortUsage' })),
    ),
    event: typed('Pkg::Engine')(engines())[0] as WorkspaceEvent,
  },
  { why: 'a type in quotes', workspace: engines(), event: typed("'Engine'")(engines())[0] as WorkspaceEvent },
  {
    why: "a line between copies taken off a view does not come back when a card moves",
    workspace: placedWithoutLine(),
    event: { type: 'objectsMoved', view: `inside-${idOf(engines(), 'engine')}`, moves: [{ object: `${idOf(engines(), 'engine')}__${idOf(engines(), 'piston one')}`, to: { x: 600, y: 600 } }] } as WorkspaceEvent,
  },
  { why: 'a part typed by a def gets copies of its parts, ports, junction and lines', workspace: engines(), event: typed('Engine')(engines())[0] as WorkspaceEvent },
  { why: 'a part typed by a def by its short name', workspace: engines(), event: typed('E')(engines())[0] as WorkspaceEvent },
  { why: 'a part typed no more lets its copies go, with their lines', workspace: engines(typed('Engine')), event: { type: 'objectEdited', object: idOf(engines(), 'engine'), name: 'engine', details: { sysml: { metaclass: 'PartUsage' } } } as WorkspaceEvent },
  { why: "a member renamed renames its copies", workspace: engines(typed('Engine')), event: { type: 'objectRenamed', object: idOf(engines(), 'intake'), name: 'inlet' } as WorkspaceEvent },
  { why: 'a member removed takes its copies and the copies of its lines', workspace: engines(typed('Engine')), event: { type: 'objectsRemoved', objects: [idOf(engines(), 'piston one')] } as WorkspaceEvent },
  {
    why: 'a part that has a box of its own named as a member gets no copy of it',
    workspace: engines(typed('Engine'), (ws) => [sysmlBox(`inside-${idOf(ws, 'engine')}`, 'intake', { metaclass: 'PortUsage' })]),
    event: { type: 'objectRenamed', object: idOf(engines(), 'bus'), name: 'bus two' } as WorkspaceEvent,
  },
  {
    why: 'a line of its own to a copy keeps the chain down to it',
    workspace: engines(typed('Engine')),
    event: { type: 'connected', view: `inside-${idOf(engines(), 'Car')}`, from: idOf(engines(), 'tank'), to: `${idOf(engines(), 'engine')}__${idOf(engines(), 'intake')}`, sysml: { metaclass: 'FlowUsage', item: 'Fuel' } } as WorkspaceEvent,
  },
  {
    why: "a line's chain reaching into a part's type ends on the port it names",
    workspace: engines(typed('Engine')),
    event: { type: 'connected', view: `inside-${idOf(engines(), 'Car')}`, from: idOf(engines(), 'tank'), to: idOf(engines(), 'engine'), sysml: { metaclass: 'ConnectionUsage', targetChain: "engine.'piston one'.spark" } } as WorkspaceEvent,
  },
  {
    why: 'a part typed by a qualified name: the def in the package',
    workspace: engines((ws) => [sysmlBox('landscape', 'Pkg', { metaclass: 'Package' })], (ws) => [sysmlBox(`inside-${idOf(ws, 'Pkg')}`, 'Engine', { metaclass: 'PartDefinition' })], (ws) => [sysmlBox(`inside-${ws.model.objects.find((o) => o.name === 'Engine' && o.parent !== undefined)!.id}`, 'valve', { metaclass: 'PortUsage' })]),
    event: typed('Pkg::Engine')(engines())[0] as WorkspaceEvent,
  },
  {
    why: 'two defs of one name: the one nearest the part',
    workspace: engines((ws) => [sysmlBox(`inside-${idOf(ws, 'Car')}`, 'Engine', { metaclass: 'PartDefinition' })], (ws) => [sysmlBox(`inside-${ws.model.objects.find((o) => o.name === 'Engine' && o.parent !== undefined)!.id}`, 'valve', { metaclass: 'PortUsage' })]),
    event: typed('Engine')(engines())[0] as WorkspaceEvent,
  },
  {
    why: 'a part in a def typed by that def holds no copy of itself',
    workspace: engines(),
    event: { type: 'objectEdited', object: idOf(engines(), 'piston one'), name: 'piston one', details: { sysml: { metaclass: 'PartUsage', type: 'Engine' } } } as WorkspaceEvent,
  },
  {
    why: "copies of copies: a part typed by a def whose part is typed by a def",
    workspace: engines(typed('Engine')),
    event: { type: 'objectRenamed', object: idOf(engines(), 'spark'), name: 'plug' } as WorkspaceEvent,
  },
  {
    why: 'a part placed on a view with its copies: the lines between them come onto it',
    workspace: engines(typed('Engine'), (ws) => [{ type: 'objectPlaced', view: `inside-${idOf(ws, 'engine')}`, object: `${idOf(ws, 'engine')}__${idOf(ws, 'intake')}` }]),
    event: { type: 'objectPlaced', view: `inside-${idOf(engines(), 'engine')}`, object: `${idOf(engines(), 'engine')}__${idOf(engines(), 'piston one')}` } as WorkspaceEvent,
  },
  {
    why: 'pins of an action on its frame by their direction, two on the left a step apart',
    workspace: played(sysmlBox('landscape', 'drive', { metaclass: 'ActionUsage' }), sysmlBox('inside-drive', 'speed', { metaclass: 'AttributeUsage', isParameter: true, direction: 'in' }), sysmlBox('inside-drive', 'torque', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' })),
    event: sysmlBox('inside-drive', 'load', { metaclass: 'ItemUsage', isParameter: true, direction: 'in' }),
  },
  {
    why: 'a pin of a part placed on a view comes on the side of its direction',
    workspace: played(sysmlBox('landscape', 'drive', { metaclass: 'ActionUsage' }), sysmlBox('inside-drive', 'go', { metaclass: 'ActionUsage' }), sysmlBox('inside-go', 'speed', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' }), sysmlBox('inside-go', 'rate', { metaclass: 'AttributeUsage', isParameter: true, direction: 'out' })),
    event: { type: 'viewAdded', view: 'inside-drive', name: 'Again', copy: true } as WorkspaceEvent,
  },
  {
    why: "a port usage's long name outside its box makes the frame around it larger",
    workspace: played(sysmlBox('landscape', 'A', { metaclass: 'PartDefinition' }), sysmlBox('inside-A', 'B', { metaclass: 'PartUsage' }), sysmlBox('inside-B', 'a very long name of a port', { metaclass: 'PortUsage', type: 'Fuel', multiplicity: '2', isConjugated: true })),
    event: { type: 'portAdded', view: 'inside-A', object: 'A', name: 'p' } as WorkspaceEvent,
  },
  {
    why: "a port of a copy: its name outside, marked inherited",
    workspace: engines(typed('Engine'), (ws) => [{ type: 'objectPlaced', view: `inside-${idOf(ws, 'Car')}`, object: idOf(ws, 'engine') }]),
    event: { type: 'portAdded', view: `inside-${idOf(engines(), 'Car')}`, object: idOf(engines(), 'Car'), name: 'p' } as WorkspaceEvent,
  },
  { why: 'a box on the Overview made a port usage: refused', workspace: engines(), event: { type: 'objectKindChanged', object: idOf(engines(), 'Car'), kind: 'box', sysml: 'PortUsage' } as WorkspaceEvent },
  { why: 'a box made no SysML metaclass there is: refused', workspace: engines(), event: { type: 'objectKindChanged', object: idOf(engines(), 'Car'), kind: 'box', sysml: 'Bogus' } as unknown as WorkspaceEvent },
  { why: 'a part made a part def keeps its SysML data the def has too', workspace: engines(typed('Engine')), event: { type: 'objectKindChanged', object: idOf(engines(), 'engine'), kind: 'box', sysml: 'PartDefinition' } as WorkspaceEvent },
  { why: 'a box that is a part def already', workspace: engines(), event: { type: 'objectKindChanged', object: idOf(engines(), 'Car'), kind: 'box', sysml: 'PartDefinition' } as WorkspaceEvent },
  { why: 'a SysML transition drawn says its parts', workspace: engines(), event: { type: 'connected', view: 'landscape', from: idOf(engines(), 'Car'), to: idOf(engines(), 'Engine'), label: 'ignored', sysml: { metaclass: 'Transition', trigger: 'stop', guard: 'x > 0', effect: 'halt' } } as WorkspaceEvent },
  { why: 'a line typed a succession says its guard', workspace: engines((ws) => [line('landscape', idOf(ws, 'Car'), idOf(ws, 'Engine'))]), event: { type: 'connectionTyped', connection: 'c2', sysml: { metaclass: 'Succession', guard: 'ready' } } as WorkspaceEvent },
  { why: 'a line typed in SysML as nothing', workspace: engines(), event: { type: 'connectionTyped', connection: 'c1', sysml: null } as WorkspaceEvent },
  { why: 'an action opens onto an action flow', workspace: played(sysmlBox('landscape', 'drive', { metaclass: 'ActionUsage' })), event: sysmlBox('inside-drive', 'step', { metaclass: 'ActionUsage' }) },
  { why: 'a state opens onto a state transition view', workspace: played(sysmlBox('landscape', 'on', { metaclass: 'StateUsage' })), event: sysmlBox('inside-on', 'idle', { metaclass: 'StateUsage' }) },
  { why: 'an edit keeps what the box keeps of its text', workspace: played(sysmlBox('landscape', 'P', { metaclass: 'PartDefinition', origin: { source: 's1', path: [0] } })), event: { type: 'objectEdited', object: 'P', name: 'P', details: { sysml: { metaclass: 'PartDefinition', isAbstract: true } } } as WorkspaceEvent },
  { why: 'a package as a folder, a junction and a fork at their sizes', workspace: played(sysmlBox('landscape', 'Pkg', { metaclass: 'Package' }), sysmlBox('landscape', 'j', { metaclass: 'InterfaceUsage' })), event: sysmlBox('landscape', 'fork', { metaclass: 'ForkNode' }) },
]

/** A workspace brought whole, the data of one object changed first: loads of UML and SysML checked as `parseWorkspace` does. */
const broughtWith = (ws: Workspace, id: string, key: 'uml' | 'sysml', data: object): WorkspaceEvent =>
  ({ type: 'workspaceBrought', workspace: { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o.id === id ? { ...o, [key]: { ...o[key], ...data } } : o)) } } }) as WorkspaceEvent
const classA = () => played(added('landscape', 'box', 'A', { details: { uml: { metaclass: 'Class' } } }))
const constraintK = () => played(added('landscape', 'box', 'K', { details: { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'x > 0', connection: 'a.b' } } }))
/** Two boxes A and B and a line between them, of this data. */
const linedAB = () => {
  const ws = played(added('landscape', 'box', 'A'), added('landscape', 'box', 'B'))
  return played(added('landscape', 'box', 'A'), added('landscape', 'box', 'B'), line('landscape', idOf(ws, 'A'), idOf(ws, 'B')))
}
/** A workspace brought whole, the data of its first line set first. */
const broughtLine = (key: 'uml' | 'sysml', data: object): WorkspaceEvent => {
  const ws = linedAB()
  return { type: 'workspaceBrought', workspace: { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c, i) => (i === 0 ? { ...c, [key]: data } : c)) } } } as WorkspaceEvent
}
/** A workspace of one box P brought whole, changed first. */
const broughtChanged = (change: (ws: Workspace, p: string) => Workspace): WorkspaceEvent => {
  const ws = played(added('landscape', 'box', 'P'))
  return { type: 'workspaceBrought', workspace: change(ws, idOf(ws, 'P')) } as WorkspaceEvent
}
/** One more view, named V, of this data. */
const broughtView = (more: object) => broughtChanged((ws) => ({ ...ws, views: [...ws.views, { id: 'v1', name: 'V', positions: {}, connections: [], ...more } as View] }))
/** The SysML texts it keeps. */
const broughtSources = (sources: object[]) => broughtChanged((ws) => ({ ...ws, sysmlSources: sources }) as Workspace)
/** One interaction of this id, made of the box P. */
const broughtInteraction = (id: string, of: (p: string) => object) => broughtChanged((ws, p) => ({ ...ws, interactions: { [id]: of(p) } }) as Workspace)
/** A box P of SysML of a metaclass. */
const sysmlOf = (metaclass: string) => played(added('landscape', 'box', 'P', { details: { sysml: { metaclass } } }))
/** A port of UML that is a part of a box, as the model keeps it. */
const portOf = (id: string, parent: string) => el(id, 'box', id.toUpperCase(), { parent, uml: { metaclass: 'Port' } })
const LOADS_CRAFTED: Crafted[] = [
  ...['inout', 'sideways'].map((direction) => ({ why: `a load of an operation with a parameter ${direction}`, workspace: played(), event: broughtWith(classA(), 'A', 'uml', { operations: [{ name: 'f', parameters: [{ name: 'p', direction }] }] }) })),
  ...['private', 'protected'].map((visibility) => ({ why: `a load of a package import ${visibility}`, workspace: played(), event: broughtLine('uml', { metaclass: 'PackageImport', visibility }) })),
  ...[{ kind: 'flow', from: 'a', to: 'b', isReversed: true }, { kind: 'flow', from: 'a', to: 'b', isReversed: 'yes' }, { kind: 'message', from: 'a', to: 'b' }, { kind: 'flow', from: 'a' }].map((flow) => ({
    why: `a load of a junction carrying a flow ${JSON.stringify(flow)}`,
    workspace: played(),
    event: broughtWith(sysmlOf('ConnectionUsage'), 'P', 'sysml', { flows: [flow] }),
  })),
  ...[
    { subject: { name: 's', type: 'T' }, require: [{ expression: 'x > 1' }], assume: [{ name: 'a', written: 'a' }], stakeholders: [{ name: 'u', multiplicity: '1' }], frames: ['f', { name: 'g', written: 'g()' }] },
    { subject: { name: 's', type: 3 } },
    { require: [{}] },
    { require: [{ expression: 3 }] },
    { assume: [{}] },
    { stakeholders: [{ name: 'u', multiplicity: 3 }] },
    { frames: [3] },
    { frames: [{ name: 'g', written: 3 }] },
  ].map((data) => ({ why: `a load of a requirement with ${JSON.stringify(data)}`, workspace: played(), event: broughtWith(sysmlOf('RequirementDefinition'), 'P', 'sysml', data) })),
  ...[{ kind: 'message', text: 'go' }, { kind: 'call' }, { kind: 'flow', text: 3 }].map((flow) => ({ why: `a load of a connection carrying a flow ${JSON.stringify(flow)}`, workspace: played(), event: broughtLine('sysml', { metaclass: 'ConnectionUsage', flows: [flow] }) })),
  { why: 'a load of a class abstract or not: false is no flag', workspace: played(), event: broughtWith(classA(), 'A', 'uml', { isAbstract: false }) },
  { why: 'a load of an attribute typed by a number', workspace: played(), event: broughtWith(classA(), 'A', 'uml', { attributes: [{ name: 'a', type: 3 }] }) },
  { why: 'a load of an interaction use naming an interaction by an id with a dot', workspace: played(), event: broughtWith(classA(), 'A', 'uml', { metaclass: 'InteractionUse', interaction: 'x.y' }) },
  { why: 'a load of a constraint naming its connection by an id with a dot', workspace: played(), event: broughtWith(constraintK(), 'K', 'uml', {}) },
  { why: 'a load of a constraint naming its connection by an empty id', workspace: played(), event: broughtWith(constraintK(), 'K', 'uml', { connection: '' }) },
  // What the corpus never holds: each with a value well formed and one not.
  ...[true, 'yes'].map((isParallel) => ({ why: `a load of a state parallel or not: ${String(isParallel)}`, workspace: played(), event: broughtWith(sysmlOf('StateUsage'), 'P', 'sysml', { isParallel }) })),
  ...['Win', 3].map((objective) => ({ why: `a load of a use case whose objective is ${String(objective)}`, workspace: played(), event: broughtWith(sysmlOf('UseCaseDefinition'), 'P', 'sysml', { objective }) })),
  ...[{ payload: 'p', via: 'v', receiver: 'r' }, { payload: 3 }, { via: ' ' }].map((data) => ({ why: `a load of a send action with ${JSON.stringify(data)}`, workspace: played(), event: broughtWith(sysmlOf('SendActionUsage'), 'P', 'sysml', data) })),
  ...[{ entry: 'e', do: 'd', exit: 'x' }, { entry: 3 }].map((data) => ({ why: `a load of a state with ${JSON.stringify(data)}`, workspace: played(), event: broughtWith(sysmlOf('StateUsage'), 'P', 'sysml', data) })),
  ...[
    { metaclass: 'Require', multiplicity: '1' },
    { metaclass: 'Assume', multiplicity: '0..*' },
    { metaclass: 'Require', multiplicity: 3 },
    { metaclass: 'Specialization', multiplicity: '1' },
    { metaclass: 'EndFeatureMembership', multiplicity: '1' },
  ].map((data) => ({ why: `a load of a line ${JSON.stringify(data)}`, workspace: played(), event: broughtLine('sysml', data) })),
  ...[true, 'yes'].map((moved) => ({ why: `a load of a SysML view moved: ${String(moved)}`, workspace: played(), event: broughtView({ sysml: { metaclass: 'ViewUsage', moved } }) })),
  ...[
    [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 5 }],
    [{ name: 'b.sysml', start: 5 }, { name: 'a.sysml', start: 0 }],
    [{ name: 'a.sysml', start: 0 }, { name: 'c.sysml', start: 11 }, { name: 'b.sysml', start: 5 }],
  ].map((files) => ({ why: `a load of a text of files starting at ${files.map((f) => f.start).join(', ')}`, workspace: played(), event: broughtSources([{ id: 's1', text: 'package A;\npackage B;\n', files }]) })),
  ...['i-1', 'i 1'].map((id) => ({ why: `a load of an interaction by the id "${id}"`, workspace: played(), event: broughtInteraction(id, (p) => ({ lifelines: [{ object: p }], fragments: [] })) })),
  ...[[0], []].map((covers) => ({
    why: `a load of a fragment covering ${covers.length} lifelines`,
    workspace: played(),
    event: broughtInteraction('i1', (p) => ({ lifelines: [{ object: p }], fragments: [{ id: 'f1', operator: 'loop', operands: [{ fragments: [] }], covers: covers.map(() => p) }] })),
  })),
  ...[1, 2].map((times) => ({ why: `a load of an interaction with its lifeline ${times} times`, workspace: played(), event: broughtInteraction('i1', (p) => ({ lifelines: Array.from({ length: times }, () => ({ object: p })), fragments: [] })) })),
  ...[
    ['a gate to a ref there', [{ gate: { end: 'from', name: 'g', ref: 'f2' } }, true]],
    ['a gate to a ref not there', [{ gate: { end: 'from', name: 'g', ref: 'f9' } }, true]],
    ['a gate to a ref by a number', [{ gate: { end: 'from', name: 'g', ref: 3 } }, true]],
    ['a gate at the end to', [{ gate: { end: 'to', name: 'g' } }, false]],
    ['a gate at no end', [{ gate: { end: 'middle', name: 'g' } }, false]],
    ['a message after another', [{ sysml: { follows: ['m0'] } }, false]],
    ['a message after none', [{ sysml: { follows: [] } }, false]],
    ['a message by its events', [{ sysml: { byEvents: true } }, false]],
    ['a message by its events or not', [{ sysml: { byEvents: false } }, false]],
  ].map(([what, [more, withRef]]) => ({
    why: `a load of an interaction with ${String(what)}`,
    workspace: played(),
    event: broughtInteraction('i1', (p) => ({
      lifelines: [{ object: p }],
      fragments: [{ id: 'm1', kind: 'sync', from: p, to: p, text: 'go', ...(more as object) }, ...(withRef ? [{ id: 'f2', operator: 'ref', operands: [], text: 'Pay' }] : [])],
    })),
  })),
  ...['ref', 'loop'].map((operator) => ({
    why: `a load of a ${operator} naming an interaction`,
    workspace: played(),
    event: broughtInteraction('i1', (p) => ({ lifelines: [{ object: p }], fragments: [{ id: 'f1', operator, operands: operator === 'ref' ? [] : [{ fragments: [] }], ...(operator === 'ref' && { text: 'Pay' }), interaction: 'i1' }] })),
  })),
  ...[7, 3].map((to) => ({
    why: `a load of a time constraint from 5 to ${to}`,
    workspace: played(),
    event: broughtInteraction('i1', (p) => ({ lifelines: [{ object: p }], fragments: [], timeConstraints: [{ id: 'c1', lifeline: p, from: 5, to, text: '< 2' }] })),
  })),
  ...[{ name: 'Seq' }, {}, { name: 'Seq', lined: true }].map(({ name, lined }) => ({
    why: `a load of a view of an interaction ${name ? 'named' : 'not named'}${lined ? ', a line of the model on it' : ''}`,
    workspace: played(),
    event: (() => {
      const ws = linedAB()
      const [a, b] = [idOf(ws, 'A'), idOf(ws, 'B')]
      const view = { id: 'v1', ...(name && { name }), positions: { [a]: { x: 40, y: 40 }, [b]: { x: 400, y: 40 } }, connections: lined ? [ws.model.connections[0]!.id] : [], interaction: 'i1', notation: 'umlSequence' }
      return { type: 'workspaceBrought', workspace: { ...ws, interactions: { i1: { lifelines: [{ object: a }, { object: b }], fragments: [] } }, views: [...ws.views, view] } } as WorkspaceEvent
    })(),
  })),
  // Ports of a box that stands in or on them, as PlantUML's reader made them once, kept in a snapshot: of nothing, stuck on nothing.
  ...(
    [
      ['two ports each on the other', [portOf('p', 'q'), portOf('q', 'p'), el('b', 'box', 'B')], {}],
      ['a port on a box far inside it, and one on that box', [portOf('p', 'c'), el('b', 'box', 'B', { parent: 'p' }), el('c', 'box', 'C', { parent: 'b' }), portOf('q', 'c')], {}],
      ['a port of SysML on itself', [el('p', 'box', 'P', { parent: 'p', sysml: { metaclass: 'PortUsage' } }), el('b', 'box', 'B')], {}],
      ['a port on a port that goes round without it', [portOf('p', 'q'), portOf('q', 'r'), portOf('r', 'q'), el('b', 'box', 'B')], {}],
      ['a port stuck on its card all the same', [portOf('p', 'b'), el('b', 'box', 'B', { parent: 'p' })], { positions: { b: { x: 40, y: 40 }, p: { x: 28, y: 60 } }, attached: { p: 'b' } }],
      ['one of two stuck so', [portOf('p', 'b'), el('b', 'box', 'B', { parent: 'p' }), portOf('q', 'b')], { positions: { b: { x: 40, y: 40 }, p: { x: 28, y: 60 }, q: { x: 28, y: 100 } }, attached: { q: 'b', p: 'b' } }],
      ['two boxes inside each other, which are no ports', [el('a', 'box', 'A', { parent: 'b' }), el('b', 'box', 'B', { parent: 'a' }), portOf('p', 'a')], {}],
    ] as [string, object[], object][]
  ).flatMap(([why, objects, view]) =>
    (['workspaceBrought', 'checkpointLoaded'] as const).map((type) => ({
      why: `a load of ${why} (${type})`,
      workspace: played(),
      event: { type, ...(type === 'checkpointLoaded' && { tutorial: 'c4', module: 1 }), workspace: { model: { objects, connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [], ...view }] } } as unknown as WorkspaceEvent,
    })),
  ),
  { why: 'a load of a SysML origin at a place between two members', workspace: played(), event: broughtWith(played(added('landscape', 'box', 'P', { details: { sysml: { metaclass: 'PartDefinition' } } })), 'P', 'sysml', { origin: { source: 's1', path: [1.5] } }) },
]

/** A SysML text of one part definition imported onto a view, its box placed there. */
const textOnto = (view: string): WorkspaceEvent =>
  ({
    type: 'diagramImported',
    view,
    diagram: {
      level: 'context',
      elements: [{ id: 't0', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition', origin: { source: 's1', path: [0], qualifiedName: 'Vehicle' } } }],
      relationships: [],
      sysmlSource: { id: 's1', text: 'package Vehicles {\n    part def Vehicle;\n}\n' },
    },
    places: { t0: { x: 600, y: 40 } },
  }) as WorkspaceEvent
/** A box A on the Overview and a copy of the Overview, Copy, with A on it; then these. */
const copied = (...more: ((ws: Workspace) => object[])[]): Workspace => {
  let ws = played(added('landscape', 'softwareSystem', 'A'), { type: 'viewAdded', view: 'landscape', name: 'Copy', copy: true })
  for (const make of more) ws = make(ws).reduce((w: Workspace, e) => applyEvent(w, e as WorkspaceEvent), ws)
  return ws
}
const copyOf = (ws: Workspace) => ws.views.find((v) => v.name === 'Copy')!.id
/** The layout a text imported onto Copy keeps: the views beside it that are written as SysML's and those that are not. */
const lastView = (ws: Workspace) => ws.views.at(-1)!.id
const textCase = (why: string, ws: Workspace): Crafted => ({ why, workspace: ws, event: textOnto(copyOf(ws)) })
const TEXTS_CRAFTED: Crafted[] = [
  (() => {
    // The tank's line to the port the engine has from its definition: written as the engine's.
    const ws = engines(typed('Engine'), (w) => [{ type: 'connected', view: `inside-${idOf(w, 'Car')}`, from: idOf(w, 'tank'), to: `${idOf(w, 'engine')}__${idOf(w, 'intake')}` }])
    return { why: 'a text onto a view with a line to an inherited port', workspace: ws, event: textOnto(`inside-${idOf(ws, 'Car')}`) }
  })(),
  textCase(
    'a text onto a view beside a flow drawn as SysML',
    copied(
      () => [{ type: 'flowAdded', view: 'landscape', name: 'Flow' }],
      (ws) => [
        { type: 'objectPlaced', view: lastView(ws), object: idOf(ws, 'A') },
        { type: 'viewNotationSet', view: lastView(ws), notation: 'sysmlGeneral' },
      ],
    ),
  ),
  textCase(
    'a text onto a view beside a System Context drawn as SysML',
    copied(
      (ws) => [{ type: 'contextViewAdded', object: idOf(ws, 'A') }],
      (ws) => [
        { type: 'viewRenamed', view: lastView(ws), name: 'Around A' },
        { type: 'viewNotationSet', view: lastView(ws), notation: 'sysmlGeneral' },
      ],
    ),
  ),
]

/** A diagram imported of one box kept as drawn (J181), its drawing of these figures and more. */
const drawnOf = (parts: unknown, more: object = {}): WorkspaceEvent => imported('landscape', [el('d', 'box', 'Drawn', { svg: { width: 120, height: 80, parts, ...more } })])
const ellipse = (more: object = {}) => ({ type: 'ellipse', cx: 1, cy: 1, rx: 1, ry: 1, ...more })
const text = (more: object = {}) => ({ type: 'text', x: 1, y: 1, text: 'x', size: 9, ...more })
const image = (href: string, more: object = {}) => ({ type: 'image', x: 0, y: 0, width: 1, height: 1, href, ...more })
const DRAWINGS_CRAFTED: Crafted[] = [
  ...[1_000_000, 1_000_001].map((length) => ({ why: `a path of ${length} letters, all but one a space that is two bytes`, workspace: played(), event: drawnOf([{ type: 'path', d: `M${'\u00a0'.repeat(length - 1)}` }]) })),
  ...[100_000, 100_001].map((length) => ({ why: `a text of ${length} letters of two bytes each`, workspace: played(), event: drawnOf([text({ text: 'é'.repeat(length) })]) })),
  ...[20_000, 20_001].map((count) => ({ why: `a drawing of ${count} figures`, workspace: played(), event: drawnOf(Array.from({ length: count }, () => ellipse())) })),
  ...['#fff8', '#a1b2c3', '#A1B2C3d4', 'abcdefghijklmnopqrst', 'abcdefghijklmnopqrstu', 'ab', 'red1', '#ggg', '#12'].map((colour) => ({ why: `a colour ${colour}`, workspace: played(), event: drawnOf([ellipse({ fill: colour })]) })),
  ...['M0 0 X1', 'M 1e2 2E1 l-1+2', 'M0\t0\n1\u20281\ufeff', 'M0 0 #'].map((d) => ({ why: `a path ${JSON.stringify(d)}`, workspace: played(), event: drawnOf([{ type: 'path', d }]) })),
  ...['data:image/png;base64,ab+/cd==', 'data:image/png;base64,ab-cd', 'data:image/png;base64,ab/c', 'data:image/png;base64,ab+c', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/bmp;base64,AA==', 'data:image/png;AA==', 'data:text/plain;base64,AA==', 'data:image/png;base64,', 'data:image/jpeg;base64,AA=A'].map((href) => ({ why: `an image at ${href}`, workspace: played(), event: drawnOf([image(href)]) })),
  ...[-0.5, 0, 1, 1.01].map((opacity) => ({ why: `figures at an opacity of ${opacity}`, workspace: played(), event: drawnOf([text({ opacity }), image('data:image/png;base64,AA==', { opacity })]) })),
  { why: 'a text at an opacity out of range', workspace: played(), event: drawnOf([text({ opacity: -1 })]) },
  { why: 'an image at an opacity out of range', workspace: played(), event: drawnOf([image('data:image/png;base64,AA==', { opacity: 3 })]) },
  { why: 'a text with paint it does not read', workspace: played(), event: drawnOf([text({ stroke: 'no;colour', fill: '#1', dash: 'wavy', strokeWidth: -2 })]) },
  { why: 'a path dotted', workspace: played(), event: drawnOf([{ type: 'path', d: 'M0 0', dash: 'dotted', strokeWidth: 0 }]) },
  { why: 'a path filled with no colour', workspace: played(), event: drawnOf([{ type: 'path', d: 'M0 0', fill: 'red;' }]) },
  { why: 'an ellipse of a negative radius across', workspace: played(), event: drawnOf([ellipse({ rx: -1 })]) },
  { why: 'an ellipse of a negative radius down', workspace: played(), event: drawnOf([ellipse({ ry: -1 })]) },
  { why: 'an ellipse with no radius down', workspace: played(), event: drawnOf([ellipse({ ry: undefined })]) },
  { why: 'an ellipse of no radius', workspace: played(), event: drawnOf([ellipse({ rx: 0, ry: 0, cx: -3, cy: -4 })]) },
  { why: 'an ellipse dashed', workspace: played(), event: drawnOf([ellipse({ dash: 'dashed' })]) },
  { why: 'an ellipse with dashes neither dashed nor dotted', workspace: played(), event: drawnOf([ellipse({ dash: 'long' })]) },
  { why: 'a text with no place down', workspace: played(), event: drawnOf([text({ y: 'x' })]) },
  { why: 'a text of a negative width', workspace: played(), event: drawnOf([text({ width: -1 })]) },
  { why: 'a text lined up right, no wider than nothing', workspace: played(), event: drawnOf([text({ align: 'right', width: 0 })]) },
  { why: 'a text lined up left', workspace: played(), event: drawnOf([text({ align: 'left', colour: 'Blue' })]) },
  { why: 'an image of no height', workspace: played(), event: drawnOf([image('data:image/png;base64,AA==', { height: -1 })]) },
  { why: 'an image with no place across', workspace: played(), event: drawnOf([image('data:image/png;base64,AA==', { x: null })]) },
  { why: 'a figure that is a number', workspace: played(), event: drawnOf([3]) },
  { why: 'a drawing of no height', workspace: played(), event: drawnOf([], { height: -1 }) },
  { why: 'a drawing of no figures and no size', workspace: played(), event: drawnOf([], { width: 0, height: 0 }) },
  { why: 'a drawing whose size is no number', workspace: played(), event: drawnOf([], { width: '1' }) },
  { why: 'a figure of no type', workspace: played(), event: drawnOf([{ d: 'M0 0' }]) },
  { why: 'a box kept as drawn brought in a workspace', workspace: played(), event: { type: 'workspaceBrought', workspace: { ...classA(), model: { ...classA().model, objects: classA().model.objects.map((o) => ({ ...o, svg: { width: 1, height: 1, parts: [ellipse()] }, drawnText: true })) } } } as WorkspaceEvent },
  { why: 'a box kept as drawn badly brought in a workspace', workspace: played(), event: { type: 'workspaceBrought', workspace: { ...classA(), model: { ...classA().model, objects: classA().model.objects.map((o) => ({ ...o, svg: { width: 1, height: 1, parts: [ellipse({ rx: -1 })] } })) } } } as WorkspaceEvent },
  { why: 'a box kept as drawn among others, its text a drawing\'s', workspace: played(added('landscape', 'box', 'Old')), event: imported('landscape', [el('a', 'box', 'A'), el('d', 'box', 'Drawn', { svg: { width: 50, height: 40, parts: [ellipse()] }, drawnText: true })], [{ from: 'a', to: 'd' }]) },
]

export const CRAFTED: Crafted[] = [
  {
    why: 'an added view of no SysML moved into a box: only SysML views move',
    workspace: played(added('landscape', 'softwareSystem', 'Shop'), added('landscape', 'box', 'Other'), { type: 'viewAdded', view: 'inside-Shop', name: 'Runtime' }),
    event: { type: 'viewMoved', view: 'view-1', into: 'Other' } as WorkspaceEvent,
  },
  {
    why: 'a meaning taken off an entry named as what every object has, which has none',
    workspace: played(),
    event: { type: 'keyMeaningSet', entry: 'toString', label: '' } as WorkspaceEvent,
  },
  {
    why: 'a meaning of the entry __proto__, kept as any other',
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
    why: 'a deployment diagram with a boundary: a box with its members inside, and the lines to it (J91)',
    workspace: played(),
    event: imported('landscape', [el('n', 'deploymentNode', 'Cluster'), el('api', 'container', 'API', { inside: 'n' }), el('e', 'deploymentNode', 'Edge')], [{ from: 'e', to: 'B', label: 'enters' }, { from: 'api', to: 'B' }], {
      level: 'deployment',
      boundary: { id: 'B', kind: 'softwareSystem', name: 'Cloud', members: ['n'] },
    }),
  },
  {
    why: 'a deployment diagram whose boundary is the box the open view is inside: that box, what stands outside it beside it (J91)',
    workspace: played(added('landscape', 'softwareSystem', 'Cloud'), added('inside-Cloud', 'container', 'API')),
    event: imported('inside-Cloud', [el('n', 'deploymentNode', 'Cluster'), el('api', 'container', 'API', { inside: 'n' }), el('e', 'deploymentNode', 'Edge')], [{ from: 'e', to: 'B' }, { from: 'B', to: 'B', label: 'itself' }, { from: 'api', to: 'e' }], {
      level: 'deployment',
      boundary: { id: 'B', kind: 'softwareSystem', name: 'Shop', members: ['n'] },
    }),
  },
  {
    why: 'a box deployed in two nodes of a file, with a part in each: each part once (J91)',
    workspace: played(added('landscape', 'container', 'API')),
    event: {
      ...imported(
        'landscape',
        [el('n', 'deploymentNode', 'N'), el('m', 'deploymentNode', 'M'), el('a', 'container', 'API', { inside: 'n' }), el('b', 'container', 'API', { inside: 'm' }), el('c', 'component', 'C', { inside: 'a' }), el('d', 'component', 'D', { inside: 'b' })],
        [{ from: 'c', to: 'd' }],
        { level: 'deployment' },
      ),
      inside: { c: { x: 440, y: 40 } },
    } as WorkspaceEvent,
  },
  {
    why: 'a UML deployment diagram: its boxes, its lines and the view are UML, a port on its border, notes on a box and on an instance (J187)',
    workspace: played(added('landscape', 'container', 'API')),
    event: imported(
      'landscape',
      [
        el('n', 'deploymentNode', 'Server', { shape: 'cube', instances: '3', uml: { metaclass: 'Node', stereotypes: ['Ubuntu'] } }),
        el('war', 'box', 'shop.war', { inside: 'n', uml: { metaclass: 'Artifact' } }),
        el('on', 'box', 'Runs twice', { inside: 'n', shape: 'stickyNote', attachedTo: 'api' }),
        el('api', 'container', 'API', { inside: 'n' }),
        el('orders', 'component', 'Orders', { inside: 'n', uml: { metaclass: 'Component' } }),
        el('p', 'box', 'http', { inside: 'n', attachedTo: 'orders', uml: { metaclass: 'Port' } }),
        el('q', 'box', 'jdbc', { attachedTo: 'orders', uml: { metaclass: 'Port' } }),
        el('t', 'container', 'Rows', { inside: 'n', shape: 'table', columns: [{ name: 'id', type: 'int' }], icons: ['postgresql'] }),
        el('db', 'deploymentNode', 'DB', { uml: { metaclass: 'Node' } }),
        el('nightly', 'box', 'Nightly', { shape: 'stickyNote', attachedTo: 'db', fill: 'yellow' }),
      ],
      [
        { from: 'war', to: 'n', uml: { metaclass: 'Deployment' } },
        { from: 'n', to: 'db', label: 'JDBC', uml: { metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: ' * ' } } },
        { from: 'n', to: 'db', label: 'JDBC', uml: { metaclass: 'Dependency' } },
        { from: 'n', to: 'db', label: 'JDBC', uml: { metaclass: 'CommunicationPath', target: { multiplicity: '*' }, source: { multiplicity: '1' } } },
        { from: 'n', to: 'db', label: 'JDBC' },
        { from: 'db', to: 'db', label: 'vacuums' },
        { from: 'q', to: 'api' },
      ],
      { level: 'deployment', notation: 'umlDeployment', frames: [{ id: 'g1', name: 'Zone', members: ['n', 'db'], style: 'awsRegion' }] },
    ),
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
    why: 'a deployment diagram onto a flow brings its boxes as any other, an instance inside its node (J91)',
    workspace: played(added('landscape', 'container', 'API'), { type: 'flowAdded', view: 'landscape', name: 'Checkout' }),
    event: imported('view-1', [el('n', 'deploymentNode', 'N'), el('m', 'deploymentNode', 'M'), el('a', 'container', 'API', { inside: 'n' })], [{ from: 'n', to: 'm', label: 'asks' }, { from: 'a', to: 'm' }], { level: 'deployment' }),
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
  // Ports on a box that stands in or on them, as PlantUML's reader made them once: on nothing, in old logs.
  ...(
    [
      ['a port on a box inside it', [stuckPort('p', 'b'), el('b', 'box', 'B', { inside: 'p' }), stuckPort('q', 'b')]],
      ['two ports on each other', [stuckPort('p', 'q'), stuckPort('q', 'p'), el('b', 'box', 'B', { inside: 'q' })]],
      ['a port on a box far inside it', [stuckPort('p', 'c', { inside: 'o' }), el('o', 'box', 'O'), el('b', 'box', 'B', { inside: 'p' }), el('c', 'box', 'C', { inside: 'b' })]],
      ['a port of SysML on a part inside it', [el('p', 'box', 'P', { attachedTo: 'b', sysml: { metaclass: 'PortUsage' } }), el('b', 'box', 'B', { inside: 'p', sysml: { metaclass: 'PartUsage' } })]],
      ['a port on a port on a box inside the first, and one that is no way round', [stuckPort('p', 'q'), stuckPort('q', 'b'), el('b', 'box', 'B', { inside: 'p' }), el('c', 'box', 'C'), stuckPort('r', 'c')]],
    ] as [string, object[]][]
  ).map(([why, elements]) => ({ why: `${why}: it stands on nothing, and all the boxes come in`, workspace: played(added('landscape', 'box', 'A')), event: imported('landscape', elements, [{ from: 'b', to: 'p' }]) })),
  {
    why: 'an interaction naming a lifeline of the diagram twice, the second a value lifeline: one object in the reference, both drawn as values',
    workspace: ordered(),
    event: {
      type: 'diagramImported',
      view: 'view-1',
      diagram: { level: 'context', elements: [el('p0', 'box', 'A'), el('p1', 'box', ' A '), el('p2', 'box', 'C')], relationships: [], interaction: { lifelines: [{ object: 'p0' }, { object: 'p1', timeline: 'value' }, { object: 'p2' }], fragments: [] } },
    } as WorkspaceEvent,
  },
  {
    why: 'an interaction onto a view of none naming one box twice by names alike after trimming, the first a value lifeline',
    workspace: played(added('landscape', 'box', 'Shop'), added('landscape', 'box', 'Bank')),
    event: {
      type: 'diagramImported',
      view: 'landscape',
      diagram: { level: 'context', elements: [el('p0', 'person', ' Bank ', {}), el('p1', 'person', 'Bank'), el('p2', 'person', 'Shop')], relationships: [], interaction: { lifelines: [{ object: 'p0', timeline: 'value' }, { object: 'p1' }, { object: 'p2' }], fragments: [] } },
    } as WorkspaceEvent,
  },
  (() => {
    // A checkpoint the same as the workspace but for the order of the keys of a box's UML data,
    // which the core keeps as the model writes it: the same workspace, no change (#111).
    const ws = played(added('landscape', 'box', 'A', { details: { uml: { metaclass: 'Class', isAbstract: true } } }))
    const snapshot = structuredClone(ws) as Workspace
    const box = snapshot.model.objects[0]!
    box.uml = Object.fromEntries(Object.entries(box.uml!).reverse()) as typeof box.uml
    return { why: 'a checkpoint like the workspace but for the order of the keys of UML data', workspace: ws, event: { type: 'checkpointLoaded', tutorial: 'c4', module: 1, workspace: snapshot } as WorkspaceEvent }
  })(),
  // Events a later version wrote, or none: the reference's switch passes them over.
  { why: 'an event of a kind no version of the model knows', workspace: ordered(), event: { type: 'later', view: 'view-1' } as unknown as WorkspaceEvent },
  { why: 'an event whose type is no text', workspace: ordered(), event: { type: 5 } as unknown as WorkspaceEvent },
  { why: 'an event without a type', workspace: ordered(), event: { view: 'view-1' } as unknown as WorkspaceEvent },
  ...SYSML_CRAFTED,
  ...LOADS_CRAFTED,
  ...DRAWINGS_CRAFTED,
  ...TEXTS_CRAFTED,
]
