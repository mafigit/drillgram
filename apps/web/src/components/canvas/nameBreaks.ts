// Where a card's name may break besides its blanks (#62): where a word of a name written as one
// begins ("PerMinute|Tariff", "SMS|Gateway"), and after a hyphen, a dot, a slash or an underscore.
// The card (ObjectNode.vue) has a `<wbr>` there; the picture of a live canvas (scene/cardName.ts)
// and the core (packages/core src/text/name.rs) break it at the same places.

export const PIECE = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[-_./])(?=\S)/
