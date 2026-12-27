import { isSysmlFileName, sysmlFileOrder } from '@drillgram/model'
import type { Diagram, SysmlViewChange, SysmlViewFiltered, Workspace } from '@drillgram/model'
import type { SysmlFile, SysmlRead } from '@drillgram/model/sysml-text'
import { throughWorker, workerFailure } from './partArriving'

// Reading SysML v2 text for the import (SysML 2/10, J141), and writing it for the export (SysML 3/10,
// J142), in a worker (`workers/sysml.worker.ts`), so the page never stops while a large file is read
// or an imported one is edited: each request gets its own answer. A text that does not read is an
// error whose message says its line and column; what cannot be written is a `DiagramFormatError`,
// as any format's.

/** What a SysML view's edit says (SysML 8/10): a filter or viewpoint that does not read, for its field; else what the filters say of its boxes. */
export interface SysmlViewEditAnswer {
  problem?: { field: 'filters' | 'viewpoints' | 'aliases'; problem: string }
  filtered?: SysmlViewFiltered
}

type Answer = { id: number; read: SysmlRead } | { id: number; text: string } | { id: number; viewEdit: SysmlViewEditAnswer } | { id: number; error: string; format?: true }

export interface SysmlWorker {
  read(text: string, context?: readonly string[]): Promise<SysmlRead>
  /** A folder's files read as one model (J150). */
  readFiles(files: readonly SysmlFile[], context?: readonly string[]): Promise<SysmlRead>
  write(diagram: Diagram): Promise<string>
  viewEdit(workspace: Workspace, view: string, change: SysmlViewChange): Promise<SysmlViewEditAnswer>
}

/** `readSysmlDiagram` and `sysmlFormat.serialize` asked of a worker. */
export function sysmlThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): SysmlWorker {
  type Answered = SysmlRead | string | SysmlViewEditAnswer
  const waiting = new Map<number, { resolve: (answer: Answered) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) {
      const error = new Error(data.error)
      if (data.format) error.name = 'DiagramFormatError'
      asker?.reject(error)
    } else asker?.resolve('read' in data ? data.read : 'viewEdit' in data ? data.viewEdit : data.text)
  })
  worker.addEventListener('error', (event) => {
    for (const asker of waiting.values()) asker.reject(workerFailure(event, 'Drillgram could not read the file. Try again.'))
    waiting.clear()
  })
  const ask = <T extends Answered>(message: object) =>
    new Promise<T>((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve: resolve as (answer: Answered) => void, reject })
      worker.postMessage({ id, ...message })
    })
  return {
    read: (text, context = []) => ask<SysmlRead>({ text, context: [...context] }),
    readFiles: (files, context = []) => ask<SysmlRead>({ files: files.map(({ name, text }) => ({ name, text })), context: [...context] }),
    write: (diagram) => ask<string>({ write: diagram }),
    // The part of the workspace the filters need, as plain data: the boxes, the view, the texts.
    viewEdit: (workspace, view, change) =>
      ask<SysmlViewEditAnswer>({
        viewEdit: JSON.parse(JSON.stringify({ workspace: { model: { objects: workspace.model.objects, connections: [] }, views: workspace.views.filter((one) => one.id === view), sysmlSources: workspace.sysmlSources ?? [] }, view, change })),
      }),
  }
}

const worker = throughWorker(() => new Worker(new URL('../workers/sysml.worker.ts', import.meta.url), { type: 'module' }), sysmlThrough)

/** Read SysML v2 text without holding the page up; with the other texts of the workspace, where its views' filters find names too (#103). */
export function readSysmlInBackground(text: string, context: readonly string[] = []): Promise<SysmlRead> {
  return worker().read(text, context)
}

/** Read the files of a folder as one SysML v2 model (J150) without holding the page up; with the other texts of the workspace, as a text alone. */
export function readSysmlFilesInBackground(files: readonly SysmlFile[], context: readonly string[] = []): Promise<SysmlRead> {
  return worker().readFiles(files, context)
}

/** The path of a file chosen: in the folder chosen, or its own name where it was picked alone. */
export const pathOf = (file: File): string => file.webkitRelativePath || file.name

/** The places of the SysML v2 files among these paths, in the order they are read in. */
function sysmlPlaces(paths: readonly string[]): number[] {
  return paths.flatMap((path, place) => (isSysmlFileName(path) ? [place] : [])).sort((a, b) => sysmlFileOrder(paths[a]!, paths[b]!))
}

/**
 * What becomes of the files picked in the dialog of SysML v2, or of a folder's (J150), by their
 * paths: the places of those `read` as one model, in that order; the one that goes into the `field`
 * as any format's file does, where one is picked alone, whatever its name; or why there is nothing
 * to read, in words. The core says the same (packages/core/src/import/menu.rs), for the native apps.
 */
export function sysmlFilesPicked(paths: readonly string[], folder: boolean): { read: number[] } | { field: number } | { refused: string } {
  if (!folder && paths.length === 1) return { field: 0 }
  const read = sysmlPlaces(paths)
  if (read.length > 0) return { read }
  return { refused: folder ? 'This folder has no .sysml file in it, nor in its folders.' : 'None of these is a .sysml file.' }
}

/**
 * The SysML v2 files among those chosen in the import dialog (J150), read, by their paths in the
 * folder chosen (a file picked alone by its own name), in the order they are read in. The others
 * (a README, a picture) are not read at all.
 */
export async function chosenSysmlFiles(chosen: Iterable<File>): Promise<SysmlFile[]> {
  const files = [...chosen]
  const places = sysmlPlaces(files.map(pathOf))
  return Promise.all(places.map(async (place) => ({ name: pathOf(files[place]!), text: await files[place]!.text() })))
}

/** Write a view as SysML v2 text (`sysmlDiagramOfView`) without holding the page up. */
export function writeSysmlInBackground(diagram: Diagram): Promise<string> {
  return worker().write(diagram)
}

/** A SysML view's edit read and its filters worked out (SysML 8/10), without holding the page up. */
export function editSysmlViewInBackground(workspace: Workspace, view: string, change: SysmlViewChange): Promise<SysmlViewEditAnswer> {
  return worker().viewEdit(workspace, view, change)
}
