import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { toValue } from 'vue'
import type { LogEntry } from '@drillgram/model'
import type { GuestUnsent } from '../../collab/unsent'
import { clearErrors, dismissError, useErrors } from '../../composables/useErrors'
import { PartNotLoaded } from '../../lib/partArriving'
import type { Problem } from '../../lib/workspaceLog'
import SharedPage from '../SharedPage.vue'
import WorkspacePage from '../WorkspacePage.vue'

// What the pages say of what the log of an open workspace tells them, on cards: which card says it, which
// stays, and which goes. What the log tells, and when, is lib/__tests__/workspaceLog.spec.ts.

const open = vi.hoisted(() => ({ say: (() => {}) as (problem: Problem, lost: string[]) => void, unsent: undefined as GuestUnsent | undefined, fails: undefined as unknown }))
vi.mock('vue-router', () => ({ useRoute: () => ({ hash: '#key', fullPath: '/' }), useRouter: () => ({ replace: async () => {} }), RouterLink: {} }))
vi.mock('../../composables/useWorkspaceStore', () => ({
  openWorkspaceStore: async (_id: string, say: typeof open.say) => {
    open.say = say
    return { history: { value: {} }, unwritten: () => ['A change'] }
  },
  openSharedStore: async (_room: string, _key: string, _name: string, say: typeof open.say, _ended: unknown, unsent: GuestUnsent) => {
    if (open.fails) throw open.fails
    Object.assign(open, { say, unsent })
    return { dropped: [], sharing: { stop: () => {} } }
  },
}))

let page: VueWrapper | undefined
const { errors } = useErrors()
const cards = () => errors.value.map(({ text }) => toValue(text))
/** The log says it, with what was dropped of what waited. */
const says = (problem: Problem, lost = open.unsent?.lost() ?? []) => open.say(problem, lost)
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
    says('offline')
    says('tooLarge')
    expect(cards()).toEqual([expect.stringContaining('The server does not answer'), expect.stringContaining('This is too large for one change')])
    later()
    expect(cards()).toEqual([expect.stringContaining('The server does not answer')])
    says('online')
    expect(cards()).toEqual([])
  })

  it.each([
    ['takenBack', 'It was taken back; what you did since is kept'],
    ['takenBackWithMore', 'It was taken back, and with it what you did since that needs it'],
  ] as const)('says that work was taken back for its size, and names it, until somebody has read it: %s (J197)', (problem, text) => {
    says(problem, ['Floor plan imported', 'Floor plan renamed'])
    later()
    expect(cards()).toEqual([expect.stringContaining(text)])
    expect(cards()[0]).toContain('\n• Floor plan imported\n• Floor plan renamed')
  })

  it.each(['offline', 'signInEnded'] as const)('says beside work that was taken back that changes wait, and either goes on its own: %s (J138, J197)', (waits) => {
    says('takenBack', ['Floor plan imported'])
    says(waits, [])
    later()
    expect(cards()).toEqual([expect.stringContaining('It was taken back'), expect.stringContaining('kept in this browser')])
    // The server answered, and did not take one more for its size.
    says('online', [])
    says('takenBack', ['Garden plan imported'])
    later()
    expect(cards()).toEqual([expect.stringContaining('Floor plan imported'), expect.stringContaining('Garden plan imported')])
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
    says(problem)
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
    says('tooLarge')
    expect(cards()).toEqual([expect.stringContaining('Nothing was changed.')])
  })
})

describe('the page of a guest where what joins does not come', () => {
  const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
  const joins = () => page!.find('form').trigger('submit')
  beforeEach(() => {
    localStorage.clear()
    open.fails = new PartNotLoaded(false)
    page = shallowMount(SharedPage, { props: { room: 'r' }, global: { renderStubDefaultSlot: true } })
    ;(page.vm as unknown as { name: string }).name = 'Ben'
  })
  afterEach(() => (open.fails = undefined))

  it('says so on a card and keeps the form, and "Try again" joins (J19)', async () => {
    await joins()
    await flushPromises()
    expect(cards()).toEqual([NOT_LOADED])
    expect(page!.find('form').attributes('aria-busy')).toBe('false')
    expect(page!.text()).toContain('Join a shared workspace')
    open.fails = undefined
    errors.value[0]!.action!.press()
    expect(cards()).toEqual([])
    await flushPromises()
    expect(page!.find('form').exists()).toBe(false)
  })

  it('says nothing to somebody who left meanwhile, and takes the card away with them (J19)', async () => {
    await joins()
    page!.unmount()
    await flushPromises()
    expect(cards()).toEqual([])

    page = shallowMount(SharedPage, { props: { room: 'r' }, global: { renderStubDefaultSlot: true } })
    await joins()
    await flushPromises()
    expect(cards()).toEqual([NOT_LOADED])
    page.unmount()
    expect(cards()).toEqual([])
  })
})
