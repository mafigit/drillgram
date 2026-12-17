import type { DrawioRead } from '@drillgram/model'
import { readerThrough } from './excalidrawImport'

// Reading a draw.io diagram for the import (J182) in a worker (`workers/drawio.worker.ts`), so the
// page never stops while a large one is unpacked and read.

let background: ((text: string) => Promise<DrawioRead>) | undefined

/** Read a file of draw.io, or a model copied from it, without holding the page up. */
export function readDrawioInBackground(text: string): Promise<DrawioRead> {
  background ??= readerThrough<DrawioRead>(new Worker(new URL('../workers/drawio.worker.ts', import.meta.url), { type: 'module' }))
  return background(text)
}
