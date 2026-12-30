import type { BrowserContext, Page, TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// What the browsers of a shared session said to each other (J19), for a test that failed. Once on GitHub
// one heard nothing back, and a trace does not show a data channel. Nothing here listens on a channel
// or knows of one before the app uses it: a fault of a millisecond is to stay as it is.

/** Runs in the page before the test's clock (`page.clock`), which would hide what time it is. */
const noting = () => {
  if (typeof RTCDataChannel === 'undefined') return
  type Note = [at: number, what: string, of: string, words?: string]
  const notes: Note[] = []
  ;(window as unknown as { said: Note[] }).said = notes
  const [start, clock] = [performance.timeOrigin, performance.now.bind(performance)]
  const note = (what: string, of: string, words?: unknown) => {
    notes.push([start + clock(), what, of, typeof words === 'string' ? `${words.length} ${words.slice(0, 90)}` : undefined])
    if (notes.length > 2000) notes.splice(0, 1000)
  }
  const numbers = new WeakMap<RTCDataChannel, number>()
  let channels = 0
  const named = (channel: RTCDataChannel) => {
    if (!numbers.has(channel)) numbers.set(channel, ++channels)
    return `channel ${numbers.get(channel)} ${channel.readyState}, ${channel.bufferedAmount} waiting`
  }

  const send = RTCDataChannel.prototype.send
  RTCDataChannel.prototype.send = function (this: RTCDataChannel, words: never) {
    send.call(this, words)
    note('sent', named(this), words)
  }
  const onmessage = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'onmessage')!
  Object.defineProperty(RTCDataChannel.prototype, 'onmessage', {
    ...onmessage,
    set(this: RTCDataChannel, hears: ((event: MessageEvent) => void) | null) {
      const heard = function (this: RTCDataChannel, event: MessageEvent) {
        note('heard', named(this), event.data)
        hears!.call(this, event)
      }
      onmessage.set!.call(this, hears && heard)
      note(hears ? 'listens' : 'listens no more', named(this))
    },
  })
  // The connections themselves are only remembered, weakly, and asked once at the end.
  const connections: WeakRef<RTCPeerConnection>[] = []
  ;(window as unknown as { connected: typeof connections }).connected = connections
  const describe = RTCPeerConnection.prototype.setLocalDescription as (...of: unknown[]) => Promise<void>
  RTCPeerConnection.prototype.setLocalDescription = function (this: RTCPeerConnection, ...of: unknown[]) {
    if (!connections.some((known) => known.deref() === this)) connections.push(new WeakRef(this))
    return describe.apply(this, of)
  }
  let asked = 0
  for (const how of ['get', 'getAll'] as const) {
    const ask = IDBObjectStore.prototype[how] as (...of: unknown[]) => IDBRequest
    IDBObjectStore.prototype[how] = function (this: IDBObjectStore, ...of: unknown[]) {
      const request = ask.apply(this, of)
      const read = `read ${++asked} ${this.name}.${how}`
      note('asked', read)
      request.addEventListener('success', () => note('answered', read))
      request.addEventListener('error', () => note('refused', read, String(request.error)))
      return request
    }
  }
}

export const noteWhatIsSaid = (context: BrowserContext) => context.addInitScript(noting)

/** The last notes of a page, a line each. A page that does not answer says so, and holds nobody up. */
export const whatWasSaid = (page: Page, last = 200): Promise<string> =>
  Promise.race([
    page.evaluate(async (last) => {
      const { said = [], connected = [] } = window as unknown as { said?: [number, string, string, string?][]; connected?: WeakRef<RTCPeerConnection>[] }
      const lines = said.slice(-last).map(([at, ...rest]) => `${new Date(at).toISOString().slice(11)} ${rest.filter(Boolean).join(' | ')}`)
      // What the browser itself counted: a message that arrived and that the page never heard shows here.
      for (const [at, known] of connected.entries()) {
        const connection = known.deref()
        if (!connection) {
          lines.push(`connection ${at + 1}: gone`)
          continue
        }
        lines.push(`connection ${at + 1}: ${connection.connectionState}, sctp ${connection.sctp?.state}`)
        if (connection.connectionState === 'closed') continue
        for (const of of (await connection.getStats()).values()) {
          if (['data-channel', 'transport', 'candidate-pair'].includes(of.type)) lines.push(`  ${JSON.stringify(of)}`)
        }
      }
      return lines.join('\n')
    }, last),
    new Promise<string>((resolve) => setTimeout(resolve, 3_000, 'The page does not answer.')),
  ]).catch(String)

/** Of a test that failed, puts those of a browser's pages beside its trace, which CI keeps. */
export async function keepWhatWasSaid(context: BrowserContext, who: string, test: TestInfo): Promise<void> {
  if (test.status === test.expectedStatus) return
  const path = test.outputPath(`said-${who}.txt`)
  await writeFile(path, `${(await Promise.all(context.pages().map((page) => whatWasSaid(page)))).join('\n\n')}\n`)
  test.attachments.push({ name: `said-${who}`, path, contentType: 'text/plain' })
}
