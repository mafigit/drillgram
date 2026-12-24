// "Arrange" off the main thread: TALA's whole pipeline, three times, takes too long to run where
// the page is drawn. This worker has its own engine, started from a copy of the file the page fetched
// (its first message): it fetches none, so one started in place of a stopped one needs no network. It
// answers one request at a time.
import { loadLayoutEngine } from 'tidy-layout'
import type { ArrangeRequest, LayoutEngine } from 'tidy-layout'

let file: ArrayBuffer | undefined
let engine: Promise<LayoutEngine> | undefined

/** The engine; one that did not start is tried again with the next request. */
async function started(): Promise<LayoutEngine> {
  if (!file) throw new Error('The worker that arranges was given no engine')
  engine ??= loadLayoutEngine(file)
  try {
    return await engine
  } catch (error) {
    engine = undefined
    throw error
  }
}

addEventListener('message', async ({ data }: MessageEvent<{ engine: ArrayBuffer | undefined } | { id: number; request: ArrangeRequest }>) => {
  if ('engine' in data) {
    file = data.engine
    // On its way while the request comes.
    started().catch(() => undefined)
    return
  }
  try {
    postMessage({ id: data.id, answer: (await started()).arrange(data.request) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
