// A landscape gathered from another workspace (J99) off the main thread: its whole change log is
// replayed to the workspace it adds up to, which on a long log takes longer than a frame. Where the
// page hands it the core in Rust (#119), that replays it.
import { CORE_LOG } from '../lib/coreFlag'
import { LaterChange, landscapeFromLog, landscapeOnCore } from '../lib/landscapes'

addEventListener('message', async ({ data }: MessageEvent<{ id: number; workspace: string; name: string; entries: unknown[]; core?: WebAssembly.Module }>) => {
  try {
    postMessage({ id: data.id, source: CORE_LOG ? await landscapeOnCore(data.core!, data.workspace, data.name, data.entries) : landscapeFromLog(data.workspace, data.name, data.entries) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error), ...(error instanceof LaterChange && { later: true }) })
  }
})
