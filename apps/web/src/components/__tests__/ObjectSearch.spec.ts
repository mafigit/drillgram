import { expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ObjectSearch from '../ObjectSearch.vue'
import type { Found } from '../ObjectSearch.vue'

// The search (J11). It is in the header of every diagram and closed nearly always: what it looks
// through is every box of the workspace, which each change of a large one worked out anew (#119).

it('asks for what it looks through only while it is open', async () => {
  const objects = vi.fn<() => Found[]>(() => [{ id: 'shop', name: 'Online Shop', kind: 'softwareSystem' }])
  const wrapper = mount(ObjectSearch, { props: { objects }, attachTo: document.body })
  await nextTick()
  expect(objects).not.toHaveBeenCalled()
  await wrapper.setProps({ open: true })
  await vi.waitFor(() => expect(document.querySelector('[role=option]')?.textContent).toContain('Online Shop'))
  expect(objects).toHaveBeenCalled()
  wrapper.unmount()
})
