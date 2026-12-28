import { part } from './partArriving'

/**
 * What is in "Sync with git…" (gitDialog.ts), which nobody needs to open a diagram: it comes as the File menu is opened,
 * or with the press that needs it. Throws `PartNotLoaded` where it does not come.
 */
export const gitDialog = part(() => import('./gitDialog'))
