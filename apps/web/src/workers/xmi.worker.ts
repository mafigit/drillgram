// XMI read off the main thread (#37): a model of another tool may have thousands of elements, and
// reading it takes longer than a frame or two. One request at a time, each answered.
// The reader is an entry of the model of its own: the page opens without it (J72).
import { answerXmi } from '../lib/reading/xmi'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string; interaction: boolean }>) => {
  postMessage({ id: data.id, ...answerXmi(data.text, data.interaction) })
})
