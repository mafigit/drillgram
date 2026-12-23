import { LEGIBLE_LABEL, farLabelFont } from './labelPlaces'
import { INSIDE_SHOWN } from './types'

// Zoomed far out (below 0.9, main.css `.is-far`), what runs inside a deployment node (J83) would
// be a few pixels high at its own 10 px. It is drawn as a line's label drawn larger is
// (farLabels.ts): at LEGIBLE_LABEL px of the screen or more, in steps of 2, never larger than a
// card's name. At that size the card shows as many of the first names as it has room for whole,
// under its name, then how many more there are; with no room for one name, how many there are
// ("3 inside"); with no room even for that, nothing: the bar over the selected card names them
// (DiagramEditor.vue), and the card opens onto them. A name is never cut short.

/** A box of the list, in em of its font (main.css `.card-inside` far out), and its border in px. */
export const INSIDE_BOX = { line: 1.2, padY: 0.1, padX: 0.5, morePadX: 0.2, gap: 0.3, border: 1 }

/** The size the list is drawn at far out, px of the diagram, or none where that would be larger than a card's name. */
export function farInsideFont(zoom: number): number | undefined {
  const font = farLabelFont(zoom)
  return font * zoom >= LEGIBLE_LABEL - 1e-9 ? font : undefined
}

/** What the card shows: the first `names` names and `more` counted, or only how many there are, or nothing. */
export type InsideForm = { names: number; more: number } | { count: number } | undefined

/** What the short form says: how many run inside. */
export const insideCount = (count: number) => `${count} inside`
/** What follows the names shown: how many more. */
export const insideMore = (more: number) => `+${more} more`

/**
 * What of the names fits a card's room at `font` px of the diagram: rows of boxes, wrapped to the
 * room's width as the list wraps them. `measure` gives a text's width in em of its font.
 */
export function insideForm(inside: readonly string[], font: number, room: { width: number; height: number }, measure: (text: string) => number): InsideForm {
  const box = (text: string) => (measure(text) + 2 * INSIDE_BOX.padX) * font + 2 * INSIDE_BOX.border
  const plain = (text: string) => (measure(text) + 2 * INSIDE_BOX.morePadX) * font
  const rowHeight = (INSIDE_BOX.line + 2 * INSIDE_BOX.padY) * font + 2 * INSIDE_BOX.border
  const gap = INSIDE_BOX.gap * font
  const fits = (widths: number[]) => {
    if (widths.some((width) => width > room.width)) return false
    let rows = 1
    let used = -gap
    for (const width of widths) {
      if (used + gap + width <= room.width) used += gap + width
      else {
        rows++
        used = width
      }
    }
    return rows * rowHeight + (rows - 1) * gap <= room.height
  }
  for (let names = Math.min(inside.length, INSIDE_SHOWN); names >= 1; names--) {
    const more = inside.length - names
    if (fits([...inside.slice(0, names).map(box), ...(more > 0 ? [plain(insideMore(more))] : [])])) return { names, more }
  }
  return fits([box(insideCount(inside.length))]) ? { count: inside.length } : undefined
}
