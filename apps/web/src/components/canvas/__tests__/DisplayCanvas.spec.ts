import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it } from 'vitest'
import type { Piece } from '../../../scene/picture'
import DisplayCanvas from '../DisplayCanvas.vue'
import { handleToRead } from '../handles'
import { PagePicture } from '../livePicture'
import type { Otherwise } from '../painter'
import type { ConnectionEdge, ObjectNode } from '../types'

// What stands over the painting while something is held, whatever else the page does meanwhile
// (DisplayCanvas.vue): the lines are laid anew for where a card would land, and the hand rests.
const box = { x: 1, y: 2, width: 300, height: 200 }
const frame: Piece = { id: 'frame:f', of: 'frame', thing: 'f', box, rect: box, items: [] }
const wider = { x: -40, y: 2, width: 341, height: 200 }
const held: Otherwise = { moved: [], gone: [], put: [{ id: 'frame:f' }], pieces: [{ ...frame, box: wider, rect: wider }], arrowheads: [] }
const edge = (more: Partial<ConnectionEdge> = {}) => ({ id: 'l', source: 'a', target: 'b', selected: true, ...more }) as ConnectionEdge

let canvas: ReturnType<typeof mounted> | undefined
function mounted() {
  const picture = new PagePicture()
  picture.show({ title: '', credits: [], arrowheads: [], pieces: [frame] })
  return mount(DisplayCanvas, { props: { picture, handle: handleToRead, icon: () => undefined, nodes: [], edges: [edge()], minZoom: 0.1, maxZoom: 2 }, attachTo: document.body })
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
  await canvas.setProps({ edges: [edge({ animated: true })] })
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
  const canvas = await withLine([edge({ selected: false, data: { labelling: false, hints: [hint] } })])
  const mark = canvas.get('.hint-mark-line')
  expect([mark.attributes('role'), mark.attributes('aria-label'), mark.attributes('transform')]).toEqual(['button', `Hint: ${hint}`, 'translate(100 100) scale(1)'])
  canvas.vm.hold({ ...held, put: [{ id: 'line:l' }], pieces: [{ ...line, items: [{ type: 'path', d: 'M 0 300 L 400 300' }] }] })
  expect(mark.attributes('transform')).toBe('translate(200 300) scale(1)')
  canvas.vm.hold(undefined)
  expect(mark.attributes('transform')).toBe('translate(100 100) scale(1)')
  await canvas.setProps({ edges: [edge({ selected: false })] })
  expect(canvas.find('.hint-mark-line').exists()).toBe(false)
})

it('draws a line an agent just changed as one, for as long as the editor says so', async () => {
  Object.defineProperties(HTMLElement.prototype, { clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 } })
  try {
    const canvas = await withLine([edge({ selected: false, class: 'faded agent-touched' })])
    const classes = () => [...canvas.get('[data-piece="line:l"]').element.classList].sort()
    expect(classes()).toEqual(['is-faded', 'is-touched'])
    await canvas.setProps({ edges: [edge({ selected: false })] })
    expect(classes()).toEqual([])
  } finally {
    for (const name of ['clientWidth', 'clientHeight'] as const) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
  }
})
