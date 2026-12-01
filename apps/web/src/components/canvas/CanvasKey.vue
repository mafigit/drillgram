<script setup lang="ts">
import { ref } from 'vue'
import { Panel } from '@xyflow/vue'
import { useNarrow } from '../../composables/useTouch'
import { ChevronUpIcon, LightbulbIcon, TagsIcon } from '@lucide/vue'
import type { ElementKind, LineColour } from '@drillgram/model'
import { KIND_ICON, KIND_LABEL } from './kinds'
import type { GroupStyleLook } from './groupStyles'
import { STEP_KEY } from '../../export/svg'
import type { LineStyle } from '@drillgram/model'
import { LINE_DASHES, LINE_STYLE_LABEL } from './lineStyles'
import type { RelationshipKind } from './umlForm'

// C4 asks every diagram for a key that explains its notation (c4model.com/diagrams/notation).
// It lists only what is on the diagram.
const props = defineProps<{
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
  /** The UML notation on the diagram (J89): classifiers, the kinds of relationship, multiplicities at their ends. */
  uml?: { classifiers: boolean; abstract: boolean; relationships: RelationshipKind[]; multiplicities: boolean }
  /** The perspective the reader looks through (J12): its group, the tags on the view, and whether cards without one fade. */
  perspective?: { group: string; tags: { name: string; colour: LineColour }[]; untagged: boolean }
  /** What the view leaves off, not shown for brevity (J94): a note beside the key. */
  leftOff?: { id: string; name: string }[]
  /** Looked at, not changed (J66): a name in the note shows nothing again. */
  locked?: boolean
}>()
const emit = defineEmits<{ showAgain: [id: string] }>()

/** How the key draws each kind of UML relationship: dashed or not, and what stands at its ends. */
const UML_LOOK: Record<RelationshipKind, { dashed?: boolean; start?: 'hollow-diamond' | 'filled-diamond'; end?: 'triangle' | 'arrow' }> = {
  Association: {},
  Aggregation: { start: 'hollow-diamond' },
  Composition: { start: 'filled-diamond' },
  Generalization: { end: 'triangle' },
  Realization: { dashed: true, end: 'triangle' },
  Dependency: { dashed: true, end: 'arrow' },
}

// On a phone the key would cover a good part of the diagram: it folds into its name.
const narrow = useNarrow()
const unfolded = ref(false)
</script>

<template>
  <!-- Bottom left: new cards start top left and grow to the right, so this corner stays free longest. -->
  <!-- On a phone above the toolbar of the canvas, which takes the whole width there. -->
  <Panel v-if="kinds.length > 0 || uml?.classifiers || (leftOff?.length ?? 0) > 0" position="bottom-left" class="mb-6! flex flex-col items-start gap-2 max-sm:mb-20!">
    <!-- Not shown for brevity (J94): what the view leaves off, as the C4 book asks a diagram to say.
         A name pressed shows it again. -->
    <div
      v-if="props.leftOff && props.leftOff.length > 0"
      role="note"
      aria-label="Not shown for brevity"
      class="bg-popover/90 text-muted-foreground max-w-56 rounded-xl border border-dashed px-3 py-2 text-xs shadow-sm backdrop-blur"
    >
      Not shown for brevity:
      <template v-for="(item, i) in props.leftOff" :key="item.id">
        <button
          type="button"
          class="text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid disabled:no-underline"
          :aria-label="`Show ${item.name} again`"
          :title="locked ? item.name : `Show ${item.name} on this view again`"
          :disabled="locked"
          @click="emit('showAgain', item.id)"
        >{{ item.name }}</button
        ><template v-if="i < props.leftOff.length - 1">, </template>
      </template>
    </div>
    <div v-if="kinds.length > 0 || uml?.classifiers" class="bg-popover/90 max-w-40 rounded-xl border px-3 py-2 text-xs shadow-sm backdrop-blur">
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
        <!-- UML (J89): a classifier with its compartments, and each kind of relationship as it is drawn. -->
        <li v-if="uml?.classifiers" class="flex items-center gap-2">
          <svg class="text-muted-foreground h-4 w-5 shrink-0" viewBox="0 0 20 16" aria-hidden="true">
            <rect x="1" y="1" width="18" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.2" />
            <path d="M1 6h18M1 10.5h18" stroke="currentColor" stroke-width="1" />
          </svg>
          Class: attributes, then operations
        </li>
        <li v-if="uml?.abstract" class="flex items-center gap-2">
          <span class="text-muted-foreground w-5 shrink-0 text-center font-semibold italic">A</span>
          Abstract: its name slanted
        </li>
        <li v-for="kind in uml?.relationships ?? []" :key="kind" class="flex items-center gap-2">
          <svg class="text-muted-foreground h-2.5 w-5 shrink-0" viewBox="0 0 20 10" aria-hidden="true">
            <path :d="`M${UML_LOOK[kind].start ? 9 : 0} 5H${UML_LOOK[kind].end === 'triangle' ? 13 : 19}`" stroke="currentColor" stroke-width="1.3" :stroke-dasharray="UML_LOOK[kind].dashed ? '3 2' : undefined" />
            <path v-if="UML_LOOK[kind].start" d="M1 5l4-3 4 3-4 3z" stroke="currentColor" stroke-width="1" :fill="UML_LOOK[kind].start === 'filled-diamond' ? 'currentColor' : 'none'" />
            <path v-if="UML_LOOK[kind].end === 'triangle'" d="M19 5l-6-4v8z" stroke="currentColor" stroke-width="1" fill="none" />
            <path v-if="UML_LOOK[kind].end === 'arrow'" d="M14 1.5l5 3.5-5 3.5" stroke="currentColor" stroke-width="1.2" fill="none" />
          </svg>
          {{ kind === 'Association' && uml?.multiplicities ? 'Association, with a multiplicity at each end' : kind }}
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
        <!-- A perspective (J12): each tag's badge, and the cards that fade for having none. -->
        <template v-if="perspective">
          <li class="flex items-center gap-2 font-medium">
            <TagsIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            Perspective: {{ perspective.group }}
          </li>
          <li v-for="tag in perspective.tags" :key="tag.name" class="flex items-center gap-2">
            <span class="perspective-badge h-2.5 w-5 shrink-0 rounded-full" :style="{ '--badge-colour': `var(--line-${tag.colour})` }" />
            {{ tag.name }}
          </li>
          <li v-if="perspective.untagged" class="flex items-center gap-2">
            <span class="bg-card size-5 shrink-0 rounded-md border opacity-25" />
            No tag of {{ perspective.group }}
          </li>
        </template>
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
