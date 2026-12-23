import { shallowRef } from 'vue'
import { SANS } from '../../scene/text'

/** The font of connection labels: `.vue-flow__edge-text` in assets/main.css. */
export const LABEL_FONT = `500 12px ${SANS}`
const LINE_HEIGHT = 16
/** The background drawn around the text: `label-bg-padding` in ConnectionEdge.vue. */
const PADDING = { x: 6, y: 3 }

const widths = new Map<string, number>()
let context: CanvasRenderingContext2D | null | undefined

// The app's font loads after the page: what was measured before it came is the width of another
// font. When a font has come, the texts are measured again; where a width changed, what was worked
// out with the old ones (the routes, the room for the labels) is worked out again: it read
// `measured`. The browser says so for every face that comes, another weight's or alphabet's too,
// and again when all have: where every width stays, nothing is worked out again, or a large
// diagram's lines would be laid twice as it opens.
const measured = shallowRef(0)
function measureAgain() {
  for (const [key, was] of widths) {
    const [font, text] = key.split('\u0000', 2) as [string, string]
    if (measure(text, font) === was) continue
    widths.clear()
    measured.value++
    return
  }
}
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener?.('loadingdone', measureAgain)
  void document.fonts.ready?.then(measureAgain)
}

function measure(text: string, font: string): number {
  context ??= document.createElement('canvas').getContext('2d')
  // Without a canvas: a little more than the average letter of the app's font at 12 px.
  if (!context) return (text.length * 7 * Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12)) / 12
  context.font = font
  return context.measureText(text).width
}

/**
 * How wide a text is drawn in a font (a CSS `font`), in pixels. Without a canvas: a little more
 * than the average letter of the app's font at 12 px, in proportion to the font's size.
 */
export function textWidth(text: string, font: string): number {
  void measured.value
  const key = `${font}\u0000${text}`
  let width = widths.get(key)
  if (width === undefined) {
    width = measure(text, font)
    widths.set(key, width)
  }
  return width
}

/**
 * The box a connection label takes around its text, the text so wide in `LABEL_FONT`: what the
 * core's scene gives a label it measures itself (packages/core src/scene, `measure: "core"`).
 */
export function labelBox(width: number): { width: number; height: number } {
  return { width: Math.ceil(width) + 2 * PADDING.x, height: LINE_HEIGHT + 2 * PADDING.y }
}

/** The box a connection label takes on screen, so the layout engine can keep room for it. */
export function labelSize(text: string): { width: number; height: number } {
  return labelBox(textWidth(text, LABEL_FONT))
}

/** The font of connection labels ten times as large: measured so, a text's width is not rounded to the pixels of 12 px. */
export const EXACT_FONT = `500 120px ${SANS}`

/**
 * The box a connection label takes drawn larger far out (farLabels.ts), its glyphs as wide as at
 * any size (main.css `text-rendering: geometricPrecision`): its text measured at ten times its
 * size. At 12 px Chromium rounds each glyph, 5 px too wide on a label of 35 letters (#79).
 */
export function exactLabelSize(text: string): { width: number; height: number } {
  return { width: textWidth(text, EXACT_FONT) / 10 + 2 * PADDING.x, height: LINE_HEIGHT + 2 * PADDING.y }
}
