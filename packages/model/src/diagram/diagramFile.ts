import { DiagramFormatError } from './model'
import { parseWorkspace, ROOT_VIEW_ID } from './workspace'
import type { Workspace } from './workspace'

// The diagrams of a workspace as they are now, for the viewer (J80): no change log, no
// comments. Read-only on a page of one's own, on any static host.

/** What a file says of itself, so that no other JSON file is taken for one. */
export const DIAGRAM_FILE = 'drillgram-diagram'
/** The version of the file this app writes. A file of a later one is refused, not guessed at. */
export const DIAGRAM_FILE_VERSION = 1
const MAX_NAME = 200

/** A file that is no diagram for the viewer, in words fit to be shown. */
export class DiagramFileError extends Error {}

/** What the viewer shows: the workspace's name, the view it opens on, and the diagrams. */
export interface DiagramFile {
  name: string
  view: string
  workspace: Workspace
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file of the diagrams. `at`: when it is written. */
export function writeDiagramFile({ name, view, workspace }: DiagramFile, at: string): string {
  return `${JSON.stringify({ format: DIAGRAM_FILE, version: DIAGRAM_FILE_VERSION, name, view, exported: at, workspace })}\n`
}

/** What a file holds. Throws `DiagramFileError` for a file that is no diagram for the viewer. */
export function readDiagramFile(text: string): DiagramFile {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new DiagramFileError('This file is not a diagram of Drillgram: it cannot be read.')
  }
  if (!isObject(file) || file.format !== DIAGRAM_FILE) throw new DiagramFileError('This file is not a diagram of Drillgram for the viewer.')
  if (typeof file.version !== 'number' || file.version > DIAGRAM_FILE_VERSION) {
    throw new DiagramFileError('This diagram was saved by a newer version of Drillgram than this viewer.')
  }
  let workspace: Workspace
  try {
    workspace = parseWorkspace(JSON.stringify(file.workspace))
  } catch (failure) {
    if (failure instanceof DiagramFormatError) throw new DiagramFileError(`This file holds no diagrams Drillgram can show: ${failure.message}.`)
    throw failure
  }
  const typed = typeof file.name === 'string' ? [...file.name.trim()].slice(0, MAX_NAME).join('') : ''
  const view = typeof file.view === 'string' && workspace.views.some((known) => known.id === file.view) ? file.view : ROOT_VIEW_ID
  return { name: typed === '' ? 'Diagrams' : typed, view, workspace }
}
