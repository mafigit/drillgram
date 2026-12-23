<script setup lang="ts">
import { computed, inject } from 'vue'
import { BaseEdge, EdgeLabelRenderer, EdgeText, useInternalNode } from '@xyflow/vue'
import type { EdgeProps, InternalNode } from '@xyflow/vue'
import { LightbulbIcon } from '@lucide/vue'
import type { Point } from '@drillgram/model'
import { CARD, elbow, loopOf } from './geometry'
import type { Box } from './geometry'
import { labelSize } from './labelSize'
import LineForm from './LineForm.vue'
import { LIFTED_DASHES, LINE_DASHES } from './lineStyles'
import { toOutlines } from './outlineEnds'
import { joins, routePath } from './routePath'
import { CANVAS_ACTIONS, CANVAS_DRAG, CANVAS_FAR_LABELS, CANVAS_LIT_LABELS, CANVAS_POINTED_LABELS, hintsLabel } from './types'
import type { ConnectionEdge, ObjectNode } from './types'
import { umlDashed, umlEnds } from './umlEnds'
import { sysmlDashed, sysmlEnds, sysmlFlowMarks } from './sysmlEnds'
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
  if (props.source === props.target && !(route && joins(route, ...cards))) return { points: loopOf(from) }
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
      <LineForm :id="id" :source="props.source" :target="props.target" :route="course?.points ?? []" :label="{ x: line.labelX, y: line.labelY }" />
    </EdgeLabelRenderer>
  </template>
</template>
