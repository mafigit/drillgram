import type { Workspace } from './workspace'

/**
 * The fields whose value is a record: an object whose keys are ids, in the order they were set.
 * Code walks a record in its order (the cards of a view are drawn in it), so it is part of it.
 */
const RECORDS: ReadonlySet<string> = new Set(['positions', 'sizes', 'attached', 'meanings', 'interactions', 'icons'])

/** A value with the keys of its objects sorted, but those of a record. */
function sorted(value: unknown, record: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => sorted(item, false))
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
  if (!record) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([k, v]) => [k, sorted(v, !record && RECORDS.has(k))]))
}

/**
 * Whether two workspaces are the same: alike as JSON, whatever the order of the keys of their
 * objects, but in the order of each record. Steps that make the same workspace may write its keys
 * in another order; the core in Rust keeps no such order (#111).
 */
export function sameWorkspace(a: Workspace, b: Workspace): boolean {
  return same(a, b)
}

/** Whether two models are the same, as `sameWorkspace` tells it of workspaces. */
export function sameModel(a: Workspace['model'], b: Workspace['model']): boolean {
  return same(a, b)
}

/** Whether two parts of a workspace are the same, as `sameWorkspace` tells it of the whole. Mostly they are, in one order: nothing is sorted then. */
export function samePart(a: object, b: object): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b) || same(a, b)
}

const same = (a: object, b: object): boolean => a === b || JSON.stringify(sorted(a, false)) === JSON.stringify(sorted(b, false))
