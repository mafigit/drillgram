// A draw.io diagram read off the main thread (J182): unpacking a page and reading its XML may take
// longer than a frame or two. One request at a time, each answered.
// The reader alone, not the model's index: the worker's chunk stays small.
import { readDrawio } from '@drillgram/model/drawio'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  try {
    postMessage({ id: data.id, read: readDrawio(data.text) })
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
