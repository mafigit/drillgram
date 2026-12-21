// A draw.io diagram read off the main thread (J182): unpacking a page and reading its XML may take
// longer than a frame or two. One request at a time, each answered.
// The reader alone, not the model's index: the worker's chunk stays small.
import { answerDrawio } from '../lib/reading/drawio'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  postMessage({ id: data.id, ...answerDrawio(data.text) })
})
