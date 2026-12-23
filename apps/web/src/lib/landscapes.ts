import { landscapeOf, replay } from '@drillgram/model'
import type { GatheredSource } from '@drillgram/model'
import { api } from './api'
import { coreModule } from './core'
import { CORE_LOG } from './coreFlag'
import { loadSmallCore } from '@/lib/coreFile'

// Gathering a landscape (J99): the other workspaces are read as any workspace is, through the
// API (the server's, or the browser's own in the app without one): their change log, replayed
// to the workspace it adds up to now. Nothing new is asked of the server.

/** What a workspace's change log gives a landscape: its people and software systems now. */
export function landscapeFromLog(workspace: string, name: string, entries: readonly unknown[]): GatheredSource {
  const history = replay(entries)
  return landscapeOf(history.states[history.cursor] ?? history.base, workspace, name)
}

/** The log holds what the core does not take: a change of a later version. Anything else thrown is a fault of ours. */
export class LaterChange extends Error {}

/**
 * The same by the core in Rust (#119), on one of its own: what breaks it there breaks nothing else.
 * Throws where the core does not take the log (`LaterChange`) or breaks over it; the model is not
 * asked in its place.
 */
export async function landscapeOnCore(core: WebAssembly.Module, workspace: string, name: string, entries: readonly unknown[]): Promise<GatheredSource> {
  const answer = (await loadSmallCore(core)).landscapeOf({ entries, workspace, name })
  if ('unported' in answer) throw new LaterChange(answer.unported)
  return answer.source
}

type Answer = { id: number; source: GatheredSource } | { id: number; error: string; later?: true }

/** The worker started, and what reads the log there broke over it. */
class Broke extends Error {}

/**
 * `landscapeFromLog` in a worker of its own (`workers/landscape.worker.ts`), or `landscapeOnCore`
 * with the page's `core`; on the page where there is no worker.
 */
async function inBackground(core: WebAssembly.Module | undefined, workspace: string, name: string, entries: unknown[]): Promise<GatheredSource> {
  const onPage = () => (CORE_LOG ? landscapeOnCore(core!, workspace, name, entries) : landscapeFromLog(workspace, name, entries))
  if (typeof Worker === 'undefined') return onPage()
  const worker = new Worker(new URL('../workers/landscape.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<GatheredSource>((resolve, reject) => {
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => ('error' in data ? reject(new (data.later ? LaterChange : Broke)(data.error)) : resolve(data.source)))
      worker.addEventListener('error', () => reject(new Error('The worker could not read the workspace')))
      worker.postMessage({ id: 0, workspace, name, entries, ...(CORE_LOG && { core }) })
    })
  } catch (failure) {
    // The core does with a log on the page what it did in the worker.
    if (CORE_LOG && (failure instanceof LaterChange || failure instanceof Broke)) throw failure
    // Without its worker: the replay is pure, the page does it itself.
    return onPage()
  } finally {
    worker.terminate()
  }
}

/** What workspaces gave a landscape, and the names of those that gave nothing. */
export interface Landscapes {
  sources: GatheredSource[]
  /** Deleted, or no longer shared with the user. */
  unread: string[]
  /** There, but its log holds what the core does not take: a change of a later version. None: left out. */
  later?: string[]
  /** There, but the core broke over its log, which is no fault of the workspace. None: left out. */
  broken?: string[]
}

/**
 * What the workspaces say now, one after the other. One that gives nothing is named, and the others
 * are read all the same. Throws where the core does not load, which is no workspace's fault.
 */
export async function readLandscapes(
  chosen: readonly { workspace: string; name: string }[],
  read: (workspace: string) => Promise<unknown[]> = async (workspace) =>
    (await api.get<{ entries: { entry: unknown }[] }>(`/workspaces/${workspace}/log?after=0`)).entries.map((kept) => kept.entry),
): Promise<Landscapes> {
  const core = CORE_LOG ? await coreModule() : undefined
  const said: Landscapes = { sources: [], unread: [] }
  for (const { workspace, name } of chosen) {
    let entries: unknown[] | undefined
    try {
      entries = await read(workspace)
      said.sources.push(await inBackground(core, workspace, name, entries))
    } catch (failure) {
      if (!CORE_LOG || !entries) said.unread.push(name)
      else if (failure instanceof LaterChange) (said.later ??= []).push(name)
      else {
        console.error('The core broke over the log of another workspace:', failure)
        ;(said.broken ??= []).push(name)
      }
    }
  }
  return said
}
