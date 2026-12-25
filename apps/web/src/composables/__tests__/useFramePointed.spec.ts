import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { EffectScope } from 'vue'
import { useFramePointed } from '../useFramePointed'

// The frame a mouse or a pen points at shows its × (J151): it is found by where the frames lie, which
// has the browser lay the diagram out.
describe('the frame that is pointed at', () => {
  let scope: EffectScope
  const canvas = document.createElement('div')
  /** How often it was asked where a frame lies. */
  let asked = 0
  beforeEach(() => {
    scope = effectScope()
    asked = 0
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    canvas.innerHTML = '<div data-frame="outer"></div><div data-frame="inner"><button>Shop</button></div>'
    const lie = { outer: new DOMRect(0, 0, 400, 400), inner: new DOMRect(100, 100, 100, 100) }
    for (const frame of canvas.querySelectorAll<HTMLElement>('[data-frame]')) frame.getBoundingClientRect = () => (asked++, lie[frame.dataset.frame as keyof typeof lie])
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  function pointing(any = true) {
    const { pointed, move, leave } = scope.run(() => useFramePointed(() => any))!
    const to = (x: number, y: number, more: PointerEventInit = {}, on: Element = canvas) => {
      const event = new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true, ...more })
      canvas.addEventListener('pointermove', move, { once: true })
      on.dispatchEvent(event)
      vi.advanceTimersToNextFrame()
      return pointed.value
    }
    return { to, leave, pointed }
  }

  it('is the innermost around the pointer, or the one whose name it is on', () => {
    const { to, leave, pointed } = pointing()
    expect([to(150, 150), to(20, 20), to(900, 20)]).toEqual(['inner', 'outer', undefined])
    expect(to(900, 20, {}, canvas.querySelector('button')!)).toBe('inner')
    leave()
    expect(pointed.value).toBeUndefined()
  })

  it('is not looked for under a finger, nor where there is no frame', () => {
    expect(pointing().to(150, 150, { pointerType: 'touch' })).toBeUndefined()
    expect(pointing(false).to(150, 150)).toBeUndefined()
    expect(asked).toBe(0)
  })

  it('stays the one it was while a button is held: a card in the hand has no frame looked for with each of its steps', () => {
    const { to } = pointing()
    to(150, 150)
    asked = 0
    expect([to(20, 20, { buttons: 1 }), to(900, 20, { buttons: 1 })]).toEqual(['inner', 'inner'])
    expect(asked).toBe(0)
    expect(to(20, 20)).toBe('outer')
  })
})
