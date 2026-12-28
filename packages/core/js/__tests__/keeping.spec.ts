// Workspaces kept without a server in the core (#120, src/keeping) with their clients on top
// (js/keeping.ts) against the reference, apps/web's `browserServer` and `folderServer`: the same
// schedules of requests from two tabs, and of what other programs do to a folder, played on both
// side by side (keepingWorld.ts), and every answer, every look into the folder and all that is
// kept compared after each step. Then what must hold on the core alone, and the smaller rules.
// The reference's own specs run on the core in keepingReference.spec.ts.
//
// `KEEP_COUNTS=1` prints what the schedules reached, from which the floors are set; `KEEP_SEEDS`
// plays so many of them, for a longer look.
import { readFile } from 'node:fs/promises'
import { replay, workspaceFileName, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as browserReference from '../../../../apps/web/src/lib/browserServer'
import * as folderReference from '../../../../apps/web/src/lib/folderServer'
import * as homeReference from '../../../../apps/web/src/lib/homeLists'
import { memoryFolder } from '../../../../apps/web/src/lib/__tests__/memoryFolder'
import { loadCore } from '../index'
import type { Core } from '../index'
import { browserServer, copyInto, folderServer, homeLists, storedOutbox } from '../keeping'
import type { Ask, FolderHandle } from '../keeping'
import { WorkspaceLog } from '../workspaceLog'
import { Databases, Device, goesOn, got, scheduleOf } from './keepingWorld'
import type { Make, Step } from './keepingWorld'
import { drained, seeded, shownOf } from './logWorld'
import { below, blocksOf, counted, printed, shortest } from './sideBySide'
import type { Counts } from './sideBySide'

const SEEDS = (count: number) => Number(process.env.KEEP_SEEDS ?? count)
const LONGEST = process.env.KEEP_SEEDS ? 3_600_000 : 120_000
const START = Date.UTC(2026, 0, 1)

beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: START }))
beforeEach(() => void vi.setSystemTime(START))
afterAll(() => void vi.useRealTimers())

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const REFERENCE: Make = {
  database: (storage, keep) => browserReference.browserServer(storage, keep),
  folder: (folder, storage, locks) => folderReference.folderServer(folder, storage, locks),
}
const CORE: Make = {
  database: (storage, keep) => browserServer(core, storage, keep),
  folder: (folder, storage, locks) => folderServer(core, folder, storage, locks),
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g
/** Ids by the order they were first said in: each side makes its own. */
function named() {
  const seen = new Map<string, string>()
  return (line: string) => line.replace(UUID, (id) => seen.get(id) ?? (seen.set(id, `id-${seen.size}`), seen.get(id)!))
}

/** Plays steps on a device of the reference and one of the core; the first difference. */
async function compared(steps: readonly Step[], place: 'database' | 'folder', counts: Counts = {}): Promise<string | undefined> {
  const [theirs, ours] = [new Device(REFERENCE, place), new Device(CORE, place)]
  const [name, rename] = [named(), named()]
  let now = START
  let found: string | undefined
  for (const [at, step] of steps.entries()) {
    now += step.reduce((sum, act) => sum + goesOn(act), 0)
    vi.setSystemTime(now)
    const was = (await theirs.step(step, at)).map(name)
    const is = (await ours.step(step, at)).map(rename)
    counted(counts, 'steps')
    if (step.length > 1) counted(counts, 'steps of more at once')
    counted(counts, 'lines compared', was.length)
    const line = was.findIndex((said, i) => said !== is[i])
    if (line < 0 && was.length === is.length) continue
    const place = line < 0 ? was.length : line
    found = `step ${at} (${step.map((act) => act.do).join(', ')}):\n  the reference: ${was[place]?.slice(0, 900)}\n  the core:      ${is[place]?.slice(0, 900)}`
    break
  }
  for (const [what, count] of Object.entries(theirs.answers)) counted(counts, what, count)
  if (!found && core.works.kept() > 0) found = 'a work was left behind in the core'
  return found
}

const FILES = ['apps/web/src/lib/browserServer.ts', 'apps/web/src/lib/folderServer.ts']

/** The fewest of each family of answers there must be, about half of what was counted. */
const FLOORS: Record<'database' | 'folder', Counts> = {
  database: { 'again 200': 220, 'again 404': 110, 'again 409': 220, 'append 200': 870, 'append 404': 210, 'append 409': 200, 'clear 200': 120, 'clear 404': 20, 'create 201': 390, 'create 400': 60, 'lines compared': 84_900, 'list 200': 490, 'odd 200': 20, 'odd 400': 25, 'odd 404': 120, 'odd odd': 16, 'open 200': 280, 'open 404': 60, 'read 200': 390, 'read 404': 80, 'reload done': 100, 'remove 204': 80, 'remove 404': 14, 'rename 200': 170, 'rename 400': 30, 'rename 404': 30, 'star 200': 150, 'star 400': 40, 'star 404': 50, 'steps of more at once': 490, steps: 4_200 },
  folder: { 'again 200': 60, 'again 404': 140, 'again 409': 180, 'again 422': 45, 'anew done': 110, 'append 200': 410, 'append 404': 290, 'append 409': 170, 'append 422': 85, 'append NotFoundError': 5, 'append NotReadableError': 12, 'append QuotaExceededError': 16, 'busy done': 140, 'clear 200': 65, 'clear 404': 25, 'clear 422': 13, 'clear QuotaExceededError': 5, 'create 201': 300, 'create 400': 45, 'create QuotaExceededError': 15, 'damaged done': 95, 'deleted done': 45, 'foreign done': 95, 'full done': 55, 'grown done': 140, 'lines compared': 45_400, 'list 200': 390, 'odd 200': 13, 'odd 400': 19, 'odd 404': 95, 'odd odd': 6, 'open 200': 170, 'open 404': 75, 'open 422': 20, 'read 200': 240, 'read 404': 100, 'read 422': 30, 'reload done': 70, 'remove 204': 50, 'remove 404': 17, 'remove 422': 6, 'rename 200': 95, 'rename 400': 20, 'rename 404': 50, 'rename 422': 13, 'star 200': 95, 'star 400': 25, 'star 404': 50, 'star 422': 16, 'steps of more at once': 360, steps: 4_200 },
}
/**
 * What of the reference no schedule reaches: a database that does not open, fails or is replaced by
 * a later version's, where the client only says so. The last three before git's are played by hand below.
 */
const LEFT_OUT = [
  'browserServer.ts keep',
  'browserServer.ts opened.onversionchange',
  'browserServer.ts : (failure) => { // Asked again',
  'folderServer.ts request.onerror',
  // After a loop that ends with a return or a throw.
  'folderServer.ts textIn:  ',
  'folderServer.ts : (failure) => { opening = undefined',
  'folderServer.ts textIn:  throw failure',
  'browserServer.ts view: ?? LONG_AGO',
  'folderServer.ts : continue;',
  // Kept in a repository without a server (J200): the browser's own, in apps/web/src/lib/git, which has its specs
  // there. The core keeps no workspace in git, and no schedule connects one.
  'browserServer.ts knowsGit',
  'browserServer.ts changing: (0,__vite_ssr_import_0__.tellGit)',
  'browserServer.ts : waits = await (0,__vite_ssr_import_0__.gitWaits)',
  'browserServer.ts : (0,__vite_ssr_import_0__.forgetGit)',
  'browserServer.ts : && { git }',
  'browserServer.ts : && top === "workspaces"',
  'browserServer.ts : && git',
  'browserServer.ts : { if (method === "GET" && !await knowsGit())',
  'browserServer.ts : () => ({ status: 200, data: more[0] === "notices"',
  'folderServer.ts : return { status: 200, data: more.length === 0 ? { available: false }',
]

describe('workspaces kept in the core against the reference, side by side', () => {
  it('answer alike and keep the same, whatever is asked and whatever other programs do to the folder', { timeout: LONGEST }, async () => {
    const counts: Record<string, Counts> = { database: {}, folder: {} }
    const wrong: string[] = []
    const blocks = await blocksOf(FILES, async () => {
      for (const place of ['database', 'folder'] as const) {
        for (let seed = 1; seed <= SEEDS(120) && wrong.length === 0; seed++) {
          const steps = scheduleOf(seeded(seed), 70, place)
          const found = await compared(steps, place, counts[place])
          if (!found) continue
          const fewest = await shortest(steps, async (fewer) => (await compared(fewer, place)) !== undefined)
          wrong.push(`seed ${seed}, ${place}: ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}\n${await compared(fewest, place)}`)
        }
      }
    })
    if (process.env.KEEP_COUNTS) printed('side by side', { ...counts.database, ...Object.fromEntries(Object.entries(counts.folder!).map(([what, count]) => [`folder: ${what}`, count])) }, blocks)
    expect(wrong.join('\n')).toBe('')
    if (process.env.KEEP_SEEDS) return
    expect(below(counts.database!, FLOORS.database)).toEqual([])
    expect(below(counts.folder!, FLOORS.folder)).toEqual([])
    expect(blocks.size).toBeGreaterThan(100)
    expect([...blocks].filter(([block, count]) => count === 0 && !LEFT_OUT.some((left) => block.startsWith(left))).map(([block]) => block)).toEqual([])
  })
})

/** A folder in memory that is told what to do by hand. */
function handFolder(files: Record<string, string>, listed: string[] = []) {
  const kept = new Map(Object.entries(files))
  const memory = memoryFolder()
  const folder: FolderHandle = {
    ...memory,
    async *keys() {
      yield* [...kept.keys(), ...listed]
    },
    async getFileHandle(name, options) {
      if (!kept.has(name) && !options?.create) throw new DOMException('Not found.', 'NotFoundError')
      return {
        getFile: async () => ({ text: async () => kept.get(name)! }),
        createWritable: async () => ({ write: async (text: string) => void kept.set(name, text), close: async () => {} }),
      }
    },
  }
  return { folder, kept }
}
const alone = <T>(work: () => Promise<T>) => work()
const change = (id: string): LogEntry => ({ id, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: id } })
const fileOf = (name: string, entries: unknown[]) => JSON.stringify({ format: 'drillgram-workspace', version: 1, name, entries })

describe('workspaces kept in the core, by hand', () => {
  it('lists a workspace the database kept before Home (J132), as the reference does', async () => {
    const answers = []
    for (const { database } of [REFERENCE, CORE]) {
      const storage = new Databases()
      const ask = database(storage, () => {})
      await ask('GET', '/workspaces')
      const opened = await got(storage.open('drillgram'))
      const store = opened.transaction('workspaces', 'readwrite').objectStore('workspaces')
      await got(store.clear())
      await got(store.add({ id: 'old', name: 'Old', head: 0, made: 2, more: 'what a later version wrote' }))
      opened.close()
      answers.push([await ask('GET', '/workspaces'), await ask('POST', '/workspaces/old/opened', {}), await ask('GET', '/workspaces')])
      const again = await got(storage.open('drillgram'))
      answers.at(-1)!.push((await got(again.transaction('workspaces').objectStore('workspaces').getAll())) as never)
      again.close()
    }
    expect(answers[1]).toEqual(answers[0])
    expect(answers[1]![0]!.data).toEqual([{ id: 'old', name: 'Old', role: 'owner', head: 0, createdAt: '1970-01-01T00:00:00.000Z', openedAt: null, starred: false }])
  })

  it('passes over a file that went after the folder was listed', async () => {
    const lists = []
    for (const make of [REFERENCE, CORE]) {
      const { folder } = handFolder({ 'shop.drillgram.json': fileOf('Shop', []) }, ['gone.drillgram.json'])
      lists.push(await make.folder(folder, new Databases(), alone)('GET', '/workspaces'))
    }
    expect(lists[1]).toEqual(lists[0])
    expect((lists[1]!.data as unknown[]).length).toBe(1)
  })

  it('takes no entries for those sent again that only look alike: after a gap in the log, or for the "cleared" one', async () => {
    const answers = []
    for (const make of [REFERENCE, CORE]) {
      const storage = new Databases()
      const ask = make.database(storage, () => {})
      const { id } = (await ask('POST', '/workspaces', { name: 'Shop' })).data as { id: string }
      await ask('POST', `/workspaces/${id}/log`, { after: 0, entries: [change('a'), change('b')] })
      const opened = await got(storage.open('drillgram'))
      await got(opened.transaction('log', 'readwrite').objectStore('log').delete([id, 1]))
      opened.close()
      const gap = await ask('POST', `/workspaces/${id}/log`, { after: 0, entries: [change('b')] })
      const { folder } = handFolder({})
      const there = make.folder(folder, new Databases(), alone)
      await there('POST', '/workspaces', { name: 'Shop' })
      await there('DELETE', '/workspaces/shop/log')
      await there('POST', '/workspaces/shop/log', { after: 1, entries: [change('a')] })
      answers.push([gap, await there('POST', '/workspaces/shop/log', { after: 0, entries: [change('a')] })].map(({ status, data }) => [status, (data as { head: number }).head]))
    }
    expect(answers[1]).toEqual(answers[0])
    expect(answers[1]).toEqual([[409, 2], [409, 2]])
  })

  it('says so where the browser no longer lets it into the folder, as the reference does', async () => {
    const { folder } = handFolder({ 'shop.drillgram.json': fileOf('Shop', []) })
    const shut: FolderHandle = { ...folder, getFileHandle: () => Promise.reject(new DOMException('Not allowed.', 'NotAllowedError')) }
    for (const make of [REFERENCE, CORE]) {
      for (const [method, path] of [['GET', '/workspaces'], ['GET', '/workspaces/shop/log'], ['DELETE', '/workspaces/shop/log'], ['POST', '/workspaces/shop/opened']] as const) {
        await expect(make.folder(shut, new Databases(), alone)(method, path)).rejects.toThrow('Not allowed.')
      }
    }
    expect(core.works.kept()).toBe(0)
  })

  // What JavaScript reads and the core has no value for: said, never guessed at.
  it.each([
    ['a number beyond a double', fileOf('Huge', [change('a')]).replace('"landscape"', '1e400')],
    ['half a character', fileOf('Half', [change('a')]).replace('"landscape"', '"\\ud83d"')],
    ['values nested deeper than the core goes', fileOf('Deep', [change('a')]).replace('"landscape"', `${'['.repeat(200)}${']'.repeat(200)}`)],
  ])('says of a file with %s that it does not read it, changes nothing of it, and lists the others', async (_, text) => {
    const { folder, kept } = handFolder({ 'odd.drillgram.json': text, 'shop.drillgram.json': fileOf('Shop', []) })
    expect(((await REFERENCE.folder(folder, new Databases(), alone)('GET', '/workspaces')).data as unknown[]).length).toBe(2)
    const ask = CORE.folder(folder, new Databases(), alone)
    const listed = await ask('GET', '/workspaces')
    expect((listed.data as { id: string }[]).map(({ id }) => id)).toEqual(['shop'])
    expect((listed as { unread?: { file: string }[] }).unread?.map(({ file }) => file)).toEqual(['odd.drillgram.json'])
    for (const [method, path, body] of [['GET', '/log'], ['POST', '/log', { after: 1, entries: [change('b')] }], ['DELETE', '/log'], ['PATCH', '', { name: 'Other' }]] as const) {
      await expect(ask(method, `/workspaces/odd${path}`, body)).rejects.toThrow('does not take this yet')
    }
    expect(kept.get('odd.drillgram.json')).toBe(text)
    expect(core.works.kept()).toBe(0)
  })

  it('says that it does not read what the database keeps with half a character in it, and leaves no work behind', async () => {
    const storage = new Databases()
    await REFERENCE.database(storage, () => {})('POST', '/workspaces', { name: 'half \ud83d' })
    await expect(CORE.database(storage, () => {})('GET', '/workspaces')).rejects.toThrow('no answer to a step')
    expect(core.works.kept()).toBe(0)
  })

  it('leaves no work behind when a step fails, and says why it failed', async () => {
    const { folder } = handFolder({ 'shop.drillgram.json': fileOf('Shop', []) })
    const full: FolderHandle = {
      ...folder,
      getFileHandle: async (name) => ({ ...(await folder.getFileHandle(name)), createWritable: () => Promise.reject(new DOMException('The disk is full.', 'QuotaExceededError')) }),
    }
    await expect(CORE.folder(full, new Databases(), alone)('PATCH', '/workspaces/shop', { name: 'Other' })).rejects.toThrow('The disk is full.')
    expect(core.works.kept()).toBe(0)
    // The place of one that is over is the next one's: they do not pile up.
    const works = [1, 2].map(() => {
      const { work } = core.keeping.copy({}) as { work: number }
      core.works.free(work)
      return work
    })
    expect(works).toEqual([works[0], works[0]])
  })
})

describe('what holds whatever is asked, on the core alone', () => {
  it('writes every entry it took once and in order, counts only forward, and keeps nothing it refused', { timeout: LONGEST }, async () => {
    const counts: Counts = {}
    for (const place of ['database', 'folder'] as const) {
      for (let seed = 1; seed <= SEEDS(60); seed++) {
        const random = seeded(1000 + seed)
        const storage = new Databases()
        const folder = memoryFolder()
        const tab = () => (place === 'database' ? CORE.database(storage, () => {}) : CORE.folder(folder, storage, alone))
        let asks = [tab(), tab(), tab()]
        const { id } = (await asks[0]!('POST', '/workspaces', { name: 'Shop' })).data as { id: string }
        const path = `/workspaces/${id}/log`
        /** What the log is to hold: the number and the id of each entry. */
        let truth: [number, string][] = []
        let head = 0
        /** What each of three writers knows of the log, and what it has to write. */
        const writers = asks.map(() => ({ after: 0, waits: [] as LogEntry[] }))
        let made = 0
        for (let step = 0; step < 60; step++) {
          const at = Math.floor(random() * 3)
          const writer = writers[at]!
          const roll = random()
          if (roll < 0.05) {
            head++
            truth = [[head, 'cleared']]
            expect((await asks[at]!('DELETE', path)).data).toEqual({ head })
            counted(counts, 'cleared')
          } else if (roll < 0.15) {
            asks = asks.map((ask, i) => (i === at ? tab() : ask))
          } else {
            while (writer.waits.length === 0 || random() < 0.4) writer.waits.push(change(`${at}-${++made}`))
            const { status, data } = await asks[at]!('POST', path, { after: writer.after, entries: writer.waits })
            const next = truth.filter(([seq]) => seq > writer.after).slice(0, writer.waits.length)
            const held = writer.after < head && next.length > 0 && next.every(([, id], i) => id === writer.waits[i]!.id) ? next.length : 0
            const took = writer.after === head || held > 0
            expect(status).toBe(took ? 200 : 409)
            if (took) {
              for (const entry of writer.waits.slice(held)) truth.push([++head, entry.id!])
              expect(data).toEqual({ head: writer.after + writer.waits.length })
            } else expect((data as { head: number }).head).toBe(head)
            counted(counts, took ? (held > 0 ? (held < writer.waits.length ? 'taken in part' : 'taken again') : 'taken') : 'refused')
            // Now and then the answer gets lost: the same again, and more.
            if (random() < 0.25) continue
            if (took) [writer.after, writer.waits] = [writer.after + writer.waits.length, []]
            else [writer.after, writer.waits] = [head, writer.waits.map((entry) => ({ ...entry, id: `${entry.id}'` }))]
          }
          const { data } = await asks[at]!('GET', `${path}?after=0`)
          const { entries, head: said } = data as { head: number; entries: { seq: number; entry: LogEntry }[] }
          expect(said).toBe(head)
          expect(entries.map(({ seq, entry }) => [seq, entry.id ?? entry.type])).toEqual(truth)
        }
      }
    }
    if (process.env.KEEP_COUNTS) printed('laws', counts)
    if (process.env.KEEP_SEEDS) return
    expect(below(counts, { taken: 1_200, 'taken again': 175, 'taken in part': 80, refused: 1_500, cleared: 180 })).toEqual([])
  })

  it('serves the core\'s own log of a workspace: two pages that lose answers show the same in the end, and nothing is written twice', { timeout: LONGEST }, async () => {
    const counts: Counts = {}
    for (const place of ['database', 'folder'] as const) {
      for (let seed = 1; seed <= SEEDS(40); seed++) {
        const random = seeded(5000 + seed)
        const storage = new Databases()
        const folder = memoryFolder()
        const ask: Ask = place === 'database' ? CORE.database(storage, () => {}) : CORE.folder(folder, storage, folderReference.localLocks())
        const { id } = (await ask('POST', '/workspaces', { name: 'Shop' })).data as { id: string }
        const path = `/workspaces/${id}/log`
        let ids = 0
        let losing = true
        const lost = () => {
          if (!losing || random() >= 0.2) return
          counted(counts, 'answers lost')
          throw new TypeError('Failed to fetch')
        }
        const open = () => {
          let outbox: ReturnType<ReturnType<typeof storedOutbox>['load']>
          return WorkspaceLog.open(core, {
            server: {
              read: async (after) => (await ask('GET', `${path}?after=${after}`)).data as never,
              append: async (after, entries) => {
                const { status, data } = await ask('POST', path, { after, entries })
                lost()
                return { ok: status === 200, head: (data as { head: number }).head }
              },
              clear: async () => (await ask('DELETE', path)).data as { head: number },
            },
            outbox: { load: () => outbox, save: (after, entries) => void (outbox = entries.length > 0 ? { after, entries } : undefined) },
            onHistory: () => {},
            onProblem: (problem) => counted(counts, problem),
            newId: () => `e${++ids}`,
            wait: () => drained(),
          })
        }
        const pages = [await open(), await open()]
        for (let step = 0; step < 25; step++) {
          const page = pages[Math.floor(random() * 2)]!
          const roll = random()
          if (roll < 0.6) page.dispatch({ type: 'objectAdded', view: 'landscape', kind: 'person', name: `P${step}` } as never, '2026-01-01T09:00:00.000Z')
          else if (roll < 0.75) page.goTo(Math.floor(random() * (page.history.log.length + 1)))
          else if (roll < 0.8) void page.clear()
          else void page.pull()
          if (random() < 0.7) await drained()
        }
        losing = false
        for (const page of [...pages, ...pages]) {
          await page.settled()
          await page.pull()
        }
        const { entries } = (await ask('GET', `${path}?after=0`)).data as { entries: { entry: LogEntry }[] }
        const written = entries.map(({ entry }) => entry.id).filter((id) => id !== undefined)
        expect(new Set(written).size).toBe(written.length)
        const truth = shownOf(replay(entries.map(({ entry }) => entry)))
        for (const page of pages) expect(shownOf(page.history)).toBe(truth)
        counted(counts, 'written', written.length)
        for (const page of pages) page.free()
      }
    }
    if (process.env.KEEP_COUNTS) printed('with the log on top', counts)
    if (process.env.KEEP_SEEDS) return
    expect(below(counts, { written: 210, 'answers lost': 35, conflict: 50, offline: 29 })).toEqual([])
  })
})

describe('the smaller rules of what is kept', () => {
  it('names and writes a workspace\'s file as the model does, byte for byte', () => {
    const random = seeded(7)
    let slugs = 0
    // Every letter of Unicode there is for this Node; one that came later has a table in the core alone.
    const unknown = /\p{Cn}/u
    for (let code = 0; code <= 0x10ffff; code += 97) {
      const letters = Array.from({ length: 97 }, (_, i) => code + i).filter((c) => c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) && !unknown.test(String.fromCodePoint(c)))
      const name = letters.map((c) => `a${String.fromCodePoint(c)}`)
      for (let at = 0; at < name.length; at += 20) {
        const part = name.slice(at, at + 20).join('')
        const said = core.keeping.fileName(part)
        if (said !== workspaceFileName(part)) expect({ part, said }).toEqual({ part, said: workspaceFileName(part) })
        slugs++
      }
    }
    const pieces = ['Shop', ' ', '-', '--', 'É', 'ﬁ', '①', 'ǅ', 'İ', '́', 'ͅ', '9', '_', '.', '🙂', 'x'.repeat(30), '"', '\\', '\u0007', ' ', '\u007f']
    const text = () => Array.from({ length: Math.floor(random() * 9) }, () => pieces[Math.floor(random() * pieces.length)]!).join('')
    /** A value of every form JSON has, its keys as they come. */
    const value = (deep: number): unknown => {
      const roll = random()
      if (roll < 0.15) return text()
      if (roll < 0.45) return [0, -0, 1.5, 1e21, 1e-7, 123456789012, -2.5e-9, 0.1 + 0.2, 5e-324, 1.7976931348623157e308, 2 ** 53, random() * 10 ** Math.floor(random() * 40 - 20)][Math.floor(random() * 12)]
      if (roll < 0.55) return [true, false, null][Math.floor(random() * 3)]
      if (deep > 3) return []
      if (roll < 0.7) return Array.from({ length: Math.floor(random() * 4) }, () => value(deep + 1))
      return Object.fromEntries(Array.from({ length: Math.floor(random() * 6) }, () => [[text(), String(Math.floor(random() * 30)), '01', '4294967294', '4294967295', '-1'][Math.floor(random() * 6)]!, value(deep + 1)]))
    }
    for (let n = 0; n < 3000; n++) {
      const name = text()
      expect(core.keeping.fileName(name)).toBe(workspaceFileName(name))
      const entries = Array.from({ length: Math.floor(random() * 5) }, (_, i) => (random() < 0.8 ? { more: value(1), 7: value(4), id: `e${i}`, type: 'change', at: text(), event: { type: 'x', more: value(0) } } : value(0)))
      expect(core.keeping.file(name, entries, text.name)).toBe(writeWorkspaceFile(name, entries, text.name))
    }
    expect(slugs).toBeGreaterThan(5_000)
  })

  it('takes an outbox for what it is, and any other text for nothing', () => {
    const kept: Record<string, string> = {}
    const storage = { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, text: string) => void (kept[key] = text), removeItem: (key: string) => void delete kept[key] } as unknown as Storage
    const outbox = storedOutbox(core, 'one', storage)
    outbox.save(3, [change('a')])
    expect(Object.keys(kept)).toEqual(['drillgram.outbox.one'])
    expect(outbox.load()).toEqual({ after: 3, entries: [change('a')] })
    for (const text of ['', 'null', '[]', '7', '"x"', '{}', '{"after":3}', '{"entries":[]}', '{"after":"3","entries":[]}', '{"after":3,"entries":{}}', '{"after":null,"entries":[]}', '{"after":3,"entries":[']) {
      kept['drillgram.outbox.one'] = text
      expect(outbox.load(), text).toBeUndefined()
    }
    kept['drillgram.outbox.one'] = '{"entries":[],"more":1,"after":0}'
    expect(outbox.load()).toEqual({ after: 0, entries: [] })
  })

  it('makes the lists of Home as the reference does', () => {
    const lists = homeLists<homeWorkspace>(core)
    type homeWorkspace = Parameters<typeof homeReference.recent>[0][number]
    const counts: Counts = {}
    const random = seeded(11)
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
    const names = ['Shop', 'shop', 'Shöp', 'SHOP 2', 'Shop 10', 'Shop 9', 'Zoë', 'zoe', 'İstanbul', 'ISTANBUL', 'Ærø', '日本', 'Straße', 'STRASSE', '', 'áb', 'áb', 'ΟΔΟΣ', 'οδος', '10', '9', '-', ' x']
    const times = ['2026-01-01T09:00:00.000Z', '2026-01-01T09:00:00Z', '2026-01-01T10:00:00+01:00', '2026-01-01T09:00:00.123456Z', '2026-02-03T00:00:00.000Z', '2025-12-31T23:59:59.999Z', '1970-01-01T00:00:00.000Z', '2024-02-29T12:00:00Z', '2026-03-29T01:30:00-02:30']
    const spaces = [{ id: 's1', name: 'Platform' }, { id: 's2', name: 'apps' }, { id: 's3', name: 'Apps' }, { id: 's4', name: 'Åpps' }, { id: 's5', name: 'apps' }, null, undefined]
    for (let n = 0; n < 1500; n++) {
      const list = Array.from({ length: Math.floor(random() * 9) }, (_, at): homeWorkspace => {
        const space = pick(spaces)
        const owner = pick(['Ada', 'ada', 'Ben', 'Älan', '', undefined])
        return { id: pick([`w${at}`, `W${at}`, `w-${at}`]), name: pick(names), role: pick(['owner', 'editor', 'viewer'] as const), head: at, createdAt: pick(times), openedAt: random() < 0.4 ? null : pick(times), starred: random() < 0.4, ...(owner !== undefined && { owner }), ...(space !== undefined && { space }) } as homeWorkspace
      })
      const typed = pick(['', '  ', 'shop', ' SHÖP ', 'zoe', 'ist', 'strasse', 'οδοσ', 'ΟΔΟΣ', '1', '́', 'aro', '日'])
      const pairs: [string, unknown, unknown][] = [
        ['recent', lists.recent(list), homeReference.recent(list)],
        ...(['opened', 'name', 'created'] as const).map((by): [string, unknown, unknown] => [`sorted ${by}`, lists.sorted(list, by), homeReference.sorted(list, by)]),
        ['favourites', lists.favourites(list), homeReference.favourites(list)],
        ['matching', lists.matching(list, typed), homeReference.matching(list, typed)],
        ['owners', lists.otherOwners(list), homeReference.otherOwners(list)],
        ['spaces', lists.spacesOf(list), homeReference.spacesOf(list)],
        ...([{ anyone: true }, { you: true }, { owner: 'Ada' }, { owner: '' }] as const).map((filter): [string, unknown, unknown] => ['owned', lists.ownedBy(list, filter), homeReference.ownedBy(list, filter)]),
        ...([{ any: true }, { none: true }, { space: 's2' }] as const).map((filter): [string, unknown, unknown] => ['in a space', lists.inSpace(list, filter), homeReference.inSpace(list, filter)]),
      ]
      for (const [what, ours, theirs] of pairs) {
        expect({ what, list, ours }).toEqual({ what, list, ours: theirs })
        if ((theirs as unknown[]).length > 1) counted(counts, what)
      }
    }
    if (process.env.KEEP_COUNTS) printed('Home', counts)
    expect(below(counts, { recent: 580, matching: 50, owners: 340, spaces: 450, favourites: 360, owned: 990, 'in a space': 990 })).toEqual([])
  })

  it('says when a workspace was opened as the reference does, in the reader\'s zone', () => {
    const lists = homeLists(core)
    const random = seeded(13)
    const DAY = 86_400_000
    const said = new Set<string>()
    for (let n = 0; n < 4000; n++) {
      const now = START + Math.floor((random() - 0.5) * 4000 * DAY)
      const ago = random() < 0.5 ? Math.floor(random() * 8 * DAY) : [-DAY, -1, 0, 1, 59_999, 60_000, 119_999, 120_000, 3_599_999, 3_600_000, 7_199_999, 7_200_000, DAY - 1, DAY, 2 * DAY - 1, 2 * DAY, 3 * DAY, 7 * DAY - 1, 7 * DAY, 400 * DAY, 20_000 * DAY][Math.floor(random() * 21)]!
      const at = new Date(now - ago).toISOString()
      const [ours, theirs] = [lists.openedSaid(at, now), homeReference.openedSaid(at, now)]
      if (ours !== theirs) expect({ at, now, ours }).toEqual({ at, now, ours: theirs })
      said.add(theirs.replace(/\d+/g, 'n'))
    }
    expect(lists.openedSaid(null, START)).toBe('Not opened yet')
    // Every form of it, each month among them.
    expect([...said].sort()).toEqual(['Opened just now', 'Opened n days ago', 'Opened n hour ago', 'Opened n hours ago', 'Opened n minute ago', 'Opened n minutes ago', ...['Apr', 'Aug', 'Dec', 'Feb', 'Jan', 'Jul', 'Jun', 'Mar', 'May', 'Nov', 'Oct', 'Sept'].map((month) => `Opened on n ${month} n`), 'Opened yesterday'])
  })

  it('copies the workspaces with changes into a folder as "Keep in a folder" does', async () => {
    const counts: Counts = {}
    for (let seed = 1; seed <= 60; seed++) {
      const ends: unknown[] = []
      for (const side of ['reference', 'core']) {
        const random = seeded(seed)
        const [storage, memory] = [new Databases(), memoryFolder()]
        // The folder refuses to write once in a while: the disk is full.
        let writes = random() < 0.25 ? Math.floor(random() * 6) : Infinity
        const folder: FolderHandle = { ...memory, getFileHandle: async (name, options) => (options?.create && writes-- <= 0 ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : memory.getFileHandle(name, options)) }
        const from = browserReference.browserServer(storage, () => {})
        const [first] = (await from('GET', '/workspaces')).data as { id: string }[]
        const ids = [first!.id]
        for (let n = Math.floor(random() * 4); n > 0; n--) ids.push(((await from('POST', '/workspaces', { name: ['Shop', 'My workspace', 'Zoë'][Math.floor(random() * 3)] })).data as { id: string }).id)
        for (const [w, id] of ids.entries()) {
          for (let n = Math.floor(random() * 3), head = 0; n > 0; n--) {
            if (random() < 0.3) head = ((await from('DELETE', `/workspaces/${id}/log`)).data as { head: number }).head
            else head = ((await from('POST', `/workspaces/${id}/log`, { after: head, entries: [change(`${w}-${n}`)] })).data as { head: number }).head
          }
        }
        if (random() < 0.3) await folderReference.folderServer(memory, new Databases(), alone)('POST', '/workspaces', { name: 'There' })
        const open = random() < 0.8 ? ids[Math.floor(random() * ids.length)] : undefined
        let end: unknown
        if (side === 'reference') {
          vi.resetModules()
          vi.stubGlobal('indexedDB', storage)
          vi.stubGlobal('window', { showDirectoryPicker: async () => folder })
          const { chooseFolder } = (await import('../../../../apps/web/src/lib/folder')) as typeof import('../../../../apps/web/src/lib/folder')
          // It remembers the folder at the end, which no database of ours can hold: a folder has functions.
          end = await chooseFolder(open).catch((failure: Error) => failure.name)
          if (end === 'DataCloneError') end = 'copied'
          vi.unstubAllGlobals()
        } else {
          const there = await copyInto(core, from, folderServer(core, folder, new Databases(), alone), open).catch((failure: Error) => ({ failed: failure.name }))
          end = typeof there === 'object' ? there.failed : 'copied'
          counted(counts, end as string)
          if (typeof there === 'string') counted(counts, 'open there')
        }
        const files: string[] = []
        for await (const name of memory.keys()) files.push(`${name}: ${await (await (await memory.getFileHandle(name)).getFile()).text()}`)
        if (side === 'core') counted(counts, 'files', files.length)
        ends.push({ end, files })
      }
      expect({ seed, end: ends[1] }).toEqual({ seed, end: ends[0] })
    }
    if (process.env.KEEP_COUNTS) printed('copied into a folder', counts)
    expect(below(counts, { copied: 26, QuotaExceededError: 3, 'open there': 14, files: 55 })).toEqual([])
  })
  it('copies what the log is today, and stops with the first workspace a folder does not take', async () => {
    // What the reference's own folder never answers it stops at too: a status no 201 or 200.
    const rows = [change('old'), { type: 'cleared' }, change('new')].map((entry, at) => ({ seq: at + 1, entry }))
    const database = async (_: string, path: string) => ({ status: 200, data: path === '/workspaces' ? [{ id: 'w1', name: 'Shop', head: 3 }, { id: 'w2', name: 'Empty', head: 0 }] : { head: 3, entries: rows } })
    const copied = async (making: number, writing: number) => {
      const asked: unknown[] = []
      const folder = async (method: string, path: string, body?: unknown) => {
        asked.push([method, path, body])
        return path === '/workspaces' ? { status: making, data: { id: 'f1' } } : { status: writing, data: {} }
      }
      return { end: await copyInto(core, database as never, folder as never, 'w1').catch((failure: Error) => failure.message), asked }
    }
    const making = ['POST', '/workspaces', { name: 'Shop' }]
    const writing = ['POST', '/workspaces/f1/log', { after: 0, entries: [change('new')] }]
    expect(await copied(201, 200)).toEqual({ end: 'f1', asked: [making, writing] })
    expect(await copied(200, 200)).toEqual({ end: 'The folder did not take the workspace Shop.', asked: [making] })
    expect(await copied(201, 409)).toEqual({ end: 'The folder did not take the workspace Shop.', asked: [making, writing] })
    expect(core.works.kept()).toBe(0)
  })
})
