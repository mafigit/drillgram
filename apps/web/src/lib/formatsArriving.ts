import { part } from './partArriving'

/**
 * What reads and writes the formats of other tools (otherFormats.ts): 80 kB of the page with gzip that nobody needs
 * to open a diagram. It comes behind all a diagram needs (pages/OpenWorkspace.vue), when the File menu is opened, so that
 * it is there once a format is chosen, or with whatever needs it first. Throws `PartNotLoaded` where it does not come.
 */
export const otherFormats = part(() => import('./otherFormats'))
