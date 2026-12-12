import {
  AGENT_CALL_TIMEOUT_MS,
  AGENT_SESSION_MS,
  AGENT_SOCKET_PATH,
  AGENT_SOCKET_PROTOCOL,
  hashCredential,
  MCP_PATH,
  toHex,
} from './agentProtocol'
import type { AgentCall, AgentReply, AgentTool } from './agentProtocol'

export interface AgentConnection {
  url: string
  token: string
  /** When sharing ends by itself (`Date.now()`'s time): an hour after the socket opened. */
  ends: number
}

/** Why sharing ended, when its hour was up: the tab's lease and both relays close with it. */
export const SHARING_EXPIRED = 'Sharing expired'

/**
 * What a card says when sharing ended without anybody stopping it, if anything: nothing when its
 * hour was up and the tab shares again by itself (`always`).
 */
export function sharingEndedNotice(reason: string, always: boolean): string | undefined {
  if (reason !== SHARING_EXPIRED) return 'Agent sharing disconnected. Start sharing again to reconnect.'
  return always ? undefined : 'Agent sharing ended after an hour. Start sharing again to let the agent back in.'
}

/**
 * Open a same-origin socket only after the user has chosen to share. The relay at the other
 * end is the Worker (the app without a server) or the server itself: both send the same calls,
 * the server's with arguments the tab checks itself.
 */
export async function connectAgent(
  run: (tool: AgentTool, signal: AbortSignal) => Promise<Record<string, unknown>>,
  onClose: (reason: string) => void,
  signal: AbortSignal,
): Promise<AgentConnection> {
  const secret = toHex(crypto.getRandomValues(new Uint8Array(32)))
  const token = await hashCredential(secret)
  signal.throwIfAborted()

  const endpoint = new URL(AGENT_SOCKET_PATH, location.href)
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(endpoint, [AGENT_SOCKET_PROTOCOL, secret])
    let opened = false
    let ended = false
    let lease: ReturnType<typeof setTimeout> | undefined
    const timeout = setTimeout(() => abort(), 10_000)

    const close = (code?: number, reason?: string) => {
      clearTimeout(timeout)
      clearTimeout(lease)
      signal.removeEventListener('abort', abort)
      socket.close(code, reason)
    }
    const abort = () => close()

    signal.addEventListener('abort', abort, { once: true })
    socket.onopen = () => {
      opened = true
      clearTimeout(timeout)
      // The hour is the tab's to keep: sharing ends at once, not when the relay answers the
      // close (it may answer late, or with other words: J7 on wrangler's runtime saw no answer).
      lease = setTimeout(() => {
        ended = true
        close(1000, SHARING_EXPIRED)
        onClose(SHARING_EXPIRED)
      }, AGENT_SESSION_MS)
      resolve({ url: new URL(MCP_PATH, location.href).href, token, ends: Date.now() + AGENT_SESSION_MS })
    }
    socket.onclose = (event) => {
      close()
      if (ended) return
      if (opened) onClose(event.reason)
      else reject(new Error('Could not start agent sharing. Check your connection and try again.'))
    }
    let pending = Promise.resolve()
    socket.onmessage = ({ data }) => {
      const callSignal = AbortSignal.any([signal, AbortSignal.timeout(AGENT_CALL_TIMEOUT_MS)])
      pending = pending.then(async () => {
        if (callSignal.aborted || socket.readyState !== WebSocket.OPEN) return
        let call: AgentCall
        try {
          call = JSON.parse(data) as AgentCall
        } catch {
          socket.close(1008, 'Invalid MCP tool call')
          return
        }
        const { id, tool } = call
        let reply: AgentReply
        try {
          // The schemas (zod) load with the first call, not with every page that could share.
          const { parseAgentTool } = await import('./agentTools')
          reply = { id, value: await run(await parseAgentTool(tool), callSignal) }
        } catch (error) {
          reply = { id, error: error instanceof Error ? error.message : 'Drillgram could not run that tool.' }
        }
        if (!callSignal.aborted && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply))
      })
    }
  })
}
