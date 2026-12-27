import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import type { LogEntry } from '@drillgram/model'
import type { Unsent } from '../../collab/unsent'
import { clearErrors, dismissError, useErrors } from '../../composables/useErrors'
import type { Problem } from '../../lib/workspaceLog'
import SharedPage from '../SharedPage.vue'
import WorkspacePage from '../WorkspacePage.vue'

// What the pages say of what the log of an open workspace tells them, on cards: which card says it, which
// stays, and which goes. What the log tells, and when, is lib/__tests__/workspaceLog.spec.ts.

const open = vi.hoisted(() => ({ say: (() => {}) as (problem: Problem) => void, unsent: undefined as Unsent | undefined }))
vi.mock('vue-router', () => ({ useRoute: () => ({ hash: '#key', fullPath: '/' }), useRouter: () => ({ replace: async () => {} }), RouterLink: {} }))
vi.mock('../../composables/useWorkspaceStore', () => ({
  openWorkspaceStore: async (_id: string, say: typeof open.say) => {
    open.say = say
    return {}
  },
  openSharedStore: async (_room: string, _key: string, _name: string, say: typeof open.say, _ended: unknown, unsent: Unsent) => {
    Object.assign(open, { say, unsent })
    return { dropped: [], sharing: { stop: () => {} } }
  },
}))

let page: VueWrapper | undefined
const { errors } = useErrors()
const cards = () => errors.value.map(({ text }) => text)
beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  page?.unmount()
  for (const { id } of errors.value) dismissError(id)
  vi.useRealTimers()
})
/** Time goes by, and the diagram is changed, which takes away what was only a word on the moment. */
const later = () => {
  vi.advanceTimersByTime(60_000)
  clearErrors()
}

describe('a page with a workspace of its own', () => {
  beforeEach(async () => {
    page = shallowMount(WorkspacePage, { props: { workspace: 'w' } })
    await flushPromises()
  })

  it('goes on saying that changes wait to be written when one more is too large to be made (J197)', () => {
    open.say('offline')
    open.say('tooLarge')
    expect(cards()).toEqual([expect.stringContaining('The server does not answer'), expect.stringContaining('This is too large for one change')])
    later()
    expect(cards()).toEqual([expect.stringContaining('The server does not answer')])
    open.say('online')
    expect(cards()).toEqual([])
  })

  it.each([
    ['takenBack', 'It was taken back; what you did since is kept'],
    ['takenBackWithMore', 'It was taken back, and with it what you did since that needs it'],
  ] as const)('says that work was taken back for its size until somebody has read it: %s (J197)', (problem, says) => {
    open.say(problem)
    later()
    expect(cards()).toEqual([expect.stringContaining(says)])
  })
})

describe('the page of a guest', () => {
  const said = (id: string, text: string): LogEntry => ({ id, type: 'comment', at: '2026-01-01T09:00:00.000Z', event: { type: 'started', thread: id, comment: id, view: 'landscape', at: { x: 0, y: 0 }, author: 'Ben', text } })
  beforeEach(async () => {
    localStorage.clear()
    page = shallowMount(SharedPage, { props: { room: 'r' }, global: { renderStubDefaultSlot: true } })
    ;(page.vm as unknown as { name: string }).name = 'Ben'
    await page.find('form').trigger('submit')
    await flushPromises()
  })

  it.each(['takenBack', 'takenBackWithMore'] as const)('names each change that went because the workspace of the one who shares takes none so large, until somebody has read it: %s (J19, J197)', (problem) => {
    const outbox = open.unsent!.outbox()
    outbox.save(0, [said('a', 'Large'), said('b', 'About it'), said('c', 'Something else')])
    outbox.save(0, [said('c', 'Something else')])
    open.say(problem)
    later()
    expect(cards()).toHaveLength(1)
    expect(cards()[0]).toContain('does not take a change as large as this one')
    expect(cards()[0]).toContain('2 of your changes were taken back:\n• A comment: "Large"\n• A comment: "About it"')
    expect(cards()[0]).not.toContain('Something else')
  })

  it('says that a change is too large to be made, and names nothing as lost that went before (J19, J197)', () => {
    const outbox = open.unsent!.outbox()
    outbox.save(0, [said('a', 'Written')])
    outbox.save(1, [])
    open.say('tooLarge')
    expect(cards()).toEqual([expect.stringContaining('Nothing was changed.')])
  })
})
