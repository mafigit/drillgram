import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerPeer, offerPeer } from '../peer'
import type { Peer } from '../peer'
import type { Link } from '../session'

// A connection that never opens: the browsers find no direct way to each other.
class Unreachable extends EventTarget {
  connectionState = 'new'
  localDescription = null
  onicecandidate = null
  createDataChannel = () => ({ readyState: 'connecting' })
  createOffer = async () => ({ type: 'offer' })
  setLocalDescription = () => new Promise(() => {})
  close() {}
}

describe('how long a browser waits for a direct way', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('RTCPeerConnection', Unreachable)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function givesUpAfter(ice: { urls: string }[]): Promise<number> {
    const peer = offerPeer({ ice, signal: () => {} })
    let given = 0
    peer.link.catch(() => (given = Date.now()))
    const start = Date.now()
    while (!given) await vi.advanceTimersByTimeAsync(500)
    return given - start
  }

  it('waits long with a STUN server, which may need time to answer', async () => {
    expect(await givesUpAfter([{ urls: 'stun:stun.example.org:3478' }])).toBe(8_000)
  })

  it('gives up soon without one: only browsers of one network find each other, at once', async () => {
    expect(await givesUpAfter([])).toBe(3_000)
  })
})

/** One end of a channel between two browsers, as far as `peer.ts` uses it. */
class Channel {
  readyState = 'connecting'
  bufferedAmount = 0
  bufferedAmountLowThreshold = 0
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: () => void
  onbufferedamountlow?: () => void
  other?: Channel
  /** The network under it is gone, which no browser says at once: what is sent waits in the channel. */
  held: string[] | undefined
  send(data: string) {
    if (this.readyState !== 'open') throw new DOMException('not open', 'InvalidStateError')
    if (this.held) this.held.push(data)
    else queueMicrotask(() => this.other?.onmessage?.({ data }))
  }
  open() {
    this.readyState = 'open'
    this.onopen?.()
  }
  /** The browser gave it up, or the other side closed it. */
  end() {
    if (this.readyState === 'closed') return
    this.readyState = 'closed'
    queueMicrotask(() => this.onclose?.())
  }
  close() {
    this.end()
    if (!this.held) this.other?.end()
  }
}

/** Two browsers that find each other at once; the state of the way between them is the test's to say. */
class Reachable extends EventTarget {
  static made: Reachable[] = []
  connectionState = 'new'
  localDescription: { type: string; toJSON(): object } | null = null
  remoteDescription: unknown = null
  onicecandidate = null
  ondatachannel?: (event: { channel: Channel }) => void
  channel = new Channel()
  constructor() {
    super()
    Reachable.made.push(this)
  }
  createDataChannel = () => this.channel
  createOffer = async () => ({ type: 'offer' })
  async setLocalDescription() {
    const type = this.remoteDescription ? 'answer' : 'offer'
    this.localDescription = { type, toJSON: () => ({ type }) }
  }
  async setRemoteDescription(description: { type: string }) {
    this.remoteDescription = description
    if (description.type !== 'answer') return
    const [offers, answers] = Reachable.made as [Reachable, Reachable]
    offers.channel.other = answers.channel
    answers.channel.other = offers.channel
    answers.ondatachannel?.({ channel: answers.channel })
    for (const end of [offers, answers]) {
      end.turns('connected')
      end.channel.open()
    }
  }
  turns(state: string) {
    this.connectionState = state
    this.dispatchEvent(new Event('connectionstatechange'))
  }
  close() {
    this.connectionState = 'closed'
    this.channel.close()
  }
}

/**
 * Chromium that has not made its certificate for the connection yet: told to begin without an
 * offer asked for first, it refuses at times (45 of 1,712 connections begun at once; J19). An
 * offer that is asked for waits for the certificate.
 */
class NotReadyYet extends Reachable {
  private ready = false
  override createOffer = async () => {
    await new Promise((resolve) => setTimeout(resolve))
    this.ready = true
    return { type: 'offer' }
  }
  override async setLocalDescription() {
    if (!this.remoteDescription && !this.ready) throw new DOMException('Fingerprint provided but no identity available.', 'OperationError')
    await super.setLocalDescription()
  }
}

describe('a browser that is not ready to connect at once', () => {
  beforeEach(() => {
    Reachable.made = []
    vi.stubGlobal('RTCPeerConnection', NotReadyYet)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is waited for, and the two talk directly', async () => {
    const peers: { ben?: Peer; ada?: Peer } = {}
    peers.ben = offerPeer({ ice: [], signal: (data) => queueMicrotask(() => peers.ada!.signalled(data)) })
    peers.ada = answerPeer({ ice: [], signal: (data) => peers.ben!.signalled(data) })
    const [ben, ada] = await Promise.all([peers.ben.link, peers.ada.link])
    const heard: unknown[] = []
    ada.onMessage = (message) => heard.push(message)
    ben.send('from Ben')
    await vi.waitFor(() => expect(heard).toEqual(['from Ben']))
  })

  it('is left alone when the connection is closed while its offer is being made', async () => {
    const said: unknown[] = []
    const ben = offerPeer({ ice: [], signal: (data) => said.push(data) })
    ben.close()
    await expect(ben.link).rejects.toThrow('no direct way')
    expect(Reachable.made[0]!.localDescription).toBeNull()
    expect(said).toEqual([])
  })
})

describe('a direct way that was open', () => {
  beforeEach(() => {
    Reachable.made = []
    vi.stubGlobal('RTCPeerConnection', Reachable)
  })
  afterEach(() => vi.unstubAllGlobals())

  /** Everything that is on its way has arrived. */
  const settled = () => new Promise((resolve) => setTimeout(resolve))

  /** Ben (who offers) and Ada, connected; what each heard, and how often each was told that it is over. */
  async function connected() {
    const peers: { ben?: Peer; ada?: Peer } = {}
    peers.ben = offerPeer({ ice: [], signal: (data) => queueMicrotask(() => peers.ada!.signalled(data)) })
    peers.ada = answerPeer({ ice: [], signal: (data) => peers.ben!.signalled(data) })
    const side = async (peer: Peer, browser: Reachable) => {
      const link: Link = await peer.link
      const seen = { heard: [] as unknown[], ended: 0 }
      link.onMessage = (message) => seen.heard.push(message)
      link.onClose = () => seen.ended++
      return { link, browser, seen }
    }
    const [ben, ada] = await Promise.all([side(peers.ben, Reachable.made[0]!), side(peers.ada, Reachable.made[1]!)])
    ben.link.send('from Ben')
    ada.link.send('from Ada')
    await settled()
    expect([ben.seen, ada.seen]).toEqual([{ heard: ['from Ada'], ended: 0 }, { heard: ['from Ben'], ended: 0 }])
    return { ben, ada }
  }

  it('tells both sides once that it broke, when each browser gives it up by itself', async () => {
    const { ben, ada } = await connected()
    for (const { browser } of [ben, ada]) browser.channel.held = []
    for (const { browser } of [ben, ada]) browser.turns('failed')
    await settled()
    expect([ben.seen.ended, ada.seen.ended]).toEqual([1, 1])
  })

  it('tells the other side once when one browser is gone and only its channel says so', async () => {
    const { ben, ada } = await connected()
    ben.browser.channel.close()
    await settled()
    expect([ben.seen.ended, ada.seen.ended]).toEqual([1, 1])
  })

  it('is not over while the network is away for a moment, and what was said meanwhile arrives in its order', async () => {
    const { ben, ada } = await connected()
    ben.browser.channel.held = []
    for (const { browser } of [ben, ada]) browser.turns('disconnected')
    ben.link.send('while it was away')
    await settled()
    expect(ada.seen).toEqual({ heard: ['from Ben'], ended: 0 })

    const waited = ben.browser.channel.held
    ben.browser.channel.held = undefined
    for (const data of waited) ben.browser.channel.send(data)
    for (const { browser } of [ben, ada]) browser.turns('connected')
    ben.link.send('back again')
    await settled()
    expect(ada.seen).toEqual({ heard: ['from Ben', 'while it was away', 'back again'], ended: 0 })
    expect(ben.seen.ended).toBe(0)
  })
})
