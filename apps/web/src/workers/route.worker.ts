// The lines of the canvas laid off the main thread: on a big diagram the engine's `route` takes
// seconds (lib/lineRouter.ts). This worker has its own engine and answers one ask at a time.
import { loadLayoutEngine } from 'tidy-layout'
import engineUrl from 'tidy-layout/engine.wasm?url'
import { routeWithClearLabels } from '../components/canvas/routeLabels'
import type { RouteAsk } from '../lib/lineRouter'

const engine = loadLayoutEngine(fetch(engineUrl))

addEventListener('message', async ({ data }: MessageEvent<{ id: number; ask: RouteAsk }>) => {
  try {
    const { request, keepOff } = data.ask
    postMessage({ id: data.id, answer: routeWithClearLabels(await engine, request, (i) => keepOff?.[i] ?? []) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
