<script setup lang="ts">
import { ref } from 'vue'
import { Panel } from '@xyflow/vue'
import { useNarrow } from '../../composables/useTouch'
import { ChevronUpIcon, LightbulbIcon } from '@lucide/vue'
import type { ElementKind, LineColour } from '@drillgram/model'
import { KIND_ICON, KIND_LABEL } from './kinds'
import type { GroupStyleLook } from './groupStyles'
import { STEP_KEY } from '../../export/svg'
import type { LineStyle } from '@drillgram/model'
import { LINE_DASHES, LINE_STYLE_LABEL } from './lineStyles'

// C4 asks every diagram for a key that explains its notation (c4model.com/diagrams/notation).
// It lists only what is on the diagram.
defineProps<{
  kinds: ElementKind[]
  external: boolean
  relationships: boolean
  /** Connectors run to the frame: what the opened object is connected to, no part of it yet. */
  toFrame: boolean
  /** The view has plain frames around cards (groups). */
  groups?: boolean
  /** The styles of a cloud the view's frames are drawn in (J77), each once. */
  groupStyles?: (GroupStyleLook & { id: string })[]
  /** Frames with a colour of their own (J86), each look once. */
  groupColours?: { style?: GroupStyleLook & { id: string }; colour: LineColour }[]
  /** The lines are the numbered steps of a flow (J13). */
  steps?: boolean
  /** The styles relationships are drawn in besides solid, each once (J85). */
  lineStyles?: LineStyle[]
  /** A card or line of the view has the marker of hints (J87). */
  hints?: boolean
}>()

// On a phone the key would cover a good part of the diagram: it folds into its name.
const narrow = useNarrow()
const unfolded = ref(false)
</script>

<template>
  <!-- Bottom left: new cards start top left and grow to the right, so this corner stays free longest. -->
  <!-- On a phone above the toolbar of the canvas, which takes the whole width there. -->
  <Panel v-if="kinds.length > 0" position="bottom-left" class="mb-6! max-sm:mb-20!">
    <div class="bg-popover/90 max-w-40 rounded-xl border px-3 py-2 text-xs shadow-sm backdrop-blur">
      <button
        v-if="narrow"
        type="button"
        class="text-muted-foreground flex w-full items-center justify-between gap-2 font-medium tracking-wide uppercase"
        :class="{ 'mb-1.5': unfolded }"
        :aria-expanded="unfolded"
        aria-label="Key"
        @click="unfolded = !unfolded"
      >
        Key
        <ChevronUpIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': unfolded }" aria-hidden="true" />
      </button>
      <!-- The marker of hints (J87) beside the key's name: it is the editor's, not the diagram's,
           and takes no row of its own, so the key grows no higher over the cards for it. -->
      <div v-else class="mb-1.5 flex items-center justify-between gap-2">
        <p class="text-muted-foreground font-medium tracking-wide uppercase">Key</p>
        <span v-if="hints" data-testid="key-hint" class="flex items-center gap-1" title="Hint: a rule of the notation is not kept">
          <span class="hint-key grid size-4 shrink-0 place-items-center rounded-full">
            <LightbulbIcon class="size-2.5" aria-hidden="true" />
          </span>
          Hint
        </span>
      </div>
      <ul v-if="!narrow || unfolded" aria-label="Key" class="flex flex-col gap-1.5">
        <li v-for="kind in kinds" :key="kind" class="flex items-center gap-2">
          <!-- No colours: a card says its kind in words, on its last line. -->
          <span class="bg-muted text-muted-foreground grid size-5 place-items-center rounded-md">
            <component :is="KIND_ICON[kind]" class="size-3" aria-hidden="true" />
          </span>
          {{ KIND_LABEL[kind] }}
        </li>
        <li v-if="external" class="flex items-center gap-2">
          <span class="bg-muted size-5 shrink-0 rounded-md border" />
          External: not ours
        </li>
        <li v-if="groups" class="flex items-center gap-2">
          <span class="card-group size-5 shrink-0 rounded-md border border-dashed" />
          Group
        </li>
        <li v-for="style in groupStyles" :key="style.id" class="flex items-center gap-2">
          <span
            class="card-group is-styled size-5 shrink-0 rounded-md border"
            :class="[style.dashed ? 'border-dashed' : 'border-solid', style.tinted && 'is-tinted']"
            :style="{ '--group-colour': style.colour }"
          />
          <span>{{ style.label }} <span class="text-muted-foreground">({{ style.cloud }})</span></span>
        </li>
        <li v-for="{ style, colour } in groupColours" :key="`${style?.id ?? 'plain'}-${colour}`" class="flex items-center gap-2">
          <span
            class="card-group is-styled size-5 shrink-0 rounded-md border"
            :class="!style || style.dashed ? 'border-dashed' : 'border-solid'"
            :style="{ '--group-colour': `var(--line-${colour})` }"
          />
          <span v-if="style">{{ style.label }} <span class="text-muted-foreground">({{ style.cloud }})</span>, {{ colour }}</span>
          <span v-else>Group, {{ colour }}</span>
        </li>
        <li v-if="relationships" class="flex items-center gap-2">
          <svg class="text-muted-foreground h-2 w-5 shrink-0" viewBox="0 0 20 8" aria-hidden="true">
            <path d="M0 4h15" stroke="currentColor" stroke-width="1.5" />
            <path d="M14 1l6 3-6 3z" fill="currentColor" />
          </svg>
          Relationship
        </li>
        <li v-for="style in lineStyles" :key="style" class="flex items-center gap-2">
          <svg class="text-muted-foreground h-2 w-5 shrink-0" viewBox="0 0 20 8" aria-hidden="true">
            <path d="M0 4h15" stroke="currentColor" stroke-width="1.5" :stroke-dasharray="LINE_DASHES[style]" />
            <path d="M14 1l6 3-6 3z" fill="currentColor" />
          </svg>
          {{ LINE_STYLE_LABEL[style] }}
        </li>
        <li v-if="toFrame" class="flex items-center gap-2">
          <svg class="text-destructive h-2 w-5 shrink-0" viewBox="0 0 20 8" aria-hidden="true">
            <path d="M0 4h15" stroke="currentColor" stroke-width="1.5" />
            <path d="M14 1l6 3-6 3z" fill="currentColor" />
          </svg>
          Not yet to a part
        </li>
        <li v-if="steps" class="flex items-center gap-2">
          <svg class="text-muted-foreground h-2 w-5 shrink-0" viewBox="0 0 20 8" aria-hidden="true">
            <path d="M0 4h15" stroke="currentColor" stroke-width="1.5" />
            <path d="M14 1l6 3-6 3z" fill="currentColor" />
          </svg>
          {{ STEP_KEY }}
        </li>
        <!-- On a phone the key is folded under its name: the hint's entry is in the list there. -->
        <li v-if="hints && narrow" class="flex items-center gap-2">
          <span class="hint-key grid size-4 shrink-0 place-items-center rounded-full">
            <LightbulbIcon class="size-2.5" aria-hidden="true" />
          </span>
          Hint
        </li>
      </ul>
    </div>
  </Panel>
</template>
