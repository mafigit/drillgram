// What a client has outside the open workspace, for session*.spec.ts (#119): the user's other
// workspaces (J99), the libraries of custom icon sets (#104) and the user's choice of short lines
// for Arrange (J131), the same for both sessions. The
// reference reads them with apps/web's own code (readLandscapes, useIconCatalogue over its two
// libraries), whose browser storage and server are stood in for here; the core is handed the same
// by a client of the shape js/index.ts asks for.
import { afterAll, beforeAll, vi } from 'vitest'
import { landscapeOf, replay } from '@drillgram/model'
import type { CustomIconSet, IconSetDetails } from '@drillgram/model'
import library from 'virtual:tech-icons'
import { api } from '../../../../apps/web/src/lib/api'
import { readIconFiles } from '../../../../apps/web/src/lib/iconFiles'
import type { IconFile } from '../../../../apps/web/src/lib/iconFiles'
import type { LibrarySet } from '../../../../apps/web/src/lib/iconLibrary'
import { readLandscapes } from '../../../../apps/web/src/lib/landscapes'
import { useIconCatalogue } from '../../../../apps/web/src/composables/useIconCatalogue'
import type { WorkspaceStore } from '../../../../apps/web/src/composables/useWorkspaceStore'
import type { Platform } from '../../../../apps/web/src/session/session'
import type { ToolClient } from '../index'
import { moduleOf } from './builds'

// apps/web's api.ts listens for the page being left as it loads: here there is no page.
vi.hoisted(() => void ((globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}))

export interface OtherWorkspace {
  id: string
  name: string
  /** Its change log; none: it cannot be read (deleted, or no longer shared). */
  log?: unknown[]
  /** Its log holds a change of a later version. */
  later?: boolean
  /** The core breaks over its log. */
  breaks?: boolean
}

/** A set of a library with its pictures; a name without one is listed but its picture is gone. */
export type OutsideSet = IconSetDetails & { icons: Record<string, string | null> }

export interface Outside {
  workspaces?: OtherWorkspace[]
  /** The sets of this browser's library and of the space's; none at all: a session without custom icons. */
  icons?: { browser: OutsideSet[]; space?: OutsideSet[] }
  /** The user's Arrange keeps lines short; none: a client that has no such choice. */
  shortPaths?: boolean
}

const listed = (sets: readonly OutsideSet[]): LibrarySet[] => sets.map(({ icons, ...details }) => ({ ...details, names: Object.keys(icons).sort() }))

/** The pictures of some icons of a set, as both libraries give them: one that is gone left out. */
function pictures(sets: readonly OutsideSet[], prefix: string, names: readonly string[]): Record<string, string> {
  const set = sets.find((one) => one.prefix === prefix)
  return Object.fromEntries(names.flatMap((name) => (set && Object.hasOwn(set.icons, name) && set.icons[name] !== null ? [[name, set.icons[name]!]] : [])))
}

const SPACE = { id: 'space-1', name: 'Platform' }
/** What the stand-ins of the browser's storage and of the server answer from: that of the reference that runs. */
let current: Outside = {}
export const withOutside = (outside: Outside) => void (current = outside)

/** As much of IndexedDB as browserLibrary reads with. */
function storage(): IDBFactory {
  const request = (result: unknown) => {
    const made = { result } as { result: unknown; onsuccess?: () => void }
    queueMicrotask(() => made.onsuccess?.())
    return made
  }
  const store = (name: string) => ({
    getAll: () => request(name === 'sets' ? listed(current.icons?.browser ?? []).map((set) => ({ ...set, bytes: 0 })) : []),
    get: ([prefix, icon]: [string, string]) => {
      const svg = pictures(current.icons?.browser ?? [], prefix, [icon])[icon]
      return request(svg === undefined ? undefined : { prefix, name: icon, svg })
    },
  })
  return { open: () => request({ transaction: () => ({ objectStore: store }) }) } as unknown as IDBFactory
}

/** What `Worker` was before the stand-in: the workers it does not know are that one's (sysmlWorker.ts). */
let others: (new (url: URL) => object) | undefined

/** The app's workers for icon files and landscapes (workers/icons.worker.ts, landscape.worker.ts), in place. */
class InPlaceWorker {
  private hear: ((event: { data: unknown }) => void) | undefined
  private readonly answer!: (asked: never) => object
  constructor(url: URL) {
    // What a log gives a landscape is the reference's here, not the core's that the app's worker is handed.
    const landscape = ({ workspace, name, entries }: { workspace: string; name: string; entries: unknown[] }) => {
      const history = replay(entries)
      return { source: landscapeOf(history.states[history.cursor] ?? history.base, workspace, name) }
    }
    // As the icons' worker answers: what it throws is a refusal in its words.
    const icons = ({ files }: { files: IconFile[] }) => {
      try {
        return { read: readIconFiles(files) }
      } catch (error) {
        return { read: { refused: error instanceof Error ? error.message : String(error) } }
      }
    }
    if (String(url).includes('landscape.worker')) this.answer = landscape
    else if (String(url).includes('icons.worker')) this.answer = icons
    else if (others) return new others(url) as unknown as InPlaceWorker
    else throw new Error(`no stand-in for the worker ${url}`)
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    if (type === 'message') this.hear = listener
  }
  postMessage(asked: { id: number }) {
    const data = { id: asked.id, ...this.answer(asked as never) }
    queueMicrotask(() => this.hear?.({ data }))
  }
  terminate() {}
}

/** The stand-ins, for a whole test file. */
export function standInForTheOutside() {
  beforeAll(async () => {
    // The core that the app hands its workers (lib/core.ts).
    const small = await moduleOf('small')
    vi.stubGlobal('fetch', async () => new Response(small, { headers: { 'Content-Type': 'application/wasm' } }))
    vi.stubGlobal('indexedDB', storage())
    others = (globalThis as { Worker?: typeof others }).Worker
    vi.stubGlobal('Worker', InPlaceWorker)
    vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      if (path === '/spaces') return [{ ...SPACE, role: 'editor' }] as never
      const asked = new URL(path, 'http://server')
      if (asked.pathname === `/spaces/${SPACE.id}/icons`) return { sets: listed(current.icons?.space ?? []) } as never
      const prefix = asked.pathname.replace(`/spaces/${SPACE.id}/icons/`, '')
      return { icons: pictures(current.icons?.space ?? [], prefix, asked.searchParams.get('names')!.split(',')) } as never
    })
  })
  afterAll(() => vi.unstubAllGlobals())
}

const readLog = (outside: Outside) => async (id: string) => {
  const log = outside.workspaces?.find((one) => one.id === id)?.log
  if (!log) throw new Error('not found')
  return log
}

/** What the workspaces chosen say, for both sides: read by the app's own code, one with a change of a later version and one a core breaks over left out by name. */
const landscapesOf = (outside: Outside) => async (chosen: { workspace: string; name: string }[]) => {
  const of = ({ workspace }: { workspace: string }) => outside.workspaces?.find((one) => one.id === workspace)
  const later = chosen.filter((one) => of(one)?.later).map((one) => one.name)
  const broken = chosen.filter((one) => of(one)?.breaks).map((one) => one.name)
  return { ...(await readLandscapes(chosen.filter((one) => !of(one)?.later && !of(one)?.breaks), readLog(outside))), ...(later.length > 0 && { later }), ...(broken.length > 0 && { broken }) }
}

/** What the reference's platform gets of it, over the session's workspace. */
export function outsidePlatform(outside: Outside, workspace: WorkspaceStore['workspace']): Pick<Platform, 'otherWorkspaces' | 'readLandscapes' | 'icons' | 'shortPaths'> {
  return {
    ...(outside.workspaces && {
      otherWorkspaces: async () => outside.workspaces!.map(({ id, name }) => ({ id, name })),
      readLandscapes: landscapesOf(outside),
    }),
    ...(outside.icons && { icons: useIconCatalogue(workspace, outside.icons.space && SPACE) }),
    ...(outside.shortPaths !== undefined && { shortPaths: () => outside.shortPaths! }),
  }
}

/** The same as a client of the core gives it, asked for as a tool needs it. */
export function outsideClient(outside: Outside): ToolClient {
  const setsOf = (place: 'browser' | 'space') => (place === 'browser' ? outside.icons?.browser : outside.icons?.space) ?? []
  return {
    appIcons: () => library,
    ...(outside.shortPaths !== undefined && { shortPaths: () => outside.shortPaths! }),
    ...(outside.workspaces && {
      otherWorkspaces: () => outside.workspaces!.map(({ id, name }) => ({ id, name })),
      readLandscapes: landscapesOf(outside),
    }),
    ...(outside.icons && {
      iconSets: () => [
        { place: 'browser' as const, sets: listed(outside.icons!.browser) },
        ...(outside.icons!.space ? [{ place: 'space' as const, sets: listed(outside.icons!.space) }] : []),
      ],
      iconPicture: async ({ place, prefix, name }) => pictures(setsOf(place), prefix, [name])[name],
    }),
  }
}

/** The set a workspace holds, from an outside one and some of its names. */
export const heldSet = ({ icons, ...details }: OutsideSet, names: readonly string[]): CustomIconSet => ({
  ...details,
  icons: Object.fromEntries(names.map((name) => [name, icons[name]!])),
})
