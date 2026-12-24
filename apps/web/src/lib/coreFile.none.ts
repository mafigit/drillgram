// In the place of `coreFile.ts` in the viewer, which holds no core (vite.config.ts): nothing asks for it.
export const coreUrl = ''
export const loadSmallCore = (): Promise<never> => Promise.reject(new Error('This build holds no core.'))
export class ChangeRefused extends Error {}
export class CoreBroken extends Error {}
export class LogUnreadable extends Error {}
export const CoreLog = { open: (): Promise<never> => Promise.reject(new Error('This build holds no core.')) }
