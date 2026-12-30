<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, useId, useTemplateRef, watch } from 'vue'
import type { ResizeGrip } from '@drillgram/core'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import type { Pen } from '../../export/itemElement'
import type { Arrowhead } from '../../scene/display'
import { UNLIT } from '../../scene/farPlaces'
import type { Lit, Sight } from '../../scene/farPlaces'
import type { Box, Piece } from '../../scene/picture'
import { CardMotion, MOST, cardsElsewhere, isCard } from './cardMotion'
import type { Motion } from './cardMotion'
import CanvasThings from './CanvasThings.vue'
import { clickCounter, isDoubleTap } from './doubleTap'
import type { Tap } from './doubleTap'
import type { LivePicture } from './livePicture'
import { FAR, FAR_LABELS, ZOOM_STEP, centred, near, panelsOver, partShown, zoomed } from './camera'
import { ALSO_SELECT, CARD_KEYS } from './editorCanvas'
import type { CanvasGiven, CanvasPick, CanvasTold, PictureGiven, Waits } from './editorCanvas'
import type { View } from './fit'
import { floatingPanels } from './formPlace'
import { moved, touched, wheeled } from './gesture'
import type { Hand } from './gesture'
import type { Grip, Taking } from './grip'
import type { HandleOf } from './handles'
import { HeldThings } from './heldThings'
import { InFrames } from './inFrames'
import { Painter, markersIn, pageColour } from './painter'
import type { Otherwise } from './painter'
import { RunningDots } from './runningDots'
import { Standing } from './standing'
import { hasPart, wordsOf } from './pieceWords'
import { pressedTwice } from './pressedTwice'
import { frameEdges } from './routeLabels'
import { provideSurface, rectOf } from './surface'
import { LINE_SELECTOR } from './things'
import { CANVAS_FADED } from './types'
import type { ConnectionEdge, ObjectNode } from './types'

// It paints the picture of a view (livePicture.ts, #105), for reading a diagram. One SVG under one CSS
// transform, in it what the tiles in sight show (painter.ts); the wheel, the mouse and fingers by the
// rules in gesture.ts. Over the painting an element for each card and line, for a press, the keyboard
// and a screen reader (CanvasThings.vue); what a press or a key selects is said to the editor by its
// events.
// It moves nothing: who can take a press before the view does (`take`), and says what is otherwise
// while something is in a hand (`hold`; PaintedCanvas.vue). What is marked then comes in `moving`, what
// is to press or to write in over a card or a line in `standing`: both go with the view.
// What stands on the canvas comes in the slot and finds the camera by `useCanvasSurface` (surface.ts).
//
// The camera is written to the page by hand, not by the template: a step of a pan renders nothing.
const props = defineProps<
  CanvasGiven &
    Pick<PictureGiven, 'empty' | 'marks' | 'moves' | 'framed'> & {
      /** What is painted: empty while its fonts are on their way. */
      picture: LivePicture
      /** What each piece is to a hand, the keyboard and a screen reader; one without is painted only. */
      handle: HandleOf
      /** The URL of an icon's picture. */
      icon: (name: string) => string | undefined
      /** What is on it can be moved: said on the page, for who tries. */
      movable?: boolean
      /** What a press takes hold of before the view does; nothing: the view goes with it. */
      take?: (press: Taking) => Grip | undefined
      /** The card whose text is being written in its place (`standing`). */
      writing?: string
      /** The cards have the handle a line is drawn from; `now`: one is being drawn, and all show it. */
      draws?: boolean | 'now'
    }
>()
const emit = defineEmits<CanvasTold>()
defineOptions({ inheritAttrs: false })

const root = useTemplateRef<HTMLElement>('root')
const pane = useTemplateRef<HTMLElement>('pane')
const world = useTemplateRef<HTMLElement>('world')
const standing = useTemplateRef<HTMLElement>('standing')
const host = useTemplateRef<SVGGElement>('host')
const running = useTemplateRef<HTMLElement>('running')
const over = useTemplateRef<HTMLElement>('over')
const markers = useTemplateRef<SVGDefsElement>('markers')
const dots = useTemplateRef<SVGPatternElement>('dots')
const dot = useTemplateRef<SVGCircleElement>('dot')

const id = useId()
const camera = shallowRef<View>({ x: 0, y: 0, zoom: 1 })
const dimensions = ref({ width: 0, height: 0 })
const limits = computed(() => ({ min: props.minZoom, max: props.maxZoom }))

// The painting.
const pen: Pen = {
  colour: pageColour,
  marker: ({ head, paint }) => `${id}-${head}-${typeof paint === 'object' ? Object.values(paint)[0] : paint}`.replace(/[^\w-]/g, '_'),
  icon: (name) => props.icon(name),
}
/** The arrowhead of a line without a colour while the line is drawn in ink (`is-chosen`, `is-touched` in assets/main.css): a marker takes no colour from the line it ends. */
const IN_INK: Arrowhead = { head: 'closed', paint: { token: 'foreground' } }
let painter: Painter | undefined
/** All there is, in the picture's order, as it is drawn near: what stands over the painting (CanvasThings.vue). */
const things = shallowRef<readonly Piece[]>([])
/** Those of them whose elements are there: on a large diagram they come in pieces. */
const standingThings = new Standing(() => ({ x: (dimensions.value.width / 2 - camera.value.x) / camera.value.zoom, y: (dimensions.value.height / 2 - camera.value.y) / camera.value.zoom }), () => (over.value?.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>('[data-for]')?.dataset.for : undefined))
const { now: stood, sheet } = standingThings
onBeforeUnmount(() => standingThings.stop())
watch(things, (now) => standingThings.show(now), { flush: 'sync' })
function show(inPieces = false) {
  if (!painter) return
  try {
    markers.value?.replaceChildren(...markersIn(document, [...painter.show(inPieces), IN_INK], pen))
  } finally {
    painting.value = painter.waits ? 'places' : 'nothing'
  }
}
function stand() {
  const before = things.value
  things.value = props.picture.things
  if (moving.value?.how === 'gliding') glide(before)
}
// Of a picture that is shown in pieces what is painted comes first, some with each frame (painter.ts), and
// then what stands over it, so many of the pieces that are other ones: those in sight before the rest.
const SOME = 250
const frames = new InFrames()
/** All pieces are asked for in a frame of their own. What comes while some are on their way comes along. */
const inPieces = () => props.picture.mayWait && (props.picture.much || frames.waits) && !otherwise
/** The picture is another one, and some of it is not painted yet: in the frames to come, or with this flush. */
const painting = shallowRef<Waits>('nothing')
watch(() => props.picture.edition.value, () => (painting.value = painting.value === 'places' || inPieces() ? 'places' : 'flush'), { flush: 'sync' })
// The elements of a large one come in pieces of their own (standing.ts): until the last, some are to be waited for.
watch(() => (frames.busy.value || standingThings.busy.value ? 'places' : painting.value), (what) => emit('waits', what), { flush: 'sync' })
function standSome() {
  const [now, was] = [props.picture.things, new Map(things.value.map((piece) => [piece.id, piece]))]
  const others = now.filter((piece) => was.has(piece.id) && was.get(piece.id) !== piece)
  if (others.length <= SOME) return void (things.value = now)
  const some = new Set([...others.filter(({ box }) => inSight(box)), ...others].slice(0, SOME))
  things.value = now.map((piece) => (some.has(piece) ? piece : (was.get(piece.id) ?? piece)))
  frames.start(standSome)
}
function paint() {
  if (!painter) return
  if (inPieces()) return frames.start(() => show(true), () => void props.picture.things, standSome)
  paintNow()
}
function paintNow() {
  frames.stop()
  show()
  stand()
}
onBeforeUnmount(() => frames.stop())
/** What is otherwise while something of the picture is in a hand; nothing: all is as it is. */
let heldThings: HeldThings | undefined
let arrowheadsHeld: SVGElement[] = []
let otherwise: Otherwise | undefined
function hold(now: Otherwise | undefined) {
  // It is said against the picture there is.
  if (now && frames.waits) paintNow()
  otherwise = now
  for (const marker of arrowheadsHeld) marker.remove()
  arrowheadsHeld = now ? markersIn(document, now.arrowheads, pen) : []
  markers.value?.append(...arrowheadsHeld)
  painter?.hold(now)
  heldThings ??= new HeldThings(over.value!)
  heldThings.hold(now)
}
/** A render writes where the frames are in the picture: while something is held they are as wide as it reaches. And a card may have its tools now. */
function rendered() {
  if (otherwise) heldThings?.hold(otherwise)
  sizeCame()
}
/** Between the dots of the ground, and how wide one is, px of the diagram. */
const GROUND = { gap: 24, dot: 1.5 }
// How large the view is shown, for what keeps its size on the screen (`--zoom`: a button, the ring of
// what has the focus, for a finger what finds a line). The browser styles all anew that it is written
// over, half a second in WebKit with 5,000 cards: so it is written on just these, and where they are
// many once the view rests, and so many a frame. Until then they grow and shrink with their card.
const RESTS = 150
let hand: Hand | undefined
/** What holds what was pressed, in place of the view (`take`). */
let grip: Grip | undefined
const A_FRAME = 500
const FEW = 100
/** A card with its tools: they come with the pointer on it. */
const TOOLED = '.canvas-card:has(> .card-tools)'
const SIZED = window.matchMedia?.('(pointer: coarse)').matches ? `.canvas-open, .canvas-connect, .canvas-grips, [data-frame], .canvas-line-hit, ${TOOLED}` : `.canvas-open, .canvas-card.selected > .canvas-connect, .canvas-grips, [data-frame], ${TOOLED}`
let resting: ReturnType<typeof setTimeout> | undefined
let sizing = 0
function write(on: HTMLElement | SVGElement) {
  const zoom = String(camera.value.zoom)
  if (on.style.getPropertyValue('--zoom') === zoom) return false
  on.style.setProperty('--zoom', zoom)
  return true
}
/** What has the focus, the painted line of it too. */
function sizeFocus() {
  const on = over.value?.querySelector<HTMLElement | SVGElement>(':focus')
  if (on) write(on)
  if (focusedLine.value === undefined) host.value?.style.removeProperty('--zoom')
  else write(host.value!)
}
/** What came since this was asked last, alone: of thousands that come some with each frame all that stand were looked through in each. */
const coming = new MutationObserver(sizeCame)
function sizeCame(changes: MutationRecord[] = coming.takeRecords()): void {
  for (const { addedNodes } of changes) {
    for (const came of addedNodes) {
      if (!(came instanceof Element)) continue
      // Its tools make a card one of these.
      const card = came.matches('.card-tools') ? came.parentElement : came
      for (const on of [card, ...came.querySelectorAll<HTMLElement | SVGElement>(SIZED)]) if (on?.matches(SIZED)) write(on as HTMLElement | SVGElement)
    }
  }
}
onBeforeUnmount(() => coming.disconnect())
const sized = () => over.value?.querySelectorAll<HTMLElement | SVGElement>(SIZED) ?? []
function size() {
  sizeStop()
  // Not under a press: what it went down on is what it is let go of.
  if (hand || grip) return sizeSoon()
  sizeFocus()
  const zoom = String(camera.value.zoom)
  const waiting = [...sized()].filter(({ style }) => style.getPropertyValue('--zoom') !== zoom)
  const some = () => {
    for (const on of waiting.splice(-A_FRAME)) write(on)
    if (waiting.length > 0) sizing = requestAnimationFrame(some)
  }
  // Many from the first in a frame: some now and some as the page is drawn were twice as many in one.
  if (waiting.length > A_FRAME) sizing = requestAnimationFrame(some)
  else some()
}
function sizeStop() {
  clearTimeout(resting)
  cancelAnimationFrame(sizing)
}
function sizeSoon() {
  sizeStop()
  if (!hand && !grip && sized().length <= FEW) size()
  else resting = setTimeout(size, RESTS)
}
onBeforeUnmount(sizeStop)
function look() {
  const { x, y, zoom } = camera.value
  // Looked for before anything is written: after it the browser would lay the whole diagram out for the answer.
  const sight = put ? sightOf(camera.value) : undefined
  for (const layer of [world.value, standing.value]) layer?.style.setProperty('transform', `translate(${x}px, ${y}px) scale(${zoom})`)
  const gap = GROUND.gap * zoom
  for (const [name, value] of Object.entries({ x: x % gap, y: y % gap, width: gap, height: gap, patternTransform: `translate(-${gap / 2},-${gap / 2})` })) dots.value?.setAttribute(name, String(value))
  for (const name of ['cx', 'cy', 'r']) dot.value?.setAttribute(name, String((GROUND.dot * zoom) / 2))
  painter?.look(camera.value, dimensions.value, sight)
  if (put) settle(camera.value, JSON.stringify(sight))
  put = false
}
/** The canvas itself has put the view where it is (a fit, a card brought to the middle), no hand: labels far out keep clear of its edge and of the panels over it (J130), and stay there while the view moves. */
let put = false
let settling = 0
let settled: ReturnType<typeof setTimeout> | undefined
/** What stands over the canvas may have come or gone with that: the minimap. Looked for again once the frame is drawn, where all is laid out already. */
function settle(view: View, before?: string) {
  settleStop()
  settling = requestAnimationFrame(() => {
    settled = setTimeout(() => {
      if (camera.value !== view) return
      const now = sightOf(view)
      if (JSON.stringify(now) !== before) painter?.look(view, dimensions.value, now)
    })
  })
}
function settleStop() {
  cancelAnimationFrame(settling)
  clearTimeout(settled)
}
onBeforeUnmount(settleStop)
function sightOf(view: View): Sight | undefined {
  if (view.zoom >= FAR || !root.value) return undefined
  // A label beside what is clear of the title and the toolbar is not cut by the canvas's own edge either.
  const canvas = { x: -view.x / view.zoom, y: -view.y / view.zoom, width: dimensions.value.width / view.zoom, height: dimensions.value.height / view.zoom }
  return { zoom: view.zoom, part: partShown(view, dimensions.value), panels: [...panelsOver(floatingPanels(root.value), view), ...frameEdges(canvas)] }
}
function measured() {
  const { clientWidth: width = 0, clientHeight: height = 0 } = root.value ?? {}
  if (width !== dimensions.value.width || height !== dimensions.value.height) dimensions.value = { width, height }
}
onMounted(() => {
  measured()
  painter = new Painter(host.value!, pen, props.picture, { painted, settled: () => emit('settled'), done: () => (painting.value = 'nothing'), lit: litSaid }, new RunningDots(running.value!))
  size()
  coming.observe(over.value!, { childList: true, subtree: true })
  paint()
  look()
  mark()
})

// What is selected, stepped back or pointed out is the editor's to say; the painter marks it.
const fadedCards = inject(CANVAS_FADED)
const focusedLine = ref<string>()
const linesThat = (is: (edge: ConnectionEdge) => unknown) => new Set(props.edges.filter(is).map(({ id }) => id))
/** The same set while the same lines are chosen: the lines are others with each step of a card in the hand, and with another set all that stands over the painting is rendered. */
const chosen = computed((before?: Set<string>) => {
  const now = linesThat((edge) => edge.selected)
  return before?.size === now.size && [...now].every((id) => before.has(id)) ? before : now
})
/** So with what the hints about the lines say. */
const hints = computed((before?: Map<string, readonly string[]>) => {
  const now = new Map(props.edges.flatMap(({ id, hints }) => (hints ? [[id, hints] as const] : [])))
  return before?.size === now.size && [...now].every(([id, said]) => before.get(id) === said) ? before : now
})
/** What is painted another way far out than near, as it is painted there, by its pieces' ids: what stands over the painting goes by it where a hand is, and with the names of frames (AsPainted.vue). */
const far = shallowReactive(new Map<string, Piece>())
function painted(piece: Piece, element: SVGElement) {
  motion.on(piece.id, element)
  // A line whose label waits is as it is near: so the marker of its hints stands where it is (J87).
  if (piece.as === undefined || (piece.of === 'line' && !hasPart(piece.items, 'label'))) far.delete(piece.id)
  else far.set(piece.id, piece)
}
const given = (id?: string) => (id === undefined ? [] : [id])
let shining: Lit = UNLIT
/** Of the lines that are lit those the painting has no room to say: one it says nothing of has no side for a label to stand at. */
function litSaid(pieces: readonly Piece[]) {
  const said = new Set(pieces.flatMap(({ id, items }) => (hasPart(items, 'label') ? [id] : [])))
  const lit = new Set((painter?.drawnAt ?? 1) < FAR_LABELS ? shining.lines : [])
  emit('waiting', new Set(things.value.flatMap(({ id, items }) => (lit.has(id) && !said.has(id) && hasPart(items, 'label') ? [id] : []))))
}
function mark() {
  const lines = (ids: Iterable<string>) => [...ids].map((id) => `line:${id}`)
  // Under a perspective the picture has them faded already.
  const drawnFaded = new Set(things.value.flatMap(({ id, faded }) => (faded ? [id] : [])))
  painter?.mark('is-faded', new Set([...[...(fadedCards?.value ?? [])].map((id) => `card:${id}`).filter((id) => !drawnFaded.has(id)), ...lines(linesThat((edge) => edge.faded)), ...(props.marks?.faded ?? [])]))
  painter?.mark('is-touched', new Set(lines(linesThat((edge) => edge.touched))))
  painter?.mark('is-chosen', new Set([...lines(chosen.value), ...given(props.marks?.chosen)]))
  painter?.mark('is-flowing', new Set(lines(linesThat((edge) => edge.flowing))))
  // Far out their labels say all they can (J123, J130): a selected card's lines', and one's pointed at or chosen.
  const lit = { lines: [...lines(linesThat((edge) => edge.flowing)), ...things.value.flatMap(({ id, of, thing }) => (of === 'frameLine' && byId.value.get(thing!)?.selected ? [id] : []))], pointed: [...lines(chosen.value), ...(props.marks?.pointed ?? [])] }
  if (JSON.stringify(lit) !== JSON.stringify(shining)) painter?.light((shining = lit))
  painter?.mark('is-focused', new Set(focusedLine.value === undefined ? [] : lines([focusedLine.value])))
}
watch([() => props.edges, () => props.marks, () => fadedCards?.value, focusedLine, things], mark, { flush: 'post' })
useResizeObserver(root, measured)
// The cards of a view that is left go before the page is rendered, not once more without their nodes.
watch(() => props.picture.edition.value, () => {
  const there = linesThat(() => true)
  standingThings.leave(stood.value.filter(({ of, thing }) => (of === 'card' ? byId.value.has(thing!) : of !== 'line' || there.has(thing!))))
})
watch(() => props.picture.edition.value, paint, { flush: 'post' })
watch([camera, dimensions], look, { flush: 'post' })
watch(() => camera.value.zoom, sizeSoon, { flush: 'post' })
watch(stood, () => sizeCame(), { flush: 'post' })
// Of what comes in pieces it is told with the first and the last: the bar over a card is placed anew each time.
watch([things, stood], ([all], [before]) => {
  if (all !== before || !standingThings.busy.value) emit('stands')
}, { flush: 'post' })
// A card that is selected gets its handle and its grips then, the view as it was.
watch(() => props.nodes, sizeSoon, { flush: 'post' })
watch(focusedLine, sizeFocus, { flush: 'post' })

// What moves by itself (`moves`, cardMotion.ts): the cards. The lines step back meanwhile, as they would
// jump (main.css `data-moves`). A press on the canvas ends a glide: the cards stand in their places,
// and what is pressed is what the pointer went down on, wherever it is then.
const motion = new CardMotion()
const landed = ref(false)
const moving = computed(() => (landed.value ? undefined : props.moves))
const lessMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
const inSight = ({ x, y, width, height }: Box) => {
  const { zoom, ...at } = camera.value
  const [left, top] = [x * zoom + at.x, y * zoom + at.y]
  return left < dimensions.value.width && left + width * zoom > 0 && top < dimensions.value.height && top + height * zoom > 0
}
const elementsOver = () => over.value?.querySelectorAll<HTMLElement>('.canvas-card') ?? []
/** These cards move from now on: what is painted of them, and what stands over that once it is rendered, before either is seen. */
function move(motions: ReadonlyMap<string, Motion>) {
  motion.begin(motions)
  for (const id of motions.keys()) {
    const element = painter?.elementOfPiece(id)
    if (element) motion.on(id, element)
  }
  if (motions.size > 0) void nextTick(() => elementsOver().forEach((element) => motion.on(element.dataset.for!, element)))
}
function glide(before: readonly Piece[]) {
  const elsewhere = [...cardsElsewhere(before, things.value)].filter(([, { from, to }]) => inSight(from) || inSight(to))
  // Where no card went elsewhere, one on its way goes on: a line came.
  if (elsewhere.length === 0) return
  const glides = lessMotion() || elsewhere.length > MOST ? [] : elsewhere
  // One on its way already goes on from where it is seen.
  move(new Map(glides.map(([id, { by, turn }]) => [id, { turn, by: { x: by.x + motion.off(id).x, y: by.y + motion.off(id).y } }])))
}
/** The cards that are arranged glow until they are in their places. */
let glowing: HTMLElement[] = []
function glow(cards: ReadonlySet<string>) {
  for (const { style } of glowing) style.removeProperty('box-shadow')
  glowing = [...elementsOver()].filter(({ dataset }) => cards.has(dataset.id!))
  for (const { style, dataset } of glowing) {
    const { external, kind } = byId.value.get(dataset.id!)?.data ?? {}
    const colour = external ? 'var(--muted-foreground)' : `var(--kind-${kind})`
    style.setProperty('box-shadow', `0 0 0 2px color-mix(in oklch, ${colour} 45%, transparent), 0 14px 28px -12px color-mix(in oklch, ${colour} 55%, transparent)`)
  }
}
watch(() => props.moves, () => (landed.value = false))
watch(
  () => moving.value?.how,
  (how) => {
    // The glide itself begins with the picture the cards are elsewhere in (`paint`).
    if (how === 'gliding') return motion.end()
    const cards = how ? things.value.filter((piece) => isCard(piece) && inSight(piece.rect!)) : []
    const arranged = cards.length > MOST ? [] : cards.filter(({ thing }) => moving.value!.cards?.has(thing!) ?? true)
    glow(new Set(arranged.map(({ thing }) => thing!)))
    move(new Map(lessMotion() ? [] : arranged.map(({ id, rect }, turn) => [id, { turn, around: { x: rect!.x + rect!.width / 2, y: rect!.y + rect!.height / 2 } }])))
  },
)
/** What the pointer went down on, where that was on its way. */
let pressedOn: Element | undefined
useEventListener(
  pane,
  'pointerdown',
  ({ target }: PointerEvent) => {
    pressedOn = undefined
    if (moving.value?.how !== 'gliding') return
    if (motion.any) pressedOn = target as Element
    landed.value = true
    motion.end()
  },
  { capture: true },
)
// Let go of, it is no longer there: the browser says a click of what both places are in.
useEventListener(
  window,
  'click',
  (event: MouseEvent) => {
    const on = pressedOn
    pressedOn = undefined
    if (!on || on.contains(event.target as Element)) return
    event.stopPropagation()
    event.preventDefault()
    on.dispatchEvent(new MouseEvent('click', event))
  },
  { capture: true },
)

// Gliding: the view moves to a place over some ms, at once for a reader who asked for less motion;
// a hand on the canvas takes it over where it is.
let gliding: { frame: number; done: () => void } | undefined
function stop() {
  if (!gliding) return
  cancelAnimationFrame(gliding.frame)
  gliding.done()
  gliding = undefined
}
onBeforeUnmount(() => {
  stop()
  painter?.stop()
})
function arrive(at: View) {
  put = true
  camera.value = at
}
function go(to: View, duration = 0): Promise<void> {
  stop()
  if (duration <= 0 || lessMotion()) {
    arrive(to)
    return Promise.resolve()
  }
  const from = camera.value
  const middleOf = (view: View) => ({ x: (dimensions.value.width / 2 - view.x) / view.zoom, y: (dimensions.value.height / 2 - view.y) / view.zoom })
  const [a, b] = [middleOf(from), middleOf(to)]
  return new Promise((done) => {
    let began: number | undefined
    const step = (now: number) => {
      began ??= now
      const part = Math.min(1, (now - began) / duration)
      if (part === 1) {
        gliding = undefined
        arrive(to)
        done()
        return
      }
      const eased = part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2
      camera.value = centred({ x: a.x + (b.x - a.x) * eased, y: a.y + (b.y - a.y) * eased }, from.zoom * (to.zoom / from.zoom) ** eased, dimensions.value)
      gliding = { frame: requestAnimationFrame(step), done }
    }
    gliding = { frame: requestAnimationFrame(step), done }
  })
}
const zoomBy = (factor: number) => go(zoomed(camera.value, camera.value.zoom * factor, { x: dimensions.value.width / 2, y: dimensions.value.height / 2 }, limits.value))

const byId = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
provideSurface({
  root,
  transform: computed(() => [camera.value.x, camera.value.y, camera.value.zoom] as const),
  dimensions,
  minZoom: computed(() => props.minZoom),
  maxZoom: computed(() => props.maxZoom),
  getNodes: computed(() => props.nodes),
  getNode: (one) => byId.value.get(one),
  setViewport: (view) => go(view),
  setCenter: (x, y, { zoom, duration }) => go(centred({ x, y }, zoom, dimensions.value), duration),
  zoomIn: () => zoomBy(ZOOM_STEP),
  zoomOut: () => zoomBy(1 / ZOOM_STEP),
  fitView({ nodes, padding, maxZoom }) {
    const boxes = nodes.flatMap(({ id: one }) => byId.value.get(one) ?? []).map(rectOf)
    return boxes.length > 0 ? go(near(boxes, dimensions.value, padding, { min: props.minZoom, max: maxZoom })) : Promise.resolve()
  },
})

defineExpose({
  camera,
  dimensions,
  hold,
  /** The zoom what is painted is drawn at. */
  drawnAt: () => painter?.drawnAt ?? camera.value.zoom,
  /** All there is, as it is shown now. */
  things,
  /** The view moves by so many px of the canvas. */
  pan: ({ x, y }: { x: number; y: number }) => void (camera.value = { ...camera.value, x: camera.value.x + x, y: camera.value.y + y }),
})

// Selecting: a press on a card selects it alone, with a key held it adds it or
// takes it out; one on a line chooses it; one on neither lets all go.
const KEYS: Record<string, 'ctrlKey' | 'metaKey' | 'shiftKey'> = { Control: 'ctrlKey', Meta: 'metaKey', Shift: 'shiftKey' }
const adds = (event: MouseEvent | KeyboardEvent) => props.several || ALSO_SELECT.some((key) => event[KEYS[key]!])
function selectCards(wanted: (node: ObjectNode) => boolean) {
  if (props.nodes.some((node) => (node.selected ?? false) !== wanted(node))) emit('update:nodes', props.nodes.map((node) => ((node.selected ?? false) === wanted(node) ? node : { ...node, selected: wanted(node) })))
}
function selectCard(id: string, also: boolean) {
  const now = byId.value.get(id)?.selected ?? false
  if (also) selectCards((node) => (node.id === id ? !now : (node.selected ?? false)))
  else selectCards((node) => node.id === id)
}
function letGo() {
  selectCards(() => false)
  for (const id of chosen.value) emit('line', id, false)
}
/** What a press is on: for a tap what the finger went down on (`tapped`), else what the browser says. */
let tapped: Element | undefined
const targetOf = (event: Event) => tapped ?? (event.target as Element)
const cardIn = (event: Event) => targetOf(event).closest<HTMLElement>('.canvas-card')
const lineIn = (event: Event) => targetOf(event).closest(LINE_SELECTOR)?.getAttribute('data-id') ?? undefined

/** The piece an element is of that is chosen by itself: neither a card nor a line of the view. */
function pickOn(on: Element): Piece | undefined {
  const id = on.closest('[data-pick]')?.getAttribute('data-pick')
  return id ? things.value.find((piece) => piece.id === id) : undefined
}
const pickIn = (event: Event) => pickOn(targetOf(event))

/** What is painted here and is pressed: far out, a line's label and a frame's name, which stand elsewhere there. */
function signIn(event: MouseEvent): Piece | undefined {
  const [at, { x, y, zoom }] = [onCanvas(event), camera.value]
  const sign = painter?.signAt({ x: (at.x - x) / zoom, y: (at.y - y) / zoom })
  return sign && props.handle(sign)?.pointer ? sign : undefined
}

/** A line pressed by its painted label has the focus as one pressed by itself, for the keys that come next: Escape lets go of it. */
function focusOn({ of, id, thing }: Piece) {
  const at = of === 'line' ? `${LINE_SELECTOR}[data-id="${CSS.escape(thing!)}"]` : `[data-pick="${CSS.escape(id)}"]`
  over.value?.querySelector<SVGElement>(at)?.focus({ preventScroll: true })
}

function onClick(event: MouseEvent) {
  const card = cardIn(event)?.dataset.id
  const line = lineIn(event)
  const pick = pickIn(event)
  const sign = card === undefined && line === undefined && !pick ? signIn(event) : undefined
  if (sign && sign.of !== 'group') focusOn(sign)
  if (card !== undefined) {
    selectCard(card, adds(event))
    if (secondTap(event)) pressTwice(event)
  } else if (line !== undefined) emit('line', line, true)
  else if (pick) emit('pick', picked(pick, event))
  else if (sign?.of === 'line') emit('line', sign.thing!, true)
  else if (sign?.of === 'group') emit('frame', sign.thing!, adds(event))
  else if (sign) emit('pick', picked(sign, event))
  else {
    letGo()
    emit('ground')
  }
}
const picked = ({ id, of, thing }: Piece, at: MouseEvent, more: Pick<CanvasPick, 'part' | 'twice'> = {}): CanvasPick => ({ id, of, ...(thing !== undefined && { thing }), at: { x: at.clientX, y: at.clientY }, ...more })
/** The piece of a card, a line or the name of a frame an event is on. */
const pieceIn = (event: Event) => {
  const id = targetOf(event).closest('[data-for]')?.getAttribute('data-for')
  return id ? things.value.find((piece) => piece.id === id) : undefined
}
/** Whether an event is on the name of a card, where it is painted. */
function onName(event: MouseEvent, piece: Piece): boolean {
  const { x, y } = onCanvas(event)
  const view = camera.value
  const at = { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom }
  return wordsOf(far.get(piece.id) ?? piece).some(({ part, box }) => part === 'title' && at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height)
}
/** A second press on the same (J123), but on a button or a link of a card: to open it, or to write on it. */
function pressTwice(event: MouseEvent) {
  const piece = pieceIn(event)
  if (!piece || targetOf(event).closest('button:not(.canvas-frame-name), a')) return
  const data = byId.value.get(piece.thing ?? '')?.data
  const name = data !== undefined && onName(event, piece)
  const twice = data ? pressedTwice(data, { name, locked: props.frozen ?? false }) : props.frozen || !['line', 'group'].includes(piece.of) ? undefined : 'form'
  if (twice) emit('pick', picked(piece, event, { twice, ...(name && { part: 'title' }) }))
}
// Two taps of a finger, for which WebKit sends no double-click (doubleTap.ts).
const clicks = clickCounter()
let finger: number | undefined
let lastTap: Tap | undefined
/** What the finger went down on, and where. */
let down: { on: Element; clientX: number; clientY: number } | undefined
useEventListener(pane, 'pointerdown', (event: PointerEvent) => {
  finger = event.pointerType === 'touch' ? performance.now() : undefined
  down = finger === undefined ? undefined : { on: event.target as Element, clientX: event.clientX, clientY: event.clientY }
})
// WebKit gives a tap to a button some px beside it: one on the middle of a small card opened it by its
// magnifier (J120). A finger presses what it went down on; what a button there has for its room is its own.
const PRESSED = `a, button, .canvas-card, ${LINE_SELECTOR}, [data-pick]`
useEventListener(
  pane,
  'click',
  (event: MouseEvent) => {
    // One from the keyboard or from a script (`detail`) is no tap.
    if (finger === undefined || event.detail === 0 || !down?.on.isConnected) return
    const { on, clientX, clientY } = down
    const meant = on.closest<HTMLElement>(PRESSED)
    if (meant === (event.target as Element).closest(PRESSED)) return
    event.stopPropagation()
    event.preventDefault()
    if (meant?.matches('a, button')) return meant.click()
    const { shiftKey, ctrlKey, metaKey } = event
    tapped = on
    onClick(new MouseEvent('click', { clientX, clientY, shiftKey, ctrlKey, metaKey }))
    tapped = undefined
  },
  { capture: true },
)
function secondTap(event: MouseEvent): boolean {
  if (finger === undefined || props.several) return ((lastTap = undefined), false)
  const before = lastTap && { ...lastTap, answered: lastTap.answered ?? finger }
  const tap: Tap = { at: finger, x: event.clientX, y: event.clientY, click: clicks() }
  lastTap = tap
  requestAnimationFrame(() => setTimeout(() => (tap.answered = performance.now())))
  if (!isDoubleTap(before, tap)) return false
  lastTap = undefined
  return true
}
function onContextMenu(event: MouseEvent) {
  // On a Mac, Ctrl and a press open the menu, and nobody tells of the hand that lets go: what it took goes back.
  if (held.value) {
    held.value = false
    letGoOfGrip('cancel')
    hands('up', [])
  }
  const card = cardIn(event)?.dataset.id
  if (card === undefined && (lineIn(event) !== undefined || pickIn(event))) return
  event.preventDefault()
  emit('menu', { x: event.clientX, y: event.clientY }, card)
}
/** Enter and Space select what has the focus, Escape lets it go; the editor's own keys come before (useCanvasKeys.ts) and after. */
function onKey(event: KeyboardEvent) {
  const on = event.target as HTMLElement
  const [card, line, pick] = [cardIn(event), lineIn(event), pickIn(event)]
  if (pick && ['Enter', ' '].includes(event.key)) {
    event.preventDefault()
    const { left, top } = on.getBoundingClientRect()
    emit('pick', picked(pick, new MouseEvent('click', { clientX: left, clientY: top })))
  }
  if (!['Enter', ' ', 'Escape'].includes(event.key) || (card !== on && !on.matches(LINE_SELECTOR))) return
  const wanted = event.key !== 'Escape'
  if (card) {
    if (wanted) selectCard(card.dataset.id!, adds(event))
    else selectCards((node) => node.id !== card.dataset.id && (node.selected ?? false))
  } else if (line !== undefined) emit('line', line, wanted)
  if (!wanted) on.blur()
}
/** A card or a part of a diagram out of sight comes to the middle as the keyboard comes to it. */
function onFocusIn(event: FocusEvent) {
  const card = cardIn(event)
  focusedLine.value = lineIn(event)
  sizeFocus()
  const on = event.target as Element
  if ((card && card !== on) || !on.matches(':focus-visible')) return
  const node = byId.value.get(card?.dataset.id ?? '')
  const box = node ? { ...node.position, width: Number(node.width ?? 0), height: Number(node.height ?? 0) } : pickIn(event)?.box
  if (!box) return
  const { x, y, zoom } = camera.value
  const [left, top] = [box.x * zoom + x, box.y * zoom + y]
  if (left < dimensions.value.width && left + box.width * zoom > 0 && top < dimensions.value.height && top + box.height * zoom > 0) return
  void go(centred({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, zoom, dimensions.value))
}

// The wheel, the mouse and fingers. What is painted takes no pointer: it comes and goes as the view
// moves, and the browser sends a finger's moves to the element it went down on, there or not. What
// stands over it stays.
const mac = /mac/i.test(navigator.userAgent)
/** A place in the window as one on the canvas. */
function onCanvas({ clientX, clientY }: { clientX: number; clientY: number }) {
  const { left, top } = root.value!.getBoundingClientRect()
  return { x: clientX - left, y: clientY - top }
}
useEventListener(
  pane,
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault()
    stop()
    const turn = { at: onCanvas(event), x: event.deltaX, y: event.deltaY, mode: event.deltaMode, ctrl: event.ctrlKey, shift: event.shiftKey, zoomKey: mac ? event.metaKey : event.ctrlKey, mac }
    camera.value = wheeled(camera.value, turn, dimensions.value, limits.value)
  },
  { passive: false },
)

const held = ref(false)
/** What the mouse went down on shows the hand that holds it, as the pane does: it goes with the hand. The rest keeps its own (main.css `.canvas-camera`). */
let holds: HTMLElement | SVGElement | undefined
watch(held, (now) => {
  if (now && holds && getComputedStyle(holds).cursor === 'grab') return holds.style.setProperty('cursor', 'grabbing')
  holds?.style.removeProperty('cursor')
  holds = undefined
}, { flush: 'sync' })
function hands(what: 'down' | 'move' | 'up', fingers: { id: number; x: number; y: number }[]) {
  if (what === 'down') stop()
  const now = touched(camera.value, hand, what, fingers, limits.value)
  hand = now.hand
  camera.value = now.camera
}
const MOUSE = -1
let pressed: { x: number; y: number } | undefined
/** What a press takes, if anything takes it: not one on what is to press of a card. A state change is a button, and dragged too. */
function taken(event: Event, at: { x: number; y: number }): Grip | undefined {
  const on = pressedOn ?? (event.target as Element)
  // While they are arranged the cards are on their way elsewhere already.
  if (!props.take || moving.value?.how === 'thinking' || on.closest('button:not([data-pick]), a, input, textarea, select')) return undefined
  const pick = pickOn(on)
  return props.take({ at, shift: (event as MouseEvent).shiftKey, adds: adds(event as MouseEvent), card: on.closest<HTMLElement>('.canvas-card')?.dataset.id, ...(pick && { piece: { id: pick.id, of: pick.of, thing: pick.thing, box: pick.box } }), line: on.closest('.canvas-connect') !== null, size: on.closest<HTMLElement>('[data-size-grip]')?.dataset.sizeGrip as ResizeGrip | undefined })
}
/** The click that ends a pan or a drag presses nothing, a link neither: kept from it alone, the browser would follow it and load the page. */
function noClick() {
  pressedOn = undefined
  const nothing = (click: MouseEvent) => {
    click.stopPropagation()
    click.preventDefault()
  }
  window.addEventListener('click', nothing, { capture: true })
  const over = () => {
    window.removeEventListener('click', nothing, { capture: true })
    for (const press of ['pointerdown', 'keydown']) window.removeEventListener(press, over, { capture: true })
  }
  // The next press is one of its own, also where a busy page is late with its timers: a key's too, as Enter in a form is a click on its button.
  for (const press of ['pointerdown', 'keydown']) window.addEventListener(press, over, { capture: true })
  setTimeout(over)
}
function letGoOfGrip(how: 'cancel' | { x: number; y: number }) {
  const before = grip
  grip = undefined
  if (how === 'cancel') before?.cancel()
  else before?.drop(how)
}
// Escape puts back what is in the hand, before any key of the editor's.
useEventListener(
  window,
  'keydown',
  (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !grip) return
    event.stopPropagation()
    letGoOfGrip('cancel')
  },
  { capture: true },
)
useEventListener(window, 'blur', () => letGoOfGrip('cancel'))
onBeforeUnmount(() => letGoOfGrip('cancel'))
useEventListener(pane, 'mousedown', (event: MouseEvent) => {
  // The left button and the wheel's; with Ctrl on a card only, which goes along with those selected.
  if (event.button > 1 || (event.ctrlKey && !cardIn(event))) return
  // The wheel's would start to scroll by itself where there is anything to scroll.
  if (event.button === 1) event.preventDefault()
  pressed = onCanvas(event)
  holds = event.target === pane.value ? undefined : (event.target as HTMLElement | SVGElement)
  held.value = true
  grip = event.button === 0 ? taken(event, pressed) : undefined
  if (grip) stop()
  else hands('down', [{ id: MOUSE, ...pressed }])
})
useEventListener(window, 'mousemove', (event: MouseEvent) => {
  if (grip) grip.move(onCanvas(event))
  else if (held.value) hands('move', [{ id: MOUSE, ...onCanvas(event) }])
})
useEventListener(window, 'mouseup', (event: MouseEvent) => {
  if (!held.value) return
  held.value = false
  letGoOfGrip(onCanvas(event))
  hands('up', [])
  if (pressed && moved(pressed, onCanvas(event))) noClick()
})
// A hand over the page selects no words of it: WebKit would drag those at the next press, and send no move of the mouse.
useEventListener(window, ['selectstart', 'dragstart'], (event: Event) => held.value && event.preventDefault())
const fingersOf = (event: TouchEvent) => [...event.touches].filter(({ target }) => target instanceof Node && pane.value?.contains(target)).map((touch) => ({ id: touch.identifier, ...onCanvas(touch) }))
/** Where the finger is that holds on to something. */
let fingerAt = { x: 0, y: 0 }
useEventListener(
  pane,
  'touchstart',
  (event: TouchEvent) => {
    const fingers = fingersOf(event)
    // A second finger is for the view: what the first held goes back.
    if (grip) letGoOfGrip('cancel')
    else if (fingers.length === 1 && !hand) {
      pressed = fingerAt = { x: fingers[0]!.x, y: fingers[0]!.y }
      grip = taken(event, fingerAt)
    }
    if (grip) stop()
    else hands('down', fingers)
  },
  { passive: true },
)
useEventListener(
  pane,
  'touchmove',
  (event: TouchEvent) => {
    const fingers = fingersOf(event)
    if (!grip) return hands('move', fingers)
    if (fingers[0]) fingerAt = { x: fingers[0].x, y: fingers[0].y }
    grip.move(fingerAt)
  },
  { passive: true },
)
useEventListener(
  pane,
  ['touchend', 'touchcancel'],
  (event: TouchEvent) => {
    if (!grip) return hands('up', fingersOf(event))
    if (pressed && moved(pressed, fingerAt)) noClick()
    letGoOfGrip(event.type === 'touchend' ? fingerAt : 'cancel')
  },
  { passive: true },
)
</script>

<template>
  <!-- Clipped, not hidden: a hidden overflow scrolls to what takes the focus, beside the camera. -->
  <div ref="root" :style="{ '--arrowhead-in-ink': `url(#${pen.marker(IN_INK)})` }" :data-movable="movable || undefined" :data-draws="draws || undefined" :data-moves="moving && (moving.by === 'history' ? 'travelling' : moving.how)" class="display-canvas relative size-full overflow-clip">
    <span :id="`${id}-keys`" hidden>{{ CARD_KEYS }}</span>
    <div
      ref="pane"
      class="absolute inset-0 touch-none select-none"
      :class="held ? 'cursor-grabbing' : 'cursor-grab'"
      data-testid="canvas-pane"
      @click="onClick"
      @dblclick="pressTwice"
      @contextmenu="onContextMenu"
      @keydown="onKey"
      @focusin="onFocusIn"
      @focusout="focusedLine = undefined"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        <pattern :id="`${id}-ground`" ref="dots" patternUnits="userSpaceOnUse"><circle ref="dot" fill="var(--canvas-dot)" /></pattern>
        <rect width="100%" height="100%" :fill="`url(#${id}-ground)`" />
      </svg>
      <div ref="world" class="canvas-camera pointer-events-none absolute top-0 left-0 origin-top-left">
        <svg class="canvas-painting absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true" data-testid="painting">
          <defs ref="markers" />
          <g ref="host" />
        </svg>
        <div ref="running" class="canvas-running" aria-hidden="true" />
        <div ref="over">
          <div :key="sheet"><CanvasThings :pieces="stood" :handle="handle" :nodes="byId" :far="far" :chosen="chosen" :hints="hints" :picked="marks?.chosen" :current="marks?.current" :keys="`${id}-keys`" :empty="empty" :frozen="frozen" :framed="framed" :writing="writing" @vue:mounted="rendered" @vue:updated="rendered" @group="(id, also) => emit('frame', id, also)" @unframe="(id) => emit('unframe', id)" @part="(piece, part, event) => emit('pick', picked(piece, event, { part }))" /></div>
        </div>
        <slot name="moving" />
      </div>
    </div>
    <!-- Beside what a press moves or selects: a press on what stands here is its own. -->
    <div ref="standing" class="pointer-events-none absolute top-0 left-0 origin-top-left"><slot name="standing" /></div>
    <slot />
  </div>
</template>
