<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, MousePointerClickIcon, XIcon } from '@lucide/vue'
import type { Quiz, QuizAnswer, QuizResult } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { outOfOrder } from '../../tutorials/shuffle'

// A lesson's quiz (Tutorial 2/11): choose, sort cards into groups (dragged, or a tap on the card
// and one on its group), put things in order, or pick boxes on the canvas (the editor's pick
// mode). Every part of an answer says why it is right or not, with a sign and in words: colour is
// never the only signal. No drag-and-drop library: a pointer that is held and let go.
const props = defineProps<{
  quiz: Quiz
  /** How the answer last given was graded. */
  result?: QuizResult
  /** The answer last given, kept in this browser: the quiz shows it again. */
  kept?: QuizAnswer
  /** The canvas is picking a box for this quiz. */
  picking?: boolean
  /** What a picked box is called. */
  nameOf?: (object: string) => string
  /** A finger: the quiz speaks of taps. */
  touch?: boolean
}>()
const emit = defineEmits<{ answer: [answer: QuizAnswer]; pick: [] }>()

// Choose: radio buttons where one option is right, check boxes where several are.
const several = computed(() => props.quiz.type === 'choose' && props.quiz.options.filter((option) => option.right).length > 1)
const chosen = ref<string[]>(props.kept?.type === 'choose' ? [...props.kept.chosen] : [])
const choice = computed({
  get: () => chosen.value[0],
  set: (id: string | undefined) => (chosen.value = id === undefined ? [] : [id]),
})

// Sort: where each card is, by its id; the card held, to be put in a group.
const placed = ref<Record<string, string>>(props.kept?.type === 'sort' ? { ...props.kept.groups } : {})
const held = ref<string>()
const cards = computed(() => (props.quiz.type === 'sort' ? props.quiz.cards : []))
const loose = computed(() => cards.value.filter((card) => placed.value[card.id] === undefined))
const inGroup = (group: string) => cards.value.filter((card) => placed.value[card.id] === group)
const cardText = (id: string | undefined) => cards.value.find((card) => card.id === id)?.text ?? ''

function hold(id: string) {
  if (dragged) return
  held.value = held.value === id ? undefined : id
}
function put(group: string, id = held.value) {
  if (id === undefined) return
  placed.value = { ...placed.value, [id]: group }
  held.value = undefined
}

// A card dragged onto a group: held while the pointer is down and has moved, put where it is let go.
let dragged = false
const dragging = ref<{ id: string; dx: number; dy: number }>()
let from: { x: number; y: number; pointer: number } | undefined
function grab(id: string, event: PointerEvent) {
  if (event.button !== 0) return
  from = { x: event.clientX, y: event.clientY, pointer: event.pointerId }
  dragged = false
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  const move = (moved: PointerEvent) => {
    if (!from || moved.pointerId !== from.pointer) return
    const [dx, dy] = [moved.clientX - from.x, moved.clientY - from.y]
    if (!dragged && Math.hypot(dx, dy) < 4) return
    dragged = true
    dragging.value = { id, dx, dy }
  }
  const up = (let_go: PointerEvent) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    const was = dragging.value
    dragging.value = undefined
    from = undefined
    if (!was || let_go.type === 'pointercancel') return
    const group = document.elementFromPoint(let_go.clientX, let_go.clientY)?.closest<HTMLElement>('[data-sort-group]')?.dataset.sortGroup
    if (group) put(group, id)
    // The click that follows the drag is no tap.
    setTimeout(() => (dragged = false))
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
const dragStyle = (id: string) => (dragging.value?.id === id ? { transform: `translate(${dragging.value.dx}px, ${dragging.value.dy}px)` } : undefined)

const items = computed(() => (props.quiz.type === 'order' ? props.quiz.items : []))
const order = ref<string[]>(props.kept?.type === 'order' ? [...props.kept.order] : outOfOrder(items.value.map((item) => item.id)))
const itemText = (id: string) => items.value.find((item) => item.id === id)?.text ?? id
function move(id: string, by: -1 | 1) {
  const at = order.value.indexOf(id)
  const to = at + by
  if (at < 0 || to < 0 || to >= order.value.length) return
  const next = [...order.value]
  ;[next[at], next[to]] = [next[to]!, next[at]!]
  order.value = next
}

// A quiz of another step starts afresh.
watch(
  () => props.quiz,
  () => {
    chosen.value = props.kept?.type === 'choose' ? [...props.kept.chosen] : []
    placed.value = props.kept?.type === 'sort' ? { ...props.kept.groups } : {}
    held.value = undefined
    order.value = props.kept?.type === 'order' ? [...props.kept.order] : outOfOrder(items.value.map((item) => item.id))
  },
)

/** The answer as it stands; none while it is not whole. */
const answer = computed((): QuizAnswer | undefined => {
  switch (props.quiz.type) {
    case 'choose':
      return chosen.value.length > 0 ? { type: 'choose', chosen: [...chosen.value] } : undefined
    case 'sort':
      return loose.value.length === 0 ? { type: 'sort', groups: { ...placed.value } } : undefined
    case 'order':
      return { type: 'order', order: [...order.value] }
    case 'pick':
      return undefined
  }
  return undefined
})

/** The feedback stands for the answer it was given for: changed, it goes until the next check. */
const checked = ref(props.kept ? JSON.stringify(props.kept) : undefined)
const feedback = computed(() => (props.result && (props.quiz.type === 'pick' || checked.value === JSON.stringify(answer.value)) ? props.result : undefined))
function submit() {
  if (!answer.value) return
  checked.value = JSON.stringify(answer.value)
  emit('answer', answer.value)
}

/** What a part of the answer is called in the feedback. */
function labelOf(id: string): string {
  const quiz = props.quiz
  if (quiz.type === 'choose') return quiz.options.find((option) => option.id === id)?.text ?? id
  if (quiz.type === 'sort') {
    const group = quiz.groups.find((one) => one.id === placed.value[id])
    return group ? `${cardText(id)} in ${group.name}` : cardText(id)
  }
  if (quiz.type === 'order') return itemText(id)
  return props.nameOf?.(id) ?? id
}

const groups = computed(() => (props.quiz.type === 'sort' ? props.quiz.groups : []))
const options = computed(() => (props.quiz.type === 'choose' ? props.quiz.options : []))
/** A pick of several boxes: how many right ones are found, of how many (#57). */
const found = computed(() => {
  const graded = props.quiz.type === 'pick' ? props.result : undefined
  if (!graded) return undefined
  const right = graded.said.filter((part) => part.right).length
  const of = right + (graded.missed ?? 0)
  return of > 1 ? { right, of } : undefined
})
const name = `quiz-${Math.random().toString(36).slice(2)}`
</script>

<template>
  <fieldset class="flex min-w-0 flex-col gap-2.5">
    <legend class="mb-2.5 text-sm font-medium">{{ quiz.question }}</legend>
    <!-- How many to choose, as the buttons say it to the eye (#57): never which. -->
    <p v-if="quiz.type === 'choose'" class="text-muted-foreground -mt-1.5 text-xs">{{ several ? 'Choose every answer that fits.' : 'Choose one.' }}</p>
    <!-- How a card is sorted, said before it is tried (J162). -->
    <p v-else-if="quiz.type === 'sort'" class="text-muted-foreground -mt-1.5 text-xs">
      {{ touch ? 'Drag each card onto its group, or tap a card and then its group.' : 'Drag each card onto its group, or click a card and then its group.' }}
    </p>

    <!-- Choose. -->
    <div v-if="quiz.type === 'choose'" class="flex flex-col gap-1.5">
      <label
        v-for="option in options"
        :key="option.id"
        class="hover:bg-muted has-checked:border-foreground/40 has-focus-visible:ring-ring/50 flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-sm leading-snug has-focus-visible:ring-3"
      >
        <input v-if="several" v-model="chosen" type="checkbox" :value="option.id" class="accent-primary mt-0.5 size-4 shrink-0" />
        <input v-else v-model="choice" type="radio" :name="name" :value="option.id" class="accent-primary mt-0.5 size-4 shrink-0" />
        <span>{{ option.text }}</span>
      </label>
    </div>

    <!-- Sort: the cards still to place, then the groups. -->
    <template v-else-if="quiz.type === 'sort'">
      <div v-if="loose.length > 0" class="flex flex-wrap gap-1.5" aria-label="Cards to sort" role="group">
        <button
          v-for="card in loose"
          :key="card.id"
          type="button"
          class="sort-card bg-background hover:bg-muted aria-pressed:border-foreground aria-pressed:ring-foreground/15 touch-none rounded-lg border px-2.5 py-1.5 text-sm font-medium shadow-xs select-none aria-pressed:ring-3"
          :class="{ 'is-dragging pointer-events-none shadow-lg': dragging?.id === card.id }"
          :style="dragStyle(card.id)"
          :aria-pressed="held === card.id"
          @pointerdown="grab(card.id, $event)"
          @click="hold(card.id)"
        >
          {{ card.text }}
        </button>
      </div>
      <p v-if="held" class="text-muted-foreground text-xs" aria-live="polite">Now choose the group that "{{ cardText(held) }}" belongs in.</p>
      <div class="grid grid-cols-2 gap-2">
        <div
          v-for="group in groups"
          :key="group.id"
          role="group"
          :aria-label="group.name"
          :data-sort-group="group.id"
          class="border-foreground/25 flex min-h-20 flex-col gap-1.5 rounded-xl border border-dashed p-2"
          :class="{ 'border-foreground/60 bg-muted/60': dragging || held }"
        >
          <p class="text-muted-foreground text-xs font-medium">{{ group.name }}</p>
          <button
            v-for="card in inGroup(group.id)"
            :key="card.id"
            type="button"
            class="sort-card bg-background hover:bg-muted aria-pressed:border-foreground aria-pressed:ring-foreground/15 touch-none rounded-lg border px-2 py-1 text-left text-sm font-medium shadow-xs select-none aria-pressed:ring-3"
            :class="{ 'is-dragging pointer-events-none shadow-lg': dragging?.id === card.id }"
            :style="dragStyle(card.id)"
            :aria-pressed="held === card.id"
            @pointerdown="grab(card.id, $event)"
            @click="hold(card.id)"
          >
            {{ card.text }}
          </button>
          <Button v-if="held && placed[held] !== group.id" variant="outline" size="xs" class="mt-auto self-start" :aria-label="`Put ${cardText(held)} in ${group.name}`" @click="put(group.id)">
            Put here
          </Button>
        </div>
      </div>
    </template>

    <!-- Order. -->
    <ol v-else-if="quiz.type === 'order'" class="flex flex-col gap-1.5" aria-label="Order">
      <li v-for="(id, at) in order" :key="id" class="bg-background flex items-center gap-1 rounded-lg border py-1 pr-1 pl-2.5 text-sm shadow-xs">
        <span class="min-w-0 flex-1 leading-snug">{{ itemText(id) }}</span>
        <Button variant="ghost" size="icon-xs" :aria-label="`Move ${itemText(id)} up`" :disabled="at === 0" @click="move(id, -1)">
          <ArrowUpIcon aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="icon-xs" :aria-label="`Move ${itemText(id)} down`" :disabled="at === order.length - 1" @click="move(id, 1)">
          <ArrowDownIcon aria-hidden="true" />
        </Button>
      </li>
    </ol>

    <!-- Pick: the canvas picks. -->
    <div v-else-if="quiz.type === 'pick'" class="flex flex-col gap-1.5">
      <Button variant="outline" class="self-start" :aria-pressed="picking" @click="emit('pick')">
        <MousePointerClickIcon aria-hidden="true" />
        Pick on the canvas
      </Button>
      <!-- Said once, here under its button, not over the canvas too (J166). -->
      <p v-if="picking" role="status" class="text-muted-foreground text-xs">Pick a box on the canvas. Escape stops picking.</p>
      <p v-if="found" class="text-muted-foreground text-xs tabular-nums" aria-live="polite">{{ found.right }} of {{ found.of }} found</p>
    </div>

    <Button v-if="quiz.type !== 'pick'" variant="outline" class="self-start" :disabled="!answer" @click="submit">Check answer</Button>

    <ul v-if="feedback" aria-label="Feedback" class="flex flex-col gap-1.5">
      <li v-for="part in feedback.said" :key="part.id" class="flex items-start gap-2 text-sm leading-snug" :class="{ 'text-muted-foreground': !part.right }">
        <span class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full" :class="part.right ? 'bg-foreground text-background' : 'border-foreground/50 border'" aria-hidden="true">
          <CheckIcon v-if="part.right" class="size-3" stroke-width="3" />
          <XIcon v-else class="size-2.5" stroke-width="3" />
        </span>
        <span class="min-w-0">
          <span class="text-foreground font-medium">{{ part.right ? 'Right' : 'Not right' }}: {{ labelOf(part.id) }}.</span>
          {{ part.why }}
        </span>
      </li>
      <li v-if="feedback.right && feedback.said.length > 1" class="text-sm font-medium">All of it is right.</li>
      <!-- One answer to choose: another one; of several, how many right ones are missing (#62). -->
      <li v-else-if="!feedback.right && quiz.type === 'choose' && feedback.missed" class="text-sm font-medium">
        {{ !several ? 'Choose another answer.' : feedback.missed === 1 ? '1 right answer is not chosen yet.' : `${feedback.missed} right answers are not chosen yet.` }}
      </li>
    </ul>
  </fieldset>
</template>

<style scoped>
.sort-card {
  transition: box-shadow 120ms ease;
}
.sort-card.is-dragging {
  position: relative;
  z-index: 10;
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .sort-card {
    transition: none;
  }
}
</style>
