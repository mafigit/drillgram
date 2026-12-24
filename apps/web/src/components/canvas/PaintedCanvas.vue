<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CanvasBox, LineHeld, PictureChanged } from '@drillgram/core'
import type { Point } from '@drillgram/model'
import type { CanvasPlace } from '../../lib/onCanvas'
import { bandInHand } from './bandInHand'
import { MOST } from './cardMotion'
import CardInPlace from './CardInPlace.vue'
import { CardsInHand } from './cardsInHand'
import type { HandCanvas, InHand } from './cardsInHand'
import { CoreView, iconsNamed } from './coreView'
import type { IconsKnown } from './coreView'
import DisplayCanvas from './DisplayCanvas.vue'
import DragMarks from './DragMarks.vue'
import type { CanvasGiven, CanvasPick, CanvasTold, PictureGiven } from './editorCanvas'
import type { Grip, Taking } from './grip'
import { handleToRead } from './handles'
import { InFrames } from './inFrames'
import type { Waits } from './inPieces'
import { ItemInHand } from './itemInHand'
import LineForm from './LineForm.vue'
import { LineInHand, handLine } from './lineInHand'
import { CARDS_AT_A_TIME } from '../../scene/picture'
import { PageDrawing, same } from './livePicture'
import type { Otherwise } from './painter'
import { wordsOf } from './pieceWords'
import { pointsOfRoute, routePath } from './routePath'
import { SizeInHand } from './sizeInHand'
import type { SizeCanvas, SizeHeld } from './sizeInHand'
import { ViewPicture } from './viewPicture'

// The canvas that paints its picture itself, as the editor has it (editorCanvas.ts, #119):
// DisplayCanvas.vue shows the picture and moves the view; here is who makes the picture and what a
// hand does to it. The page draws until the core for a canvas is there (lib/onCanvas.ts); then the
// core keeps the picture of what is seen (coreView.ts), works out what is shown while cards are held
// (cardsInHand.ts), and makes the change as they are let go. The same in the viewer, which has no such
// core: there the page draws, and nothing is moved.
const props = defineProps<CanvasGiven & PictureGiven>()
const emit = defineEmits<CanvasTold>()
defineOptions({ inheritAttrs: false })

const canvas = useTemplateRef('canvas')
const picture = new ViewPicture()
/** What the core has of this canvas, once it is there. */
const inCore = shallowRef<CoreView>()
/** It has the picture: what is on the canvas can be moved. */
const movable = ref(false)

/** Runs what asks the core. One that cannot do it is asked nothing more: the page draws, until there is another. */
function asked<T>(what: () => T): T | undefined {
  try {
    return what()
  } catch (failure) {
    console.error('The canvas goes on without the core:', failure)
    leaveCore()
    return undefined
  }
}
function leaveCore() {
  kept.stop()
  hand?.cancel()
  hand = undefined
  line?.cancel()
  line = undefined
  const was = inCore.value ?? coming?.view
  coming = undefined
  inCore.value = undefined
  movable.value = false
  if (!was || props.place !== was.place) return
  try {
    was.free()
  } catch {
    // It broke: there is nothing left to let go of.
  }
}

/** What the page knows of the icons a view may show: the core draws those there is a picture of. */
const icons = computed((before?: IconsKnown): IconsKnown => {
  const known: IconsKnown = { iconTitles: {}, iconRatios: {}, icons: {} }
  // Read, so that they are looked up again once more is known of them.
  void props.seen.icons
  for (const name of iconsNamed(props.seen.workspace)) {
    known.iconTitles[name] = props.icon.title(name)
    const ratio = props.icon.ratio(name)
    if (ratio !== undefined) known.iconRatios[name] = ratio
    // That there is one is all the picture needs.
    if (props.icon.url(name) !== undefined) known.icons[name] = ''
  }
  return before && same(before, known) ? before : known
})

/**
 * A large diagram is kept once the page has shown what else is another one, and seen in pieces from then on: a step
 * back that moves a thousand cards held the page for a quarter of a second. Not what a hand did on the
 * canvas, or wrote there: that would be seen as it was for a moment. Nor another view, whose place in the
 * window is another one at once.
 */
const kept = new InFrames()
/** While the core does not keep it the page makes it. One the page cannot draw is the core's to draw, once it is there. */
const drawing = new PageDrawing(
  (drawn, inPieces) => picture.show(drawn, inPieces && props.nodes.length > MOST),
  () => props.isDrawn?.(),
)
/** The canvas has not painted all of the picture there is (DisplayCanvas.vue). */
const painting = ref<Waits>('nothing')
watch(
  () => (kept.busy.value || drawing.busy.value ? 'places' : painting.value === 'nothing' && drawing.toCome.value ? 'flush' : painting.value),
  (what) => emit('waits', what),
  { flush: 'sync' },
)
let byHand = false
function doneByHand() {
  byHand = true
  requestAnimationFrame(() => (byHand = false))
}
const seenSoonEnough = (sameView: boolean) => sameView && !byHand && !writing.value
function keepSoon(sameView: boolean) {
  // It is about to take over: what is new comes along.
  if (coming && seenSoonEnough(sameView)) return
  if (!inCore.value || !seenSoonEnough(sameView) || props.nodes.length <= MOST) keep()
  // Once: with a key held down one change after the other would put it off.
  else if (!kept.waits) kept.start(() => undefined, () => keep(true))
}

/** What the core's picture was kept of last. A drop has another workspace and other routes in one go, and each says so. */
let keptOf: readonly unknown[] | undefined
const seenNow = () => {
  const { workspace, view, lens, notesHidden, routes, frameRoutes } = props.seen
  return [inCore.value, workspace, view, lens, notesHidden, routes, frameRoutes, props.frozen ?? false, icons.value]
}

/** What the core has of a large diagram the page still draws. `news`: of the picture it keeps, while that is what is seen now. */
let coming: { view?: CoreView; news?: PictureChanged } | undefined
const keptIn = (view: CoreView) => view.keep(props.seen, props.frozen ?? false, icons.value)
/**
 * The core is there. Of a large diagram the page has drawn, it keeps the picture in one frame, all of it is
 * compared with the page's in the next, and in the one after it takes its place: in one go that held the page
 * for a sixth of a second at a thousand cards. The page draws until then.
 */
function takeOver(place: CanvasPlace) {
  const mine: NonNullable<typeof coming> = (coming = {})
  // One that failed or was let go of is asked nothing more.
  const step = (what: () => void) => () => void (coming === mine && asked(what))
  const news = () => (mine.news ??= keptIn((mine.view ??= new CoreView(place))))
  kept.start(step(news), step(() => picture.ready(place.core, news())), step(() => keep(true)))
}

/** The core keeps the picture of what is seen now; one it could not keep before is tried again. */
function keep(mayWait = false) {
  const { place } = props
  if (!place || (inCore.value && seenNow().every((one, at) => one === keptOf?.[at]))) return kept.stop()
  keptOf = undefined
  asked(() => {
    const was = coming
    const view = inCore.value ?? was?.view ?? new CoreView(place)
    // Before anything is asked of it, so that it is let go of where that fails.
    inCore.value = view
    coming = undefined
    picture.keptBy(place.core, was?.news ?? keptIn(view), mayWait)
    movable.value = true
    keptOf = seenNow()
  })
  // Not before the canvas knows of the picture: in between it would say that nothing is to come.
  kept.stop()
}
onMounted(() => {
  // Not before the editor is set up: a picture asks for much of it.
  watch(
    () => props.place,
    (place) => {
      leaveCore()
      // One the page has not drawn, as where the core was there first, is waited for.
      if (place && picture.edition.value && props.nodes.length > MOST) takeOver(place)
      else keep()
    },
    { immediate: true },
  )
  watch(
    () => (inCore.value ? undefined : ([props.seen.workspace, props.seen.view, props.seen.input(), props.seen.icons] as const)),
    (seen, before) => {
      if (!seen) return drawing.stop()
      const [workspace, view, input] = seen
      return drawing.draw([workspace, view, input, props.icon.url], view === before?.[1] && seenSoonEnough(true) && props.nodes.length > CARDS_AT_A_TIME)
    },
    { immediate: true },
  )
  const isOther = () => {
    if (coming) coming.news = undefined
  }
  watch([() => props.seen.workspace, () => props.seen.view, () => props.seen.lens, () => props.seen.notesHidden, () => props.frozen, icons], ([, view], [, before]) => {
    isOther()
    if (!hand) return keepSoon(view === before)
    // What is held is held on the picture as it was: put back, and taken along again on the one there is then.
    canvas.value?.hold(undefined)
    keep()
    if (hand) void nextTick(() => asked(() => hand?.changed()))
  })
  watch([() => props.seen.routes, () => props.seen.frameRoutes], () => {
    isOther()
    // Laid for where a card in the hand would land: shown, and kept once it is there.
    if (hand) asked(() => hand!.again())
    else keepSoon(true)
  })
})
onBeforeUnmount(() => {
  leaveCore()
  drawing.stop()
})

// What a hand does.
let hand: CardsInHand | SizeInHand | ItemInHand | undefined
/** What is marked while cards are held. */
const shown = shallowRef<InHand['held']>()
const band = shallowRef<CanvasBox>()
const boxOf = (id: string): CanvasBox | undefined => {
  const node = props.nodes.find((one) => one.id === id)
  return node && { ...node.position, width: Number(node.width ?? 0), height: Number(node.height ?? 0) }
}
const lands = computed(() => {
  const [first, at] = [shown.value?.cards[0], shown.value?.lands]
  const box = first && at && boxOf(first.card)
  return box && { ...box, ...at }
})
/** The card that takes what is in the hand: a note, or the end of a line. */
const over = computed(() => {
  const card = shown.value?.over ?? (lineHeld.value?.makes && lineHeld.value.over)
  return card === undefined ? undefined : boxOf(card)
})

function select(cards: ReadonlySet<string>) {
  if (props.nodes.some(({ id, selected }) => (selected ?? false) !== cards.has(id))) emit('update:nodes', props.nodes.map((node) => ((node.selected ?? false) === cards.has(node.id) ? node : { ...node, selected: cards.has(node.id) })))
}
/** What cards and a line in the hand ask of the canvas alike. */
const hands = {
  core: () => {
    // What a hand takes is what is seen now.
    kept.now()
    return inCore.value?.hand
  },
  gone: () => props.gone ?? false,
  camera: () => canvas.value!.camera,
  drawnAt: () => canvas.value!.drawnAt(),
  size: () => canvas.value!.dimensions,
  pan: (by: Point) => canvas.value!.pan(by),
  laid: () => inCore.value?.laid(props.seen) ?? {},
  refuse: (why: string) => emit('refused', why),
  nextFrame: (step: () => void) => {
    const frame = requestAnimationFrame(() => asked(step))
    return () => cancelAnimationFrame(frame)
  },
  now: () => new Date().toISOString(),
}
const onHand = (adds: boolean): HandCanvas => {
  let before: ReadonlyMap<string, Point> = new Map()
  return {
    ...hands,
    select: (card) => {
      const selected = props.nodes.flatMap(({ id, selected }) => (selected ? [id] : []))
      // One that was not selected goes alone, as a press selects it.
      const now = new Set(selected.includes(card) ? selected : [...(adds ? selected : []), card])
      select(now)
      const held = props.nodes.filter(({ id }) => now.has(id))
      before = new Map(held.map(({ id, position: { x, y } }) => [id, { x, y }]))
      return held.map(({ id }) => id)
    },
    letGo: () => emit('moved', before),
    show: (now) => {
      canvas.value?.hold(now?.picture as Otherwise | undefined)
      const [was, at] = [shown.value?.lands, now?.held.lands]
      shown.value = now?.held
      if (was?.x !== at?.x || was?.y !== at?.y) emit('lands', now && at && { id: now.held.cards[0]!.card, place: at })
    },
  }
}

const onSize: SizeCanvas = {
  ...hands,
  show: (now) => {
    canvas.value?.hold(now?.picture as Otherwise | undefined)
    sized.value = now
  },
}

/** A line being drawn: from where to where, and the card that takes it. */
let line: LineInHand | undefined
const lineHeld = shallowRef<LineHeld>()
function drawFrom(card: string, at: Point): Grip {
  const mine = new LineInHand(card, at, { ...hands, show: (now) => (lineHeld.value = now), drawn: (made) => emit('drawn', made) })
  line = mine
  const done = (how: () => void) => {
    if (line === mine) line = undefined
    asked(how)
    doneByHand()
  }
  return { move: (to) => asked(() => mine.move(to)), drop: (to) => done(() => mine.drop(to)), cancel: () => done(() => mine.cancel()) }
}

/** What is marked while a card is pulled larger or smaller. */
const sized = shallowRef<SizeHeld>()
/** What holds cards, or a part of a diagram, goes on with the workspace while it does: it is the hand's until it lets go. */
function holding(mine: CardsInHand | SizeInHand | ItemInHand): Grip {
  hand = mine
  const done = (how: () => void) => {
    if (hand === mine) hand = undefined
    asked(how)
    doneByHand()
  }
  return { move: (to) => mine.move(to), drop: (to) => done(() => mine.drop(to)), cancel: () => done(() => mine.cancel()) }
}

/** A message or a state change goes with the hand, by itself. */
function moveItem({ id, of, thing, box }: NonNullable<Taking['piece']>, at: Point): Grip | undefined {
  if (props.frozen || thing === undefined || (of !== 'message' && of !== 'stateChange')) return undefined
  return holding(
    new ItemInHand({ type: of, id: thing }, at, {
      ...hands,
      show: (by) => canvas.value?.hold(by && { moved: [{ id, by, box: { ...box, x: box.x + by.x, y: box.y + by.y } }], gone: [], put: [], pieces: [], arrowheads: [] }),
      press: () => emit('pick', { id, of, thing, at }),
    }),
  )
}

/** A press on a card's handle draws a line, one on its corner or its side resizes it, one on a message or a state change moves it, one on a card is the card's, one beside them with Shift begins a band; every other moves the view. */
function take({ at, card, piece, line, size, shift, adds }: Taking): Grip | undefined {
  if (line && card !== undefined) return props.frozen ? undefined : drawFrom(card, at)
  if (size && card !== undefined) return props.frozen ? undefined : holding(new SizeInHand(card, size, at, onSize))
  const item = piece && moveItem(piece, at)
  if (item) return item
  if (card === undefined) {
    if (!shift) return undefined
    return bandInHand(at, {
      camera: () => canvas.value!.camera,
      cards: () => props.nodes.map(({ id }) => ({ id, ...boxOf(id)! })),
      show: (now) => {
        if ((now === undefined) !== (band.value === undefined)) emit('band', now !== undefined)
        band.value = now
      },
      select,
    })
  }
  const node = props.nodes.find(({ id }) => id === card)
  if (props.frozen || props.still || !node || node.draggable === false) return undefined
  return holding(new CardsInHand(card, at, onHand(adds)))
}

/** What of which card is being written in place, by a second press on it. */
const writing = shallowRef<{ id: string; what: 'name' | 'text' }>()
watch(writing, doneByHand, { flush: 'sync' })
const written = computed((): InstanceType<typeof CardInPlace>['$props'] | undefined => {
  if (!writing.value) return undefined
  const { id, what } = writing.value
  const [node, piece] = [props.nodes.find((one) => one.id === id), canvas.value?.things.find(({ of, thing }) => thing === id && ['card', 'port', 'note'].includes(of))]
  return node && piece && { id, data: node.data, piece, what }
})
// A card that is gone, or a view left, takes its field along.
watch(written, (now) => now ?? (writing.value = undefined))
function onPick(on: CanvasPick) {
  if (on.thing !== undefined && (on.twice === 'rename' || on.twice === 'write')) writing.value = { id: on.thing, what: on.twice === 'rename' ? 'name' : 'text' }
  // The form of a line the editor opens by itself, on either canvas.
  else if (on.of !== 'line') emit('pick', on)
}

/** The line whose form is open, along what is painted of it. */
const labelled = computed((): InstanceType<typeof LineForm>['$props'] | undefined => {
  const edge = props.edges.find(({ data }) => data?.labelling)
  const piece = edge && canvas.value?.things.find(({ of, thing }) => of === 'line' && thing === edge.id)
  const course = piece?.items.find((item) => item.type === 'path')
  if (!edge || !course) return undefined
  const [route, box] = [pointsOfRoute(course.d), wordsOf(piece!).find(({ part }) => part === 'label')?.box]
  const { labelX: x, labelY: y } = routePath(route)
  return { id: edge.id, source: edge.source, target: edge.target, route, label: box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x, y } }
})
</script>

<template>
  <DisplayCanvas
    ref="canvas"
    :movable="movable"
    :picture="picture"
    :handle="handleToRead"
    :nodes="nodes"
    :edges="edges"
    :frozen="frozen"
    :still="still"
    :several="several"
    :min-zoom="minZoom"
    :max-zoom="maxZoom"
    :empty="empty"
    :marks="marks"
    :moves="moves"
    :framed="framed"
    :writing="writing?.what === 'text' ? writing.id : undefined"
    :icon="icon.url"
    :take="take"
    :draws="lineHeld ? 'now' : !frozen"
    @update:nodes="(now) => emit('update:nodes', now)"
    @line="(id, chosen) => emit('line', id, chosen)"
    @frame="(id, also) => emit('frame', id, also)"
    @unframe="(id) => emit('unframe', id)"
    @ground="emit('ground')"
    @settled="emit('settled')"
    @waits="(what: Waits) => (painting = what)"
    @waiting="(lines) => emit('waiting', lines)"
    @menu="(at, card) => emit('menu', at, card)"
    @pick="onPick"
  >
    <slot />
    <div v-if="band" class="canvas-band pointer-events-none absolute top-0 left-0" :style="{ transform: `translate(${band.x}px, ${band.y}px)`, width: `${band.width}px`, height: `${band.height}px` }" />
    <template #moving>
      <svg v-if="lineHeld" class="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true" data-testid="hand-line">
        <path class="canvas-hand-line" :d="handLine(lineHeld)" />
      </svg>
      <div v-if="over" :data-testid="lineHeld ? 'takes-line' : 'takes-note'" class="canvas-takes pointer-events-none absolute top-0 left-0" :class="lineHeld && 'is-line'" :style="{ transform: `translate(${over.x}px, ${over.y}px)`, width: `${over.width}px`, height: `${over.height}px` }" />
      <DragMarks v-if="shown" :lands="lands" :guides="shown.guides" :gaps="shown.gaps" />
      <DragMarks v-else-if="sized" :sizes="sized.sizes" />
    </template>
    <template #standing>
      <LineForm v-if="labelled" :key="labelled.id" v-bind="labelled" />
      <CardInPlace v-if="written" :key="`${written.id} ${written.what}`" v-bind="written" @done="writing = undefined" />
    </template>
  </DisplayCanvas>
</template>

<style scoped>
/* A band drawn around cards, and the card a note in the hand would stick on. */
.canvas-band {
  border: 1px solid var(--ring);
  background: color-mix(in oklab, var(--ring) 8%, transparent);
}

.canvas-hand-line {
  fill: none;
  stroke: var(--ring);
  stroke-width: 1.5px;
}

.canvas-takes {
  border-radius: var(--radius-xl);
  outline: 2px dashed var(--note-pin);
  outline-offset: 4px;

  &.is-line {
    outline: 2px solid var(--ring);
    outline-offset: 0;
  }
}
</style>
