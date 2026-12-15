<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useElementSize } from '@vueuse/core'
import { BaseEdge, EdgeLabelRenderer, EdgeText, storeToRefs, useInternalNode, useVueFlowStore } from '@xyflow/vue'
import type { EdgeProps, InternalNode } from '@xyflow/vue'
import { BracesIcon, ChevronDownIcon, LightbulbIcon, PlusIcon, Trash2Icon, XIcon } from '@lucide/vue'
import { LINE_COLOURS, LINE_STYLES } from '@drillgram/model'
import type { Point } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { CARD, elbow } from './geometry'
import { floatingPanels, placeForm } from './formPlace'
import type { Box } from './geometry'
import { labelSize } from './labelSize'
import { LIFTED_DASHES, LINE_DASHES } from './lineStyles'
import { toOutlines } from './outlineEnds'
import { joins, routePath } from './routePath'
import { CANVAS_ACTIONS, CANVAS_DRAG, CANVAS_FAR_LABELS, CANVAS_LIT_LABELS, CANVAS_POINTED_LABELS, hintsLabel } from './types'
import type { ConnectionEdge, ObjectNode } from './types'
import { NAVIGABILITY, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, hasEnds, isFlowKind } from './umlForm'
import { umlDashed, umlEnds } from './umlEnds'
import { sysmlDashed, sysmlEnds, sysmlFlowMarks } from './sysmlEnds'
import { SYSML_RELATIONSHIP_KINDS, SYSML_RELATIONSHIP_LABEL } from './sysmlForm'
import { SYSML_LINE_FIELD, newFlowRow, sysmlLineCarries, sysmlLineFieldsOf } from './sysmlLineForm'
import { assemblySign } from './componentNodes'

// A connector runs along the route the layout engine laid for it, around the cards. While one of
// its cards is dragged, that is the route to the place the card would land on: the connector
// shows how it will run after the drop, not where the card is under the hand. Without a route
// that fits (the engine has not answered yet, or several cards are dragged together) it runs from
// border to border with one bend at most, with the label in its middle. Never slanted. At a card
// drawn as a shape (a diamond, a speech bubble) it runs on to the outline (outlineEnds.ts).
const props = defineProps<EdgeProps<ConnectionEdge>>()

const actions = inject(CANVAS_ACTIONS)
const drag = inject(CANVAS_DRAG, undefined)
const farLabels = inject(CANVAS_FAR_LABELS, undefined)
const litLabels = inject(CANVAS_LIT_LABELS, undefined)
const pointedLabels = inject(CANVAS_POINTED_LABELS, undefined)
const source = useInternalNode(() => props.source)
const target = useInternalNode(() => props.target)

const shapeOf = (node: InternalNode) => (node.data as ObjectNode['data'] | undefined)?.shape

function box(node: InternalNode): Box {
  return {
    ...node.internals.positionAbsolute,
    width: node.measured.width ?? CARD.width,
    height: node.measured.height ?? CARD.height,
  }
}

/** The points the connector runs through, from the source's outline to the target's, and where its label goes. */
const course = computed<{ points: Point[]; labelAt?: Point } | undefined>(() => {
  if (!source.value || !target.value) return undefined
  const from = box(source.value)
  const to = box(target.value)
  // The engine laid the route for the cards at their places, a dragged card at the place it would
  // land on, each with the size the diagram gives it ("Arrange" makes some cards larger).
  const placed = (node: InternalNode): Box => ({
    ...(drag?.value?.id === node.id ? drag.value.place : node.internals.positionAbsolute),
    width: node.width ?? CARD.width,
    height: node.height ?? CARD.height,
  })
  const [fromShape, toShape] = [shapeOf(source.value), shapeOf(target.value)]
  const route = props.data?.route
  const cards = [placed(source.value), placed(target.value)] as const
  // A card connected with itself (J105) loops out of its bottom right corner and back, as the
  // engine lays it where that is free, until the engine has laid it.
  if (props.source === props.target && !(route && joins(route, ...cards))) {
    const { x, y, width, height } = from
    const [right, bottom] = [x + width, y + height]
    return { points: [{ x: right, y: bottom - 20 }, { x: right + 24, y: bottom - 20 }, { x: right + 24, y: bottom + 24 }, { x: right - 20, y: bottom + 24 }, { x: right - 20, y: bottom }] }
  }
  if (route && joins(route, ...cards)) {
    const points = toOutlines(route, { ...cards[0], shape: fromShape }, { ...cards[1], shape: toShape })
    const corner = props.data?.labelAt
    if (typeof props.label !== 'string' || !corner) return { points }
    // The engine found the place for the label's box: where it covers the least.
    const size = labelSize(props.label)
    return { points, labelAt: { x: corner.x + size.width / 2, y: corner.y + size.height / 2 } }
  }
  return { points: toOutlines(elbow(from, to), { ...from, shape: fromShape }, { ...to, shape: toShape }) }
})

const line = computed(() => {
  if (!course.value) return undefined
  const drawn = routePath(course.value.points)
  const at = course.value.labelAt
  return at ? { path: drawn.path, labelX: at.x, labelY: at.y } : drawn
})

/** The ends of a UML relationship (J89), as UML draws them: a mark at each, its multiplicity and role beside it. */
const ends = computed(() => (props.data?.uml && course.value ? umlEnds(props.data.uml, course.value.points) : []))
/** The ends of a SysML relationship (J140), as SysML v2's graphical notation draws them; UML's go first where a line is both. */
const sysmlMarks = computed(() => (props.data?.sysml && !props.data.uml && course.value ? sysmlEnds(props.data.sysml, course.value.points) : []))
/** The flows and messages a SysML connection carries (SysML 4/10's gaps): a small arrow each on its line, the way it runs. */
const flowMarks = computed(() => (props.data?.sysml && !props.data.uml && course.value ? sysmlFlowMarks(props.data.sysml, course.value.points) : []))
/** An assembly connector (J109): a ball and a socket in the middle of its line, clear of its label. */
const assembly = computed(() => {
  if (props.data?.uml?.metaclass !== 'Connector' || props.data.uml.kind !== 'assembly' || !course.value || !line.value) return undefined
  const size = typeof props.label === 'string' ? labelSize(props.label) : undefined
  const clear = size && { x: line.value.labelX - size.width / 2, y: line.value.labelY - size.height / 2, ...size }
  return assemblySign(course.value.points, clear)
})
/**
 * A realization, a dependency, an include, an extend and an object flow (J106) are dashed, unless
 * the line has a style of its own (J85). A line of their parts, one level down, has its own (J18).
 */
const dashes = computed(() =>
  props.data?.lifted ? LIFTED_DASHES : props.data?.line ? LINE_DASHES[props.data.line] : umlDashed(props.data?.uml) || (!props.data?.uml && sysmlDashed(props.data?.sysml)) ? LINE_DASHES.dashed : undefined,
)

/** Far out, whether its line is pointed at or chosen (#79): its label shows all it says then. */
const pointed = computed(() => pointedLabels?.value?.pointed.has(props.id) === true)
/**
 * Far out, pointed at or chosen: where its label goes whole at 11 px of the screen or more,
 * clear of the names (farLabels.ts `pointedLabel`, #79). Without such a place it is grown where
 * it is (main.css), as before.
 */
const near = computed(() => {
  const asked = pointed.value ? pointedLabels?.value : undefined
  const place = asked?.places.get(props.id)
  return place ? { ...place, scale: asked!.font / 12 } : undefined
})
/**
 * Else, far out, on a line of the selected card (#69): where its label goes at 11 px of the
 * screen or more, clear of the names and of the other labels shown (farLabels.ts `litLabels`),
 * or that it waits, said in the bar over the card.
 */
const lit = computed(() => {
  const asked = props.data?.flowing ? litLabels?.value : undefined
  const place = asked?.places.get(props.id)
  return place ? { ...place, scale: asked!.font / 12 } : undefined
})
const waits = computed(() => props.data?.flowing === true && litLabels?.value?.waiting.has(props.id) === true)
/**
 * Else, zoomed out, where it has room (farLabels.ts, #77): its words, where they go and how much
 * larger they are. They are on the screen whatever points at them.
 */
const legible = computed(() => {
  if (lit.value) return undefined
  const asked = farLabels?.value
  const place = asked?.places.get(props.id)
  return place && { ...place, scale: asked!.font / 12 }
})
/** Where the label is drawn larger, by any of them. */
const far = computed(() => near.value ?? lit.value ?? legible.value)
/** How a label drawn larger is grown about its middle. */
const farTransform = computed(() => far.value && `translate(${far.value.at.x} ${far.value.at.y}) scale(${far.value.scale}) translate(${-far.value.at.x} ${-far.value.at.y})`)

/** Where the marker of its hints stands (J87): left of the label, or where a label would be; as large as the label. */
const hintAt = computed(() => {
  if (!line.value || !props.data?.hints?.length) return undefined
  if (far.value) return { x: far.value.at.x - (labelSize(far.value.text).width / 2 + 12) * far.value.scale, y: far.value.at.y, scale: far.value.scale }
  const room = typeof props.label === 'string' ? labelSize(props.label).width / 2 + 12 : 0
  return { x: line.value.labelX - room, y: line.value.labelY, scale: 1 }
})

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
const umlEnd = computed(() => [source.value, target.value].some((node) => (node?.data as ObjectNode['data'] | undefined)?.uml !== undefined))
const umlShown = computed(() => actions?.umlView.value === true || umlLatched.value || umlEnd.value)
// SysML only where it is in use (J140), as UML: on a view in its notation, for a line that is
// SysML already or one between boxes that are.
const sysmlLatched = ref(false)
const sysmlEnd = computed(() => [source.value, target.value].some((node) => (node?.data as ObjectNode['data'] | undefined)?.sysml !== undefined))
const sysmlShown = computed(() => actions?.sysmlView.value === true || sysmlLatched.value || sysmlEnd.value)
/** A SysML line and nothing else (J176): named, as SysML names a connection, with no technology; one that has a technology keeps its field. */
const sysmlLine = computed(() => sysmlShown.value && actions?.labelKind.value === '' && !actions.newTechnology.value)
watch(
  () => props.data?.labelling,
  (labelling) => {
    if (!labelling || !actions) return
    const styled = actions.labelColour.value !== undefined || actions.labelLine.value !== undefined || actions.labelKind.value !== ''
    styleOpen.value = styled || actions.labelSysmlKind.value !== '' || actions.umlView.value || actions.sysmlView.value || styleRemembered()
    umlLatched.value = actions.labelKind.value !== ''
    sysmlLatched.value = actions.labelSysmlKind.value !== ''
  },
  { immediate: true },
)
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
const { transform, dimensions, vueFlowRef } = storeToRefs(useVueFlowStore())
const form = ref<HTMLElement>()
const formSize = useElementSize(form, undefined, { box: 'border-box' })
/** Whether the line runs more across than down where its label goes: the part of it nearest the label. */
const across = computed(() => {
  const points = course.value?.points ?? []
  if (!line.value || points.length < 2) return true
  const at = { x: line.value.labelX, y: line.value.labelY }
  let nearest = { dx: 1, dy: 0, far: Infinity }
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!]
    const far = Math.hypot((a.x + b.x) / 2 - at.x, (a.y + b.y) / 2 - at.y)
    if (far < nearest.far && (a.x !== b.x || a.y !== b.y)) nearest = { dx: b.x - a.x, dy: b.y - a.y, far }
  }
  return Math.abs(nearest.dx) >= Math.abs(nearest.dy)
})
/**
 * What the form keeps clear of, in px of the canvas, read when it is placed: what floats over the
 * canvas (its panels: the title, the minimap, the key, the zoom buttons; and the toolbar under
 * it), and the cards and a selected card's toolbar, which lie over the form and take its presses.
 */
function inTheWay(): { panels: Box[]; cards: Box[] } {
  const canvas = vueFlowRef.value
  if (!canvas) return { panels: [], cards: [] }
  const origin = canvas.getBoundingClientRect()
  const boxes = (elements: Element[]) =>
    elements
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .map((box) => ({ x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height }))
  // A selected card's toolbar lies over the form as the card does.
  const cardBars = [...canvas.ownerDocument.querySelectorAll('[role="toolbar"][aria-label="Selected card"]')]
  return { panels: floatingPanels(canvas, origin), cards: boxes([...canvas.querySelectorAll('.vue-flow__node'), ...cardBars]) }
}
const formStyle = computed(() => {
  // Only the line being labelled has a form: no other reads the page.
  if (!line.value || !props.data?.labelling) return undefined
  const [x, y, zoom] = transform.value
  const scale = Math.max(1, 1 / zoom)
  const size = { width: formSize.width.value * scale * zoom, height: formSize.height.value * scale * zoom }
  const ends = [source.value, target.value].flatMap((node) =>
    node ? [{ x: node.internals.positionAbsolute.x * zoom + x, y: node.internals.positionAbsolute.y * zoom + y, width: (node.measured.width ?? CARD.width) * zoom, height: (node.measured.height ?? CARD.height) * zoom }] : [],
  )
  const at = { x: line.value.labelX * zoom + x, y: line.value.labelY * zoom + y }
  const centre = placeForm({ at, across: across.value, size, ends, room: dimensions.value, ...inTheWay() })
  return {
    transform: `translate(${(centre.x - x) / zoom}px, ${(centre.y - y) / zoom}px) scale(${scale}) translate(-50%, -50%)`,
    transformOrigin: '0 0',
  }
})
</script>

<template>
  <template v-if="line">
    <BaseEdge
      :id="id"
      :path="line.path"
      :marker-end="markerEnd"
      :style="{ ...(data?.colour && { stroke: `var(--line-${data.colour})` }), ...(dashes && { strokeDasharray: dashes }) }"
    />
    <g
      v-for="end in ends"
      :key="end.side"
      :data-testid="`uml-end-${end.side}`"
      :data-mark="end.mark"
      :style="data?.colour ? { '--line-colour': `var(--line-${data.colour})` } : undefined"
    >
      <path v-if="end.path" :d="end.path" class="uml-end" :class="end.fill && `is-${end.fill}`" />
      <text v-for="text in end.texts" :key="text.text" :x="text.x" :y="text.y" :text-anchor="text.anchor" dominant-baseline="middle" class="uml-end-text">{{ text.text }}</text>
    </g>
    <g
      v-for="end in sysmlMarks"
      :key="`sysml-${end.side}`"
      :data-testid="`sysml-end-${end.side}`"
      :data-mark="end.mark"
      :style="data?.colour ? { '--line-colour': `var(--line-${data.colour})` } : undefined"
    >
      <path v-if="end.path" :d="end.path" class="uml-end" :class="end.fill && `is-${end.fill}`" />
      <path v-if="end.extra" :d="end.extra" class="uml-end is-filled" />
    </g>
    <g
      v-for="(mark, at) in flowMarks"
      :key="`flow-${at}`"
      data-testid="sysml-flow"
      :data-kind="mark.kind"
      :data-direction="mark.direction"
      :style="data?.colour ? { '--line-colour': `var(--line-${data.colour})` } : undefined"
    >
      <path :d="mark.path" class="uml-end is-filled" />
    </g>
    <g v-if="assembly" data-testid="uml-assembly" class="uml-assembly" :style="data?.colour ? { '--line-colour': `var(--line-${data.colour})` } : undefined">
      <path :d="assembly.socket" class="uml-end" />
      <circle :cx="assembly.ball.cx" :cy="assembly.ball.cy" :r="assembly.ball.r" class="uml-end is-hollow" />
    </g>
    <!-- Which way it runs, while a card at one end is selected: over the line, under the label. -->
    <path
      v-if="data?.flowing"
      data-testid="connection-flow"
      class="connection-flow"
      :d="line.path"
      :style="data?.colour ? { stroke: `var(--line-${data.colour})` } : undefined"
    />
    <!-- Zoomed far out the label says its words where it has room (`is-legible`, farLabels.ts, #77),
         else it waits (main.css `.is-far-labels`). Pointed at or chosen (`is-pointed`), or on the
         selected card's lines, it says all it says, where it has room (`is-placed`, #69, #79); one
         of the selected card's with none waits for the bar to say it (`is-waiting`). -->
    <g
      class="edge-label"
      :class="{ 'is-near': data?.flowing || data?.keepLabel, 'is-lit': data?.flowing, 'is-legible': legible, 'is-placed': near || lit, 'is-waiting': waits, 'is-pointed': pointed }"
      :transform="farTransform"
    >
      <!-- Keyed by what it says: Vue Flow measures its text when the words change but before they are
           drawn, and a label that came in short stood where the whole one would have, off its place (#69). -->
      <EdgeText
        v-if="label"
        :key="far?.text ?? String(label)"
        :x="far?.at.x ?? line.labelX"
        :y="far?.at.y ?? line.labelY"
        :label="far?.text ?? label"
        label-show-bg
        :label-bg-padding="[6, 3]"
        :label-bg-border-radius="4"
      />
    </g>
    <!-- Hints (J87): the line breaks a rule of its notation; pressed, the marker opens them. -->
    <g
      v-if="hintAt && data?.hints"
      role="button"
      class="hint-mark-line"
      :aria-label="hintsLabel(data.hints)"
      :transform="`translate(${hintAt.x} ${hintAt.y}) scale(${hintAt.scale})`"
      @click.stop="actions?.showHints()"
    >
      <circle r="8" />
      <LightbulbIcon :x="-5" :y="-5" :width="10" :height="10" aria-hidden="true" />
    </g>
    <EdgeLabelRenderer v-if="data?.labelling && actions">
      <form
        ref="form"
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
    </EdgeLabelRenderer>
  </template>
</template>
