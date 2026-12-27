import { createServer } from 'node:http'
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http'
import { request as ask } from 'node:http'
import { connect } from 'node:net'
import type { AddressInfo, Socket } from 'node:net'

// A front door as a site puts in front of the server (J138): Envoy's OAuth2 filter with an SSO,
// or oauth2-proxy. Without its cookie, or with one of a sign-in that ran out, every request is
// sent on to the SSO's sign-in, on another site (here 127.0.0.1, which is another origin than
// localhost); that sends the browser back to the door's callback, which sets the cookie and
// leads on to where the browser was going. With it, the request goes on to the server as it is.
// The SSO signs in without a question, as one does whose own sign-in still holds.

export interface FrontDoor {
  /** The address of the site: the server behind the door. */
  readonly url: string
  /** How many times the browser was signed in at the door. */
  readonly signIns: number
  /** The door's sign-in runs out: the cookie of every browser no longer opens it. */
  end(): void
  /** Nothing the app asks of the server is answered, or it is again: an outage, which pages and sign-ins do not feel. */
  silence(silent: boolean): void
  close(): Promise<void>
}

const COOKIE = 'front-door'
const CALLBACK = '/_front-door/callback'

/** A front door to the server at `target` (its base URL). */
export async function frontDoor(target: string): Promise<FrontDoor> {
  const behind = new URL(target)
  let sitting = 1
  let signIns = 0
  let port = 0
  let silent = false
  /** The WebSockets that are open: the server does not count them among its connections. */
  const rooms = new Set<Socket>()
  const site = () => `http://localhost:${port}`
  const sso = () => `http://127.0.0.1:${port}`

  const signedIn = (incoming: IncomingMessage) =>
    (incoming.headers.cookie ?? '').split(/;\s*/).includes(`${COOKIE}=${sitting}`)
  /** Where a request without the cookie is sent: the SSO's sign-in, with the way back. */
  const toSignIn = (incoming: IncomingMessage) => `${sso()}/authorize?back=${encodeURIComponent(site() + (incoming.url ?? '/'))}`
  const headersOn = (incoming: IncomingMessage): OutgoingHttpHeaders => ({ ...incoming.headers })

  const door = createServer((incoming, outgoing) => {
    const address = new URL(incoming.url ?? '/', site())
    // The SSO, on its own site.
    if (incoming.headers.host?.startsWith('127.0.0.1')) {
      const back = address.searchParams.get('back') ?? `${site()}/`
      outgoing.writeHead(302, { Location: `${site()}${CALLBACK}?back=${encodeURIComponent(back)}` }).end()
      return
    }
    if (address.pathname === CALLBACK) {
      signIns++
      outgoing
        .writeHead(302, {
          'Set-Cookie': `${COOKIE}=${sitting}; Path=/; HttpOnly; SameSite=Lax`,
          Location: address.searchParams.get('back') ?? '/',
        })
        .end()
      return
    }
    if (silent && address.pathname.startsWith('/api/')) return void incoming.socket.destroy()
    if (!signedIn(incoming)) {
      outgoing.writeHead(302, { Location: toSignIn(incoming) }).end()
      return
    }
    const onward = ask(
      { host: behind.hostname, port: behind.port, method: incoming.method, path: incoming.url, headers: headersOn(incoming) },
      (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(outgoing)
      },
    )
    onward.on('error', () => outgoing.destroy())
    incoming.pipe(onward)
  })

  // A WebSocket (the room of a workspace, J134) passes the door as any request does.
  door.on('upgrade', (incoming, socket, head) => {
    if (!signedIn(incoming)) {
      socket.end(`HTTP/1.1 302 Found\r\nLocation: ${toSignIn(incoming)}\r\nContent-Length: 0\r\n\r\n`)
      return
    }
    rooms.add(socket as Socket)
    socket.on('close', () => rooms.delete(socket as Socket))
    const onward = connect(Number(behind.port), behind.hostname, () => {
      const lines = [`${incoming.method} ${incoming.url} HTTP/1.1`]
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) lines.push(`${incoming.rawHeaders[i]}: ${incoming.rawHeaders[i + 1]}`)
      onward.write(lines.join('\r\n') + '\r\n\r\n')
      onward.write(head)
      onward.pipe(socket).pipe(onward)
    })
    onward.on('error', () => socket.destroy())
    socket.on('error', () => onward.destroy())
  })

  await new Promise<void>((resolve) => door.listen(0, resolve))
  port = (door.address() as AddressInfo).port
  return {
    get url() {
      return site()
    },
    get signIns() {
      return signIns
    },
    end() {
      sitting++
    },
    silence(now) {
      silent = now
    },
    close: () =>
      new Promise<void>((resolve) => {
        door.closeAllConnections()
        for (const socket of rooms) socket.destroy()
        door.close(() => resolve())
      }),
  }
}
