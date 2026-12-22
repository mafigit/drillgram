// In the place of `coreFile.ts` in a build that holds no core (vite.config.ts): nothing asks for it.
export const coreUrl = ''
export const loadSmallCore = (): Promise<never> => Promise.reject(new Error('This build holds no core.'))
