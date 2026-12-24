import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PagePicture } from '../livePicture'
import type { LivePicture } from '../livePicture'
import { Painter, pageColour } from '../painter'
import type { RunningDots, Runs } from '../runningDots'
import type { Arrowhead, DisplayItem, Paint } from '../../../scene/display'
import type { Box, Picture, Piece } from '../../../scene/picture'

// The painter puts the pieces of a picture in the page as SVG: those a tile in sight shows, each
// once, in the picture's order whatever came first.
const NS = 'http://www.w3.org/2000/svg'
const pen = { colour: (paint: unknown) => (typeof paint === 'string' ? paint : `var(--${Object.values(paint as object)[0]})`), marker: () => 'arrow', icon: (name: string) => (name === 'known' ? '/known.svg' : undefined) }
const canvas = { width: 1000, height: 800 }
const piece = (id: string, x: number, y: number, width = 100, height = 60, items: DisplayItem[] = [{ type: 'rect', x, y, width, height }]): Piece => ({ id, of: 'card', box: { x, y, width, height }, items })
/** A piece of these items, in sight at the start of the plane. */
const near = (id: string, ...items: DisplayItem[]) => piece(id, 0, 0, 100, 60, items)
const run = (text: string, size: number, more: object = {}): DisplayItem => ({ type: 'text', x: 0, y: 0, text, font: { size }, width: text.length * 6, ...more })

const pictureOf = (pieces: readonly Piece[], arrowheads: Arrowhead[] = []): Picture => ({ title: '', credits: [], arrowheads, pieces })
const idsIn = (host: Element) => [...host.children].map((child) => child.getAttribute('data-piece'))

/** A picture that has said all there is, with no lines to light. */
const quiet = { things: [], only: () => [], rest: () => ({ pieces: [], more: false }), see: () => {}, light: () => [] }

function painter() {
  const { host, it, shown } = painted()
  return { host, it, shown }
}

/** The painter itself beside what is shown with it. */
function painted(dots?: RunningDots) {
  const host = document.createElementNS(NS, 'svg')
  const picture = new PagePicture()
  const painter = new Painter(host, pen, picture, {}, dots)
  const it = {
    show(pieces: readonly Piece[], inPieces = false) {
      picture.show(pictureOf(pieces))
      return painter.show(inPieces)
    },
    hold: painter.hold.bind(painter),
    look: painter.look.bind(painter),
    stop: () => painter.stop(),
    mark: painter.mark.bind(painter),
  }
  return { host, it, painter, shown: () => idsIn(host) }
}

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

describe('the painter', () => {
  it('marks what is faded or lit, that which comes into sight later and that which is painted anew too', () => {
    const { it, host } = painter()
    const marked = (name: string) => [...host.querySelectorAll(`.${name}`)].map((element) => element.getAttribute('data-piece'))
    it.show([piece('a', 0, 0), piece('b', 200, 0), piece('far', 9000, 0)])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    it.mark('is-faded', new Set(['b', 'far']))
    it.mark('is-chosen', new Set(['a']))
    expect([marked('is-faded'), marked('is-chosen')]).toEqual([['b'], ['a']])
    it.show([piece('a', 0, 0), piece('b', 220, 0), piece('far', 9000, 0)])
    expect(marked('is-faded')).toEqual(['b'])
    it.look({ x: -8900, y: 0, zoom: 1 }, canvas)
    expect(marked('is-faded')).toEqual(['far'])
    it.mark('is-faded', new Set())
    expect([marked('is-faded'), host.querySelector('[class]')?.getAttribute('class') ?? '']).toEqual([[], ''])
  })

  it('has dots run along a line while it shows which way it goes, under its label and in its colour', () => {
    const { it, host } = painter()
    const line = (id: string, data?: Record<string, string>): Piece => ({ ...near(id, { type: 'path', d: 'M0 0L9 9' }, run('Label', 12)), of: 'line', ...(data && { data }) })
    it.show([line('a'), line('b', { colour: 'red' })])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    it.mark('is-flowing', new Set(['a', 'b']))
    it.mark('is-flowing', new Set(['a', 'b']))
    const dots = [...host.querySelectorAll('.connection-flow')]
    expect(dots.map((one) => [one.parentElement!.getAttribute('data-piece'), one.getAttribute('d'), one.getAttribute('style')])).toEqual([['a', 'M0 0L9 9', null], ['b', 'M0 0L9 9', 'stroke: var(--line-red)']])
    expect([...dots[0]!.parentElement!.children].map((child) => child.tagName)).toEqual(['path', 'path', 'text'])
    it.mark('is-flowing', new Set(['b']))
    expect([...host.querySelectorAll('.connection-flow')].map((one) => one.parentElement!.getAttribute('data-piece'))).toEqual(['b'])
  })

  it('draws only what the tiles in sight show, and takes it away again', () => {
    const { it, shown } = painter()
    it.show([piece('here', 0, 0), piece('far', 9000, 0), piece('further', 0, 9000)])
    expect(shown()).toEqual([])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(shown()).toEqual(['here'])
    it.look({ x: -8900, y: 0, zoom: 1 }, canvas)
    expect(shown()).toEqual(['far'])
    it.look({ x: 0, y: -8900, zoom: 1 }, canvas)
    expect(shown()).toEqual(['further'])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(shown()).toEqual(['here'])
  })

  it('keeps the order of the picture, whichever came into sight first', () => {
    const { it, host, shown } = painter()
    const pieces = Array.from({ length: 60 }, (_, at) => piece(String(at), ((at * 7) % 60) * 200, 0))
    it.show(pieces)
    for (const x of [-3000, -9000, -6000, 0, -1500, -11000, -4000]) {
      it.look({ x, y: 0, zoom: 1 }, canvas)
      const order = shown().map(Number)
      expect(order).toEqual([...order].sort((a, b) => a - b))
      expect(new Set(order).size).toBe(order.length)
      // Everything in sight is there.
      for (const [at, { box }] of pieces.entries()) if (box.x + x < canvas.width && box.x + x + 100 > 0) expect(order).toContain(at)
    }
    expect(host.children.length).toBeLessThan(pieces.length)
  })

  it('draws a piece across many tiles once, and keeps it while one of them is in sight', () => {
    const { it, host, shown } = painter()
    it.show([piece('long', 0, 0, 20_000, 40)])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const [first] = host.children
    it.look({ x: -9000, y: 0, zoom: 1 }, canvas)
    expect(shown()).toEqual(['long'])
    expect(host.children[0]).toBe(first)
  })

  it('goes by the room a piece paints, not by what it is told of the thing itself', () => {
    const { it, shown } = painter()
    // A box out of sight, with a sign that reaches into it.
    it.show([{ ...piece('reaches', -5000, 0, 5100), rect: { x: -5000, y: 0, width: 10, height: 10 } }])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(shown()).toEqual(['reaches'])
  })

  it('draws less far out, and all of it again nearer', () => {
    const { it, host } = painter()
    it.show([near('shop', { type: 'group', items: [run('Shop', 15), run('Sells things', 11)] })])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(host.textContent).toBe('ShopSells things')
    it.look({ x: 0, y: 0, zoom: 0.3 }, canvas)
    expect(host.textContent).toBe('Shop')
    expect(host.querySelectorAll('rect')).toHaveLength(1)
    // A name stays a name however far out: a map of bars does not say what it shows (J9).
    for (const zoom of [0.26, 0.05]) {
      it.look({ x: 0, y: 0, zoom }, canvas)
      expect(host.textContent).toBe('Shop')
      expect(host.querySelectorAll('rect')).toHaveLength(1)
    }
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(host.textContent).toBe('ShopSells things')
  })

  it('draws another picture in place of the one before: what is the same stays as it is, what changed is drawn anew in its place', () => {
    const { it, host, shown } = painter()
    it.show([piece('same', 0, 0), piece('goes', 200, 0), piece('changes', 300, 0), piece('last', 400, 0)])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const [same, , changes, last] = host.children
    it.show([piece('same', 0, 0), piece('new', 500, 0), piece('changes', 300, 20), piece('last', 400, 0)])
    expect(shown()).toEqual(['same', 'new', 'changes', 'last'])
    expect(host.children[0]).toBe(same)
    expect(host.children[3]).toBe(last)
    expect(host.children[2]).not.toBe(changes)
    expect(host.children[2]!.querySelector('rect')!.getAttribute('y')).toBe('20')
    // What was over the others is under them now.
    it.show([piece('last', 400, 0), piece('same', 0, 0), piece('new', 500, 0)])
    expect(shown()).toEqual(['last', 'same', 'new'])
    expect(host.children[1]).toBe(same)
    // A piece that says more of itself is another one, though it paints the same.
    it.show([{ ...piece('same', 0, 0), data: { fill: 'blue' } }])
    expect(host.children).toHaveLength(1)
    expect(host.children[0]!.getAttribute('data-fill')).toBe('blue')
  })

  describe('at another level', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] }))
    afterEach(() => vi.useRealTimers())
    const field = (columns: number, rows: number) => Array.from({ length: columns * rows }, (_, at) => piece(String(at), (at % columns) * 50, Math.floor(at / columns) * 40, 40, 30, [run(`N${at}`, 15), run(`says ${at}`, 11)]))
    /** The pieces that say their small print. */
    const near = (host: Element) => [...host.children].filter((child) => child.textContent!.includes('says')).map((child) => Number(child.getAttribute('data-piece')))
    const off = (id: number, columns: number, middle: { x: number; y: number }) => {
      const across = Math.max(0, Math.abs((id % columns) * 50 + 20 - middle.x) - 20)
      const down = Math.max(0, Math.abs(Math.floor(id / columns) * 40 + 15 - middle.y) - 15)
      return Math.hypot(across, down)
    }

    it('draws what is there anew over some frames, nearest the middle first, and leaves each as it was until then', () => {
      const { it, host, shown } = painter()
      const pieces = field(20, 20)
      it.show(pieces)
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      // What comes into the window is there at once.
      expect(near(host)).toHaveLength(400)
      const order = shown()
      it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
      const middle = { x: 500 / 0.39, y: 400 / 0.39 }
      const left = [near(host).length]
      for (; vi.getTimerCount() > 0 && left.length < 100; left.push(near(host).length)) {
        expect(shown()).toEqual(order)
        const old = new Set(near(host))
        const done = order.map(Number).filter((id) => !old.has(id))
        expect(Math.max(...done.map((id) => off(id, 20, middle)))).toBeLessThanOrEqual(Math.min(...[...old].map((id) => off(id, 20, middle))))
        vi.advanceTimersToNextFrame()
      }
      // The turns are the frames': the look itself takes none.
      expect(left[0]).toBe(400)
      expect(left[1]).toBeLessThan(400)
      expect(left[1]).toBeGreaterThan(200)
      expect(left.at(-1)).toBe(0)
      // Never more at once than a frame has room for.
      expect(left.length).toBeGreaterThan(4)
      expect(Math.max(...left.slice(1).map((now, at) => left[at]! - now))).toBeLessThanOrEqual(100)
      expect(shown()).toEqual(order)
      expect(host.querySelectorAll('rect')).toHaveLength(400)
    })

    it('has the dots run along the lines as they are painted now, also those that are painted anew later', () => {
      let along: readonly Runs[] = []
      const { it, host } = painted({ run: (lines: readonly Runs[]) => (along = lines) } as unknown as RunningDots)
      it.show([...field(20, 20), { ...piece('line', 0, 0, 30, 10, [{ type: 'path', d: 'M0 5L30 5' }, run('says it', 11)]), of: 'line' }])
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      it.mark('is-flowing', new Set(['line', 'gone']))
      const painting = () => host.querySelector('[data-piece=line]')
      const first = painting()
      expect(along.map(({ element }) => element)).toEqual([first])
      it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
      expect(along.map(({ element }) => element)).toEqual([painting()])
      for (let turn = 0; vi.getTimerCount() > 0 && turn < 100; turn++) {
        vi.advanceTimersToNextFrame()
        expect(along.map(({ element }) => element)).toEqual([painting()])
      }
      expect(painting()).not.toBe(first)
      it.mark('is-flowing', new Set())
      expect(along).toEqual([])
    })

    it('keeps what still is as it was, when the view turns back halfway', () => {
      const { it, host } = painter()
      it.show(field(20, 20))
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      const before = [...host.children]
      it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
      vi.advanceTimersToNextFrame()
      const waiting = near(host)
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      for (let i = 0; i < 100; i++) vi.advanceTimersToNextFrame()
      expect(near(host)).toHaveLength(400)
      expect(waiting.length).toBeGreaterThan(100)
      for (const id of waiting) expect(host.children[id]).toBe(before[id])
    })

    it('has all that is in the window at once, wherever the view goes meanwhile, in the order of the picture, and in the end what is painted anew', () => {
      let halfway = 0
      for (let seed = 0; seed < 12; seed++) {
        const draw = drawsOf(seed)
        const { it, host, shown } = painter()
        // Close together, so that many are in sight.
        let pieces = Array.from({ length: 700 }, (_, at) => piece(String(at), draw(45) * 50, draw(35) * 50, 40, 30, [run(`N${at}`, 15), run(`says ${at}`, 11)]))
        it.show(pieces)
        let camera = { x: -draw(1000), y: -draw(1000), zoom: 1 }
        for (let step = 0; step < 8; step++) {
          camera = { x: camera.x + draw(500) - 250, y: camera.y + draw(400) - 200, zoom: [0.7, 0.43, 0.39, 0.3][draw(4)]! }
          it.look(camera, canvas)
          if (draw(5) === 0) {
            pieces = pieces.map((one) => (draw(30) ? one : { ...one, data: { step: String(step) } }))
            it.show(pieces)
          }
          for (let frames = draw(4); frames > 0; frames--) vi.advanceTimersToNextFrame()
          if (vi.getTimerCount() > 0) halfway++
          const order = shown().map(Number)
          expect(order).toEqual([...new Set(order)].sort((a, b) => a - b))
          const there = new Set(order)
          const missing = pieces.filter(({ id, box }) => !there.has(Number(id)) && box.x * camera.zoom + camera.x < canvas.width && (box.x + 40) * camera.zoom + camera.x > 0 && box.y * camera.zoom + camera.y < canvas.height && (box.y + 30) * camera.zoom + camera.y > 0)
          expect(missing, `seed ${seed}, step ${step}`).toEqual([])
          const old = [...host.children].filter((child) => pieces[Number(child.getAttribute('data-piece'))]!.data?.step !== (child.getAttribute('data-step') ?? undefined))
          expect(old, `seed ${seed}, step ${step}`).toEqual([])
        }
        for (let i = 0; i < 60; i++) vi.advanceTimersToNextFrame()
        const anew = painter()
        anew.it.show(pieces)
        anew.it.look(camera, canvas)
        for (let i = 0; i < 60; i++) vi.advanceTimersToNextFrame()
        expect(host.innerHTML, `seed ${seed}`).toBe(anew.host.innerHTML)
      }
      expect(halfway).toBeGreaterThan(25)
    })

    it('paints anew at a step of the zoom what is drawn another way there, and nothing else, by the same queue', () => {
      const { it, host } = painter()
      // Every fourth has small print: the others are drawn the same near and far.
      it.show(field(20, 20).map((one, at) => (at % 4 ? { ...one, items: one.items.slice(0, 1) } : one)))
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      const before = [...host.children]
      it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
      const anew = () => before.flatMap((child, at) => (host.children[at] === child ? [] : [at]))
      expect(anew()).toEqual([])
      vi.advanceTimersToNextFrame()
      expect(anew()).toHaveLength(60)
      for (let i = 0; i < 10; i++) vi.advanceTimersToNextFrame()
      expect(anew()).toEqual(before.map((_, at) => at).filter((at) => at % 4 === 0))
    })

    it('paints as many a frame as the browser can style in one: fewer of what is made of many elements, and what came into sight counts too', () => {
      const { it, host } = painter()
      const made = ({ id, box }: Piece) => piece(id, box.x, box.y, 40, 30, [...Array.from({ length: 18 }, (): DisplayItem => ({ type: 'rect', x: box.x, y: box.y, width: 9, height: 9 })), run('says', 11)])
      it.show(field(80, 10).map(made))
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
      const [there, old] = [new Set(host.children), host.children.length]
      const size = (some: readonly Element[]) => some.reduce((all, child) => all + 1 + child.querySelectorAll('*').length, 0)
      const frames: number[] = []
      const see = () => {
        const came = [...host.children].filter((child) => !there.has(child))
        for (const child of came) there.add(child)
        frames.push(size(came))
      }
      // To the side as well: a column of cards comes into sight, and is there at once.
      it.look({ x: -221, y: 0, zoom: 0.39 }, canvas)
      see()
      while (vi.getTimerCount() > 0) {
        vi.advanceTimersToNextFrame()
        see()
      }
      const largest = Math.max(...[...host.children].map((child) => size([child])))
      expect([frames[0]! > 100, frames[0]! < 300]).toEqual([true, true])
      const [first, second, ...later] = frames
      for (const [at, some] of [first! + second!, ...later].entries()) {
        expect(some).toBeLessThan(1200 + largest)
        // And no fewer than there is room for, to the last.
        if (at < later.length) expect(some).toBeGreaterThanOrEqual(1200)
      }
      expect(later.length).toBeGreaterThan(10)
      expect(frames.reduce((all, some) => all + some, 0)).toBeGreaterThan(old * 18)
    })

    it('paints a small diagram at once, whatever it is made of, and one of more than sixty pieces by turns', () => {
      const made = (pieces: readonly Piece[]) => pieces.map((one) => ({ ...one, items: [...one.items, ...Array.from({ length: 17 }, (): DisplayItem => ({ type: 'rect', x: one.box.x, y: 0, width: 9, height: 9 }))] }))
      for (const [cards, left] of [[60, 0], [61, 61]] as const) {
        const { it, host } = painter()
        it.show(made(field(cards, 1)))
        it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
        while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
        it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
        expect([near(host).length, vi.getTimerCount()]).toEqual([left, left && 1])
      }
    })

    it('has the few pieces a change is about in the page at once, those beside the window too', () => {
      const { it, host, shown } = painter()
      const pieces = field(20, 20)
      it.show(pieces)
      it.look({ x: 0, y: -600, zoom: 1 }, { width: 200, height: 100 })
      while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
      const order = shown()
      // None of the first row is in the window.
      it.show(pieces.map((one, at) => (at < 10 ? { ...one, items: [run('Another', 15)] } : one)))
      expect(shown()).toEqual(order)
      expect([[...host.children].filter((child) => child.textContent === 'Another').length, vi.getTimerCount()]).toEqual([10, 0])
    })

    it('goes on with what waits also where more comes into sight than a frame has room for', () => {
      const { it, host } = painter()
      it.show(field(80, 20).map((one) => ({ ...one, items: [...one.items, ...Array.from({ length: 6 }, (): DisplayItem => ({ type: 'rect', x: one.box.x, y: one.box.y, width: 9, height: 9 }))] })))
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
      const before = near(host).length
      // Seven columns of twenty at the least, more than 1,200 elements.
      it.look({ x: -390, y: 0, zoom: 0.39 }, canvas)
      expect(near(host)).toHaveLength(before)
      expect(host.children.length).toBeGreaterThan(before + 134)
      vi.advanceTimersToNextFrame()
      expect(near(host)).toHaveLength(before - 1)
      vi.advanceTimersToNextFrame()
      expect(near(host)).toHaveLength(before - 61)
    })

    it('paints once in a frame however often the view is looked at in it', () => {
      const { it, host } = painter()
      it.show(field(20, 20))
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      const before = new Set(host.children)
      const anew = () => [...host.children].filter((child) => !before.has(child)).length
      // Each time over an edge of the tiles, so that what is in sight is asked for anew.
      for (const x of [0, 700, 0, 700]) it.look({ x, y: 0, zoom: 0.39 }, canvas)
      expect(anew()).toBe(0)
      for (const some of [60, 120]) {
        vi.advanceTimersToNextFrame()
        expect(anew()).toBe(some)
        // Right after the turn of the frame, and before that of the next.
        for (const x of [0, 700]) it.look({ x, y: 0, zoom: 0.39 }, canvas)
        expect(anew()).toBe(some)
      }
    })

    it('stays as it is while a pinch goes back and forth over a step: further in it holds a little longer', () => {
      const { it, host } = painter()
      it.show(field(20, 20))
      it.look({ x: 0, y: 0, zoom: 0.41 }, canvas)
      it.look({ x: 0, y: 0, zoom: 0.399 }, canvas)
      for (let i = 0; i < 60; i++) vi.advanceTimersToNextFrame()
      const far = [...host.children]
      expect(near(host)).toEqual([])
      for (const zoom of [0.401, 0.398, 0.41, 0.39, 0.42, 0.4]) {
        it.look({ x: zoom, y: 0, zoom }, canvas)
        // Over an edge of the tiles too: what comes into sight there is drawn as the rest is.
        it.look({ x: -400, y: 0, zoom }, canvas)
        expect(vi.getTimerCount(), `at ${zoom}`).toBe(0)
        expect([...host.children].filter((child) => !far.includes(child)), `at ${zoom}`).toEqual([])
      }
      it.look({ x: 0, y: 0, zoom: 0.43 }, canvas)
      for (let i = 0; i < 60; i++) vi.advanceTimersToNextFrame()
      expect(near(host)).toHaveLength(400)
    })

    describe('shown in pieces', () => {
      const lower = (pieces: readonly Piece[], by = 30) => pieces.map(({ id, box }) => piece(id, box.x, box.y + by, 40, 30))
      const start = () => {
        const [{ it, host }, before] = [painter(), field(20, 20)]
        it.show(before)
        it.look({ x: 0, y: 0, zoom: 0.5 }, { width: 2000, height: 2000 })
        while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
        const painted = (pieces: readonly Piece[]) => {
          const anew = painter()
          anew.it.show(pieces)
          anew.it.look({ x: 0, y: 0, zoom: 0.5 }, { width: 2000, height: 2000 })
          while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
          return anew.host.innerHTML
        }
        return { it, host, before, painted }
      }

      it('has what is another one stand as it was until its turn, so many a frame, the middle first', () => {
        const { it, host, before, painted } = start()
        const [was, after] = [[...host.children], lower(before)]
        it.show(after, true)
        const anew = () => [...host.children].filter((child, at) => child !== was[at]).length
        for (let some = 0; some < 400; some += 60) {
          expect([anew(), host.children.length]).toEqual([some, 400])
          vi.advanceTimersToNextFrame()
        }
        expect(anew()).toBe(400)
        expect(host.innerHTML).toBe(painted(after))
      })

      it('takes away at once what is gone and has at once what is new', () => {
        const { it, host, before, painted } = start()
        const after = [...lower(before.slice(1)), piece('new', 5, 5)]
        it.show(after, true)
        expect([host.querySelector('[data-piece="0"]'), host.querySelector('[data-piece="new"]') === null]).toEqual([null, false])
        while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
        expect(host.innerHTML).toBe(painted(after))
      })

      it('paints all in its order at once where that is another one', () => {
        const { it, host, before, painted } = start()
        const after = lower(before).reverse()
        it.show(after, true)
        expect(host.innerHTML).toBe(painted(after))
      })

      it('is the newest picture in the end, whatever comes meanwhile, and all of it once a hand holds some', () => {
        for (const held of [false, true]) {
          const { it, host, before, painted } = start()
          it.show(lower(before), true)
          const after = lower(before, 50)
          it.show(after.map((one, at) => (at % 3 ? lower(before)[at]! : one)), true)
          it.look({ x: -100, y: 0, zoom: 0.5 }, { width: 2000, height: 2000 })
          it.show(after, true)
          it.look({ x: 0, y: 0, zoom: 0.5 }, { width: 2000, height: 2000 })
          if (held) it.hold({ moved: [], gone: [], put: [], pieces: [], arrowheads: [] })
          else while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
          expect(host.innerHTML, `held: ${held}`).toBe(painted(after))
        }
      })
    })

    it('draws nothing more once it is told to stop', () => {
      const { it, host } = painter()
      it.show(field(20, 20))
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      it.look({ x: 0, y: 0, zoom: 0.39 }, canvas)
      it.stop()
      expect(vi.getTimerCount()).toBe(0)
      expect(host.children).toHaveLength(400)
    })
  })

  it('has in the page, whatever became of the picture and wherever the view went, what is painted anew then', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    let kept = 0
    for (let seed = 0; seed < 150; seed++) {
      const draw = drawsOf(seed)
      const some = (id: number): Piece => piece(`p${id}`, draw(30) * 200 - 3000, draw(12) * 200 - 1200, 50 + draw(2500), 40, [run(`says ${draw(3)}`, draw(2) ? 15 : 11)])
      let pieces = Array.from({ length: 5 + draw(25) }, (_, id) => some(id))
      const { it, host } = painter()
      it.show(pieces)
      let camera = { x: draw(4000) - 2000, y: draw(1000) - 500, zoom: 1 }
      for (let step = 0; step < 12; step++) {
        const before = new Set(host.children)
        if (draw(2)) {
          pieces = pieces.flatMap((one) => (draw(8) === 0 ? [] : draw(6) === 0 ? [some(Number(one.id.slice(1)))] : [one]))
          if (draw(3) === 0) pieces.splice(draw(pieces.length + 1), 0, some(100 + step))
          if (draw(3) === 0 && pieces.length > 0) pieces.splice(draw(pieces.length), 0, ...pieces.splice(draw(pieces.length), 1))
          // As the page makes it: nothing of the picture before is in it.
          it.show(JSON.parse(JSON.stringify(pieces)) as Piece[])
        }
        // A step of a pan, or another zoom.
        camera = { x: camera.x + draw(1200) - 600, y: camera.y + draw(600) - 300, zoom: draw(6) === 0 ? [1, 0.7, 0.3][draw(3)]! : camera.zoom }
        it.look(camera, canvas)
        const anew = painter()
        anew.it.show(pieces)
        anew.it.look(camera, canvas)
        while (vi.getTimerCount() > 0) vi.advanceTimersToNextFrame()
        expect(host.innerHTML, `seed ${seed}, step ${step}`).toBe(anew.host.innerHTML)
        kept += [...host.children].filter((child) => before.has(child)).length
      }
    }
    expect(kept).toBeGreaterThan(2_300)
    vi.useRealTimers()
  })

  it('asks for the tiles in sight alone, and for nothing while they stay the same', () => {
    const asked: { area: Box; zoom: number }[] = []
    const arrowheads: Arrowhead[] = [{ head: 'open', paint: 'none' }]
    const elsewhere: LivePicture = {
      ...quiet,
      edition: { value: undefined } as LivePicture['edition'],
      keep: () => ({ gone: [], put: [], arrowheads }),
      pieces: (area, zoom) => {
        asked.push({ area, zoom })
        return { level: 'full', holds: { from: 0 }, pieces: [] }
      },
    }
    const it = new Painter(document.createElementNS(NS, 'svg'), pen, elsewhere)
    expect(it.show()).toBe(arrowheads)
    it.look({ x: 0, y: 0, zoom: 1 }, { width: 0, height: 0 })
    expect(asked).toEqual([])
    it.look({ x: -100, y: -100, zoom: 1 }, canvas)
    it.look({ x: -200, y: -200, zoom: 1 }, canvas)
    expect(asked).toEqual([{ area: { x: 0, y: 0, width: 2048, height: 1024 }, zoom: 1 }])
    it.look({ x: 20, y: -20, zoom: 1 }, canvas)
    expect(asked.at(-1)).toEqual({ area: { x: -1024, y: 0, width: 2048, height: 1024 }, zoom: 1 })
    // The further out, the wider a tile is: a pan there asks no more often, and draws no more than it can.
    const widths = [0.4, 0.39, 0.27, 0.26, 0.1].map((zoom) => (it.look({ x: 0, y: 0, zoom }, { width: 10, height: 10 }), asked.at(-1)!.area.width))
    expect(widths).toEqual([1024, 1536, 1536, 4096, 4096])
  })

  it('asks again where the zoom leaves what the answer holds for, and says the zoom it is drawn at', () => {
    const asked: number[] = []
    const steps: LivePicture = {
      ...quiet,
      edition: { value: undefined } as LivePicture['edition'],
      keep: () => ({ gone: [], put: [], arrowheads: [] }),
      pieces: (_, zoom) => (asked.push(zoom), { level: 'full', holds: zoom >= 0.5 ? { from: 0.5 } : { from: 0, to: 0.55 }, pieces: [] }),
      things: [],
      only: () => [],
    }
    const it = new Painter(document.createElementNS(NS, 'svg'), pen, steps)
    for (const zoom of [1, 0.6, 0.5, 0.49, 0.53, 0.549, 0.55, 0.52]) it.look({ x: 0, y: 0, zoom }, { width: 10, height: 10 })
    expect(asked).toEqual([1, 0.49, 0.55])
    // Another tile of the view as it is drawn: asked at the zoom that is drawn, not at the one there is.
    it.look({ x: 0, y: 0, zoom: 0.4 }, { width: 10, height: 10 })
    it.look({ x: -9000, y: 0, zoom: 0.52 }, { width: 10, height: 10 })
    expect([asked.slice(3), it.drawnAt]).toEqual([[0.4, 0.4], 0.4])
  })

  describe('with a picture that has more to say', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] }))
    afterEach(() => void vi.useRealTimers())
    /** Lines in a row; the picture says of three a frame which way they are drawn far out. */
    function later(count: number) {
      const host = document.createElementNS(NS, 'svg')
      const ways = new Map<string, string>()
      const line = (id: string, more: Partial<Piece> = {}): Piece => ({ ...near(id, run(`${id} ${ways.get(id) ?? 'near'}`, 15)), ...more })
      let next = count
      const said = () => (next < count ? { as: 'waits', soon: true as const } : {})
      const all = () => Array.from({ length: count }, (_, i) => line(`l${i}`, ways.has(`l${i}`) ? { as: ways.get(`l${i}`) } : said()))
      const asked: string[] = []
      const picture: LivePicture = {
        ...quiet,
        edition: { value: undefined } as LivePicture['edition'],
        keep: () => ({ gone: [], put: all().map(({ id, box }) => ({ id, box })), arrowheads: [] }),
        pieces: (_, zoom) => {
          asked.push(`pieces at ${zoom}`)
          ways.clear()
          next = zoom < 1 ? 0 : count
          return { level: 'full', holds: zoom < 1 ? { from: 0, to: 1 } : { from: 1 }, pieces: all(), more: next < count }
        },
        rest: () => {
          asked.push('rest')
          const pieces = Array.from({ length: Math.min(3, count - next) }, () => (ways.set(`l${next}`, `placed ${next}`), line(`l${next}`, { as: `placed ${next++}` })))
          return { pieces: [...pieces, line('elsewhere')], more: next < count }
        },
        see: ({ zoom }) => void asked.push(`see ${zoom}`),
        light: ({ lines, pointed }, zoom) => {
          asked.push(`light ${[...lines, ...pointed]} at ${zoom}`)
          return lines.map((id) => (ways.set(id, 'lit'), line(id, { as: 'lit' })))
        },
      }
      const told: string[] = []
      const done: true[] = []
      const it = new Painter(host, pen, picture, { done: () => void done.push(true), painted: ({ id, as }) => void told.push(as === undefined ? id : `${id} ${as}`), settled: () => void told.push('settled'), lit: (pieces) => void told.push(`lit ${pieces.map(({ id }) => id)}`) })
      it.show()
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      const texts = () => [...host.children].map((child) => child.textContent)
      return { it, host, asked, texts, told, done }
    }

    it('tells of each piece as it is painted, and once when all is as it is drawn there', () => {
      const { it, told } = later(8)
      const near = Array.from({ length: 8 }, (_, i) => `l${i}`)
      expect([...told].sort()).toEqual(near)
      told.length = 0
      it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
      expect(told).toEqual([])
      for (let i = 0; i < 6; i++) vi.advanceTimersToNextFrame()
      expect([[...told.slice(0, -1)].sort(), told.at(-1)]).toEqual([near.map((id, i) => `${id} placed ${i}`), 'settled'])
      // A pan within what is drawn paints nothing, and tells nothing.
      it.look({ x: -5, y: 0, zoom: 0.5 }, canvas)
      expect(told).toHaveLength(9)
    })

    it('waits until nothing of it is left to paint, and tells so once then', () => {
      const { it, done } = later(8)
      expect(it.waits).toBe(false)
      done.length = 0
      it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
      const each = [[it.waits, done.length]]
      while (vi.getTimerCount() > 0) each.push((vi.advanceTimersToNextFrame(), [it.waits, done.length]))
      expect(each.length).toBeGreaterThan(2)
      expect(each).toEqual([...each.slice(1).map(() => [true, 0]), [false, 1]])
    })

    it('tells what the picture says of lit lines as they are lit, and again once the labels of another step are placed', () => {
      const { it, told } = later(4)
      const of = () => told.filter((one) => one === 'settled' || one.startsWith('lit'))
      it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
      for (let i = 0; i < 6; i++) vi.advanceTimersToNextFrame()
      expect(of()).toEqual(['settled'])
      it.light({ lines: ['l1', 'l9'], pointed: [] })
      expect(of()).toEqual(['settled', 'lit l1,l9'])
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      told.length = 0
      it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
      for (let i = 0; i < 6; i++) vi.advanceTimersToNextFrame()
      expect(of().slice(-2)).toEqual(['lit l1,l9', 'settled'])
      it.stop()
    })

    it('leaves what is not said yet as it is painted, and has each painted once it is, until all is', () => {
      const { it, asked, texts } = later(8)
      const near = Array.from({ length: 8 }, (_, i) => `l${i} near`)
      expect(texts()).toEqual(near)
      it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
      expect(texts()).toEqual(near)
      vi.advanceTimersToNextFrame()
      expect(texts()).toEqual([...near.map((_, i) => `l${i} placed ${i}`).slice(0, 3), ...near.slice(3)])
      for (let i = 0; i < 5; i++) vi.advanceTimersToNextFrame()
      expect(texts()).toEqual(near.map((_, i) => `l${i} placed ${i}`))
      expect(asked).toEqual(['pieces at 1', 'pieces at 0.5', 'rest', 'rest', 'rest'])
      expect(vi.getTimerCount()).toBe(0)
      it.look({ x: 0, y: 0, zoom: 1 }, canvas)
      it.stop()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('paints lit lines at once, again as the zoom has their labels larger, and asks anew once it is said what is in sight', () => {
      const small = { width: 400, height: 300 }
      const { it, asked, texts } = later(2)
      it.look({ x: 0, y: 0, zoom: 0.5 }, small)
      for (let i = 0; i < 3; i++) vi.advanceTimersToNextFrame()
      asked.length = 0
      it.light({ lines: ['l1'], pointed: [] })
      expect(texts()).toEqual(['l0 placed 0', 'l1 lit'])
      // As large as before, then not.
      it.look({ x: 0, y: 0, zoom: 0.51 }, small)
      it.look({ x: 0, y: 0, zoom: 0.4 }, small)
      it.look({ x: 0, y: 0, zoom: 0.4 }, small)
      expect(asked).toEqual(['light l1 at 0.5', 'light l1 at 0.4'])
      const sight = { zoom: 0.4, part: { x: 0, y: 0, width: 1, height: 1 }, panels: [] }
      it.look({ x: 0, y: 0, zoom: 0.4 }, small, sight)
      expect(asked.slice(2)).toEqual(['see 0.4', 'pieces at 0.5', 'light l1 at 0.4'])
      it.stop()
    })
  })

  it('says of each piece which it is and what more it is, and of an item which part of it', () => {
    const { it, host } = painter()
    it.show([{ ...near('card:shop', run('Shop', 15, { part: 'title' }), { type: 'group', part: 'kind', items: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1 }] }), data: { 'card-name': 'Shop', shape: 'cylinder' } }])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect({ ...(host.children[0] as SVGElement).dataset }).toEqual({ piece: 'card:shop', of: 'card', cardName: 'Shop', shape: 'cylinder' })
    expect([...host.querySelectorAll('[data-part]')].map((part) => [part.tagName, part.getAttribute('data-part')])).toEqual([
      ['text', 'title'],
      ['g', 'kind'],
    ])
  })

  it('writes what a workspace says as text and never as markup', () => {
    const { it, host } = painter()
    const evil = '<img src=x onerror=alert(1)>"\'&'
    it.show([
      near('words', run(evil, 15)),
      { ...near(evil, { type: 'group', title: evil, data: { name: evil }, items: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1, fill: { colour: '"><script>' } }] }), data: { is: evil } },
    ])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(host.querySelectorAll('img, script')).toHaveLength(0)
    expect(host.children[0]!.textContent).toBe(evil)
    expect(host.children[1]!.getAttribute('data-is')).toBe(evil)
    expect(host.children[1]!.firstElementChild!.getAttribute('data-name')).toBe(evil)
    expect(host.querySelector('title')!.textContent).toBe(evil)
  })

  it('draws an icon it has a picture of, with its title, and a picture a card brings along filling its room; nothing from elsewhere', () => {
    const { it, host } = painter()
    const at = { x: 0, y: 0, width: 10, height: 20 }
    const own = 'data:image/png;base64,iVBORw0KGgo='
    it.show([
      near(
        'pictures',
        { type: 'image', icon: 'known', title: 'Known <b>', ...at },
        { type: 'image', icon: 'unknown', ...at },
        { type: 'image', icon: '', href: own, opacity: 0.5, ...at },
        { type: 'image', icon: '', href: 'https://example.org/seen.png', ...at },
        { type: 'image', icon: 'known', href: 'javascript:alert(1)', ...at },
      ),
    ])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const [icon, brought, ...more] = [...host.querySelectorAll('image')]
    expect(more).toEqual([])
    expect([icon!.getAttribute('href'), icon!.getAttribute('preserveAspectRatio'), icon!.textContent]).toEqual(['/known.svg', 'xMidYMid meet', 'Known <b>'])
    expect([brought!.getAttribute('href'), brought!.getAttribute('preserveAspectRatio'), brought!.getAttribute('opacity')]).toEqual([own, 'none', '0.5'])
  })

  it('puts a logo on white, smaller, where the theme is dark, and shows it as it is in the light', () => {
    const { it, host } = painter()
    it.show([near('logo', { type: 'image', icon: 'known', title: 'Known', part: 'icon', tile: { pad: 2, r: 6 }, x: 10, y: 20, width: 40, height: 18 })])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const logo = host.querySelector('[data-part=icon]')!
    expect(logo.textContent).toBe('Known')
    const said = (name: string) => [...logo.querySelectorAll(name)].map((one) => ['class', 'x', 'y', 'width', 'height'].map((what) => one.getAttribute(what)))
    expect(said('rect')).toEqual([['on-dark', '10', '20', '40', '18']])
    expect([logo.querySelector('rect')!.getAttribute('rx'), logo.querySelector('rect')!.getAttribute('fill')]).toEqual(['6', '#ffffff'])
    expect(said('image')).toEqual([['on-light', '10', '20', '40', '18'], ['on-dark', '12', '22', '36', '14']])
    expect([...logo.querySelectorAll('image')].map((one) => one.getAttribute('href'))).toEqual(['/known.svg', '/known.svg'])
  })

  it('puts no shadow of its own under anything: they are in the picture, a note\'s too', () => {
    const { it, host } = painter()
    const paper: DisplayItem = { type: 'path', d: 'M10 20h80v40h-80z', at: { x: 1, y: 2 } }
    it.show([{ ...near('note', { type: 'group', at: { x: 30, y: 5 }, items: [paper] }), of: 'note', rect: { x: 10, y: 20, width: 80, height: 40 }, data: { shape: 'stickyNote' } }])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect([...host.querySelectorAll('[data-piece=note] *')].map((one) => one.tagName)).toEqual(['g', 'path'])
  })

  it('shows of a text that is cut off what is in its room, where the text stands, and crosses out what is struck', () => {
    const { it, host } = painter()
    it.show([near('text', { type: 'group', part: 'text', at: { x: 5, y: 6 }, full: 'one two', clip: { x: 0, y: 2, width: 90, height: 14 }, items: [run('one', 11, { struck: true, underline: true }), run('two', 11, { struck: true })] })])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const text = host.querySelector('[data-part=text]')!
    expect(text.getAttribute('transform')).toBe('translate(5 6)')
    const [room, ...more] = [...text.children]
    expect([room!.tagName, more]).toEqual(['svg', []])
    expect(['x', 'y', 'width', 'height', 'viewBox'].map((name) => room!.getAttribute(name))).toEqual(['0', '2', '90', '14', '0 2 90 14'])
    expect([...room!.children].map((one) => [one.textContent, one.getAttribute('text-decoration')])).toEqual([['one', 'underline line-through'], ['two', 'line-through']])
  })
})

describe('a press far out', () => {
  it('finds the line whose label is painted there and the frame whose name is, as large as they are drawn, and near nothing', () => {
    const { it, painter } = painted()
    const larger = (id: string, of: Piece['of'], ...items: DisplayItem[]): Piece => ({ ...near(id, { type: 'group', at: { x: 100, y: 50 }, scale: 2, items }), of, box: { x: 0, y: 0, width: 400, height: 200 } })
    it.show([
      larger('line', 'line', { type: 'rect', part: 'label', x: 0, y: 0, width: 40, height: 10 }, { ...run('Words', 12), x: 60 } as DisplayItem),
      larger('under', 'line', { type: 'rect', part: 'label', x: 30, y: 0, width: 40, height: 10 }),
      larger('frame', 'group', { type: 'rect', x: 0, y: 40, width: 90, height: 30 }, { ...run('Cloud', 12), part: 'title', x: 10, y: 60 } as DisplayItem),
      larger('card', 'card', { type: 'rect', part: 'label', x: 0, y: 0, width: 5, height: 10 }),
    ])
    const at = (x: number, y: number) => painter.signAt({ x, y })?.id
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect(at(110, 60)).toBeUndefined()
    it.look({ x: 0, y: 0, zoom: 0.5 }, canvas)
    // The label's ground, from its first corner to its last; what lies above it goes before it.
    expect([at(100, 50), at(110, 60), at(159, 70), at(160, 70), at(240, 70)]).toEqual(['line', 'line', 'line', 'under', 'under'])
    expect([at(99, 60), at(110, 49), at(110, 71), at(241, 60)]).toEqual([undefined, undefined, undefined, undefined])
    // The name's words, 30 units of 6 wide and 12 high at twice their size: not the frame around them.
    expect([at(120, 146), at(180, 170), at(150, 177)]).toEqual(['frame', 'frame', 'frame'])
    expect([at(119, 160), at(181, 160), at(150, 145), at(150, 178), at(105, 135)]).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
})

describe('a colour in the page', () => {
  it('is the theme\'s, and one of a workspace may be lifted where the page asks for it', () => {
    expect(pageColour('none')).toBe('none')
    expect(pageColour({ token: 'card' })).toBe('var(--card)')
    expect(pageColour({ line: 'blue' })).toBe('var(--lifted, var(--line-blue))')
    expect(pageColour({ colour: '#232f3e' })).toBe('var(--lifted, #232f3e)')
    // Only a group's frame says its own, for the page to lift.
    const { it, host } = painter()
    const framed = (of: Piece['of'], stroke: Paint): Piece => ({ ...near(`${of} ${JSON.stringify(stroke)}`, { type: 'group', items: [run('Cloud', 12), { type: 'rect', x: 0, y: 0, width: 9, height: 9, stroke }] }), of })
    it.show([framed('group', { colour: '#232f3e' }), framed('group', { line: 'red' }), framed('group', { token: 'border' }), framed('line', { line: 'red' })])
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    expect([...host.children].map((child) => (child as SVGElement).style.getPropertyValue('--group-colour'))).toEqual(['#232f3e', 'var(--line-red)', '', ''])
    // Paper is light in every theme.
    expect(pageColour({ fill: 'yellow' })).toMatch(/^#/)
  })
})
