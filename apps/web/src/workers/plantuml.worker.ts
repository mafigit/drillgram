// PlantUML read off the main thread (J187): its readers try each kind of diagram in turn, which may
// take longer than a frame or two on a large file. One request at a time, each answered; where the
// text does not read, the answer names its line.
// The reader alone, not the model's index: the worker's chunk stays small.
import { answerPlantUml } from '../lib/reading/plantuml'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  postMessage({ id: data.id, ...answerPlantUml(data.text) })
})
