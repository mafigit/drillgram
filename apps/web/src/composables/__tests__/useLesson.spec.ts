import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { computed, effectScope, shallowRef, toValue } from 'vue'
import type { Component, EffectScope } from 'vue'
import type { Router } from 'vue-router'
import { emptyWorkspace, record, startHistory } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { PartNotLoaded } from '../../lib/partArriving'
import { bookmarkOf, keepBookmark, newBookmark } from '../../tutorials/bookmark'
import { courseNamed } from '../../tutorials/catalogue'
import { dismissError, useErrors } from '../useErrors'
import { startCourse, starting, useLesson } from '../useLesson'
import type { Lesson } from '../useLesson'
import type { WorkspaceStore } from '../useWorkspaceStore'

// A course (Tutorial 2/11) while what it is taken with is on its way (J118): it comes with the course.
// What a lesson does once it is there is the journeys'.

/** The part: a test lets it come or fail. */
const site = vi.hoisted(() => ({ waits: [] as { come: () => Promise<void>; fail: () => void }[], made: [] as string[] }))
vi.mock('../../lib/lessonArriving', () => ({
  lessonPart: () =>
    new Promise((resolve, reject) => {
      site.waits.push({ come: async () => resolve(await import('../../lib/lesson')), fail: () => reject(new PartNotLoaded(false)) })
    }),
}))
vi.mock('../useWorkspaces', async () => {
  const { ref } = await import('vue')
  return {
    useWorkspaces: () => ({ workspaces: ref([]) }),
    withLog: async (name: string) => (site.made.push(name), { id: 'made' }),
  }
})

const NAME = 'How courses work'
const course = courseNamed('fixture')!
const { errors } = useErrors()
const cards = () => errors.value.map(({ text }) => toValue(text))
const tryAgain = () => errors.value[0]!.action!.press()
/** All that waits for the part has it, the course itself too. */
async function comes(at = site.waits.length - 1) {
  await site.waits[at]!.come()
  await vi.waitFor(() => course.load!())
  await flushPromises()
}
async function fails(at = site.waits.length - 1) {
  site.waits[at]!.fail()
  await flushPromises()
}

let route: { value: { name: string; params: Record<string, string> } }
let router: Router
beforeEach(() => {
  localStorage.clear()
  Object.assign(site, { waits: [], made: [] })
  route = { value: { name: 'home', params: {} } }
  router = { currentRoute: route, push: vi.fn(async () => {}) } as never
})
afterEach(() => {
  for (const { id } of errors.value) dismissError(id)
})

describe('a course that is started', () => {
  it('is starting from the press on, and opens in its workspace when all of it is there', async () => {
    void startCourse(course, router)
    expect(starting.value).toBe('fixture')
    await comes()
    expect(site.made).toEqual([NAME])
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/w/made')
    expect(starting.value).toBeUndefined()
  })

  it('says on a card that a part of it did not come, makes nothing, and "Try again" starts it', async () => {
    void startCourse(course, router)
    await fails()
    expect(cards()).toEqual([`"${NAME}" could not start. A part of Drillgram did not load. Check the connection, then try again.`])
    expect(starting.value).toBeUndefined()
    expect(site.made).toEqual([])
    tryAgain()
    expect(cards()).toEqual([])
    expect(starting.value).toBe('fixture')
    await comes()
    expect(site.made).toEqual([NAME])
  })

  it.each([
    ['comes', () => comes()],
    ['does not come', () => fails()],
  ])('makes nothing, takes nobody along and says nothing when they went elsewhere before it %s', async (_, ends) => {
    void startCourse(course, router)
    route.value = { name: 'workspace', params: { workspace: 'mine' } }
    await ends()
    expect(site.made).toEqual([])
    expect(router.push).not.toHaveBeenCalled()
    expect(cards()).toEqual([])
    expect(starting.value).toBeUndefined()
  })
})

describe('the lesson of a workspace that is opened', () => {
  let editor: EffectScope
  let lesson: Lesson
  let store: WorkspaceStore
  beforeEach(() => {
    const history = shallowRef(startHistory(emptyWorkspace()))
    store = { history, workspace: computed(() => history.value.states[history.value.cursor]!), dispatch: (event: WorkspaceEvent) => (history.value = record(history.value, event, '2026-01-01T09:00:00.000Z')) } as never
  })
  afterEach(() => editor.stop())
  function opens(panel?: () => Promise<Component>) {
    editor = effectScope()
    lesson = editor.run(() => useLesson({ store, workspace: 'w', router, nav: computed(() => ({ view: 'landscape', trail: [] })), keyEntries: computed(() => []), go: () => {}, panel }))!
  }

  it('is busy at once, and at its step when the course is there', async () => {
    keepBookmark(newBookmark('fixture', 'w'))
    opens()
    expect([lesson.shown.value, lesson.loading.value]).toEqual([true, true])
    await comes()
    expect(lesson.loading.value).toBe(false)
    expect(lesson.step.value!.title).toBe('Add the platform')
  })

  it('says that it did not come, keeps the place, and either way to try again opens it', async () => {
    keepBookmark({ ...newBookmark('fixture', 'w'), finished: ['kept'] })
    opens()
    await fails()
    expect(cards()).toEqual([`"${NAME}" could not be loaded. A part of Drillgram did not load. Check the connection, then try again.`])
    expect([lesson.shown.value, lesson.loading.value, lesson.failed.value !== undefined]).toEqual([true, false, true])
    tryAgain()
    expect(lesson.loading.value).toBe(true)
    await fails()
    lesson.retry()
    expect(cards()).toEqual([])
    await comes()
    expect(lesson.step.value!.title).toBe('Add the platform')
    expect(bookmarkOf('fixture')!.finished).toContain('kept')
  })

  it('is busy until what shows it is there too, and says so where that does not come', async () => {
    const shows = { template: '<aside />' }
    const panel = vi.fn<() => Promise<Component>>(async () => shows).mockRejectedValueOnce(new PartNotLoaded(false))
    keepBookmark(newBookmark('fixture', 'w'))
    opens(panel)
    await comes()
    expect(cards()).toEqual([`"${NAME}" could not be loaded. A part of Drillgram did not load. Check the connection, then try again.`])
    expect([lesson.tutorial.value, lesson.panel.value]).toEqual([undefined, undefined])
    lesson.retry()
    expect(lesson.loading.value).toBe(true)
    await comes()
    expect(lesson.panel.value).toStrictEqual(shows)
    expect(lesson.step.value!.title).toBe('Add the platform')
  })

  it('counts what was drawn while it was on its way', async () => {
    keepBookmark(newBookmark('fixture', 'w'))
    opens()
    store.dispatch({ type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Ride Platform' })
    await comes()
    expect(lesson.checks.value.find(({ says }) => says.includes('Ride Platform'))!.pass).toBe(true)
  })

  it.each([
    ['the editor is left', () => editor.stop()],
    ['it is closed', () => lesson.close()],
  ])('changes nothing when %s before that: a jump asked for waits with the bookmark', async (_, ends) => {
    keepBookmark({ ...newBookmark('fixture', 'w'), jump: { module: 1, load: true } })
    opens()
    ends()
    await comes()
    expect(store.history.value.log).toEqual([])
    expect(bookmarkOf('fixture')!.jump).toEqual({ module: 1, load: true })
    // Opened again, it goes there.
    if (lesson.closed.value) void lesson.reopen()
    else opens()
    await comes()
    // The module's start, and the faults of its first step, which is one to fix.
    expect(store.history.value.log.map(({ event }) => event.type)).toEqual(['checkpointLoaded', 'changesApplied'])
    expect(lesson.place.value.module).toBe(1)
  })

  it('takes its card away with the editor', async () => {
    keepBookmark(newBookmark('fixture', 'w'))
    opens()
    await fails()
    expect(cards()).toHaveLength(1)
    editor.stop()
    expect(cards()).toEqual([])
  })

  it('tells an agent why there is no course', async () => {
    keepBookmark(newBookmark('fixture', 'w'))
    opens()
    const asked = lesson.ready()
    const told = expect(asked).rejects.toBeInstanceOf(PartNotLoaded)
    site.waits.forEach(({ fail }) => fail())
    await told
  })
})
