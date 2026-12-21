// An Excalidraw drawing read off the main thread (J180): a drawing may hold thousands of
// elements, and finding which shape lies in which takes longer than a frame or two. One request
// at a time, each answered.
// The reader alone, not the model's index: the worker's chunk stays small.
import { answerExcalidraw } from '../lib/reading/excalidraw'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  postMessage({ id: data.id, ...answerExcalidraw(data.text) })
})
