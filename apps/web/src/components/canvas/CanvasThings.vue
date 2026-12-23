<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { EllipsisIcon, LightbulbIcon, ScrollTextIcon } from '@lucide/vue'
import { FRAME } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import type { Box, Piece } from '../../scene/picture'
import CardMenu from './CardMenu.vue'
import { cardMenu } from './cardMenu'
import type { Handle, HandleOf } from './handles'
import { openSignOf, signsOf, wordsOf } from './pieceWords'
import { CANVAS_ACTIONS, CANVAS_DECISIONS, CANVAS_HINTS, hintsLabel } from './types'
import type { ObjectNode } from './types'
import { writtenLook, writtenOn } from './writtenText'

// What stands on the canvas that paints a picture (DisplayCanvas.vue), over the painting, which
// says nothing and takes no press: an element for each piece `handle` gives one, with its role and its
// name, the words of a card for a screen reader, its links and its buttons where they are painted.
// All of them, in sight or not: a screen reader reads on, and the keyboard goes on to what is out of
// sight. Their order is the one they are read in, not the painting's: frames, lines, the names of
// groups, cards. One is written anew when its piece is, and by no step of a pan or a zoom.
//
// The rules of the keyboard find them by things.ts; what a press or a key does DisplayCanvas.vue says.
const props = defineProps<{
  pieces: readonly Piece[]
  handle: HandleOf
  /** The cards of the editor by their id: which are selected, what their menu offers. */
  nodes: ReadonlyMap<string, ObjectNode>
  /** The lines that are chosen. */
  chosen: ReadonlySet<string>
  /** The id of what a screen reader is told of the keys on a card. */
  keys: string
  /** What the frame of an opened box says while nothing is inside. */
  empty?: string
}>()
const emit = defineEmits<{ group: [id: string, also: boolean] }>()

const actions = inject(CANVAS_ACTIONS)
const decisions = inject(CANVAS_DECISIONS)
const hints = inject(CANVAS_HINTS)

const px = (value: number) => `${value}px`
const boxed = ({ x, y, width, height }: Box, from = { x: 0, y: 0 }) => ({ left: px(x - from.x), top: px(y - from.y), width: px(width), height: px(height) })
const dataOf = ({ data }: Piece) => Object.fromEntries(Object.entries(data ?? {}).map(([name, value]) => [`data-${name}`, value]))

/** The pieces of some kinds that have a handle. */
const held = (...of: Piece['of'][]) => props.pieces.flatMap((piece) => {
  const handle = of.includes(piece.of) ? props.handle(piece) : undefined
  return handle ? [{ piece, handle, id: piece.thing }] : []
})
/** What an element is by its handle. */
const said = ({ role, label, tab }: Handle, keys: string) => ({ role, 'aria-label': label, ...(tab && { tabindex: -1, 'aria-describedby': keys }) })

const cards = computed(() =>
  held('card', 'port', 'note').flatMap(({ piece, handle, id }) => (id !== undefined && piece.rect ? [{ id, piece, handle, rect: piece.rect, words: wordsOf(piece), signs: signsOf(piece), opens: openSignOf(piece) }] : [])),
)
const lines = computed(() =>
  held('line', 'frameLine').flatMap(({ piece, handle, id }) => {
    const course = piece.items.find((item) => item.type === 'path')
    if (!course) return []
    const label = wordsOf(piece).find((block) => block.part === 'label')
    return [{ id: id!, piece, handle, d: course.d, ...(label && 'said' in label && { label }) }]
  }),
)
const groups = computed(() => held('group').flatMap(({ piece, handle, id }) => (id !== undefined && piece.rect ? [{ id, piece, handle, at: titleOf(piece) }] : [])))
const frames = computed(() => held('frame', 'enclosing').flatMap(({ piece, handle }) => (piece.rect ? [{ piece, handle, rect: piece.rect, words: wordsOf(piece).map((block) => ('said' in block ? block.said : '')).join(' ') }] : [])))

/** What is written on a card, for as long as the editor has it. */
const written = new WeakMap<ObjectNode['data'], { look?: string; text: ReturnType<typeof writtenOn> }>()
function writtenOf(id: string, { of }: Piece) {
  const data = props.nodes.get(id)?.data
  if (!data) return undefined
  if (!written.has(data)) written.set(data, { look: writtenLook(data, of === 'note'), text: writtenOn(data, of === 'note') })
  return written.get(data)
}

/** Where a frame's name is painted, with its kind under it. */
function titleOf(piece: Piece): Box {
  const [title, type] = wordsOf(piece)
  if (!title) return piece.rect!
  const [a, b] = [title.box, type?.box ?? title.box]
  const left = Math.min(a.x, b.x)
  return { x: left, y: a.y, width: Math.max(a.x + a.width, b.x + b.width) - left, height: b.y + b.height - a.y }
}

// The menu of a card is drawn for the one under the pointer and those selected: it shows on no other.
const pointed = ref<string>()
const onOver = (event: PointerEvent) => event.pointerType !== 'touch' && (pointed.value = (event.target as Element).closest<HTMLElement>('.canvas-card')?.dataset.id ?? pointed.value)
function menuOf(id: string, corner: () => DOMRect | undefined) {
  const node = props.nodes.get(id)
  if (!actions || !node) return []
  const tagsAt = () => ({ x: corner()?.right ?? 0, y: corner()?.bottom ?? 0 })
  return cardMenu({ id, data: node.data, umlHere: actions.umlView.value || node.data.uml !== undefined, tagsAt }, actions)
}
const cornerOf = (id: string) => document.querySelector(`.canvas-card[data-id="${CSS.escape(id)}"] .card-tools`)?.getBoundingClientRect()
</script>

<template>
  <!-- The frames say their names; the opened box's takes the focus while nothing is inside. -->
  <div v-for="{ piece, handle: is, rect, words } in frames" :key="piece.id" class="absolute" :class="piece.of === 'frame' && 'canvas-frame'" :data-testid="piece.of === 'frame' ? 'boundary' : 'enclosing'" :tabindex="piece.of === 'frame' ? -1 : undefined" v-bind="said(is, '')" :style="boxed(rect)">
    <p class="canvas-words" :data-testid="piece.of === 'frame' ? 'boundary-name' : 'enclosing-name'">{{ words }}</p>
    <p v-if="piece.of === 'frame' && empty" class="text-muted-foreground absolute text-center text-sm" :style="{ top: px(FRAME.top), left: px(FRAME.side), right: px(FRAME.side) }">{{ empty }}</p>
  </div>
  <!-- The lines before the cards, as Vue Flow has them: a card lies over a line. -->
  <svg class="absolute top-0 left-0 overflow-visible" width="1" height="1">
    <g
      v-for="{ id, piece, handle: is, d, label } in lines"
      :key="piece.id"
      v-memo="[piece, is.role, chosen.has(id)]"
      class="canvas-line"
      :class="{ selected: chosen.has(id), 'is-held': is.pointer }"
      v-bind="{ ...said(is, 'line-keys'), ...dataOf(piece) }"
      :data-id="piece.of === 'line' ? id : undefined"
      :data-testid="piece.of === 'line' ? 'relationship' : 'boundary-relationship'"
    >
      <path class="canvas-line-hit" :d="d" />
      <template v-if="label">
        <rect class="canvas-label-hit" :x="label.box.x" :y="label.box.y" :width="label.box.width" :height="label.box.height" />
        <text class="canvas-label-words" :x="label.box.x" :y="label.box.y + label.box.height * 0.75" :textLength="label.box.width" lengthAdjust="spacingAndGlyphs">{{ label.said }}</text>
      </template>
    </g>
  </svg>
  <!-- A frame's name lies over the cards, and is reached before them; the frame lets the pointer through. -->
  <component
    :is="is.role === 'button' ? 'button' : 'div'"
    v-for="{ id, piece, handle: is, at } in groups"
    :key="piece.id"
    :type="is.role === 'button' ? 'button' : undefined"
    class="absolute z-10 rounded-md"
    :class="is.pointer && 'hover:bg-accent/40 pointer-events-auto'"
    :aria-label="is.label"
    title="Press to select its cards"
    :style="boxed(at)"
    @click.stop="(event: MouseEvent) => emit('group', id, event.shiftKey || event.ctrlKey || event.metaKey)"
  />
  <div class="canvas-cards absolute top-0 left-0" @pointerover="onOver" @pointerleave="pointed = undefined">
    <div
      v-for="{ id, piece, handle: is, rect, words, signs, opens } in cards"
      :key="piece.id"
      v-memo="[piece, is.role, nodes.get(id)?.data, nodes.get(id)?.selected, pointed === id, decisions?.get(id), hints?.get(id), actions?.umlView.value]"
      class="canvas-card absolute"
      :class="{ selected: nodes.get(id)?.selected, 'pointer-events-auto': is.pointer }"
      :aria-roledescription="is.role === 'group' ? 'node' : undefined"
      v-bind="{ ...said(is, keys), ...dataOf(piece) }"
      :data-id="id"
      :style="boxed(rect)"
    >
      <!-- A note stuck on a card: taken off it only where it can be changed. -->
      <button v-if="nodes.get(id)?.data.stuckOn !== undefined" type="button" disabled class="canvas-pin absolute -top-2.5 left-1/2 size-6 -translate-x-1/2" :aria-label="`Stuck on ${nodes.get(id)!.data.stuckOn}`" :title="`Stuck on ${nodes.get(id)!.data.stuckOn}: it goes where that goes`" />
      <span v-for="(sign, i) in signs" :key="i" class="absolute z-1" :role="sign.name === undefined ? undefined : 'img'" :aria-label="sign.name" :title="sign.title" :style="boxed(sign.box, rect)" />
      <template v-for="(block, i) in words" :key="i">
        <ul v-if="'rows' in block" class="canvas-words" :aria-label="block.name" :style="boxed(block.box, rect)">
          <li v-for="(row, at) in block.rows" :key="at">{{ row }}</li>
        </ul>
        <!-- What is written on it, as the page writes it anywhere, in its own place: a link lies over its painted words. -->
        <template v-else-if="'written' in block">
          <div v-for="one in [writtenOf(id, piece)]" :key="block.written" class="canvas-words canvas-text" :class="one?.look" :style="boxed(block.seen ?? block.box, rect)">
            <p v-if="one?.text && 'constraint' in one.text" data-testid="constraint-text" class="absolute font-mono whitespace-pre-wrap" :style="boxed(block.box, block.seen ?? block.box)">{{ one.text.constraint }}</p>
            <!-- eslint-disable-next-line vue/no-v-html -- made safe by renderMarkdown -->
            <div v-else-if="one?.text && 'html' in one.text" class="card-text absolute" :style="boxed(block.box, block.seen ?? block.box)" v-html="one.text.html" />
          </div>
        </template>
        <p v-else class="canvas-words" :data-card-name="block.part === 'title' ? '' : undefined" :title="block.whole && block.said" :style="boxed(block.box, rect)">{{ block.said }}</p>
      </template>
      <button v-if="opens !== undefined" type="button" tabindex="-1" class="canvas-open absolute top-1 left-1" :aria-label="opens" :title="opens" @click="actions?.open(id)" />
      <button v-if="decisions?.get(id)" type="button" class="decision-badge absolute -top-5.5 left-1 z-10 flex h-5 items-center gap-1 rounded-full px-1.5 text-[10px] leading-none font-medium whitespace-nowrap shadow-xs" :title="`Decisions about ${piece.name}: why it is so`" @click.stop="actions?.showDecisions(id)">
        <ScrollTextIcon class="size-3" aria-hidden="true" />{{ decisions.get(id) }} {{ decisions.get(id) === 1 ? 'decision' : 'decisions' }}
      </button>
      <button v-if="hints?.get(id)?.length" type="button" class="hint-mark absolute top-1.5 left-8 z-10 grid size-4 place-items-center rounded-full" :aria-label="hintsLabel(hints.get(id)!)" :title="hints.get(id)!.join('\n')" @click.stop="actions?.showHints()">
        <LightbulbIcon class="size-2.5" aria-hidden="true" />
      </button>
      <div v-if="nodes.has(id) && (pointed === id || nodes.get(id)!.selected)" class="card-tools bg-popover/90 absolute z-20 gap-0.5 rounded-lg border p-0.5 shadow-lg backdrop-blur">
        <CardMenu :items="() => menuOf(id, () => cornerOf(id))">
          <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="More actions" title="More actions" @click.stop>
            <EllipsisIcon aria-hidden="true" />
          </Button>
        </CardMenu>
      </div>
    </div>
  </div>
</template>
