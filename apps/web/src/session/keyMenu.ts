import { ELEMENT_KINDS } from '@drillgram/model'
import { KIND_ABOUT } from '../components/canvas/kinds'
import type { KeyEntry } from '../export/key'

// What the key asks and says where an entry's meaning is written (J92): what C4 means by a kind stands
// there before any words of the workspace's own, which replace it. The core says the same
// (`session_editor`, packages/core/src/session/shape_menus.rs), for the native apps.

/** What C4 means by an entry's kind; nothing of a plain box, a colour, a line. */
export const keyAbout = ({ sign }: KeyEntry): string | undefined => (sign.type === 'kind' && sign.kind !== 'box' ? KIND_ABOUT[sign.kind] : undefined)

/** What the empty field asks for any other entry. */
const KEY_ASKS = 'What it means'

/** What stands in the empty field of an entry's meaning. */
export const keyPlaceholder = (entry: KeyEntry): string => keyAbout(entry) ?? KEY_ASKS

/** The same for every entry there can be: `about` by the ids of those that have it, `asks` for the rest. */
export const keyMenu = (): { about: Record<string, string>; asks: string } => ({
  about: Object.fromEntries(ELEMENT_KINDS.filter((kind) => kind !== 'box').map((kind) => [`kind:${kind}`, KIND_ABOUT[kind]])),
  asks: KEY_ASKS,
})
