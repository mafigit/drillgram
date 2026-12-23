import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PagePicture } from '../livePicture'
import type { LivePicture } from '../livePicture'
import { Painter, pageColour } from '../painter'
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

function painter() {
  const host = document.createElementNS(NS, 'svg')
  const picture = new PagePicture()
  const painter = new Painter(host, pen, picture)
  const it = {
    show(pieces: readonly Piece[]) {
      picture.show(pictureOf(pieces))
      return painter.show()
    },
    look: painter.look.bind(painter),
    stop: () => painter.stop(),
    mark: painter.mark.bind(painter),
  }
  return { host, it, shown: () => idsIn(host) }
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
      expect(left[0]).toBeLessThan(400)
      expect(left[0]).toBeGreaterThan(200)
      expect(left.at(-1)).toBe(0)
      // Never more at once than a frame has room for.
      expect(left.length).toBeGreaterThan(4)
      expect(Math.max(...left.slice(1).map((now, at) => left[at]! - now))).toBeLessThanOrEqual(100)
      expect(shown()).toEqual(order)
      expect(host.querySelectorAll('rect')).toHaveLength(400)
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
      expect(anew()).toHaveLength(60)
      for (let i = 0; i < 10; i++) vi.advanceTimersToNextFrame()
      expect(anew()).toEqual(before.map((_, at) => at).filter((at) => at % 4 === 0))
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
        expect(host.innerHTML, `seed ${seed}, step ${step}`).toBe(anew.host.innerHTML)
        kept += [...host.children].filter((child) => before.has(child)).length
      }
    }
    expect(kept).toBeGreaterThan(2_300)
  })

  it('asks for the tiles in sight alone, and for nothing while they stay the same', () => {
    const asked: { area: Box; zoom: number }[] = []
    const arrowheads: Arrowhead[] = [{ head: 'open', paint: 'none' }]
    const elsewhere: LivePicture = {
      edition: { value: undefined } as LivePicture['edition'],
      keep: () => ({ gone: [], put: [], arrowheads }),
      pieces: (area, zoom) => {
        asked.push({ area, zoom })
        return { level: 'full', holds: { from: 0 }, pieces: [] }
      },
      things: [],
      only: () => [],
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
