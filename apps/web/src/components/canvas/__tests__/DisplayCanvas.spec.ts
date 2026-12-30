import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import type { VNode } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { Piece } from '../../../scene/picture'
import DisplayCanvas from '../DisplayCanvas.vue'
import type { Grip, Taking } from '../grip'
import { handleToRead } from '../handles'
import { PagePicture } from '../livePicture'
import type { LivePicture } from '../livePicture'
import type { Otherwise } from '../painter'
import { useCanvasSurface } from '../surface'
import type { CanvasSurface } from '../surface'
import { CANVAS_ACTIONS, CANVAS_FADED } from '../types'
import type { ConnectionEdge, ObjectNode } from '../types'

// DisplayCanvas.vue where a browser alone does not show it: what stands over the painting while something
// is held, whatever else the page does meanwhile (the lines are laid anew for where a card would land, and
// the hand rests), and a tap the browser gives to something beside it.
const box = { x: 1, y: 2, width: 300, height: 200 }
const frame: Piece = { id: 'frame:f', of: 'frame', thing: 'f', box, rect: box, items: [] }
const wider = { x: -40, y: 2, width: 341, height: 200 }
const run = (text: string, part?: string) => ({ type: 'text', x: 50, y: 40, text, font: { size: 12 }, width: 40, ...(part && { part }) })
const [message, change, constraint] = [
  { id: 'message:m', of: 'message', thing: 'm', name: 'a to b: Ask', data: { kind: 'sync', direction: 'right' }, box, items: [{ type: 'path', d: 'M0 50L100 50' }, run('Ask', 'label')] },
  { id: 'stateChange:s', of: 'stateChange', thing: 's', name: 'State Idle of a at 0', box, items: [] },
  { id: 'constraint:c', of: 'constraint', thing: 'c', name: 'Constraint {t} of a', box, items: [{ type: 'path', d: 'M0 5L9 5' }, run('{t}')] },
] as unknown as Piece[]
const held: Otherwise = { moved: [], gone: [], put: [{ id: 'frame:f' }], pieces: [{ ...frame, box: wider, rect: wider }], arrowheads: [] }
const edge = (more: Partial<ConnectionEdge> = {}) => ({ id: 'l', source: 'a', target: 'b', selected: true, ...more }) as ConnectionEdge

const node = (id: string) => ({ id, position: { x: 0, y: 0 }, data: { name: id }, selected: false }) as unknown as ObjectNode
/** A card with a sign that opens it. */
const card = (id: string): Piece => ({ id: `card:${id}`, of: 'card', thing: id, name: id, box, rect: box, items: [{ type: 'group', part: 'open', title: `Open ${id}`, items: [] }] }) as Piece

/** There is no editor around it, and that is said: else Vue warns for each card, with all of them written out each time, and for 600 that was half of the five seconds a test has here. */
const global = { provide: { [CANVAS_ACTIONS as symbol]: undefined, [CANVAS_FADED as symbol]: undefined } }
let canvas: ReturnType<typeof mounted> | undefined
function mounted(pieces: Piece[] = [frame], more: { nodes?: ObjectNode[]; take?: (press: Taking) => Grip | undefined; onStands?: () => void } = {}, slots: { default?: () => VNode } = {}) {
  const picture = new PagePicture()
  picture.show({ title: '', credits: [], arrowheads: [], pieces })
  return mount(DisplayCanvas, { props: { picture, handle: handleToRead, icon: () => undefined, nodes: [], edges: [edge()], minZoom: 0.1, maxZoom: 2, ...more }, slots, global, attachTo: document.body })
}
afterEach(() => canvas?.unmount())
async function shown() {
  canvas = mounted()
  await nextTick()
  const style = canvas.get<HTMLElement>('[data-for="frame:f"]').element.style
  expect([style.left, style.width]).toEqual(['1px', '300px'])
  return { canvas, style }
}

it('keeps the frame as far as what is held in it reaches, whatever is rendered meanwhile, and lets it go back', async () => {
  const { canvas, style } = await shown()
  canvas.vm.hold(held)
  expect([style.left, style.width]).toEqual(['-40px', '341px'])
  await canvas.setProps({ nodes: [{ id: 'n', position: { x: 0, y: 0 }, data: {}, selected: true } as unknown as ObjectNode], empty: 'Nothing inside yet' })
  expect(canvas.text()).toContain('Nothing inside yet')
  expect([style.left, style.width]).toEqual(['-40px', '341px'])
  canvas.vm.hold(undefined)
  expect([style.left, style.width]).toEqual(['1px', '300px'])
  await canvas.setProps({ empty: undefined })
  expect([style.left, style.width]).toEqual(['1px', '300px'])
})

it('renders none of what stands over the painting as the lines are laid anew and the same ones are chosen', async () => {
  const { canvas, style } = await shown()
  // Written by hand: a render would write over it.
  style.left = '77px'
  await canvas.setProps({ edges: [edge({ focusable: true })] })
  expect(style.left).toBe('77px')
  await canvas.setProps({ edges: [edge({ selected: false })] })
  expect(style.left).toBe('1px')
})

const line: Piece = { id: 'line:l', of: 'line', thing: 'l', box, items: [{ type: 'path', d: 'M 0 100 L 200 100' }] }
const hint = 'Relationship has no label'
/** With one line on it. */
async function withLine(edges: ConnectionEdge[]) {
  canvas = mounted()
  const picture = canvas.props('picture') as PagePicture
  picture.show({ title: '', credits: [], arrowheads: [], pieces: [line] })
  await canvas.setProps({ edges })
  await nextTick()
  return canvas
}

it('has a marker on a line the hints are about, where its label would be, and it goes along as the line is laid otherwise', async () => {
  const canvas = await withLine([edge({ selected: false, hints: [hint] })])
  const mark = canvas.get('.hint-mark-line')
  expect([mark.attributes('role'), mark.attributes('aria-label'), mark.attributes('transform')]).toEqual(['button', `Hint: ${hint}`, 'translate(100 100) scale(1)'])
  canvas.vm.hold({ ...held, put: [{ id: 'line:l' }], pieces: [{ ...line, items: [{ type: 'path', d: 'M 0 300 L 400 300' }] }] })
  expect(mark.attributes('transform')).toBe('translate(200 300) scale(1)')
  canvas.vm.hold(undefined)
  expect(mark.attributes('transform')).toBe('translate(100 100) scale(1)')
  await canvas.setProps({ edges: [edge({ selected: false })] })
  expect(canvas.find('.hint-mark-line').exists()).toBe(false)
})

it('has that marker beside the label as it is painted far out, as large as that, and where it was near once it waits', async () => {
  Object.defineProperties(HTMLElement.prototype, { clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 } })
  try {
    const label = (x: number, size: number): Piece['items'][number] => ({ type: 'text', part: 'label', x, y: 100, text: 'says', font: { size }, width: 4 * size, fill: { token: 'foreground' } })
    const near: Piece = { ...line, items: [...line.items, label(100, 12)] }
    const far: Record<string, Piece> = { 0.5: { ...near, as: 'far', items: [...line.items, label(300, 24)] }, 0.3: { ...near, as: 'waits', items: line.items } }
    const level = 'full' as const
    const picture: LivePicture = {
      edition: { value: undefined } as LivePicture['edition'],
      things: [near],
      keep: () => ({ gone: [], put: [{ id: near.id, box }], arrowheads: [] }),
      pieces: (_, zoom) => ({ level, holds: { from: zoom, to: zoom + 0.01 }, pieces: [far[zoom] ?? near] }),
      only: () => [],
      rest: () => ({ pieces: [], more: false }),
      see: () => {},
      light: () => [],
    }
    canvas = mounted()
    canvas.unmount()
    canvas = mount(DisplayCanvas, { props: { ...canvas.props(), picture, edges: [edge({ selected: false, hints: [hint] })] }, global, attachTo: document.body })
    await nextTick()
    const place = async (zoom: number) => {
      canvas!.vm.camera = { x: 0, y: 0, zoom }
      await nextTick()
      await nextTick()
      return canvas!.get('.hint-mark-line').attributes('transform')
    }
    // 18 left of the words, which end 4.8 under and begin 13.2 over their line, all of it twice as large.
    expect(await place(1)).toBe('translate(82 95.8) scale(1)')
    expect(await place(0.5)).toBe('translate(264 91.6) scale(2)')
    expect(await place(0.3)).toBe('translate(82 95.8) scale(1)')
    // What is in the hand has it as it is painted there.
    await place(0.5)
    canvas.vm.hold({ ...held, put: [{ id: near.id }], pieces: [{ ...far[0.5]!, items: [...line.items, label(400, 24)] }] })
    expect(canvas.get('.hint-mark-line').attributes('transform')).toBe('translate(364 91.6) scale(2)')
    canvas.vm.hold(undefined)
    expect(canvas.get('.hint-mark-line').attributes('transform')).toBe('translate(264 91.6) scale(2)')
    expect(await place(1)).toBe('translate(82 95.8) scale(1)')
  } finally {
    for (const name of ['clientWidth', 'clientHeight'] as const) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
  }
})

it('draws a line an agent just changed as one, for as long as the editor says so', async () => {
  Object.defineProperties(HTMLElement.prototype, { clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 } })
  try {
    const canvas = await withLine([edge({ selected: false, faded: true, touched: true })])
    const classes = () => [...canvas.get('[data-piece="line:l"]').element.classList].sort()
    expect(classes()).toEqual(['is-faded', 'is-touched'])
    await canvas.setProps({ edges: [edge({ selected: false })] })
    expect(classes()).toEqual([])
  } finally {
    for (const name of ['clientWidth', 'clientHeight'] as const) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
  }
})

it('says on which part of a diagram a press went down, also where that is a button, and moves its element with it', async () => {
  const presses: (Taking['piece'] | undefined)[] = []
  canvas = mounted([message!, change!, constraint!], { take: ({ piece }) => void presses.push(piece) })
  await nextTick()
  const on = (id: string) => canvas!.get<HTMLElement>(`[data-for="${id}"]`)
  const down = async (element: { trigger: (event: string) => Promise<unknown> }) => {
    await element.trigger('mousedown')
    window.dispatchEvent(new MouseEvent('mouseup'))
  }
  await down(on('message:m').get('.canvas-label-hit'))
  await down(on('stateChange:s'))
  await down(on('constraint:c').get('button'))
  await down(canvas.get('[data-testid="canvas-pane"]'))
  expect(presses).toEqual([
    { of: 'message', id: 'message:m', thing: 'm', box },
    { of: 'stateChange', id: 'stateChange:s', thing: 's', box },
    { of: 'constraint', id: 'constraint:c', thing: 'c', box },
    undefined,
  ])
  canvas.vm.hold({ ...held, put: [], pieces: [], moved: [{ id: 'message:m', by: { x: 0, y: 7 }, box }, { id: 'stateChange:s', by: { x: 5, y: 0 }, box }] })
  expect([on('message:m').attributes('transform'), on('stateChange:s').element.style.transform]).toEqual(['translate(0 7)', 'translate(5px, 0px)'])
  canvas.vm.hold(undefined)
  expect([on('message:m').attributes('transform'), on('stateChange:s').element.style.transform]).toEqual([undefined, ''])
})

// Kept from the link alone, the browser follows it itself: the page loads, and the diagram is left.
it.each([
  ['a pan', undefined],
  ['a drag', { move: () => {}, drop: () => {}, cancel: () => {} }],
])('presses nothing where %s ends, a link neither', async (_, grip) => {
  canvas = mounted([frame], { take: () => grip })
  await nextTick()
  const link = document.createElement('a')
  link.href = '/elsewhere'
  canvas.get('[data-testid="canvas-pane"]').element.append(link)
  const said: string[] = []
  link.addEventListener('click', () => said.push('pressed'))
  const mouse = (type: string, x: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x })
    link.dispatchEvent(event)
    return event
  }
  mouse('mousedown', 10)
  mouse('mousemove', 60)
  mouse('mouseup', 60)
  expect(mouse('click', 60).defaultPrevented).toBe(true)
  expect(said).toEqual([])
  // The next press is one of its own, however soon it comes.
  mouse('pointerdown', 60)
  mouse('mousedown', 60)
  mouse('mouseup', 60)
  link.addEventListener('click', (event) => event.preventDefault())
  mouse('click', 60)
  expect(said).toEqual(['pressed'])
})

// An Enter in a form is a click on its button, and comes before the timers of a busy page (J2).
it('leaves a key pressed right after a drag its click', async () => {
  canvas = mounted([frame], { take: () => ({ move: () => {}, drop: () => {}, cancel: () => {} }) })
  await nextTick()
  const pane = canvas.get('[data-testid="canvas-pane"]').element
  for (const [type, clientX] of [['mousedown', 10], ['mousemove', 60], ['mouseup', 60]] as const) pane.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  const click = new MouseEvent('click', { bubbles: true, cancelable: true })
  pane.dispatchEvent(click)
  expect(click.defaultPrevented).toBe(false)
})

/** A finger goes down on one thing, and the browser sends the click to another. */
async function tapped(down: string, click: string, detail = 1) {
  canvas = mounted([card('a'), card('b')], { nodes: [node('a'), node('b')] })
  await nextTick()
  const touch = new MouseEvent('pointerdown', { bubbles: true, clientX: 9, clientY: 9 })
  Object.defineProperty(touch, 'pointerType', { value: 'touch' })
  canvas.get(down).element.dispatchEvent(touch)
  canvas.get(click).element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
  const told = canvas.emitted<[ObjectNode[]]>('update:nodes')
  return { opened: canvas.emitted('pick')?.map(([on]) => on), selected: told?.at(-1)![0].filter(({ selected }) => selected).map(({ id }) => id) }
}
const [A, B, OPEN] = ['[data-for="card:a"]', '[data-for="card:b"]', '[data-for="card:a"] .canvas-open']

it('gives a tap to what the finger went down on, where WebKit sends the click to a button beside it (J120)', async () => {
  expect(await tapped(A, OPEN)).toEqual({ opened: undefined, selected: ['a'] })
  // The next press is its own again.
  canvas!.get(B).element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(canvas!.emitted<[ObjectNode[]]>('update:nodes')!.at(-1)![0].filter(({ selected }) => selected)).toMatchObject([{ id: 'b' }])
  canvas!.unmount()
  expect(await tapped(B, OPEN)).toEqual({ opened: undefined, selected: ['b'] })
  canvas!.unmount()
  expect(await tapped(OPEN, OPEN)).toEqual({ opened: [expect.objectContaining({ thing: 'a', part: 'open' })], selected: ['a'] })
  canvas!.unmount()
  expect(await tapped(OPEN, A)).toMatchObject({ opened: [{ thing: 'a', part: 'open' }] })
})

it('gives a click of the keyboard to the button that has it, whatever was tapped before', async () => {
  expect(await tapped(B, OPEN, 0)).toMatchObject({ opened: [{ thing: 'a', part: 'open' }] })
})

it('gives a press with Ctrl on a card to who takes it, and takes it back where that opens a menu, as on a Mac (J193)', async () => {
  const did: string[] = []
  canvas = mounted([card('a')], { nodes: [node('a')] })
  await canvas.setProps({ take: ({ card, adds }) => (did.push(`${card} ${adds}`), { move: () => did.push('moved'), drop: () => did.push('let go'), cancel: () => did.push('put back') }) })
  const mouse = (type: string, on: Element | Window, ctrlKey = true) => on.dispatchEvent(new MouseEvent(type, { bubbles: true, ctrlKey, clientX: 9, clientY: 9 }))
  const [on, ground] = [canvas.get(A).element, canvas.get('[data-testid="canvas-pane"]').element]
  mouse('mousedown', on)
  mouse('mousemove', window)
  mouse('mouseup', window)
  expect(did.splice(0)).toEqual(['a true', 'moved', 'let go'])
  mouse('mousedown', on)
  mouse('contextmenu', on)
  mouse('mousemove', window)
  mouse('mouseup', window)
  expect(did.splice(0)).toEqual(['a true', 'put back'])
  expect(canvas.emitted('menu')).toHaveLength(1)
  // Beside the cards it is nobody's, nor the view's.
  mouse('mousedown', ground)
  expect(did).toEqual([])
  mouse('mousedown', ground, false)
  expect(did).toEqual(['undefined false'])
})

it('has what keeps its size on the screen as large on a card that is selected later, the view as it was: the handle the tour tells of, the grips (J63, J68)', async () => {
  canvas = mounted([card('a')], { nodes: [node('a')] })
  await nextTick()
  canvas.vm.camera = { x: 0, y: 0, zoom: 0.5 }
  await nextTick()
  await canvas.setProps({ nodes: [{ ...node('a'), selected: true }] })
  await nextTick()
  const zoomOf = (on: string) => canvas!.get<HTMLElement>(on).element.style.getPropertyValue('--zoom')
  expect([zoomOf('.canvas-connect'), zoomOf('.canvas-grips')]).toEqual(['0.5', '0.5'])
})

it('tells that other things stand on it once they do, in the same turn of the page: what goes beside them is placed before they are seen (J77)', async () => {
  canvas = mounted([card('a')], { nodes: [node('a'), node('b')], onStands: () => told.push(canvas!.findAll('.canvas-card').length) })
  const told: number[] = []
  await nextTick()
  told.length = 0
  ;(canvas.props('picture') as PagePicture).show({ title: '', credits: [], arrowheads: [], pieces: [card('a'), card('b')] })
  await nextTick()
  expect(told).toEqual([2])
  // Not with the view: what stands there is the same.
  canvas.vm.camera = { x: 9, y: 9, zoom: 0.5 }
  await nextTick()
  expect(told).toEqual([2])
})

it('tells of what comes in pieces with the first and with the last, not with each: what is placed beside it would be placed anew in every frame of 1,000 cards that an undo brings back', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  try {
    const told: number[] = []
    const stood = () => canvas!.findAll('.canvas-card').length
    canvas = mounted([card('c0')], { onStands: () => told.push(stood()) })
    await nextTick()
    told.length = 0
    const cards = (many: number) => Array.from({ length: many }, (_, at) => card(`c${at}`))
    const show = (pieces: Piece[]) => ((canvas!.props('picture') as PagePicture).show({ title: '', credits: [], arrowheads: [], pieces }), nextTick())
    const next = () => (vi.advanceTimersToNextFrame(), nextTick())
    await show(cards(200))
    const first = stood()
    expect(first).toBeLessThan(100)
    await next()
    expect(stood()).toBeGreaterThan(first)
    expect(told).toEqual([first])
    // Another picture meanwhile is told of at once: a frame with its name comes before the cards that wait.
    await show([...cards(200), frame])
    expect(told).toEqual([first, stood()])
    while (stood() < 200) await next()
    expect(told).toHaveLength(3)
    expect(told.at(-1)).toBe(200)
  } finally {
    vi.useRealTimers()
  }
})

it('has what comes in pieces as large on the screen as the rest before it tells of it, and looks for it among what came alone', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  try {
    const cards = (many: number) => Array.from({ length: many }, (_, at) => card(`c${at}`))
    const opens = () => canvas!.findAll<HTMLElement>('.canvas-open').map(({ element }) => element.style.getPropertyValue('--zoom'))
    const told: string[][] = []
    canvas = mounted([card('c0')], { nodes: cards(200).map(({ thing }) => node(thing!)), onStands: () => told.push(opens()) })
    canvas.vm.camera = { x: 0, y: 0, zoom: 0.5 }
    await nextTick()
    told.length = 0
    ;(canvas.props('picture') as PagePicture).show({ title: '', credits: [], arrowheads: [], pieces: cards(200) })
    await nextTick()
    const lists = vi.spyOn(canvas.get('.canvas-running').element.nextElementSibling!, 'querySelectorAll')
    while (opens().length < 200) {
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(new Set(opens())).toEqual(new Set(['0.5']))
    }
    expect(lists).not.toHaveBeenCalled()
    expect(told.length).toBeGreaterThan(1)
    for (const each of told) expect(new Set(each)).toEqual(new Set(['0.5']))
  } finally {
    vi.useRealTimers()
  }
})

it('says that places are to come until the last element of a large diagram stands, and nothing of it for a small one it is left for', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  try {
    const names = Array.from({ length: 200 }, (_, at) => `c${at}`)
    canvas = mounted([card('a')])
    await nextTick()
    const picture = canvas.props('picture') as PagePicture
    const show = (pieces: Piece[]) => (picture.show({ title: '', credits: [], arrowheads: [], pieces }), nextTick())
    const told = () => (canvas!.emitted('waits') ?? []).flat()
    const stood = () => canvas!.findAll('[data-for^="card:"], .canvas-card').length
    await show(names.map(card))
    const each: [unknown, boolean][] = [[told().at(-1), stood() < 200]]
    while (vi.getTimerCount() > 0) {
      vi.advanceTimersToNextFrame()
      await nextTick()
      each.push([told().at(-1), stood() < 200])
    }
    expect(each.length).toBeGreaterThan(3)
    for (const [what, some] of each) expect(what).toBe(some ? 'places' : 'nothing')
    const since = told().length
    await show([card('b')])
    expect(told().slice(since)).not.toContain('places')
    expect(told().at(-1)).toBe('nothing')
  } finally {
    vi.useRealTimers()
  }
})

it('writes how large the view is shown on what keeps its size on the screen once the view rests, 500 of them at the most until the page is drawn', async () => {
  vi.useFakeTimers()
  try {
    const names = Array.from({ length: 600 }, (_, at) => `c${at}`)
    canvas = mounted(names.map(card), { nodes: names.map(node) })
    await nextTick()
    vi.runAllTimers()
    await nextTick()
    const all = [...(canvas.element as HTMLElement).querySelectorAll<HTMLElement>('.canvas-open')]
    const written = () => all.filter(({ style }) => style.getPropertyValue('--zoom') === '0.5').length
    canvas.vm.camera = { x: 0, y: 0, zoom: 0.5 }
    await nextTick()
    expect([all.length, written()]).toEqual([600, 0])
    // The view rests: a timer says so, and the frame that is drawn after it is the next.
    vi.advanceTimersByTime(150)
    vi.advanceTimersToNextFrame()
    expect(written()).toBe(500)
    vi.advanceTimersToNextFrame()
    expect(written()).toBe(600)
  } finally {
    vi.useRealTimers()
  }
})

it('looks where its panels are before it moves the view, and once more when the frame is drawn: asked in between, the browser lays the whole diagram out for each answer', async () => {
  let surface: CanvasSurface | undefined
  const Inside = defineComponent({ setup: () => ((surface = useCanvasSurface()), () => undefined) })
  canvas = mounted([card('a')], {}, { default: () => h(Inside) })
  await nextTick()
  const did: string[] = []
  const { getBoundingClientRect } = Element.prototype
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.display-canvas')) did.push('looked')
    return getBoundingClientRect.call(this)
  })
  const { setProperty } = CSSStyleDeclaration.prototype
  vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (this: CSSStyleDeclaration, ...said) {
    if (said[0] === 'transform') did.push('moved')
    setProperty.apply(this, said)
  })
  vi.useFakeTimers()
  try {
    void surface!.setViewport({ x: 0, y: 0, zoom: 0.4 })
    await nextTick()
    // The painting and what stands over it.
    expect(did).toEqual(['looked', 'moved', 'moved'])
    requestAnimationFrame(() => did.push('the last of the frame'))
    vi.advanceTimersToNextFrame()
    expect(did.slice(3)).toEqual(['the last of the frame'])
    vi.runOnlyPendingTimers()
    expect(did.slice(4)).toEqual(['looked'])
    // A hand on the view looks for nothing.
    did.length = 0
    canvas.vm.camera = { x: 9, y: 0, zoom: 0.4 }
    await nextTick()
    vi.runAllTimers()
    expect(did).toEqual(['moved', 'moved'])
  } finally {
    vi.useRealTimers()
    vi.restoreAllMocks()
  }
})

it('has a picture that is another one all over painted with the next frame, and what stands over it with the one after', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  Object.defineProperties(HTMLElement.prototype, { clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 } })
  try {
    canvas = mounted([line, card('a')])
    await nextTick()
    const picture = canvas.props('picture') as PagePicture & { mayWait?: boolean; much?: boolean }
    const at = (left: number) => {
      const rect = { ...box, x: left }
      picture.show({ title: '', credits: [], arrowheads: [], pieces: [line, { ...card('a'), box: rect, rect, items: [{ type: 'rect', ...rect }] }] })
      return nextTick()
    }
    const shown = () => [canvas!.find('[data-piece="card:a"] rect').attributes('x'), canvas!.get<HTMLElement>('[data-for="card:a"]').element.style.left]
    await at(1)
    Object.assign(picture, { mayWait: true, much: true })
    await at(50)
    expect(shown()).toEqual(['1', '1px'])
    vi.advanceTimersToNextFrame()
    await nextTick()
    expect(shown()).toEqual(['50', '1px'])
    // Little that comes meanwhile comes along.
    picture.much = false
    await at(60)
    for (const seen of [['60', '1px'], ['60', '1px'], ['60', '60px']]) {
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(shown()).toEqual(seen)
    }
    picture.much = true
    // It says that it is not painted yet from when the picture is another one until the last of it is there.
    const told = () => (canvas!.emitted('waits') ?? []).flat()
    const before = told().length
    await at(65)
    expect(told().slice(before)).toEqual(['places'])
    for (const seen of [['65', '60px'], ['65', '60px'], ['65', '65px']]) {
      expect(told().slice(before)).toEqual(['places'])
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(shown()).toEqual(seen)
    }
    expect(told().slice(before)).toEqual(['places', 'nothing'])
    // Of what is painted in the same go it does not say that it takes time: that would be on and off within a frame.
    Object.assign(picture, { mayWait: false, much: false })
    const since = told().length
    await at(68)
    expect(shown()).toEqual(['68', '68px'])
    expect(told().slice(since)).not.toContain('places')
    expect(told().at(-1)).toBe('nothing')
    Object.assign(picture, { mayWait: true, much: true })
    // Something is held meanwhile: on the picture as it is.
    await at(70)
    canvas.vm.hold({ ...held, put: [], pieces: [] })
    await nextTick()
    expect(shown()).toEqual(['70', '70px'])
    canvas.vm.hold(undefined)
    // A little is another one, and what came before it was not shown yet.
    await at(80)
    picture.mayWait = false
    await at(90)
    expect(shown()).toEqual(['90', '90px'])
  } finally {
    for (const name of ['clientWidth', 'clientHeight'] as const) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
    vi.useRealTimers()
  }
})
