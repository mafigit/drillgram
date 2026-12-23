import { describe, expect, it } from 'vitest'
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
    it.look({ x: 0, y: 0, zoom: 0.2 }, canvas)
    expect(host.textContent).toBe('Shop')
    expect(host.querySelectorAll('rect')).toHaveLength(1)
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
        return { level: 'full', pieces: [] }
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

  it('puts the shadow of a note under it, at every zoom, and none under anything else: that of a card is in the picture', () => {
    const { it, host } = painter()
    const rect = { x: 10, y: 20, width: 80, height: 40 }
    const outline: DisplayItem = { type: 'rect', x: 10.5, y: 20.5, width: 79, height: 39, r: 13.5 }
    const shape: DisplayItem = { type: 'path', d: 'M10 20h80v40h-80z', at: { x: 1, y: 2 } }
    it.show([
      { ...near('card', outline), rect },
      { ...near('class', { type: 'group', items: [outline] }), rect },
      { ...near('drawn', { type: 'group', items: [outline] }), rect, data: { drawn: 'true' } },
      { ...near('cube', shape), rect, data: { shape: 'cube' } },
      { ...near('note', { type: 'group', at: { x: 30, y: 5 }, items: [shape] }), of: 'note', rect, data: { shape: 'stickyNote' } },
      { ...near('paper', outline), of: 'note', rect },
      { ...near('port', outline), of: 'port', rect },
    ])
    const shadows = (): Record<string, Element[]> => Object.fromEntries([...host.children].map((one) => [one.getAttribute('data-piece'), [...one.querySelectorAll('[data-shadow]')]]))
    it.look({ x: 0, y: 0, zoom: 1 }, canvas)
    const { note, paper, ...others } = shadows()
    expect(Object.entries(others).filter(([, found]) => found.length > 0)).toEqual([])
    // Under the outline, as it is and a little lower.
    expect(note![0]!.parentElement!.firstElementChild).toBe(note![0])
    expect(['tagName', 'x', 'width', 'rx', 'transform', 'fill'].map((name) => (name === 'tagName' ? paper![0]!.tagName : paper![0]!.getAttribute(name)))).toEqual(['rect', '10.5', '79', '13.5', 'translate(0 2)', '#000'])
    expect([note![0]!.tagName, note![0]!.getAttribute('d'), note![0]!.getAttribute('transform')]).toEqual(['path', 'M10 20h80v40h-80z', 'translate(31 9)'])
    it.look({ x: 0, y: 0, zoom: 0.2 }, canvas)
    expect(shadows().note!.length).toBe(note!.length)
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
