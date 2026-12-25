import type { TextRead } from '@drillgram/model'
import { readerThrough } from './excalidrawImport'
import { throughWorker } from './partArriving'

// Reading PlantUML for the import (J187) in a worker (`workers/plantuml.worker.ts`), so the page
// never stops while a large file is read, and its readers stay out of the page's bundle.

const background = throughWorker(() => new Worker(new URL('../workers/plantuml.worker.ts', import.meta.url), { type: 'module' }), (worker) => readerThrough<TextRead>(worker))

/** Read a PlantUML diagram, with what it leaves out, without holding the page up. */
export function readPlantUmlInBackground(text: string): Promise<TextRead> {
  return background()(text)
}
