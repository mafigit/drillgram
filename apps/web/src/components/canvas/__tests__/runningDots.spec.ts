import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MANY, PERIOD, RunningDots, stretchesOf } from '../runningDots'
import { routePath } from '../routePath'

// The dots that run along the lines of what is selected are strips over the painting that the browser
// moves by itself: a straight piece of the line each.
const straight = (list: ReturnType<typeof stretchesOf>) => list?.map(({ x, y, length, turn, from }) => [x, y, length, turn, from].map((value) => Math.round(value * 10) / 10))

describe('the straight pieces of a line', () => {
  it('are its own, each with how far along the line it begins', () => {
    expect(straight(stretchesOf('M 10 20 L 110 20', []))).toEqual([[10, 20, 100, 0, 0]])
    expect(straight(stretchesOf('M 0 0 L 0 30 L -40 30', []))).toEqual([[0, 0, 30, 90, 0], [0, 30, 40, 180, 30]])
  })

  it('go round a bend in two short ones, no further off the line than a dot is wide', () => {
    const bent = stretchesOf(routePath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }]).path, [])!
    expect(bent.map(({ turn }) => Math.round(turn))).toEqual([0, 18, 72, 90])
    expect(bent[1]!.length).toBeLessThan(8)
    // One begins where the one before ends.
    for (const [at, { x, y, from }] of bent.entries()) {
      const before = bent[at - 1]
      if (!before) continue
      const angle = (before.turn * Math.PI) / 180
      expect(Math.hypot(before.x + before.length * Math.cos(angle) - x, before.y + before.length * Math.sin(angle) - y)).toBeLessThan(0.001)
      expect(from).toBeCloseTo(before.from + before.length)
    }
  })

  it('leave out what lies over the line: its label, a card', () => {
    const label = { x: 40, y: -10, width: 20, height: 20 }
    expect(straight(stretchesOf('M 0 0 L 100 0', [label]))).toEqual([[0, 0, 40, 0, 0], [60, 0, 40, 0, 60]])
    expect(straight(stretchesOf('M 100 0 L 0 0', [label]))).toEqual([[100, 0, 40, 180, 0], [40, 0, 40, 180, 60]])
    expect(straight(stretchesOf('M 0 0 L 100 0', [label, { x: 90, y: -5, width: 50, height: 10 }, { x: 0, y: 5, width: 100, height: 9 }]))).toEqual([[0, 0, 40, 0, 0], [60, 0, 30, 0, 60]])
    expect(stretchesOf('M 45 0 L 55 0', [label])).toEqual([])
    // What is beside it takes nothing of it.
    expect(straight(stretchesOf('M 0 0 L 100 0', [{ x: 70, y: 5, width: 10, height: 9 }]))).toEqual([[0, 0, 100, 0, 0]])
    // A card the line only comes to takes nothing of it.
    expect(straight(stretchesOf('M 0 0 L 100 0', [{ x: 100, y: -50, width: 80, height: 100 }]))).toEqual([[0, 0, 100, 0, 0]])
  })

  it('are none of a line that is no row of straight ones and bends', () => {
    expect(stretchesOf('M 0 0 C 1 1 2 2 3 3', [])).toBeUndefined()
    expect(stretchesOf('M 0 0 L 5 5 Z', [])).toBeUndefined()
    expect(stretchesOf('M 0 0', [])).toEqual([])
  })
})

describe('the dots that run', () => {
  let host: HTMLElement
  let dots: RunningDots
  const line = (d = 'M 0 0 L 100 0') => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    element.innerHTML = `<path d="${d}" />`
    return element
  }
  const running = () => [...host.children].map((one) => one.getAttribute('data-runs'))
  beforeEach(() => {
    host = document.createElement('div')
    dots = new RunningDots(host)
  })
  afterEach(() => host.remove())

  it('go along the lines there are, and are made anew for one that is painted anew only', () => {
    const [a, b] = [line(), line()]
    dots.run([{ id: 'a', element: a, over: () => [] }, { id: 'b', element: b, over: () => [] }])
    expect(running()).toEqual(['a', 'b'])
    expect([a, b].map((one) => one.classList.contains('is-running'))).toEqual([true, true])
    const [first] = host.children
    const again = line('M 0 0 L 0 50')
    dots.run([{ id: 'a', element: a, over: () => { throw new Error('asked again') } }, { id: 'b', element: again, over: () => [] }])
    expect(host.children[0]).toBe(first)
    expect(running()).toEqual(['a', 'b'])
    expect(again.classList.contains('is-running')).toBe(true)
    dots.run([{ id: 'b', element: again, over: () => [] }])
    expect(running()).toEqual(['b'])
    expect(a.classList.contains('is-running')).toBe(false)
    dots.run([])
    expect(running()).toEqual([])
  })

  it('follow each other across the pieces of a line', () => {
    dots.run([{ id: 'a', element: line('M 0 0 L 50 0 L 50 50'), over: () => [] }])
    const places = [...host.querySelectorAll<HTMLElement>('.canvas-dots')].map((strip) => parseFloat(strip.style.backgroundPositionX))
    // A dot is in the middle of its tile: where one stands at 0 along the line, the next piece has one at a whole number of them.
    const dotAt = (place: number, from: number) => (((from + place + PERIOD / 2) % PERIOD) + PERIOD) % PERIOD
    expect(places).toHaveLength(2)
    for (const [at, place] of places.entries()) expect(Math.min(dotAt(place, at * 50), PERIOD - dotAt(place, at * 50))).toBeLessThan(0.02)
  })

  it('stand where there are many lines, and where one is no row of straight pieces', () => {
    const many = Array.from({ length: MANY + 1 }, (_, at) => ({ id: String(at), element: line(), over: () => [] }))
    dots.run(many)
    expect(running()).toEqual([])
    dots.run(many.slice(1))
    expect(running()).toHaveLength(MANY)
    const curved = line('M 0 0 C 1 1 2 2 3 3')
    dots.run([{ id: 'c', element: curved, over: () => [] }])
    expect(running()).toEqual([])
    expect(curved.classList.contains('is-running')).toBe(false)
  })
})
