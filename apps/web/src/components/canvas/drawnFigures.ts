import type { SvgPaint, SvgText } from '@drillgram/model'

// How a card kept as drawn (J181) draws its figures (ObjectNode.vue): the dashes of a line and
// where the lines of a text stand.

/** The dashes of a dashed or dotted line, in its own width. */
export function drawnDash(part: SvgPaint): string | undefined {
  const width = part.strokeWidth ?? 1
  if (part.dash === 'dashed') return `${8 * Math.max(1, width / 2)} ${6 * Math.max(1, width / 2)}`
  if (part.dash === 'dotted') return `${Math.max(1, width / 2)} ${4 * Math.max(1, width)}`
  return undefined
}

/** Where a text's lines start, lined up as drawn in its width: its x, the anchor and its lines. */
export function drawnText(part: SvgText): { x: number; anchor: 'start' | 'middle' | 'end'; lines: string[] } {
  const width = part.width ?? 0
  const lines = part.text.split('\n')
  if (part.align === 'center') return { x: part.x + width / 2, anchor: 'middle', lines }
  if (part.align === 'right') return { x: part.x + width, anchor: 'end', lines }
  return { x: part.x, anchor: 'start', lines }
}
