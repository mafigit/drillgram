// A sync of a workspace with its repository, off the main thread (J200; lib/git/). One worker does one thing
// and is ended then: with it goes the core it loaded, and what it read.
import { loadTogether } from '@drillgram/core/together'
import coreUrl from '@drillgram/core/together.wasm?url'
import { openWithGit } from '../lib/browserDatabase'
import { GitFailure } from '../lib/git/failure'
import { work } from '../lib/git/work'
import type { Asked } from '../lib/git/work'

async function core() {
  let answer: Response
  try {
    answer = await fetch(coreUrl)
    if (answer.ok && !answer.headers.get('Content-Type')?.includes('html')) return await loadTogether(await answer.arrayBuffer())
  } catch {
    throw new GitFailure('notLoaded')
  }
  // The address of a file is its build's: where the site has it no more, it has another build.
  throw new GitFailure(answer.status < 500 ? 'updated' : 'notLoaded')
}

addEventListener('message', async ({ data: { asked, now, within } }: MessageEvent<{ asked: Asked; now: number; within: number }>) => {
  const begun = performance.now()
  postMessage(
    await work(
      {
        database: await openWithGit(indexedDB),
        core,
        fetch: (input, init) => fetch(input, init),
        signal: AbortSignal.timeout(within),
        // The page's clock.
        now: () => now + performance.now() - begun,
        online: () => navigator.onLine,
      },
      asked,
    ),
  )
})
