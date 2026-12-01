import { landscapeOf, replay } from '@drillgram/model'
import type { GatheredSource } from '@drillgram/model'
import { api } from './api'

// Gathering a landscape (J99): the other workspaces are read as any workspace is, through the
// API (the server's, or the browser's own in the app without one): their change log, replayed
// to the workspace it adds up to now. Nothing new is asked of the server.

/** What a workspace's change log gives a landscape: its people and software systems now. */
export function landscapeFromLog(workspace: string, name: string, entries: readonly unknown[]): GatheredSource {
  const history = replay(entries)
  return landscapeOf(history.states[history.cursor] ?? history.base, workspace, name)
}

type Answer = { id: number; source: GatheredSource } | { id: number; error: string }

/** `landscapeFromLog` in a worker of its own (`workers/landscape.worker.ts`); on the page where there is none. */
async function inBackground(workspace: string, name: string, entries: unknown[]): Promise<GatheredSource> {
  if (typeof Worker === 'undefined') return landscapeFromLog(workspace, name, entries)
  const worker = new Worker(new URL('../workers/landscape.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<GatheredSource>((resolve, reject) => {
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => ('error' in data ? reject(new Error(data.error)) : resolve(data.source)))
      worker.addEventListener('error', () => reject(new Error('The worker could not read the workspace')))
      worker.postMessage({ id: 0, workspace, name, entries })
    })
  } catch {
    // Without its worker: the replay is pure, the page does it itself.
    return landscapeFromLog(workspace, name, entries)
  } finally {
    worker.terminate()
  }
}

/**
 * What the workspaces say now, one after the other. A workspace that cannot be read (deleted,
 * or no longer shared with the user) is named in `unread`, and the others are read all the same.
 */
export async function readLandscapes(
  chosen: readonly { workspace: string; name: string }[],
  read: (workspace: string) => Promise<unknown[]> = async (workspace) =>
    (await api.get<{ entries: { entry: unknown }[] }>(`/workspaces/${workspace}/log?after=0`)).entries.map((kept) => kept.entry),
): Promise<{ sources: GatheredSource[]; unread: string[] }> {
  const sources: GatheredSource[] = []
  const unread: string[] = []
  for (const { workspace, name } of chosen) {
    try {
      sources.push(await inBackground(workspace, name, await read(workspace)))
    } catch {
      unread.push(name)
    }
  }
  return { sources, unread }
}
