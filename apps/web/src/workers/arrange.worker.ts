// "Arrange" off the main thread: TALA's whole pipeline, three times, takes too long to run where
// the page is drawn. A large diagram is given to several workers in parts (`arrangeThrough`): one of
// its drawings each, then all of them to one that picks. This worker has its own engine, started
// from a copy of the file the page fetched (its first message): it fetches none, so one started in
// place of a stopped one needs no network. It answers one request at a time.
import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import type { ArrangeTask } from '../composables/useLayoutEngine'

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

addEventListener('message', async ({ data }: MessageEvent<{ engine: ArrayBuffer | undefined } | ({ id: number } & ArrangeTask)>) => {
  if ('engine' in data) {
    file = data.engine
    // On its way while the request comes.
    started().catch(() => undefined)
    return
  }
  const { id, request, which, drawings } = data
  try {
    const layout = await started()
    postMessage({ id, answer: drawings ? layout.pick(request, drawings) : which === undefined ? layout.arrange(request) : layout.draw(request, which) })
  } catch (error) {
    postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
