import { part } from './partArriving'

/**
 * What is in "Access tokens" (J201), which nobody needs to open a diagram: it comes with the press that asks for it.
 * Throws `PartNotLoaded` where it does not come.
 */
export const accessTokens = part(async () => (await import('../components/AccessTokens.vue')).default)
