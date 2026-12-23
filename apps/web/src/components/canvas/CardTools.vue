<script setup lang="ts">
import { computed, inject, ref, useTemplateRef, watch } from 'vue'
import { CopyIcon, EllipsisIcon, ImagePlusIcon, PaletteIcon, PencilIcon } from '@lucide/vue'
import { CARD, FILL_COLOURS, FILL_COLOUR_HEX } from '@drillgram/model'
import type { FillColour } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import CardMenu from './CardMenu.vue'
import { cardMenu } from './cardMenu'
import { floatingPanels, seenAt, toolsBelow } from './formPlace'
import { useCanvasSurface, viewOf } from './surface'
import { CANVAS_ACTIONS } from './types'
import type { ObjectNode } from './types'

// What is done to a card, on a chip of paper over its top edge (J123): edit, colour, icons,
// duplicate, and the rest in "More actions"; and the swatches of its colours. It stands in the
// card's own element on the canvas, which is as large as the card and moves with the camera,
// whichever canvas that is (surface.ts). When it shows is main.css `.card-tools`.
const props = defineProps<{
  id: string
  data: ObjectNode['data']
  selected: boolean
  /** The colour the card is filled with, a note's yellow too. */
  fill?: FillColour
  isNote: boolean
}>()

const actions = inject(CANVAS_ACTIONS)
const locked = computed(() => actions?.locked.value === true)
/** Viewing the past (J149): the buttons that change the card stay, disabled, with this as their title. */
const frozenWhy = computed(() => actions?.frozenWhy?.value)

const cornerOf = (event: MouseEvent) => {
  const corner = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: corner.right, y: corner.bottom }
}
const pickIcons = (event: MouseEvent) => actions?.pickIcons(props.id, cornerOf(event))
const edit = (event: MouseEvent) => actions?.edit(props.id, cornerOf(event))

const pickingColour = ref(false)
// "Colour…" in the bar over the selected card far out (J154), where the card's own chip waits for
// the pointer: its swatches open here, as the chip's button opens them.
watch(
  () => actions?.colourAsked?.value,
  (asked) => {
    if (asked !== props.id) return
    pickingColour.value = true
    actions!.colourAsked!.value = undefined
  },
)
function colourAs(colour: FillColour | undefined) {
  pickingColour.value = false
  actions?.fillObject(props.id, colour)
}
const colourName = (colour: FillColour) => colour.charAt(0).toUpperCase() + colour.slice(1)

// Where used (J88) and what the C4 book brought (tags, leaving a card off, Compose, System
// Context) are in "More actions": as buttons they took a second row over the card's name.
const more = useTemplateRef<{ $el: HTMLElement }>('more')
/** The tags of the card open at "More actions", as they did at their own button. */
function tagsCorner() {
  const corner = more.value?.$el.getBoundingClientRect()
  return corner ? { x: corner.right, y: corner.bottom } : { x: 0, y: 0 }
}
/** What "More actions" offers this card (cardMenu.ts), read only while the menu is open. */
const moreActions = () =>
  actions ? cardMenu({ id: props.id, data: props.data, umlHere: actions.umlView.value === true || props.data.uml !== undefined, tagsAt: tagsCorner }, actions) : []

/**
 * They float over the card's top edge, or under it where a panel floats over that place (the title
 * of a card at the top of the canvas): asked as the pointer comes onto the card and as it is selected.
 */
const surface = useCanvasSurface()
const camera = viewOf(surface)
const under = ref(false)
function place() {
  const node = surface.getNode(props.id)
  const canvas = surface.root.value
  if (!node || !canvas) return
  const width = typeof node.width === 'number' ? node.width : CARD.width
  const height = typeof node.height === 'number' ? node.height : CARD.height
  under.value = toolsBelow(seenAt({ ...node.position, width, height }, camera.value), () => floatingPanels(canvas))
}
watch(
  () => props.selected,
  (now) => now && place(),
)
defineExpose({ place })
</script>

<template>
  <!-- Shown with the card selected or under the pointer (main.css), on a chip of paper over the
       card's top edge (J123). Locked, only what reads. -->
  <div class="card-tools nodrag nopan bg-popover/90 absolute z-20 gap-0.5 rounded-lg border p-0.5 shadow-lg backdrop-blur" :class="{ 'is-below': under }">
    <template v-if="!locked || frozenWhy">
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Edit" :title="frozenWhy ?? 'Edit'" :disabled="locked" @click.stop="edit">
        <PencilIcon aria-hidden="true" />
      </Button>
      <!-- Any card takes a colour; a sticky note takes no icons (J69). -->
      <Button
        variant="ghost"
        size="icon-xs"
        class="text-muted-foreground"
        aria-label="Colour"
        :title="frozenWhy ?? 'Colour'"
        :disabled="locked"
        :aria-expanded="pickingColour"
        @click.stop="pickingColour = !pickingColour"
      >
        <PaletteIcon aria-hidden="true" />
      </Button>
      <Button v-if="!isNote" variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Icons" :title="frozenWhy ?? 'Icons'" :disabled="locked" @click.stop="pickIcons">
        <ImagePlusIcon aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Duplicate" :title="frozenWhy ?? 'Duplicate'" :disabled="locked" @click.stop="actions?.copy(id)">
        <CopyIcon aria-hidden="true" />
      </Button>
    </template>
    <!-- Tags (J12), leaving a card off (J94), where used (J88), Compare with Docker Compose (J100), System Context (J95). -->
    <CardMenu :items="moreActions">
      <Button ref="more" variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="More actions" title="More actions" @click.stop>
        <EllipsisIcon aria-hidden="true" />
      </Button>
    </CardMenu>
  </div>

  <div
    v-if="pickingColour && !locked"
    role="group"
    aria-label="Colours"
    class="note-colours nodrag nopan bg-popover absolute top-8 right-1 z-30 grid grid-cols-5 gap-1 rounded-lg border p-1.5 shadow-md"
  >
    <!-- A note is yellow paper without a colour, so it has no "No colour". -->
    <button
      v-if="!isNote"
      type="button"
      aria-label="No colour"
      title="No colour"
      :aria-pressed="fill === undefined"
      class="note-swatch no-fill bg-card size-5 rounded-full border"
      @click.stop="colourAs(undefined)"
    />
    <button
      v-for="colour in FILL_COLOURS"
      :key="colour"
      type="button"
      :aria-label="colourName(colour)"
      :title="colourName(colour)"
      :aria-pressed="colour === fill"
      class="note-swatch size-5 rounded-full border"
      :style="{ background: FILL_COLOUR_HEX[colour] }"
      @click.stop="colourAs(colour)"
    />
  </div>
</template>
