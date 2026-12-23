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
