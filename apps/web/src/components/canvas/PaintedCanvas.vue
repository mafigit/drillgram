<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CanvasBox } from '@drillgram/core'
import { bandInHand } from './bandInHand'
import { CardsInHand } from './cardsInHand'
import type { HandCanvas, InHand } from './cardsInHand'
import { CoreView } from './coreView'
import type { IconsKnown } from './coreView'
import DisplayCanvas from './DisplayCanvas.vue'
import DragMarks from './DragMarks.vue'
import type { CanvasGiven, CanvasPick, CanvasTold, PictureGiven } from './editorCanvas'
import type { Grip, Taking } from './grip'
import { GROUP_STYLE } from './groupStyles'
import { handleToRead } from './handles'
import { pageDraws, same } from './livePicture'
import type { Otherwise } from './painter'
import { CANVAS_ACTIONS } from './types'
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
const actions = inject(CANVAS_ACTIONS)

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
  hand?.cancel()
  hand = undefined
  const was = inCore.value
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
  const names = [...props.seen.workspace.model.objects.flatMap((object) => object.icons ?? []), ...Object.values(GROUP_STYLE).flatMap(({ icon }) => icon ?? [])]
  for (const name of new Set(names)) {
    known.iconTitles[name] = props.icon.title(name)
    const ratio = props.icon.ratio(name)
    if (ratio !== undefined) known.iconRatios[name] = ratio
    // That there is one is all the picture needs.
    if (props.icon.url(name) !== undefined) known.icons[name] = ''
  }
  return before && same(before, known) ? before : known
})

/** The core keeps the picture of what is seen now; one it could not keep before is tried again. */
function keep() {
  const { place } = props
  if (!place) return
  asked(() => {
    const view = inCore.value ?? new CoreView(place)
    // Before anything is asked of it, so that it is let go of where that fails.
    inCore.value = view
    picture.keptBy(place.core, view.keep(props.seen, props.frozen ?? false, icons.value))
    movable.value = true
  })
}
onMounted(() => {
  // Not before the editor is set up: a picture asks for much of it.
  watch(
    () => props.place,
    () => {
      leaveCore()
      keep()
    },
    { immediate: true },
  )
  watch(
    () => (inCore.value ? undefined : ([props.seen.workspace, props.seen.view, props.seen.input(), props.seen.icons] as const)),
    async (seen, _, onCleanup) => {
      if (!seen) return
      let stale = false
      onCleanup(() => (stale = true))
      const drawn = await pageDraws(seen[0], seen[1], seen[2], props.icon.url)
      if (!stale) picture.show(drawn)
    },
    { immediate: true },
  )
  watch([() => props.seen.workspace, () => props.seen.view, () => props.seen.lens, () => props.seen.notesHidden, () => props.frozen, icons], () => {
    // What is held is held on the picture as it was: put back, and taken along again on the one there is then.
    if (hand) canvas.value?.hold(undefined)
    keep()
    if (hand) void nextTick(() => asked(() => hand?.changed()))
  })
  watch([() => props.seen.routes, () => props.seen.frameRoutes], () => {
    // Laid for where a card in the hand would land: shown, and kept once it is there.
    if (hand) asked(() => hand!.again())
    else keep()
  })
})
onBeforeUnmount(leaveCore)

// What a hand does.
let hand: CardsInHand | undefined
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
const over = computed(() => (shown.value?.over === undefined ? undefined : boxOf(shown.value.over)))

function select(cards: ReadonlySet<string>) {
  if (props.nodes.some(({ id, selected }) => (selected ?? false) !== cards.has(id))) emit('update:nodes', props.nodes.map((node) => ((node.selected ?? false) === cards.has(node.id) ? node : { ...node, selected: cards.has(node.id) })))
}
const onHand = (adds: boolean): HandCanvas => ({
  core: () => inCore.value?.hand,
  gone: () => props.gone ?? false,
  camera: () => canvas.value!.camera,
  size: () => canvas.value!.dimensions,
  pan: (by) => canvas.value!.pan(by),
  select: (card) => {
    const selected = props.nodes.flatMap(({ id, selected }) => (selected ? [id] : []))
    if (selected.includes(card)) return selected
    // One that was not selected goes alone, as a press selects it.
    const now = new Set([...(adds ? selected : []), card])
    select(now)
    return props.nodes.flatMap(({ id }) => (now.has(id) ? [id] : []))
  },
  laid: () => inCore.value?.laid(props.seen) ?? {},
  show: (now) => {
    canvas.value?.hold(now?.picture as Otherwise | undefined)
    const [was, at] = [shown.value?.lands, now?.held.lands]
    shown.value = now?.held
    if (was?.x !== at?.x || was?.y !== at?.y) emit('lands', now && at && { id: now.held.cards[0]!.card, place: at })
  },
  refuse: (why) => emit('refused', why),
  nextFrame: (step) => {
    const frame = requestAnimationFrame(() => asked(step))
    return () => cancelAnimationFrame(frame)
  },
  now: () => new Date().toISOString(),
})

/** A press on a card is the card's, one beside them with Shift begins a band; every other moves the view. */
function take({ at, card, shift }: Taking): Grip | undefined {
  if (card === undefined) {
    if (!shift) return undefined
    return bandInHand(at, {
      core: () => inCore.value?.place.core,
      gone: () => props.gone ?? false,
      camera: () => canvas.value!.camera,
      cards: () => props.nodes.map(({ id }) => ({ id, ...boxOf(id)! })),
      show: (now) => {
        if ((now === undefined) !== (band.value === undefined)) emit('band', now !== undefined)
        band.value = now
      },
      select,
      refuse: (why) => emit('refused', why),
    })
  }
  const node = props.nodes.find(({ id }) => id === card)
  if (props.frozen || props.still || !node || node.draggable === false) return undefined
  const mine = new CardsInHand(card, at, onHand(props.several || shift))
  hand = mine
  const done = (how: () => void) => {
    if (hand === mine) hand = undefined
    asked(how)
  }
  return { move: (to) => mine.move(to), drop: (to) => done(() => mine.drop(to)), cancel: () => done(() => mine.cancel()) }
}

// What this canvas does not have yet says so; nothing that is pressed does nothing.
const NOT_YET = {
  rename: 'Writing a name on its card is not here yet: "Edit" in the card\'s menu changes it.',
  write: 'Writing a text on its card is not here yet: "Edit" in the card\'s menu changes it.',
  line: 'The form of a line is not here yet on this canvas.',
}
function onPick(on: CanvasPick) {
  if (on.twice === 'rename' || on.twice === 'write') emit('refused', NOT_YET[on.twice])
  else if (on.of === 'line' && on.twice) emit('refused', NOT_YET.line)
  else emit('pick', on)
}
// The keyboard and a hint ask for the form of a line too.
watch(
  () => props.edges.some(({ data }) => data?.labelling),
  (asked) => {
    if (!asked) return
    emit('refused', NOT_YET.line)
    actions?.cancelLabel()
  },
)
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
    :icon="icon.url"
    :take="take"
    @update:nodes="(now) => emit('update:nodes', now)"
    @line="(id, chosen) => emit('line', id, chosen)"
    @frame="(id, also) => emit('frame', id, also)"
    @ground="emit('ground')"
    @menu="(at, card) => emit('menu', at, card)"
    @pick="onPick"
  >
    <slot />
    <div v-if="band" class="canvas-band pointer-events-none absolute top-0 left-0" :style="{ transform: `translate(${band.x}px, ${band.y}px)`, width: `${band.width}px`, height: `${band.height}px` }" />
    <template #moving>
      <div v-if="over" data-testid="takes-note" class="canvas-takes pointer-events-none absolute top-0 left-0" :style="{ transform: `translate(${over.x}px, ${over.y}px)`, width: `${over.width}px`, height: `${over.height}px` }" />
      <DragMarks v-if="shown" :lands="lands" :guides="shown.guides" :gaps="shown.gaps" />
    </template>
  </DisplayCanvas>
</template>

<style scoped>
/* A band drawn around cards, and the card a note in the hand would stick on. */
.canvas-band {
  border: 1px solid var(--ring);
  background: color-mix(in oklab, var(--ring) 8%, transparent);
}

.canvas-takes {
  border-radius: var(--radius-xl);
  outline: 2px dashed var(--note-pin);
  outline-offset: 4px;
}
</style>
