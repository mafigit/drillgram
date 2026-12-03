// Hints (J87) off the main thread: the rules of a notation look at the whole workspace after each
// edit, which on a large one takes longer than a frame. One request at a time, each answered.
import { checkWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
// OCL's parser and evaluator, in place for its rules (the page itself opens without them, J72).
import '@drillgram/model/ocl'

addEventListener('message', ({ data }: MessageEvent<{ id: number; workspace: Workspace }>) => {
  try {
    postMessage({ id: data.id, hints: checkWorkspace(data.workspace) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
