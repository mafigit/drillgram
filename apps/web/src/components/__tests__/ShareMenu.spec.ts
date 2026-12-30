import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { h, ref, shallowRef, toValue } from 'vue'
import ShareMenu from '../ShareMenu.vue'
import { dismissError, useErrors } from '../../composables/useErrors'
import { PartNotLoaded } from '../../lib/partArriving'

// "Share" (J19) while what shares is on its way, and where it does not come.

vi.mock('vue-router', () => ({ useRouter: () => ({ push: async () => {} }) }))

const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
const { errors } = useErrors()
const cards = () => errors.value.map(({ text }) => toValue(text))

/** The names it was started with, and how each start goes. */
let started: { name: string; ends: (failure?: Error) => void }[]
const sharing = () => ({
  role: 'host', state: ref('off'), people: ref([]), you: ref(), link: ref(), pointers: ref([]), selections: ref([]),
  start: (name: string) => new Promise<void>((done, fail) => started.push({ name, ends: (failure) => (failure ? fail(failure) : done()) })),
  stop: () => {}, point: () => {}, select: () => {},
})
let page: VueWrapper
/** What the page the menu is on has open. */
const shown = shallowRef<unknown>()
const form = () => document.querySelector<HTMLFormElement>('form[aria-label="Share"]')
async function pressStart() {
  form()!.dispatchEvent(new Event('submit', { cancelable: true }))
  await flushPromises()
}
beforeEach(async () => {
  started = []
  localStorage.setItem('drillgram.name', 'Ada')
  shown.value = sharing()
  page = mount(() => h(ShareMenu, { sharing: shown.value as never }), { attachTo: document.body })
  ;(page.findComponent(ShareMenu).vm as unknown as { open: () => void }).open()
  await flushPromises()
  const field = form()!.querySelector('input')!
  field.value = 'Ada'
  field.dispatchEvent(new Event('input'))
  await flushPromises()
})
afterEach(() => {
  page.unmount()
  for (const { id } of errors.value) dismissError(id)
  localStorage.clear()
})

it('works on it from the press on, and says on a card with "Try again" that it did not come', async () => {
  await pressStart()
  expect(form()!.getAttribute('aria-busy')).toBe('true')
  started[0]!.ends(new PartNotLoaded(false))
  await flushPromises()
  expect(cards()).toEqual([NOT_LOADED])
  expect(form()!.getAttribute('aria-busy')).toBe('false')

  errors.value[0]!.action!.press()
  await flushPromises()
  expect(cards()).toEqual([])
  expect(form()!.getAttribute('aria-busy')).toBe('true')
  expect(started.map(({ name }) => name)).toEqual(['Ada', 'Ada'])
  started[1]!.ends()
  await flushPromises()
  expect(cards()).toEqual([])
})

it.each([
  ['the workspace is left', () => page.unmount()],
  ['another one is opened', () => (shown.value = sharing())],
])('takes the card away when %s: "Try again" would share something else', async (_, leaves) => {
  await pressStart()
  started[0]!.ends(new PartNotLoaded(false))
  await flushPromises()
  expect(cards()).toEqual([NOT_LOADED])
  leaves()
  await flushPromises()
  expect(cards()).toEqual([])
})
