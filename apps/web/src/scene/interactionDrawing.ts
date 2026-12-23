import type { InteractionLayout } from '@drillgram/model'
import type { DisplayItem, Look, Measure } from './display'
import { MONO } from './text'

// What a UML sequence diagram (J107) adds to the picture (drawing.ts), as the canvas draws it
// (canvas/InteractionLayer.vue): the combined fragments with their operators and guards, the
// activations, the cross of a destroyed lifeline, SysML v2's event occurrences on their lifelines. The lifelines and the messages are drawn as
// a flow's sequence is (J97): the scene's lifelines and connectors.

/** The parts of a sequence diagram the scene carries besides lifelines and connectors, where the layout put them. */
export type SceneInteraction = Pick<InteractionLayout, 'fragments' | 'activations'> & {
  /** Where a destroyed lifeline ends. */
  destroyed: readonly { x: number; y: number }[]
  /** SysML v2's event occurrences (SysML 7/10): on their lifelines, where a message starts or ends at one. */
  events?: readonly { x: number; y: number; name: string }[]
}

const LINE: Look = { stroke: { token: 'muted-foreground' }, strokeWidth: 1.5 }
const n = (value: number) => String(Math.round(value * 100) / 100)

/** The fragments under the lifelines, the activations and crosses over them. */
export function interactionItems(drawing: SceneInteraction, measure: Measure): { under: DisplayItem[]; over: DisplayItem[] } {
  const under = drawing.fragments.map((fragment): DisplayItem => {
    const { x, y, width, height } = fragment.box
    const label = fragment.operator
    const labelWidth = measure(label, `600 12px ${MONO}`) + 18
    const items: DisplayItem[] = [
      { type: 'rect', x, y, width, height, fill: 'none', ...LINE },
      // The operator in a pentagon in the top left corner.
      { type: 'path', part: 'operator', d: `M${n(x)} ${n(y + 20)}H${n(x + labelWidth - 8)}L${n(x + labelWidth)} ${n(y + 12)}V${n(y)}`, fill: { token: 'canvas' }, ...LINE },
      { type: 'text', part: 'operator', x: x + 6, y: y + 10, text: label, font: { family: 'mono', size: 12, weight: 600 }, fill: { token: 'foreground' }, middle: true },
      ...(fragment.text
        ? [{ type: 'text', part: 'text', x: x + width / 2, y: y + height / 2, text: fragment.text, font: { family: 'sans', size: 14, weight: 500 }, fill: { token: 'foreground' }, anchor: 'middle', middle: true } satisfies DisplayItem]
        : []),
      ...fragment.operands.flatMap((operand, i): DisplayItem[] => [
        ...(i > 0 ? [{ type: 'path', d: `M${n(x)} ${n(operand.top)}H${n(x + width)}`, ...LINE, dash: '6 4' } satisfies DisplayItem] : []),
        ...(operand.guard && operand.guardBox
          ? [{ type: 'text', part: 'guard', x: operand.guardBox.x, y: operand.guardBox.y + operand.guardBox.height / 2, text: `[${operand.guard}]`, font: { family: 'sans', size: 12 }, fill: { token: 'foreground' }, middle: true } satisfies DisplayItem]
          : []),
      ]),
    ]
    return { type: 'group', data: { fragment: fragment.operator }, items }
  })
  const over: DisplayItem[] = [
    ...drawing.activations.map(({ box }): DisplayItem => ({ type: 'rect', data: { activation: '' }, x: box.x, y: box.y, width: box.width, height: box.height, fill: { token: 'card' }, ...LINE })),
    ...drawing.destroyed.map(({ x, y }): DisplayItem => ({ type: 'path', data: { destroyed: '' }, d: `M${n(x - 7)} ${n(y - 7)}L${n(x + 7)} ${n(y + 7)}M${n(x + 7)} ${n(y - 7)}L${n(x - 7)} ${n(y + 7)}`, stroke: { token: 'foreground' }, strokeWidth: 2 })),
    ...(drawing.events ?? []).map(
      ({ x, y, name }): DisplayItem => ({
        type: 'group',
        data: { 'event-occurrence': name },
        items: [
          { type: 'circle', cx: x, cy: y, r: 4, fill: { token: 'foreground' } },
          { type: 'text', part: 'title', x: x + 6, y: y + 10, text: name, font: { family: 'sans', size: 12 }, fill: { token: 'muted-foreground' }, middle: true },
        ],
      }),
    ),
  ]
  return { under, over }
}

/** What a sequence diagram's parts take of the picture, for its bounds. */
export function interactionBoxes(drawing: SceneInteraction): { x: number; y: number; width: number; height: number }[] {
  return [...drawing.fragments.map((f) => f.box), ...drawing.activations.map((a) => a.box)]
}
