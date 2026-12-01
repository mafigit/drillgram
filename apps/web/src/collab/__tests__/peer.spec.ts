import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { offerPeer } from '../peer'

// A connection that never opens: the browsers find no direct way to each other.
class Unreachable extends EventTarget {
  connectionState = 'new'
  localDescription = null
  onicecandidate = null
  createDataChannel = () => ({ readyState: 'connecting' })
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
