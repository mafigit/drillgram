// The lines of the canvas laid off the main thread: on a big diagram the engine's `route` takes
// seconds (lib/lineRouter.ts). This worker has its own engine, started from a copy of the file
// the page fetched (its first message): it fetches none. It answers one ask at a time.
import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import { framesOff, routeWithClearLabels } from '../components/canvas/routeLabels'
import type { RouteAsk } from '../lib/lineRouter'

let engine: Promise<LayoutEngine> | undefined

addEventListener('message', async ({ data }: MessageEvent<{ engine: ArrayBuffer } | { id: number; ask: RouteAsk }>) => {
  if ('engine' in data) {
    engine = loadLayoutEngine(data.engine)
    return
  }
  try {
    if (!engine) throw new Error('The worker laying the lines was given no engine')
    const { request, keepOff } = data.ask
    postMessage({ id: data.id, answer: routeWithClearLabels(await engine, request, (i) => (keepOff ? framesOff(keepOff, i) : [])) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
