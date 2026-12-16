// An Excalidraw drawing read off the main thread (J180): a drawing may hold thousands of
// elements, and finding which shape lies in which takes longer than a frame or two. One request
// at a time, each answered.
// The reader alone, not the model's index: the worker's chunk stays small.
import { readExcalidraw } from '@drillgram/model/excalidraw'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  try {
    postMessage({ id: data.id, read: readExcalidraw(data.text) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
