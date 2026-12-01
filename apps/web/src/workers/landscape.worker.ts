// A landscape gathered from another workspace (J99) off the main thread: its whole change log is
// replayed to the workspace it adds up to, which on a long log takes longer than a frame.
import { landscapeFromLog } from '../lib/landscapes'

addEventListener('message', ({ data }: MessageEvent<{ id: number; workspace: string; name: string; entries: unknown[] }>) => {
  try {
    postMessage({ id: data.id, source: landscapeFromLog(data.workspace, data.name, data.entries) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
