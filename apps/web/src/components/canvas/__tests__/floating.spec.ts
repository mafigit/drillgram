import { describe, expect, it } from 'vitest'
import { placeFloating, placeRing } from '../floating'

const WINDOW = { width: 1280, height: 800 }

describe('a panel that floats by a point', () => {
  it('stands beside the point it was asked for at', () => {
    expect(placeFloating('tags', { x: 400, y: 300 }, WINDOW)).toEqual({ left: 408, top: 260 })
    expect(placeFloating('icons', { x: 400, y: 300 }, WINDOW)).toEqual({ left: 408, top: 260 })
    expect(placeFloating('adding', { x: 400, y: 300 }, WINDOW)).toEqual({ left: 230, top: 272 })
    expect(placeFloating('group', { x: 400, y: 300 }, WINDOW)).toEqual({ left: 400, top: 312 })
    expect(placeFloating('comment', { x: 400, y: 300 }, WINDOW)).toEqual({ left: 412, top: 292 })
  })

  it('stays in the window where the point is by its edge, and starts at its top left where it is larger', () => {
    expect(placeFloating('icons', { x: 1270, y: 790 }, WINDOW)).toEqual({ left: 1280 - 360 - 8, top: 800 - 430 - 8 })
    expect(placeFloating('adding', { x: 3, y: 3 }, WINDOW)).toEqual({ left: 8, top: 8 })
    expect(placeFloating('comment', { x: 1270, y: 790 }, WINDOW)).toEqual({ left: 1280 - 336 - 16, top: 440 })
    expect(placeFloating('group', { x: 200, y: 200 }, { width: 280, height: 300 })).toEqual({ left: 8, top: 8 })
  })
})

describe('the ring of the quick menu', () => {
  it('has its buttons evenly around the pointer, the first at the top', () => {
    const { centre, buttons } = placeRing(4, { x: 600, y: 400 }, WINDOW)
    expect(centre).toEqual({ x: 600, y: 400 })
    expect(buttons.map(({ x, y }) => [x + 0, y + 0])).toEqual([[0, -76], [76, 0], [0, 76], [-76, 0]])
  })

  it('is wider with more buttons, and comes in from the window’s edges as far as it needs', () => {
    const { centre, buttons } = placeRing(10, { x: 4, y: 796 }, WINDOW)
    expect(buttons[0]).toEqual({ x: 0, y: -170 })
    expect(centre).toEqual({ x: 226, y: 800 - 226 })
    // A window with no room for it: its middle as far in as from the first edge.
    expect(placeRing(10, { x: 300, y: 300 }, { width: 320, height: 320 }).centre).toEqual({ x: 226, y: 226 })
  })

  it('without buttons is none', () => {
    expect(placeRing(0, { x: 600, y: 400 }, WINDOW).buttons).toEqual([])
  })
})
