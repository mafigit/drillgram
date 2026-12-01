// The model's graph (J98) laid out off the main thread: the force simulation compares every two
// nodes at every step, which on a large model takes longer than a frame. One request at a time,
// each answered.
import { forceLayout } from '@drillgram/model'
import type { ForceInput } from '@drillgram/model'

addEventListener('message', ({ data }: MessageEvent<{ id: number; input: ForceInput }>) => {
  try {
    postMessage({ id: data.id, places: forceLayout(data.input) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
