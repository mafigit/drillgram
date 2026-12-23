<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import CanvasPanel from './CanvasPanel.vue'
import { useMedia } from '../../composables/useTouch'
import { ChevronUpIcon, LightbulbIcon, PencilIcon, ScrollTextIcon, SquareSquareIcon, TagsIcon } from '@lucide/vue'
import { FILL_COLOUR_HEX } from '@drillgram/model'
import { KIND_ABOUT, KIND_ICON } from './kinds'
import { LIFTED_DASHES, LINE_DASHES } from './lineStyles'
import { boxShape } from './shapes'
import { activityKeyParts } from './activityNodes'
import { interactionNodeKeyParts } from './interactionNodes'
import { structureKeyParts } from './componentNodes'
import { useIconPictures } from '../../composables/useIconPictures'
import type { KeyEntry, KeySign, UmlKeyRelationship } from '../../export/key'
import { sysmlKeyParts } from '../../export/key'
import { LIFELINE_DASHES } from '../../export/svg'

// C4 asks every diagram for a key that explains its notation (c4model.com/diagrams/notation):
// every colour, shape, icon, border and line (J92). It lists only what is on the diagram
// (export/key.ts, the same list the export draws), and says what each entry means in the
// workspace's own words: a press on an entry opens a field for them.
const props = defineProps<{
  entries: KeyEntry[]
  /** What the entries mean, by their IDs (`Workspace.key`). */
  meanings: Readonly<Record<string, string>>
  /** Meanings can be said here: not while locked, nor in the viewer (J80). */
  editable: boolean
  /** A card or line of the view has the marker of hints (J87). */
  hints?: boolean
  /** A card of the view has something inside it: its magnifier is green, with a dot. */
  parts?: boolean
  /** What the view leaves off (J94): a note beside the key, "Left off this view". */
  leftOff?: { id: string; name: string }[]
  /** Looked at, not changed (J66): a name in the note shows nothing again. */
  locked?: boolean
}>()

/** What C4 means by a kind, said before any words of the workspace's own (they replace it). */
const builtIn = (entry: KeyEntry) => (entry.sign.type === 'kind' && entry.sign.kind !== 'box' ? KIND_ABOUT[entry.sign.kind] : undefined)

const emit = defineEmits<{
  /** Say what an entry means; empty words take the meaning off. */
  mean: [entry: KeyEntry, meaning: string]
  /** Show a card the view leaves off again (J94). */
  showAgain: [id: string]
  /** The box of the key took another size: a meaning written (J92), an entry more or less. */
  resize: []
}>()

/** How the key draws each kind of UML relationship: dashed or not, and what stands at its ends. */
const UML_LOOK: Record<UmlKeyRelationship, { dashed?: boolean; start?: 'hollow-diamond' | 'filled-diamond'; end?: 'triangle' | 'filled-triangle' | 'arrow' }> = {
  Association: {},
  Aggregation: { start: 'hollow-diamond' },
  Composition: { start: 'filled-diamond' },
  Generalization: { end: 'triangle' },
  Realization: { dashed: true, end: 'triangle' },
  Dependency: { dashed: true, end: 'arrow' },
  Include: { dashed: true, end: 'arrow' },
  Extend: { dashed: true, end: 'arrow' },
  Transition: { end: 'arrow' },
  // The deployment, package and object diagrams' (J110): dependencies with a keyword, plain lines.
  Manifestation: { dashed: true, end: 'arrow' },
  Deployment: { dashed: true, end: 'arrow' },
  CommunicationPath: {},
  Import: { dashed: true, end: 'arrow' },
  Access: { dashed: true, end: 'arrow' },
  Merge: { dashed: true, end: 'arrow' },
  Link: {},
  // A profile's (UML 15/15): an extension with a filled triangle, an «apply» dashed.
  Extension: { end: 'filled-triangle' },
  ProfileApplication: { dashed: true, end: 'arrow' },
}

/** How wide the column of the signs is: a line's sample is longer than a square sign (J179), and the words of every entry start in one place. */
const pictures = useIconPictures()
const signRoom = computed(() => (props.entries.some((entry) => entry.sign.type === 'line') ? '2rem' : '1.25rem'))
/** A shape's outline, small, as the card draws it. */
const outline = (sign: KeySign & { type: 'shape' }) => boxShape(sign.shape, 20, 16)

// The key folds into its name at every width, as any panel over the diagram (the critique of
// 2026-12-14). Below 1024 px (a phone, a tablet in portrait) it would cover a good part of the
// diagram: there it starts folded; wider it starts open. How it was left is kept in the browser
// and holds at every width from then on.
const narrow = useMedia('(max-width: 1023px)')
const KEY_STATE = 'drillgram.key'
function kept(): boolean | undefined {
  try {
    const state = window.localStorage.getItem(KEY_STATE)
    return state === 'open' ? true : state === 'folded' ? false : undefined
  } catch {
    return undefined
  }
}
// The key grows as its entries say what they mean: the canvas may then show the diagram again,
// clear of it (CanvasControls.vue).
const box = ref<HTMLElement>()
useResizeObserver(box, () => emit('resize'))
const chosen = ref(kept())
const unfolded = computed(() => chosen.value ?? !narrow.value)
function fold() {
  chosen.value = !unfolded.value
  try {
    window.localStorage.setItem(KEY_STATE, chosen.value ? 'open' : 'folded')
  } catch {
    // No storage (a private window): as long as the page.
  }
}
// On a phone the key unfolded covers a good part of the diagram: a touch of the diagram itself
// (a card, a line, the canvas between them) folds it again, as a menu closes, and it stays
// folded (J177). The key's own presses, and the bars over the canvas, leave it.
const phone = useMedia('(max-width: 639px)')
useEventListener(
  document,
  'pointerdown',
  (event: PointerEvent) => {
    if (!phone.value || !unfolded.value || !(event.target instanceof Element)) return
    if (event.target.closest('.vue-flow__renderer, .display-canvas [data-testid=canvas-pane]') && !box.value?.contains(event.target)) fold()
  },
  { capture: true, passive: true },
)

// The entry whose meaning is being typed, and what is typed.
const editing = ref<string>()
const draft = ref('')
const field = ref<HTMLInputElement[]>([])

async function start(entry: KeyEntry) {
  editing.value = entry.id
  draft.value = props.meanings[entry.id] ?? ''
  await nextTick()
  field.value[0]?.focus()
}

function save(entry: KeyEntry) {
  if (editing.value !== entry.id) return
  editing.value = undefined
  const said = draft.value.trim()
  if (said !== (props.meanings[entry.id] ?? '')) emit('mean', entry, said)
}

function cancel() {
  editing.value = undefined
}
</script>

<template>
  <!-- Bottom left: new cards start top left and grow to the right, so this corner stays free longest. -->
  <!-- Above the toolbar of a canvas under 1280 px wide: it takes the whole width on a phone, on a
       tablet it reaches under the key, which lists every colour, shape and line (J92), and so it
       does on a desktop beside a lesson's column (J168). The canvas's width, not the screen's. -->
  <!-- On a phone, unfolded, it stands over the zoom and the status above it (CanvasControls.vue,
       `--controls-room`), whose buttons are a finger's size there and take that row's width (J173):
       folded it has its place beside them. -->
  <CanvasPanel v-if="entries.length > 0 || (leftOff?.length ?? 0) > 0" data-canvas-key position="bottom-left" class="mb-6! flex flex-col items-start gap-2 @max-[80rem]:mb-20!" :class="{ 'max-sm:@max-[40rem]:mb-[calc(5rem+var(--controls-room,3.5rem)+0.375rem)]!': unfolded && entries.length > 0 }">
    <!-- Left off this view (J94): what the view leaves off, as the C4 book asks a diagram to say.
         A name pressed shows it again. -->
    <div
      v-if="props.leftOff && props.leftOff.length > 0"
      role="note"
      aria-label="Left off this view"
      class="bg-popover/90 text-muted-foreground max-w-56 rounded-xl border border-dashed px-3 py-2 text-xs shadow-sm backdrop-blur"
    >
      Left off this view:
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
    <!-- One region named Key, its name, the mark of a box with parts and its list: what a lesson's
         "Show me" lights (tutorials/anchors.ts), every row of it. A region, not a group: inside the
         canvas a group is a card or a frame, which the journeys count. -->
    <div
      v-if="entries.length > 0"
      ref="box"
      role="region"
      aria-label="Key"
      class="bg-popover/90 max-h-[60vh] max-w-56 overflow-y-auto rounded-xl border px-3 py-2 text-xs shadow-sm backdrop-blur"
      :class="{ 'max-sm:@max-[40rem]:max-h-[max(2.5rem,min(60vh,var(--key-room,60vh)))]': unfolded }"
    >
      <!-- The whole head of the key takes the press, its padding too: 32 px high where its word
           alone was 16 (WCAG 2.5.8; the audit of 2026-12-13, J158). It folds the key at every
           width (J169). -->
      <button
        type="button"
        class="text-muted-foreground -mx-3 -mt-2 flex w-[calc(100%+1.5rem)] items-center justify-between gap-2 px-3 py-2 font-medium tracking-wide uppercase"
        :class="unfolded ? 'mb-0' : '-mb-2'"
        :aria-expanded="unfolded"
        aria-label="Key"
        @click="fold"
      >
        Key
        <span class="flex items-center gap-2">
          <!-- The marker of hints (J87) beside the key's name: it is the editor's, not the
               diagram's, and takes no row of its own, so the key grows no higher over the cards
               for it. On a phone it is an entry of the list. -->
          <span v-if="hints && !narrow" data-testid="key-hint" class="flex items-center gap-1 normal-case tracking-normal font-normal" title="Hint: a rule of the notation is not kept">
            <span class="hint-key grid size-4 shrink-0 place-items-center rounded-full">
              <LightbulbIcon class="size-2.5" aria-hidden="true" />
            </span>
            Hint
          </span>
          <ChevronUpIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': unfolded }" aria-hidden="true" />
        </span>
      </button>
      <!-- The mark of a box with parts (ObjectNode.vue), a square in a square: the editor's too, so a line under the key's name. -->
      <p v-if="parts && unfolded" class="mb-1.5 grid grid-cols-[var(--key-sign)_minmax(0,1fr)] items-center gap-2" :style="{ '--key-sign': signRoom }" title="Has parts: open it to see what is inside">
        <span class="key-parts-sign relative grid h-5 w-5 shrink-0 place-items-center justify-self-center" aria-hidden="true">
          <SquareSquareIcon class="size-3.5" />
          <span class="key-parts-dot" />
        </span>
        <span data-testid="key-parts">Has parts</span>
      </p>
      <ul v-if="unfolded" aria-label="Key" class="flex flex-col gap-1.5" :style="{ '--key-sign': signRoom }">
        <li v-for="entry in entries" :key="entry.id" class="grid grid-cols-[minmax(var(--key-sign),max-content)_minmax(0,1fr)] items-start gap-2">
          <!-- The sign, drawn as the diagram draws the thing: a kind as the card's chip, its glyph on a tint of its colour.
               A square, but an instance count, which is as wide as it is ("x2..6", J84). -->
          <span
            data-testid="key-sign"
            class="grid h-5 min-w-5 shrink-0 place-items-center justify-self-center"
            :data-colour="entry.sign.type === 'line' ? entry.sign.colour : undefined"
            :data-shape="entry.sign.type === 'shape' ? entry.sign.shape : undefined"
            :class="{
              'w-5': entry.sign.type !== 'instances' && entry.sign.type !== 'line',
              'w-8': entry.sign.type === 'line',
              'kind-chip rounded-md': entry.sign.type === 'kind',
              'bg-external rounded-md border': entry.sign.type === 'external',
              'enclosing rounded-md border-2 border-dashed': entry.sign.type === 'enclosing',
              'card-group rounded-md border border-dashed': entry.sign.type === 'group',
              'card-group is-styled rounded-md border': entry.sign.type === 'groupStyle' || entry.sign.type === 'groupColour',
              'border-dashed':
                (entry.sign.type === 'groupStyle' && entry.sign.style.dashed) ||
                (entry.sign.type === 'groupColour' && (!entry.sign.style || entry.sign.style.dashed)),
              'is-tinted': entry.sign.type === 'groupStyle' && entry.sign.style.tinted,
              'rounded-md border': entry.sign.type === 'fill' || entry.sign.type === 'note',
              'bg-card rounded-md border opacity-25': entry.sign.type === 'untagged',
              'text-muted-foreground': (entry.sign.type !== 'line' || !entry.sign.open) && ['line', 'umlClass', 'umlAbstract', 'umlRelationship', 'umlFlow', 'umlGuard', 'umlInterrupting', 'umlStructure', 'sysml', 'shape', 'instances', 'perspective', 'lifeline', 'linked'].includes(entry.sign.type),
              'text-foreground': entry.sign.type === 'line' && entry.sign.open,
            }"
            :style="
              entry.sign.type === 'groupStyle'
                ? { '--group-colour': entry.sign.style.colour }
                : entry.sign.type === 'groupColour'
                  ? { '--group-colour': `var(--line-${entry.sign.colour})` }
                  : entry.sign.type === 'fill'
                    ? { backgroundColor: FILL_COLOUR_HEX[entry.sign.colour] }
                    : entry.sign.type === 'note'
                      ? { backgroundColor: FILL_COLOUR_HEX.yellow }
                      : entry.sign.type === 'line' && entry.sign.colour
                        ? { color: `var(--line-${entry.sign.colour})` }
                        : entry.sign.type === 'kind'
                          ? { '--kind': `var(--kind-${entry.sign.kind})` }
                          : undefined
            "
          >
            <component :is="KIND_ICON[entry.sign.kind]" v-if="entry.sign.type === 'kind'" class="size-3" aria-hidden="true" />
            <!-- A line's sample is long enough for its dashes to show whole (J179): a long dash and a
                 short one again, not one dash that reads as a plain line. -->
            <svg v-else-if="entry.sign.type === 'line'" class="h-2 w-8" viewBox="0 0 32 8" aria-hidden="true">
              <path d="M0 4h27" stroke="currentColor" stroke-width="1.5" :stroke-dasharray="entry.sign.lifted ? LIFTED_DASHES : entry.sign.line ? LINE_DASHES[entry.sign.line] : undefined" />
              <path v-if="entry.sign.open" d="M26 1l6 3-6 3" fill="none" stroke="currentColor" stroke-width="1.2" />
              <path v-else d="M26 1l6 3-6 3z" fill="currentColor" />
            </svg>
            <svg v-else-if="entry.sign.type === 'umlClass'" class="h-4 w-5" viewBox="0 0 20 16" aria-hidden="true">
              <rect x="1" y="1" width="18" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.2" />
              <path d="M1 6h18M1 10.5h18" stroke="currentColor" stroke-width="1" />
            </svg>
            <span v-else-if="entry.sign.type === 'umlAbstract'" class="font-semibold italic">A</span>
            <svg v-else-if="entry.sign.type === 'umlRelationship'" class="h-2.5 w-5" viewBox="0 0 20 10" aria-hidden="true">
              <path
                :d="`M${UML_LOOK[entry.sign.kind].start ? 9 : 0} 5H${UML_LOOK[entry.sign.kind].end === 'triangle' || UML_LOOK[entry.sign.kind].end === 'filled-triangle' ? 13 : 19}`"
                stroke="currentColor"
                stroke-width="1.3"
                :stroke-dasharray="UML_LOOK[entry.sign.kind].dashed ? '3 2' : undefined"
              />
              <path
                v-if="UML_LOOK[entry.sign.kind].start"
                d="M1 5l4-3 4 3-4 3z"
                stroke="currentColor"
                stroke-width="1"
                :fill="UML_LOOK[entry.sign.kind].start === 'filled-diamond' ? 'currentColor' : 'none'"
              />
              <path v-if="UML_LOOK[entry.sign.kind].end === 'triangle'" d="M19 5l-6-4v8z" stroke="currentColor" stroke-width="1" fill="none" />
              <path v-if="UML_LOOK[entry.sign.kind].end === 'filled-triangle'" d="M19 5l-6-4v8z" stroke="currentColor" stroke-width="1" fill="currentColor" />
              <path v-if="UML_LOOK[entry.sign.kind].end === 'arrow'" d="M14 1.5l5 3.5-5 3.5" stroke="currentColor" stroke-width="1.2" fill="none" />
            </svg>
            <!-- SysML v2 (J140): a definition's square corners, a usage's rounded ones, a relationship's ends. -->
            <svg v-else-if="entry.sign.type === 'sysml'" class="h-3.5 w-5" viewBox="0 0 20 14" aria-hidden="true">
              <path
                v-for="part in sysmlKeyParts(entry.sign.look)"
                :key="part.d"
                :d="part.d"
                stroke="currentColor"
                stroke-width="1.2"
                :stroke-dasharray="part.dashed ? '3 2' : undefined"
                :fill="part.fill === 'line' ? 'currentColor' : 'none'"
              />
            </svg>
            <!-- A UML activity (J106): a node as the canvas draws it, a flow, a guard, a lightning. -->
            <svg v-else-if="entry.sign.type === 'umlActivityNode'" class="h-3.5 w-5" viewBox="0 0 20 14" aria-hidden="true">
              <path
                v-for="part in activityKeyParts(entry.sign.node)"
                :key="part.d"
                :d="part.d"
                stroke="currentColor"
                stroke-width="1.2"
                :fill="part.fill === 'line' ? 'currentColor' : 'none'"
              />
            </svg>
            <!-- An interaction overview (J116): a node's frame with its pentagon. -->
            <svg v-else-if="entry.sign.type === 'umlInteractionNode'" class="h-3.5 w-5" viewBox="0 0 20 14" aria-hidden="true">
              <path v-for="d in interactionNodeKeyParts(entry.sign.node)" :key="d" :d="d" stroke="currentColor" stroke-width="1.2" fill="none" />
            </svg>
            <svg v-else-if="entry.sign.type === 'umlFlow' || entry.sign.type === 'umlInterrupting'" class="h-2.5 w-5" viewBox="0 0 20 10" aria-hidden="true">
              <path d="M0 5H19" stroke="currentColor" stroke-width="1.3" :stroke-dasharray="entry.sign.type === 'umlFlow' && entry.sign.kind === 'ObjectFlow' ? '3 2' : undefined" />
              <path d="M14 1.5l5 3.5-5 3.5" stroke="currentColor" stroke-width="1.2" fill="none" />
              <path v-if="entry.sign.type === 'umlInterrupting'" d="M3 5l3-4 3 8 3-4" stroke="currentColor" stroke-width="1.2" fill="none" />
            </svg>
            <span v-else-if="entry.sign.type === 'umlGuard'" class="font-mono text-[10px]">[ ]</span>
            <!-- A component diagram or a composite structure (J109): a sign as the canvas draws it. -->
            <svg v-else-if="entry.sign.type === 'umlStructure'" class="h-3.5 w-5" viewBox="0 0 20 14" aria-hidden="true">
              <path
                v-for="part in structureKeyParts(entry.sign.sign)"
                :key="part.d"
                :d="part.d"
                stroke="currentColor"
                stroke-width="1.2"
                :fill="part.fill === 'line' ? 'currentColor' : part.fill === 'canvas' ? 'var(--canvas)' : 'none'"
              />
            </svg>
            <svg v-else-if="entry.sign.type === 'shape'" class="h-4 w-5" viewBox="-1 -1 22 18" aria-hidden="true">
              <path
                v-if="outline(entry.sign).look !== 'none'"
                :d="outline(entry.sign).outline"
                :fill="outline(entry.sign).look === 'solid' ? 'currentColor' : 'none'"
                :stroke="outline(entry.sign).look === 'ground' ? 'none' : 'currentColor'"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
              <path v-for="(line, i) in outline(entry.sign).lines" :key="i" :d="line" fill="none" stroke="currentColor" stroke-width="1.2" />
              <path v-for="(dot, i) in outline(entry.sign).filled ?? []" :key="`dot-${i}`" :d="dot" fill="currentColor" stroke="none" />
            </svg>
            <img v-else-if="entry.sign.type === 'icon' && pictures.url(entry.sign.name)" :src="pictures.url(entry.sign.name)" :alt="entry.sign.title" class="size-4.5 object-contain" />
            <span v-else-if="entry.sign.type === 'icon'" role="img" :aria-label="entry.sign.title" class="card-icon-placeholder size-4.5" />
            <span v-else-if="entry.sign.type === 'instances'" class="font-mono text-[10px] font-semibold">x{{ entry.sign.count }}</span>
            <!-- A perspective (J12): its name, each tag's badge, and the cards that fade for having none. -->
            <span v-else-if="entry.sign.type === 'linked'" class="text-[10px] italic">from</span>
            <!-- The badge of decisions (J101) on a card: architecture decisions about its box. -->
            <span v-else-if="entry.sign.type === 'decisions'" class="decision-key flex h-4 items-center gap-0.5 rounded-full px-1 text-[10px] font-medium">
              <ScrollTextIcon class="size-2.5" aria-hidden="true" />2
            </span>
            <TagsIcon v-else-if="entry.sign.type === 'perspective'" class="size-3.5" aria-hidden="true" />
            <svg v-else-if="entry.sign.type === 'lifeline'" class="h-4 w-5" viewBox="0 0 20 16" aria-hidden="true">
              <path d="M10 0v16" stroke="currentColor" stroke-width="1.5" :stroke-dasharray="LIFELINE_DASHES" />
            </svg>
            <!-- A sequence diagram (J107): an open arrow, dashed for a create; a cross ends a lifeline. -->
            <svg v-else-if="entry.sign.type === 'message'" class="h-2.5 w-5 text-muted-foreground" viewBox="0 0 20 10" aria-hidden="true">
              <template v-if="entry.sign.kind === 'destroy'">
                <path d="M0 5h12" stroke="currentColor" stroke-width="1.3" />
                <path d="M13 1l6 8M19 1l-6 8" stroke="currentColor" stroke-width="1.5" />
              </template>
              <template v-else>
                <path d="M0 5h18" stroke="currentColor" stroke-width="1.3" :stroke-dasharray="entry.sign.kind === 'create' ? '3 2' : undefined" />
                <path d="M14 1.5l5 3.5-5 3.5" stroke="currentColor" stroke-width="1.2" fill="none" />
              </template>
            </svg>
            <svg v-else-if="entry.sign.type === 'activation'" class="h-4 w-5 text-muted-foreground" viewBox="0 0 20 16" aria-hidden="true">
              <rect x="7" y="1" width="6" height="14" fill="var(--card)" stroke="currentColor" stroke-width="1.2" />
            </svg>
            <!-- SysML v2's event occurrence (SysML 7/10): a dot on a lifeline. -->
            <svg v-else-if="entry.sign.type === 'event'" class="h-4 w-5 text-foreground" viewBox="0 0 20 16" aria-hidden="true">
              <path d="M10 1v14" class="text-muted-foreground" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 2" />
              <circle cx="10" cy="8" r="3.5" fill="currentColor" />
            </svg>
            <svg v-else-if="entry.sign.type === 'fragment'" class="h-4 w-5 text-muted-foreground" viewBox="0 0 20 16" aria-hidden="true">
              <rect x="1" y="1" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.2" />
              <path d="M1 6h6l2-2V1" fill="none" stroke="currentColor" stroke-width="1" />
            </svg>
            <!-- A timing diagram (J115): a state line's step, a value's crossing, a constraint's bar. -->
            <svg v-else-if="entry.sign.type === 'timing'" class="h-4 w-5" :class="entry.sign.sign === 'constraint' ? 'text-muted-foreground' : 'text-foreground'" viewBox="0 0 20 16" aria-hidden="true">
              <path v-if="entry.sign.sign === 'state'" d="M0 13H9V3H20" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path v-else-if="entry.sign.sign === 'value'" d="M0 8L5 2H15L20 8L15 14H5Z" fill="var(--card)" stroke="currentColor" stroke-width="1.2" />
              <path v-else d="M1 8H19M1 4V12M19 4V12" stroke="currentColor" stroke-width="1.2" />
            </svg>
            <span
              v-else-if="entry.sign.type === 'badge'"
              class="perspective-badge h-2.5 w-5 rounded-full"
              :style="{ '--badge-colour': `var(--line-${entry.sign.colour})` }"
            />
          </span>
          <div class="min-w-0 flex-1 pt-0.5">
            <!-- A press says what the entry means. Locked and in the viewer the words are no button. -->
            <button
              v-if="editable && editing !== entry.id"
              type="button"
              data-testid="key-words"
              :aria-label="`What ${entry.words} means`"
              class="group/key hover:decoration-muted-foreground cursor-text text-left underline-offset-2 hover:underline hover:decoration-dotted"
              :title="meanings[entry.id] ? `What ${entry.words} means: press to change it` : builtIn(entry) ? `${builtIn(entry)}. Press to say it in your words` : `Say what ${entry.words} means`"
              @click="start(entry)"
            >{{ entry.words }}<!-- That it can be changed shows on hover and focus; always where nothing hovers (a touch screen). --><PencilIcon
                data-testid="key-pencil"
                class="text-muted-foreground ml-1 inline size-3 align-[-1px] opacity-0 group-hover/key:opacity-100 group-focus-visible/key:opacity-100 [@media(hover:none)]:opacity-100"
                aria-hidden="true"
            /></button>
            <span v-else data-testid="key-words">{{ entry.words }}</span>
            <input
              v-if="editing === entry.id"
              ref="field"
              v-model="draft"
              type="text"
              maxlength="300"
              :aria-label="`Meaning of ${entry.words}`"
              :placeholder="builtIn(entry) ?? 'What it means'"
              class="nodrag nopan border-input bg-background mt-1 w-full rounded-md border px-1.5 py-0.5 text-xs outline-none focus-visible:ring-1"
              @keydown.enter.prevent="save(entry)"
              @keydown.escape.prevent.stop="cancel"
              @blur="save(entry)"
            />
            <p v-else-if="meanings[entry.id]" data-testid="key-meaning" class="text-muted-foreground break-words">{{ meanings[entry.id] }}</p>
          </div>
        </li>
        <!-- On a phone the key is folded under its name: the hint's entry is in the list there. -->
        <li v-if="hints && narrow" class="grid grid-cols-[var(--key-sign)_minmax(0,1fr)] items-center gap-2">
          <span class="hint-key grid size-4 shrink-0 place-items-center justify-self-center rounded-full">
            <LightbulbIcon class="size-2.5" aria-hidden="true" />
          </span>
          Hint
        </li>
      </ul>
    </div>
  </CanvasPanel>
</template>
