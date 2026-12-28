// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { parseRepository } from '../address'
import { FieldError, GitFailure } from '../failure'
import { hostOf, LARGEST_FILE } from '../hosts'
import type { Host } from '../hosts'
import { blobOf, GitHub, GitLab } from './standIns'
import type { Seen, StandIn } from './standIns'

// What each host is asked and what comes of its answers. The stand-ins answer as the hosts' documentation
// says (docs/agents/git.md names the pages).

const FILE = 'diagrams/Shop 1.drillgram.json'
const NOW = Date.parse('2026-01-01T09:00:00Z')

describe.each([['GitHub', () => new GitHub()], ['GitLab', () => new GitLab()]] as const)('%s', (name, make) => {
  let there: StandIn
  beforeEach(() => {
    there = make()
  })
  const github = name === 'GitHub'
  const host = ({ token = 'the-token', branch = 'main', file = FILE, signal = new AbortController().signal } = {}): Host =>
    hostOf({ repository: parseRepository(there.address)!, branch, file }, { token, fetch: there.fetch, signal, now: () => NOW })
  const failure = async (work: Promise<unknown>): Promise<GitFailure> => {
    const met = await work.then(() => undefined, (one: unknown) => one)
    expect(met).toBeInstanceOf(GitFailure)
    return met as GitFailure
  }
  const wrong = async (work: Promise<unknown>): Promise<FieldError> => {
    const met = await work.then(() => undefined, (one: unknown) => one)
    expect(met).toBeInstanceOf(FieldError)
    return met as FieldError
  }
  /** The next request that fits is answered so. */
  const once = (fits: (seen: Seen) => boolean, fault: ReturnType<StandIn['before']>) => {
    let done = false
    there.before = (seen) => {
      if (done || !fits(seen)) return undefined
      done = true
      return fault
    }
  }
  const writing = ({ method }: Seen) => method !== 'GET'

  it('says where the branch is, and reads the file as it was there', async () => {
    there.commit('other.txt', 'x')
    const { id } = there.commit(FILE, '{"é":1}')
    const tip = await host().tip()
    expect(tip.commit).toBe(id)
    there.commit(FILE, 'later')
    const read = await host().read(id)
    expect(read.text).toBe('{"é":1}')
    expect(read.version).toBe(github ? blobOf('{"é":1}') : id)
  })

  it('has no file where the commit has none, and no commit where the repository is empty', async () => {
    expect((await host().tip()).commit).toBeUndefined()
    const { id } = there.commit('other.txt', 'x')
    expect(await host().read(id)).toEqual({})
  })

  it('writes a file as one commit by Drillgram, into an empty repository too', async () => {
    const first = await host().write({ text: '{"a":"é"}', message: 'Add Shop' })
    expect(first).toEqual({ commit: there.tip()!.id, version: github ? blobOf('{"a":"é"}') : there.tip()!.id })
    const second = await host().write({ text: '{"a":2}', message: 'Update Shop', follows: (first as { version: string }).version })
    expect(second).toMatchObject({ commit: there.tip()!.id })
    expect(there.read(FILE)).toBe('{"a":2}')
    expect(there.commits().map(({ message, author }) => [message, author])).toEqual([
      ['Add Shop', { name: 'Drillgram', email: 'drillgram@noreply.invalid' }],
      ['Update Shop', { name: 'Drillgram', email: 'drillgram@noreply.invalid' }],
    ])
    // GitHub takes a committer. GitLab does not: there it is whose the token is.
    expect(there.tip()!.committer.name).toBe(github ? 'Drillgram' : 'Ada')
    expect(there.writes()).toHaveLength(2)
  })

  it('never writes over what somebody else wrote: refused by the host, and said to have moved on', async () => {
    const { id } = there.commit(FILE, 'one')
    const { version } = await host().read(id)
    // Between our look and our write.
    let raced = false
    there.before = (seen) => {
      if (raced || !writing(seen)) return
      raced = true
      there.commit(FILE, 'by Ben')
    }
    expect(await host().write({ text: 'ours', message: 'm', follows: version })).toBe('movedOn')
    expect(raced).toBe(true)
    expect(there.read(FILE)).toBe('by Ben')
  })

  it('nor over a file somebody made in the meantime, nor one that somebody took away', async () => {
    there.commit('other.txt', 'x')
    there.commit(FILE, 'by Ben')
    expect(await host().write({ text: 'ours', message: 'm' })).toBe('movedOn')
    const { version } = await host().read(there.tip()!.id)
    there.commit(FILE, undefined)
    expect(await host().write({ text: 'ours', message: 'm', follows: version })).toBe('movedOn')
    expect(there.read(FILE)).toBeUndefined()
  })

  it('writes beside a commit that left the file alone', async () => {
    const { id } = there.commit(FILE, 'one')
    const { version } = await host().read(id)
    there.commit('other.txt', 'x')
    expect(await host().write({ text: 'two', message: 'm', follows: version })).toMatchObject({ commit: there.tip()!.id })
    expect([...there.tip()!.files]).toEqual([[FILE, 'two'], ['other.txt', 'x']])
  })

  it('passes on in the host\'s words what it does not take, where nobody was faster', async () => {
    const { id } = there.commit(FILE, 'one')
    const { version } = await host().read(id)
    once(writing, Response.json({ message: 'Commit message does not\nfollow the pattern' }, { status: github ? 422 : 400 }))
    expect(await failure(host().write({ text: 'two', message: 'm', follows: version }))).toMatchObject({ code: 'refused', words: 'Commit message does not follow the pattern' })
  })

  it('tells a token that is not taken, and does not try it again by itself', async () => {
    there.commit(FILE, 'one')
    expect(await failure(host({ token: 'gone' }).tip())).toMatchObject({ code: 'notLetIn', stops: true })
    there.tokens.set('reader', 'read')
    const { version } = await host({ token: 'reader' }).read(there.tip()!.id)
    expect(await failure(host({ token: 'reader' }).write({ text: 'two', message: 'm', follows: version }))).toMatchObject({ code: 'mayNotWrite', stops: true })
  })

  it('tells a branch, a repository and a move apart', async () => {
    there.commit(FILE, 'one')
    expect((await failure(host({ branch: 'gone' }).tip())).code).toBe('noBranch')
    once(() => true, new Response(null, { status: 301, headers: { Location: 'https://elsewhere.example.org/x' } }))
    expect((await failure(host().tip())).code).toBe('moved')
    there.before = () => Response.json({ message: 'Not Found' }, { status: 404 })
    expect((await failure(host().tip())).code).toBe('noRepository')
  })

  it('follows no redirect, sends no cookies, and the token to the host alone', async () => {
    there.commit(FILE, 'one')
    const asked: [string, RequestInit][] = []
    const watched = hostOf({ repository: parseRepository(there.address)!, branch: 'main', file: FILE }, {
      token: 'the-token',
      fetch: (input, init) => {
        asked.push([String(input), init!])
        return there.fetch(input, init)
      },
      signal: new AbortController().signal,
      now: () => NOW,
    })
    await watched.check()
    const { version } = await watched.read((await watched.tip()).commit!)
    await watched.write({ text: 'two', message: 'm', follows: version })
    expect(asked.length).toBeGreaterThan(5)
    for (const [url, init] of asked) {
      expect(new URL(url).origin).toBe(github ? 'https://api.github.com' : 'https://gitlab.example.org')
      expect(url).not.toContain('the-token')
      expect(String(init.body ?? '')).not.toContain('the-token')
      expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
    }
  })

  it('waits as long as the host says, or a minute where it does not', async () => {
    const later = async (status: number, headers: Record<string, string>, message = 'Too many') => {
      once(() => true, Response.json({ message }, { status, headers }))
      return failure(host().tip())
    }
    expect(await later(429, { 'Retry-After': '120' })).toMatchObject({ code: 'later', wait: 120, stops: false })
    expect(await later(429, {})).toMatchObject({ code: 'later', wait: 60 })
    expect(await later(503, { 'Retry-After': '300' })).toMatchObject({ code: 'later', wait: 300 })
    // Named so, whatever the words and the count say.
    expect(await later(403, { 'Retry-After': '90', 'X-RateLimit-Remaining': '4000' }, 'Slow down')).toMatchObject({ code: 'later', wait: 90 })
    // A device's clock may be wrong by days: never longer than a day.
    expect((await later(429, { 'Retry-After': '99999999' })).wait).toBe(86_400)
    if (!github) return
    const reset = String(NOW / 1000 + 1800)
    expect(await later(403, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': reset })).toMatchObject({ code: 'later', wait: 1800 })
    expect(await later(403, {}, 'You have exceeded a secondary rate limit.')).toMatchObject({ code: 'later', wait: 60 })
    // One that is not about how often it is asked.
    expect(await later(403, { 'X-RateLimit-Remaining': '4000' }, 'Resource not accessible by personal access token')).toMatchObject({ code: 'mayNotRead', stops: true })
  })

  it('does not know of a write without an answer, and knows nothing went where nothing was read', async () => {
    const { id } = there.commit(FILE, 'one')
    once(() => true, 'cut')
    expect(await failure(host().tip())).toMatchObject({ code: 'noAnswer', stops: false })
    once(() => true, new Response('Bad gateway', { status: 502 }))
    expect((await failure(host().tip())).code).toBe('noAnswer')
    const { version } = await host().read(id)
    once(writing, new Response('Bad gateway', { status: 502 }))
    expect((await failure(host().write({ text: 'two', message: 'm', follows: version }))).code).toBe('unsure')
    once(writing, 'lost')
    expect((await failure(host().write({ text: 'two', message: 'm', follows: version }))).code).toBe('unsure')
    expect(there.read(FILE)).toBe('two')
  })

  it('is stopped from outside', async () => {
    const stop = new AbortController()
    stop.abort()
    expect((await failure(host({ signal: stop.signal }).tip())).code).toBe('tooLong')
  })

  it('refuses a file that is too large, before it is read whole and before it is sent', async () => {
    const { id } = there.commit(FILE, 'one')
    const large = `"${'x'.repeat(LARGEST_FILE)}"`
    once(() => true, Response.json({ type: 'file', size: LARGEST_FILE + 1, sha: 'x', content: '', encoding: 'none', last_commit_id: 'x' }))
    expect((await failure(host().read(id))).code).toBe('tooLarge')
    // One that says nothing of its size.
    let given = 0
    const endless = new ReadableStream<Uint8Array>({ pull: (to) => (given++, to.enqueue(new Uint8Array(1 << 20).fill(32))) })
    once(() => true, new Response(endless))
    expect((await failure(host().read(id))).code).toBe('tooLarge')
    expect(given).toBeLessThan(80)
    const before = there.seen.length
    expect((await failure(host().write({ text: large, message: 'm' }))).code).toBe('tooLarge')
    expect(there.seen).toHaveLength(before)
    once(writing, new Response('', { status: 413 }))
    expect((await failure(host().write({ text: 'small', message: 'm' }))).code).toBe('tooLarge')
  })

  it('reads and writes a file of some megabytes, every sign of it', async () => {
    const text = JSON.stringify({ text: 'ä€𝄞"\\'.repeat(200_000) })
    const { version } = (await host().write({ text, message: 'm' })) as { version: string }
    const read = await host().read(there.tip()!.id)
    expect(read.text === text).toBe(true)
    expect(read.version).toBe(version)
  })

  it('refuses what is no text, and an answer that is none of the host\'s', async () => {
    const { id } = there.commit(FILE, 'one')
    once(() => true, Response.json({ type: 'file', size: 2, sha: 'x', content: Buffer.from([0xff, 0xfe]).toString('base64'), encoding: 'base64', last_commit_id: 'x' }))
    expect((await failure(host().read(id))).code).toBe('unreadable')
    for (const body of ['<html>a proxy</html>', '[]', '{}', 'null']) {
      once(() => true, new Response(body))
      expect((await failure(host().tip())).code, body).toBe('git')
      once(() => true, new Response(body))
      expect((await failure(host().read(id))).code, body).toBe('git')
    }
  })

  it('keeps the token out of what the host says', async () => {
    once(() => true, Response.json({ message: 'No the-token here' }, { status: 401 }))
    const met = await failure(host().tip())
    expect(met.words).toBe('No … here')
    expect(JSON.stringify({ ...met, message: met.message, stack: met.stack })).not.toContain('the-token')
    // In an answer nothing is known of, too.
    once(() => true, Response.json({ message: 'No the-token here' }, { status: 418 }))
    expect(await failure(host().tip())).toMatchObject({ code: 'git', words: 'No … here' })
  })

  it('checks before anything is kept, and says at which field something is wrong', async () => {
    there.commit(FILE, 'one')
    await host().check()
    expect(there.commits()).toHaveLength(1)
    expect((await wrong(host({ token: 'gone' }).check())).field).toBe('token')
    expect((await wrong(host({ branch: 'gone' }).check())).field).toBe('branch')
    there.tokens.set('reader', 'read')
    expect((await wrong(host({ token: 'reader' }).check())).field).toBe('token')
    if (there instanceof GitHub || there instanceof GitLab) there.mayPush = false
    expect((await wrong(host().check())).field).toBe('token')
    there.archived = true
    expect(await wrong(host().check())).toMatchObject({ field: 'repository', message: expect.stringContaining('archived') as string })
    there.before = () => Response.json({ message: 'Not Found' }, { status: 404 })
    expect((await wrong(host().check())).field).toBe('repository')
    there.before = () => 'cut'
    expect((await wrong(host().check())).field).toBe('repository')
    there.before = () => new Response(null, { status: 301 })
    expect(await wrong(host().check())).toMatchObject({ field: 'repository', message: expect.stringContaining('moved') as string })
  })

  it('checks an empty repository as well', async () => {
    await host().check()
    expect(there.commits()).toHaveLength(0)
  })
})

describe('GitHub alone', () => {
  const host = (there: GitHub) => hostOf({ repository: parseRepository(there.address)!, branch: 'main', file: FILE }, { token: 'the-token', fetch: there.fetch, signal: new AbortController().signal, now: () => NOW })

  it('is asked whether anything is new at no cost', async () => {
    const there = new GitHub()
    const { id } = there.commit(FILE, 'one')
    const { etag } = await host(there).tip()
    expect(etag).toBeTruthy()
    expect(await host(there).tip({ commit: id, etag: etag! })).toEqual({ commit: id, etag })
    expect(there.seen.at(-1)!.headers.get('If-None-Match')).toBe(etag)
    const next = there.commit(FILE, 'two')
    expect((await host(there).tip({ commit: id, etag: etag! })).commit).toBe(next.id)
  })

  it('says a folder, a link or a submodule for what it is', async () => {
    const there = new GitHub()
    const { id } = there.commit(`${FILE}/deeper`, 'one')
    await expect(host(there).read(id)).rejects.toMatchObject({ code: 'notAFile' })
    there.before = () => Response.json({ type: 'symlink', target: 'x' })
    await expect(host(there).read(id)).rejects.toMatchObject({ code: 'notAFile' })
  })

  it('says that a token may not write where GitHub says no more than that nothing is there', async () => {
    const there = new GitHub()
    there.commit(FILE, 'one')
    there.before = ({ method }) => (method === 'POST' ? Response.json({ message: 'Not Found' }, { status: 404 }) : undefined)
    await expect(host(there).check()).rejects.toMatchObject({ field: 'token' })
  })

  it('names the version of the API it was written for', async () => {
    const there = new GitHub()
    there.commit(FILE, 'one')
    await host(there).tip()
    expect(there.seen.at(-1)!.headers.get('X-GitHub-Api-Version')).toBe('2026-03-10')
  })
})
