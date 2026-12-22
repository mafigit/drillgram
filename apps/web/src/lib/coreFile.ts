// The core's small build: its file, whose name in a build carries its content's hash, and what
// starts it. A build that holds no core takes `coreFile.none.ts` in this place (vite.config.ts), so
// that nothing of the core is in it and packages/core need not be built.
export { loadSmallCore } from '@drillgram/core'
export { default as coreUrl } from '@drillgram/core/small.wasm?url'
