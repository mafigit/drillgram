import { onScopeDispose, shallowRef, toRaw, watch } from 'vue'
import type { ShallowRef } from 'vue'
import { checkWorkspace } from '@drillgram/model'
import type { Hint, Workspace } from '@drillgram/model'
import { loadOcl } from '@/lib/lazyModel'

/** The hints worked out on the page, OCL's parser and evaluator loaded first (J72). */
async function checkHere(workspace: Workspace): Promise<Hint[]> {
  await loadOcl()
  return checkWorkspace(workspace)
}

type Answer = { id: number; hints: Hint[] } | { id: number; error: string }

/** `checkWorkspace` asked of a worker (`workers/hints.worker.ts`): each request gets its own answer. */
export function hintsThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (workspace: Workspace) => Promise<Hint[]> {
  const waiting = new Map<number, { resolve: (hints: Hint[]) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.hints)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('The worker of hints failed'))
    waiting.clear()
  })
  return (workspace) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, workspace })
    })
}

let background: ((workspace: Workspace) => Promise<Hint[]>) | undefined

/** The hints of a workspace, worked out in a worker, started at the first call; on the page where there is none. */
function checkInBackground(workspace: Workspace): Promise<Hint[]> {
  if (typeof Worker === 'undefined') return checkHere(workspace)
  background ??= hintsThrough(new Worker(new URL('../workers/hints.worker.ts', import.meta.url), { type: 'module' }))
  return background(workspace)
}

/** How long the hints wait after an edit for the next one, in ms: typing a name is many edits. */
export const HINTS_WAIT = 150

/**
 * The hints of the workspace (J87), worked out again a moment after it changes, off the main
 * thread (design.md: nothing sticks). The answer to the last change only is taken.
 */
export function useHints(workspace: () => Workspace, check = checkInBackground, wait = HINTS_WAIT): ShallowRef<readonly Hint[]> {
  const hints = shallowRef<readonly Hint[]>([])
  let asked = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  async function run() {
    const id = ++asked
    const now = toRaw(workspace())
    let found: Hint[]
    try {
      found = await check(now)
    } catch {
      // Without its worker: the rules are pure, the page works them out itself.
      found = await checkHere(now)
    }
    if (id === asked) hints.value = found
  }
  watch(workspace, () => {
    clearTimeout(timer)
    timer = setTimeout(run, wait)
  })
  void run()
  onScopeDispose(() => {
    clearTimeout(timer)
    asked++
  })
  return hints
}
