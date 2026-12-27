import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import GatherDialog from '../GatherDialog.vue'

// The dialog that gathers a landscape (J99): what it says is a module's (session/bringMenus.ts), which the
// native apps have from the core. Here, that it shows that, and what it hands on to be read.

const known = vi.hoisted(() => ({ list: [] as { id: string; name: string }[], load: async () => {} }))
vi.mock('../../composables/useWorkspaces', async () => {
  const { shallowRef } = await import('vue')
  const workspaces = shallowRef<{ id: string; name: string }[]>([])
  return {
    useWorkspaces: () => ({
      workspaces,
      load: async () => {
        await known.load()
        workspaces.value = known.list
      },
    }),
  }
})

let wrapper: VueWrapper | undefined
beforeEach(() => {
  known.list = [{ id: 'w0', name: 'Landscape' }]
  known.load = async () => {}
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

const textOf = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim()
const button = (name: string) => [...document.querySelectorAll('button')].find((one) => textOf(one) === name)

async function opened(sources: { workspace: string; name: string }[] = [], gather = vi.fn(async () => {})) {
  wrapper = mount(GatherDialog, { props: { current: 'w0', sources, gather }, attachTo: document.body })
  await (wrapper.vm as unknown as { start: () => Promise<void> }).start()
  await flushPromises()
  return { dialog: document.querySelector<HTMLElement>('[role="dialog"]')!, gather }
}

describe('the dialog that gathers from other workspaces (J99)', () => {
  it('says what a landscape needs where there is no other workspace, and offers to make one', async () => {
    const { dialog } = await opened()
    expect(textOf(dialog.querySelector('h2'))).toBe('Import from other workspaces')
    expect(textOf(dialog)).toContain('The people and software systems on the Overview of each workspace come here as linked boxes, with what connects them. Their names and descriptions stay theirs; Undo takes it back.')
    expect(textOf(dialog.querySelector('fieldset p'))).toBe('There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its Overview; then gather them here.')
    expect(button('New workspace')).toBeDefined()
    expect(button('Update from sources')).toBeUndefined()
    expect(button('Gather')!.disabled).toBe(true)
  })

  it('lists the others, not the open one, marks those gathered, and names the sources as they were', async () => {
    known.list = [{ id: 'w2', name: 'Core team' }, { id: 'w0', name: 'Landscape' }, { id: 'w1', name: 'Payments, renamed' }]
    const { dialog, gather } = await opened([{ workspace: 'w1', name: 'Payments team' }, { workspace: 'gone', name: 'Old team' }])
    expect(textOf(dialog.querySelector('legend'))).toBe('Workspaces')
    expect([...dialog.querySelectorAll('label')].map(textOf)).toEqual(['Core team', 'Payments, renamed gathered'])
    expect(textOf(dialog.querySelector('section h3'))).toBe('Sources')
    expect([...dialog.querySelectorAll('ul[aria-label="Sources"] li')].map(textOf)).toEqual(['Payments team', 'Old team'])
    // Read again under the names they have now; one that is gone keeps its own.
    button('Update from sources')!.click()
    await flushPromises()
    expect(gather).toHaveBeenCalledWith([{ workspace: 'w1', name: 'Payments, renamed' }, { workspace: 'gone', name: 'Old team' }], true)
  })

  it('hands on those ticked, in the order of the list', async () => {
    known.list = [{ id: 'w2', name: 'Core team' }, { id: 'w1', name: 'Payments team' }]
    const { dialog, gather } = await opened()
    for (const box of [...dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].reverse()) {
      box.click()
      await flushPromises()
    }
    dialog.querySelector('form')!.requestSubmit()
    await flushPromises()
    expect(gather).toHaveBeenCalledWith([{ workspace: 'w2', name: 'Core team' }, { workspace: 'w1', name: 'Payments team' }], false)
  })

  it('says at the field that the list could not be read', async () => {
    known.load = async () => {
      throw new Error('offline')
    }
    const { dialog } = await opened()
    expect(textOf(dialog.querySelector('[role="alert"]'))).toBe('The list of workspaces could not be read. Try again in a moment.')
  })
})
