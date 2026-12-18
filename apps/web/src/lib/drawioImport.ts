import { drawioOfPng, isPngBytes } from '@drillgram/model'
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

/**
 * The text of a file opened for the draw.io import: a .drawio file's, or the diagram a .drawio.png
 * carries, read from its bytes (a PNG is told by its first bytes, not its name). A PNG without one
 * is refused in words.
 */
export async function drawioFileText(file: Blob): Promise<string> {
  if (!isPngBytes(new Uint8Array(await file.slice(0, 8).arrayBuffer()))) return file.text()
  return drawioOfPng(new Uint8Array(await file.arrayBuffer()))
}
