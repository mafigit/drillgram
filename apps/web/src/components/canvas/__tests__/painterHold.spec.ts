import { describe, expect, it, vi } from 'vitest'
import type { Arrowhead } from '../../../scene/display'
import type { Box, Piece } from '../../../scene/picture'
import { PagePicture } from '../livePicture'
import { Painter } from '../painter'
import type { Otherwise } from '../painter'

// Cards of a picture held by a hand (`Painter.hold`): what the core says is otherwise is painted over
// the picture for a while, and looks as if the whole were painted so.
const NS = 'http://www.w3.org/2000/svg'
const pen = { colour: String, marker: () => 'arrow', icon: () => undefined }
const canvas = { width: 1000, height: 800 }
const piece = (id: string, x: number, y: number, look = 'as it is', width = 100, height = 60): Piece => ({ id, of: 'card', box: { x, y, width, height }, items: [{ type: 'text', x, y, text: `${id} ${look}`, font: { size: 15 }, width: 60 }] })

function painter(pieces: readonly Piece[], camera = { x: 0, y: 0, zoom: 1 }) {
  const host = document.createElementNS(NS, 'svg')
  const picture = new PagePicture()
  const it = new Painter(host, pen, picture)
  picture.show({ title: '', credits: [], arrowheads: [] as Arrowhead[], pieces })
  it.show()
  it.look(camera, canvas)
  return { host, it }
}
/** What is seen in the page, from back to front: which, where it was put, and what it says. */
const seen = (host: Element) =>
  [...host.children].filter((child) => child.getAttribute('display') !== 'none').map((child) => `${child.getAttribute('data-piece')} ${child.getAttribute('transform') ?? ''} ${child.textContent}`)
const nothing: Otherwise = { moved: [], gone: [], put: [], pieces: [], arrowheads: [] }
const moved = (one: Piece, x: number, y: number) => ({ id: one.id, by: { x, y }, box: { ...one.box, x: one.box.x + x, y: one.box.y + y } })

/** Numbers from 0 to `below`, the same for a seed. */
function drawsOf(seed: number): (below: number) => number {
  let a = seed >>> 0
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}
/** Whether a box shows in the window. */
const onScreen = ({ x, y, width, height }: Box, camera: { x: number; y: number; zoom: number }) =>
  x * camera.zoom + camera.x < canvas.width && (x + width) * camera.zoom + camera.x > 0 && y * camera.zoom + camera.y < canvas.height && (y + height) * camera.zoom + camera.y > 0

describe('the painter, while cards are held', () => {
  it('moves what goes along, hides what is gone, paints what is another one in its place, and has all back', () => {
    const [a, b, c, d] = [piece('a', 0, 0), piece('b', 100, 0), piece('c', 200, 0), piece('d', 300, 0)]
    const { it, host } = painter([a, b, c, d])
    const before = host.innerHTML
    it.hold({ ...nothing, moved: [moved(a, 30, 10)], gone: [{ id: 'd' }], put: [{ id: 'b' }, { id: 'new', after: 'b' }], pieces: [piece('b', 100, 0, 'longer'), piece('new', 120, 0)] })
    expect(seen(host)).toEqual(['a translate(30 10) a as it is', 'b  b longer', 'new  new as it is', 'c  c as it is'])
    // Said against the picture: what is not said any more is as it was.
    it.hold({ ...nothing, moved: [moved(b, 5, 5)] })
    expect(seen(host)).toEqual(['a  a as it is', 'b translate(5 5) b as it is', 'c  c as it is', 'd  d as it is'])
    it.hold(undefined)
    expect(host.innerHTML).toBe(before)
  })

  it('brings what comes from out of sight, and leaves it with its picture as the view goes there', () => {
    const far = piece('far', 9000, 0)
    const { it, host } = painter([piece('a', 0, 0), far, piece('z', 100, 0)])
    it.hold({ ...nothing, moved: [moved(far, -8950, 0)] })
    expect(seen(host)).toEqual(['a  a as it is', 'far translate(-8950 0) far as it is', 'z  z as it is'])
    it.look({ x: -8900, y: 0, zoom: 1 }, canvas)
    expect([...host.children].filter((child) => child.getAttribute('data-piece') === 'far')).toHaveLength(1)
    it.hold(undefined)
    expect(seen(host)).toEqual(['far  far as it is'])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(seen(host)).toEqual(['a  a as it is', 'z  z as it is'])
  })

  it('brings what paints in sight only as it is drawn far out, larger than near: a name over its frame, a long one beside its port', () => {
    // A tile ends 1,536 px down at this zoom, and one 1,536 px to the right.
    const zoom = 0.35
    const larger = (one: Piece): Piece => ({ ...one, box: { x: one.box.x - one.box.width, y: one.box.y - 60, width: 2 * one.box.width, height: one.box.height + 60 } })
    const [under, beside, off] = [piece('under', 0, 5000), piece('beside', 5000, 0, 'as it is', 300), piece('off', 5000, 5000)]
    const pieces = [piece('a', 0, 0), under, beside, off]
    const host = document.createElementNS(NS, 'svg')
    const picture = new PagePicture()
    picture.show({ title: '', credits: [], arrowheads: [] as Arrowhead[], pieces })
    vi.spyOn(picture, 'only').mockImplementation((ids) => pieces.filter(({ id }) => ids.includes(id)).map(larger))
    const it = new Painter(host, pen, picture)
    it.show()
    it.look({ x: 0, y: 0, zoom }, { width: 500, height: 500 })
    it.hold({ ...nothing, moved: [moved(under, 0, -3450), moved(beside, -3250, 0), moved(off, -3000, -3000)] })
    expect(seen(host)).toEqual(['a  a as it is', 'under translate(0 -3450) under as it is', 'beside translate(-3250 0) beside as it is'])
  })

  it('has what is painted only some frames later where it is held, too', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    try {
      // More than one frame paints, beside the window and in its tiles.
      const pieces = Array.from({ length: 200 }, (_, at) => piece(String(at), 1010, at))
      const { it, host } = painter(pieces)
      it.hold({ ...nothing, moved: pieces.map((one) => moved(one, 5, 0)) })
      vi.runAllTimers()
      expect(seen(host)).toEqual(pieces.map(({ id }) => `${id} translate(5 0) ${id} as it is`))
    } finally {
      vi.useRealTimers()
    }
  })

  it('looks as the whole painted so, whatever is held and wherever the view goes', () => {
    let compared = 0
    for (let seed = 1; seed <= 60; seed++) {
      const draw = drawsOf(seed)
      const pieces = Array.from({ length: 5 + draw(40) }, (_, at) => piece(String(at), draw(3000) - 500, draw(2400) - 400))
      let camera = { x: 0, y: 0, zoom: 1 }
      const { it, host } = painter(pieces, camera)
      let now: Otherwise | undefined
      for (let step = 0; step < 12; step++) {
        const which = draw(5)
        if (which < 2) {
          camera = { x: draw(2400) - 1800, y: draw(1800) - 1400, zoom: draw(4) === 0 ? 0.7 : 1 }
          it.look(camera, canvas)
        } else {
          const fate = new Map(pieces.map(({ id }) => [id, draw(8)]))
          const put = pieces.filter(({ id }) => fate.get(id) === 2)
          const fresh = Array.from({ length: draw(3) }, (_, at) => ({ piece: piece(`new${at}`, draw(1500), draw(1000)), under: draw(5) === 0 ? undefined : pieces[draw(pieces.length)]! }))
          // Two new ones over the same piece: the core says the second lies over the first.
          const lowest = fresh.filter(({ under }, at) => fresh.findIndex((other) => other.under === under) === at)
          now =
            which === 4
              ? undefined
              : {
                  arrowheads: [],
                  moved: pieces.filter(({ id }) => fate.get(id) === 0).map((one) => moved(one, draw(1200) - 600, draw(900) - 450)),
                  gone: pieces.filter(({ id }) => fate.get(id) === 1).map(({ id }) => ({ id })),
                  put: [...put.map(({ id }) => ({ id })), ...lowest.map(({ piece: { id }, under }) => ({ id, ...(under && { after: under.id }) }))],
                  pieces: [...put.map(({ id, box }) => piece(id, box.x + 7, box.y, 'another')), ...lowest.map((one) => one.piece)],
                }
          it.hold(now)
        }
        // The whole of it, laid out as it is meant.
        const [by, gone, other] = [new Map(now?.moved.map((one) => [one.id, one])), new Set(now?.gone.map(({ id }) => id)), new Map(now?.pieces.map((one) => [one.id, one]))]
        const above = (under?: string) => (now?.put ?? []).filter(({ id, after }) => id.startsWith('new') && after === under).map(({ id }) => other.get(id)!)
        const whole = [
          ...above(),
          ...pieces.flatMap((one) => [...(gone.has(one.id) ? [] : [other.get(one.id) ?? one]), ...above(one.id)]),
        ]
        const expected = whole
          .map((one) => ({ one, far: by.get(one.id) }))
          .filter(({ one, far }) => onScreen(far?.box ?? one.box, camera))
          .map(({ one, far }) => `${one.id} ${far ? `translate(${far.by.x} ${far.by.y})` : ''} ${one.id} ${other.has(one.id) && !one.id.startsWith('new') ? 'another' : 'as it is'}`)
        // The tiles reach further than the window: what is only in them is not looked at.
        const wanted = new Set(expected)
        const shown = seen(host)
        expect(shown.filter((one) => wanted.has(one)), `seed ${seed}, step ${step}`).toEqual(expected)
        expect(new Set(shown.map((one) => one.split(' ')[0])).size, `seed ${seed}, step ${step}: each once`).toBe(shown.length)
        compared += expected.length
      }
    }
    expect(compared).toBeGreaterThan(2000)
  })
})
