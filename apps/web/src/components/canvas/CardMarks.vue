<script setup lang="ts">
import { computed, inject } from 'vue'
import { LightbulbIcon, ScrollTextIcon } from '@lucide/vue'
import { CANVAS_ACTIONS, CANVAS_AGENT_TOUCHED, CANVAS_DECISIONS, CANVAS_HINTS, hintsLabel } from './types'

// What a card has to say of itself: how many decisions are about its box (J101) and which hints
// (J87), each a button that lists them, and that an agent just changed it (J7). They stand in the card's own element on the canvas, whichever
// canvas that is.
const NONE: readonly string[] = []

const props = defineProps<{ id: string; name: string }>()

const actions = inject(CANVAS_ACTIONS)
/** What the hints about this card say (J87): a marker beside "Open", pressed it opens them. */
const hintsOf = inject(CANVAS_HINTS, undefined)
const hints = computed<readonly string[]>((before) => {
  const now = hintsOf?.value.get(props.id) ?? NONE
  // The hints are worked out anew with every change: the same ones are no reason to draw the marks again.
  return before?.length === now.length && before.every((hint, at) => hint === now[at]) ? before : now
})
/** How many decisions are about this card's box (J101): a badge on its top edge, pressed it lists them. */
const decisionsOf = inject(CANVAS_DECISIONS, undefined)
const decisions = computed(() => decisionsOf?.value.get(props.id) ?? 0)
/** What an agent just changed. */
const touchedCards = inject(CANVAS_AGENT_TOUCHED, undefined)
const agentTouched = computed(() => touchedCards?.value.has(props.id) === true)
</script>

<template>
  <!-- Decisions (J101): why the box is so. A badge standing on the top edge, above the Open
       button, clear of the figure of a person and the pin of a note in the middle; explained in
       the key. Above the edge, not across it: inside, the marker of hints (J87) and the card's
       buttons hold the top strip, and a badge across the edge lay over both. -->
  <button
    v-if="decisions > 0"
    type="button"
    class="decision-badge nodrag nopan absolute -top-5.5 left-1 z-10 flex h-5 items-center gap-1 rounded-full px-1.5 text-[10px] leading-none font-medium shadow-xs"
    :aria-label="`${decisions} ${decisions === 1 ? 'decision' : 'decisions'}`"
    :title="`Decisions about ${name}: why it is so`"
    @click.stop="actions?.showDecisions(id)"
    @dblclick.stop
  >
    <ScrollTextIcon class="size-3" aria-hidden="true" />
    {{ decisions }} {{ decisions === 1 ? 'decision' : 'decisions' }}
  </button>

  <!-- Hints (J87): the card breaks a rule of its notation. A marker, never more: top left, beside
       "Open", in the strip of the card's own buttons. Not at the bottom: a double-click there
       writes the description (J44, J66), and a marker took it over. Not in a corner: the corners
       resize the card, the top right holds its tools, the bottom right its instances. -->
  <button
    v-if="hints.length > 0"
    type="button"
    class="hint-mark nodrag nopan absolute top-1.5 left-8 z-10 grid size-4 place-items-center rounded-full"
    :aria-label="hintsLabel(hints)"
    :title="hints.join('\n')"
    @click.stop="actions?.showHints()"
    @dblclick.stop
  >
    <LightbulbIcon class="size-2.5" aria-hidden="true" />
  </button>

  <!-- An agent just changed it (J7): an ink ring that fades (main.css). -->
  <span v-if="agentTouched" data-testid="agent-touched" class="agent-ring pointer-events-none absolute -inset-1 rounded-[inherit]" aria-hidden="true" />
</template>

<style scoped>
/* The marker of hints is small, its press is not: 24 px round its middle (WCAG 2.5.8). */
.hint-mark::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 9999px;
}
</style>
