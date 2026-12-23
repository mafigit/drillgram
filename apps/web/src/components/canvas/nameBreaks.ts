// Where a card's name may break besides its blanks (#62): where a word of a name written as one
// begins ("PerMinute|Tariff", "SMS|Gateway"), and after a hyphen, a dot, a slash or an underscore.
// The card (ObjectNode.vue) has a `<wbr>` there; the picture of a live canvas (scene/cardName.ts)
// and the core (packages/core src/text/name.rs) break it at the same places.

export const PIECE = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[-_./])(?=\S)/

/** How far into its room a name at the top of a card starts, to be clear of the sign in the corner that opens the card. */
export const BESIDE_OPEN = 16
/**
 * Where a name so wide starts in its room, beside that sign: in the middle while that is clear of
 * it, else as far to the right as it must and as there is room, `spare` more on its right (what its
 * icons take on the left is free there). One that takes all its room, on a line or on more, stays.
 */
export const nameStart = (width: number, room: number, clear: number, spare: number) => Math.max((room - width) / 2, Math.min(clear, room - width + spare))
