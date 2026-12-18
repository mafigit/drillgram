// What two implementations of the core must agree on: a workspace as JSON, the keys of each
// object in one order (the order of the fields of a type is no part of a workspace), and the
// order of the keys of each record kept (code walks a record in its order, so it is part of it).

/** The fields whose value is a record: an object whose keys are ids, in the order they were set. */
const RECORDS: ReadonlySet<string> = new Set(['positions', 'sizes', 'attached', 'meanings', 'interactions', 'icons'])

/** A value with the keys of its objects sorted, but those of a record. */
function sorted(value: unknown, record: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => sorted(item, false))
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
  if (!record) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([k, v]) => [k, sorted(v, !record && RECORDS.has(k))]))
}

/** The canonical text of a workspace, or of any value of one. */
export function canonical(value: unknown): string {
  return JSON.stringify(sorted(value, false))
}

/** Where two values first differ, as a path and both sides, for a failure's message; none when they are alike. */
export function firstDifference(a: unknown, b: unknown, path = '$'): string | undefined {
  if (canonical(a) === canonical(b)) return undefined
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    return `${path}: ${JSON.stringify(a)?.slice(0, 300)} ≠ ${JSON.stringify(b)?.slice(0, 300)}`
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}: ${a.length} items ≠ ${b.length}`
    for (let i = 0; i < a.length; i++) {
      const found = firstDifference(a[i], b[i], `${path}[${i}]`)
      if (found) return found
    }
    return undefined
  }
  const [ra, rb] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = [...new Set([...Object.keys(ra), ...Object.keys(rb)])].filter((k) => ra[k] !== undefined || rb[k] !== undefined)
  for (const k of keys) {
    const found = firstDifference(ra[k], rb[k], `${path}.${k}`)
    if (found) return found
  }
  return `${path}: the order of its keys differs: ${Object.keys(ra).join(',')} ≠ ${Object.keys(rb).join(',')}`
}
