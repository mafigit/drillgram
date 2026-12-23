import { describe, expect, it } from 'vitest'
import type { Piece } from '../../../scene/picture'
import { HeldThings } from '../heldThings'
import type { Otherwise } from '../painter'

// What a hand holds of what stands over the painting (heldThings.ts): it goes with what is painted, and is as it was after.
const nothing: Otherwise = { moved: [], gone: [], put: [], pieces: [], arrowheads: [] }
const box = { x: 0, y: 0, width: 10, height: 10 }

function page() {
  const root = document.createElement('div')
  root.innerHTML = `
    <div data-for="frame:f" style="left: 1px; top: 2px; width: 300px; height: 200px;"></div>
    <svg><g data-for="line:l"><path class="canvas-line-hit" d="M0 0L9 9"/><rect class="canvas-label-hit" x="1" y="2" width="3" height="4"/><text class="canvas-label-words" x="1" y="5">says</text></g></svg>
    <div data-for="group:g" style="left: 5px; top: 5px; width: 400px; height: 300px;"><span></span><button class="canvas-frame-name" style="left: 6px; top: 7px; width: 50px; height: 20px;"></button></div>
    <div data-for="card:a" style="left: 10px; top: 20px; width: 220px; height: 120px;">A</div>`
  const of = (id: string) => root.querySelector<HTMLElement>(`[data-for="${id}"]`)!
  return { root, of, held: new HeldThings(root) }
}
const line: Piece = {
  id: 'line:l',
  of: 'line',
  box,
  items: [
    { type: 'path', d: 'M5 5L40 5' },
    { type: 'text', x: 20, y: 30, text: 'says', font: { size: 12 }, width: 24, part: 'label' },
  ],
} as Piece

describe('what stands over the painting, held', () => {
  it('goes as far as its piece does, a card and a line, and back', () => {
    const { root, of, held } = page()
    const before = root.innerHTML
    held.hold({ ...nothing, moved: [{ id: 'card:a', by: { x: 30, y: -4 }, box }, { id: 'line:l', by: { x: 30, y: -4 }, box }, { id: 'tether:none', by: { x: 1, y: 1 }, box }] })
    expect([of('card:a').style.transform, of('line:l').getAttribute('transform')]).toEqual(['translate(30px, -4px)', 'translate(30 -4)'])
    held.hold({ ...nothing, moved: [{ id: 'card:a', by: { x: 60, y: 0 }, box }] })
    expect([of('card:a').style.transform, of('line:l').hasAttribute('transform')]).toEqual(['translate(60px, 0px)', false])
    held.hold(undefined)
    expect(root.innerHTML).toBe(before)
  })

  it('is as large as its piece is now, a line where it runs now, and out of the way where that is gone', () => {
    const { root, of, held } = page()
    const before = root.innerHTML
    held.hold({ ...nothing, gone: [{ id: 'group:g' }], put: [{ id: 'line:l' }, { id: 'frame:f' }], pieces: [line, { id: 'frame:f', of: 'frame', box, rect: { x: 40, y: 2, width: 260, height: 200 }, items: [] } as Piece] })
    expect(of('frame:f').style).toMatchObject({ left: '40px', top: '2px', width: '260px', height: '200px' })
    expect(of('group:g').style.display).toBe('none')
    expect(of('line:l').querySelector('path')!.getAttribute('d')).toBe('M5 5L40 5')
    const label = of('line:l').querySelector('rect')!
    expect(['x', 'width'].map((name) => Number(label.getAttribute(name)))).toEqual([expect.any(Number), expect.any(Number)])
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(5)
    held.hold(undefined)
    expect(root.innerHTML).toBe(before)
    held.hold(undefined)
    expect(root.innerHTML).toBe(before)
  })

  it('is a frame around cards with its name where they are now, and what stands there the next time something is held', () => {
    const { of, held } = page()
    const text = { type: 'text', x: 70, y: 40, text: 'Shop', font: { size: 12 }, width: 30, part: 'title' }
    held.hold({ ...nothing, pieces: [{ id: 'group:g', of: 'group', box, rect: { x: 60, y: 20, width: 500, height: 400 }, items: [text] } as Piece] })
    expect(of('group:g').style).toMatchObject({ left: '60px', top: '20px', width: '500px', height: '400px' })
    // The name lies in its frame: its place is counted from there.
    const name = of('group:g').querySelector('button')!
    expect([name.style.left, name.style.width]).toEqual(['10px', '30px'])
    held.hold(undefined)
    expect([of('group:g').style.left, name.style.left, name.style.width]).toEqual(['5px', '6px', '50px'])
    // Written anew meanwhile, as its piece was.
    of('card:a').replaceWith(of('card:a').cloneNode(true))
    held.hold({ ...nothing, moved: [{ id: 'card:a', by: { x: 3, y: 0 }, box }] })
    expect(of('card:a').style.transform).toBe('translate(3px, 0px)')
  })
})
