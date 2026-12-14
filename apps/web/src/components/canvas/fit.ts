import { FRAME } from '@drillgram/model'
import { FAR_NAME_MOST } from './farLabels'
import type { Box } from './geometry'

// "Fit to screen": the diagram on the canvas, clear of what stands over its edges, as large as
// that leaves it, and never so small that a card's name cannot be read. Vue Flow fits the cards
// alone and to the very edge; here the room the canvas has is said in pixels of the screen, what
// stands over it (the minimap, the key, the controls) is kept clear of only where a card would
// land under it, and the free height is used (#78).

/** The title of the diagram and the tabs of its views, top left. */
export const TITLE_ROOM = 56
/** The floating toolbar at the bottom of the canvas. */
export const TOOLBAR_HEIGHT = 80
/** Narrower than this (a phone), the zoom buttons and the key stand in a row above the toolbar. */
const NARROW = 640
/**
 * The smallest zoom (Vue Flow's `min-zoom`), where a pinch or the zoom buttons can take the view. A
 * phone goes further. Far out a card says its name alone (CanvasControls.vue).
 */
export const MIN_ZOOM = 0.2
export const MIN_ZOOM_NARROW = 0.1
/**
 * The smallest zoom a fit takes: from here out a card's name, at most FAR_NAME_MOST px of the
 * diagram far out (main.css `.is-far`), is under 12 px of the screen (#78). A hair over, so that the
 * name is 12 px and not 11.99.
 */
export const READABLE_ZOOM = Math.ceil((12 / FAR_NAME_MOST) * 1000) / 1000
const ABOVE_THE_TOOLBAR = 50

/** The room the toolbar takes at the bottom of a canvas this wide, and on a phone what stands above it. */
export function toolbarRoom(canvasWidth: number): number {
  return TOOLBAR_HEIGHT + (canvasWidth < NARROW ? ABOVE_THE_TOOLBAR : 0)
}
/**
 * On a phone, the canvas's bottom that the toolbar and the row over it take: a card wholly in it is
 * covered there, not cut by the canvas's edge (#82). There the bar over a selected card takes the
 * toolbar's row (#83). None on a wider screen, where the toolbar leaves the edge beside it open.
 */
export function coveredStrip(canvasWidth: number): number {
  return canvasWidth < NARROW ? toolbarRoom(canvasWidth) : 0
}
/** Between the outermost card and the edge of the canvas, and between a card and a panel over it. */
const AIR = 24

type Size = { width: number; height: number }
export type View = { x: number; y: number; zoom: number }
/** A rectangle by its edges, px of the screen. */
type Rect = { left: number; top: number; right: number; bottom: number }
/** The translations (x, y) of the view a card may not take: an open rectangle. */
type Range = Rect

export type FitRoom = {
  /**
   * The open diagram draws a frame around its cards (an opened box) whose own box is not known:
   * it is no card and reaches FRAME beyond them.
   */
  framed?: boolean
  /** What stands top right all the time: the steps of a flow, a kept minimap. */
  corner?: Size
  /** The minimap, which shows only while the diagram is not all in sight (J45). */
  minimap?: Size
  /** The key, bottom left: its width from the left edge, its height from the bottom one. */
  key?: Size
  /** The controls bottom right (the model's views, the zoom): their width from the right edge, their height from the bottom one. */
  controls?: Size
  /**
   * The controls on a phone, above its toolbar: a whole diagram keeps clear of the toolbar's room
   * there, the part that reads of them too, "Model views" standing higher than that room.
   */
  above?: Size
  /** How much higher the controls stand where the whole cannot be shown: the status that says so stands over them. */
  said?: number
  /** The smallest zoom the fit may take: READABLE_ZOOM unless said. */
  least?: number
  maxZoom?: number
  /** The diagram grows downwards (a sequence diagram): it stands at the top of the room. */
  top?: boolean
  /** Where the whole cannot be shown at the smallest zoom, what is shown first: the people and the boxes with parts. */
  focus?: readonly Box[]
  /**
   * The frames on the canvas (an opened box's): where the whole cannot be shown, the canvas's edge
   * cuts one no more than a card where it fits across at that zoom.
   */
  frames?: readonly Box[]
}

export type Fit = View & {
  /** Whether all of it is in the view: else the part that reads is, and the rest a drag away. */
  whole: boolean
}

/**
 * The view a fit gives: the cards and what reaches beyond them (`beyond`: frames, labels) all in
 * the room the canvas has, as large as fits, clear of the panels over the canvas, never below the
 * smallest readable zoom. Where even that cannot show it all, the part with the most of `focus` in
 * it (else of the cards), then the most cards, at that zoom, the canvas's edge cutting no card.
 */
export function placeFit(cards: readonly Box[], canvas: Size, room: FitRoom, beyond: readonly Box[] = []): Fit {
  const least = room.least ?? READABLE_ZOOM
  const most = Math.max(least, room.maxZoom ?? 1)
  if (cards.length === 0) return { x: 0, y: 0, zoom: 1, whole: true }
  const bounds = boundsOf([...cards, ...beyond])
  // The frame of an opened box: one box around all of the cards.
  const frame = room.framed ? [{ x: bounds.x - FRAME.side, y: bounds.y - FRAME.top, width: bounds.width + 2 * FRAME.side, height: bounds.height + FRAME.top + FRAME.bottom }] : []
  const all = [...cards, ...beyond, ...frame]
  const outer = boundsOf(all)
  const free: Rect = { left: AIR, top: TITLE_ROOM, right: canvas.width - AIR, bottom: canvas.height - toolbarRoom(canvas.width) }
  const panels = (corner: Size | undefined, said = 0, controls = room.controls) => [
    ...(corner ? [{ left: canvas.width - corner.width, top: -Infinity, right: Infinity, bottom: corner.height }] : []),
    ...(room.key ? [{ left: -Infinity, top: canvas.height - room.key.height - AIR, right: room.key.width + AIR, bottom: Infinity }] : []),
    ...(controls ? [{ left: canvas.width - controls.width - AIR, top: canvas.height - controls.height - said - AIR, right: Infinity, bottom: Infinity }] : []),
  ]

  // All of it: the largest zoom at which a place clear of the panels is found, the minimap aside,
  // which goes once all is in sight.
  const over = panels(room.corner)
  const largest = Math.min(most, (free.right - free.left) / outer.width, (free.bottom - free.top) / outer.height)
  if (largest >= least) {
    let zoom = largest
    let at = placeAt(all, free, over, zoom, room.top)
    if (!at && placeAt(all, free, over, least, room.top)) {
      let [low, high] = [least, largest]
      for (let step = 0; step < 18; step++) {
        const middle = (low + high) / 2
        if (placeAt(all, free, over, middle, room.top)) low = middle
        else high = middle
      }
      zoom = low
      at = placeAt(all, free, over, zoom, room.top)
    }
    // Placed once more, now that the zoom is known: above the key where it is smaller than full size.
    if (at) return { ...(placeAt(all, free, over, zoom, room.top, zoom < most - 1e-6) ?? at), zoom, whole: true }
  }

  // Not all of it: the part that reads, beside the minimap, which shows now.
  return { ...readablePart(cards, canvas, free, panels(room.corner ?? room.minimap, room.said, room.controls ?? room.above), least, room), whole: false }
}

/** The box around all of these. */
function boundsOf(boxes: readonly Box[]): Box {
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  return {
    x: left,
    y: top,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - left,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - top,
  }
}

/** Where a box is on the screen in a view moved by (x, y) at this zoom. */
function onScreen(box: Box, x: number, y: number, zoom: number): Rect {
  return { left: box.x * zoom + x, top: box.y * zoom + y, right: (box.x + box.width) * zoom + x, bottom: (box.y + box.height) * zoom + y }
}

const EPSILON = 1e-6

/** The moves of the view that put this box under this panel: those strictly inside. */
function blocked(box: Box, panel: Rect, zoom: number): Range {
  return { left: panel.left - (box.x + box.width) * zoom, right: panel.right - box.x * zoom, top: panel.top - (box.y + box.height) * zoom, bottom: panel.bottom - box.y * zoom }
}

const inside = (value: number, low: number, high: number) => value > low + EPSILON && value < high - EPSILON

/** The free stretch around `at` along one axis, between `low` and `high`, outside the open ranges given. Undefined where `at` is in one. */
function stretch(at: number, low: number, high: number, ranges: readonly (readonly [number, number])[]): [number, number] | undefined {
  let [from, to] = [low, high]
  for (const [start, end] of ranges) {
    if (inside(at, start, end)) return undefined
    if (end <= at + EPSILON) from = Math.max(from, end)
    if (start >= at - EPSILON) to = Math.min(to, start)
  }
  return [from, to]
}

/**
 * A move of the view (x, y) at this zoom that shows every box in `free` and none under a panel,
 * in the middle of the room it has there (at its top for a diagram that grows downwards; `lift`:
 * above what stands under it, where it fits there); else none. The candidates are the middle and
 * the edges of the ranges that block it.
 */
function placeAt(boxes: readonly Box[], free: Rect, panels: readonly Rect[], zoom: number, top = false, lift = false): { x: number; y: number } | undefined {
  const outer = boundsOf(boxes)
  const xs = [free.left - outer.x * zoom, free.right - (outer.x + outer.width) * zoom]
  const ys = [free.top - outer.y * zoom, free.bottom - (outer.y + outer.height) * zoom]
  if (xs[0]! > xs[1]! + EPSILON || ys[0]! > ys[1]! + EPSILON) return undefined
  const room: Rect = { left: xs[0]!, right: Math.max(xs[0]!, xs[1]!), top: ys[0]!, bottom: Math.max(ys[0]!, ys[1]!) }
  // Only what can reach a panel from somewhere in that room.
  const ranges = boxes.flatMap((box) => panels.map((panel) => blocked(box, panel, zoom))).filter((range) => range.left < room.right - EPSILON && range.right > room.left + EPSILON && range.top < room.bottom - EPSILON && range.bottom > room.top + EPSILON)
  const want = { x: (room.left + room.right) / 2, y: top ? room.top : (room.top + room.bottom) / 2 }
  const across = (x: number) => ranges.filter((range) => inside(x, range.left, range.right)).map((range) => [range.top, range.bottom] as const)
  const along = (y: number) => ranges.filter((range) => inside(y, range.top, range.bottom)).map((range) => [range.left, range.right] as const)
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
  const xsTried = [want.x, room.left, room.right, ...ranges.flatMap((range) => [range.left, range.right])].map((x) => clamp(x, room.left, room.right))
  let best: { x: number; y: number; far: number } | undefined
  for (const x of new Set(xsTried)) {
    const blocks = across(x)
    const ysTried = [want.y, room.top, room.bottom, ...blocks.flat()].map((y) => clamp(y, room.top, room.bottom))
    for (const y of ysTried) {
      if (blocks.some(([start, end]) => inside(y, start, end))) continue
      const far = Math.hypot(x - want.x, y - want.y)
      if (!best || far < best.far - EPSILON) best = { x, y, far }
    }
  }
  if (!best) return undefined
  // In the middle of the free stretch it found, up and down, then across. Shown smaller than full
  // size, in the middle of the room above what stands under it (the key, the controls) where it
  // fits there: not low on the canvas with the room above it empty, nor pressed down onto the key
  // it keeps above (#62).
  const [low, high] = stretch(best.y, room.top, room.bottom, across(best.x))!
  const [left, right] = [outer.x * zoom + best.x, (outer.x + outer.width) * zoom + best.x]
  const under = lift ? panels.filter((panel) => panel.bottom === Infinity && panel.left < right && panel.right > left).map((panel) => panel.top - (outer.y + outer.height) * zoom) : []
  const above = Math.min(high, ...under)
  const y = top ? low : above >= low ? (low + above) / 2 : (low + high) / 2
  const wide = stretch(best.x, room.left, room.right, along(y))
  const x = wide ? (wide[0] + wide[1]) / 2 : best.x
  return { x, y }
}

/** On a phone, the most room the part that reads leaves empty under the title while cards lie below the free room (#82). */
const BAND = 40

/** A little larger than the smallest zoom, where at it the canvas's edge would cut a card. */
const NEARER = [1, 1.04, 1.08, 1.13, 1.18, 1.24, 1.3]
/** The most moves along an axis a search for the part that reads tries: a large diagram is tried at fewer, evenly. */
const MOVES = 240

/**
 * Where the whole does not fit at the smallest zoom: the part that reads. Of the views at that
 * zoom, or a little larger, the one where the canvas's edge cuts no card (a card is on it whole or
 * not at all), nor a frame that fits across it (`frames`: J65's opened box was cut at the side
 * once the phone's controls stood in one row), then with the most of `focus` (else of the cards)
 * wholly in the free room and clear of the panels, then (on a phone) with no more than BAND px empty under the title where cards lie
 * below the free room, then the fewest on the canvas but not there (under a panel, the title, the
 * toolbar), then the most cards there, then the largest zoom (the same cards larger), nearest the
 * middle of the focus. On a phone a card wholly in the room of the toolbar and the row over it is
 * covered there, not cut by the canvas's edge: the edge lies under them (#82);
 * in the middle of the stretch where all of that stays as it is.
 */
function readablePart(cards: readonly Box[], canvas: Size, free: Rect, panels: readonly Rect[], least: number, room: FitRoom): View {
  const focus = new Set(room.focus && room.focus.length > 0 ? room.focus : cards)
  const frames = room.frames ?? []
  const phone = coveredStrip(canvas.width) > 0
  const middle = boundsOf([...focus])
  const words = Math.ceil(cards.length / 32)
  const focal = new Uint32Array(words)
  cards.forEach((card, at) => {
    if (focus.has(card)) focal[at >> 5]! |= 1 << (at & 31)
  })
  const ranks = (a: readonly number[], b: readonly number[]) => {
    for (let at = 0; at < a.length; at++) if (Math.abs(a[at]! - b[at]!) > EPSILON) return a[at]! - b[at]!
    return 0
  }
  /** A move inside each stretch between the moves along one axis where what a card does there changes; at most MOVES, evenly. */
  const moves = (zoom: number, axis: 'x' | 'y') => {
    const edges = axis === 'x' ? [0, canvas.width, free.left, free.right] : [0, canvas.height, free.top, free.bottom]
    const events = [
      ...new Set(
        [...cards, ...frames].flatMap((card) => {
          const [start, size] = axis === 'x' ? [card.x, card.width] : [card.y, card.height]
          return edges.flatMap((edge) => [edge - start * zoom, edge - (start + size) * zoom])
        }),
      ),
    ].sort((a, b) => a - b)
    const all = [events[0]! - 1, ...events.slice(1).map((event, at) => (events[at]! + event) / 2), events.at(-1)! + 1]
    const every = Math.ceil(all.length / MOVES)
    return every <= 1 ? all : all.filter((_, at) => at % every === 0)
  }
  // What the cards do along one axis at a move, a bit each: off the canvas, cut by its edge, in
  // the free room, over each panel. Worked out once per move; a pair of moves is then a few words.
  // Along the height on a phone too: in the toolbar's room (`strip`), near the title (`high`), below the free room (`low`).
  // The frames' too: off the canvas, cut by its edge where they fit across it (`framesOff`, `framesCut`).
  type Along = { off: Uint32Array; cut: Uint32Array; free: Uint32Array; panels: Uint32Array[]; strip: Uint32Array; high: Uint32Array; low: Uint32Array; framesOff: boolean[]; framesCut: boolean[] }
  const along = (zoom: number, axis: 'x' | 'y', move: number): Along => {
    const [size, low, high] = axis === 'x' ? [canvas.width, free.left, free.right] : [canvas.height, free.top, free.bottom]
    const sets: Along = { off: new Uint32Array(words), cut: new Uint32Array(words), free: new Uint32Array(words), panels: panels.map(() => new Uint32Array(words)), strip: new Uint32Array(words), high: new Uint32Array(words), low: new Uint32Array(words), framesOff: [], framesCut: [] }
    for (const frame of frames) {
      const [from, length] = axis === 'x' ? [frame.x, frame.width] : [frame.y, frame.height]
      const start = from * zoom + move
      const end = start + length * zoom
      sets.framesOff.push(end <= 0 || start >= size)
      sets.framesCut.push(length * zoom <= size + EPSILON && (start < -EPSILON || end > size + EPSILON))
    }
    cards.forEach((card, at) => {
      const start = (axis === 'x' ? card.x : card.y) * zoom + move
      const end = start + (axis === 'x' ? card.width : card.height) * zoom
      const bit = 1 << (at & 31)
      const word = at >> 5
      if (end <= 0 || start >= size) sets.off[word]! |= bit
      else if (start < -EPSILON || end > size + EPSILON) sets.cut[word]! |= bit
      if (start >= low - EPSILON && end <= high + EPSILON) sets.free[word]! |= bit
      if (phone && axis === 'y') {
        if (start >= high - EPSILON) sets.strip[word]! |= bit
        if (start <= low + BAND + EPSILON) sets.high[word]! |= bit
        if (end > high + EPSILON) sets.low[word]! |= bit
      }
      panels.forEach((panel, index) => {
        const [from, to] = axis === 'x' ? [panel.left, panel.right] : [panel.top, panel.bottom]
        if (end > from + EPSILON && start < to - EPSILON) sets.panels[index]![word]! |= bit
      })
    })
    return sets
  }
  const count = (word: number) => {
    let n = word - ((word >>> 1) & 0x55555555)
    n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
    return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
  }
  /**
   * How good a view is, smaller first: the cards the canvas's edge cuts; the focus in the free room,
   * clear of the panels (less); on a phone, an empty band under the title over BAND px while cards
   * lie below; the cards on the canvas but not there (under a panel, the title, the toolbar); the
   * cards there (less). `bandFirst`: the band first, the focus before the cuts (a phone's view
   * that would open on that band, below).
   */
  const judged = (xs: Along, ys: Along, bandFirst = false) => {
    let [cuts, seen, all, covered, near, below] = [0, 0, 0, 0, 0, 0]
    for (let word = 0; word < words; word++) {
      const on = ~xs.off[word]! & ~ys.off[word]!
      let under = 0
      for (let index = 0; index < panels.length; index++) under |= xs.panels[index]![word]! & ys.panels[index]![word]!
      cuts += count(on & (xs.cut[word]! | ys.cut[word]!) & ~ys.strip[word]!)
      near += count(on & ys.high[word]!)
      below += count(~xs.off[word]! & ys.low[word]!)
      const shown = xs.free[word]! & ys.free[word]! & ~under
      covered += count(on & ~shown)
      all += count(shown)
      seen += count(shown & focal[word]!)
    }
    frames.forEach((_, at) => {
      if (!xs.framesOff[at] && !ys.framesOff[at] && (xs.framesCut[at] || ys.framesCut[at])) cuts++
    })
    const band = below > 0 && near === 0 ? 1 : 0
    return bandFirst ? [band, -seen, cuts, covered, -all] : [cuts, -seen, band, covered, -all]
  }
  type Best = { zoom: number; x: number; y: number; key: number[]; far: number; xs: number[]; ys: number[] }
  const better = (key: number[], far: number, than: Best | undefined) => {
    const order = than ? ranks(key, than.key) : -1
    return order < 0 || (order === 0 && far < than!.far)
  }
  // On a phone, the best view with the band first too: where the best that cuts no card opens on
  // that band (the people's row kept off the canvas's sides went below it, and the top half of the
  // canvas was empty: the critique of 2026-12-14, J171), this one is shown, a card cut at a side
  // rather. A canvas this narrow cuts one at some side wherever the view stands.
  let best: Best | undefined
  let banded: Best | undefined
  for (const step of NEARER) {
    const zoom = least * step
    const xs = moves(zoom, 'x')
    const ys = room.top ? [free.top - boundsOf(cards).y * zoom] : moves(zoom, 'y')
    const aim = { x: (free.left + free.right) / 2 - (middle.x + middle.width / 2) * zoom, y: (free.top + free.bottom) / 2 - (middle.y + middle.height / 2) * zoom }
    const downs = ys.map((y) => along(zoom, 'y', y))
    for (const x of xs) {
      const across = along(zoom, 'x', x)
      for (const [index, y] of ys.entries()) {
        const far = Math.hypot(x - aim.x, y - aim.y)
        const key = [...judged(across, downs[index]!), -step]
        if (better(key, far, best)) best = { zoom, x, y, key, far, xs, ys }
        if (!phone) continue
        const bandKey = [...judged(across, downs[index]!, true), -step]
        if (better(bandKey, far, banded)) banded = { zoom, x, y, key: bandKey, far, xs, ys }
      }
    }
  }
  /** How far under the title the first card on the canvas stands in a view (px): the empty top. */
  const emptyTop = (view: Best) => {
    const tops = cards
      .map((card) => ({ x: card.x * view.zoom + view.x, y: card.y * view.zoom + view.y, width: card.width * view.zoom, height: card.height * view.zoom }))
      .filter((box) => box.x + box.width > 0 && box.x < canvas.width && box.y + box.height > free.top && box.y < canvas.height)
      .map((box) => box.y)
    return tops.length === 0 ? 0 : Math.max(0, Math.min(...tops) - free.top)
  }
  // Only where that band is a good part of the room: a smaller one is the price of no card cut,
  // and the box a step of the tour lights (J65) stays whole.
  const bandFirst = phone && best!.key[2] === 1 && banded!.key[0] === 0 && emptyTop(best!) > (free.bottom - free.top) / 4
  if (bandFirst) best = banded
  const { zoom, key, xs, ys } = best!
  let { x, y } = best!
  // In the middle of the stretch where it stays as good: across, then up and down.
  const good = key.slice(0, 5)
  const centred = (moves: number[], at: number, judge: (move: number) => number[]) => {
    const here = moves.indexOf(at)
    let [low, high] = [here, here]
    while (low > 0 && ranks(judge(moves[low - 1]!), good) === 0) low--
    while (high < moves.length - 1 && ranks(judge(moves[high + 1]!), good) === 0) high++
    const middle = (moves[low]! + moves[high]!) / 2
    return ranks(judge(middle), good) === 0 ? middle : at
  }
  x = centred(xs, x, (move) => judged(along(zoom, 'x', move), along(zoom, 'y', y), bandFirst))
  if (!room.top) y = centred(ys, y, (move) => judged(along(zoom, 'x', x), along(zoom, 'y', move), bandFirst))
  return { x, y, zoom }
}
