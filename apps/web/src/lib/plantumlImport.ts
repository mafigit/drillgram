import type { TextRead } from '@drillgram/model'
import { readerThrough } from './excalidrawImport'

// Reading PlantUML for the import (J187) in a worker (`workers/plantuml.worker.ts`), so the page
// never stops while a large file is read, and its readers stay out of the page's bundle.

let background: ((text: string) => Promise<TextRead>) | undefined

/** Read a PlantUML diagram, with what it leaves out, without holding the page up. */
export function readPlantUmlInBackground(text: string): Promise<TextRead> {
  background ??= readerThrough<TextRead>(new Worker(new URL('../workers/plantuml.worker.ts', import.meta.url), { type: 'module' }))
  return background(text)
}
