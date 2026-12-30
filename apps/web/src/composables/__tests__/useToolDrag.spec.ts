import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onToolDrop, startToolDrag } from '../useToolDrag'

// A shape dragged from the toolbar (useToolDrag.ts): the click the drag ends with presses nothing, and no other
// click is kept from anything, however late a busy page's timers come: here none comes.
let dropped: ReturnType<typeof vi.fn>
let off: () => void
const button = document.body.appendChild(document.createElement('button'))
const pressed = vi.fn()
button.addEventListener('click', pressed)
beforeEach(() => {
  vi.useFakeTimers()
  dropped = vi.fn()
  off = onToolDrop(dropped as never)
  pressed.mockClear()
  startToolDrag('box', { button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 } as PointerEvent)
  for (const [type, clientX] of [['pointermove', 50], ['pointerup', 60]] as const) window.dispatchEvent(new MouseEvent(type, { clientX }))
  expect(dropped).toHaveBeenCalledWith('box', { x: 60, y: 0 })
})
afterEach(() => {
  off()
  vi.runAllTimers()
  vi.useRealTimers()
})

it('keeps the click it ends with from pressing anything, and only that', () => {
  button.click()
  expect(pressed).not.toHaveBeenCalled()
  button.click()
  expect(pressed).toHaveBeenCalledOnce()
})

// Let go of outside the window, the browser says no click.
it.each(['pointerdown', 'keydown'])('leaves the next press its click where the drag ended with none: %s', (press) => {
  window.dispatchEvent(new Event(press))
  button.click()
  expect(pressed).toHaveBeenCalledOnce()
})
