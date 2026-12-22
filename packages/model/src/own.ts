// A record asked with a word from outside (a name, an id, a keyword of a text) has to answer for
// what was put in it alone. A plain object also has what every object has: `constructor` finds a
// function, and `__proto__` is no key of it.

/** What a record has of its own by a key. */
export const ownOf = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined)

/** A record that has what is put in it, by any key, and nothing else: a table of words, a record made by ids. */
export const tableOf = <T extends object>(entries: T): T => Object.assign(Object.create(null) as T, entries)
