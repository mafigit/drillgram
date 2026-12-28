import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { writeWorkspaceFile } from '@drillgram/model'
import BroughtNotices from '../BroughtNotices.vue'
import SyncGitDialog from '../SyncGitDialog.vue'
import { clearErrors, useErrors } from '../../composables/useErrors'
import { gitDialog } from '../../lib/gitDialogArriving'
import type { GitAnswer, GitState } from '../../composables/useGitSync'

// "Sync with git…" (J199): what it asks for and what it shows. With a server J199 goes through it on a real git host;
// here the form that takes a token, as an app without a server has it, and what a host seldom does.

const PATH = '/workspaces/w1/git'
const server = vi.hoisted(() => ({
  answers: {} as Record<string, (sent: unknown) => unknown>,
  asked: [] as [string, string, unknown?][],
  pushed: [] as string[],
  made: [] as unknown[],
}))
vi.mock('../../lib/api', async (original) => {
  const real = await original<typeof import('../../lib/api')>()
  const call = (method: string) => async (path: string, sent?: unknown) => {
    server.asked.push(sent === undefined ? [method, path] : [method, path, sent])
    const answer = server.answers[`${method} ${path}`]
    if (!answer) throw new real.ApiError(404, 'There is nothing here.')
    return answer(sent)
  }
  return { ...real, api: { get: call('GET'), put: call('PUT'), post: call('POST'), delete: call('DELETE') } }
})
vi.mock('vue-router', () => ({ useRouter: () => ({ push: async (to: string) => void server.pushed.push(to) }) }))
vi.mock('../../composables/useWorkspaces', async () => {
  const { shallowRef } = await import('vue')
  return {
    useWorkspaces: () => ({
      workspaces: shallowRef([{ id: 'w1', name: 'My workspace' }]),
      load: async () => {},
      fromData: async (data: unknown) => (server.made.push(data), { id: 'w9' }),
    }),
  }
})
const { ApiError } = await import('../../lib/api')

const state = (more: Partial<GitState> = {}): GitState => ({
  repository: 'https://git.example.org/team/diagrams.git', branch: 'main', file: 'my-workspace.drillgram.json', connected: false, syncing: false, syncedAgo: null, commit: '', error: null, ...more,
})
const CONNECTED = { connected: true, syncedAgo: 130, commit: '1a2b3c4d5e6f' }
const failed = (code: string, message: string, words = '') => ({ code, message, words, sinceAgo: 5 })
const said = (git: GitState | null, by: 'key' | 'token' = 'token'): GitAnswer => ({ available: true, with: by, git })

let wrapper: VueWrapper | undefined
// What is in it comes later than its frame (J199 has it come late, and not at all).
beforeAll(async () => void (await gitDialog()))
let pulled = 0
beforeEach(() => {
  Object.assign(server, { answers: { [`GET ${PATH}/notices`]: () => [] }, asked: [], pushed: [], made: [] })
  pulled = 0
  clearErrors()
  localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

type Entry = { open: () => void; hint?: string } | undefined
const entry = () => (wrapper!.vm as unknown as { entry: Entry }).entry
async function started(first: GitAnswer | undefined, owner = true) {
  if (first) server.answers[`GET ${PATH}`] = () => first
  wrapper = mount(SyncGitDialog, { props: { workspace: 'w1', owner, pull: () => void pulled++ }, attachTo: document.body })
  await flushPromises()
}
async function opened(first: GitAnswer, owner = true) {
  await started(first, owner)
  entry()!.open()
  await flushPromises()
  server.asked = []
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const text = () => dialog().textContent!.replace(/\s+/g, ' ')
const button = (name: string) => [...dialog().querySelectorAll('button')].find((one) => one.textContent!.replace(/\s+/g, ' ').trim() === name)
const buttons = () => [...dialog().querySelectorAll('button')].map((one) => one.textContent!.trim())
const field = (name: string) => {
  const label = [...dialog().querySelectorAll('label')].find((one) => one.textContent!.trim() === name)
  return label && dialog().querySelector<HTMLInputElement>(`#${label.htmlFor}`)!
}
const alerts = () => [...dialog().querySelectorAll('[role="alert"]')].map((one) => one.textContent!.trim())
async function type(name: string, value: string) {
  const input = field(name)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}
async function submit() {
  dialog().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await flushPromises()
}
async function click(name: string) {
  button(name)!.click()
  await flushPromises()
}
const cards = () => useErrors().errors.value.map((card) => card.text)

describe('its entry in the File menu', () => {
  it('is not there where nothing keeps a workspace in git, or this one says nothing of it', async () => {
    await started(undefined)
    expect(entry()).toBeUndefined()
    wrapper!.unmount()
    await started({ available: false })
    expect(entry()).toBeUndefined()
    expect(server.asked).toEqual([['GET', PATH], ['GET', PATH]])
  })

  it('says how it stands', async () => {
    for (const [git, hint] of [
      [null, undefined],
      [state(), undefined],
      [state(CONNECTED), 'On'],
      [state({ ...CONNECTED, error: failed('hostKey', '') }), 'Needs an owner'],
      [state({ ...CONNECTED, error: failed('noAnswer', '') }), 'Not synced'],
      [state({ ...CONNECTED, error: failed('notLetIn', '') }), 'Needs a new token'],
      [state({ ...CONNECTED, error: failed('mayNotRead', '') }), 'Needs a new token'],
      [state({ ...CONNECTED, error: failed('mayNotWrite', '') }), 'Needs a new token'],
    ] as const) {
      await started(said(git))
      expect(entry()!.hint).toBe(hint)
      wrapper!.unmount()
    }
    // A server has a key: there is no token to give it.
    await started(said(state({ ...CONNECTED, error: failed('notLetIn', '') }), 'key'))
    expect(entry()!.hint).toBe('Not synced')
  })
})

describe('with a token', () => {
  it('connects in one step, and forgets the token once it is sent', async () => {
    await opened(said(null))
    const token = field('Token')!
    expect([token.type, token.autocomplete, token.required]).toEqual(['password', 'off', true])
    expect([field('Branch')!.value, field('File')!.value]).toEqual(['main', 'my-workspace.drillgram.json'])
    expect(button('Next')).toBeUndefined()
    for (const words of ['stays in this browser', 'goes only to the host', 'GitHub: "Contents", read and write, for this one repository', 'GitLab: the scope "api" and the role Developer', "all your projects: take a project's token", "the comments with their authors' names"]) expect(text()).toContain(words)

    await type('Repository', ' https://git.example.org/team/diagrams.git ')
    await type('Token', 'a made up token')
    server.answers[`PUT ${PATH}`] = () => said(state({ hasToken: true }))
    let goOn = () => {}
    const gate = new Promise<void>((resolve) => (goOn = resolve))
    server.answers[`POST ${PATH}/sync`] = async () => (await gate, said(state({ ...CONNECTED, hasToken: true })))
    await submit()
    const { repository, branch, file } = state()
    expect(server.asked).toEqual([['PUT', PATH, { repository, branch, file, token: 'a made up token' }], ['POST', `${PATH}/sync`]])
    expect(field('Token')!.value).toBe('')
    // At work, and no second time.
    expect([button('Connect')!.disabled, button('Connect')!.getAttribute('aria-busy')]).toEqual([true, 'true'])
    await submit()
    expect(server.asked).toHaveLength(2)
    goOn()
    await flushPromises()
    expect(text()).toContain('Last synced 2 minutes ago, commit 1a2b3c4')
    expect(text()).not.toContain('1a2b3c4d')
    expect(document.body.innerHTML).not.toContain('a made up token')
    expect(pulled).toBe(1)
  })

  it('says what is wrong with a field at the field, and what the host did not take below', async () => {
    await opened(said(null))
    await type('Repository', 'x')
    await type('Token', 't')
    server.answers[`PUT ${PATH}`] = () => {
      throw new ApiError(400, 'The host does not know this token.', { field: 'token' })
    }
    await submit()
    const token = field('Token')!
    expect(token.getAttribute('aria-invalid')).toBe('true')
    expect(token.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)[0]).toBe('The host does not know this token.')
    expect(alerts()).toEqual(['The host does not know this token.'])

    // It is kept by now: another try needs it no more.
    server.answers[`PUT ${PATH}`] = () => said(state({ hasToken: true }))
    server.answers[`POST ${PATH}/sync`] = () => said(state({ hasToken: true, error: failed('refused', 'The host did not take the change.', '<b>protected</b> branch') }))
    await type('Token', 't2')
    await submit()
    expect(alerts()).toEqual(['The host did not take the change.'])
    // Their words are text, and said to be theirs.
    expect(dialog().querySelector('blockquote')!.textContent).toBe('<b>protected</b> branch')
    expect(dialog().querySelector('figcaption')!.textContent).toBe("In the other side's words")
    expect(field('Token')!.required).toBe(false)
    server.asked = []
    await submit()
    expect(server.asked[0]![2]).not.toHaveProperty('token')
  })

  it('takes another token while it is connected, for the same place', async () => {
    await opened(said(state({ ...CONNECTED, hasToken: true })))
    expect(buttons()).toEqual(expect.arrayContaining(['Disconnect', 'Replace token', 'Sync now']))
    await click('Replace token')
    expect(field('New token')!.type).toBe('password')
    await type('New token', 'the next one')
    server.answers[`PUT ${PATH}`] = () => said(state({ ...CONNECTED, hasToken: true }))
    server.answers[`POST ${PATH}/sync`] = () => said(state({ ...CONNECTED, hasToken: true }))
    await submit()
    const { repository, branch, file } = state()
    expect(server.asked.slice(0, 2)).toEqual([['PUT', PATH, { repository, branch, file, token: 'the next one' }], ['POST', `${PATH}/sync`]])
    expect(field('New token')).toBeUndefined()
    expect(button('Sync now')).toBeDefined()
    expect(document.body.innerHTML).not.toContain('the next one')
  })
})

describe('with a key', () => {
  const KEY = { publicKey: 'ssh-ed25519 AAAA drillgram', hostKey: 'SHA256:one' }

  it('goes to the key and back, and asks for no token', async () => {
    await opened(said(null, 'key'))
    expect(field('Token')).toBeUndefined()
    await type('Repository', 'git@git.example.org:team/diagrams.git')
    server.answers[`PUT ${PATH}`] = () => said(state({ ...KEY, repository: 'git@git.example.org:team/diagrams.git' }), 'key')
    await submit()
    expect(dialog().querySelector<HTMLInputElement>('[aria-label="Public key"]')!.value).toBe(KEY.publicKey)
    expect(text()).toContain('Compare the key git.example.org shows')
    expect(text()).toContain('SHA256:one')
    expect(server.asked).toHaveLength(1)
    await click('Back')
    expect(field('Repository')!.value).toBe('git@git.example.org:team/diagrams.git')
  })

  it('shows at the next look why a sync did not begin whose answer had gone out', async () => {
    await opened(said(state({ ...KEY, error: failed('taken', 'Another workspace of this server is kept in this file already.') }), 'key'))
    expect(alerts()).toEqual(['Another workspace of this server is kept in this file already.'])
    expect(button('Connect')!.disabled).toBe(false)
  })

  it('follows a sync that takes longer than its answer, and stays busy until it ends', async () => {
    vi.useFakeTimers()
    await opened(said(state({ ...KEY, ...CONNECTED }), 'key'))
    server.answers[`POST ${PATH}/sync`] = () => said(state({ ...KEY, ...CONNECTED, syncing: true }), 'key')
    server.answers[`GET ${PATH}`] = () => said(state({ ...KEY, ...CONNECTED, syncing: true }), 'key')
    await click('Sync now')
    await vi.advanceTimersByTimeAsync(5000)
    expect(button('Sync now')!.getAttribute('aria-busy')).toBe('true')
    expect(text()).toContain('Syncing…')
    pulled = 0
    server.answers[`GET ${PATH}`] = () => said(state({ ...KEY, ...CONNECTED, commit: '9999999f' }), 'key')
    await vi.advanceTimersByTimeAsync(2100)
    expect(button('Sync now')!.getAttribute('aria-busy')).toBe('false')
    expect(text()).toContain('commit 9999999')
    expect(pulled).toBe(1)
  })

  it('says in the dialog alone how such a sync ended, and takes what came in though there is no new commit', async () => {
    vi.useFakeTimers()
    await opened(said(state({ ...KEY, ...CONNECTED }), 'key'))
    server.answers[`POST ${PATH}/sync`] = () => said(state({ ...KEY, ...CONNECTED, syncing: true }), 'key')
    server.answers[`GET ${PATH}`] = () => said(state({ ...KEY, ...CONNECTED, error: failed('refused', 'It was not taken.') }), 'key')
    await click('Sync now')
    pulled = 0
    await vi.advanceTimersByTimeAsync(2100)
    expect(alerts()).toEqual(['It was not taken.'])
    expect(cards()).toEqual([])
    expect(pulled).toBe(1)
  })

  it('keeps what was typed while it was looked how it stands, and what a press said since', async () => {
    await started(said(null, 'key'))
    let goOn = () => {}
    const gate = new Promise<void>((resolve) => (goOn = resolve))
    server.answers[`GET ${PATH}`] = async () => (await gate, said(null, 'key'))
    entry()!.open()
    await flushPromises()
    await type('Repository', 'git@git.example.org:mine.git')
    server.answers[`PUT ${PATH}`] = () => said(state({ ...KEY, repository: 'git@git.example.org:mine.git' }), 'key')
    await submit()
    goOn()
    await flushPromises()
    expect(text()).toContain('SHA256:one')
    await click('Back')
    expect(field('Repository')!.value).toBe('git@git.example.org:mine.git')
  })

  it('leaves what is being typed alone, where the look ends before the press', async () => {
    await started(said(null, 'key'))
    let goOn = () => {}
    const gate = new Promise<void>((resolve) => (goOn = resolve))
    server.answers[`GET ${PATH}`] = async () => (await gate, said(state({ ...KEY, repository: 'git@git.example.org:theirs.git' }), 'key'))
    entry()!.open()
    await flushPromises()
    await type('Repository', 'git@git.example.org:mine.git')
    goOn()
    await flushPromises()
    expect(field('Repository')!.value).toBe('git@git.example.org:mine.git')
  })

  it('says on a card how a sync ended where the dialog was closed meanwhile', async () => {
    vi.useFakeTimers()
    await opened(said(state({ ...KEY, ...CONNECTED }), 'key'))
    let goOn = () => {}
    const gate = new Promise<void>((resolve) => (goOn = resolve))
    server.answers[`POST ${PATH}/sync`] = async () => (await gate, said(state({ ...KEY, ...CONNECTED, syncing: true }), 'key'))
    server.answers[`GET ${PATH}`] = () => said(state({ ...KEY, ...CONNECTED, error: failed('noAnswer', 'git.example.org did not answer.') }), 'key')
    await click('Sync now')
    await click('Close')
    goOn()
    await flushPromises()
    expect(cards()).toEqual([])
    await vi.advanceTimersByTimeAsync(2100)
    expect(cards()).toEqual(['git.example.org did not answer.'])
  })

  it('has the changed key accepted that was seen, and no other', async () => {
    const changed = state({ ...KEY, ...CONNECTED, otherHostKey: 'SHA256:two', error: failed('hostKey', 'It shows another key than the one accepted. Nothing is sent until an owner accepts it.') })
    await opened(said(changed, 'key'))
    expect(text()).toContain('SHA256:one')
    expect(text()).toContain('SHA256:two')
    server.answers[`POST ${PATH}/host-key`] = () => {
      throw new ApiError(409, 'The host does not show this key any more. Compare the one it shows now.')
    }
    await click('Accept the new key')
    expect(server.asked).toEqual([['POST', `${PATH}/host-key`, { accept: 'SHA256:two' }]])
    expect(alerts()).toEqual(['The host does not show this key any more. Compare the one it shows now.'])
  })
})

describe('whatever lets it in', () => {
  it('shows a member who is no owner how it stands, and nothing to press that would be refused', async () => {
    const others = ['Close']
    await opened(said(null), false)
    expect(text()).toContain('An owner of it can connect one')
    expect(buttons()).toEqual(others)
    wrapper!.unmount()
    for (const code of ['hostKey', 'another', 'notLetIn']) {
      await opened(said(state({ ...CONNECTED, otherHostKey: 'SHA256:two', error: failed(code, 'Not until an owner accepts it.') })), false)
      expect(alerts()).toEqual(['Not until an owner accepts it.'])
      expect(text()).toContain('https://git.example.org/team/diagrams.git')
      expect(buttons()).toEqual(others)
      wrapper!.unmount()
    }
  })

  it('opens a file that is another workspace as one of its own', async () => {
    await opened(said(state({ error: failed('another', 'This file is another workspace, "Orders".', 'Orders') })))
    const file = JSON.parse(writeWorkspaceFile('Orders', [], '2026-01-01T09:00:00.000Z')) as unknown
    server.answers[`POST ${PATH}/file`] = () => file
    await click('Open it as a workspace of its own')
    expect(server.made).toEqual([file])
    expect(server.pushed).toEqual(['/w/w9'])
  })

  it('asks before it disconnects, and says what goes and what stays', async () => {
    await opened(said(state(CONNECTED)))
    await click('Disconnect')
    expect(server.asked).toEqual([])
    expect(text()).toContain('The file stays in the repository')
    await click('Keep it connected')
    expect(button('Sync now')).toBeDefined()
    await click('Disconnect')
    server.answers[`DELETE ${PATH}`] = () => undefined
    server.answers[`GET ${PATH}`] = () => said(null)
    await click('Disconnect')
    expect(server.asked[0]).toEqual(['DELETE', PATH, { seen: [] }])
    expect(field('Repository')).toBeDefined()
  })

  it('says which notices it showed as it disconnects, and shows the one that came since before it does', async () => {
    vi.useFakeTimers()
    const notice = (id: string, says: string) => ({ id, ago: 5, notice: { title: '1 change was left out', says, leftOut: [] }, file: 'kept' })
    const [first, second] = [notice('n1', 'The first.'), notice('n2', 'The second.')]
    server.answers[`GET ${PATH}/notices`] = () => [first]
    await opened(said(state(CONNECTED)))
    await click('Disconnect')
    expect(text()).toContain('The first.')
    // A sync that nobody pressed here.
    server.answers[`GET ${PATH}/notices`] = () => [second, first]
    server.answers[`DELETE ${PATH}`] = () => {
      throw new ApiError(409, 'Look at it, then disconnect.')
    }
    server.asked = []
    pulled = 0
    await click('Disconnect')
    expect(server.asked[0]).toEqual(['DELETE', PATH, { seen: ['n1'] }])
    expect(alerts()).toEqual(['Look at it, then disconnect.'])
    expect(text()).toContain('The second.')
    // What the sync brought is in the page, too.
    expect(pulled).toBe(1)
    // A press on its way as it appeared says nothing of it, nor does the second of a double click: it was not read.
    for (const ms of [0, 999]) {
      vi.advanceTimersByTime(ms)
      server.asked = []
      await click('Disconnect')
      expect(server.asked[0], `after ${ms} ms`).toEqual(['DELETE', PATH, { seen: ['n1'] }])
    }
    vi.advanceTimersByTime(1)
    server.answers[`DELETE ${PATH}`] = () => undefined
    server.answers[`GET ${PATH}`] = () => said(null)
    server.asked = []
    await click('Disconnect')
    expect(server.asked[0]).toEqual(['DELETE', PATH, { seen: ['n2', 'n1'] }])
    expect(alerts()).toEqual([])
    expect(field('Repository')).toBeDefined()
  })

  it('counts what stood there as the question was opened as seen, and what came to it only after a moment', async () => {
    vi.useFakeTimers()
    const notice = (id: string) => ({ id, ago: 5, notice: { title: '1 change was left out', says: `It is ${id}.`, leftOut: [] }, file: 'kept' })
    server.answers[`GET ${PATH}/notices`] = () => [notice('n1')]
    server.answers[`DELETE ${PATH}`] = () => {
      throw new ApiError(500, 'Not now.')
    }
    await opened(said(state(CONNECTED)))
    const seen = async () => {
      server.asked = []
      await click('Disconnect')
      return server.asked.find(([method]) => method === 'DELETE')?.[2]
    }
    expect(await seen()).toBeUndefined()
    expect(await seen()).toEqual({ seen: ['n1'] })
    // Another one comes while the question is there: the dialog looks by itself.
    server.answers[`GET ${PATH}/notices`] = () => [notice('n2'), notice('n1')]
    server.answers[`GET ${PATH}`] = () => said(state({ ...CONNECTED, commit: 'another' }))
    await vi.advanceTimersByTimeAsync(15_000)
    await flushPromises()
    expect(text()).toContain('It is n2.')
    expect(await seen()).toEqual({ seen: ['n1'] })
    vi.advanceTimersByTime(1000)
    expect(await seen()).toEqual({ seen: ['n2', 'n1'] })
    // Asked anew, all that is there by then was there before the question.
    server.answers[`GET ${PATH}/notices`] = () => [notice('n3'), notice('n2'), notice('n1')]
    server.answers[`GET ${PATH}`] = () => said(state({ ...CONNECTED, commit: 'a third' }))
    await vi.advanceTimersByTimeAsync(15_000)
    await flushPromises()
    await click('Keep it connected')
    await click('Disconnect')
    expect(await seen()).toEqual({ seen: ['n3', 'n2', 'n1'] })
  })

  it('says so where nothing answers, and can be asked again', async () => {
    await opened(said(null))
    server.answers[`PUT ${PATH}`] = () => {
      throw new TypeError('no answer')
    }
    await type('Repository', 'x')
    await type('Token', 't')
    await submit()
    expect(alerts()[0]).toMatch(/does not (answer|open)/)
    expect(field('Repository')!.value).toBe('x')
    expect(button('Connect')!.disabled).toBe(false)
  })

  // A device leaves out what is its own, a server what the file has: the one is given a token, the other makes a key.
  it.each([
    ['key', 'Left out, from the git file', 'Written over by the git file', 'The copy of the other side made room for newer ones.'],
    ['token', 'Left out, from this workspace', 'Written over by this workspace', 'The copy of this workspace as it was made room for newer ones.'],
  ] as const)('says whose the changes of a notice were, with a %s', async (by, leftOut, over, copy) => {
    const one = { id: 'n1', ago: 60, file: 'gone', notice: { title: '1 change was left out', says: 'It did not fit.', leftOut: [{ entry: 'b1', says: 'Renamed "A"', why: 'Why.' }], open: 'Open as a workspace', overwritten: { title: '1 value was written over', says: ['The name of "B"'] } } }
    server.answers[`GET ${PATH}/notices`] = () => [one]
    await opened(said(state(CONNECTED), by))
    const cards = mount(BroughtNotices)
    for (const [where, element] of [['the dialog', dialog()], ['a card', cards.element as HTMLElement]] as const) {
      expect([...element.querySelectorAll('ul[aria-label]')].map((list) => list.getAttribute('aria-label')), where).toEqual(expect.arrayContaining([leftOut, over]))
      expect(element.textContent, where).toContain(copy)
    }
    cards.unmount()
  })

  it('lists the last notices, closed or not, with the way to the copy', async () => {
    const one = { id: 'n1', ago: 60, file: 'kept', notice: { title: '120 changes were left out', says: 'They did not fit.', leftOut: [{ entry: 'b1', says: 'Renamed "<i>A</i>"', why: 'It was deleted here.' }], open: 'Open as a workspace' } }
    const gone = { ...one, id: 'n0', file: 'gone' }
    server.answers[`GET ${PATH}/notices`] = () => [one, gone]
    server.answers[`GET ${PATH}/notices/n1/file`] = () => ({ copy: 1 })
    localStorage.setItem('drillgram.git.closed', '["n1","n0"]')
    await opened(said(state(CONNECTED)), false)
    expect(text()).toContain('120 changes were left out')
    expect(text()).toContain('Renamed "<i>A</i>"')
    expect(text()).toContain('And 119 more')
    expect(text()).toContain('made room for newer ones')
    expect(buttons().filter((name) => name === 'Open as a workspace')).toHaveLength(1)
    await click('Open as a workspace')
    // From what is kept with the notice: the git host is not asked.
    expect(server.asked).toEqual([['GET', `${PATH}/notices/n1/file`]])
    expect(server.made).toEqual([{ copy: 1 }])
    expect(server.pushed).toEqual(['/w/w9'])
  })
})
