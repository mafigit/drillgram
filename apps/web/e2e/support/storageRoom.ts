import type { Page } from '@playwright/test'

// The room a browser has for what a site keeps (J62), used up for real: from then on the browser
// refuses every write of the app's database by itself, as on a full disk. What `localStorage` holds
// is counted apart and goes on. Chromium alone can be told how much room a site has.

/** Little enough to be used up at once, and far more than the app needs to open. */
const SMALL = 3_000_000

/** Before the app opens: a browser that has little room. */
export async function littleRoom(page: Page, address: string) {
  const { origin } = new URL(address)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: SMALL })
  return {
    /**
     * Nothing more fits. A smaller number alone would not do it: Chromium goes by the room it saw last
     * for half a minute. So a database beside the app's takes what is left, to the last bytes.
     */
    async useUp(): Promise<void> {
      await page.evaluate(async (most) => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const opening = indexedDB.open('filler')
          opening.onupgradeneeded = () => opening.result.createObjectStore('filler', { autoIncrement: true })
          opening.onsuccess = () => resolve(opening.result)
          opening.onerror = () => reject(opening.error)
        })
        const fits = (size: number) =>
          new Promise<boolean>((resolve, reject) => {
            const transaction = database.transaction('filler', 'readwrite')
            // Nothing a database could store in fewer bytes.
            const bytes = new Uint8Array(size)
            for (let at = 0; at < size; at += 65_536) crypto.getRandomValues(bytes.subarray(at, at + 65_536))
            transaction.objectStore('filler').add(bytes)
            transaction.oncomplete = () => resolve(true)
            transaction.onabort = () => (transaction.error?.name === 'QuotaExceededError' ? resolve(false) : reject(transaction.error))
          })
        for (let size = most / 4; size >= 1; ) if (!(await fits(Math.floor(size)))) size /= 2
        database.close()
      }, SMALL)
      await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1 })
    },
    /** There is room again, as much as the machine has. */
    async free(): Promise<void> {
      await cdp.send('Storage.overrideQuotaForOrigin', { origin })
    },
  }
}
