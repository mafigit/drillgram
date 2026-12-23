import type { CanvasCore } from '@drillgram/core'
import { canvasUrl, loadCanvasCore } from '@/lib/canvasFile'
import { afterDrawn } from './afterFirstLoad'
import { arriving } from './coreArriving'

// The core's canvas build as the app loads it (VITE_CORE_CANVAS, #119): what a page needs of the core
// to draw a diagram and to edit on it. It is more than twice the small build (core.ts), so nothing
// waits for it: the page draws as it does without, and then this comes, for a canvas to take its
// picture and its session from (`core.pictures`, `core.sessions`). Nobody takes it yet.

// Behind whatever else the page still fetches.
const canvas = arriving(canvasUrl, loadCanvasCore, 'low')

/** How far it is. `failed`: the page goes on drawing by itself; the next diagram opened asks for it again. */
export const canvasState = canvas.state

/** The core for a canvas, once it is there, as `coreThere` gives the small one. */
export const canvasThere: () => Promise<CanvasCore> = canvas.there

/**
 * Without a network it is not to be had: it is not in the offline copy, whose files have a limit it
 * passes, and asked for all the same it would be an error on the console. Who needs it asks
 * `canvasThere`, which does not wait for this.
 */
async function network(): Promise<void> {
  while (!navigator.onLine) await new Promise((resolve) => addEventListener('online', resolve, { once: true }))
}

/** Has it come once the diagram the page shows is drawn. One that does not come is nobody's trouble. */
export async function startCanvas(): Promise<void> {
  await afterDrawn()
  await network()
  await canvasThere().catch(() => {})
}
