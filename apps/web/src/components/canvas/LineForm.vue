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
import { newFlowRow } from './sysmlLineForm'
import type { SysmlFlowRow, SysmlLineField } from './sysmlLineForm'
import { CARD_SELECTOR } from './things'
import { CANVAS_ACTIONS } from './types'
import type { ObjectNode } from './types'
import FormOptions from '../FormOptions.vue'
import { lineAdds } from '@/session/boxMenus'
import { lineFormMenu } from '@/session/lineFormMenu'
import type { FormField } from '@/session/boxFormMenu'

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
// What it asks, and in what words (`lineFormMenu`).
const menu = computed(() =>
  lineFormMenu({
    kind: actions.labelKind.value,
    sysmlKind: actions.labelSysmlKind.value,
    technology: actions.newTechnology.value,
    umlShown: umlShown.value,
    sysmlShown: sysmlShown.value,
    modelled: actions.umlView.value || actions.sysmlView.value,
    styled: actions.labelColour.value !== undefined || actions.labelLine.value !== undefined,
  }),
)
/** What it offers to put on the line. */
const adds = computed(() => lineAdds(props.id, { umlShown: umlShown.value, locked: actions.locked.value }))
const at = computed<Partial<Record<string, FormField>>>(() => Object.fromEntries(menu.value.fields.map((field) => [field.id, field])))
/** The two ends of an association in the form, and where it holds what each says. */
const ENDS = [
  ['source', { multiplicity: 'sourceMultiplicity', role: 'sourceRole', navigable: 'sourceNavigable' }],
  ['target', { multiplicity: 'targetMultiplicity', role: 'targetRole', navigable: 'targetNavigable' }],
] as const
/** A transition, a SysML one and a succession say their parts instead of a label (J105, SysML 6/10). */
const parts = computed(() => menu.value.fields.filter(({ id, under }) => !under && (id === 'trigger' || id === 'guard' || id === 'effect')) as (FormField & { id: 'trigger' | 'guard' | 'effect' })[])
/** What an extend and a link say besides, saved with the label. */
const OWN = [['uml.association', 'association'], ['uml.extensionPoint', 'extensionPoint']] as const
/** A SysML line's item, type and chains (J143), by the part each says. */
const sysmlParts = computed(() => menu.value.fields.filter(({ id, as }) => id.startsWith('sysml.') && as === 'text').map((field) => ({ field, part: field.id.slice('sysml.'.length) as SysmlLineField })))
type FlowPart = Exclude<keyof SysmlFlowRow, 'from'>
const said = ({ label, hint, title }: FormField) => ({ 'aria-label': label, title, ...(hint !== undefined && { placeholder: hint }) })
// It is there for as long as one line is being labelled, and starts as that line is.
styleOpen.value = menu.value.open.includes('Style') || styleRemembered()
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
    class="bg-popover pointer-events-auto absolute flex flex-col max-sm:max-w-[22rem] gap-1.5 rounded-lg border p-1 shadow-md"
    :style="formStyle"
    @submit.prevent="actions.commitLabel()"
    @keydown.esc="actions.cancelLabel()"
  >
    <!-- On a narrow screen the technology goes to a line of its own. Each field says its name over it (J127). -->
    <div class="flex flex-wrap items-end gap-1">
    <!-- A transition of a state machine (J105) says its trigger, guard and effect, each in a
         field of its own: its line says them as UML writes them. So does a SysML transition, and a
         SysML succession its guard alone (SysML 6/10). -->
    <template v-if="parts.length > 0">
      <label v-for="(field, index) in parts" :key="`${parts.length} ${field.id}`" class="flex grow flex-col gap-0.5" :class="parts.length === 1 ? 'w-40' : 'w-28'">
        <span class="field-label px-1">{{ field.label }}</span>
        <Input v-model="actions.newEnds.value[field.id]" v-focus.select="index === 0" v-bind="said(field)" class="h-8" />
      </label>
    </template>
    <!-- A SysML line is named, as SysML names a connection; it has no technology (J176): C4's
         "What for?" and "How?" asked what SysML does not say. -->
    <template v-else>
    <label v-if="at['label']" class="flex w-56 grow flex-col gap-0.5">
      <span class="field-label px-1">{{ at['label'].label }}</span>
      <Input v-model="actions.newLabel.value" v-focus.select aria-label="Relationship label" :placeholder="at['label'].hint" class="h-8" />
    </label>
    <label v-if="at['technology']" class="flex w-32 grow flex-col gap-0.5">
      <span class="field-label px-1">{{ at['technology'].label }}</span>
      <Input v-model="actions.newTechnology.value" aria-label="Relationship technology" :placeholder="at['technology'].hint" class="h-8" />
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
    <div v-if="at['uml.kind']" class="flex flex-wrap items-center gap-1 px-1">
      <select
        :value="actions.labelKind.value"
        :aria-label="at['uml.kind'].label"
        class="form-select h-7 w-auto py-0 text-xs"
        @change="actions.setKind(($event.target as HTMLSelectElement).value as never)"
      >
        <FormOptions :choices="at['uml.kind'].choices" />
      </select>
      <!-- An OCL constraint on the line (#42): a note beside it, tied to it by a dashed line. Next to
           the kind, at the start of its row: at the end of a wide form it would leave a tablet's screen. -->
      <Button
        v-for="add in adds"
        :key="add.key"
        type="button"
        variant="ghost"
        size="icon-sm"
        class="text-muted-foreground"
        :aria-label="add.says"
        :title="add.about"
        @click="actions.constrainLabelled()"
      >
        <BracesIcon aria-hidden="true" />
      </Button>
      <!-- An association, and a communication path and a link (J110), which have ends as it has. -->
      <template v-for="[end, of] in ENDS" :key="end">
        <span v-if="end === 'target' && at[`uml.${end}.role`]" class="text-muted-foreground text-xs" aria-hidden="true">→</span>
        <Input v-if="at[`uml.${end}.multiplicity`]" v-model="actions.newEnds.value[of.multiplicity]" v-bind="said(at[`uml.${end}.multiplicity`]!)" class="h-7 w-14 px-1.5 text-xs" />
        <Input v-if="at[`uml.${end}.role`]" v-model="actions.newEnds.value[of.role]" v-bind="said(at[`uml.${end}.role`]!)" class="h-7 w-16 px-1.5 text-xs" />
        <!-- Navigable (an open arrow), not (a cross) or unsaid, per end (issue #41): saved with the label. -->
        <select v-if="at[`uml.${end}.navigable`]" v-model="actions.newEnds.value[of.navigable]" v-bind="said(at[`uml.${end}.navigable`]!)" class="form-select h-7 w-auto py-0 text-xs">
          <FormOptions :choices="at[`uml.${end}.navigable`]!.choices" />
        </select>
      </template>
      <!-- The association a link is an instance of (J110), by its name, and where an extend extends its
           use case (UML 3/15): saved with the label, shown on the line. -->
      <template v-for="[id, part] in OWN" :key="id">
        <Input v-if="at[id]" v-model="actions.newEnds.value[part]" v-bind="said(at[id])" class="h-7 w-32 px-1.5 text-xs" />
      </template>
      <!-- A flow of an activity (J106): its guard, drawn in brackets where it leaves, and
           whether it interrupts the region it leaves; saved with the label. -->
      <template v-if="at['guard']?.under && at['uml.interrupting']">
        <Input v-model="actions.newEnds.value.guard" v-bind="said(at['guard'])" class="h-7 w-24 px-1.5 text-xs" />
        <label class="text-muted-foreground flex items-center gap-1 text-xs" :title="at['uml.interrupting'].title">
          <input v-model="actions.newEnds.value.interrupting" type="checkbox" class="accent-primary size-3.5" />
          {{ at['uml.interrupting'].label }}
        </label>
      </template>
    </div>
    <!-- What it is in SysML v2 (J140): picked, it is drawn so at once. Only where SysML is in use. -->
    <!-- Each field says its name over it (J176). -->
    <div v-if="at['sysml.kind']" class="flex flex-wrap items-end gap-1 px-1">
      <label class="flex flex-col gap-0.5">
        <span class="field-label px-1">{{ at['sysml.kind'].label }}</span>
        <select
          :value="actions.labelSysmlKind.value"
          aria-label="SysML relationship"
          class="form-select h-7 w-auto min-w-36 py-0 text-xs"
          @change="actions.setSysmlKind(($event.target as HTMLSelectElement).value as never)"
        >
          <FormOptions :choices="at['sysml.kind'].choices" />
        </select>
      </label>
      <!-- A line of the interconnection view (SysML 4/10, J143): its item, type and the chains of its ends, as SysML writes them; saved with the label. -->
      <label v-for="{ field, part } in sysmlParts" :key="part" class="flex flex-col gap-0.5">
        <span class="field-label px-1">{{ field.label }}</span>
        <Input v-model="actions.newSysmlLine.value[part]" v-bind="said(field)" class="h-7 w-36 px-1.5 text-xs" />
      </label>
    </div>
    <!-- The flows and messages a connection or an interface carries (SysML 4/10, J143), a row each,
         as SysML declares them in its body; saved with the label. A row added takes the cursor in its item. -->
    <div v-if="at['sysml.flows']" role="group" :aria-label="at['sysml.flows'].label" class="flex flex-col gap-1 px-1">
      <div v-for="(flow, index) in actions.newSysmlLine.value.flows" :key="index" class="flex flex-wrap items-center gap-1">
        <template v-for="part in at['sysml.flows'].parts" :key="part.id">
          <select v-if="part.choices" v-model="flow[part.id as FlowPart]" :aria-label="`${at['sysml.flows'].row} ${index + 1} ${part.label}`" :title="part.title" class="form-select h-7 w-auto py-0 text-xs">
            <FormOptions :choices="part.choices" />
          </select>
          <Input
            v-else
            v-model="flow[part.id as FlowPart]"
            v-focus="flow.from === undefined && part.id === at['sysml.flows'].adds?.focus"
            :aria-label="`${at['sysml.flows'].row} ${index + 1} ${part.label}`"
            :placeholder="part.hint"
            :title="part.title"
            class="h-7 w-20 px-1.5 text-xs"
          />
        </template>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          :aria-label="`${at['sysml.flows'].removes?.label} ${index + 1}`"
          :title="at['sysml.flows'].removes?.title"
          @click="actions.newSysmlLine.value.flows.splice(index, 1)"
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <Button type="button" variant="ghost" size="sm" class="text-muted-foreground self-start" :title="at['sysml.flows'].adds?.title" @click="actions.newSysmlLine.value.flows.push(newFlowRow())">
        <PlusIcon data-icon="inline-start" aria-hidden="true" />
        {{ at['sysml.flows'].adds?.label }}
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
