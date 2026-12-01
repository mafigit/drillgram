import type { LineStyle } from '@drillgram/model'

/** How each line style is dashed, as SVG's `stroke-dasharray`, on the canvas and in the export (J85). */
export const LINE_DASHES: Record<LineStyle, string> = { dashed: '6 4', dotted: '1.5 3' }

/** What the key says for a line drawn so (J85). */
export const LINE_STYLE_LABEL: Record<LineStyle, string> = { dashed: 'Relationship, dashed', dotted: 'Relationship, dotted' }
