// In the place of `canvasFile.ts` in the viewer, which does not hold the core's canvas build (vite.config.ts): nothing asks for it.
export const canvasUrl = ''
export const loadCanvasCore = (): Promise<never> => Promise.reject(new Error('This build does not hold what draws a canvas on the core.'))
