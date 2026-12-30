import { driftView } from '@drillgram/model'
import type { DriftEntry, Workspace, WorkspaceEvent, composeDrift } from '@drillgram/model'

// "Compare with Docker Compose" on a box (J100): what its panel says of a file and the containers of the
// box, and what its buttons do. The core says the same (`session_editor`,
// packages/core/src/session/compose_panel.rs), for the native apps.

/** A line of a list: a service of the file, or a container of the box. */
export interface ComposeEntry {
  /** What keeps the lines apart: the service's name, or the container's id. */
  key: string
  says: string
  /** An image or a folder, as the file or the model writes it. */
  technology?: string
  about?: string
  /** The view a press on it opens, with that card selected; none for a service that is no container yet. */
  shows?: { view: string; card: string }
  /** Its button: one change that makes the model say what the file says. None while the workspace is locked. */
  fix?: { key: 'add' | 'update'; says: string; about: string; event: WorkspaceEvent }
}

export interface ComposeCompared {
  title: string
  /** What is wrong with the file, at its line. */
  problem?: string
  /** What is said where nothing differs. */
  none?: string
  /** Those that have something to say, in their order. */
  lists: { title: string; entries: ComposeEntry[] }[]
}

const LISTS = [
  ['missing', 'Not in the model'],
  ['differing', 'Different'],
  ['extra', 'Not in the file'],
] as const

function entryOf(entry: DriftEntry, view: string, locked: boolean): ComposeEntry {
  if (entry.kind === 'missing') {
    const { service, technology, description } = entry
    const event: WorkspaceEvent = { type: 'objectAdded', view, kind: 'container', name: service, details: { ...(technology && { technology }), ...(description && { description }) } }
    return { key: service, says: service, ...(technology && { technology }), ...(!locked && { fix: { key: 'add', says: 'Add', about: `Add ${service}`, event } }) }
  }
  const { box, name } = entry
  const shows = { view, card: box }
  if (entry.kind === 'extra') return { key: box, says: name, technology: entry.technology, shows }
  const event: WorkspaceEvent = { type: 'objectEdited', object: box, name, details: { technology: entry.file ?? '' } }
  const about = `${entry.model ?? 'nothing'} in the model, ${entry.file ?? 'nothing'} in the file`
  return { key: box, says: name, about, shows, ...(!locked && { fix: { key: 'update', says: 'Update', about: `Update ${name}`, event } }) }
}

/**
 * The panel of a box: with a `text` what differs between it and the box, by `read` (`composeDrift`, which comes
 * when it is needed), else its title alone. None for a box that is gone: the panel goes too.
 */
export function composeCompared(ws: Workspace, boxId: string, { text, read, locked }: { text?: string; read?: typeof composeDrift; locked: boolean }): ComposeCompared | null {
  const box = ws.model.objects.find((object) => object.id === boxId)
  if (!box) return null
  const title = `Compare with Docker Compose: ${box.name}`
  if (text === undefined || !read) return { title, lists: [] }
  let found: DriftEntry[]
  try {
    found = read(ws, boxId, text)
  } catch (error) {
    const line = (error as { line?: number }).line
    return { title, problem: `${line !== undefined ? `Line ${line}: ` : ''}${error instanceof Error ? error.message : String(error)}`, lists: [] }
  }
  const view = driftView(ws, boxId)
  const lists = LISTS.map(([kind, says]) => ({ title: says, entries: found.filter((entry) => entry.kind === kind).map((entry) => entryOf(entry, view, locked)) }))
  return { title, ...(found.length === 0 && { none: 'The file and the model agree.' }), lists: lists.filter((list) => list.entries.length > 0) }
}
