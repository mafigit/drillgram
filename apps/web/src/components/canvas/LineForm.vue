<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { useElementSize } from '@vueuse/core'
import { BracesIcon, ChevronDownIcon, PlusIcon, Trash2Icon, XIcon } from '@lucide/vue'
import { LINE_COLOURS, LINE_STYLES } from '@drillgram/model'
import type { Point } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { floatingPanels, placeLineForm } from './formPlace'
import type { Box } from './geometry'
import { LINE_DASHES } from './lineStyles'
import { rectOf, useCanvasSurface, viewOf } from './surface'
import { SYSML_RELATIONSHIP_KINDS, SYSML_RELATIONSHIP_LABEL } from './sysmlForm'
import { SYSML_LINE_FIELD, newFlowRow, sysmlLineCarries, sysmlLineFieldsOf } from './sysmlLineForm'
import { CARD_SELECTOR } from './things'
import { CANVAS_ACTIONS } from './types'
import type { ObjectNode } from './types'
import { NAVIGABILITY, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, hasEnds, isFlowKind } from './umlForm'

// The form of a line, for as long as its label is being typed (J2, J37): its label and technology,
// and under "Style" its colour, its line, and what it is in UML and SysML. It is given the line's
// route and where its label goes, in px of the diagram, and stands in a layer of the canvas that
// moves and zooms with the diagram, whichever canvas that is (surface.ts).
const props = defineProps<{
  id: string
  /** The cards at its ends. */
  source: string
  target: string
  route: readonly Point[]
  /** Where its label goes. */
  label: Point
}>()

const actions = inject(CANVAS_ACTIONS)!
const surface = useCanvasSurface()
const ends = computed(() =>
  [props.source, props.target].flatMap((id) => {
    const card = surface.getNode(id)
    return card ? [{ ...card, data: card.data as ObjectNode['data'] | undefined }] : []
  }),
)

// "Style" in the form: the colour, the line, what it is in UML and a constraint wait under it, so
// that the form asks for the label and its technology first. Opened, it stays open for the tab
// (`sessionStorage`); a line with a style of its own opens it by itself, and so does any line on a
// view in a UML notation, where what kind of relationship it is comes first (#57: a learner looked
// for Realization and found "Style" shut). That is not remembered: a C4 view's form starts shut.
const STYLE_KEY = 'drillgram.lineForm.style'
const styleOpen = ref(false)
function styleRemembered(): boolean {
  try {
    return window.sessionStorage.getItem(STYLE_KEY) === 'open'
  } catch {
    return false
  }
}
// UML only where it is in use (J117): on a view in a UML notation, for a line that is UML
// already or one between boxes that are. Shown once, it stays while the form is open, "Not UML"
// picked too.
const umlLatched = ref(false)
const umlEnd = computed(() => ends.value.some(({ data }) => data?.uml !== undefined))
const umlShown = computed(() => actions.umlView.value || umlLatched.value || umlEnd.value)
// SysML only where it is in use (J140), as UML: on a view in its notation, for a line that is
// SysML already or one between boxes that are.
const sysmlLatched = ref(false)
const sysmlEnd = computed(() => ends.value.some(({ data }) => data?.sysml !== undefined))
const sysmlShown = computed(() => actions.sysmlView.value || sysmlLatched.value || sysmlEnd.value)
/** A SysML line and nothing else (J176): named, as SysML names a connection, with no technology; one that has a technology keeps its field. */
const sysmlLine = computed(() => sysmlShown.value && actions.labelKind.value === '' && !actions.newTechnology.value)
// It is there for as long as one line is being labelled, and starts as that line is.
const styled = actions.labelColour.value !== undefined || actions.labelLine.value !== undefined || actions.labelKind.value !== ''
styleOpen.value = styled || actions.labelSysmlKind.value !== '' || actions.umlView.value || actions.sysmlView.value || styleRemembered()
umlLatched.value = actions.labelKind.value !== ''
sysmlLatched.value = actions.labelSysmlKind.value !== ''
function toggleStyle() {
  styleOpen.value = !styleOpen.value
  try {
    window.sessionStorage.setItem(STYLE_KEY, styleOpen.value ? 'open' : 'closed')
  } catch {
    // Storage refused (a private window): the next form starts closed.
  }
}

// The form for the label is drawn on the canvas, beside the line's middle. Where the diagram is shown small
// (a big one on a phone) it keeps its own size, and it stays on the screen: what is typed is as
// big as on any form, and the form is never half outside, nor under a panel over the canvas.
const form = ref<HTMLElement>()
const formSize = useElementSize(form, undefined, { box: 'border-box' })
/**
 * What the form keeps clear of, in px of the canvas, read when it is placed: what floats over the
 * canvas (its panels: the title, the minimap, the key, the zoom buttons; and the toolbar under
 * it), and the cards and a selected card's toolbar, which lie over the form and take its presses.
 */
function inTheWay(): { panels: Box[]; cards: Box[] } {
  const canvas = surface.root.value
  if (!canvas) return { panels: [], cards: [] }
  const origin = canvas.getBoundingClientRect()
  const boxes = (elements: Element[]) =>
    elements
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .map((box) => ({ x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height }))
  // A selected card's toolbar lies over the form as the card does.
  const cardBars = [...canvas.ownerDocument.querySelectorAll('[role="toolbar"][aria-label="Selected card"]')]
  return { panels: floatingPanels(canvas, origin), cards: boxes([...canvas.querySelectorAll(CARD_SELECTOR), ...cardBars]) }
}
const camera = viewOf(surface)
const formStyle = computed(() => {
  const { at, scale } = placeLineForm({
    label: props.label,
    route: props.route,
    form: { width: formSize.width.value, height: formSize.height.value },
    ends: ends.value.map(rectOf),
    camera: camera.value,
    room: surface.dimensions.value,
    ...inTheWay(),
  })
  return {
    transform: `translate(${at.x}px, ${at.y}px) scale(${scale}) translate(-50%, -50%)`,
    transformOrigin: '0 0',
  }
})
</script>

<template>
  <form
    ref="form"
    data-line-form
    class="nodrag nopan bg-popover pointer-events-auto absolute flex flex-col max-sm:max-w-[22rem] gap-1.5 rounded-lg border p-1 shadow-md"
    :style="formStyle"
    @submit.prevent="actions.commitLabel()"
    @keydown.esc="actions.cancelLabel()"
  >
    <!-- On a narrow screen the technology goes to a line of its own. Each field says its name over it (J127). -->
    <div class="flex flex-wrap items-end gap-1">
    <!-- A transition of a state machine (J105) says its trigger, guard and effect, each in a
         field of its own: its line says them as UML writes them. -->
    <!-- A SysML succession (SysML 6/10) says its guard alone, in the field of a transition's guard. -->
    <template v-if="actions.labelKind.value === '' && actions.labelSysmlKind.value === 'Succession'">
      <label class="flex w-40 grow flex-col gap-0.5">
        <span class="field-label px-1">Guard</span>
        <Input v-model="actions.newEnds.value.guard" v-focus.select aria-label="Guard" placeholder="[Guard]" title="What must hold for it to be taken" class="h-8" />
      </label>
    </template>
    <!-- So does a SysML transition (SysML 6/10) its trigger, guard and effect. -->
    <template v-else-if="actions.labelKind.value === 'Transition' || (actions.labelKind.value === '' && actions.labelSysmlKind.value === 'Transition')">
      <label class="flex w-28 grow flex-col gap-0.5">
        <span class="field-label px-1">Trigger</span>
        <Input v-model="actions.newEnds.value.trigger" v-focus.select aria-label="Trigger" placeholder="e.g. tick" title="The event that fires it" class="h-8" />
      </label>
      <label class="flex w-28 grow flex-col gap-0.5">
        <span class="field-label px-1">Guard</span>
        <Input v-model="actions.newEnds.value.guard" aria-label="Guard" placeholder="[Guard]" title="What must hold for it to fire" class="h-8" />
      </label>
      <label class="flex w-28 grow flex-col gap-0.5">
        <span class="field-label px-1">Effect</span>
        <Input v-model="actions.newEnds.value.effect" aria-label="Effect" placeholder="/ Effect" title="What it does when it fires" class="h-8" />
      </label>
    </template>
    <!-- A SysML line is named, as SysML names a connection; it has no technology (J176): C4's
         "What for?" and "How?" asked what SysML does not say. -->
    <template v-else-if="sysmlLine">
    <label class="flex w-56 grow flex-col gap-0.5">
      <span class="field-label px-1">Name</span>
      <Input v-model="actions.newLabel.value" v-focus.select aria-label="Relationship label" placeholder="e.g. fuelLine" class="h-8" />
    </label>
    </template>
    <template v-else>
    <label class="flex w-56 grow flex-col gap-0.5">
      <span class="field-label px-1">Label</span>
      <Input v-model="actions.newLabel.value" v-focus.select aria-label="Relationship label" placeholder="What for? e.g. Sends orders to" class="h-8" />
    </label>
    <label class="flex w-32 grow flex-col gap-0.5">
      <span class="field-label px-1">Technology</span>
      <Input v-model="actions.newTechnology.value" aria-label="Relationship technology" placeholder="How? e.g. HTTPS" class="h-8" />
    </label>
    </template>
    </div>
    <!-- "Style" and Delete in a row of their own, Delete at its far end: beside the technology a
         press meant for the field could take the line away (J176). -->
    <div class="flex items-center justify-between gap-1">
    <Button
      type="button"
      variant="ghost"
      size="sm"
      class="text-muted-foreground"
      :aria-expanded="styleOpen"
      :aria-controls="`${id}-style`"
      @click="toggleStyle()"
    >
      Style
      <ChevronDownIcon data-icon="inline-end" class="transition-transform" :class="{ 'rotate-180': styleOpen }" aria-hidden="true" />
    </Button>
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      class="text-muted-foreground hover:text-destructive"
      aria-label="Delete relationship"
      title="Delete this relationship"
      @click="actions.removeLabelled()"
    >
      <Trash2Icon aria-hidden="true" />
    </Button>
    </div>
    <div v-if="styleOpen" :id="`${id}-style`" class="flex flex-col gap-1.5">
    <!-- The colour of the line: a press colours it at once, the form stays open. -->
    <div role="radiogroup" aria-label="Colour" class="flex items-center gap-1.5 px-1 pb-0.5">
      <button
        v-for="colour in [undefined, ...LINE_COLOURS]"
        :key="colour ?? 'none'"
        type="button"
        role="radio"
        :aria-checked="actions.labelColour.value === colour"
        :aria-label="colour ? colour[0]!.toUpperCase() + colour.slice(1) : 'No colour'"
        :title="colour ? colour[0]!.toUpperCase() + colour.slice(1) : 'No colour'"
        class="line-swatch"
        :class="{ 'is-none': !colour }"
        :style="colour ? { background: `var(--line-${colour})` } : undefined"
        @click="actions.setColour(colour)"
      />
    </div>
    <!-- What it is in UML (J89): picked, it is drawn so at once; an association has a
         multiplicity and a role at each end, saved with the label. Only where UML is in use (J117). -->
    <div v-if="umlShown" class="flex flex-wrap items-center gap-1 px-1">
      <select
        :value="actions.labelKind.value"
        aria-label="UML relationship"
        class="form-select h-7 w-auto py-0 text-xs"
        @change="actions.setKind(($event.target as HTMLSelectElement).value as never)"
      >
        <option value="">UML kind: none</option>
        <option v-for="kind in RELATIONSHIP_KINDS" :key="kind" :value="kind">{{ RELATIONSHIP_LABEL[kind] }}</option>
      </select>
      <!-- An OCL constraint on the line (#42): a note beside it, tied to it by a dashed line. Next to
           the kind, at the start of its row: at the end of a wide form it would leave a tablet's screen. -->
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        class="text-muted-foreground"
        aria-label="Add constraint"
        title="Add an OCL constraint on this relationship"
        @click="actions.constrainLabelled()"
      >
        <BracesIcon aria-hidden="true" />
      </Button>
      <!-- An association, and a communication path and a link (J110), which have ends as it has. -->
      <template v-if="hasEnds(actions.labelKind.value)">
        <Input v-model="actions.newEnds.value.sourceMultiplicity" aria-label="Source multiplicity" placeholder="1" title="Multiplicity at the source" class="h-7 w-14 px-1.5 text-xs" />
        <Input v-model="actions.newEnds.value.sourceRole" aria-label="Source role" placeholder="role" title="Role at the source" class="h-7 w-16 px-1.5 text-xs" />
        <!-- Navigable (an open arrow), not (a cross) or unsaid, per end (issue #41): saved with the label. -->
        <select v-model="actions.newEnds.value.sourceNavigable" aria-label="Source navigability" title="Can the target reach the source?" class="form-select h-7 w-auto py-0 text-xs">
          <option v-for="choice in NAVIGABILITY" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
        </select>
        <span class="text-muted-foreground text-xs" aria-hidden="true">→</span>
        <Input v-model="actions.newEnds.value.targetMultiplicity" aria-label="Target multiplicity" placeholder="*" title="Multiplicity at the target" class="h-7 w-14 px-1.5 text-xs" />
        <Input v-model="actions.newEnds.value.targetRole" aria-label="Target role" placeholder="role" title="Role at the target" class="h-7 w-16 px-1.5 text-xs" />
        <select v-model="actions.newEnds.value.targetNavigable" aria-label="Target navigability" title="Can the source reach the target?" class="form-select h-7 w-auto py-0 text-xs">
          <option v-for="choice in NAVIGABILITY" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
        </select>
      </template>
      <!-- The association a link is an instance of (J110), by its name: saved with the label, shown on the line. -->
      <Input
        v-if="actions.labelKind.value === 'Link'"
        v-model="actions.newEnds.value.association"
        aria-label="Association"
        placeholder="Association"
        title="The association it is an instance of, e.g. places"
        class="h-7 w-32 px-1.5 text-xs"
      />
      <!-- Where an extend extends its use case (UML 3/15): saved with the label, shown after «extend». -->
      <Input
        v-if="actions.labelKind.value === 'Extend'"
        v-model="actions.newEnds.value.extensionPoint"
        aria-label="Extension point"
        placeholder="Extension point"
        title="Where it extends the use case, e.g. Discount"
        class="h-7 w-32 px-1.5 text-xs"
      />
      <!-- A flow of an activity (J106): its guard, drawn in brackets where it leaves, and
           whether it interrupts the region it leaves; saved with the label. -->
      <template v-if="isFlowKind(actions.labelKind.value)">
        <Input v-model="actions.newEnds.value.guard" aria-label="Guard" placeholder="[guard]" title="The guard: when the flow is taken" class="h-7 w-24 px-1.5 text-xs" />
        <label class="text-muted-foreground flex items-center gap-1 text-xs" title="It stops what runs in the region it leaves">
          <input v-model="actions.newEnds.value.interrupting" type="checkbox" class="accent-primary size-3.5" />
          Interrupting
        </label>
      </template>
    </div>
    <!-- What it is in SysML v2 (J140): picked, it is drawn so at once. Only where SysML is in use. -->
    <!-- Each field says its name over it (J176). -->
    <div v-if="sysmlShown" class="flex flex-wrap items-end gap-1 px-1">
      <label class="flex flex-col gap-0.5">
        <span class="field-label px-1">SysML kind</span>
        <select
          :value="actions.labelSysmlKind.value"
          aria-label="SysML relationship"
          class="form-select h-7 w-auto min-w-36 py-0 text-xs"
          @change="actions.setSysmlKind(($event.target as HTMLSelectElement).value as never)"
        >
          <option value="">None</option>
          <option v-for="kind in SYSML_RELATIONSHIP_KINDS" :key="kind" :value="kind">{{ SYSML_RELATIONSHIP_LABEL[kind] }}</option>
        </select>
      </label>
      <!-- A line of the interconnection view (SysML 4/10, J143): its item, type and the chains of its ends, as SysML writes them; saved with the label. -->
      <label v-for="field in sysmlLineFieldsOf(actions.labelSysmlKind.value)" :key="field" class="flex flex-col gap-0.5">
        <span class="field-label px-1">{{ SYSML_LINE_FIELD[field].label }}</span>
        <Input
          v-model="actions.newSysmlLine.value[field]"
          :aria-label="SYSML_LINE_FIELD[field].label"
          :placeholder="SYSML_LINE_FIELD[field].placeholder"
          :title="SYSML_LINE_FIELD[field].title"
          class="h-7 w-36 px-1.5 text-xs"
        />
      </label>
    </div>
    <!-- The flows and messages a connection or an interface carries (SysML 4/10, J143), a row each,
         as SysML declares them in its body; saved with the label. A row added takes the cursor in its item. -->
    <div v-if="sysmlShown && sysmlLineCarries(actions.labelSysmlKind.value)" role="group" aria-label="Flows it carries" class="flex flex-col gap-1 px-1">
      <div v-for="(flow, index) in actions.newSysmlLine.value.flows" :key="index" class="flex flex-wrap items-center gap-1">
        <select v-model="flow.kind" :aria-label="`Flow ${index + 1} kind`" title="A flow of items, or a message" class="form-select h-7 w-auto py-0 text-xs">
          <option value="flow">Flow</option>
          <option value="message">Message</option>
        </select>
        <Input v-model="flow.name" :aria-label="`Flow ${index + 1} name`" placeholder="name" title="Its name, if it has one" class="h-7 w-20 px-1.5 text-xs" />
        <Input v-model="flow.type" :aria-label="`Flow ${index + 1} type`" placeholder="FlowDef" title="What it is typed by: a flow definition" class="h-7 w-20 px-1.5 text-xs" />
        <Input v-model="flow.item" v-focus="flow.from === undefined" :aria-label="`Flow ${index + 1} item`" placeholder="Item" title="What it carries, as SysML writes it after &quot;of&quot;: Fuel" class="h-7 w-20 px-1.5 text-xs" />
        <select
          :value="flow.reversed ? 'back' : 'forward'"
          :aria-label="`Flow ${index + 1} runs`"
          title="The way it runs along the line"
          class="form-select h-7 w-auto py-0 text-xs"
          @change="flow.reversed = ($event.target as HTMLSelectElement).value === 'back'"
        >
          <option value="forward">source → target</option>
          <option value="back">target → source</option>
        </select>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          :aria-label="`Remove flow ${index + 1}`"
          title="Take this flow off the line"
          @click="actions.newSysmlLine.value.flows.splice(index, 1)"
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <Button type="button" variant="ghost" size="sm" class="text-muted-foreground self-start" title="Add a flow or a message this line carries" @click="actions.newSysmlLine.value.flows.push(newFlowRow())">
        <PlusIcon data-icon="inline-start" aria-hidden="true" />
        Add flow
      </Button>
    </div>
    <!-- The style of the line (J85): solid, dashed or dotted; a press draws it so at once. -->
    <div role="radiogroup" aria-label="Line" class="flex items-center gap-1 px-1 pb-0.5">
      <button
        v-for="style in [undefined, ...LINE_STYLES]"
        :key="style ?? 'solid'"
        type="button"
        role="radio"
        :aria-checked="actions.labelLine.value === style"
        :aria-label="style ? style[0]!.toUpperCase() + style.slice(1) : 'Solid'"
        :title="style ? style[0]!.toUpperCase() + style.slice(1) : 'Solid'"
        class="line-style hover:bg-accent grid h-6 w-8 place-items-center rounded-md"
        :class="{ 'bg-accent ring-ring ring-1': actions.labelLine.value === style }"
        @click="actions.setLine(style)"
      >
        <svg class="h-2 w-6" viewBox="0 0 24 4" aria-hidden="true">
          <path d="M1 2h22" stroke="currentColor" stroke-width="2" :stroke-dasharray="style ? LINE_DASHES[style] : undefined" />
        </svg>
      </button>
    </div>
    </div>
    <button type="submit" class="sr-only">Save</button>
  </form>
</template>
