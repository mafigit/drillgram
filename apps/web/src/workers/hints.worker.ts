// Hints (J87) off the main thread: the rules of a notation look at the whole workspace after each
// edit, which on a large one takes longer than a frame. One request at a time, each answered. OCL's
// parser and evaluator come with the first workspace that has a constraint (`checkHints`): the
// worker starts beside the first workspace that opens, which it would otherwise slow (J72).
import type { Workspace } from '@drillgram/model'
import { checkHints } from '../lib/lazyModel'

addEventListener('message', async ({ data }: MessageEvent<{ id: number; workspace: Workspace }>) => {
  try {
    postMessage({ id: data.id, hints: await checkHints(data.workspace) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
