import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import BroughtNotices from '../BroughtNotices.vue'
import { followNotices, loadNotices } from '../../composables/useBroughtNotices'
import { clearErrors, useErrors } from '../../composables/useErrors'

// The cards that say what did not fit as a git file came in (J199): what others wrote is text, and one is there until
// it is closed.

const over = { title: '2 values were written over', says: ['The name of "Shop": "Shop" before, "Web shop" now', 'The position of "Shop"'] }
const notices = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: async () => {} }) }))
vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    get: async (path: string) => {
      if (path.endsWith('/notices')) return notices.list
      throw new TypeError('no answer')
    },
  },
}))

const left = (id: string) => ({ id, ago: 60, file: 'kept', notice: { title: '1 change was left out', says: 'It did not fit.', leftOut: [{ entry: 'b', says: 'Renamed "<img src=x>"', why: 'Why.' }], open: 'Open as a workspace', overwritten: over } })
let leave = () => {}
beforeEach(() => localStorage.clear())
afterEach(() => (leave(), clearErrors()))

async function shown(list: unknown[]) {
  notices.list = list
  leave = followNotices('w1')
  await loadNotices('w1')
  return mount(BroughtNotices)
}

it('shows three at once, the newest first, and the next as one is closed', async () => {
  const wrapper = await shown(['e', 'd', 'c', 'b'].map(left))
  const cards = () => wrapper.findAll('[role="status"]')
  expect(cards()).toHaveLength(3)
  expect(cards()[0]!.text()).toContain('1 change was left out')
  expect(cards()[0]!.text()).toContain('Renamed "<img src=x>"')
  expect(wrapper.find('img').exists()).toBe(false)
  // What was written over is folded away.
  expect(cards()[0]!.find('details').attributes('open')).toBeUndefined()
  for (const count of [3, 2, 1, 0]) {
    await cards()[0]!.find('[aria-label="Close"]').trigger('click')
    expect(cards()).toHaveLength(count)
  }
})

it('has no copy to open where nothing is missing, and shows then what was written over', async () => {
  const wrapper = await shown([{ id: 'a', ago: null, file: '', notice: { title: over.title, says: 'Both sides changed them.', leftOut: [], overwritten: over } }])
  expect(wrapper.find('details').attributes('open')).toBeDefined()
  expect(wrapper.findAll('button').map((one) => one.attributes('aria-label') ?? one.text())).toEqual(['Close'])
})

it('says on a card that the copy was not opened', async () => {
  const wrapper = await shown([left('a')])
  await wrapper.findAll('button').find((one) => one.text() === 'Open as a workspace')!.trigger('click')
  await flushPromises()
  expect(useErrors().errors.value.map((card) => card.text)).toEqual([expect.stringMatching(/^The copy was not opened\. .*does not/)])
})
