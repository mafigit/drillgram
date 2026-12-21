import type { TextRead } from '@drillgram/model'
// The reader alone, not the model's index: the worker's chunk stays small.
import { readPlantUml } from '@drillgram/model/plantuml'
import { said } from './answer'
import type { ReadAnswer } from './answer'

/** PlantUML read (J187); where the text does not read, the answer names its line. */
export function answerPlantUml(text: string): ReadAnswer<TextRead> {
  try {
    return { read: readPlantUml(text) }
  } catch (error) {
    const line = (error as { line?: unknown }).line
    return { error: typeof line === 'number' ? `Line ${line}: ${said(error)}` : said(error) }
  }
}
