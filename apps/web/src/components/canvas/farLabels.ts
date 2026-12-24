import type { Box } from './geometry'
import { Placing, LIT_LABEL, airOf, boxOfPlace as boxOf, groundOf, outOfTheWay as clearOfLit, pointedOn, roomOf, wholeOrShort, wordsOf } from './labelPlaces'
import type { FarLabel, FarLabelInput, Ground, Placed } from './labelPlaces'
import { exactLabelSize } from './labelSize'

// The labels of lines far out, measured by the page: where each goes labelPlaces.ts says. The canvas
// has them placed for the whole diagram (scene/farPlaces.ts); these are what the core's rules for the
// labels in sight are checked beside (packages/core js/__tests__/canvas.spec.ts).

export { FAR_NAME_MOST, LEGIBLE_LABEL, LIT_LABEL, airOf, farLabelFont, litLabelFont, shortLabel, wordsOf } from './labelPlaces'
export type { FarLabel, FarLabelInput, Placed } from './labelPlaces'

/** A label's own size, px of the diagram (labelSize.ts). */
const LABEL_FONT = 12

/** The box a label placed at `font` px of the diagram takes. */
export const boxOfPlace = (place: FarLabel, font: number): Box => boxOf(place, font, exactLabelSize)

function placeAll(labels: readonly FarLabelInput[], textsOf: (label: FarLabelInput) => string[], ground: Ground): Placed {
  const placing = new Placing(labels, textsOf, ground)
  placing.on()
  const { places, waiting } = placing
  return { places, waiting }
}

/**
 * Far out, the labels of the whole view drawn at `font` px of the diagram (#77): each says its
 * words without the technology, where it finds room (`placeLabel`), on no obstacle (the cards
 * and the names of frames), on no other label and inside `room`, what a fit shows, or in the air
 * the fit leaves round it (`airOf`). One without room waits, as near in its line says it while
 * it is pointed at. Nothing where they are drawn at their own size.
 */
export function farLabels({ labels, obstacles, room, font, within }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; within?: Box }): Placed | undefined {
  if (font <= LABEL_FONT) return undefined
  return placeAll(labels, (label) => [wordsOf(label.text)], groundOf(labels, { obstacles, rooms: [roomOf(room, airOf(font), within)], font, sizeOf: exactLabelSize }))
}

/**
 * Far out, the labels of a selected card's lines (#69), drawn at `font` px of the diagram
 * (`litLabelFont`): each where `placeLabel` finds room for it, whole or in its short form, on
 * no card, no frame's name and no other of them; one that finds none waits.
 */
export function litLabels({ labels, obstacles, room, font, within }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; within?: Box }): Placed {
  return placeAll(labels, wholeOrShort, groundOf(labels, { obstacles, rooms: [roomOf(room, airOf(font, LIT_LABEL), within)], font, sizeOf: exactLabelSize }))
}

/**
 * The labels of the whole view (`farLabels`) that stay while a card is selected: those a selected
 * card's (`litLabels`) are not in the way of, nor show themselves.
 */
export const outOfTheWay = (far: { font: number; places: ReadonlyMap<string, FarLabel> }, lit: { font: number; places: ReadonlyMap<string, FarLabel> }) => clearOfLit(far, lit, exactLabelSize)

/**
 * Far out, the label of a line pointed at or chosen (#79), drawn at `font` px of the diagram as a
 * selected card's: whole, else its words, where it finds room clear of the cards and names, of
 * the labels `taken` where it can, else over them (it is on top while pointed at). `lines` are
 * the other lines it keeps off where it can. Nothing where it has no room at all.
 */
export function pointedLabel({ label, lines = [], obstacles, room, font, taken = [], within }: { label: FarLabelInput; lines?: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; taken?: readonly Box[]; within?: Box }): FarLabel | undefined {
  return pointedOn(label, groundOf([label, ...lines.filter((line) => line.id !== label.id)], { obstacles, rooms: [roomOf(room, airOf(font, LIT_LABEL), within)], font, sizeOf: exactLabelSize }), taken)
}
