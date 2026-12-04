import type { LineStyle } from '@drillgram/model'

/** How each line style is dashed, as SVG's `stroke-dasharray`, on the canvas and in the export (J85). */
export const LINE_DASHES: Record<LineStyle, string> = { dashed: '6 4', dotted: '1.5 3' }

/**
 * How a line of their parts, one level down, is drawn (J18): a long dash and a short one, which no
 * line style a person picks has, on the canvas, in the key and in the export.
 */
export const LIFTED_DASHES = '12 3 2 3'

/** What the key says for a line drawn so (J85). */
export const LINE_STYLE_LABEL: Record<LineStyle, string> = { dashed: 'Relationship, dashed', dotted: 'Relationship, dotted' }
