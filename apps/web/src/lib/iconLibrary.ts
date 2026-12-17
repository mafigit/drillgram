import { iconProblem, iconSetDetailsProblem, iconSetInWords, tidyIconSetDetails } from '@drillgram/model'
import type { IconSetDetails } from '@drillgram/model'

// Libraries of custom icon sets (#104): whole sets live outside any workspace. A space keeps one
// on the server (apps/server/internal/api/icons.go), for all its workspaces; without a space, or
// for somebody who may not change the space's, this browser keeps one (IndexedDB, this device
// only). A workspace copies in only the icons put on its cards (iconPick.ts). Both answer alike.

/** A set of a library: its details and the names of its icons, in order. */
/** A library would not take what was brought: its sentence goes on an error card as it is. */
export class LibraryRefusal extends Error {}

export interface LibrarySet extends IconSetDetails {
  names: string[]
}

export type LibraryPlace = 'browser' | 'space'

export interface IconLibrary {
  place: LibraryPlace
  /** Where it is, in words for the import: "this browser's library", "the library of the space Platform". */
  where: string
  sets(): Promise<LibrarySet[]>
  /** The pictures of some icons of a set, by name; a name it does not have is left out. */
  pictures(prefix: string, names: readonly string[]): Promise<Record<string, string>>
  /** Puts icons into a set, made when new. Refused whole, with a sentence, as the server refuses. */
  add(details: IconSetDetails, icons: Record<string, string>): Promise<void>
  remove(prefix: string): Promise<void>
}

/** What a library holds at most: as a space's on the server. */
export const LIBRARY_CAPS = { setIcons: 10_000, setBytes: 16 << 20, allBytes: 64 << 20 }

const DATABASE = 'drillgram-icons'
const SETS = 'sets'
/** The pictures, under `[prefix, name]`: a set's are read only by name, never all at once. */
const ICONS = 'icons'

const got = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('The browser did not answer.'))
  })

const done = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('The browser did not keep the icons.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('The browser did not keep the icons.'))
  })

type KeptSet = LibrarySet & { bytes: number }
type KeptIcon = { prefix: string; name: string; svg: string }

/** This browser's library of icon sets. */
export function browserLibrary(storage?: IDBFactory): IconLibrary {
  let opening: Promise<IDBDatabase> | undefined
  // Opened at the first use, not before: a browser may keep no storage (some private windows),
  // and then only the library's own calls fail, each said where it is used. A failed opening is
  // tried again the next time.
  const database = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const factory = storage ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB
      if (!factory) return reject(new Error('This browser keeps no icons.'))
      const request = factory.open(DATABASE, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(SETS, { keyPath: 'prefix' })
        request.result.createObjectStore(ICONS, { keyPath: ['prefix', 'name'] })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('This browser keeps no icons.'))
    }).catch((failure: unknown) => {
      opening = undefined
      throw failure
    }))
  const refuse = (message: string) => Promise.reject(new LibraryRefusal(message))

  return {
    place: 'browser',
    where: "this browser's library",
    async sets() {
      const db = await database()
      const kept = await got(db.transaction(SETS).objectStore(SETS).getAll() as IDBRequest<KeptSet[]>)
      return kept
        .map(({ bytes: _bytes, ...set }) => set)
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.prefix.localeCompare(b.prefix))
    },
    async pictures(prefix, names) {
      const db = await database()
      const icons = db.transaction(ICONS).objectStore(ICONS)
      const found = await Promise.all(names.map((name) => got(icons.get([prefix, name]) as IDBRequest<KeptIcon | undefined>)))
      return Object.fromEntries(found.flatMap((icon) => (icon ? [[icon.name, icon.svg]] : [])))
    },
    async add(details, icons) {
      const problem = iconSetDetailsProblem(details) ?? Object.entries(icons).map(([name, svg]) => iconProblem(details.prefix, name, svg)).find(Boolean)
      if (problem) return refuse(problem)
      const set = tidyIconSetDetails(details)
      const db = await database()
      const transaction = db.transaction([SETS, ICONS], 'readwrite')
      const finished = done(transaction)
      const sets = transaction.objectStore(SETS)
      const store = transaction.objectStore(ICONS)
      const all = await got(sets.getAll() as IDBRequest<KeptSet[]>)
      const held = all.find((kept) => kept.prefix === set.prefix)
      const fail = (message: string) => {
        transaction.abort()
        return finished.catch(() => undefined).then(() => refuse(message))
      }
      if (held && (held.name !== set.name || held.licence !== set.licence || held.author !== set.author)) {
        return fail(`The library holds another set with the prefix "${set.prefix}": ${iconSetInWords(held)}.`)
      }
      const names = new Set(held?.names)
      const brought: [string, string][] = []
      for (const [name, svg] of Object.entries(icons)) {
        if (!names.has(name)) {
          brought.push([name, svg])
          continue
        }
        const kept = await got(store.get([set.prefix, name]) as IDBRequest<KeptIcon | undefined>)
        if (kept && kept.svg !== svg) return fail(`The library holds another picture under the name ${set.prefix}:${name}.`)
      }
      const added = brought.reduce((sum, [, svg]) => sum + svg.length, 0)
      const allBytes = all.reduce((sum, kept) => sum + kept.bytes, 0)
      if (names.size + brought.length > LIBRARY_CAPS.setIcons) return fail(`A set holds at most ${LIBRARY_CAPS.setIcons.toLocaleString('en')} icons.`)
      if ((held?.bytes ?? 0) + added > LIBRARY_CAPS.setBytes) return fail('A set holds at most 16 MB of icons.')
      if (allBytes + added > LIBRARY_CAPS.allBytes) return fail("The icons of this browser's library are at most 64 MB together.")
      for (const [name, svg] of brought) store.put({ prefix: set.prefix, name, svg } satisfies KeptIcon)
      sets.put({ ...set, names: [...names, ...brought.map(([name]) => name)].sort(), bytes: (held?.bytes ?? 0) + added } satisfies KeptSet)
      return finished
    },
    async remove(prefix) {
      const db = await database()
      const transaction = db.transaction([SETS, ICONS], 'readwrite')
      transaction.objectStore(SETS).delete(prefix)
      transaction.objectStore(ICONS).delete(IDBKeyRange.bound([prefix, ''], [prefix, '￿']))
      return done(transaction)
    },
  }
}

/** The most one request carries: the server takes 1 MB. */
export const PIECE = 1_000_000

/** Icons cut into pieces a request can carry, each icon whole, in their order. */
export function inPieces(icons: Record<string, string>, limit = PIECE): Record<string, string>[] {
  const pieces: Record<string, string>[] = []
  let piece: Record<string, string> = {}
  let size = 2
  for (const [name, svg] of Object.entries(icons)) {
    const more = JSON.stringify(name).length + JSON.stringify(svg).length + 2
    if (size + more > limit && Object.keys(piece).length > 0) {
      pieces.push(piece)
      piece = {}
      size = 2
    }
    piece[name] = svg
    size += more
  }
  if (Object.keys(piece).length > 0) pieces.push(piece)
  return pieces
}
