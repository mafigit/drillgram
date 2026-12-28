import { expect } from 'vitest'

// The app of 0.155.1, the last before there was git, as far as it touches the browser's database: how it opens it and
// what it writes there, by its lib/browserServer.ts. Releases from 0.1.0 on do the same. A tab may run it for weeks
// beside one with the app of today, and the site may go back to it. It is not to be changed with the app.

interface Row {
  id: string
  name: string
  head: number
}
const got = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
const entriesOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity], true)

export async function olderBuild(storage: IDBFactory) {
  // Another version, and it can open nothing.
  const opening = storage.open('drillgram', 1)
  opening.onupgradeneeded = () => {
    throw new Error('There was no database.')
  }
  const database = await got(opening)
  let closed = false
  database.onversionchange = () => {
    closed = true
    database.close()
  }
  async function change(id: string, does: (row: Row, workspaces: IDBObjectStore, log: IDBObjectStore) => void): Promise<void> {
    expect(closed, 'the old tab still has its database').toBe(false)
    const transaction = database.transaction(['workspaces', 'log'], 'readwrite')
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    const workspaces = transaction.objectStore('workspaces')
    does((await got(workspaces.get(id))) as Row, workspaces, transaction.objectStore('log'))
    await done
  }
  return {
    append: (id: string, ...entries: unknown[]) =>
      change(id, (row, workspaces, log) => {
        entries.forEach((entry, i) => log.add({ workspace: id, seq: row.head + i + 1, entry }))
        workspaces.put({ ...row, head: row.head + entries.length })
      }),
    rename: (id: string, name: string) => change(id, (row, workspaces) => void workspaces.put({ ...row, name })),
    startOver: (id: string) =>
      change(id, (row, workspaces, log) => {
        log.delete(entriesOf(id))
        log.add({ workspace: id, seq: row.head + 1, entry: { type: 'cleared' } })
        workspaces.put({ ...row, head: row.head + 1 })
      }),
    remove: (id: string) =>
      change(id, (_, workspaces, log) => {
        workspaces.delete(id)
        log.delete(entriesOf(id))
      }),
  }
}
