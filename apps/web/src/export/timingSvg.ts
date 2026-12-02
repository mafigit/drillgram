import type { TimingLayout } from '@drillgram/model'
import { COLOURS } from './palette'

// What a UML timing diagram (J115) adds to the picture (svg.ts), as the canvas draws it
// (canvas/TimingLayer.vue): each band with its state line and the names of its states, or its
// values between crossings; the constraints over the bands; the time axis under them. The cards
// and the messages are the scene's cards and connectors.

/** The parts of a timing diagram the scene carries besides cards and connectors, where the layout put them. */
export type SceneTiming = Pick<TimingLayout, 'bands' | 'constraints' | 'axis'>

const SANS = "'Geist Variable', Geist, ui-sans-serif, system-ui, sans-serif"
const n = (value: number) => String(Math.round(value * 100) / 100)
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
const MUTED = `stroke="${COLOURS['muted-foreground']}"`
/** How far a value lifeline's crossing reaches in from each change. */
export const CROSSING = 5

const label = (x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end', fill: string = COLOURS.foreground, size = 12) =>
  `<text x="${n(x)}" y="${n(y)}" font-family="${escape(SANS)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central">${escape(text)}</text>`

/** A value lifeline's value: a long hexagon from its change to the next. */
export function valuePath(value: { x1: number; x2: number; y: number; height: number }): string {
  const { x1, x2, y, height } = value
  const mid = y + height / 2
  const reach = Math.min(CROSSING, (x2 - x1) / 2)
  return `M${n(x1)} ${n(mid)}L${n(x1 + reach)} ${n(y)}H${n(x2 - reach)}L${n(x2)} ${n(mid)}L${n(x2 - reach)} ${n(y + height)}H${n(x1 + reach)}Z`
}

/** The bands under the messages, the constraints and the axis. */
export function timingSvg(drawing: SceneTiming): string[] {
  const bands = drawing.bands.map((band) => {
    const { x, y, width, height } = band.box
    const parts = [
      `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="none" stroke="${COLOURS.border}"/>`,
      ...band.levels.flatMap((level) => [
        `<path d="M${n(drawing.axis.x1)} ${n(level.y)}H${n(drawing.axis.x2)}" stroke="${COLOURS.border}" stroke-dasharray="2 4"/>`,
        label(level.labelBox.x + level.labelBox.width, level.y, level.state, 'end', COLOURS['muted-foreground']),
      ]),
      ...(band.points.length > 1 ? [`<path d="M${band.points.map((p) => `${n(p.x)} ${n(p.y)}`).join('L')}" fill="none" stroke="${COLOURS.foreground}" stroke-width="2"/>`] : []),
      ...band.values.flatMap((value) => [
        `<path d="${valuePath(value)}" fill="${COLOURS.card}" stroke="${COLOURS.foreground}" stroke-width="1.5"/>`,
        label((value.x1 + value.x2) / 2, value.y + value.height / 2, value.state, 'middle'),
      ]),
    ]
    return `<g data-timeline="${band.style}">${parts.join('')}</g>`
  })
  const constraints = drawing.constraints.map((constraint) => {
    const { x1, x2, y } = constraint
    const line = x2 > x1 ? `<path d="M${n(x1)} ${n(y)}H${n(x2)}M${n(x1)} ${n(y - 4)}V${n(y + 4)}M${n(x2)} ${n(y - 4)}V${n(y + 4)}" ${MUTED} stroke-width="1.2"/>` : `<path d="M${n(x1 - 4)} ${n(y - 4)}L${n(x1)} ${n(y)}L${n(x1 + 4)} ${n(y - 4)}" fill="none" ${MUTED} stroke-width="1.2"/>`
    return `<g data-time-constraint="">${line}${label((x1 + x2) / 2, constraint.labelBox.y + constraint.labelBox.height / 2, constraint.text, 'middle', COLOURS['muted-foreground'])}</g>`
  })
  const { axis } = drawing
  const ticks = axis.ticks.map((tick) => `<path d="M${n(tick.x)} ${n(axis.y)}V${n(axis.y + 5)}" ${MUTED}/>${label(tick.x, axis.y + 14, tick.label, 'middle', COLOURS['muted-foreground'], 11)}`)
  return [...bands, ...constraints, `<g data-time-axis=""><path d="M${n(axis.x1)} ${n(axis.y)}H${n(axis.x2)}" ${MUTED} stroke-width="1.2"/>${ticks.join('')}</g>`]
}

/** What a timing diagram's parts take of the picture, for its bounds. */
export function timingBoxes(drawing: SceneTiming): { x: number; y: number; width: number; height: number }[] {
  return [
    ...drawing.bands.flatMap((band) => [band.box, ...band.levels.map((level) => level.labelBox)]),
    ...drawing.constraints.map((constraint) => constraint.labelBox),
    { x: drawing.axis.x1 - 10, y: drawing.axis.y, width: drawing.axis.x2 - drawing.axis.x1 + 20, height: 24 },
  ]
}
