import {
  CARD,
  CARD_GAP,
  STICKY_NOTE,
  cardSize,
  drawioReportText,
  excalidrawReportText,
  importedLines,
  interactionNotation,
  isPort,
  ownOf,
  ownSize,
  tableOf,
  textReportText,
  xmiReportText,
} from '@drillgram/model'
import type { Diagram, ModelObject, Point, Size, WorkspaceEvent } from '@drillgram/model'
import type { SysmlFile } from '@drillgram/model/sysml-text'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import type { CardText } from '../components/canvas/cardRoom'
import { placeBlock } from '../components/canvas/blockPlace'
import type { Box } from '../components/canvas/geometry'
import { clearOfCards } from '../components/canvas/notes'
import { drawnPlaces, placesInside } from '../lib/drawnPlaces'
import { laidOut } from '../lib/laidOut'
import { sysmlPlaces } from '../lib/sysmlPlaces'
import type { SysmlArrange } from '../lib/sysmlPlaces'
import { sysmlViewPlaces } from '../lib/sysmlViewPlaces'
import type { LabelSize } from '../scene/frames'
import type { CardRoom } from './boxes'
import { SNAP_GRID } from './places'
import type { Opened } from './places'
import type { Readers } from './readers'

// Import (#114): a diagram written as text, or another tool's file, comes onto the open view as one
// change, with or without a page. The layout engine lays it out on its own first (as "Arrange"),
// and the block goes right of the cards that are there, on the first free place. The editor and a
// session with no tab bring a file the same way; what differs is theirs (`Importing`).

type Places = Readonly<Record<string, Point & Partial<Size>>>

/** What an import works with: the session's open view and what the client has. */
export interface Importing {
  opened: () => Opened
  /** The workspace as stored, to tell whether a change took. */
  stored: () => unknown
  /** The change made: with a signal, as the agent's, answering whether it was saved. */
  apply: (event: WorkspaceEvent, signal?: AbortSignal) => Promise<boolean> | void
  /** Open another view: a sequence diagram of its own that the import made. */
  navigate: (viewId: string) => Promise<unknown>
  cardRoom: CardRoom
  /** Whether a card's text shows whole in a size; none: when its room fits in it. */
  cardFits?: (card: CardText, size: Size) => boolean
  labelSize: LabelSize
  engine: () => LayoutEngine | undefined
  arrange: (request: ArrangeRequest, signal?: AbortSignal) => Promise<ArrangeResponse>
  readers: Readers
  /** The cards that came onto the open view, for a screen to show them. */
  shown?: (ids: string[]) => void
}

/** Whether a card's text shows whole at a size, by the room it needs (`cardRoom`). */
export const fitsInRoom = (cardRoom: CardRoom) => (card: CardText, size: Size) => {
  const room = cardRoom(card)
  return room.width <= size.width && room.height <= size.height
}

/**
 * A sequence diagram read from a file (J107): into the one that is open, else into a sequence
 * diagram of its own beside the open view, which opens (#42), as from any view a person expects.
 */
async function bringInteraction(at: Importing, diagram: Diagram, signal?: AbortSignal) {
  const was = at.stored()
  const { workspace, view } = at.opened()
  const before = new Set(workspace.views.map((v) => v.id))
  // The interaction the open view draws: when the import goes into it, it stays open, though the
  // interactions the file's refs name come as sequence diagrams of their own beside it (#43).
  const open = view.interaction
  const drawnBefore = open === undefined ? undefined : ownOf(workspace.interactions, open)
  signal?.throwIfAborted()
  const saved = at.apply({ type: 'diagramImported', view: view.id, diagram }, signal)
  if (at.stored() === was) throw new Error('Nothing of this sequence diagram could be brought here.')
  const now = at.opened().workspace
  const into = open !== undefined && ownOf(now.interactions, open) !== drawnBefore
  const made = into ? undefined : now.views.find((v) => !before.has(v.id) && v.interaction !== undefined)
  if (made) await at.navigate(made.id)
  if (saved && !(await saved)) throw new Error('Drillgram could not save the imported diagram.')
}

/** A diagram brought onto the open view: at the places given, else as the file draws it, else laid out. */
export async function bringDiagram(
  at: Importing,
  diagram: Diagram,
  signal?: AbortSignal,
  given: Places = {},
  /** Where the elements inside others go, each on the view inside the one it stands in (SysML's import, J141). */
  inside: Places = {},
) {
  // A sequence diagram (J107) goes into the one that is open: its participants are boxes, its messages its own.
  if (diagram.interaction) return bringInteraction(at, diagram, signal)
  // A file that draws its boxes (a drawing of Excalidraw, a Miro board: J180, J67) comes in as it
  // is drawn: each card where it stands and as large, unless the caller places them itself. The
  // places go with the change; the layout itself is the file's, not the workspace's.
  // Its places are the drawing: where its shapes lie on each other (a text over a box's edge, a
  // box's shadow) they stay so; nothing is spread or moved apart.
  const drawing = diagram.layout !== undefined && Object.keys(given).length === 0 && Object.keys(inside).length === 0
  if (drawing) ({ given, inside } = drawnPlaces(diagram))
  if (diagram.layout) {
    const { layout: _drawn, ...rest } = diagram
    diagram = rest
  }
  const asked = at.opened()
  // What comes onto this diagram: the elements that stand inside no other of the file (a
  // flowchart's subgraphs hold the rest, each on the diagram inside its box).
  const onDiagram = diagram.elements.filter((element) => element.inside === undefined)
  // Sticky notes are no part of the layout (J69): they come after it, made clear of the cards.
  const noteElements = onDiagram.filter((element) => element.shape === 'stickyNote')
  // A port stands on its box (J109): where the file has it, else the model puts it on the side its
  // connectors go to (#44), never in a row of cards nor laid out as one.
  const portOnBox = (element: Diagram['elements'][number]) => element.attachedTo !== undefined && isPort(element)
  const cardElements = onDiagram.filter((element) => element.shape !== 'stickyNote' && !(portOnBox(element) && ownOf(given, element.id) === undefined))
  const inFile = new Set(cardElements.map((element) => element.id))
  const boxOfPort = new Map(onDiagram.flatMap((element) => (portOnBox(element) && !inFile.has(element.id) ? [[element.id, element.attachedTo!] as const] : [])))
  // Where the file had them (XMI's layout, J114), spread as far as the cards need; those it has no
  // place for in a row under them. The layout engine arranges a file with no layout.
  const sized = await sizedByFile(at, cardElements, given)
  signal?.throwIfAborted()
  // A note the file places (a drawing's, J180) goes where it is, with the cards; it is no reason to
  // spread them. Nor is what is kept as drawn (J181): an underline lies under its text, as drawn.
  // Nor is anything of a drawing.
  const placedNotes = noteElements.filter((element) => ownOf(given, element.id) !== undefined)
  const placed = laidOut(
    [...cardElements, ...placedNotes].map((element) => element.id),
    sized.places,
    new Set([...cardElements, ...placedNotes].flatMap((element) => (drawing || element.attachedTo !== undefined || element.shape === 'stickyNote' || element.svg !== undefined ? [element.id] : []))),
  )
  let laid = placed ?? cardElements.map((element, i) => ({
    id: element.id,
    x: (i % 4) * (CARD.width + 100),
    y: Math.floor(i / 4) * (CARD.height + 60),
    ...CARD,
  }))
  if (!placed && laid.length > 1 && at.engine()) {
    try {
      const answer = await at.arrange({
        cards: laid,
        // The lines as the diagram will draw them: one level up, one per pair of boxes and way
        // round for what is inside them, with what it says (J15, J81).
        // A line to a port is one to its box.
        connections: importedLines(asked.workspace, asked.view.id, diagram)
          .map((line) => ({ ...line, from: boxOfPort.get(line.from) ?? line.from, to: boxOfPort.get(line.to) ?? line.to }))
          .filter((line, index, all) => inFile.has(line.from) && inFile.has(line.to) && line.from !== line.to && all.findIndex((one) => one.from === line.from && one.to === line.to) === index)
          .map((line) => ({ from: line.from, to: line.to, label: line.label ? at.labelSize(line.label) : undefined })),
      }, signal)
      laid = answer.cards.map((card) => ({ ...card, ...CARD }))
    } catch (error) {
      signal?.throwIfAborted()
      // The grid then: the diagram still comes in.
      console.warn('The layout engine could not lay out the imported diagram:', error)
    }
  }
  const { view } = at.opened()
  const staying = Object.entries(view.positions).map(([id, p]) => ({ ...p, ...cardSize(view, id) }))
  const left = laid.length > 0 ? Math.min(...laid.map((card) => card.x)) : 0
  const top = laid.length > 0 ? Math.min(...laid.map((card) => card.y)) : 0
  const start =
    staying.length === 0
      ? { x: 40, y: 40 }
      : {
          x: Math.max(...staying.map((card) => card.x + card.width)) + 4 * CARD_GAP,
          y: Math.min(...staying.map((card) => card.y)),
        }
  const shifted = laid.map((card) => ({ ...card, x: card.x - left + start.x, y: card.y - top + start.y }))
  const by = placeBlock(shifted, staying, CARD_GAP, SNAP_GRID) ?? { x: 0, y: 0 }
  const cardsNow = shifted.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
  // A note stuck on a card lies over its top right corner, as on a board; a loose one goes in a
  // row under the cards, clear of them.
  const under = cardsNow.length > 0 ? Math.max(...cardsNow.map((card) => card.y + card.height)) + 2 * CARD_GAP : start.y
  const from = cardsNow.length > 0 ? Math.min(...cardsNow.map((card) => card.x)) : start.x
  let row = 0
  const onCards: (Box & { id: string })[] = []
  const looseNotes: (Box & { id: string })[] = []
  for (const element of noteElements) {
    if (placed && placedNotes.includes(element)) continue
    const on = cardsNow.find((card) => card.id === element.attachedTo)
    if (on) onCards.push({ id: element.id, x: on.x + on.width - STICKY_NOTE.width / 2, y: on.y - STICKY_NOTE.height / 2, ...STICKY_NOTE })
    else looseNotes.push({ id: element.id, x: from + row++ * (STICKY_NOTE.width + CARD_GAP), y: under, ...STICKY_NOTE })
  }
  const notesNow = [...onCards, ...clearOfCards([...cardsNow, ...staying], looseNotes, CARD_GAP, SNAP_GRID)]
  // A card the file gives a size keeps it (#43).
  const places = Object.fromEntries([...cardsNow, ...notesNow].map((card) => [card.id, { x: card.x, y: card.y, ...(sized.kept.has(card.id) && { width: card.width, height: card.height }) }]))
  const now = at.opened()
  if (now.workspace !== asked.workspace || now.view.id !== asked.view.id) {
    throw new Error('The diagram changed meanwhile. Import it again.')
  }
  const before = new Set(Object.keys(now.view.positions))
  const was = at.stored()
  signal?.throwIfAborted()
  const saved = at.apply(
    {
      type: 'diagramImported',
      view: now.view.id,
      diagram,
      places,
      ...(Object.keys(inside).length > 0 && { inside: { ...inside } }),
      ...(drawing && { asDrawn: true as const }),
    },
    signal,
  )
  if (at.stored() === was) {
    throw new Error(
      'Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.',
    )
  }
  const shown = Object.keys(at.opened().view.positions).filter((id) => !before.has(id))
  if (shown.length > 0) at.shown?.(shown)
  if (saved && !(await saved)) throw new Error('Drillgram could not save the imported diagram.')
}

/**
 * The places a file gives its cards with the sizes it gives them (XMI's layout, #43; a drawing, J180):
 * a card is as large as the file says, but never smaller than its text needs (`cardFits`, else
 * `cardRoom`), as a card resized by hand (J68); one that has a size of its own (a port, a sticky
 * note, a pseudostate, a control node) keeps that. `kept`: the cards whose size the file gives,
 * which the import keeps.
 */
async function sizedByFile(
  at: Importing,
  elements: readonly Diagram['elements'][number][],
  given: Places,
): Promise<{ places: Record<string, Point & Partial<Size>>; kept: Set<string> }> {
  const cardFits = at.cardFits ?? fitsInRoom(at.cardRoom)
  const kept = new Set<string>()
  const byId = new Map(elements.map((element) => [element.id, element]))
  const places: Record<string, Point & Partial<Size>> = tableOf({})
  // Each text measured in the page: a few at a time, so that a large file never holds the page up
  // (docs/agents/design.md; J180: 6,000 boxes of a drawing). The same text in the same size is measured once.
  const measured = new Map<string, Point & Size>()
  let probes = 0
  for (const [id, place] of Object.entries(given)) {
    const element = byId.get(id)
    if (!element || place.width === undefined || place.height === undefined || ownSize(element)) {
      places[id] = place
      continue
    }
    // Kept as drawn (J181): as large as its figures, which have no text of ours to make room for.
    if (element.svg !== undefined) {
      kept.add(id)
      places[id] = place
      continue
    }
    const { name, kind, description, technology, external, shape, columns, uml } = element
    const text = { name, kind, description, technology, external, shape, columns, uml, icons: 0 }
    kept.add(id)
    const key = JSON.stringify([text, place.width, place.height])
    let size = measured.get(key)
    if (!size) {
      if (++probes % 50 === 0) await new Promise((resolve) => setTimeout(resolve))
      // As the file draws it where its text shows whole there (a small box of a drawing, J180).
      const room = cardFits(text, { width: place.width, height: place.height }) ? { width: place.width, height: place.height } : at.cardRoom(text)
      size = { x: 0, y: 0, width: Math.max(place.width, room.width), height: Math.max(place.height, room.height) }
      measured.set(key, size)
    }
    // A text on its own has no outline: grown, it grows round its middle, so its words stay where
    // they were drawn (an underline kept as drawn stays under them, J181).
    const [dx, dy] = shape === 'text' ? [(size.width - place.width) / 2, (size.height - place.height) / 2] : [0, 0]
    places[id] = { x: place.x - dx, y: place.y - dy, width: size.width, height: size.height }
  }
  return { places, kept }
}

/**
 * Import XMI (J114): read (the open sequence diagram takes the file's interaction), brought as any
 * diagram, at the file's places when it has them. Says in words what was read and what left out.
 */
export async function bringXmi(at: Importing, text: string, signal?: AbortSignal): Promise<string> {
  const read = await at.readers.xmi(text, interactionNotation(at.opened().view) === 'umlSequence')
  signal?.throwIfAborted()
  // What stands in a package goes on the view inside it, where the file draws it there, as large as
  // its text needs at least.
  const inside = await sizedByFile(at, read.diagram.elements, placesInside(read.diagram.elements, read.inside ?? {}))
  signal?.throwIfAborted()
  await bringDiagram(at, read.diagram, signal, read.places, inside.places)
  return xmiReportText(read.report)
}

/** Import PlantUML (J187): brought as any diagram (a sequence diagram as one of its own), laid out by the engine. */
export async function bringPlantUml(at: Importing, text: string, signal?: AbortSignal): Promise<string> {
  const read = await at.readers.plantUml(text)
  signal?.throwIfAborted()
  await bringDiagram(at, read.diagram, signal)
  return textReportText(read)
}

/** Import an Excalidraw drawing (J180): brought as any diagram at the drawing's places. */
export async function bringExcalidraw(at: Importing, text: string, signal?: AbortSignal): Promise<string> {
  const read = await at.readers.excalidraw(text)
  signal?.throwIfAborted()
  await bringDiagram(at, read.diagram, signal)
  return excalidrawReportText(read)
}

/** Import a draw.io diagram (J182): its first page brought as any diagram at its places. */
export async function bringDrawio(at: Importing, text: string, signal?: AbortSignal): Promise<string> {
  const read = await at.readers.drawio(text)
  signal?.throwIfAborted()
  await bringDiagram(at, read.diagram, signal)
  return drawioReportText(read)
}

/**
 * Import SysML v2 text (J141): every package a folder with what is in it on the view inside it;
 * each view's boxes where the text's layout annotation places them, the rest arranged by the layout
 * engine beside them (`sysmlPlaces`). One change. Throws with the line and the column where the
 * text does not read, and nothing comes in. Answers with the boxes it made. The files of a folder
 * (J150) come in the same way, as one model; where one does not read, the error names it. `leftOut`:
 * the headers' lines left out because a name of the text finds nothing, in words.
 */
export async function bringSysml(at: Importing, text: string | readonly SysmlFile[], signal?: AbortSignal): Promise<{ boxes: ModelObject[]; kept: number; leftOut: string[] }> {
  // The workspace's other texts: a filter of a view finds a name in them through the text's imports (#103).
  const context = (at.opened().workspace.sysmlSources ?? []).map((source) => source.text)
  const read = await at.readers.sysml(text, context)
  signal?.throwIfAborted()
  const { diagram } = read
  // The room each card's text needs, measured: a few cards at a time, so that a large file never
  // holds the page up (docs/agents/design.md).
  const rooms = new Map<string, Size>()
  for (const [index, element] of diagram.elements.entries()) {
    if (index > 0 && index % 20 === 0) await new Promise((resolve) => setTimeout(resolve))
    rooms.set(element.id, at.cardRoom({ name: element.name, kind: element.kind, ...(element.shape !== undefined && { shape: element.shape }), ...(element.sysml !== undefined && { sysml: element.sysml }), icons: 0 }))
  }
  signal?.throwIfAborted()
  const sizeOf = (element: Diagram['elements'][number]) => rooms.get(element.id) ?? CARD
  const arrange: SysmlArrange = async (cards, lines) => {
    try {
      return (await at.arrange({ cards, connections: lines }, signal)).cards
    } catch (error) {
      signal?.throwIfAborted()
      // A grid then: the file still comes in.
      console.warn('The layout engine could not lay out the imported SysML:', error)
      return cards.map((card, i) => ({ ...card, x: (i % 4) * (CARD.width + 100), y: Math.floor(i / 4) * (CARD.height + 60) }))
    }
  }
  const places = await sysmlPlaces(diagram, read.places, sizeOf, arrange)
  // SysML's views (SysML 8/10): the boxes each exposes, placed on it the same way.
  const sysmlViews = await sysmlViewPlaces(diagram, sizeOf, arrange)
  if (sysmlViews !== undefined) diagram.sysmlViews = sysmlViews
  signal?.throwIfAborted()
  const top = new Set(diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(places).filter(([id]) => top.has(id) === onTop))
  const before = at.opened().workspace.model.objects.length
  await bringDiagram(at, diagram, signal, pick(true), pick(false))
  return { boxes: at.opened().workspace.model.objects.slice(before), kept: read.kept, leftOut: read.leftOut }
}
