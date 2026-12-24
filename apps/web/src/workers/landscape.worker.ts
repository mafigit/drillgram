// A landscape gathered from another workspace (J99) off the main thread: its whole change log is
// replayed to the workspace it adds up to, which on a long log takes longer than a frame. The page
// hands it the core in Rust (#119), which replays it.
import { LaterChange, landscapeOnCore } from '../lib/landscapes'

addEventListener('message', async ({ data }: MessageEvent<{ id: number; workspace: string; name: string; entries: unknown[]; core: WebAssembly.Module }>) => {
  try {
    postMessage({ id: data.id, source: await landscapeOnCore(data.core, data.workspace, data.name, data.entries) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error), ...(error instanceof LaterChange && { later: true }) })
  }
})
