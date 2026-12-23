// The core's canvas build: its file and what starts it. A build that does not hold it (VITE_CORE_CANVAS,
// off in all that ships) takes `canvasFile.none.ts` in this place (vite.config.ts). Not from
// `@drillgram/core` itself, whose JavaScript is with what the page loads first.
export { loadCanvasCore } from '@drillgram/core/canvas'
export { default as canvasUrl } from '@drillgram/core/canvas.wasm?url'
