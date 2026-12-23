import type { TimingLayout } from '@drillgram/model'
import type { DisplayItem, Paint, Part } from './display'
import { baseline } from './text'

// What a UML timing diagram (J115) adds to the picture (drawing.ts), as the canvas draws it
// (canvas/TimingLayer.vue): each band with its state line and the names of its states, or its
// values between crossings; the constraints over the bands; the time axis under them. The cards
// and the messages are the scene's cards and connectors. A live picture (picture.ts) has the texts
// where the page sets them, each from the left of its room; the export in the middle or at the end.

/** The parts of a timing diagram the scene carries besides cards and connectors, where the layout put them. */
export type SceneTiming = Pick<TimingLayout, 'bands' | 'constraints' | 'axis'>

const n = (value: number) => String(Math.round(value * 100) / 100)
const MUTED: Paint = { token: 'muted-foreground' }
/** How far a value lifeline's crossing reaches in from each change. */
export const CROSSING = 5

const label = (part: Part, x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end', fill: Paint = { token: 'foreground' }, size = 12): DisplayItem => ({
  type: 'text',
  part,
  x,
  y,
  text,
  font: { family: 'sans', size },
  fill,
  anchor,
  middle: true,
})

/** A label of the page, in a line of 16 px whose top is at its `y`. */
function set(item: DisplayItem): DisplayItem {
  if (item.type !== 'text') return item
  const { middle: _, ...text } = item
  return { ...text, y: item.y + baseline(item.font.size, 16) }
}

/** A value lifeline's value: a long hexagon from its change to the next. */
export function valuePath(value: { x1: number; x2: number; y: number; height: number }): string {
  const { x1, x2, y, height } = value
  const mid = y + height / 2
  const reach = Math.min(CROSSING, (x2 - x1) / 2)
  return `M${n(x1)} ${n(mid)}L${n(x1 + reach)} ${n(y)}H${n(x2 - reach)}L${n(x2)} ${n(mid)}L${n(x2 - reach)} ${n(y + height)}H${n(x1 + reach)}Z`
}

/** The bands under the messages, the constraints and the axis; `live`, as the page has them, where what is in a band stands within its border. */
export function timingItems(drawing: SceneTiming, live = false): DisplayItem[] {
  const inset = live ? 1 : 0
  const bands = drawing.bands.map((band): DisplayItem => {
    const { x, y, width, height } = band.box
    const items: DisplayItem[] = [
      live ? { type: 'rect', x: x + 0.5, y: y + 0.5, width: width - 1, height: height - 1, r: 1.5, fill: 'none', stroke: { token: 'border' } } : { type: 'rect', x, y, width, height, fill: 'none', stroke: { token: 'border' } },
      ...band.levels.flatMap((level): DisplayItem[] => [
        { type: 'path', part: 'level', d: `M${n(drawing.axis.x1 + inset)} ${n(level.y + inset)}H${n(drawing.axis.x2 + inset)}`, stroke: { token: 'border' }, dash: '2 4' },
        live ? set(label('level', level.labelBox.x + inset, level.labelBox.y + inset, level.state, 'start', MUTED)) : label('level', level.labelBox.x + level.labelBox.width, level.y, level.state, 'end', MUTED),
      ]),
      ...(band.points.length > 1 ? [{ type: 'path', d: `M${band.points.map((p) => `${n(p.x + inset)} ${n(p.y + inset)}`).join('L')}`, fill: 'none', stroke: { token: 'foreground' }, strokeWidth: 2 } satisfies DisplayItem] : []),
      ...band.values.flatMap((value): DisplayItem[] => [
        { type: 'path', part: 'value', d: valuePath({ ...value, x1: value.x1 + inset, x2: value.x2 + inset, y: value.y + inset }), fill: { token: 'card' }, stroke: { token: 'foreground' }, strokeWidth: 1.5 },
        live ? set(label('value', value.labelBox.x + inset, value.labelBox.y + inset, value.state, 'start')) : label('value', (value.x1 + value.x2) / 2, value.y + value.height / 2, value.state, 'middle'),
      ]),
    ]
    return { type: 'group', data: { timeline: band.style }, items }
  })
  const constraints = drawing.constraints.map((constraint): DisplayItem => {
    const { x1, x2, y } = constraint
    const line: DisplayItem =
      x2 > x1
        ? { type: 'path', d: `M${n(x1)} ${n(y)}H${n(x2)}M${n(x1)} ${n(y - 4)}V${n(y + 4)}M${n(x2)} ${n(y - 4)}V${n(y + 4)}`, stroke: MUTED, strokeWidth: 1.2 }
        : { type: 'path', d: `M${n(x1 - 4)} ${n(y - 4)}L${n(x1)} ${n(y)}L${n(x1 + 4)} ${n(y - 4)}`, fill: 'none', stroke: MUTED, strokeWidth: 1.2 }
    return { type: 'group', data: { 'time-constraint': '' }, items: [line, live ? set(label('text', constraint.labelBox.x, constraint.labelBox.y, constraint.text, 'start', MUTED)) : label('text', (x1 + x2) / 2, constraint.labelBox.y + constraint.labelBox.height / 2, constraint.text, 'middle', MUTED)] }
  })
  const { axis } = drawing
  const ticks = axis.ticks.flatMap((tick): DisplayItem[] => [
    { type: 'path', d: `M${n(tick.x)} ${n(axis.y)}V${n(axis.y + 5)}`, stroke: MUTED },
    live ? set(label('label', tick.x, axis.y + 7, tick.label, 'middle', MUTED, 11)) : label('label', tick.x, axis.y + 14, tick.label, 'middle', MUTED, 11),
  ])
  return [...bands, ...constraints, { type: 'group', data: { 'time-axis': '' }, items: [{ type: 'path', d: `M${n(axis.x1)} ${n(axis.y)}H${n(axis.x2)}`, stroke: MUTED, strokeWidth: 1.2 }, ...ticks] }]
}

/** What a timing diagram's parts take of the picture, for its bounds. */
export function timingBoxes(drawing: SceneTiming): { x: number; y: number; width: number; height: number }[] {
  return [
    ...drawing.bands.flatMap((band) => [band.box, ...band.levels.map((level) => level.labelBox)]),
    ...drawing.constraints.map((constraint) => constraint.labelBox),
    { x: drawing.axis.x1 - 10, y: drawing.axis.y, width: drawing.axis.x2 - drawing.axis.x1 + 20, height: 24 },
  ]
}
