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
  said?: CanvasSize
  least?: number
  maxZoom?: number
  top?: boolean
  /** Of the cards given (by identity) or beside them. */
  focus?: readonly CanvasBox[]
  frames?: readonly CanvasBox[]
  /** The names on the frames, how wide and high each is at its own size: one at the top is kept clear of the title. */
  names?: readonly { frame: CanvasBox; wide: number; high: number }[]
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
  said: CanvasSize
  /** The grid cards lie on (session/places.ts `SNAP_GRID`). */
  grid: number
  /** The least a card is pulled to by hand; one that is smaller, to its own size (cardResize.ts `leastSize`). */
  smallest: CanvasSize
}

/** A corner or a side of a card it is pulled at. */
export type ResizeGrip = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top' | 'right' | 'bottom' | 'left'

/** The panels that float over the page by the point they were asked for at (floating.ts `FLOATS`). */
export type FloatingPanel = 'tags' | 'icons' | 'adding' | 'group' | 'comment'

/** Where a form goes beside a line or a card (`placeForm` of formPlace.ts), px of the canvas. */
export interface CanvasForm {
  at: CanvasPoint
  across: boolean
  above?: boolean
  size: CanvasSize
  ends: readonly CanvasBox[]
  cards?: readonly CanvasBox[]
  room: CanvasSize
  panels: readonly CanvasBox[]
}
/** The form of a line's label, drawn on the diagram (`placeLineForm`): `label`, `route` and `ends` in px of the diagram. */
export interface CanvasLineForm {
  label: CanvasPoint
  route: readonly CanvasPoint[]
  form: CanvasSize
  ends: readonly CanvasBox[]
  camera: Camera
  room: CanvasSize
  panels: readonly CanvasBox[]
  cards?: readonly CanvasBox[]
}
/** What the bar over a selected card is placed by (`BarAsked` of barPlace.ts). */
export interface CanvasBar {
  card: CanvasBox
  size: CanvasSize
  plain: number
  words: number
  saying: boolean
  fine: boolean
  cards: readonly CanvasBox[]
  labels: readonly CanvasBox[]
  own: readonly CanvasBox[]
  tools?: CanvasBox
  panels: readonly CanvasBox[]
  room: CanvasSize
  /** Where the names of the other cards are drawn: asked for only where the bar has to dock. */
  names: () => readonly CanvasBox[]
}
export interface PlacedBar {
  middle: CanvasPoint
  width: number
  height: number
  beside: boolean
  words: boolean
}

/**
 * A turn of the wheel, or two fingers on a trackpad, as the browser says it: `x` and `y` its
 * `deltaX` and `deltaY`, `mode` its `deltaMode`. `ctrl`: with Ctrl, as a pinch on a trackpad comes
 * too; `zoomKey`: the key that makes the wheel zoom is down (Ctrl, on a Mac Cmd).
 */
export interface WheelTurn {
  /** The pointer, px of the canvas. */
  at: CanvasPoint
  x: number
  y: number
  mode?: number
  ctrl?: boolean
  shift?: boolean
  zoomKey?: boolean
  mac?: boolean
  /** Over the minimap: it always zooms, about the middle of the canvas. */
  minimap?: boolean
}
/** A finger on the canvas, or the pointer with its button down, px of the canvas. */
export type Finger = CanvasPoint & { id: number }
/**
 * The fingers that move the view, as the core keeps them from one event to the next: to be given
 * back as they are. `camera`: where they left the view; moved by anything else since, they take
 * hold anew. `from`: the first of them, while it moved no more than a px.
 */
export interface CanvasHand {
  fingers: { id: number; at: CanvasPoint; on: CanvasPoint }[]
  camera: Camera
  from?: { id: number; at: CanvasPoint }
}

/** Where a view looks (cameraMarks.ts): its middle, in px of the diagram, and how near. */
export type CanvasMark = Camera
export interface MarkKeys {
  held: boolean
  open: boolean
  set: boolean
}
export type MarkPressed = { type: 'down'; key: string; code?: string; repeat?: boolean; mod?: boolean } | { type: 'up'; key: string; code?: string } | { type: 'blur' }
export type MarkDeed = { do: 'open' } | { do: 'set'; mark: number } | { do: 'jump'; mark: number } | { do: 'close'; eaten: boolean }

/** A key pressed, where the keyboard is, and what is open (keys.ts). */
export interface PressedKey {
  key: string
  mod?: boolean
  alt?: boolean
  shift?: boolean
}
export interface KeyWhere {
  nowhere?: boolean
  field?: boolean
  modal?: boolean
  dialog?: boolean
  line?: string
  card?: { id: string; opens: boolean }
}
/** What only the client knows of what is open. */
export interface KeyOpen {
  picking?: boolean
  typedAhead?: boolean
  icons?: boolean
  playing?: number
  form?: 'label' | 'card' | 'adding'
  /** The layout engine works on an Arrange. */
  arranging?: boolean
  corner?: boolean
  comments?: boolean
  /** A comment waits for its place, or one is open. */
  commenting?: boolean
  past?: boolean
}
/** That, and what a session knows itself. */
export interface KeyBefore extends KeyOpen {
  up?: boolean
  locked?: boolean
  cards?: number
  groupable?: boolean
  item?: boolean
}
export type KeyDoes =
  | { do: 'stopPicking' | 'closeIcons' | 'leaveComment' | 'closeLabel' | 'closeCard' | 'stopAdding' | 'closeCorner' | 'leaveAhead' | 'commitAhead' | 'shortenAhead' }
  | { do: 'typeAhead'; text: string }
  | { do: 'search' | 'goUp' | 'comment' | 'undo' | 'redo' | 'duplicate' | 'group' | 'whyNoGroup' | 'arrange' | 'stopArranging' | 'addShape' | 'deleteItem' | 'deleteSelection' }
  | { do: 'play'; to?: number }
  | { do: 'editLine' | 'deleteLine'; line: string }
  | { do: 'openCard'; card: string }
export interface KeyAnswered {
  deed?: KeyDoes
  /** The browser does not get the key too. */
  taken: boolean
}
export type KeyOnCard = { do: 'bar' } | { do: 'move'; by: CanvasPoint } | { do: 'go'; direction: CanvasDirection }
export type KeyOnLine = { do: 'back' | 'leave' } | { do: 'line'; to: number }

/** A tap (`Tap` of apps/web components/canvas/doubleTap.ts): when and where, and which click of the page it was. */
export interface TapDone extends CanvasPoint {
  at: number
  click: number
  answered?: number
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
  /** How many px of the diagram a px of a minimap this large is, as Vue Flow's MiniMap works it out: it shows the cards and the part on the canvas. */
  minimapScale(o: { cards: readonly CanvasBox[]; camera: Camera; canvas: CanvasSize; map: CanvasSize }): number
  /** The camera after a drag `by` px of the minimap's, one step of the pointer. */
  minimapDragged(o: { cards: readonly CanvasBox[]; camera: Camera; canvas: CanvasSize; map: CanvasSize; by: CanvasPoint }): Camera
  /** How far the view moves in a frame while cards are held with the pointer near the edge of the canvas, px of it, as Vue Flow pans by itself; `at` a point of the canvas. */
  edgePan(at: CanvasPoint, canvas: CanvasSize): CanvasPoint
  /**
   * The box a card that was `was` is pulled to: `from` where the pointer took hold and `to` where it is, px
   * of the diagram, both on the grid (as Vue Flow's resizer has it).
   */
  pulledBox(o: { was: CanvasBox; grip: ResizeGrip; from: CanvasPoint; to: CanvasPoint }): CanvasBox
  /** Whether `now` is the second tap of a double tap (`Tap` of doubleTap.ts): `answered`, when the page was free again after the first. */
  isDoubleTap(before: TapDone | undefined, now: TapDone): boolean
  minimapOf(o: { cards: number; cornerTaken: boolean; ownList: boolean; marks: number; fits: boolean }): { room: boolean; kept: boolean; shown: boolean }

  /** The top left corner of a panel asked for at a point of the window, moved in from its edges where it must be. */
  placeFloating(what: FloatingPanel, at: CanvasPoint, window: CanvasSize): { left: number; top: number }
  /** The quick menu's ring: its middle, and its buttons from there. */
  placeRing(count: number, at: CanvasPoint, window: CanvasSize): { centre: CanvasPoint; buttons: CanvasPoint[] }
  /** The middle of a form beside a line or a card. */
  placeForm(o: CanvasForm): CanvasPoint
  placeLineForm(o: CanvasLineForm): { at: CanvasPoint; scale: number }
  cardFormRoom(o: { at: CanvasPoint; width: number; canvas: CanvasBox; toolbar?: CanvasBox }): { left: number; top: number; height: number; offset: number }
  /** Whether a card's tools float under it rather than over its top edge. */
  toolsBelow(card: CanvasBox, panels: readonly CanvasBox[]): boolean
  /** How far the view moves up so that the cards a form covers stand clear of it. */
  liftClearOf(o: { cards: readonly CanvasBox[]; cover: CanvasBox; top: number; gap: number }): number
  /** Where a new card goes so that it is seen (cardPlace.ts), px of the diagram. */
  placeInSight(o: { usual: CanvasPoint; size: CanvasSize; cards: readonly CanvasBox[]; gap: number; camera: Camera; room: CanvasSize; panels: readonly CanvasBox[]; grid: number; around?: { top: number; side: number; bottom: number }; beyond?: boolean }): CanvasPoint | undefined
  /** The bar over a selected card: beside it, further off, or docked. */
  placeBar(o: CanvasBar): PlacedBar
  barTakesRow(o: { narrow: boolean; width: number; forming: boolean }): boolean
  placeInRow(o: { need: number; tools: CanvasBox; room: CanvasBox }): { left: number; width: number; bottom: number; minHeight: number }
  toolbarLeft(o: { width: number; room: number; zoom?: number }): number

  /** The camera after a turn of the wheel: it moves the view; with Ctrl or a pinch it zooms about the pointer. */
  wheeled(camera: Camera, turn: WheelTurn, o: { canvas: CanvasSize; min: number; max: number }): Camera
  /**
   * The camera as fingers go down on the canvas, move and lift: `fingers` are all that are on it
   * now. What a finger took hold of stays under it, with two the diagram grows and shrinks between
   * them; one that moved no more than a px moves nothing. `hand`: as the answer before gave it.
   */
  touched(camera: Camera, hand: CanvasHand | undefined, what: 'down' | 'move' | 'up', fingers: readonly Finger[], limits: { min: number; max: number }): { camera: Camera; hand?: CanvasHand }

  /** Where the view of a canvas this large looks, and the camera that looks there again. */
  markAt(camera: Camera, canvas: CanvasSize): CanvasMark
  lookAt(mark: CanvasMark, canvas: CanvasSize): Camera
  markKey(state: MarkKeys, press: MarkPressed): { state: MarkKeys; action?: MarkDeed }
  /** The marks among what was kept of a diagram: what is none is passed over. */
  marksOf(kept: unknown): Partial<Record<number, CanvasMark>>
  markWords: { lit(numbers: readonly number[]): string; set(mark: number): string; missing(mark: number): string }

  keyPressed(press: PressedKey, where: KeyWhere, before: KeyBefore): KeyAnswered
  keyOnCard(press: PressedKey, o: { on: boolean; last: boolean; bar: boolean; playing: boolean }): KeyOnCard | undefined
  keyOnLine(press: PressedKey, at: number, count: number): KeyOnLine | undefined
  lineToEnter(lines: readonly string[], last: string | undefined, forward: boolean): number | undefined
  keyInBar(press: PressedKey): 'lines' | 'card' | 'along' | undefined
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
    minimapScale: (o) => ask({ op: 'minimapScale', ...o }),
    minimapDragged: (o) => ask({ op: 'minimapDragged', ...o }),
    edgePan: (at, canvas) => ask({ op: 'edgePan', at, canvas }),
    pulledBox: (o) => ask({ op: 'pulledBox', ...o }),
    minimapOf: (o) => ask({ op: 'minimapOf', ...o }),
    isDoubleTap: (before, now) => ask({ op: 'isDoubleTap', ...(before && { before }), now }),
    placeFloating: (what, at, window) => ask({ op: 'placeFloating', what, at, window }),
    placeRing: (count, at, window) => ask({ op: 'placeRing', count, at, window }),
    placeForm: (o) => ask({ op: 'placeForm', ...o }),
    placeLineForm: (o) => ask({ op: 'placeLineForm', ...o }),
    cardFormRoom: (o) => ask({ op: 'cardFormRoom', ...o }),
    toolsBelow: (card, panels) => ask({ op: 'toolsBelow', card, panels }),
    liftClearOf: (o) => ask({ op: 'liftClearOf', ...o }),
    placeInSight: (o) => ask<CanvasPoint | null>({ op: 'placeInSight', ...o }) ?? undefined,
    placeBar: ({ names, ...o }) => {
      const placed = ask<PlacedBar | { names: 'wanted' }>({ op: 'placeBar', ...o })
      return 'names' in placed ? ask({ op: 'placeBar', ...o, names: names() }) : placed
    },
    barTakesRow: (o) => ask({ op: 'barTakesRow', ...o }),
    placeInRow: (o) => ask({ op: 'placeInRow', ...o }),
    toolbarLeft: (o) => ask({ op: 'toolbarLeft', ...o }),
    wheeled: (camera, turn, o) => ask({ op: 'wheeled', camera, turn, ...o }),
    touched: (camera, hand, what, fingers, limits) => ask({ op: 'touched', camera, hand, what, fingers, ...limits }),
    markAt: (camera, canvas) => ask({ op: 'markAt', camera, canvas }),
    lookAt: (mark, canvas) => ask({ op: 'lookAt', mark, canvas }),
    markKey: (state, press) => ask({ op: 'markKey', state, press }),
    marksOf: (kept) => Object.fromEntries(ask<[number, CanvasMark][]>({ op: 'marksOf', kept })),
    markWords: {
      lit: (numbers) => ask({ op: 'markWords', numbers }),
      set: (mark) => ask({ op: 'markWords', set: mark }),
      missing: (mark) => ask({ op: 'markWords', missing: mark }),
    },
    keyPressed: (press, where, before) => ask({ op: 'keyPressed', press, where, before }),
    keyOnCard: (press, o) => ask<KeyOnCard | null>({ op: 'keyOnCard', press, ...o }) ?? undefined,
    keyOnLine: (press, at, count) => ask<KeyOnLine | null>({ op: 'keyOnLine', press, at, count }) ?? undefined,
    lineToEnter: (lines, last, forward) => ask<number | null>({ op: 'lineToEnter', lines, last, forward }) ?? undefined,
    keyInBar: (press) => ask<'lines' | 'card' | 'along' | null>({ op: 'keyInBar', press }) ?? undefined,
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

/**
 * The panels over the canvas, as `CanvasRoom` has them; what the session knows itself is left
 * out. `said` left out is the status's room (`CanvasConstants.said`): a client that shows it already
 * and has it in its `controls` says a size of 0.
 */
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
  /** The wheel turned, or two fingers moved on a trackpad. */
  | { do: 'wheel'; canvas: CanvasSize; turn: WheelTurn; narrow?: boolean }
  /** Fingers went down on the canvas, moved or lifted, or the pointer with its button down: `fingers` are all that are on it now. The session keeps what they hold. */
  | { do: 'touch'; what: 'down' | 'move' | 'up'; fingers: readonly Finger[]; narrow?: boolean }
  /** The view dragged on a minimap this large (`map`, px), `by` px of it: one step of the pointer. */
  | { do: 'minimap'; canvas: CanvasSize; map: CanvasSize; by: CanvasPoint }
  /** A camera mark gone back to (J73). */
  | { do: 'mark'; canvas: CanvasSize; mark: CanvasMark }

/** What Delete does (deletion.ts). `leaveOff`: it offers to leave cards off the view instead, the `rest` is deleted after; `ask`: it says first what goes with them. */
export type SelectionDelete =
  | { do: 'leaveOff'; cards: string[]; rest: string[]; title: string }
  | { do: 'ask'; cards: string[]; title: string; text: string }
  | { do: 'remove'; cards: string[] }
  | { do: 'line'; line: string }
  | { do: 'item'; item: SelectedItem }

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
  /** Why "Group" takes none of them, in the web's words (`groupTitle`, without its keys). */
  noGroup?: string
}

/** A card pulled at a corner or a side (J68): `from` where the pointer took hold, `to` where it is, px of the diagram. */
export interface CardPull {
  card: string
  grip: ResizeGrip
  from: CanvasPoint
  to: CanvasPoint
  /** The box it is shown with now: the answer before this one; the card's own, unsaid. */
  last?: CanvasBox
}
/** What a pull that is let go makes of a card: where it lies then, and why it keeps its size where it does. */
export interface CardResized {
  box: CanvasBox
  /** It lies otherwise than before. */
  resized: boolean
  refused?: string
}

/** Cards dragged (J23), `card` the one under the pointer, which is at `to`; `from`: where it was as the drag began, past what is still a press. Px of the diagram. */
export interface CardDrag {
  card: string
  from: CanvasPoint
  to: CanvasPoint
}
/** Cards moved by so much without a pointer: Shift and an arrow key (J174). */
export interface CardStep {
  card: string
  by: CanvasPoint
}
/** A line that shows cards are in line, a gap that is as wide as another, a size that is another card's (alignment.ts). */
export interface CanvasGuide {
  upright: boolean
  /** Its x when it is upright, its y when it is level. */
  at: number
  from: number
  to: number
}
/** What is shown while cards are held. */
export interface CardsHeld {
  /** Every card that goes with the hand and where it is shown: those dragged, in the order they are drawn, then the notes and ports stuck on them. */
  cards: { card: string; at: CanvasPoint }[]
  /** Where the one card dragged would lie, were it let go now. None for several, nor for a lifeline. */
  lands?: CanvasPoint
  /** The card a sticky note would stick on. */
  over?: string
  guides: CanvasGuide[]
  gaps: CanvasGuide[]
  /** The frames around the cards where they are shown. */
  frames: { frame?: CanvasBox; enclosing?: CanvasBox; groups: { group: string; box: CanvasBox }[] }
}
/** What letting cards go makes. */
export interface CardsDropped {
  /** The view changes by it. */
  moved: boolean
  /** Why the cards go back to where they were. */
  refused?: string
  /** Every card that is not shown where it lies then: from where to where it goes. */
  glides: { card: string; from: CanvasPoint; to: CanvasPoint }[]
}
/**
 * A line drawn from `card` with the hand at `to`, px of the diagram (J2). `left`: whether it had left its
 * card before, as the step before said; only then does it end on that card itself (J105).
 */
export interface LinePull {
  card: string
  to: CanvasPoint
  left?: boolean
}
/** What a line makes that is let go: a connection of the model, the connection of a flow's next step picked, the ends of an interaction's next message picked. */
export type LineMakes = 'line' | 'step' | 'message'
/** What is shown of a line while the hand has it. */
export interface LineHeld {
  /** Where it is drawn from: the card's handle, the middle of its right side. */
  from: CanvasPoint
  /** Where it is drawn to: the hand, or the middle of the card that takes it. */
  to: CanvasPoint
  /** To be given with the next step. */
  left: boolean
  /** The card that takes its end. */
  over?: string
  /** What letting it go there makes; with `over` and neither, nothing. */
  makes?: LineMakes
  /** Why letting it go there makes nothing. */
  refused?: string
}
/** What a line let go makes: one of them, or nothing. */
export interface LineDropped {
  /** The connection made, by its id: its label is asked for next. */
  line?: string
  /** The change it makes, while it is only said. */
  event?: object
  /** The connection the next step of the flow goes along, `back` where it runs the other way (J13). */
  step?: { connection: string; back: boolean }
  /** The lifelines of the next message (J107, J112, J115). */
  message?: { from: string; to: string }
  refused?: string
}
/** A card "Connect to…" lists. */
export interface ConnectTarget {
  id: string
  name: string
  kind: string
}
/** A message or a state change in the hand: taken at `from`, now at `to`, points of the diagram. */
export interface ItemPull {
  item: { type: 'message' | 'stateChange'; id: string }
  from: CanvasPoint
  to: CanvasPoint
}
/** What is shown of it: `by` how far it is drawn from where it stands, up or down over the rows (J107), left or right along the time (J115). */
export interface ItemHeld {
  by: CanvasPoint
  /** It moved so little that letting go is a press. */
  press?: true
  /** The row (0 the first) or the time letting go takes it to; without, it goes back to where it is. */
  lands?: number
}
/** What letting it go comes to: a press, which selects it; the change, while it is only said, or whether it was made; in words why none is made; nothing where it goes back. */
export interface ItemDropped {
  press?: true
  event?: object
  moved?: boolean
  refused?: string
}
/** The sizes of a card being resized that are those of cards nearby (J68). */
export interface SameSizes {
  /** Whether its width, its height was another than the card's at any step yet: said again with the next (`changed`). */
  changed: { width: boolean; height: boolean }
  sizes: CanvasGuide[]
}

/** What of the canvas says where a new card is seen: the panels over it, px of the canvas. */
export interface SeenAsked {
  canvas: CanvasSize
  panels?: readonly CanvasBox[]
  /** The card added last. */
  added?: string
}
/** Where a new card goes (`newCardPlace` of cardPlace.ts); `unseen`: not on the canvas, the view is to go to it. Without a place the diagram places it itself. */
export interface SeenPlace {
  at?: CanvasPoint
  unseen?: boolean
}
