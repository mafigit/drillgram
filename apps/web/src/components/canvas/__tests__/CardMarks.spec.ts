import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, shallowRef } from 'vue'
import CardMarks from '../CardMarks.vue'
import { CANVAS_ACTIONS, CANVAS_HINTS } from '../types'

describe('the marks of a card', () => {
  /** A card with these hints, and how often it was drawn anew. */
  const marks = (first: ReadonlyMap<string, readonly string[]>) => {
    const hints = shallowRef(first)
    let again = 0
    const wrapper = mount(CardMarks, {
      props: { id: 'shop', name: 'Shop' },
      global: { provide: { [CANVAS_HINTS as symbol]: computed(() => hints.value), [CANVAS_ACTIONS as symbol]: {} }, mixins: [{ updated: () => void again++ }] },
    })
    return { hints, wrapper, again: () => again }
  }

  // The editor works out the hints of all cards with every change of the workspace (#105).
  it('are not drawn anew where the hints of all cards are worked out again and are the same', async () => {
    const { hints, wrapper, again } = marks(new Map([['shop', ['No description']]]))
    hints.value = new Map([['shop', ['No description']], ['other', ['No line']]])
    await nextTick()
    expect(again()).toBe(0)
    hints.value = new Map([['shop', ['No description', 'No line']]])
    await nextTick()
    expect(again()).toBe(1)
    expect(wrapper.get('button').attributes('title')).toBe('No description\nNo line')
  })

  it('nor where there are none, before and after', async () => {
    const { hints, wrapper, again } = marks(new Map())
    hints.value = new Map([['other', ['No line']]])
    await nextTick()
    expect(again()).toBe(0)
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
