import { mount } from '@vue/test-utils'
import { defineComponent, h, shallowRef } from 'vue'
import { afterEach, expect, it } from 'vitest'
import { useCanvasKeys } from '../useCanvasKeys'

// The cards are one stop of Tab, whatever comes and goes on the canvas (cardFocus.ts), and what
// comes and goes on one card has none of the others looked into: a thousand of them for each drop (#105).
const card = (id: string) => `<div class="canvas-card" data-id="${id}" tabindex="-1"><button>Open</button></div>`
const CANVAS = `<div class="display-canvas"><div class="canvas-painting"></div><div class="cards">${['a', 'b', 'c'].map(card).join('')}</div></div>`

let left: (() => void) | undefined
afterEach(() => left?.())
async function shown() {
  const root = shallowRef<HTMLElement>()
  const host = document.createElement('div')
  host.innerHTML = CANVAS
  document.body.append(host)
  const editor = mount(
    defineComponent(() => {
      useCanvasKeys({ canvas: root, bar: shallowRef(), barFor: () => undefined, enabled: () => true, move: () => {}, rest: () => {} } as never)
      return () => h('div')
    }),
  )
  left = () => (editor.unmount(), host.remove())
  root.value = host
  await drawn()
  const looked: string[] = []
  const watched = (one: Element) => (one.querySelectorAll = (what: string) => (looked.push((one as HTMLElement).dataset.id!), Element.prototype.querySelectorAll.call(one, what)))
  host.querySelectorAll('.canvas-card').forEach(watched)
  return { host, looked, cards: host.querySelector('.cards')!, stops: () => [...host.querySelectorAll<HTMLElement>('.canvas-card, button')].filter(({ tabIndex }) => tabIndex >= 0).map((one) => one.dataset.id ?? `${one.closest<HTMLElement>('.canvas-card')!.dataset.id} ${one.textContent}`) }
}
/** What is told of a change of the page comes after it, and what is done then once more. */
const drawn = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

it('keeps one stop of Tab as cards come, alone and with what holds them, and something comes on one', async () => {
  const { cards, looked, stops } = await shown()
  expect(stops()).toEqual(['a', 'a Open'])
  cards.insertAdjacentHTML('beforeend', card('d'))
  await drawn()
  expect([stops(), looked]).toEqual([['a', 'a Open'], []])
  cards.insertAdjacentHTML('beforeend', `<div>${card('e')}${card('f')}</div>`)
  await drawn()
  expect([stops(), looked]).toEqual([['a', 'a Open'], []])
  cards.children[1]!.insertAdjacentHTML('beforeend', '<span><button>Hint</button></span>')
  await drawn()
  expect([stops(), looked]).toEqual([['a', 'a Open'], ['b']])
  cards.children[0]!.insertAdjacentHTML('beforeend', '<button>More</button>')
  await drawn()
  expect([stops(), looked]).toEqual([['a', 'a Open', 'a More'], ['b', 'a']])
})

it('gives Tab to another card where the one that had it is gone', async () => {
  const { cards, looked, stops } = await shown()
  cards.children[0]!.remove()
  await drawn()
  expect([stops(), looked]).toEqual([['b', 'b Open'], ['b']])
})

it('looks at no card for what is painted', async () => {
  const { host, looked } = await shown()
  host.querySelector('.canvas-painting')!.innerHTML = '<p></p>'
  await drawn()
  expect(looked).toEqual([])
})
