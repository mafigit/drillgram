// The canvas's pure rules in the core (src/canvas/, #119), typed: where a fit puts the view, what a
// selection lights, where labels and the bar over a card go, what of the diagram is in sight. Each
// is named after the function of apps/web it is ported from (components/canvas/).

export interface CanvasPoint {
  x: number
  y: number
}
export interface CanvasSize {
  width: number
  height: number
}
export type CanvasBox = CanvasPoint & CanvasSize
/** Where the view is: a point (px, py) of the diagram stands at (px * zoom + x, py * zoom + y) on the canvas. */
export type Camera = CanvasPoint & { zoom: number }

/** The panels over the canvas and what a fit is to do beside them (`FitRoom` of canvas/fit.ts). */
export interface CanvasRoom {
  framed?: boolean
  corner?: CanvasSize
  minimap?: CanvasSize
  key?: CanvasSize
  controls?: CanvasSize
  above?: CanvasSize
  said?: number
  least?: number
  maxZoom?: number
  top?: boolean
  /** Of the cards given (by identity) or beside them. */
  focus?: readonly CanvasBox[]
  frames?: readonly CanvasBox[]
}
export type CanvasFit = Camera & { whole: boolean }

export type CanvasDirection = 'left' | 'right' | 'up' | 'down'
/** A line of the view and the cards at its ends. */
export interface CanvasLine {
  id: string
  from: string
  to: string
}
export interface CanvasFocus {
  cards: Set<string>
  edges: Set<string>
  flowing: Set<string>
}
export interface CanvasActedOn {
  id: string
  selected?: boolean
  leavable?: boolean
  draggable?: boolean
}

/** A line's label for the labels far out (`FarLabelInput` of canvas/farLabels.ts). */
export interface CanvasLabel {
  id: string
  text: string
  route: readonly CanvasPoint[]
  at: CanvasPoint
  keepOff?: readonly CanvasBox[]
}
export interface PlacedLabel {
  text: string
  at: CanvasPoint
}
export interface PlacedLabels {
  places: Map<string, PlacedLabel>
  waiting: Set<string>
}
export interface CanvasLabels {
  labels: readonly CanvasLabel[]
  obstacles: readonly CanvasBox[]
  room: CanvasBox
  font: number
  within?: CanvasBox
}

/** What the zoom makes of the sizes of text, px of the diagram (farLabels.ts, frameNames.ts, camera.ts). */
export interface ZoomSizes {
  /** A card says its name larger (`.is-far`). */
  far: boolean
  /** The labels of lines wait or are drawn larger (`.is-far-labels`). */
  farLabels: boolean
  label: number
  lit: number
  cardName: number
  boundaryName: number
  groupName: number
}

/** The numbers the rules work with (fit.ts, CanvasControls.vue, the props of Vue Flow). */
export interface CanvasConstants {
  titleRoom: number
  toolbarHeight: number
  minZoom: number
  minZoomNarrow: number
  maxZoom: number
  readableZoom: number
  zoomStep: number
  said: number
}

/** The core's canvas rules. What measures text (the labels) takes the client's measure for the runs no font of the core draws. */
export interface CoreCanvas<Measure> {
  constants(): CanvasConstants
  /** The room the toolbar takes at the bottom of a canvas this wide, and of that what covers cards (`toolbarRoom`, `coveredStrip`). */
  bottom(width: number): { toolbar: number; covered: number }
  placeFit(cards: readonly CanvasBox[], canvas: CanvasSize, room: CanvasRoom, beyond?: readonly CanvasBox[]): CanvasFit
  /** `viewShowing`; `drawn`: whether the labels are drawn at their own size however far out, none: they never wait. */
  viewShowing(o: { cards: readonly CanvasBox[]; canvas: CanvasSize; room: CanvasRoom; frames: readonly CanvasBox[]; labels: readonly CanvasBox[]; drawn?: boolean }): CanvasFit
  /** `getViewportForBounds` of Vue Flow, as `fitView` brings cards near (CanvasControls.vue `near`). */
  near(boxes: readonly CanvasBox[], canvas: CanvasSize, padding: { top: number; bottom: number; left: number; right: number }, limits: { min: number; max: number }): Camera
  nearestThatWay<T extends { box: CanvasBox }>(from: CanvasBox, cards: readonly T[], direction: CanvasDirection): T | undefined
  /** The card that takes Tab: `current` where it is there, else the first in reading order. */
  rovingCard(cards: readonly { id: string; box: CanvasBox }[], current?: string): string | undefined
  /** The buttons of a toolbar in the order they are drawn, and the one a key goes to from the button `at` (as given; -1: outside). */
  alongToolbar(buttons: readonly CanvasBox[], at: number, key: string): { order: number[]; to?: number }
  focusOf(o: { cards: readonly string[]; selected: readonly string[]; lines: readonly CanvasLine[]; attached?: Readonly<Record<string, string>>; played?: CanvasLine }): CanvasFocus
  leavingWith(cards: readonly CanvasActedOn[], id: string): string[]
  movingWith(cards: readonly CanvasActedOn[], id: string): string[]
  /** The cards a rubber band takes: those wholly in it (`getNodesInside`, `selectionMode` full). `band` in px of the canvas. */
  bandTakes(cards: readonly (CanvasBox & { id: string })[], band: CanvasBox, camera: Camera): string[]
  /** The band from where it began (a point of the diagram) to the pointer (px of the canvas). */
  bandBox(start: CanvasPoint, to: CanvasPoint, camera: Camera): CanvasBox
  /** A frame's name pressed (J79): the cards in it at any depth, after those selected where `besides` says so. */
  groupTakes(groups: readonly { id: string; name: string; members: readonly string[]; parent?: string }[], id: string, selected: readonly string[], besides: boolean): string[]
  /** A card pressed: alone, or with `several` added to the selection or taken out of it. */
  pressed(selected: readonly string[], id: string, several: boolean): string[]
  sizes(zoom: number): ZoomSizes
  shortLabel(text: string): string | undefined
  farLabels(o: CanvasLabels, measure: Measure): PlacedLabels | undefined
  litLabels(o: CanvasLabels, measure: Measure): PlacedLabels
  outOfTheWay(far: { font: number; places: ReadonlyMap<string, PlacedLabel> }, lit: { font: number; places: ReadonlyMap<string, PlacedLabel> }, measure: Measure): Map<string, PlacedLabel>
  pointedLabel(o: { label: CanvasLabel; lines?: readonly CanvasLabel[]; obstacles: readonly CanvasBox[]; room: CanvasBox; font: number; taken?: readonly CanvasBox[]; within?: CanvasBox }, measure: Measure): PlacedLabel | undefined
  boxOfPlace(place: PlacedLabel, font: number, measure: Measure): CanvasBox
  placeBeside(o: { card: CanvasBox; size: CanvasSize; cards: readonly CanvasBox[]; labels: readonly CanvasBox[]; own?: readonly CanvasBox[]; tools?: CanvasBox; panels: readonly CanvasBox[]; room: CanvasSize }): CanvasPoint | undefined
  placeDocked(o: { card: CanvasBox; size: CanvasSize; names: readonly CanvasBox[]; tools?: CanvasBox; covers: readonly CanvasBox[]; room: CanvasSize }): CanvasPoint | undefined
  /** Zoomed to `to`, or by the factor `by`, within the limits, about a point of the canvas (its middle unsaid), as Vue Flow does. */
  zoomed(camera: Camera, o: { to?: number; by?: number; at?: CanvasPoint; canvas: CanvasSize; min: number; max: number }): Camera
  panned(camera: Camera, by: CanvasPoint): Camera
  /** A box in the middle of the canvas, at the zoom there is. */
  centred(camera: Camera, box: CanvasBox, canvas: CanvasSize): Camera
  /** Whether each of these boxes is in sight (`inSight` of camera.ts). */
  inSight(boxes: readonly CanvasBox[], camera: Camera, canvas: CanvasSize, corner?: CanvasSize | null, framed?: boolean): boolean[]
  underKey(boxes: readonly CanvasBox[], camera: Camera, canvas: CanvasSize, key: CanvasSize): boolean[]
  onCanvas(boxes: readonly CanvasBox[], camera: Camera): CanvasBox[]
  panelsOver(panels: readonly CanvasBox[], camera: Camera): CanvasBox[]
  partShown(camera: Camera, canvas: CanvasSize): CanvasBox
  sameView(a: Camera, b: Camera): boolean
  minimapOf(o: { cards: number; cornerTaken: boolean; ownList: boolean; marks: number; fits: boolean }): { room: boolean; kept: boolean; shown: boolean }
}

type WirePlaces = [string, PlacedLabel][]

/**
 * The rules on the core's one function for them: `ask` runs a rule, `measured` one that measures
 * text, in the rounds of `text_layout`.
 */
export function canvasRules<Measure>(ask: <T>(rule: object) => T, measured: <T>(rule: object, measure: Measure) => T): CoreCanvas<Measure> {
  const roomOf = (cards: readonly CanvasBox[], room: CanvasRoom) => {
    if (!room.focus) return room
    // A card of the focus is known by its place among the cards: another box as large at the same place is none of it.
    const at = new Map(cards.map((card, index) => [card, index]))
    return { ...room, focus: room.focus.map((box) => at.get(box) ?? box) }
  }
  const placed = (answer: { places: WirePlaces; waiting: string[] }): PlacedLabels => ({ places: new Map(answer.places), waiting: new Set(answer.waiting) })
  const ofPlaces = (one: { font: number; places: ReadonlyMap<string, PlacedLabel> }) => ({ font: one.font, places: [...one.places] })
  return {
    constants: () => ask({ op: 'constants' }),
    bottom: (width) => ask({ op: 'bottom', width }),
    placeFit: (cards, canvas, room, beyond = []) => ask({ op: 'placeFit', cards, canvas, room: roomOf(cards, room), beyond }),
    viewShowing: ({ room, ...o }) => ask({ op: 'viewShowing', ...o, room: roomOf(o.cards, room) }),
    near: (boxes, canvas, padding, limits) => ask({ op: 'near', boxes, canvas, padding, ...limits }),
    nearestThatWay: (from, cards, direction) => {
      const at = ask<number | null>({ op: 'nearestThatWay', from, cards: cards.map((card) => card.box), direction })
      return at === null ? undefined : cards[at]
    },
    rovingCard: (cards, current) => ask<string | null>({ op: 'rovingCard', cards, current }) ?? undefined,
    alongToolbar: (buttons, at, key) => {
      const { order, to } = ask<{ order: number[]; to: number | null }>({ op: 'alongToolbar', buttons, ...(at >= 0 && { at }), key })
      return { order, ...(to !== null && { to }) }
    },
    focusOf: (o) => {
      const { cards, edges, flowing } = ask<Record<'cards' | 'edges' | 'flowing', string[]>>({ op: 'focusOf', ...o })
      return { cards: new Set(cards), edges: new Set(edges), flowing: new Set(flowing) }
    },
    leavingWith: (cards, id) => ask({ op: 'leavingWith', cards, id }),
    movingWith: (cards, id) => ask({ op: 'movingWith', cards, id }),
    bandTakes: (cards, band, camera) => ask({ op: 'bandTakes', cards, band, camera }),
    bandBox: (start, to, camera) => ask({ op: 'bandBox', start, to, camera }),
    groupTakes: (groups, id, selected, besides) => ask({ op: 'groupTakes', groups, id, selected, besides }),
    pressed: (selected, id, several) => ask({ op: 'pressed', selected, id, several }),
    sizes: (zoom) => ask({ op: 'sizes', zoom }),
    shortLabel: (text) => ask<string | null>({ op: 'shortLabel', text }) ?? undefined,
    farLabels: (o, measure) => {
      const answer = measured<{ places: WirePlaces; waiting: string[] } | null>({ op: 'farLabels', ...o }, measure)
      return answer === null ? undefined : placed(answer)
    },
    litLabels: (o, measure) => placed(measured({ op: 'litLabels', ...o }, measure)),
    outOfTheWay: (far, lit, measure) => new Map(measured<WirePlaces>({ op: 'outOfTheWay', far: ofPlaces(far), lit: ofPlaces(lit) }, measure)),
    pointedLabel: (o, measure) => measured<PlacedLabel | null>({ op: 'pointedLabel', ...o }, measure) ?? undefined,
    boxOfPlace: (place, font, measure) => measured({ op: 'boxOfPlace', place, font }, measure),
    placeBeside: (o) => ask<CanvasPoint | null>({ op: 'placeBeside', ...o }) ?? undefined,
    placeDocked: (o) => ask<CanvasPoint | null>({ op: 'placeDocked', ...o }) ?? undefined,
    zoomed: (camera, o) => ask({ op: 'zoomed', camera, ...o }),
    panned: (camera, by) => ask({ op: 'panned', camera, by }),
    centred: (camera, box, canvas) => ask({ op: 'centred', camera, box, canvas }),
    inSight: (boxes, camera, canvas, corner, framed = false) => ask({ op: 'inSight', boxes, camera, canvas, corner, framed }),
    underKey: (boxes, camera, canvas, key) => ask({ op: 'underKey', boxes, camera, canvas, key }),
    onCanvas: (boxes, camera) => ask({ op: 'onCanvas', boxes, camera }),
    panelsOver: (panels, camera) => ask({ op: 'panelsOver', panels, camera }),
    partShown: (camera, canvas) => ask({ op: 'partShown', camera, canvas }),
    sameView: (a, b) => ask({ op: 'sameView', a, b }),
    minimapOf: (o) => ask({ op: 'minimapOf', ...o }),
  }
}

/** What is selected on the open view, one kind at a time: cards, in the order they are drawn; else a line, a line to the opened box's frame, or an item of a sequence or timing diagram. */
export interface CanvasSelection {
  cards: string[]
  line?: string
  frameLine?: string
  item?: SelectedItem
}
export interface SelectedItem {
  type: 'message' | 'fragment' | 'constraint' | 'stateChange'
  id: string
}

/** The canvas of a session as it is looked at (src/session/look.rs). */
export interface SessionLook {
  /** The camera of the open view; none as it opened, until it is fitted or set. */
  camera: Camera | null
  /** Where the reader left the camera of this view last, if they were on it before. */
  left: Camera | null
  selection: CanvasSelection
  /** After a step that fitted: whether all of the diagram is in sight (else the status says that the rest is a drag away, J123). */
  whole?: boolean
}

/** The panels over the canvas, as `CanvasRoom` has them; what the session knows itself is left out. */
export type SessionRoom = Pick<CanvasRoom, 'corner' | 'minimap' | 'key' | 'controls' | 'above' | 'said' | 'least'>

/** What moves the camera of a session's open view, or changes what is selected on it. */
export type LookStep =
  | { do: 'camera'; camera: Camera }
  | { do: 'zoom'; canvas: CanvasSize; to?: number; by?: number; at?: CanvasPoint; narrow?: boolean }
  | { do: 'pan'; by: CanvasPoint }
  /** "Fit to screen": the whole diagram, or the part that reads. */
  | { do: 'fit'; canvas: CanvasSize; room?: SessionRoom }
  | { do: 'centre'; canvas: CanvasSize; card: string }
  /**
   * A card just added brought into sight: nothing where it is seen, clear of `panels`; else a fit,
   * and the card in the middle where even that does not show it. `whole`: many came, all are shown;
   * `fitted`: never the one card alone. `title`: the view's title row, over which no diagram is shown whole.
   */
  | { do: 'reveal'; canvas: CanvasSize; room?: SessionRoom; card: string; whole?: boolean; fitted?: boolean; panels?: readonly CanvasBox[]; title?: CanvasBox }
  /** Cards big enough to work on, clear of `bottom` px at the bottom of the canvas. */
  | { do: 'near'; canvas: CanvasSize; cards: readonly string[]; bottom: number; most?: number; narrow?: boolean }
  /** These cards alone. */
  | { do: 'select'; cards: readonly string[] }
  /** These cards beside those selected. */
  | { do: 'add'; cards: readonly string[] }
  /** A card pressed; `several`: with Shift, Ctrl or Cmd, or "Select several" on. */
  | { do: 'press'; card: string; several?: boolean }
  /** A rubber band drawn, px of the canvas. */
  | { do: 'band'; band: CanvasBox }
  /** A frame's name pressed. */
  | { do: 'group'; group: string; besides?: boolean }
  | { do: 'line'; line: string }
  | { do: 'frameLine'; line: string }
  | { do: 'item'; item: SelectedItem }
  /** The empty canvas pressed. */
  | { do: 'clear' }

/** What an action on the selection is applied to. */
export interface SelectionActs {
  /** "Group": those of the selection that can stand in a frame. */
  group: string[]
  /** One of them stands in a frame. */
  grouped: boolean
  /** "Leave off this view" on the card asked about (the first selected, unsaid). */
  leaveOff: string[]
  /** A drag, or Shift and an arrow key, on that card. */
  move: string[]
  /** The cards that show handles to resize: each is resized alone. */
  resize: string[]
}
