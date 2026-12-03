// XMI read off the main thread (#37): a model of another tool may have thousands of elements, and
// reading it takes longer than a frame or two. One request at a time, each answered.
import { DiagramFormatError } from '@drillgram/model'
// The reader is an entry of the model of its own: the page opens without it (J72).
import { readXmiDiagram } from '@drillgram/model/xmi-read'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string; interaction: boolean }>) => {
  try {
    postMessage({ id: data.id, read: readXmiDiagram(data.text, { interaction: data.interaction }) })
  } catch (error) {
    const line = error instanceof DiagramFormatError && error.line !== undefined ? `Line ${error.line}: ` : ''
    postMessage({ id: data.id, error: `${line}${error instanceof Error ? error.message : String(error)}` })
  }
})
