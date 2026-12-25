import { onScopeDispose, ref } from 'vue'
import type { Ref } from 'vue'

/**
 * The frame under a mouse or a pen: the one whose name or button it is on (a name can stand above
 * its frame), else the innermost around it. A frame lets the pointer through to the canvas, so it
 * is found by where the pointer is. Not while a button is held: that has the browser lay a diagram
 * that changes with each step of the hand out once more. `any`: whether there is a frame.
 */
export function useFramePointed(any: () => boolean): { pointed: Ref<string | undefined>; move: (event: PointerEvent) => void; leave: () => void } {
  const pointed = ref<string>()
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }
  function move(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons !== 0 || !any()) return
    const own = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-frame]')?.dataset.frame : undefined
    if (own !== undefined) {
      stop()
      pointed.value = own
      return
    }
    if (frame !== 0) return
    const [canvas, x, y] = [event.currentTarget as HTMLElement, event.clientX, event.clientY]
    frame = requestAnimationFrame(() => {
      frame = 0
      let found: { id?: string; area: number } = { area: Infinity }
      for (const one of canvas.querySelectorAll<HTMLElement>('[data-frame]')) {
        const box = one.getBoundingClientRect()
        const area = box.width * box.height
        if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && area < found.area) found = { id: one.dataset.frame, area }
      }
      pointed.value = found.id
    })
  }
  function leave() {
    stop()
    pointed.value = undefined
  }
  onScopeDispose(stop)
  return { pointed, move, leave }
}
