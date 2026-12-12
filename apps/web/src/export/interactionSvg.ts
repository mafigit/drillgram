import type { InteractionLayout } from '@drillgram/model'
import { COLOURS } from './palette'

// What a UML sequence diagram (J107) adds to the picture (svg.ts), as the canvas draws it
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

const SANS = "'Geist Variable', Geist, ui-sans-serif, system-ui, sans-serif"
const MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"
const n = (value: number) => String(Math.round(value * 100) / 100)
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
const LINE = `stroke="${COLOURS['muted-foreground']}" stroke-width="1.5"`

/** The fragments under the lifelines, the activations and crosses over them. */
export function interactionSvg(drawing: SceneInteraction, measure: (text: string, font: string) => number): { under: string[]; over: string[] } {
  const under = drawing.fragments.map((fragment) => {
    const { x, y, width, height } = fragment.box
    const label = fragment.operator
    const labelWidth = measure(label, `600 12px ${MONO}`) + 18
    const parts = [
      `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="none" ${LINE}/>`,
      // The operator in a pentagon in the top left corner.
      `<path d="M${n(x)} ${n(y + 20)}H${n(x + labelWidth - 8)}L${n(x + labelWidth)} ${n(y + 12)}V${n(y)}" fill="${COLOURS.canvas}" ${LINE}/>`,
      `<text x="${n(x + 6)}" y="${n(y + 10)}" font-family="${escape(MONO)}" font-size="12" font-weight="600" fill="${COLOURS.foreground}" dominant-baseline="central">${escape(label)}</text>`,
      ...(fragment.text
        ? [`<text x="${n(x + width / 2)}" y="${n(y + height / 2)}" font-family="${escape(SANS)}" font-size="14" font-weight="500" fill="${COLOURS.foreground}" text-anchor="middle" dominant-baseline="central">${escape(fragment.text)}</text>`]
        : []),
      ...fragment.operands.flatMap((operand, i) => [
        ...(i > 0 ? [`<path d="M${n(x)} ${n(operand.top)}H${n(x + width)}" ${LINE} stroke-dasharray="6 4"/>`] : []),
        ...(operand.guard && operand.guardBox
          ? [`<text x="${n(operand.guardBox.x)}" y="${n(operand.guardBox.y + operand.guardBox.height / 2)}" font-family="${escape(SANS)}" font-size="12" fill="${COLOURS.foreground}" dominant-baseline="central">${escape(`[${operand.guard}]`)}</text>`]
          : []),
      ]),
    ]
    return `<g data-fragment="${escape(fragment.operator)}">${parts.join('')}</g>`
  })
  const over = [
    ...drawing.activations.map(({ box }) => `<rect data-activation="" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" fill="${COLOURS.card}" ${LINE}/>`),
    ...drawing.destroyed.map(({ x, y }) => `<path data-destroyed="" d="M${n(x - 7)} ${n(y - 7)}L${n(x + 7)} ${n(y + 7)}M${n(x + 7)} ${n(y - 7)}L${n(x - 7)} ${n(y + 7)}" stroke="${COLOURS.foreground}" stroke-width="2"/>`),
    ...(drawing.events ?? []).map(
      ({ x, y, name }) =>
        `<g data-event-occurrence="${escape(name)}"><circle cx="${n(x)}" cy="${n(y)}" r="4" fill="${COLOURS.foreground}"/><text x="${n(x + 6)}" y="${n(y + 10)}" font-family="${escape(SANS)}" font-size="12" fill="${COLOURS['muted-foreground']}" dominant-baseline="central">${escape(name)}</text></g>`,
    ),
  ]
  return { under, over }
}

/** What a sequence diagram's parts take of the picture, for its bounds. */
export function interactionBoxes(drawing: SceneInteraction): { x: number; y: number; width: number; height: number }[] {
  return [...drawing.fragments.map((f) => f.box), ...drawing.activations.map((a) => a.box)]
}
