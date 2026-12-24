import { mount } from '@vue/test-utils'
import { nextTick, shallowReactive } from 'vue'
import { afterEach, expect, it } from 'vitest'
import type { DisplayItem } from '../../../scene/display'
import type { Piece } from '../../../scene/picture'
import CanvasThings from '../CanvasThings.vue'
import { handleToRead } from '../handles'
import type { ObjectNode } from '../types'

// What stands over the painting goes by what is painted far out where a hand is, and with the names
// of frames (CanvasThings.vue), and is told nothing of all the rest: a zoom renders none of it.
const rect = { x: 0, y: 0, width: 200, height: 100 }
const run = (part: 'title' | 'type', text: string, y: number, more: object = {}): DisplayItem => ({ type: 'text', part, text, x: 100, y, font: { size: 10 }, width: text.length * 6, anchor: 'middle', ...more }) as DisplayItem
const text = (more: object): DisplayItem => ({ type: 'group', part: 'text', at: { x: 13, y: 60 }, items: [], ...more })
const card = (id: string, ...items: DisplayItem[]): Piece => ({ id: `card:${id}`, of: 'card', thing: id, name: 'Online Shop', box: rect, rect, items })
const group = (...items: DisplayItem[]): Piece => ({ id: 'group:g', of: 'group', thing: 'g', name: 'web', data: { name: 'web' }, box: rect, rect, items })
const near = (id: string) => card(id, run('title', 'Online Shop', 20), text({}))
const node = (id: string) => ({ id, position: { x: 0, y: 0 }, data: { name: 'Online Shop', description: 'Sells [books](https://example.org)' } }) as unknown as ObjectNode

let things: ReturnType<typeof mounted> | undefined
function mounted() {
  const far = shallowReactive(new Map<string, Piece>())
  const wrapper = mount(CanvasThings, {
    props: { pieces: [group(run('title', 'web', 20), run('type', '[VM]', 34)), near('a'), near('b')], handle: handleToRead, nodes: new Map(['a', 'b'].map((id) => [id, node(id)])), chosen: new Set<string>(), keys: 'keys', far },
    // The tools of a card are its own matter, and ask the canvas around them.
    global: { stubs: { CardTools: { render: () => null, methods: { place: () => undefined } } } },
    attachTo: document.body,
  })
  return { wrapper, far }
}
afterEach(() => things?.wrapper.unmount())

it('has the name and the text of the card a hand is on where they are painted far out, and those of no other', async () => {
  things = mounted()
  const { wrapper, far } = things
  const of = (id: string) => wrapper.get(`[data-for="card:${id}"]`)
  const name = (id: string) => of(id).get<HTMLElement>('[data-card-name]').element
  const written = (id: string) => of(id).get<HTMLElement>('.canvas-text')
  const [top, words] = [name('a').style.top, wrapper.text()]
  const larger = (id: string, ...more: DisplayItem[]) => far.set(`card:${id}`, { ...card(id, run('title', 'Online…', 40, { full: 'Online Shop', font: { size: 20 } }), ...more), as: 'larger 1' })
  for (const id of ['a', 'b']) larger(id, text({ at: { x: 20, y: 50 }, scale: 2 }))
  await nextTick()
  expect([name('a').style.top, name('b').style.top, name('a').title]).toEqual([top, top, ''])

  await of('a').trigger('pointerover')
  expect(name('a').style.top).toBe('18px')
  expect(name('a').title).toBe('Online Shop')
  expect(written('a').element.style.transform).toBe('scale(2)')
  expect([name('b').style.top, written('b').element.style.transform]).toEqual([top, ''])
  // The text waits: what cannot be seen is not pressed, and is said all the same.
  larger('a')
  await nextTick()
  expect(written('a').classes()).toContain('is-waiting')
  expect(wrapper.text()).toBe(words)
  // Near again, and the keyboard on a link of the other.
  far.clear()
  await nextTick()
  expect([name('a').style.top, name('a').title]).toEqual([top, ''])
  expect(written('a').classes()).not.toContain('is-waiting')
  larger('b')
  await of('b').get('a').trigger('focusin')
  expect(name('b').style.top).toBe('18px')
})

it('has what opens a box with parts where its badge is painted, however low a long name has it, and near where it was', async () => {
  const round = { type: 'circle', cx: 60, cy: 110, r: 25 } as DisplayItem
  const open = (...items: DisplayItem[]) => ({ type: 'group', part: 'open', title: 'Open Online Shop, 2 parts', items }) as DisplayItem
  const { wrapper, far } = (things = mounted())
  await wrapper.setProps({ pieces: [{ ...near('a'), items: [...near('a').items, open({ type: 'group', items: [] })] }] })
  const { style } = wrapper.get<HTMLElement>('.canvas-open').element
  // The canvas writes the zoom there by hand (DisplayCanvas.vue), which stays.
  style.setProperty('--zoom', '0.4')
  const place = () => [style.left, style.top, style.translate, style.width, style.getPropertyValue('--zoom')]
  expect(place()).toEqual(['', '', '', '', '0.4'])
  far.set('card:a', { ...near('a'), items: [open(round)], as: '3' })
  await nextTick()
  expect(place()).toEqual(['60px', '110px', '-50% -50%', '', '0.4'])
  far.clear()
  await nextTick()
  expect(place()).toEqual(['', '', '', '', '0.4'])
})

it('has what opens a box without parts on its card from its corner on far out, no smaller for the chip of its kind there, which is pressed with it', async () => {
  const chip = { type: 'group', part: 'open', title: 'Open Online Shop', items: [{ type: 'group', part: 'kind', items: [{ type: 'rect', x: -6, y: -7, width: 22, height: 22 }] }] } as unknown as DisplayItem
  const { wrapper, far } = (things = mounted())
  await wrapper.setProps({ pieces: [{ ...near('a'), items: [...near('a').items, chip] }] })
  const { style, classList } = wrapper.get<HTMLElement>('.canvas-open').element
  const chipAt = () => ['x', 'y', 'width', 'height'].map((side) => style.getPropertyValue(`--chip-${side}`))
  far.set('card:a', { ...near('a'), items: [chip], as: '3' })
  await nextTick()
  // With half the line around it.
  expect(chipAt()).toEqual(['-6.5px', '-7.5px', '23px', '23px'])
  // As large as main.css has it at each zoom: 24 px of the screen, not what the chip is.
  expect([style.left, style.top, style.width, style.height]).toEqual(['0px', '0px', '', ''])
  expect(classList).toContain('on-chip')
  far.clear()
  await wrapper.setProps({ pieces: [near('a'), { ...near('b'), items: [...near('b').items, { type: 'group', part: 'open', title: 'Open Online Shop', items: [{ type: 'group', items: [] }] } as unknown as DisplayItem] }] })
  const open = wrapper.get<HTMLElement>('.canvas-open').element
  expect([open.style.left, open.className.includes('on-')]).toEqual(['', false])
})

it("has a frame's name to press where it is painted far out, and renders nothing else for it", async () => {
  things = mounted()
  const { wrapper, far } = things
  const button = wrapper.get<HTMLElement>('.canvas-frame-name').element
  const card = wrapper.get<HTMLElement>('[data-for="card:a"]').element
  const top = button.style.top
  // Written by hand: a render of the card would write over it, were it not for what it is told.
  wrapper.get<HTMLElement>('[data-testid=card-group]').element.style.left = '77px'
  far.set('group:g', { ...group(run('title', 'web', 40, { font: { size: 24 } }), run('type', '[VM]', 60, { font: { size: 14 } })), as: 'larger 1' })
  await nextTick()
  expect(parseFloat(button.style.top)).toBeCloseTo(13.6)
  expect(button.textContent).toBe('web[VM]')
  expect(wrapper.get<HTMLElement>('[data-testid=card-group]').element.style.left).toBe('77px')
  expect(card.style.left).toBe('0px')
  far.clear()
  await nextTick()
  expect(button.style.top).toBe(top)
})

it('renders of cards, lines and messages those that come or are others, also where they come between the ones there, and none of the rest', async () => {
  const course: DisplayItem = { type: 'path', d: 'M 0 0 L 9 9' } as DisplayItem
  const ofKind = (of: 'card' | 'line' | 'message', id: string) => (of === 'card' ? near(id) : { id: `${of}:${id}`, of, thing: id, name: id, box: rect, items: [course] }) as Piece
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  const of = (...ids: string[]) => (['line', 'card', 'message'] as const).flatMap((kind) => ids.map((id) => ofKindOnce(kind, id)))
  const made = new Map<string, Piece>()
  const ofKindOnce = (kind: 'card' | 'line' | 'message', id: string) => {
    const key = `${kind}:${id}`
    if (!made.has(key)) made.set(key, ofKind(kind, id))
    return made.get(key)!
  }
  let rendered: string[] = []
  // What an element is called is read as it is rendered, and only then.
  const handle = (piece: Piece) => ({ role: piece.of === 'message' ? 'img' : 'group', get label() { return (rendered.push(piece.id), piece.id) } }) as unknown as ReturnType<typeof handleToRead>
  const wrapper = mount(CanvasThings, {
    props: { pieces: of('c', 'd'), handle, nodes: new Map(names.map((id) => [id, node(id)])), chosen: new Set<string>(), keys: 'keys' },
    global: { stubs: { CardTools: true } },
    attachTo: document.body,
  })
  things = { wrapper, far: new Map() } as unknown as typeof things
  const there = () => wrapper.findAll('[data-for]').map((one) => one.attributes('data-for'))
  const show = async (...ids: string[]) => {
    rendered = []
    const before = new Map(wrapper.findAll('[data-for]').map((one) => [one.attributes('data-for'), one.element]))
    await wrapper.setProps({ pieces: of(...ids) })
    // In the order they are read in, and what stays is the element it was.
    expect(there()).toEqual(of(...ids).map(({ id }) => id))
    for (const one of wrapper.findAll('[data-for]')) if (before.has(one.attributes('data-for'))) expect(one.element).toBe(before.get(one.attributes('data-for')))
    return rendered
  }
  const each = (...ids: string[]) => ['line', 'card', 'message'].flatMap((kind) => ids.map((id) => `${kind}:${id}`))
  expect(rendered).toEqual(each('c', 'd'))
  expect(await show('a', 'c', 'd')).toEqual(each('a'))
  expect(await show('a', 'b', 'c', 'e', 'd', 'f')).toEqual(each('b', 'e', 'f'))
  expect(await show('b', 'c', 'f')).toEqual([])
  expect(await show('f', 'c', 'b')).toEqual([])
  // One that is another one, and one that is chosen, in their places.
  made.set('card:c', { ...made.get('card:c')! })
  expect(await show('f', 'c', 'b')).toEqual(['card:c'])
  rendered = []
  await wrapper.setProps({ chosen: new Set(['b']) })
  expect(rendered).toEqual(['line:b'])
  expect(wrapper.get('[data-for="line:b"]').classes()).toContain('selected')
})
