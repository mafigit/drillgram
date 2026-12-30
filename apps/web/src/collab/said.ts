import type { LineColour, LogEntry } from '@drillgram/model'

// What browsers that work together say of who is there, and what is believed of it: the same in a room by
// account (mesh.ts) and in a session by a link (session.ts), which comes only when somebody shares.

/** A connection to one other browser: messages there and back, in order, none lost. */
export interface Link {
  send(message: unknown): void
  close(): void
  onMessage?: (message: unknown) => void
  /** The other side is gone, or the connection is. Not called after `close()`. */
  onClose?: () => void
}

/**
 * Somebody in the session. `colour`: one of the line colours, by name; each theme draws it in
 * its own tone. `role`: what they may do in the workspace, where the server says (J134).
 */
export type Person = { id: string; name: string; colour: string; role?: 'owner' | 'editor' | 'viewer' }
/** Where a pointer is: on which diagram, in the diagram's own measures. */
export type Pointer = { view: string; x: number; y: number }
/** What somebody has selected: cards of one diagram, by their ids (J134). Their own state, no change. */
export type Selection = { view: string; cards: string[] }
/** A selection names this many cards at most: more is nobody's selection. */
export const MAX_SELECTED = 1000

/** The colours people get, in the order they come: the line colours, red last (it also says "wrong"). */
export const PEOPLE_COLOURS: readonly LineColour[] = ['blue', 'pink', 'green', 'orange', 'purple', 'teal', 'yellow', 'red']

/** The host's id among the people of a session. */
export const HOST = 'host'
export const MAX_NAME = 40
const MAX_BATCH = 500

/** A name as somebody typed it, fit to be shown: no edges of blanks, not endless, never empty. */
export function tidyName(typed: unknown): string {
  const name = typeof typed === 'string' ? [...typed.trim().replace(/\s+/g, ' ')].slice(0, MAX_NAME).join('') : ''
  return name === '' ? 'Guest' : name
}

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export function selectionOf(said: unknown): Selection | undefined {
  if (!isObject(said)) return undefined
  const { view, cards } = said
  const fine =
    typeof view === 'string' &&
    view.length <= 200 &&
    Array.isArray(cards) &&
    cards.length > 0 &&
    cards.length <= MAX_SELECTED &&
    cards.every((card) => typeof card === 'string' && card.length <= 200)
  return fine ? { view, cards: [...(cards as string[])] } : undefined
}

export function pointerOf(said: unknown): Pointer | undefined {
  if (!isObject(said)) return undefined
  const { view, x, y } = said
  return typeof view === 'string' && view.length <= 200 && typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    ? { view, x, y }
    : undefined
}

/** What a guest may write, and another browser say it wrote: changes, comments, steps along the timeline and a version restored (J149). Clearing is the host's. */
export function entriesOf(said: unknown): LogEntry[] | undefined {
  if (!Array.isArray(said) || said.length === 0 || said.length > MAX_BATCH) return undefined
  const fine = said.every((entry) => isObject(entry) && typeof entry.id === 'string' && entry.id.length <= 100 && (entry.type === 'change' || entry.type === 'comment' || entry.type === 'wentTo' || entry.type === 'restored'))
  return fine ? (said as LogEntry[]) : undefined
}
