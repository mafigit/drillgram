import type { CanvasCore } from '@drillgram/core'
import type { Pace } from '@drillgram/core/workspaceLog'
import { canvasUrl, loadCanvasCore } from '@/lib/canvasFile'
import { afterDrawn } from './afterFirstLoad'
import { arriving } from './coreArriving'
import { handsOff } from './handsOff'
import type { OnCanvas } from './onCanvas'

// The core's canvas build as the app loads it (VITE_CORE_CANVAS, #119): what a page needs of the core
// to draw a diagram and to edit on it. It is more than twice the small build (core.ts), so nothing
// waits for it: the page draws as it does without, and then this comes, for a canvas to take its
// picture and its session from (`core.pictures`, `core.sessions`). Where the log of the open
// workspace is a core's (VITE_CORE_LOG), it goes on in this one then, and both are of the log itself
// (onCanvas.ts). The canvas that paints its picture takes both (components/canvas/PaintedCanvas.vue).

// Behind whatever else the page still fetches. One that breaks is asked nothing more: the next
// diagram opened gets a new one.
const canvas = arriving(
  canvasUrl,
  async (file) => {
    const core = await loadCanvasCore(file)
    core.onBroken(canvas.drop)
    return core
  },
  'low',
)

/** How far it is. `failed`: the page goes on drawing by itself; the next diagram opened asks for it again. */
export const canvasState = canvas.state

/** The core for a canvas, once it is there, as `coreThere` gives the small one. */
export const canvasThere: () => Promise<CanvasCore> = canvas.there

/**
 * Without a network it is not to be had where no diagram is edited by it: then it is not in the offline
 * copy (vite.config.ts), and asked for all the same it would be an error on the console. Who needs it
 * asks `canvasThere`, which does not wait for this.
 */
async function network(): Promise<void> {
  if (import.meta.env.VITE_DISPLAY_CANVAS === '1') return
  while (!navigator.onLine) await new Promise((resolve) => addEventListener('online', resolve, { once: true }))
}

/** A quiet moment of the browser; Safari says none. */
const idle = () => new Promise<void>((resolve) => ('requestIdleCallback' in window ? requestIdleCallback(() => resolve(), { timeout: 500 }) : setTimeout(resolve, 16)))

/** From before that core is there: a card taken up while it came is in the hand still. */
const hands = handsOff()

/**
 * A log moves in the page's quiet moments, in stretches that fit in a frame beside drawing it. But
 * one entry is one stretch, and a workspace brought in whole is one entry: with 2,000 boxes some
 * 100 ms, felt in a drag. So it moves only while nobody is at the page.
 */
function pace(): Pace {
  return {
    now: () => performance.now(),
    most: 8,
    async pause() {
      do await idle()
      while (await hands())
    },
  }
}

/**
 * Has it come once the diagram the page shows is drawn, and the workspace's log go on in it
 * (`log`: none where that is not a core's). One that does not come is nobody's trouble.
 */
export async function startCanvas(log?: OnCanvas): Promise<void> {
  if (import.meta.env.VITE_DISPLAY_CANVAS === '1') await log?.drawn
  await afterDrawn()
  await network()
  let core: CanvasCore
  try {
    core = await canvasThere()
  } catch {
    return log?.stay()
  }
  await log?.moveTo(core, pace())
}
