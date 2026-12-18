// PlantUML read off the main thread (J187): its readers try each kind of diagram in turn, which may
// take longer than a frame or two on a large file. One request at a time, each answered; where the
// text does not read, the answer names its line.
// The reader alone, not the model's index: the worker's chunk stays small.
import { readPlantUml } from '@drillgram/model/plantuml'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  try {
    postMessage({ id: data.id, read: readPlantUml(data.text) })
  } catch (error) {
    const line = (error as { line?: unknown }).line
    const said = error instanceof Error ? error.message : String(error)
    postMessage({ id: data.id, error: typeof line === 'number' ? `Line ${line}: ${said}` : said })
  }
})
