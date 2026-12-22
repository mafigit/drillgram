// What came from the core as text says the same as before in most of its parts, but as new objects.
// The web app sees by the object whether a part changed (`===`, and all that Vue watches and
// computes): here each part that says what it said is given back as the object it was.

/** What an item of a list is called in it: a box, a view or a tag by its id, a decision by its number, a set of icons by its prefix. */
const calledOf = (item: unknown): unknown => {
  if (typeof item !== 'object' || item === null) return undefined
  const { id, number, prefix } = item as { id?: unknown; number?: unknown; prefix?: unknown }
  return id ?? number ?? prefix
}

/**
 * `now` with each part that is as in `was` the object it is there; `was` itself when all is.
 * `now` is the caller's alone, as it was just read: its parts are put in place. The order of a
 * record's keys is part of what it says.
 */
export function reused<T>(was: unknown, now: T): T {
  if (was === now || typeof was !== 'object' || was === null || typeof now !== 'object' || now === null) return now
  if (Array.isArray(now)) return Array.isArray(was) ? (reusedList(was, now) as T) : now
  if (Array.isArray(was)) return now
  const [before, after] = [was as Record<string, unknown>, now as Record<string, unknown>]
  const [had, keys] = [Object.keys(before), Object.keys(after)]
  let same = had.length === keys.length
  for (const [at, key] of keys.entries()) {
    if (had[at] !== key) same = false
    // A box may be called as what every object has (`toString`).
    if (!Object.hasOwn(before, key)) continue
    const part = reused(before[key], after[key])
    if (part !== after[key]) after[key] = part
    if (part !== before[key]) same = false
  }
  return same ? (was as T) : now
}

function reusedList(was: unknown[], now: unknown[]): unknown[] {
  let same = was.length === now.length
  let byName: Map<unknown, unknown> | undefined
  for (const [at, item] of now.entries()) {
    const name = calledOf(item)
    let before = was[at]
    if (name !== undefined && calledOf(before) !== name) {
      byName ??= new Map(was.map((one) => [calledOf(one), one]))
      before = byName.get(name)
    }
    now[at] = reused(before, item)
    if (now[at] !== was[at]) same = false
  }
  return same ? was : now
}
