import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_MS } from '../agentProtocol'
import { connectAgent, sharingEndedNotice } from '../agentConnection'

// The tab's end of agent sharing (J7) against a relay made up here: a socket that opens when
// told to, and closes as a relay does, with or without saying why.

class FakeRelay {
  static last: FakeRelay | undefined
  readyState = 0
  closedWith: { code?: number; reason?: string } | undefined
  onopen: (() => void) | null = null
  onclose: ((event: { reason: string }) => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  sent: string[] = []

  constructor() {
    FakeRelay.last = this
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  /** The relay ends the connection, saying `reason` (or nothing) in its close frame. */
  hangUp(reason = '') {
    if (this.readyState === 3) return
    this.readyState = 3
    this.onclose?.({ reason })
  }
  close(code?: number, reason?: string) {
    this.closedWith ??= { code, reason }
  }
  send(data: string) {
    this.sent.push(data)
  }
  static OPEN = 1
}

const relay = () => FakeRelay.last!
const noTools = async () => ({})

async function opened(onClose: (reason: string) => void) {
  const connecting = connectAgent(noTools, onClose, new AbortController().signal)
  await vi.waitFor(() => expect(FakeRelay.last).toBeDefined())
  relay().open()
  return connecting
}

describe('agent sharing in the tab', () => {
  beforeEach(() => {
    FakeRelay.last = undefined
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.stubGlobal('WebSocket', FakeRelay)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('says when sharing ends: an hour after it opened', async () => {
    const connection = await opened(() => {})
    expect(connection.ends).toBe(Date.now() + AGENT_SESSION_MS)
  })

  it('ends sharing after an hour and says it expired, without waiting for the relay to answer', async () => {
    const onClose = vi.fn()
    await opened(onClose)
    vi.advanceTimersByTime(AGENT_SESSION_MS - 1)
    expect(relay().closedWith).toBeUndefined()
    expect(onClose).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(relay().closedWith).toEqual({ code: 1000, reason: 'Sharing expired' })
    expect(onClose).toHaveBeenCalledExactlyOnceWith('Sharing expired')
    // The relay's answer, with or without its words, ends nothing more.
    relay().hangUp()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('passes on the relay’s own word when the relay ends sharing first', async () => {
    const onClose = vi.fn()
    await opened(onClose)
    vi.advanceTimersByTime(AGENT_SESSION_MS - 1000)
    relay().hangUp('Sharing expired')
    expect(onClose).toHaveBeenCalledExactlyOnceWith('Sharing expired')
  })

  it('says nothing of expiry when the relay drops the connection before the hour is up', async () => {
    const onClose = vi.fn()
    await opened(onClose)
    vi.advanceTimersByTime(1000)
    relay().hangUp()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('')
  })
})

describe('the card when sharing ends by itself', () => {
  it('says that it ended after an hour and what to do, unless sharing starts again by itself', () => {
    expect(sharingEndedNotice('Sharing expired', false)).toBe('Agent sharing ended after an hour. Start sharing again to let the agent back in.')
    expect(sharingEndedNotice('Sharing expired', true)).toBeUndefined()
  })

  it('says that the connection was lost when the relay dropped it, "always" or not', () => {
    for (const always of [false, true]) {
      expect(sharingEndedNotice('', always)).toBe('Agent sharing disconnected. Start sharing again to reconnect.')
    }
  })
})
