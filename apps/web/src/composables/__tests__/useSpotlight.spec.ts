import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boxAround, onItsWay, useSpotlight } from '../useSpotlight'

/** An element of the page at a place of its own: jsdom lays nothing out. */
function laidOut(id: string, box: { x: number; y: number; width: number; height: number }, style = '') {
  const element = document.createElement('div')
  element.id = id
  element.setAttribute('style', style)
  element.getBoundingClientRect = () => ({ ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => box })
  document.body.append(element)
  return element
}

afterEach(() => document.body.replaceChildren())

describe('the light of the tour (J63)', () => {
  it('is around what is shown, not a part still hidden while it is placed: the bar over a card (#92)', () => {
    laidOut('card', { x: 100, y: 200, width: 120, height: 80 })
    const bar = laidOut('bar', { x: 0, y: 48, width: 446, height: 88 }, 'visibility: hidden')
    expect(boxAround(['#card', '#bar'])).toEqual({ x: 100, y: 200, width: 120, height: 80 })
    expect(onItsWay(['#card', '#bar'])).toBe(true)

    bar.setAttribute('style', '')
    expect(onItsWay(['#card', '#bar'])).toBe(false)
    expect(boxAround(['#card', '#bar'])).toEqual({ x: 0, y: 48, width: 446, height: 232 })
  })

  it('waits for nothing that is not there or not drawn at all', () => {
    laidOut('card', { x: 100, y: 200, width: 120, height: 80 })
    laidOut('bar', { x: 0, y: 0, width: 0, height: 0 }, 'display: none')
    expect(onItsWay(['#card', '#bar', '#gone'])).toBe(false)
  })

  it('takes, of a control in two places, the one shown ("Show me"), and waits for none hidden then', () => {
    laidOut('narrow', { x: 0, y: 0, width: 40, height: 40 }, 'visibility: hidden')
    laidOut('wide', { x: 300, y: 10, width: 80, height: 30 })
    const both = ['#narrow, #wide']
    expect(boxAround(both, true)).toEqual({ x: 300, y: 10, width: 80, height: 30 })
    expect(onItsWay(both, true)).toBe(false)
  })
})

it('looks after what the light is on frame by frame while there is a light, and asks for no frame without one', async () => {
  let asked = 0
  let draw: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (then: FrameRequestCallback) => (asked++, (draw = then), asked))
  vi.stubGlobal('cancelAnimationFrame', () => (draw = undefined))
  const frame = () => draw?.(performance.now())
  const scope = effectScope()
  const active = ref(false)
  laidOut('lit', { x: 10, y: 20, width: 30, height: 40 })
  const { light } = scope.run(() => useSpotlight({ target: ['#lit'], active }))!
  await nextTick()
  expect(asked).toBe(0)

  active.value = true
  await nextTick()
  frame()
  frame()
  expect(light.value).toMatchObject({ width: '42px', height: '52px' })
  expect(asked).toBe(3)

  active.value = false
  await nextTick()
  expect(draw).toBeUndefined()
  expect(asked).toBe(3)
  scope.stop()
  vi.unstubAllGlobals()
})
