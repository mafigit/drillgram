// A device that keeps workspaces without a server (#120): a browser's database, or a folder of
// files with the browser's notes about it, in memory, and two tabs that ask it. A step is made of
// numbers alone, so two devices, one of the reference and one of the core, go through the same
// steps, and all that came of each is written down.
import { createRequire } from 'node:module'
import type { LogEntry } from '@drillgram/model'
import type { Ask, FolderHandle, Locks } from '../keeping'

// The database of apps/web's own tests; it puts `IDBKeyRange` and its like where a browser has them.
const web = createRequire(new URL('../../../../apps/web/package.json', import.meta.url))
web('fake-indexeddb/auto')
export const { IDBFactory: Databases } = web('fake-indexeddb') as { IDBFactory: new () => IDBFactory }

/** One thing that happens; `r`: numbers in [0, 1) that say to what, which and how. */
export interface Act {
  do: Kind
  r: readonly number[]
}
export type Kind =
  | 'list' | 'create' | 'rename' | 'remove' | 'open' | 'star' | 'read' | 'append' | 'again' | 'clear' | 'odd' | 'reload' | 'clock'
  | 'grown' | 'anew' | 'damaged' | 'deleted' | 'foreign' | 'busy' | 'full'
/** What is asked at once, before any of it is answered. */
export type Step = readonly Act[]

export type Make = { database(storage: IDBFactory, keep: () => void): Ask; folder(folder: FolderHandle, storage: IDBFactory, locks: Locks): Ask }

const pick = <T>(from: readonly T[], r: number): T => from[Math.min(from.length - 1, Math.floor(r * from.length))]!
/** A number for more choices out of one that chose already. */
const more = (r: number) => (r * 997) % 1

const NAMES = [
  'Shop', 'shop', 'Shop ', 'SHOP!', 'Shop & Café', 'Shop-2', 'Zoë', 'zoe', 'Ærø', '日本', 'Äpfel', 'Apfel', 'apfel', '10', '9', 'Trams', 'Ferries', 'Harbour',
  ' Odd spaces﻿', 'a\nb', '№5 ﬁne', 'İstanbul', 'KK', '-', '…', 'x'.repeat(59) + ' y', '🙂'.repeat(200), 'n'.repeat(200), 'constructor', '__proto__',
]
const NO_NAMES = ['', '   ', ' ', 'x'.repeat(201), '🙂'.repeat(201), 7, null, undefined, ['Shop'], { name: 'Shop' }]
const AT = ['2026-01-01T09:00:00.000Z', '2026-02-03T10:11:12.131Z', 'yesterday']
const TIMES = [0, 0, 1, 1000, 60_000, 86_400_000, -1, -86_400_000]

/** Entries as they come: mostly changes of the app, some of every form a log or a file can meet. */
function entry(id: string, r: number): LogEntry {
  const at = pick(AT, more(r))
  if (r < 0.62) return { id, type: 'change', at, event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: `Zoë "${id}" `, x: r } } as unknown as LogEntry
  if (r < 0.7) return { id, type: 'comment', at, event: { type: 'resolved', thread: id } } as unknown as LogEntry
  if (r < 0.72) return { id, type: 'leftOut', entry: `${id}, elsewhere` }
  if (r < 0.77) return { id, type: 'wentTo', position: Math.floor(more(r) * 9) }
  if (r < 0.82) return { id, type: 'restored', position: 1 }
  // What a file does not keep: no id, no time, no event, a kind nobody knows.
  if (r < 0.88) return { type: 'change', at, event: { type: 'objectAdded', name: id } } as unknown as LogEntry
  if (r < 0.92) return { id, type: 'wentTo', position: -1.5 }
  if (r < 0.96) return { id, type: 'hovered', at, event: { type: 'x', 10: 1, 2: 2, b: 1e21, a: -0, __proto__x: null } } as unknown as LogEntry
  return { id, type: 'cleared' } as unknown as LogEntry
}

const fileOf = (name: unknown, entries: unknown[], version: unknown = 1) => JSON.stringify({ format: 'drillgram-workspace', version, name, entries })
const SUFFIX = '.drillgram.json'

const DAMAGED: readonly ((text: string, r: number) => string)[] = [
  () => '',
  () => '{',
  () => 'null',
  () => '[]',
  () => '{"format":"other","version":1,"name":"Shop","entries":[]}',
  () => '{"format":"drillgram-workspace","version":1,"name":"Shop"}',
  () => '{"format":"drillgram-workspace","version":1,"name":"Shop","entries":{}}',
  () => fileOf('Newer', [], 3),
  () => '{"format":"drillgram-workspace","version":2,"name":"Newer","entries":[],"later":1}',
  () => fileOf('Of no entries', [7], 2),
  // Kept in step with others: every entry of it stays, what is of no kind anybody knows too.
  () => fileOf('In step ', [entry('gone', 0.1), { type: 'cleared' }, { ...entry('kept', 0.1), who: 'Ann' }, { id: 'pinned', type: 'pinned' }, { id: 'left x', type: 'leftOut', entry: 'x' }], 2),
  (text) => text.replace('"version":1', '"version":2'),
  () => fileOf('Newer', [], '1'),
  () => fileOf('Older', [], 0),
  () => fileOf('   ', []),
  () => fileOf(7, []),
  () => fileOf('🙂'.repeat(300), [entry('long', 0.1)]),
  // Written by hand: numbers, keys and blanks as no program of ours writes them.
  () => '{ "entries": [ {"type":"change","id":"hand","at":"x","event":{"type":"objectAdded","9":1.50,"2":1E3,"b":-0.0,"a":12345678901234567890,"nested":{"1":[1.0,{"0":"\\u00e9\\/"}]}}}, 7, null, "x", [] ], "name": " By hand ", "version": 1, "format": "drillgram-workspace" }',
  () => fileOf('With a clear', [entry('gone', 0.1), { type: 'cleared' }, entry('kept', 0.1)]),
  (text, r) => text.slice(0, Math.floor(text.length * r)),
  (text, r) => text.replace(/"id":"([^"]*)"/g, (all, id) => (more(r + all.length) < 0.5 ? all : `"id":"${id}'"`)),
]

/** The device: what is kept, as what asks finds it. */
export class Device {
  readonly storage = new Databases()
  readonly files = new Map<string, string>()
  /** What the folder was asked to do, in order. */
  readonly traced: string[] = []
  readonly answers: Record<string, number> = {}
  private busy = 0
  private replaced = 0
  /** So many writes from now the disk is full. */
  private full = 0
  private kept = 0
  private tabs: Ask[]
  private made = 0
  /** Appends as they were sent, to be sent again. */
  private sent: { id: string; after: number; entries: LogEntry[] }[] = []
  /** The workspaces there were, by id, and how far each log was seen to be. */
  private ids: string[] = []
  private heads = new Map<string, number>()

  constructor(private make: Make, readonly place: 'database' | 'folder') {
    this.tabs = [this.tab(), this.tab()]
  }

  private locks = ((): Locks => {
    let last: Promise<unknown> = Promise.resolve()
    return (work) => {
      const next = last.then(work, work)
      last = next.catch(() => {})
      return next
    }
  })()

  private tab(): Ask {
    return this.place === 'database' ? this.make.database(this.storage, () => this.kept++) : this.make.folder(this.folder, this.storage, this.locks)
  }

  private readonly folder: FolderHandle = (() => {
    const { files, traced } = this
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const device = this
    return {
      name: 'diagrams',
      async *keys() {
        traced.push('keys')
        yield* [...files.keys()]
      },
      async getFileHandle(file, options) {
        traced.push(`look ${file}${options?.create ? ', create' : ''}`)
        if (file.includes('\0')) throw new TypeError('Name is not allowed.')
        if (file.startsWith('a-folder')) throw new DOMException('It is a folder.', 'TypeMismatchError')
        if (!files.has(file)) {
          if (!options?.create) throw new DOMException('Not found.', 'NotFoundError')
          files.set(file, '')
        }
        return {
          getFile: async () => ({
            async text() {
              if (device.busy > 0 && device.busy--) throw new DOMException('Could not be read.', 'NotReadableError')
              if (device.replaced > 0 && device.replaced--) throw new DOMException('Not found.', 'NotFoundError')
              return files.get(file) ?? ''
            },
          }),
          async createWritable() {
            let text = ''
            return {
              write: async (data: string) => void (text += data),
              async close() {
                if (device.full > 0 && --device.full === 0) throw new DOMException('The disk is full.', 'QuotaExceededError')
                traced.push(`write ${file}`)
                files.set(file, text)
              },
            }
          },
        }
      },
      async removeEntry(file) {
        traced.push(`remove ${file}`)
        if (!files.delete(file)) throw new DOMException('Not found.', 'NotFoundError')
      },
    }
  })()

  private async asked(tab: number, method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown } | { thrown: string }> {
    const said = body === undefined ? undefined : (JSON.parse(JSON.stringify(body)) as unknown)
    const answer = await this.tabs[tab]!(method, path, said).then(
      (answer) => ({ status: answer.status, data: answer.data }),
      (failure: unknown) => ({ thrown: failure instanceof DOMException ? failure.name : 'odd' }),
    )
    return JSON.parse(JSON.stringify(answer)) as { status: number; data: unknown } | { thrown: string }
  }

  /** What one act came to; nothing where it could not be made. */
  private async act(act: Act, at: number): Promise<unknown> {
    const [a = 0, b = 0, c = 0, d = 0] = act.r
    const tab = at % 2
    const id = this.ids.length === 0 || a > 0.97 ? 'none' : pick(this.ids, a)
    const path = `/workspaces/${id}`
    const files = [...this.files.keys()].filter((file) => file.endsWith(SUFFIX))
    const file = files.length > 0 ? pick(files, a) : undefined
    const entries = (count: number, r: number) => Array.from({ length: count }, (_, i) => entry(`e${++this.made}`, more(r + i / 7)))
    switch (act.do) {
      case 'list':
        return this.asked(tab, 'GET', '/workspaces')
      case 'create':
        return this.asked(tab, 'POST', '/workspaces', b < 0.12 ? { name: pick(NO_NAMES, c) } : b < 0.14 ? {} : { name: pick(NAMES, c) })
      case 'rename':
        return this.asked(tab, 'PATCH', path, b < 0.15 ? { name: pick(NO_NAMES, c) } : { name: pick(NAMES, c) })
      case 'remove':
        return this.asked(tab, 'DELETE', path)
      case 'open':
        return this.asked(tab, 'POST', `${path}/opened`, {})
      case 'star':
        return this.asked(tab, 'PUT', `${path}/starred`, b < 0.8 ? { starred: c < 0.6 } : pick([{}, { starred: 'yes' }, { starred: null }, { starred: 1 }], c))
      case 'read':
        return this.asked(tab, 'GET', `${path}/log${b < 0.1 ? '' : `?after=${b < 0.5 ? 0 : Math.floor(c * 1.3 * (this.heads.get(id) ?? 0))}`}`)
      case 'append': {
        // Mostly after the newest entry, as far as this device was told; now and then nothing at all.
        const head = this.heads.get(id) ?? 0
        const after = b < 0.7 ? head : Math.max(0, head + Math.floor(c * 5) - 3)
        const sent = { id, after, entries: entries(d < 0.05 ? 0 : 1 + Math.floor(d * 3.4), c) }
        this.sent.push(sent)
        return this.asked(tab, 'POST', `${path}/log`, { after, entries: sent.entries })
      }
      case 'again': {
        // Entries sent again, as they were, with more behind, fewer, in another order, or after another entry.
        if (this.sent.length === 0) return undefined
        const last = this.sent[Math.max(0, this.sent.length - 1 - Math.floor(a * a * 6))]!
        const [first, ...rest] = last.entries
        const said =
          b < 0.3 ? last.entries
          : b < 0.6 ? [...last.entries, ...entries(1 + Math.floor(c * 2), d)]
          : b < 0.7 ? last.entries.slice(0, -1)
          : b < 0.8 ? [...rest, ...(first ? [first] : [])]
          : b < 0.9 ? rest
          : [...last.entries, ...this.sent.at(-1)!.entries]
        const after = b >= 0.8 && b < 0.9 && c < 0.7 ? last.after + 1 : c > 0.93 ? last.after + 1 : last.after
        if (b < 0.6) this.sent.push({ id: last.id, after, entries: said })
        return this.asked(tab, 'POST', `/workspaces/${last.id}/log`, { after, entries: said })
      }
      case 'clear':
        return this.asked(tab, 'DELETE', `${path}/log`)
      case 'odd': {
        const asks: readonly (readonly [string, string, unknown?])[] = [
          ['GET', '/session'], ['GET', '/users'], ['POST', '/session', {}], ['GET', path], ['PUT', path, {}], ['GET', `${path}/members`], ['POST', `${path}/log/more`, {}], ['GET', '/workspaces/'], ['GET', '/'], ['GET', 'workspaces'], ['POST', '/workspaces'], ['PATCH', path],
          ['PUT', `${path}/starred`], ['POST', `${path}/log`], ['POST', `${path}/log`, { after: 0 }], ['GET', '/workspaces/a%2Fb/log?after=0'], ['GET', `${path}/log?after=1?x`], ['GET', `${path}/log?before=3&after=1`], ['GET', '/workspaces/a-folder/log'], ['DELETE', '/workspaces/a-folder/log'], ['GET', '/workspaces/a\0b/log'],
        ]
        const [method, to, body] = pick(asks, b)
        return this.asked(tab, method, to, body)
      }
      case 'reload':
        this.tabs[tab] = this.tab()
        return 'a new tab'
      case 'clock':
      default:
        break
    }
    if (this.place === 'database') return undefined
    // What other programs do to the folder, and the disk.
    switch (act.do) {
      case 'grown': {
        if (!file) return undefined
        const kept = readable(this.files.get(file)!)
        if (!kept) return undefined
        this.files.set(file, fileOf(kept.name, [...kept.entries, ...entries(1 + Math.floor(b * 2), c)], kept.version))
        return `${file} grown`
      }
      case 'anew': {
        if (!file) return undefined
        const kept = readable(this.files.get(file)!)
        if (!kept) return undefined
        const shorter = kept.entries.slice(0, Math.floor(b * kept.entries.length))
        this.files.set(file, fileOf(c < 0.5 ? kept.name : 'Anew', d < 0.4 ? shorter : [...shorter, ...entries(1 + Math.floor(d * 4), d)]))
        return `${file} anew`
      }
      case 'damaged':
        if (!file) return undefined
        // A file is bytes: half a character of what it says is none when it is read.
        this.files.set(file, new TextDecoder().decode(new TextEncoder().encode(pick(DAMAGED, b)(this.files.get(file)!, c))))
        return `${file} damaged`
      case 'deleted':
        if (!file) return undefined
        this.files.delete(file)
        return `${file} deleted`
      case 'foreign': {
        const name = pick(['notes.txt', `shop${SUFFIX}`, `Trams${SUFFIX}`, `__proto__${SUFFIX}`, `10${SUFFIX}`, SUFFIX, `a.b${SUFFIX}`], b)
        this.files.set(name, name === 'notes.txt' ? 'a note' : c < 0.2 ? '{' : fileOf(pick(NAMES, c), entries(Math.floor(d * 3), d)))
        // Asked for by its name before Home lists it, as a link to it does.
        const id = name.endsWith(SUFFIX) ? name.slice(0, -SUFFIX.length) : undefined
        if (id !== undefined && !this.ids.includes(id)) this.ids.push(id)
        return `${name} came`
      }
      case 'busy':
        if (b < 0.7) this.busy = 1 + Math.floor(c * 6)
        else this.replaced = 1 + Math.floor(c * 6)
        return 'busy'
      case 'full':
        this.full = 1 + Math.floor(b * 2)
        return 'full'
    }
    return undefined
  }

  /** Plays a step and says all that came of it. */
  async step(step: Step, at: number): Promise<string[]> {
    const told: unknown[] = await Promise.all(step.map((act, i) => this.act(act, at + i)))
    for (const [i, answer] of told.entries()) {
      const { do: kind } = step[i]!
      if (answer === undefined) continue
      const { status, data, thrown } = answer as { status?: number; data?: unknown; thrown?: string }
      const what = `${kind} ${thrown ?? status ?? 'done'}`
      this.answers[what] = (this.answers[what] ?? 0) + 1
      if (kind === 'create' && status === 201) this.ids.push((data as { id: string }).id)
      if (kind === 'list' && status === 200) {
        for (const { id, head } of data as { id: string; head: number }[]) {
          if (!this.ids.includes(id)) this.ids.push(id)
          this.heads.set(id, head)
        }
      }
    }
    const kept = await this.all()
    return [...told.map((answer) => JSON.stringify(answer) ?? 'nothing'), ...this.traced.splice(0), `kept ${this.kept}`, ...kept]
  }

  /** Everything the device keeps, as text, a line each. */
  async all(): Promise<string[]> {
    const out: string[] = []
    for (const [file, text] of [...this.files].sort(([a], [b]) => (a < b ? -1 : 1))) out.push(`file ${file}: ${text}`)
    const names = (await this.storage.databases()).map(({ name }) => name!)
    for (const name of names) {
      const database = await got(this.storage.open(name))
      // The workspaces first, in the order they were made, and their logs in that order: their ids say nothing.
      const order: string[] = []
      for (const store of [...database.objectStoreNames].reverse()) {
        const place = database.transaction(store).objectStore(store)
        const [keys, values] = [await got(place.getAllKeys()), (await got(place.getAll())) as unknown[]]
        const rows = values.map((value, i) => ({ key: keys[i], value }))
        const rank = ({ key, value }: (typeof rows)[number]) => (store === 'log' ? order.indexOf((key as [string, number])[0]) : ((value as { made?: number }).made ?? 0))
        rows.sort((a, b) => rank(a) - rank(b))
        if (store === 'workspaces') order.push(...rows.map(({ key }) => key as string))
        for (const { key, value } of rows) out.push(`${store} ${JSON.stringify(key)}: ${JSON.stringify(value)}`)
        if (store === 'log') for (const { key } of rows) this.heads.set((key as [string, number])[0], Math.max(this.heads.get((key as [string, number])[0]) ?? 0, (key as [string, number])[1]))
        if (store === 'logs') for (const { value } of rows as { value: { id: string; start: number; ids: string[] } }[]) this.heads.set(value.id, value.start + value.ids.length)
      }
      database.close()
    }
    return out
  }
}

function readable(text: string): { name: unknown; version: unknown; entries: unknown[] } | undefined {
  try {
    const file = JSON.parse(text) as { name: unknown; version: unknown; entries: unknown[] } | null
    return Array.isArray(file?.entries) ? file : undefined
  } catch {
    return undefined
  }
}

export function got<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const OFTEN: Record<Kind, number> = {
  list: 10, create: 8, rename: 5, remove: 2, open: 7, star: 5, read: 10, append: 26, again: 12, clear: 3, odd: 4, reload: 2, clock: 5,
  grown: 6, anew: 5, damaged: 4, deleted: 2, foreign: 3, busy: 5, full: 2,
}
/** How the clock goes on with a step. */
export const goesOn = (act: Act) => (act.do === 'clock' ? pick(TIMES, act.r[1] ?? 0) : 0)

/** The steps of a seed. */
export function scheduleOf(random: () => number, length: number, place: 'database' | 'folder'): Step[] {
  const outside: readonly Kind[] = ['grown', 'anew', 'damaged', 'deleted', 'foreign', 'busy', 'full']
  const kinds = (Object.entries(OFTEN) as [Kind, number][]).filter(([kind]) => place === 'folder' || !outside.includes(kind))
  const all = kinds.reduce((sum, [, often]) => sum + often, 0)
  const kind = (): Kind => {
    let left = random() * all
    for (const [kind, often] of kinds) if ((left -= often) < 0) return kind
    return 'list'
  }
  const act = (): Act => ({ do: kind(), r: [random(), random(), random(), random()] })
  return Array.from({ length }, (_, at) => {
    if (at === 0) return [{ do: 'create', r: [0, 0.5, random(), 0] }]
    // Two or three tabs' worth at once, now and then.
    const together = random() < 0.12 ? 2 + Math.floor(random() * 2) : 1
    const acts = Array.from({ length: together }, act)
    // The disk and other programs act between requests, not among them.
    return together === 1 ? acts : acts.filter((one) => !outside.includes(one.do))
  })
}
