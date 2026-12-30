import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Piece } from '../../../scene/picture'
import { MOST } from '../cardMotion'
import DisplayCanvas from '../DisplayCanvas.vue'
import type { CanvasMoves } from '../editorCanvas'
import { handleToRead } from '../handles'
import { PagePicture } from '../livePicture'
import { CANVAS_ACTIONS, CANVAS_FADED } from '../types'
import type { ObjectNode } from '../types'

// The cards move by themselves on the canvas (cardMotion.ts): on the spot while they are
// arranged, and to their new places from where they were seen. What the browser would play is written
// down here, and stands at the moment a test says.
interface Played {
  on: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  over: boolean
  /** How far it is, 0 to 1. */
  progress: number
}
let played: Played[] = []
const running = () => played.filter(({ over }) => !over)
let less = false
beforeEach(() => {
  played = []
  less = false
  Element.prototype.animate = function (this: Element, keyframes, options) {
    const one: Played = { on: this, keyframes: keyframes as Keyframe[], options: options as KeyframeAnimationOptions, over: false, progress: 0 }
    played.push(one)
    return { currentTime: 0, get playState() { return one.over ? 'idle' : 'running' }, cancel: () => (one.over = true), effect: { getComputedTiming: () => ({ progress: one.progress }) } } as unknown as Animation
  }
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: less && query.includes('reduce') }))
})

const card = (id: string, x: number, y: number, width = 100, height = 60): Piece => {
  const box = { x, y, width, height }
  return { id: `card:${id}`, of: 'card', thing: id, name: id, box, rect: box, items: [{ type: 'rect', ...box }] }
}
const line = (id: string, d: string): Piece => ({ id: `line:${id}`, of: 'line', thing: id, box: { x: 0, y: 0, width: 400, height: 400 }, items: [{ type: 'path', d }] })
const nodeOf = ({ thing, rect }: Piece, selected = false) => ({ id: thing!, position: { x: rect!.x, y: rect!.y }, width: rect!.width, height: rect!.height, data: { name: thing!, kind: 'box' }, selected }) as unknown as ObjectNode
const pictureOf = (pieces: Piece[]) => ({ title: '', credits: [], arrowheads: [], pieces })

let canvas: ReturnType<typeof mount<typeof DisplayCanvas>> | undefined
afterEach(() => {
  canvas?.unmount()
  vi.unstubAllGlobals()
  delete (Element.prototype as Partial<Element>).animate
})
async function shown(pieces: Piece[], more: { nodes?: ObjectNode[] } = {}) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  const picture = new PagePicture()
  picture.show(pictureOf(pieces))
  const nodesOf = (of: Piece[]) => of.filter(({ rect }) => rect).map((one) => nodeOf(one))
  canvas = mount(DisplayCanvas, { props: { picture, handle: handleToRead, icon: () => undefined, nodes: more.nodes ?? nodesOf(pieces), edges: [], minZoom: 0.1, maxZoom: 2 }, global: { provide: { [CANVAS_ACTIONS as symbol]: undefined, [CANVAS_FADED as symbol]: undefined } }, attachTo: document.body }) as typeof canvas
  await nextTick()
  await nextTick()
  return {
    canvas: canvas!,
    async moves(moves: CanvasMoves | undefined) {
      await canvas!.setProps({ moves })
      await nextTick()
    },
    /** How the lines are away. */
    away: () => canvas!.get('.display-canvas').attributes('data-moves'),
    /** The picture is another one, and how the cards come to it. */
    async show(now: Piece[], moves?: CanvasMoves) {
      picture.show(pictureOf(now))
      await canvas!.setProps({ moves, nodes: nodesOf(now) })
      await nextTick()
    },
  }
}
const on = ({ on }: Played) => on.getAttribute('data-piece') ?? `over ${on.getAttribute('data-for')}`
const from = ({ keyframes }: Played) => keyframes[0]!.transform
const gliding: CanvasMoves = { how: 'gliding', by: 'history' }

describe('cards that move by themselves', () => {
  it('glide from where they were, painted and over the painting alike, and the others stand', async () => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0), line('l', 'M0 0L9 9')])
    await it.show([card('a', 300, 100), card('b', 200, 0), line('l', 'M0 0L300 100')], gliding)
    expect(running().map(on).sort()).toEqual(['card:a', 'over card:a'])
    expect(running().map(from)).toEqual(['translate(-300px, -100px)', 'translate(-300px, -100px)'])
    expect(running().map(({ options }) => options.duration)).toEqual([600, 600])
    expect(new Set(running().map(({ options }) => options.delay)).size, 'Both at the same time').toBe(1)
  })

  it('stand at once where nobody said they move, as with the change of somebody else', async () => {
    const it = await shown([card('a', 0, 0)])
    await it.show([card('a', 300, 100)])
    expect(played).toEqual([])
  })

  it('glide on from where they are seen at a second step of the history', async () => {
    const it = await shown([card('a', 0, 0)])
    await it.show([card('a', 400, 0)], gliding)
    for (const one of played) one.progress = 0.75
    await it.show([card('a', 400, 200)], gliding)
    expect(running().map(from)).toEqual(['translate(-100px, -200px)', 'translate(-100px, -200px)'])
  })

  it('glide by their middles where they get another size', async () => {
    const it = await shown([card('a', 0, 0)])
    await it.show([card('a', 0, 0, 100, 100)], gliding)
    expect(running().map(from)).toEqual(['translate(0px, -20px)', 'translate(0px, -20px)'])
  })

  it('stand at once for a reader who asked for less motion; the lines step back all the same', async () => {
    less = true
    const it = await shown([card('a', 0, 0), line('l', 'M0 0L9 9')])
    await it.moves({ how: 'thinking', by: 'arrange' })
    expect(it.away()).toBe('thinking')
    await it.show([card('a', 300, 100), line('l', 'M0 0L300 100')], gliding)
    expect(played).toEqual([])
    expect(it.away()).toBe('travelling')
    await it.moves(undefined)
    expect(it.away()).toBeUndefined()
  })

  it('shuffle on the spot while they are arranged, with a glow, until they glide', async () => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0), line('l', 'M0 0L9 9')])
    await it.moves({ how: 'thinking', by: 'arrange' })
    expect(running().map(on).sort()).toEqual(['card:a', 'card:b', 'over card:a', 'over card:b'])
    expect(running().every(({ options }) => options.iterations === Infinity)).toBe(true)
    const glow = () => it.canvas.get<HTMLElement>('[data-for="card:a"]').element.style.boxShadow
    expect(glow()).toContain('--kind-box')
    await it.show([card('a', 300, 0), card('b', 200, 0), line('l', 'M0 0L9 9')], { how: 'gliding', by: 'arrange' })
    expect(running().map(on).sort()).toEqual(['card:a', 'over card:a'])
    expect(glow()).toContain('--kind-box')
    await it.moves(undefined)
    expect([running(), glow()]).toEqual([[], ''])
  })

  it('shuffle alone where only some are arranged', async () => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0), card('c', 400, 0)])
    await it.moves({ how: 'thinking', by: 'arrange', cards: new Set(['a', 'b']) })
    expect(running().map(on).sort()).toEqual(['card:a', 'card:b', 'over card:a', 'over card:b'])
  })

  it('move on where they are painted anew on their way', async () => {
    const it = await shown([card('a', 0, 0)])
    await it.show([card('a', 400, 0)], gliding)
    const again = { ...card('a', 400, 0), data: { fill: 'blue' } }
    await it.show([again], gliding)
    const painted = it.canvas.element.querySelector('[data-piece="card:a"]')
    expect(running().filter(({ on }) => on === painted).map(from)).toEqual(['translate(-400px, 0px)'])
  })

  it('move only in sight, and not at all where so many are in sight that it would hold the page', async () => {
    const [near, far] = [card('near', 0, 0), card('far', 9000, 9000)]
    const it = await shown([near, far])
    await it.show([card('near', 50, 0), card('far', 9050, 9000)], gliding)
    expect(running().map(on).sort()).toEqual(['card:near', 'over card:near'])
    canvas!.unmount()
    played = []
    const many = (x: number) => Array.from({ length: MOST + 1 }, (_, at) => card(String(at), x, at))
    const all = await shown(many(0))
    await all.moves({ how: 'thinking', by: 'arrange' })
    await all.show(many(300), { how: 'gliding', by: 'arrange' })
    expect(played).toEqual([])
  })

  it('take a press on their way: they stand at once, and the click is for the card that was pressed', async () => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0)])
    await it.show([card('a', 300, 100), card('b', 200, 0)], gliding)
    const [a, pane] = [it.canvas.get('[data-for="card:a"]'), it.canvas.get('[data-testid="canvas-pane"]')]
    a.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(running()).toEqual([])
    await nextTick()
    expect(it.away(), 'The lines are back').toBeUndefined()
    // It is no longer under the pointer: the browser says the click of the canvas beside it.
    pane.element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }))
    const said = it.canvas.emitted('update:nodes') as [ObjectNode[]][]
    expect(said.map(([nodes]) => nodes.filter(({ selected }) => selected).map(({ id }) => id))).toEqual([['a']])
    expect(it.canvas.emitted('ground')).toBeUndefined()
    // The next press is on what it is on.
    pane.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    pane.element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }))
    expect(it.canvas.emitted('ground')).toHaveLength(1)
  })

  // A right-click, or a finger the browser took away: the ring it opened stands beside the canvas.
  it.each([['a pointer', 'pointerdown'], ['a key', 'keydown']])('take no click of a press by %s elsewhere, where the press on them had none', async (_, press) => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0)])
    await it.show([card('a', 300, 100), card('b', 200, 0)], gliding)
    it.canvas.get('[data-for="card:a"]').element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }))
    const button = document.body.appendChild(document.createElement('button'))
    const pressed = vi.fn()
    button.addEventListener('click', pressed)
    button.dispatchEvent(press === 'keydown' ? new KeyboardEvent(press, { bubbles: true, key: 'Enter' }) : new MouseEvent(press, { bubbles: true }))
    button.click()
    button.remove()
    expect(pressed).toHaveBeenCalledOnce()
    expect(it.canvas.emitted('update:nodes')).toBeUndefined()
  })

  it('are not taken along by a hand while they are arranged: they would go elsewhere', async () => {
    const it = await shown([card('a', 0, 0), card('b', 200, 0)])
    const take = vi.fn()
    await it.canvas.setProps({ take })
    await it.moves({ how: 'thinking', by: 'arrange' })
    const press = () => it.canvas.get('[data-for="card:a"]').element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    press()
    expect(take).not.toHaveBeenCalled()
    window.dispatchEvent(new MouseEvent('mouseup'))
    await it.moves(undefined)
    press()
    expect(take).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new MouseEvent('mouseup'))
  })
})
