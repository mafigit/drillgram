<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, MousePointerClickIcon, XIcon } from '@lucide/vue'
import type { Quiz, QuizAnswer, QuizResult } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { quizAnswer, quizDraft, quizPressed, quizShown } from '../../session/quizShown'
import type { QuizPress } from '../../session/quizShown'
import { LESSON_WORDS } from '../../session/lessonShown'

// A lesson's quiz (Tutorial 2/11): choose, sort cards into groups (dragged, or a tap on the card
// and one on its group), put things in order, or pick boxes on the canvas (the editor's pick
// mode). Every part of an answer says why it is right or not, with a sign and in words: colour is
// never the only signal. What it says and what a press does is session/quizShown.ts. No drag-and-drop
// library: a pointer that is held and let go.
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

const draft = ref(quizDraft(props.quiz, props.kept))
const press = (one: QuizPress) => (draft.value = quizPressed(props.quiz, draft.value, one))
const shown = computed(() => quizShown({ quiz: props.quiz, draft: draft.value, result: props.result, picking: props.picking, nameOf: props.nameOf, touch: props.touch }))

/** A tap on a card; the click that ends a drag is none. */
const hold = (id: string) => dragged || press({ hold: id })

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
    if (group) press({ put: group, card: id })
    // The click that follows the drag is no tap.
    setTimeout(() => (dragged = false))
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
const dragStyle = (id: string) => (dragging.value?.id === id ? { transform: `translate(${dragging.value.dx}px, ${dragging.value.dy}px)` } : undefined)

// A quiz of another step starts afresh.
watch(
  () => props.quiz,
  (quiz) => (draft.value = quizDraft(quiz, props.kept)),
)

function submit() {
  const answer = quizAnswer(props.quiz, draft.value)
  if (!answer) return
  draft.value = { ...draft.value, checked: answer }
  emit('answer', answer)
}
const name = `quiz-${Math.random().toString(36).slice(2)}`
</script>

<template>
  <fieldset class="flex min-w-0 flex-col gap-2.5">
    <legend class="mb-2.5 text-sm font-medium">{{ shown.question }}</legend>
    <p v-if="shown.how" class="text-muted-foreground -mt-1.5 text-xs">{{ shown.how }}</p>

    <!-- Choose. -->
    <div v-if="shown.options" class="flex flex-col gap-1.5">
      <label
        v-for="option in shown.options.all"
        :key="option.id"
        class="hover:bg-muted has-checked:border-foreground/40 has-focus-visible:ring-ring/50 flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-sm leading-snug has-focus-visible:ring-3"
      >
        <input
          :type="shown.options.several ? 'checkbox' : 'radio'"
          :name="shown.options.several ? undefined : name"
          :value="option.id"
          :checked="option.chosen"
          class="accent-primary mt-0.5 size-4 shrink-0"
          @change="press({ choose: option.id })"
        />
        <span>{{ option.text }}</span>
      </label>
    </div>

    <!-- Sort: the cards still to place, then the groups. -->
    <template v-else-if="shown.groups">
      <div v-if="shown.cards?.length" class="flex flex-wrap gap-1.5" :aria-label="LESSON_WORDS.cards" role="group">
        <button
          v-for="card in shown.cards"
          :key="card.id"
          type="button"
          class="sort-card bg-background hover:bg-muted aria-pressed:border-foreground aria-pressed:ring-foreground/15 touch-none rounded-lg border px-2.5 py-1.5 text-sm font-medium shadow-xs select-none aria-pressed:ring-3"
          :class="{ 'is-dragging pointer-events-none shadow-lg': dragging?.id === card.id }"
          :style="dragStyle(card.id)"
          :aria-pressed="card.held"
          @pointerdown="grab(card.id, $event)"
          @click="hold(card.id)"
        >
          {{ card.text }}
        </button>
      </div>
      <p v-if="shown.asks" class="text-muted-foreground text-xs" aria-live="polite">{{ shown.asks }}</p>
      <div class="grid grid-cols-2 gap-2">
        <div
          v-for="group in shown.groups"
          :key="group.id"
          role="group"
          :aria-label="group.name"
          :data-sort-group="group.id"
          class="border-foreground/25 flex min-h-20 flex-col gap-1.5 rounded-xl border border-dashed p-2"
          :class="{ 'border-foreground/60 bg-muted/60': dragging || shown.asks }"
        >
          <p class="text-muted-foreground text-xs font-medium">{{ group.name }}</p>
          <button
            v-for="card in group.cards"
            :key="card.id"
            type="button"
            class="sort-card bg-background hover:bg-muted aria-pressed:border-foreground aria-pressed:ring-foreground/15 touch-none rounded-lg border px-2 py-1 text-left text-sm font-medium shadow-xs select-none aria-pressed:ring-3"
            :class="{ 'is-dragging pointer-events-none shadow-lg': dragging?.id === card.id }"
            :style="dragStyle(card.id)"
            :aria-pressed="card.held"
            @pointerdown="grab(card.id, $event)"
            @click="hold(card.id)"
          >
            {{ card.text }}
          </button>
          <Button v-if="group.put" variant="outline" size="xs" class="mt-auto self-start" :aria-label="group.put.about" @click="press({ put: group.id })">
            {{ group.put.says }}
          </Button>
        </div>
      </div>
    </template>

    <!-- Order. -->
    <ol v-else-if="shown.items" class="flex flex-col gap-1.5" :aria-label="LESSON_WORDS.order">
      <li v-for="item in shown.items" :key="item.id" class="bg-background flex items-center gap-1 rounded-lg border py-1 pr-1 pl-2.5 text-sm shadow-xs">
        <span class="min-w-0 flex-1 leading-snug">{{ item.text }}</span>
        <Button variant="ghost" size="icon-xs" :aria-label="item.up.about" :disabled="item.up.off" @click="press({ move: item.id, by: -1 })">
          <ArrowUpIcon aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="icon-xs" :aria-label="item.down.about" :disabled="item.down.off" @click="press({ move: item.id, by: 1 })">
          <ArrowDownIcon aria-hidden="true" />
        </Button>
      </li>
    </ol>

    <!-- Pick: the canvas picks. -->
    <div v-else-if="shown.pick" class="flex flex-col gap-1.5">
      <Button variant="outline" class="self-start" :aria-pressed="shown.pick.on" @click="emit('pick')">
        <MousePointerClickIcon aria-hidden="true" />
        {{ shown.pick.says }}
      </Button>
      <!-- Said once, here under its button, not over the canvas too (J166). -->
      <p v-if="shown.pick.status" role="status" class="text-muted-foreground text-xs">{{ shown.pick.status }}</p>
      <p v-if="shown.pick.found" class="text-muted-foreground text-xs tabular-nums" aria-live="polite">{{ shown.pick.found }}</p>
    </div>

    <Button v-if="shown.check" variant="outline" class="self-start" :disabled="shown.check.off" @click="submit">{{ shown.check.says }}</Button>

    <ul v-if="shown.feedback" :aria-label="LESSON_WORDS.feedback" class="flex flex-col gap-1.5">
      <li v-for="part in shown.feedback.parts" :key="part.id" class="flex items-start gap-2 text-sm leading-snug" :class="{ 'text-muted-foreground': !part.right }">
        <span class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full" :class="part.right ? 'bg-foreground text-background' : 'border-foreground/50 border'" aria-hidden="true">
          <CheckIcon v-if="part.right" class="size-3" stroke-width="3" />
          <XIcon v-else class="size-2.5" stroke-width="3" />
        </span>
        <span class="min-w-0">
          <span class="text-foreground font-medium">{{ part.says }}</span>
          {{ part.why }}
        </span>
      </li>
      <li v-if="shown.feedback.last" class="text-sm font-medium">{{ shown.feedback.last }}</li>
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
