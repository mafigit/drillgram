import type { Answer } from './browserServer'
import { storageServer } from './folder'

// The server's API (apps/server), under /api of the address the app itself comes from.

/**
 * The app was built to run without a server (`build:browser`): the browser keeps the
 * workspaces itself and answers in the server's place (lib/browserServer.ts).
 */
export const browserOnly = import.meta.env.VITE_BROWSER_ONLY === '1'

/**
 * An agent's MCP client can be paired with the open workspace (J7): through a relay at the
 * app's own address, which is the server (apps/server) or, without one, the Cloudflare Worker
 * (`build:cloudflare`). A static host has none (`build:browser`).
 */
export const agentRelay = !browserOnly || import.meta.env.VITE_AGENT_RELAY === '1'

/** The server refused a request: its status and what it says about it. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** What else the answer carried. */
    readonly data: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

/**
 * A proxy in front of the server that signs people in (Envoy with SSO, oauth2-proxy; J138) sent
 * the request on to its sign-in, on another site: that sign-in ran out. A script may not follow
 * it there; a page load does, and comes back signed in.
 */
export class SignInEnded extends Error {
  /** Said so to the change log, which knows nothing of this module (lib/workspaceLog.ts). */
  readonly signInEnded = true

  constructor() {
    super(SIGN_IN_ENDED.title)
  }
}

/** What a page says when the sign-in in front of the server ran out (J138). `waiting`: while one change waits to be written, or several. */
export const SIGN_IN_ENDED = {
  title: 'Your sign-in has run out',
  text: 'This site signs you in before Drillgram, and that sign-in has ended. Sign in again, then go on where you were.',
  waiting: (several: boolean) => `Your sign-in has run out. Sign in again: your ${several ? 'changes are' : 'change is'} kept in this browser until then.`,
}

/** What to tell somebody when a request failed: the server's words, or that it did not answer. */
export function failureText(failure: unknown): string {
  if (failure instanceof SignInEnded) return `${SIGN_IN_ENDED.title}. Load the page again to sign in.`
  return failure instanceof ApiError ? failure.message : `${NO_ANSWER.title}. Try again in a moment.`
}

/** What a page says when nothing answers: the server, or without one the browser's own storage. `waiting`: as above. */
export const NO_ANSWER = browserOnly
  ? {
      title: 'This browser does not open its storage',
      text: 'Your diagrams are kept in this browser. It may refuse to keep data in a private window, or when its disk is full.',
      waiting: (several: boolean) => `This browser could not write your last ${several ? 'changes to its storage. They are' : 'change to its storage. It is'} tried again.`,
    }
  : {
      title: 'The server does not answer',
      text: 'Your diagrams are kept on the server. Check the connection, then try again.',
      waiting: (several: boolean) => `The server does not answer. Your ${several ? 'changes are' : 'change is'} kept in this browser and written as soon as it answers again.`,
    }

/**
 * The page is being left (from `pagehide` until a `pageshow` of a page the browser kept): a read
 * then has nobody to answer. WebKit refuses a request that starts now and reports it as an error
 * of the page, however the app takes the failure (J133 on CI: the workspace menu read the list as
 * the "opened" mark came back, the moment the page was left). A write still goes out.
 */
let leaving = false
addEventListener('pagehide', () => (leaving = true))
addEventListener('pageshow', () => (leaving = false))

/** A read asked for while the page is being left: never sent. */
export class PageLeft extends Error {
  constructor() {
    super('The page is being left: nothing is read any more.')
  }
}

/**
 * An answer that did not arrive whole: the page was left or the line broke with it on its way. The
 * server says JSON, or nothing with 204. WebKit gives an empty text then, and no error (J61 on CI:
 * the "opened" mark's answer came back as the page was left).
 */
export class AnswerCut extends Error {
  constructor() {
    super('The answer of the server was cut short.')
  }
}

/** A browser lets a request outlive its page only when it carries less than 64 KiB. */
const OUTLIVES_PAGE = 60_000

/** Asks the server. A request that never arrives throws, and an answer that does not: an error without a status. */
async function askServer(method: string, path: string, sent?: string): Promise<Answer> {
  if (leaving && method === 'GET') throw new PageLeft()
  const answer = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: sent === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: sent,
    // What is sent still arrives when the page is reloaded or closed a moment later: a change
    // is not cut off on its way. Reading can stop with the page.
    keepalive: sent !== undefined && sent.length < OUTLIVES_PAGE,
    // The server itself never sends a request of the app elsewhere: a proxy in front does, to
    // its sign-in (J138). Followed, it ends in another site's page, which the browser does not
    // give a script: no answer at all, as if the server were down.
    redirect: 'manual',
  })
  if (answer.type === 'opaqueredirect') throw new SignInEnded()
  const text = await answer.text()
  let data: unknown
  try {
    data = text === '' ? undefined : JSON.parse(text)
  } catch {
    data = undefined
  }
  if (answer.ok && answer.status !== 204 && data === undefined) throw new AnswerCut()
  return { status: answer.status, data }
}

/**
 * Asks the browser in the server's place, with what would have gone over the wire: its own
 * database, or the folder it keeps the workspaces in (lib/folder.ts).
 */
const askBrowser = async (method: string, path: string, sent?: string) => (await storageServer())(method, path, sent === undefined ? undefined : JSON.parse(sent))

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const sent = body === undefined ? undefined : JSON.stringify(body)
  const { status, data } = await (browserOnly ? askBrowser : askServer)(method, path, sent)
  if (status >= 400) {
    const said = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}
    throw new ApiError(status, typeof said.error === 'string' ? said.error : `The server answered with ${status}.`, said)
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  post: <T>(path: string, body?: unknown) => call<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => call<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => call<T>('PUT', path, body),
  delete: <T>(path: string, body?: unknown) => call<T>('DELETE', path, body),
}

export interface User {
  id: string
  email: string
  name: string
  role: 'admin' | 'user'
  disabled: boolean
}

export interface WorkspaceInfo {
  id: string
  name: string
  /** What the signed-in user may do in it. */
  role: 'owner' | 'editor' | 'viewer'
  /** When it was made. */
  createdAt: string
  /** When the signed-in user opened it last; null while they never did (Home, J132). */
  openedAt: string | null
  /** The number of the newest entry of its log: 0 while nothing was ever done in it (J164). */
  head?: number
  /** A favourite of the signed-in user's (Home, J132). */
  starred: boolean
  /** Who owns it, by name: the server says so; without one there is nobody else (Home, J132). */
  owner?: string
  /** The space it is in, null for none: the server's alone (J133); without one there are no spaces. */
  space?: SpaceRef | null
}

/** A space as a workspace names it (J133). */
export interface SpaceRef {
  id: string
  name: string
}

/** A space of the signed-in user's (J133): a team's workspaces under one name, with members of its own. */
export interface SpaceInfo extends SpaceRef {
  /** What the signed-in user may do in it. */
  role: 'owner' | 'editor' | 'viewer'
  createdAt: string
}

/** The ways to sign in that are on, on this server. */
export interface SignInWays {
  password: boolean
  oidc: { name: string } | null
}
