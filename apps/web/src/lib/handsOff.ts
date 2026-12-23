// When nobody is at it: work that would be felt under a hand, in a drag or while the view moves, but
// that nobody waits for, waits for that (coreCanvas.ts). A quiet moment of the browser does not say
// so: there is one between any two frames of a drag.

/** So long after the last touch, turn or key nobody is at it, ms. */
export const STILL = 300

/** What a hand does, wherever on the page. */
const DOES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchmove', 'wheel', 'keydown'] as const

/** Looks out from now on. What it gives resolves as soon as nobody is at it: whether that had to be waited for. */
export function handsOff(): () => Promise<boolean> {
  let last = -Infinity
  let held = false
  const waiting: (() => void)[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    clearTimeout(timer)
    if (held || waiting.length === 0) return
    const left = last + STILL - performance.now()
    if (left > 0) {
      timer = setTimeout(look, left)
      return
    }
    for (const goOn of waiting.splice(0)) goOn()
  }
  const does = (event: Event) => {
    last = performance.now()
    // Each says which buttons are down after it, a finger too: a pointer let go unheard is found out by the next.
    if (!(event instanceof PointerEvent)) return
    const was = held
    held = event.buttons !== 0
    if (was && !held) look()
  }
  for (const type of DOES) addEventListener(type, does, { capture: true, passive: true })
  return async () => {
    if (!held && performance.now() >= last + STILL) return false
    await new Promise<void>((resolve) => {
      waiting.push(resolve)
      look()
    })
    return true
  }
}
