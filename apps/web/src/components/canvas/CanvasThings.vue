<script setup lang="ts">
import { computed, inject, nextTick, ref, useId } from 'vue'
import type { ResizeGrip } from '@drillgram/core'
import { FRAME } from '@drillgram/model'
import type { GroupStyle } from '@drillgram/model'
import type { Part } from '../../scene/display'
import type { Box, Piece } from '../../scene/picture'
import AsPainted from './AsPainted.vue'
import BoxFrameMenu from './BoxFrameMenu.vue'
import CardConvert from './CardConvert.vue'
import CardMarks from './CardMarks.vue'
import CardTools from './CardTools.vue'
import FrameTools from './FrameTools.vue'
import LineHint from './LineHint.vue'
import { GROUP_STYLE } from './groupStyles'
import type { GroupStyleLook } from './groupStyles'
import type { Handle, HandleOf } from './handles'
import { KeptList } from './keptList'
import { hasPart, hintPlaceOf, openPlaceOf, openSignOf, placedAs, runsOf, signsOf, titleOf, wordsOf } from './pieceWords'
import { smallOf } from './smallCards'
import { CANVAS_ACTIONS } from './types'
import type { ObjectNode } from './types'
import { titleSaid, writtenLook, writtenOn } from './writtenText'

// What stands on the canvas (DisplayCanvas.vue), over the painting, which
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
  /** What is painted another way far out than near, as it is painted there, by its pieces' ids. */
  far?: ReadonlyMap<string, Piece>
  /** The lines that are chosen. */
  chosen: ReadonlySet<string>
  /** What the hints about the lines say (J87), by their ids. */
  hints?: ReadonlyMap<string, readonly string[]>
  /** What else is chosen, by its piece's id: a line to the frame, a part of a sequence or a timing diagram. */
  picked?: string
  /** The step of a flow that is on, by its piece's id: a message, or the line it goes along. */
  current?: string
  /** The id of what a screen reader is told of the keys on a card. */
  keys: string
  /** What the frame of an opened box says while nothing is inside. */
  empty?: string
  /** Nothing is changed here now: what would is off. */
  frozen?: boolean
  /** The frames around cards that show how they are deleted (FrameTools.vue); unsaid, none has it. */
  framed?: ReadonlySet<string>
  /** The card whose text is being written in its place: nothing of it lies over the field. */
  writing?: string
}>()
const emit = defineEmits<{ group: [id: string, also: boolean]; unframe: [id: string]; part: [piece: Piece, part: 'open' | 'pin', event: MouseEvent] }>()

/** An editor has a bar over the selected card, which opens it too. */
const actions = inject(CANVAS_ACTIONS, undefined)

const px = (value: number) => `${value}px`
const boxed = ({ x, y, width, height }: Box, from = { x: 0, y: 0 }) => ({ left: px(x - from.x), top: px(y - from.y), width: px(width), height: px(height) })
/** What opens a card far out: over the middle of its badge, which is painted a little larger than the 24 px it is pressed on, but at the end of a step of the zoom; or from the corner of its card on, as large as ever, and on the chip painted there (main.css). */
function overSign(sign: ReturnType<typeof openPlaceOf>, from: Box) {
  if (!sign) return undefined
  const { x, y, width, height } = sign.box
  if (sign.on === 'chip') return { left: 0, top: 0, '--chip-x': px(x - from.x), '--chip-y': px(y - from.y), '--chip-width': px(width), '--chip-height': px(height) }
  return { left: px(x + width / 2 - from.x), top: px(y + height / 2 - from.y), translate: '-50% -50%', borderRadius: '50%' }
}
const dataOf = ({ data }: Piece) => Object.fromEntries(Object.entries(data ?? {}).map(([name, value]) => [`data-${name}`, value]))

/** The pieces of some kinds that have a handle. */
const held = (...of: Piece['of'][]) => props.pieces.flatMap((piece) => {
  const handle = of.includes(piece.of) ? props.handle(piece) : undefined
  return handle ? [{ piece, handle, id: piece.thing }] : []
})
/** What an element is by its handle. */
const said = ({ role, label, tab }: Handle, keys: string) => ({ role, 'aria-label': label, ...(tab && { tabindex: -1, 'aria-describedby': keys }) })

/** What stands on a card: read once from its piece, which is another object once it is another one. */
const onCards = new WeakMap<Piece, { words: ReturnType<typeof wordsOf>; signs: ReturnType<typeof signsOf>; opens?: string }>()
function onCard(piece: Piece) {
  const known = onCards.get(piece) ?? { words: wordsOf(piece), signs: signsOf(piece), opens: openSignOf(piece) }
  onCards.set(piece, known)
  return known
}
const cards = computed(() => held('card', 'port', 'note').flatMap(({ piece, handle, id }) => (id !== undefined && piece.rect ? [{ id, piece, handle, rect: piece.rect, ...onCard(piece) }] : [])))
const lines = computed(() =>
  held('line', 'frameLine').flatMap(({ piece, handle, id }) => {
    const course = piece.items.find((item) => item.type === 'path')
    if (!course) return []
    const label = wordsOf(piece).find((block) => block.part === 'label')
    return [{ id: id!, piece, handle, d: course.d, ...(label && 'said' in label && { label }) }]
  }),
)
// What a sequence and a timing diagram are made of: under their messages, the messages, over them.
const TEST_IDS: Partial<Record<Piece['of'], string>> = { fragment: 'interaction-fragment', constraint: 'time-constraint', timeline: 'timeline', axis: 'time-axis', stateChange: 'state-change', event: 'event-occurrence' }
const parts = (...of: Piece['of'][]) =>
  held(...of).map(({ piece, handle }) => {
    const [rect, runs] = [piece.rect ?? piece.box, runsOf(piece)]
    // Pressed is a fragment by its operator, in its corner, another all over; its words are the button's.
    const operator = piece.of === 'fragment' ? runs.filter(({ part }) => part === 'operator') : runs
    const button = handle.role !== 'button' ? undefined : piece.of !== 'fragment' ? rect : { ...rect, width: operator[0]!.box.x + operator[0]!.box.width + 12 - rect.x, height: 20 }
    return { piece, handle, rect, button, runs: button ? runs.filter((run) => !operator.includes(run)) : runs, own: operator }
  })
const under = computed(() => parts('fragment', 'timeline', 'constraint', 'axis'))
const after = computed(() => parts('stateChange', 'event'))
const messages = computed(() =>
  held('message').flatMap(({ piece, handle }) => {
    const course = piece.items.find((item) => item.type === 'path')
    // A flow's, a timing diagram's (which has no direction), a sequence diagram's.
    const testId = piece.data?.kind === undefined ? 'sequence-message' : piece.data.direction === undefined ? 'timing-message' : 'interaction-message'
    const words = runsOf(piece)[0]?.box
    // Around its words, for the ring of one that is chosen.
    const label = words && { said: runsOf(piece)[0]!.said, box: words, around: { x: words.x - 6, y: words.y - 2, width: words.width + 12, height: words.height + 4 } }
    return course ? [{ piece, handle, testId, d: course.d, dash: course.dash, head: course.end?.head, label }] : []
  }),
)
/** The arrowheads of a message that is chosen, or on: closed or open, in ids of this canvas. */
const marks = `${useId()}-on`
const HEADS = { closed: '-5,-4 0,0 -5,4 -5,-4', open: '-5,-4 0,0 -5,4' }
/** What a button that is no card and no line is: a stop of Tab of its own, which says whether it is chosen. */
const pressed = (piece: Piece, { role, label, pointer }: Handle) => ({ role, 'aria-label': label, ...(role === 'button' && { tabindex: 0, 'aria-pressed': props.picked === piece.id }), ...(pointer && { 'data-pick': piece.id }) })
/** The icon of a cloud's frame (J77), by what the cloud calls such a frame. */
function styleSign(piece: Piece) {
  const [sign, style] = [signsOf(piece)[0], GROUP_STYLE[piece.data?.style as GroupStyle] as GroupStyleLook | undefined]
  return sign && style && { name: style.label, title: `${style.cloud}: ${style.label}`, box: sign.box }
}
const groups = computed(() => held('group').flatMap(({ piece, handle, id }) => (id !== undefined && piece.rect ? [{ id, piece, handle, rect: piece.rect, sign: styleSign(piece), runs: runsOf(piece) }] : [])))
const frames = computed(() => held('frame', 'enclosing').flatMap(({ piece, handle }) => (piece.rect ? [{ piece, handle, rect: piece.rect, words: wordsOf(piece).map((block) => ('said' in block ? block.said : '')).join(' ') }] : [])))

/** What of a card's words a journey looks for by itself. */
const wordsId = ({ data }: Piece, part: Part | undefined) => (part === 'keywords' ? (data?.sysml === undefined ? 'uml-keywords' : 'sysml-keyword') : part && { type: 'card-type', origin: 'card-source', instances: 'card-instances', badge: 'perspective-badge' }[part as string])

/** Where a selected card is pulled larger or smaller (J68): the sides, and over their ends the corners. */
const GRIPS: readonly ResizeGrip[] = ['top', 'right', 'bottom', 'left', 'top-left', 'top-right', 'bottom-left', 'bottom-right']

/** What is written on a card, for as long as the editor has it. */
const written = new WeakMap<ObjectNode['data'], { look?: string; text: ReturnType<typeof writtenOn> }>()
function writtenOf(id: string, { of }: Piece) {
  const data = props.nodes.get(id)?.data
  if (!data) return undefined
  if (!written.has(data)) written.set(data, { look: writtenLook(data, of === 'note'), text: writtenOn(data, of === 'note') })
  return written.get(data)
}

/** Whether something on a card is off, or not there, while nothing can be changed: its pin, its grips. */
const holds = (id: string) => props.nodes.get(id)?.selected || props.nodes.get(id)?.data.stuckOn !== undefined

/** A block of code the focus has left stands as it is painted, also where it was still on its way. */
const unscrolled = ({ target }: Event) => target !== document.activeElement && (target as Element).scrollTo(0, 0)

// The tools of a card are drawn for the one the pointer was on last and those selected; when they show
// is main.css `.card-tools`. Where they go they are asked as the pointer comes onto the card.
const pointed = ref<string>()
/** The card a hand or the keyboard is on: its words stand where they are painted far out too, for its name to say itself whole there and its links to be pressed where they are seen. All other cards' stay where they are near, so that a zoom renders none of them. */
const reached = ref<string>()
const reachedFar = (id: string, piece: Piece) => (reached.value === id ? props.far?.get(piece.id) : undefined)
/** The same of that card alone, by its element. */
const reachedAs = ref<string>()
const reachedNow = computed(() => (reachedAs.value === undefined ? undefined : props.far?.get(reachedAs.value)))
const reach = (event: Event) => {
  const card = (event.target as Element).closest<HTMLElement>('.canvas-card')
  if (card) [reached.value, reachedAs.value] = [card.dataset.id, card.dataset.for]
}
/** What a card is rendered by. Given the card the pointer is on and what is painted of the one reached, so that all here is told of a render for them (`updated`). */
const cardMemo = (over: string | undefined, _reached: Piece | undefined) => ({ id, piece, handle: { role } }: (typeof cards.value)[number]) => {
  const node = props.nodes.get(id)
  return [piece, role, props.frozen && holds(id), node?.data, node?.selected, over === id, reachedFar(id, piece), props.writing === id]
}
const tools = new Map<string, InstanceType<typeof CardTools>>()
const toolsMade = (id: string, made: unknown) => void (made ? tools.set(id, made as InstanceType<typeof CardTools>) : tools.delete(id))
function onOver(event: PointerEvent) {
  reach(event)
  const card = (event.target as Element).closest<HTMLElement>('.canvas-card')
  if (event.pointerType === 'touch' || !card || card.contains(event.relatedTarget as Node | null)) return
  const { id } = card.dataset
  pointed.value = id
  void nextTick(() => tools.get(id!)?.place())
}
</script>

<template>
  <!-- The frames say their names; the opened box's takes the focus while nothing is inside. -->
  <div v-for="{ piece, handle: is, rect, words } in frames" :key="piece.id" :data-for="piece.id" class="absolute" :class="piece.of === 'frame' && 'canvas-frame'" :data-testid="piece.of === 'frame' ? 'boundary' : 'enclosing'" :tabindex="piece.of === 'frame' ? -1 : undefined" v-bind="said(is, '')" :style="boxed(rect)">
    <p class="canvas-words" :data-testid="piece.of === 'frame' ? 'boundary-name' : 'enclosing-name'">{{ words }}</p>
    <p v-if="piece.of === 'frame' && empty" class="text-muted-foreground absolute text-center text-sm" :style="{ top: px(FRAME.top + 2), left: px(FRAME.side), right: px(FRAME.side) }">{{ empty }}</p>
    <BoxFrameMenu v-if="piece.of === 'frame'" class="z-10" :name="piece.name ?? ''" />
  </div>
  <!-- The lines before the cards: a card lies over a line. -->
  <svg class="absolute top-0 left-0 overflow-visible" width="1" height="1">
    <KeptList v-slot="{ id, piece, handle: is, d, label }" :items="lines" :memo="({ id, piece, handle: is }) => [piece, is.role, chosen.has(id), current === piece.id, piece.of === 'line' && hints?.get(id)]">
      <g
        :key="piece.id"
        :data-for="piece.id"
        class="canvas-line"
        :class="{ selected: chosen.has(id), 'is-held': is.pointer }"
        v-bind="{ ...said(is, 'line-keys'), ...dataOf(piece) }"
        :data-id="piece.of === 'line' ? id : undefined"
        :data-pick="piece.of === 'frameLine' && is.pointer ? piece.id : undefined"
        :data-current="current === piece.id || undefined"
        :data-testid="piece.of === 'line' ? 'relationship' : 'boundary-relationship'"
      >
        <path class="canvas-line-hit" :d="d" />
        <template v-if="label">
          <rect class="canvas-label-hit" :x="label.box.x" :y="label.box.y" :width="label.box.width" :height="label.box.height" />
          <text class="canvas-label-words" :x="label.box.x" :y="label.box.y + label.box.height * 0.75" :textLength="label.box.width" lengthAdjust="spacingAndGlyphs">{{ label.said }}</text>
        </template>
        <AsPainted v-if="piece.of === 'line' && hints?.get(id)" v-slot="{ now }" :piece="piece" :far="far">
          <LineHint :hints="hints.get(id)!" v-bind="hintPlaceOf(now)" />
        </AsPainted>
      </g>
    </KeptList>
  </svg>
  <!-- A frame's name and its × lie over the cards and their tools, and are reached before them; the frame lets the pointer through. -->
  <div v-for="{ id, piece, handle: is, rect, sign, runs } in groups" :key="piece.id" :data-for="piece.id" :data-frame="id" class="group/frame absolute" data-testid="card-group" v-bind="dataOf(piece)" :style="boxed(rect)">
    <span v-if="sign" class="absolute" role="img" :aria-label="sign.name" :title="sign.title" :style="boxed(sign.box, rect)" />
    <AsPainted v-slot="{ now }" :piece="piece" :far="far">
      <component
        :is="is.role === 'button' ? 'button' : 'div'"
        :type="is.role === 'button' ? 'button' : undefined"
        class="canvas-frame-name absolute z-40 rounded-md"
        :class="is.pointer && 'hover:bg-accent/40 pointer-events-auto'"
        :aria-label="is.label"
        title="Press to select its cards"
        :style="boxed(titleOf(now), rect)"
        @click.stop="(event: MouseEvent) => emit('group', id, event.shiftKey || event.ctrlKey || event.metaKey)"
      >
        <span v-for="(run, i) in runs" :key="i" class="canvas-words whitespace-nowrap" :style="boxed(runsOf(now)[i]?.box ?? run.box, titleOf(now))">{{ run.said }}</span>
      </component>
    </AsPainted>
    <FrameTools v-if="framed && !frozen" class="z-40" :name="String(piece.data?.name ?? '')" :shown="framed.has(id)" @remove="emit('unframe', id)" />
  </div>
  <div class="canvas-cards absolute top-0 left-0" @pointerover="onOver" @focusin="reach">
    <KeptList v-slot="{ id, piece, handle: is, rect, words, signs, opens }" :items="cards" :memo="cardMemo(pointed, reachedNow)">
      <div
        :key="piece.id"
        :data-for="piece.id"
        class="canvas-card absolute"
        :class="[smallOf(nodes.get(id)?.data), { selected: nodes.get(id)?.selected, 'pointer-events-auto': is.pointer, 'has-drawn-text': nodes.get(id)?.data.drawnText }]"
        :aria-roledescription="is.role === 'group' ? 'node' : undefined"
        v-bind="{ ...said(is, keys), ...dataOf(piece) }"
        :data-id="id"
        :style="boxed(rect)"
      >
        <!-- A note stuck on a card: taken off it only where it can be changed. -->
        <button v-if="nodes.get(id)?.data.stuckOn !== undefined" type="button" :disabled="frozen ?? false" class="canvas-pin absolute -top-2.5 left-1/2 size-6 -translate-x-1/2" :aria-label="`Stuck on ${nodes.get(id)!.data.stuckOn}`" :title="`Stuck on ${nodes.get(id)!.data.stuckOn}: it goes where that goes${frozen ? '' : '. Press to take it off'}`" @click="(event: MouseEvent) => emit('part', piece, 'pin', event)" />
        <span v-for="(sign, i) in signs" :key="i" class="absolute z-1" :role="sign.name === undefined ? undefined : 'img'" :data-testid="sign.name !== undefined && sign.name !== sign.title ? 'icon-missing' : undefined" :aria-label="sign.name" :title="sign.title" :style="boxed(sign.box, rect)" />
        <template v-for="(block, i) in [reachedFar(id, piece)].flatMap((now) => (now ? placedAs(words, now) : words))" :key="i">
          <ul v-if="'rows' in block" class="canvas-words" :aria-label="block.name" :style="boxed(block.box, rect)">
            <li v-for="(row, at) in block.rows" :key="at">{{ row }}</li>
          </ul>
          <!-- What is written on it, as the page writes it anywhere, in its own place: a link lies over its painted words. -->
          <template v-else-if="'written' in block">
            <div v-for="one in [writtenOf(id, piece)]" :key="block.written" class="canvas-words canvas-text" :class="[one?.look, 'waits' in block && 'is-waiting']" :style="{ ...boxed(block.seen ?? block.box, rect), ...(block.scale !== undefined && { transform: `scale(${block.scale})`, transformOrigin: '0 0' }), ...(piece.data?.fill && { '--ink': 'var(--note-ink)' }) }" @focusout="unscrolled" @scroll.capture="unscrolled">
              <p v-if="one?.text && 'constraint' in one.text" data-testid="constraint-text" class="absolute font-mono whitespace-pre-wrap" :style="boxed(block.box, block.seen ?? block.box)">{{ one.text.constraint }}</p>
              <!-- eslint-disable-next-line vue/no-v-html -- made safe by renderMarkdown -->
              <div v-else-if="one?.text && 'html' in one.text" class="card-text absolute" :style="boxed(block.box, block.seen ?? block.box)" v-html="one.text.html" />
            </div>
          </template>
          <p v-else class="canvas-words" :data-testid="wordsId(piece, block.part)" :data-card-name="block.part === 'title' ? '' : undefined" :role="block.part === 'subject' ? 'img' : undefined" :aria-label="block.part === 'subject' ? `Subject ${block.said}` : undefined" :title="block.title ?? (block.whole && block.said)" :style="boxed(block.box, rect)">{{ block.part === 'title' && nodes.has(id) ? titleSaid(block.said, nodes.get(id)!.data) : block.said }}</p>
        </template>
        <!-- Far out where its sign is painted: the chip on its corner, or a badge under the name, however low that reaches. -->
        <AsPainted v-if="opens !== undefined" v-slot="{ now }" :piece="piece" :far="far">
          <button v-for="sign in [openPlaceOf(now)]" :key="0" type="button" tabindex="-1" class="canvas-open absolute top-1 left-1" :class="[sign && `on-${sign.on}`, { 'is-in-bar': actions, 'has-parts': (nodes.get(id)?.data.parts ?? 0) > 0 }]" :style="{ ...overSign(sign, rect) }" :aria-label="opens" :title="opens" @click="(event: MouseEvent) => emit('part', piece, 'open', event)" />
        </AsPainted>
        <!-- Seen where lines are drawn here (main.css), so that it comes and goes without a render. -->
        <span v-if="nodes.has(id) && writing !== id" class="canvas-connect" :class="rect.width < 60 && 'is-small'" data-testid="connection-handle" title="Drag to connect" />
        <!-- A port (J109) keeps its small square. -->
        <span v-if="nodes.get(id)?.selected && !frozen && writing !== id && piece.of !== 'port'" class="canvas-grips" aria-hidden="true">
          <span v-for="grip in GRIPS" :key="grip" :data-size-grip="grip" :data-testid="grip.includes('-') ? `resize-${grip}` : undefined" :title="grip.includes('-') ? 'Drag to resize' : undefined" />
        </span>
        <template v-for="node in [nodes.get(id)]" :key="id">
          <!-- A pixel nearer than under a card with a border of its own, from within which it is placed there. -->
          <CardConvert v-if="node?.data.svg" :id="id" class="mt-[5px]" />
          <CardMarks v-if="node" :id="id" :name="node.data.name" />
          <CardTools v-if="node && (pointed === id || node.selected)" :id="id" :ref="(made) => toolsMade(id, made)" :data="node.data" :selected="node.selected ?? false" :fill="node.data.fill ?? (piece.of === 'note' ? 'yellow' : undefined)" :is-note="piece.of === 'note'" />
        </template>
      </div>
    </KeptList>
  </div>
  <!-- A sequence and a timing diagram, over the cards. Of a fragment its operator is pressed: what it stands around is not under it. -->
  <div v-for="{ piece, handle: is, rect, button, runs, own } in under" :key="piece.id" :data-for="piece.id" class="absolute" :class="picked === piece.id && 'is-picked'" :data-testid="TEST_IDS[piece.of]" v-bind="dataOf(piece)" :style="boxed(rect)">
    <button v-if="button" type="button" class="canvas-part" :class="`is-${piece.of}`" v-bind="pressed(piece, is)" :style="boxed(button, rect)">
      <span v-for="(run, i) in own" :key="i" class="canvas-words whitespace-nowrap" :style="boxed(run.box, button)">{{ run.said }}</span>
    </button>
    <p v-for="(run, i) in runs" :key="i" class="canvas-words whitespace-nowrap" :style="boxed(run.box, rect)">{{ run.said }}</p>
  </div>
  <svg v-if="messages.length > 0" class="absolute top-0 left-0 overflow-visible" width="1" height="1">
    <defs>
      <!-- The arrowheads of the painting (export/itemElement.ts), as large on a line drawn thicker. -->
      <marker v-for="(points, head) in HEADS" :id="`${marks}-${head}`" :key="head" viewBox="-10 -10 20 20" markerWidth="24" markerHeight="24" markerUnits="userSpaceOnUse" orient="auto" refX="0" refY="0">
        <polyline :points="points" stroke="var(--foreground)" :fill="head === 'closed' ? 'var(--foreground)' : 'none'" stroke-linecap="round" stroke-linejoin="round" />
      </marker>
    </defs>
    <KeptList v-slot="{ piece, handle: is, testId, d, dash, head, label }" :items="messages" :memo="({ piece, handle: is }) => [piece, is.role, picked === piece.id, current === piece.id]">
      <g
        :key="piece.id"
        :data-for="piece.id"
        class="canvas-message"
        :class="{ 'is-held': is.pointer }"
        v-bind="{ ...pressed(piece, is), ...dataOf(piece) }"
        :data-testid="testId"
        :data-current="current === piece.id || undefined"
      >
        <path class="canvas-line-hit" :d="d" />
        <path v-if="picked === piece.id || current === piece.id" class="canvas-message-on" :d="d" :stroke-dasharray="dash" :marker-end="head && `url(#${marks}-${head})`" />
        <template v-if="label">
          <rect class="canvas-label-hit" v-bind="label.around" rx="4" />
          <text class="canvas-label-words" :x="label.box.x" :y="label.box.y + label.box.height * 0.75" :textLength="label.box.width" lengthAdjust="spacingAndGlyphs">{{ label.said }}</text>
        </template>
      </g>
    </KeptList>
  </svg>
  <component
    :is="is.role === 'button' ? 'button' : 'div'"
    v-for="{ piece, handle: is, rect } in after"
    :key="piece.id"
    :data-for="piece.id"
    :type="is.role === 'button' ? 'button' : undefined"
    class="absolute"
    :class="is.role === 'button' && `canvas-part is-${piece.of}`"
    v-bind="{ ...pressed(piece, is), ...dataOf(piece) }"
    :role="is.role === 'button' ? undefined : is.role"
    :data-testid="TEST_IDS[piece.of]"
    :style="boxed(rect)"
  />
</template>

<!-- Not scoped: how far out the view is, and whether lines are drawn here, the canvas says (DisplayCanvas.vue). -->
<style>
/* Far out a finger opens a card from the bar over it, once it is selected; with more room than its 24 px this would take the taps on the card's middle, to which WebKit adds some px of its own. */
@media (pointer: coarse) {
  .display-canvas.is-far .canvas-open.is-in-bar:not(.on-chip)::after {
    inset: 0;
  }
}

/* As large on the screen however far the diagram is zoomed out; zoomed in they grow with the card. Seen where the handles of lines are: where something may be changed. */
.display-canvas:not([data-draws]) .canvas-grips {
  visibility: hidden;
}

.canvas-grips > * {
  --size: calc(10px / min(var(--zoom, 1), 1));
  position: absolute;
  z-index: 19;
  width: var(--size);
  height: var(--size);
  translate: -50% -50%;

  &[data-size-grip^='top'] {
    top: 0;
  }
  &[data-size-grip^='bottom'] {
    top: 100%;
  }
  &[data-size-grip$='left'] {
    left: 0;
  }
  &[data-size-grip$='right'] {
    left: 100%;
  }
  &:is([data-size-grip='top'], [data-size-grip='bottom']) {
    left: 50%;
    width: 100%;
    height: calc(var(--size) / 2);
    cursor: ns-resize;
  }
  &:is([data-size-grip='left'], [data-size-grip='right']) {
    top: 50%;
    width: calc(var(--size) / 2);
    height: 100%;
    cursor: ew-resize;
  }
  &[data-size-grip*='-'] {
    z-index: 20;
    border: calc(1.5px / min(var(--zoom, 1), 1)) solid var(--primary);
    border-radius: 9999px;
    background: var(--background);
    cursor: nwse-resize;
  }
  &:is([data-size-grip='top-right'], [data-size-grip='bottom-left']) {
    cursor: nesw-resize;
  }
}

.canvas-connect {
  position: absolute;
  top: 50%;
  right: -8px;
  z-index: 21;
  width: 16px;
  height: 16px;
  margin-top: -8px;
  border: 2px solid var(--background);
  border-radius: 9999px;
  background: var(--primary);
  cursor: crosshair;
  /* Not on every card at rest: on hover, on the selected card and while a line is drawn. A touch screen has no hover. */
  opacity: 0;
  transition: opacity 100ms;

  :is(.canvas-card:hover, .canvas-card.selected) > &,
  [data-draws='now'] & {
    opacity: 1;
  }

  .display-canvas:not([data-draws]) & {
    visibility: hidden;
  }

  /* The tour's step on connecting (J63): the selected card's is as large on the screen however far out the view is. */
  .tour-handle .canvas-card.selected > & {
    --across: max(16px, calc(16px / var(--zoom, 1)));
    right: calc(var(--across) / -2);
    width: var(--across);
    height: var(--across);
    margin-top: calc(var(--across) / -2);
    border-width: calc(var(--across) / 8);
  }

  @media (hover: none) {
    opacity: 1;
  }

  /* A finger is wider: 12 px of the screen around it, never more than 40 of the diagram; out of a small card only, which else takes no line. */
  @media (pointer: coarse) {
    &::after {
      content: '';
      position: absolute;
      inset: calc(-1 * min(12px / var(--zoom, 1), 40px));
      border-radius: 9999px;
    }

    &.is-small::after {
      left: 0;
    }
  }
}
</style>
