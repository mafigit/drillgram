import { updatedSince } from '../partArriving'
import { gitPage } from './page'
import type { Why } from './failure'
import type { Asked, Said } from './work'

// The page's side of workspaces in git (page.ts) in a real browser. It comes by itself, once a workspace is
// connected or somebody asks to (lib/folder.ts).

const wrong = (code: Why['code']): Said => ({ went: 'wrong', why: { code, words: '', stops: false } })

/** Has a new worker do it, and ends that with it, when it takes too long, or when it is told to. */
function ask(asked: Asked, within: number, ends?: AbortSignal): Promise<Said> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../../workers/gitSync.worker.ts', import.meta.url), { type: 'module' })
    const end = (said: Said) => {
      clearTimeout(late)
      worker.terminate()
      resolve(said)
    }
    // The worker ends what it waits for itself; this is for one that says nothing any more.
    const late = setTimeout(() => end(wrong('tooLong')), within + 10_000)
    ends?.addEventListener('abort', () => end({ went: 'ended' }), { once: true })
    worker.onmessage = ({ data }: MessageEvent<Said>) => end(data)
    worker.onerror = async (event) => {
      event.preventDefault()
      // An event with no words: its file did not come.
      end(wrong(event.message ? 'failed' : (await updatedSince()) ? 'updated' : 'notLoaded'))
    }
    worker.postMessage({ asked, now: Date.now(), within })
  })
}

export const git = gitPage({
  storage: indexedDB,
  ask,
  locks: navigator.locks,
  now: () => Date.now(),
  online: () => navigator.onLine,
  visible: () => document.visibilityState === 'visible',
  on: (event, then) => {
    const [at, name, does] = event === 'online' ? ([window, 'online', then] as const) : ([document, 'visibilitychange', () => document.visibilityState === 'visible' && then()] as const)
    at.addEventListener(name, does)
    return () => at.removeEventListener(name, does)
  },
})
