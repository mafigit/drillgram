<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Panel, storeToRefs, useVueFlow, useVueFlowStore } from '@xyflow/vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { KeyboardIcon, MaximizeIcon, MinusIcon, PlusIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SHORTCUTS } from './shortcuts'
import { FRAME } from '@drillgram/model'
import { CARD } from './geometry'
import type { Box } from './geometry'
import { TITLE_ROOM, TOOLBAR_HEIGHT, placeFit, toolbarRoom } from './fit'
import { useKeyboard, useNarrow } from '../../composables/useTouch'
import { floatingPanels } from './formPlace'
import { FAR_NAME_MOST, farLabelFont, litLabelFont } from './farLabels'
import { farBoundaryFont, farGroupFont } from './frameNames'
import { liftClearOf } from './clearOfForm'

const props = defineProps<{
  /**
   * The card that was just added. If it is not fully on screen, the view zooms out to show all,
   * and when even that cannot show it (a phone), the card is brought to the middle. `whole`: many
   * came at once (an example, an import), the last of them asks for all of them to be shown:
   * fitted unless every card and every frame is in sight (a frame can lie under the toolbar
   * while all its cards are clear of it). `fitted`: the view is fitted, the card never brought to
   * the middle alone (a lesson's "Do it for me" beside a wide canvas: its next step reads the view
   * whole, J120).
   */
  reveal?: { id: string; whole?: boolean; fitted?: boolean }
  /** The card to bring to the middle of the canvas: the one the search went to. */
  centre?: { id: string }
  /**
   * The diagram that is open. When another one opens with cards out of sight, it is fitted.
   * Unset on a reload onto a diagram with a panel in its corner until that panel is measured: named
   * then, the diagram is opened as when another one was open before.
   */
  diagram?: string
  /** Room a panel takes in the top right corner, there whatever is in sight: a card under it is out of sight. */
  corner?: { width: number; height: number }
  /** Each new one says the key took another size (CanvasKey.vue): a card it grew over is shown again. */
  keyResized?: object
  /**
   * Room the minimap takes in the top right corner, which shows only while the diagram does not
   * fit (`fits`, J45): a card under it is out of sight then. A fit keeps it only where the
   * diagram cannot be shown whole without it.
   */
  minimap?: { width: number; height: number }
  /** The open diagram draws a frame around its cards (an opened box): a fit leaves room for it. */
  framed?: boolean
  /**
   * That frame where it is drawn, px of the diagram: a fit shows it whole as it shows a group's,
   * not with the frame's full room on the screen around the outermost cards, which at a fit far
   * out was room for a frame some three times its size, and none of it where the cards around the
   * frame stand further out than it (#66).
   */
  boundary?: { x: number; y: number; width: number; height: number }
  /**
   * Whether the lines' labels are drawn at this size of a label zoomed out (`farLabelFont`): drawn
   * larger with room for each, or always. Where they are not, they wait (main.css
   * `.is-far-labels`), and a fit far out need not show where they would stand (#66). None: a fit
   * always shows them.
   */
  labelsDrawnAt?: (font: number) => boolean
  /** The frames around cards (groups, J52 and J79), which reach out past their cards: a fit shows them whole. */
  frames?: readonly { x: number; y: number; width: number; height: number }[]
  /** The labels of the lines, which can reach out past the cards too (J13): a fit shows them whole. */
  labels?: readonly { x: number; y: number; width: number; height: number }[]
  /** Cards to show big enough to work on, clear of `room` px at the bottom of the canvas (the tour's card on a phone). */
  near?: { ids: string[]; room: number; most?: number }
  /** Each new one asks for the whole diagram to be shown: the tour, on a small diagram it opened after a large one. */
  whole?: object
  /**
   * The viewer's (J80): the whole diagram in the middle when it first opens, wherever its cards
   * stand (a frame of any size), and only the keys that change nothing in the legend.
   */
  readOnly?: boolean
  /**
   * The diagram grows downwards, a row at a time (a UML sequence diagram, J107): a fit puts it at
   * the top of the canvas, not in the middle, and what comes next has the room under it.
   */
  top?: boolean
  /** The people (C4's persons): with the boxes with parts what a fit shows where the whole diagram would be too small to read (#78). */
  people?: readonly string[]
  /**
   * Where a form lies over the canvas (a new box's, in the toolbar, J127), in px of the canvas:
   * the view moves up until the cards under it are clear of it, and back when it is gone, unless
   * the view was moved since.
   */
  cover?: { x: number; y: number; width: number; height: number }
}>()

type Room = { width: number; height: number }

const emit = defineEmits<{
  /** Whether every card and every frame is in sight, the minimap aside: it shows only while not (J45). */
  fits: [boolean]
  /** The size a line's label is drawn at where the view has room for it, px of the diagram (farLabels.ts): it changes only in steps. */
  labelFont: [number]
  /** The size the opened box's name is drawn at on its frame, px of the diagram (frameNames.ts `farBoundaryFont`, #76): in steps. */
  nameFont: [number]
  /** The size the names of the frames around cards are drawn at, px of the diagram (frameNames.ts `farGroupFont`, J136): in steps. */
  groupFont: [number]
  /** The size a selected card's line labels are drawn at far out, px of the diagram (farLabels.ts `litLabelFont`, #69); 12 nearer, where they are not grown. */
  litFont: [number]
  /** The part of the diagram on the canvas, px of the diagram, while not all of it is (#78); none else. */
  part: [Box | undefined]
  /** The panels floating over the canvas, px of the diagram, in steps as the view moves: far labels keep clear of them (#77, #78). */
  panels: [Box[]]
  /** Whether the pointer rests where it was as the view moved: the line it is over is not pointed at (#78). */
  resting: [boolean]
}>()

const { zoomIn, zoomOut, fitView, setViewport, getNode, getNodes, setCenter } = useVueFlow()
/** The legend of the keys, only where there are keys to press. */
const keyboard = useKeyboard()
const { transform, dimensions, vueFlowRef, minZoom } = storeToRefs(useVueFlowStore())

/** The room the key takes bottom left (CanvasKey.vue), as it stands now: from the left edge and from the bottom. */
/** A phone's window: the key folds into the row above the toolbar there (CanvasKey.vue). */
const narrow = useNarrow()

function keyRoom(): { width: number; height: number } | undefined {
  // On a phone the key folds into the row above the toolbar (CanvasKey.vue), in the toolbar's room.
  if (narrow.value) return undefined
  const canvas = vueFlowRef.value?.getBoundingClientRect()
  const key = vueFlowRef.value?.querySelector('[data-canvas-key]')?.getBoundingClientRect()
  if (!canvas || !key || key.width === 0) return undefined
  return { width: key.right - canvas.left, height: canvas.bottom - key.top }
}

/**
 * The room these controls take bottom right, as they stand now: from the right edge and from the
 * bottom. On a phone they stand above the toolbar, in its room, but for "Model views" over the zoom,
 * which the part a fit shows keeps clear of too (#78).
 */
const controlsPanel = ref<{ $el: HTMLElement }>()
// How high these controls stand, the status over the zoom included, as `--controls-room` on the
// canvas: on a phone the unfolded key stands over them (CanvasKey.vue, J173).
// So too the room left above them under the title (`--key-room`): the key, as high as that at most,
// stays clear of the tabs on a short canvas (a lesson's sheet under it, J119).
function controlsRoomSaid() {
  const flow = vueFlowRef.value
  const high = Math.round(controlsPanel.value?.$el?.offsetHeight ?? 0)
  if (!flow) return
  flow.style.setProperty('--controls-room', `${high}px`)
  flow.style.setProperty('--key-room', `${Math.max(0, Math.round(flow.clientHeight - TOOLBAR_HEIGHT - high - 6 - TITLE_ROOM))}px`)
}
useResizeObserver(computed(() => controlsPanel.value?.$el), controlsRoomSaid)
useResizeObserver(vueFlowRef, controlsRoomSaid)
function controlsRoom(): { width: number; height: number } | undefined {
  const canvas = vueFlowRef.value?.getBoundingClientRect()
  const panel = controlsPanel.value?.$el?.getBoundingClientRect?.()
  if (!canvas || !panel || panel.width === 0) return undefined
  return { width: canvas.right - panel.left, height: canvas.bottom - panel.top }
}

/**
 * The whole diagram on the canvas, clear of the title, the toolbar, the minimap, the key and these
 * controls (fit.ts); at its top when it grows downwards (`top`). Never smaller than its cards' names
 * can be read: where the whole does not fit at that zoom, the part with the people and the boxes
 * with parts, and the status says the rest is a drag away (#78).
 */
/** `asked`: "Fit to screen" was pressed: it is told that not all fits, however often that was said (J156). */
async function fit(asked = false) {
  const nodes = getNodes.value
  const boxOf = (node: (typeof nodes)[number]) => ({
    x: node.position.x,
    y: node.position.y,
    width: typeof node.width === 'number' ? node.width : CARD.width,
    height: typeof node.height === 'number' ? node.height : CARD.height,
  })
  const cards = nodes.map(boxOf)
  // What is shown first where not all can be: the people (C4's persons) and the boxes with parts.
  const opens = (data: unknown) => {
    const card = data as { opens?: boolean; parts?: number } | undefined
    return card?.opens === true && (card.parts ?? 0) > 0
  }
  const focus = cards.filter((_, at) => props.people?.includes(nodes[at]!.id) || opens(nodes[at]!.data))
  const frames = [...(props.frames ?? []), ...(props.boundary ? [props.boundary] : [])]
  const labels = props.labels ?? []
  // Beside a lesson (LessonPanel.vue) the course's diagram is shown whole as before, as small as it
  // takes: its steps are done on cards anywhere on it, and a canvas a lesson narrowed to 480 px
  // would show a few of them (#78 leaves it to the owner).
  const lesson = vueFlowRef.value?.ownerDocument.querySelector('aside[aria-label="Lesson"]') != null
  // On a phone the controls stand in the toolbar's room, but for "Model views": only the part a fit
  // shows keeps clear of them. The status that says the rest is a drag away stands over the zoom
  // once it shows.
  const controls = controlsRoom()
  const room = { least: lesson ? minZoom.value : undefined, framed: props.framed && !props.boundary, corner: props.corner, minimap: props.minimap, key: keyRoom(), controls: narrow.value ? undefined : controls, above: narrow.value ? controls : undefined, said: notAll.value ? 0 : SAID, top: props.top, focus, frames }
  const shown = (beyond: readonly Box[], maxZoom = 1) => placeFit(cards, dimensions.value, { ...room, maxZoom }, beyond)
  let view = shown([...frames, ...labels])
  // Where the labels wait at that zoom, they are not drawn: what is, the cards and the frames, as
  // large as it fits while they still wait (#66). A label the engine put far beside its line kept
  // the opened Kubernetes Cluster on a tablet at 0.26, where its names are 9 px.
  if (labels.length > 0 && labelsWaitAt(view.zoom)) {
    const bare = shown(frames, Math.min(1, FAR_LABELS - 0.005))
    if (bare.zoom > view.zoom && labelsWaitAt(bare.zoom)) view = bare
  }
  resting()
  // The press on "Fit to screen" moved the view, not the user's pan: the status is not heard by it.
  if (asked) gestured = false
  await setViewport({ x: view.x, y: view.y, zoom: view.zoom })
  await nextTick()
  say(cards.length > 0 && !view.whole && !allInSight(), asked)
}

/** Whether the lines' labels wait at this zoom: not drawn, unless their line is pointed at or tapped. */
function labelsWaitAt(zoom: number): boolean {
  return props.labelsDrawnAt !== undefined && zoom < FAR_LABELS && !props.labelsDrawnAt(farLabelFont(zoom))
}

// A fit that cannot show it all says so, until the view is zoomed or panned: in two lines over the
// zoom, which take this much more room there (`text-xs`, `py-1`, the gap).
const notAll = ref(false)
const SAID = 48
let stopSaying: (() => void) | undefined
/**
 * The diagrams whose status went with a pan or a zoom of the user's own (J156): it was heard there,
 * and a fit by itself of the same diagram after that (back from another view) does not say it
 * again; it stood over the diagram on a phone each time. Another diagram's is news (J123).
 * "Fit to screen" pressed says it, as its answer.
 */
const heard = new Set<string | undefined>()
/**
 * A press, a touch, a key or a wheel on the canvas since the status was said: what moved the view
 * was the user. Only there: the press on a menu that loads another example, or opens another view,
 * is no pan, and the fit after it said nothing on that diagram again (J90).
 */
let gestured = false
useEventListener(
  vueFlowRef,
  ['pointerdown', 'touchstart', 'wheel', 'keydown'],
  (event: Event) => {
    // A shortcut (Ctrl+Z, Cmd+D) changes the diagram, not where it is looked at.
    if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey)) return
    gestured = true
  },
  { capture: true, passive: true },
)
// Another diagram: what was pressed before was not on it.
watch(
  () => props.diagram,
  () => (gestured = false),
  { flush: 'sync' },
)
function say(now: boolean, asked = false) {
  stopSaying?.()
  stopSaying = undefined
  notAll.value = now && (asked || !heard.has(props.diagram))
  if (!notAll.value) return
  gestured = false
  const fitted = [...transform.value]
  const diagram = props.diagram
  stopSaying = watch(transform, (moved) => {
    if (!moved.some((value, i) => Math.abs(value - fitted[i]!) > 0.5)) return
    if (gestured) heard.add(diagram)
    say(false)
  })
}

// A line under a pointer that has not moved since the view did (the press that loaded the
// example, the button it was on gone) is not pointed at: its label keeps waiting far out
// (main.css `.is-resting`) until the pointer moves or presses (#78).
let pointer: { x: number; y: number } | undefined
let restingAt: { x: number; y: number } | undefined
function resting() {
  restingAt = pointer ?? { x: -1, y: -1 }
  vueFlowRef.value?.classList.add('is-resting')
  emit('resting', true)
}
function moved(event: PointerEvent) {
  pointer = { x: event.clientX, y: event.clientY }
  if (!restingAt) return
  if (event.type === 'pointermove' && Math.hypot(event.clientX - restingAt.x, event.clientY - restingAt.y) < 3) return
  restingAt = undefined
  vueFlowRef.value?.classList.remove('is-resting')
  emit('resting', false)
}
useEventListener(window, 'pointermove', moved, { capture: true, passive: true })
useEventListener(window, 'pointerdown', moved, { capture: true, passive: true })

/**
 * Whether a card is in sight: on the canvas, clear of the toolbar and of the minimap. On a
 * diagram with a frame around its cards, with the room the frame takes beyond them: the frame
 * is no card, and a card at the edge of the screen has its frame cut off. `corner`: the room taken
 * top right, the one there is unless another is asked about.
 */
function inSight(node: { position: { x: number; y: number }; width?: unknown; height?: unknown }, corner: Room | null = cornerRoom.value ?? null, canvas: Room = dimensions.value): boolean {
  const [x, y, zoom] = transform.value
  const left = node.position.x * zoom + x
  const top = node.position.y * zoom + y
  const right = left + (typeof node.width === 'number' ? node.width : CARD.width) * zoom
  const bottom = top + (typeof node.height === 'number' ? node.height : CARD.height) * zoom
  // The frame of the opened box is seen as itself where it is known (`allInSight`), else as its room around each card.
  const room = props.framed && !props.boundary ? { side: FRAME.side * zoom, top: FRAME.top * zoom, bottom: FRAME.bottom * zoom } : { side: 0, top: 0, bottom: 0 }
  const { width: canvasWidth, height: canvasHeight } = canvas
  if (left - room.side < 0 || top - room.top < 0 || right + room.side > canvasWidth || bottom + room.bottom > canvasHeight - toolbarRoom(canvasWidth)) return false
  return !corner || right <= canvasWidth - corner.width || top >= corner.height
}

/** Whether no panel floating over the canvas (formPlace.ts) but the title lies over a card. */
function clearOfPanels(node: { position: { x: number; y: number }; width?: unknown; height?: unknown }): boolean {
  const canvas = vueFlowRef.value
  if (!canvas) return true
  const [x, y, zoom] = transform.value
  const card = {
    x: node.position.x * zoom + x,
    y: node.position.y * zoom + y,
    width: (typeof node.width === 'number' ? node.width : CARD.width) * zoom,
    height: (typeof node.height === 'number' ? node.height : CARD.height) * zoom,
  }
  return floatingPanels(canvas, undefined, { title: false }).every((p) => card.x >= p.x + p.width || p.x >= card.x + card.width || card.y >= p.y + p.height || p.y >= card.y + card.height)
}

/**
 * Whether the view's title row lies over none of the cards: a diagram shown whole is not shown
 * under it (J153: an imported package came in half under the title, as a card on the canvas's top
 * edge is in sight).
 */
function allClearOfTitle(): boolean {
  const canvas = vueFlowRef.value
  const title = canvas?.querySelector('.view-title-panel')?.getBoundingClientRect()
  if (!canvas || !title || title.height === 0) return true
  const room = canvas.getBoundingClientRect()
  const [x, y, zoom] = transform.value
  const top = { x: title.left - room.left, y: title.top - room.top, width: title.width, height: title.height }
  return getNodes.value.every((node) => {
    const card = {
      x: node.position.x * zoom + x,
      y: node.position.y * zoom + y,
      width: (typeof node.width === 'number' ? node.width : CARD.width) * zoom,
      height: (typeof node.height === 'number' ? node.height : CARD.height) * zoom,
    }
    return card.x >= top.x + top.width || top.x >= card.x + card.width || card.y >= top.y + top.height || top.y >= card.y + card.height
  })
}

/** Whether the frame of the opened box, where it is known, is in sight. */
function frameInSight(): boolean {
  const frame = props.boundary
  return !frame || inSight({ position: { x: frame.x, y: frame.y }, width: frame.width, height: frame.height })
}

/** Whether every card and every frame is in sight, clear of what stands in the corner (`corner`: that there is now). */
function allInSight(corner: Room | null = cornerRoom.value ?? null, canvas: Room = dimensions.value): boolean {
  const frames = [...(props.frames ?? []), ...(props.boundary ? [props.boundary] : [])].map((frame) => ({ position: { x: frame.x, y: frame.y }, width: frame.width, height: frame.height }))
  return [...getNodes.value, ...frames].every((node) => inSight(node, corner, canvas))
}

// The minimap shows while the diagram does not fit, whatever lies where it would stand: its own
// room is no reason for it to show, nor to hide, and so it never shows and hides by turns.
const fits = computed(() => allInSight(null))
watch(fits, (now) => emit('fits', now), { immediate: true })
// What of the diagram is on the canvas while not all of it is, px of the diagram, clear of the
// title and the toolbar, in steps of 40 px of the screen: a selected card's labels are placed in it
// (#78), and not again at every step of a drag.
const part = computed(() => {
  if (fits.value) return undefined
  const [x, y, zoom] = transform.value
  const { width, height } = dimensions.value
  const step = (value: number) => Math.round(value / 40) * 40
  return JSON.stringify({ x: (24 - step(x)) / zoom, y: (56 - step(y)) / zoom, width: (width - 48) / zoom, height: (height - toolbarRoom(width) - 56) / zoom })
})
watch(part, (now) => emit('part', now === undefined ? undefined : (JSON.parse(now) as Box)), { immediate: true })
// The panels floating over the canvas (the key, the zoom buttons, the status, the toolbar), px of
// the diagram, as they stand a frame after the view moved by a step of 40 px of the screen or
// zoomed: far labels are placed clear of them (#77, #78), as a fit keeps the cards clear of them.
const viewStep = computed(() => {
  const [x, y, zoom] = transform.value
  return JSON.stringify([Math.round(x / 40), Math.round(y / 40), zoom, dimensions.value.width, dimensions.value.height, fits.value])
})
watch(
  viewStep,
  (now) =>
    requestAnimationFrame(() => {
      const canvas = vueFlowRef.value
      if (viewStep.value !== now || !canvas) return
      const [x, y, zoom] = transform.value
      emit('panels', floatingPanels(canvas).map((p) => ({ x: (p.x - 4 - x) / zoom, y: (p.y - 4 - y) / zoom, width: (p.width + 8) / zoom, height: (p.height + 8) / zoom })))
    }),
  { immediate: true },
)
/** What stands in the top right corner now: a panel, else the minimap while it shows. */
const cornerRoom = computed(() => props.corner ?? (props.minimap && !fits.value ? props.minimap : undefined))

// The zoom, for what keeps its size on the screen however the diagram is shown (ObjectNode.vue).
watch(
  () => [vueFlowRef.value, transform.value[2]] as const,
  ([root, zoom]) => root?.style.setProperty('--zoom', String(zoom)),
  { immediate: true },
)
// Zoomed far out a card says its name larger, and its kind by a chip (main.css `.is-far`): below 0.9
// its description (11 px of the diagram) would be under 10 px of the screen, its kind (10 px)
// under 9. The description is drawn larger then, and shown only where it fits (ObjectNode.vue
// `textFits`). A class that changes only at the threshold, not on every step of the zoom.
const FAR = 0.9
watch(
  () => [vueFlowRef.value, transform.value[2] < FAR] as const,
  ([root, far]) => root?.classList.toggle('is-far', far),
  { immediate: true },
)
// A line's label (12 px of the diagram) waits further out, below 0.7 (main.css `.is-far-labels`):
// down to there it is 8 px of the screen or more, and a line without its label says nothing.
const FAR_LABELS = 0.7
watch(
  () => [vueFlowRef.value, transform.value[2] < FAR_LABELS] as const,
  ([root, far]) => root?.classList.toggle('is-far-labels', far),
  { immediate: true },
)
// Where the view has room for them, its lines' labels are drawn larger instead, at 10 px of the
// screen or more (farLabels.ts, DiagramEditor.vue): the size for this zoom, in steps.
const labelFont = computed(() => farLabelFont(transform.value[2]))
watch(labelFont, (font) => emit('labelFont', font), { immediate: true })
// Below FAR_LABELS the labels of a selected card's lines are drawn at 11 px of the screen or more,
// each where it has room (farLabels.ts `litLabels`, DiagramEditor.vue): the size for this zoom, in steps.
const litFont = computed(() => (transform.value[2] < FAR_LABELS ? litLabelFont(transform.value[2]) : 12))
watch(litFont, (font) => emit('litFont', font), { immediate: true })
// The opened box's name on its frame is 12 px of the screen or more far out, as a card's is
// (frameNames.ts `farBoundaryFont`, DiagramEditor.vue): the size for this zoom, in steps (#76).
const nameFont = computed(() => farBoundaryFont(transform.value[2]))
watch(nameFont, (font) => emit('nameFont', font), { immediate: true })
// So are the names of the frames around cards, below FAR, up to a card's name's largest
// (frameNames.ts `farGroupFont`, DiagramEditor.vue `grownGroupNames`, J136).
const groupFont = computed(() => farGroupFont(transform.value[2]))
watch(groupFont, (font) => emit('groupFont', font), { immediate: true })
// Its name is 12 px of the screen at the least, up to 34 px of the diagram (three lines in a
// card), in steps of 2: a style that changes only in steps leaves the cards alone while the zoom glides.
const farName = computed(() => Math.min(FAR_NAME_MOST, Math.max(22, Math.ceil(12 / transform.value[2] / 2) * 2)))
watch(
  () => [vueFlowRef.value, farName.value] as const,
  ([root, size]) => root?.style.setProperty('--far-name', `${size}px`),
  { immediate: true },
)

// The view as it was before a form moved it (`cover`), and as the form left it: the view goes
// back only if nobody moved it in between. At once, not gliding: what is measured or pressed
// right after finds the cards where they stay.
let beforeCover: { x: number; y: number; zoom: number } | undefined
let coveredAt: { x: number; y: number; zoom: number } | undefined
const viewNow = () => ({ x: transform.value[0], y: transform.value[1], zoom: transform.value[2] })
const sameView = (a: { x: number; y: number; zoom: number }, b: { x: number; y: number; zoom: number }) =>
  Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.zoom - b.zoom) < 1e-3
/**
 * Puts the view back where it was before a form moved it, if nobody moved it since; at once. The
 * editor asks before it places the card the form adds (DiagramEditor `commitAdding`): placed in
 * the view as it stays, it lands in sight and nothing moves after. Whether the view moved.
 */
async function uncover(): Promise<boolean> {
  const [back, left] = [beforeCover, coveredAt]
  beforeCover = coveredAt = undefined
  if (!back || !left || !sameView(left, viewNow())) return false
  await setViewport(back)
  return true
}
defineExpose({ uncover })

watch(
  () => JSON.stringify(props.cover ?? null),
  () => {
    const cover = props.cover
    const canvas = vueFlowRef.value
    if (!cover || !canvas) {
      void uncover()
      return
    }
    void then(async () => {
      await nextTick()
      const [x, y, zoom] = transform.value
      const cards = getNodes.value
        .filter((node) => !node.hidden)
        .map((node) => ({
          x: node.position.x * zoom + x,
          y: node.position.y * zoom + y,
          width: (typeof node.width === 'number' ? node.width : CARD.width) * zoom,
          height: (typeof node.height === 'number' ? node.height : CARD.height) * zoom,
        }))
      const room = canvas.getBoundingClientRect()
      const title = canvas.querySelector('.view-title-panel')?.getBoundingClientRect()
      const top = (title && title.height > 0 ? title.bottom - room.top : 0) + 8
      const lift = liftClearOf({ cards, cover, top, gap: 8 })
      if (lift === 0) return
      beforeCover ??= viewNow()
      const moved = { x, y: y + lift, zoom }
      coveredAt = moved
      await setViewport(moved)
    })
  },
)

/** Brings a card to the middle of the canvas, at the zoom there is. */
function centreOn(node: { position: { x: number; y: number }; width?: unknown; height?: unknown }, duration = 300) {
  const width = typeof node.width === 'number' ? node.width : CARD.width
  const height = typeof node.height === 'number' ? node.height : CARD.height
  return setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom: transform.value[2], duration })
}

// What the view is asked to show, one after the other in the order asked: the tour brings cards
// near on the example it has just loaded, after the example was shown whole.
let moves = Promise.resolve()
const then = (move: () => Promise<unknown>) => (moves = moves.then(move, move).then(() => undefined))

watch(
  () => props.reveal,
  (card) => {
    if (!card) return
    void then(async () => {
      await nextTick()
      const node = getNode(card.id)
      // One card is seen where no panel lies over it either: the key's corner is no place for it (F1).
      // In an opened box, with the frame around: a part is seen in it (J124).
      const seen = (n: typeof node & object) => inSight(n) && clearOfPanels(n) && frameInSight()
      if (!node || (card.whole ? allInSight() && allClearOfTitle() : seen(node))) return
      await fit()
      // Too big to show whole at the smallest zoom (on a phone): the new card is what is shown.
      if (!card.whole && !card.fitted && !seen(node)) await centreOn(node, 0)
    })
  },
)

watch(
  () => props.near,
  (near) => {
    if (!near) return
    void then(() => fitView({ nodes: near.ids.map((id) => ({ id })), padding: { top: 56, bottom: near.room, left: 24, right: 24 }, maxZoom: near.most ?? 1 }))
  },
)

watch(
  () => props.whole,
  (asked) => {
    if (!asked) return
    void then(async () => {
      await nextTick()
      await fit()
    })
  },
)

// The app opens, or comes back after a reload, on a diagram not all of whose cards are in sight:
// all of it is shown, not the top left corner of it at full size. A first card added to an empty
// diagram is in sight: it stays where it was put. A reload onto a diagram with a panel in its
// corner is named only once that panel is measured, and shown whole then (the watch below): its
// cards can come first, and shown whole now too, as if the panel were not there, it moved twice
// (#45).
let opened = false
watch(
  () => getNodes.value.length > 0 && dimensions.value.width > 0,
  async (ready) => {
    if (!ready || opened) return
    opened = true
    if (props.diagram === undefined) return
    await then(async () => {
      await nextTick()
      if (props.readOnly || !allInSight()) await fit()
    })
  },
  { immediate: true },
)

/** The next diagram to open is one a search opens to bring a card to its middle. */
let centreOnOpening = false

// Another diagram opens: the whole of it is shown, as it opened after a reload, whatever the
// diagram before left the camera at (a box with nothing inside sat in its corner). Not when a
// search is on its way to one card. A diagram named only once the panel in its corner is measured, after a reload onto
// it, is opened so too: the camera is the one opening it from another diagram gives (#44).
watch(
  () => props.diagram,
  () => {
    const centring = centreOnOpening
    centreOnOpening = false
    void then(async () => {
      await nextTick()
      await nextTick()
      // The card can be drawn, and brought to the middle, before or after this: a fit after it
      // moved it off the middle again (a lone card by the room its frame's name takes, #66).
      if (centring || toCentre !== undefined) return
      await fit()
    })
  },
)

// The panel in the corner grows: the messages of a sequence diagram, the steps of a flow, one more
// each time. A card in sight that it now covers is shown again: the whole diagram, beside the
// panel. Not when the panel comes or goes, nor on another diagram (the watch above).
watch(
  () => [props.diagram, props.corner] as const,
  ([diagram, corner], [was, before]) => {
    if (diagram !== was || !corner || !before) return
    void then(async () => {
      await nextTick()
      if (getNodes.value.some((node) => inSight(node, before) && !inSight(node, corner))) await fit()
    })
  },
)

// The key grows: its entries say what they mean (J92), one by one or all at once (a lesson's "Do it
// for me"). A card in sight that it now covers is shown again: the whole diagram, beside the key
// or above it, as a fit puts it. Not when it shrinks, nor on a phone, where it folds above the
// toolbar.
let keyBefore: Room | undefined
/** Whether a card stands under the key as it takes this room (fit.ts): bottom left of the canvas. */
function underKey(node: { position: { x: number; y: number }; width?: unknown; height?: unknown }, key: Room): boolean {
  const [x, y, zoom] = transform.value
  const left = node.position.x * zoom + x
  const bottom = (node.position.y + (typeof node.height === 'number' ? node.height : CARD.height)) * zoom + y
  return left < key.width && bottom > dimensions.value.height - key.height
}
watch(
  () => props.keyResized,
  () => {
    const [before, now] = [keyBefore, keyRoom()]
    keyBefore = now
    if (!before || !now || (now.width <= before.width && now.height <= before.height)) return
    void then(async () => {
      await nextTick()
      if (getNodes.value.some((node) => inSight(node) && !underKey(node, before) && underKey(node, now))) await fit()
    })
  },
)

// The canvas grows smaller under a diagram that was all in sight (a lesson's sheet comes under it
// on a phone, a lesson's column beside it, the window narrows): the whole of it is shown again, not
// cut by the new edge or left under the toolbar (#62). Not where it was not all in sight before,
// nor while a panel stands in the corner: on a phone it takes most of a short canvas.
watch(
  () => ({ width: dimensions.value.width, height: dimensions.value.height }),
  (now, before) => {
    if (before.width === 0 || before.height === 0 || (now.width >= before.width && now.height >= before.height) || props.corner) return
    if (getNodes.value.length === 0 || !allInSight(cornerRoom.value ?? null, before) || allInSight()) return
    void then(async () => {
      // Only a size it keeps: for a frame or two the sheet pulled up over the canvas is measured
      // before it stands over it (LessonPanel.vue), and a fit then went to the smallest zoom.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const kept = dimensions.value
      if ((kept.width < before.width || kept.height < before.height) && !allInSight()) await fit()
    })
  },
)

// The card may not be drawn yet (the search opened another diagram): wait until it is.
let toCentre: string | undefined
watch(
  () => props.centre,
  (card) => {
    toCentre = card?.id
    // A card on another diagram: the search opens that one, and brings the card to the middle
    // of it instead of showing it whole (`props.diagram`), whenever the card is drawn there.
    if (card && !getNode(card.id)) centreOnOpening = true
  },
)
watch(
  () => [props.centre, props.centre && getNode(props.centre.id)] as const,
  async ([, node]) => {
    if (!node || toCentre !== node.id) return
    toCentre = undefined
    await nextTick()
    // The zoom stays as it is: only the place changes.
    await centreOn(node)
  },
)
</script>

<template>
  <!-- On a phone above the toolbar of the canvas, which takes the whole width there; so too on a
       canvas as narrow beside the lesson of a tutorial (Tutorial 2/11: a tablet upright). -->
  <Panel ref="controlsPanel" data-canvas-controls position="bottom-right" class="flex flex-col items-end gap-1.5 max-sm:mb-20! @max-[40rem]:mb-20!">
    <!-- What the editor adds to the ways of looking at the view (the dependency matrix J88, the
         count of hints J87 where the header has no room, tags and perspectives J12, the model's
         graph and tree J98, the decisions J101): a bar of their own above the zoom, on every width,
         so the zoom and the keys stay where they were and the bar grows no wider. In one bar with
         the zoom they ran under the toolbar of the canvas, which grows while a card is selected:
         on a tablet with the matrix alone, on a desktop with all of them. -->
    <!-- On a phone in the zoom's bar, a rule between: two bars and a status over the toolbar were
         five layers floating over the diagram with the key and the title (the critique of
         2026-12-14, J173). The phone's toolbar has its row of its own, under them. -->
    <div v-if="$slots.default && !narrow" class="bg-popover/90 flex items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur">
      <slot />
    </div>
    <p v-if="notAll" role="status" class="bg-popover/90 max-w-56 rounded-lg border px-2 py-1 text-xs shadow-sm backdrop-blur">
      The whole diagram does not fit this screen: drag to see the rest.
    </p>
    <div class="bg-popover/90 flex items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur">
      <template v-if="$slots.default && narrow">
        <slot />
        <span class="bg-border mx-0.5 h-5 w-px" aria-hidden="true" />
      </template>
      <Button variant="ghost" size="icon" aria-label="Zoom out" @click="zoomOut()">
        <MinusIcon aria-hidden="true" />
        <span class="tool-word" aria-hidden="true">Out</span>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Zoom in" @click="zoomIn()">
        <PlusIcon aria-hidden="true" />
        <span class="tool-word" aria-hidden="true">In</span>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Fit to screen" @click="fit(true)">
        <MaximizeIcon aria-hidden="true" />
        <span class="tool-word" aria-hidden="true">Fit</span>
      </Button>
      <!-- The legend of the keys, where a keyboard is at hand. -->
      <span v-if="keyboard" class="bg-border mx-0.5 h-5 w-px" aria-hidden="true" />
      <Popover v-if="keyboard">
        <PopoverTrigger as-child>
          <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts">
            <KeyboardIcon aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" class="w-72 p-3">
          <p class="text-muted-foreground mb-2 text-[11px] font-medium tracking-wide uppercase">Keyboard shortcuts</p>
          <ul aria-label="Keyboard shortcuts" class="flex flex-col gap-1.5 text-sm">
            <li v-for="shortcut in SHORTCUTS.filter((known) => !readOnly || !known.changes)" :key="shortcut.what" class="flex items-center justify-between gap-3">
              <span>{{ shortcut.what }}</span>
              <span class="flex shrink-0 items-center gap-1">
                <kbd
                  v-for="key in shortcut.keys"
                  :key="key"
                  class="bg-muted text-muted-foreground rounded-md border px-1.5 py-0.5 font-sans text-[11px] font-medium"
                >
                  {{ key }}
                </kbd>
              </span>
            </li>
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  </Panel>
</template>
