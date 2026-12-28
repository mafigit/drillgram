import type { Place, Repository } from './address'
import { FieldError, GitFailure } from './failure'

// One file of one branch on GitHub or GitLab, through their REST APIs, straight from the browser. Which call
// is taken for what, and the pages that say how each answers: docs/agents/git.md.
//
// Nothing is ever written over what somebody else wrote: a write names what it follows, the host refuses it
// where that moved on, and then the file is looked at again to tell that from any other refusal.

/** The most bytes a workspace's file may have, as on the server (internal/gitsync). */
export const LARGEST_FILE = 32 * 2 ** 20
/** The most an answer may have: that file in base64, and what is around it. */
const LARGEST_ANSWER = Math.ceil((LARGEST_FILE * 4) / 3) * 1.05 + 100_000
/** Whose the commits are. The address is nobody's: a repository may be public. */
const DRILLGRAM = { name: 'Drillgram', email: 'drillgram@noreply.invalid' }
/** What GitHub calls the API this was written for. */
const GITHUB_VERSION = '2026-03-10'
/** Seconds to leave a host alone that does not say for how long, and the most it is believed: a clock may be wrong. */
const WAIT = 60
const LONGEST_WAIT = 86_400

export interface Access {
  token: string
  fetch: (input: string, init?: RequestInit) => Promise<Response>
  /** Ends whatever is under way. */
  signal: AbortSignal
  now: () => number
}

/** What was there: the commit, and what the host gave to ask by whether it still is. */
export interface Tip {
  /** None: the repository is empty. */
  commit?: string
  etag?: string
}

export interface Change {
  text: string
  message: string
  /** The version of the file this one follows, as `read` gave it; none where there was no file. */
  follows?: string
}

/** A file on a host. Every method throws a `GitFailure`; `check` a `FieldError`. */
export interface Host {
  /** Where the branch is; `known`: where it was. */
  tip(known?: Tip): Promise<Tip>
  /** The file as it was at a commit, and its version, for a write that follows it; neither where it was not there. */
  read(commit: string): Promise<{ text?: string; version?: string }>
  /** One commit with the file in it. `movedOn`: somebody else wrote it since. */
  write(change: Change): Promise<{ commit: string; version: string } | 'movedOn'>
  /** Whether the repository and the branch are there and the token may write; nothing of the workspace is sent. */
  check(): Promise<void>
}

interface Said {
  status: number
  headers: Headers
  text: string
}

type Data = Record<string, unknown>

const encoded = (path: string) => path.split('/').map(encodeURIComponent).join('/')

const isData = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The object an answer holds; nothing where it holds none. */
function dataIn(text: string): Data | undefined {
  try {
    const data = JSON.parse(text) as unknown
    return isData(data) ? data : undefined
  } catch {
    return undefined
  }
}

/** A text of an answer that has to be there. */
function textOf(data: unknown, field: string): string {
  const text = isData(data) ? data[field] : undefined
  if (typeof text !== 'string' || text === '') throw new GitFailure('git')
  return text
}

function data({ text }: Said): Data {
  const data = dataIn(text)
  if (!data) throw new GitFailure('git')
  return data
}

/** What a host says of a refusal: GitHub's `message`, GitLab's, or that of its OAuth. */
function wordsOf({ text }: Said): string {
  const { message, error_description, error } = dataIn(text) ?? {}
  const said = message ?? error_description ?? error
  return typeof said === 'string' ? said : said === undefined ? '' : JSON.stringify(said)
}

/** In pieces: a text of millions of letters is no list of arguments. Each a multiple of three, so that they join. */
function toBase64(bytes: Uint8Array): string {
  const pieces: string[] = []
  for (let at = 0; at < bytes.length; at += 24_576) pieces.push(btoa(String.fromCharCode(...bytes.subarray(at, at + 24_576))))
  return pieces.join('')
}

function fromBase64(text: string): Uint8Array {
  let binary: string
  try {
    binary = atob(text)
  } catch {
    throw new GitFailure('git')
  }
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return bytes
}

function decoded(bytes: Uint8Array): string {
  if (bytes.length > LARGEST_FILE) throw new GitFailure('tooLarge')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new GitFailure('unreadable', 'The file is not in UTF-8.')
  }
}

/** A file's text as bytes, unless it is too large to be sent. */
function sized(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > LARGEST_FILE) throw new GitFailure('tooLarge')
  return bytes
}

/** The whole answer, and no more than a file may have. */
async function wholeOf(answer: Response): Promise<Uint8Array> {
  if (!answer.body) return new Uint8Array(await answer.arrayBuffer())
  const pieces: Uint8Array[] = []
  let length = 0
  const reader = answer.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > LARGEST_ANSWER) {
      void reader.cancel().catch(() => {})
      throw new GitFailure('tooLarge')
    }
    pieces.push(value)
  }
  const whole = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

/** What both hosts have alike: how one is asked, and what comes of the answers that mean the same on each. */
abstract class Rest implements Host {
  constructor(
    protected readonly place: Place,
    private readonly access: Access,
  ) {}

  protected abstract readonly base: string
  protected abstract headers(token: string): Record<string, string>

  abstract tip(known?: Tip): Promise<Tip>
  abstract read(commit: string): Promise<{ text?: string; version?: string }>
  abstract check(): Promise<void>
  protected abstract send(change: Change, bytes: Uint8Array): Promise<Said>
  protected abstract written(said: Said): { commit: string; version: string }

  /** The host's answer as bytes. A redirect is not followed: the token is for this host. */
  protected async asked(method: string, path: string, { body, headers }: { body?: Data; headers?: Record<string, string> } = {}): Promise<Said & { bytes: Uint8Array }> {
    const { token, signal, fetch, now } = this.access
    const writes = method !== 'GET'
    let answer: Response
    let bytes: Uint8Array
    try {
      answer = await fetch(`${this.base}${path}`, {
        method,
        headers: { ...this.headers(token), ...(body && { 'Content-Type': 'application/json' }), ...headers },
        ...(body && { body: JSON.stringify(body) }),
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal,
      })
      bytes = await wholeOf(answer)
    } catch (failure) {
      if (failure instanceof GitFailure) throw failure
      // It may have arrived all the same.
      throw new GitFailure(signal.aborted ? 'tooLong' : writes ? 'unsure' : 'noAnswer')
    }
    const { status } = answer
    if (answer.type === 'opaqueredirect' || (status >= 300 && status < 400 && status !== 304)) throw new GitFailure('moved')
    const said = { status, headers: answer.headers, bytes, text: status < 400 && bytes.length > 0 ? '' : new TextDecoder().decode(bytes) }
    if (status < 400) return said
    const words = wordsOf(said).replaceAll(token, '…')
    const wait = waitOf(said, words, now())
    if (wait !== undefined) throw new GitFailure('later', words, { wait })
    if (status === 401) throw new GitFailure('notLetIn', words, { stops: true })
    if (status === 413) throw new GitFailure('tooLarge')
    if (status === 403) throw new GitFailure(writes ? 'mayNotWrite' : 'mayNotRead', words, { stops: true })
    if (status >= 500) throw new GitFailure(writes ? 'unsure' : 'noAnswer', words)
    return { ...said, text: JSON.stringify({ message: words }) }
  }

  /** The same, for an answer that is JSON. */
  protected async ask(...asked: Parameters<Rest['asked']>): Promise<Said> {
    const said = await this.asked(...asked)
    return said.text === '' ? { ...said, text: new TextDecoder().decode(said.bytes) } : said
  }

  async write(change: Change): Promise<{ commit: string; version: string } | 'movedOn'> {
    const said = await this.send(change, sized(change.text))
    if (said.status < 400) {
      try {
        return this.written(said)
      } catch {
        // It is there, and nobody knows as what.
        throw new GitFailure('unsure')
      }
    }
    // Refused, for whichever reason: the hosts say it in words alone. Where the file is not what the write
    // followed, somebody was faster. What is wrong with the branch or the repository is said by looking.
    const { commit } = await this.tip()
    const { version } = commit === undefined ? {} : await this.read(commit)
    if (version !== change.follows) return 'movedOn'
    if (said.status === 404) throw new GitFailure('mayNotWrite', wordsOf(said), { stops: true })
    throw new GitFailure('refused', wordsOf(said))
  }

  /** What is wrong as the place is given, at the field where it can be mended. */
  protected async checked(work: () => Promise<void>): Promise<void> {
    try {
      await work()
    } catch (failure) {
      if (!(failure instanceof GitFailure)) throw failure
      const { host } = this.place.repository
      const at = (field: FieldError['field'], message: string) => new FieldError(field, message)
      switch (failure.code) {
        case 'notLetIn':
          throw at('token', `${host} does not take this token.`)
        case 'mayNotRead':
        case 'mayNotWrite':
          throw at('token', this.mayNot)
        case 'noBranch':
          throw at('branch', 'The repository has no such branch.')
        case 'noRepository':
          throw at('repository', `${host} has no such repository, or the token may not see it.`)
        case 'moved':
          throw at('repository', 'The repository has moved. Give the address it has now.')
        case 'noAnswer':
        case 'unsure':
        case 'git':
          throw at('repository', this.place.repository.kind === 'github' ? `${host} did not answer.` : `${host} did not answer as a GitLab does.`)
        default:
          throw failure
      }
    }
  }

  protected abstract readonly mayNot: string
}

/** Seconds the host wants to be left alone, where that is what its refusal says. */
function waitOf({ status, headers }: Said, words: string, now: number): number | undefined {
  const [after, left, reset] = ['Retry-After', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'].map((name) => headers.get(name))
  const within = (seconds: number) => (Number.isFinite(seconds) ? Math.min(LONGEST_WAIT, Math.max(1, Math.ceil(seconds))) : WAIT)
  const limited = status === 429 || (status === 403 && (after !== null || left === '0' || /rate limit/i.test(words)))
  if (!limited && !(status === 503 && after !== null)) return undefined
  if (after) return within(Number(after))
  return left === '0' && reset ? within(Number(reset) - now / 1000) : WAIT
}

class GitHub extends Rest {
  protected readonly base = `https://api.github.com/repos/${encoded(this.place.repository.path)}`
  protected readonly mayNot = 'This token may not write to the repository: it needs the permission "Contents", read and write.'

  protected headers(token: string) {
    return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': GITHUB_VERSION }
  }

  async tip(known?: Tip): Promise<Tip> {
    const said = await this.ask('GET', `/git/ref/heads/${encoded(this.place.branch)}`, known?.etag ? { headers: { 'If-None-Match': known.etag } } : {})
    if (said.status === 304 && known) return known
    // "Git Repository is empty."
    if (said.status === 409) return {}
    if (said.status === 404) throw new GitFailure((await this.ask('GET', '')).status === 200 ? 'noBranch' : 'noRepository')
    if (said.status !== 200) throw new GitFailure('git', wordsOf(said))
    const etag = said.headers.get('ETag')
    return { commit: textOf(data(said).object, 'sha'), ...(etag && { etag }) }
  }

  private get contents(): string {
    return `/contents/${encoded(this.place.file)}`
  }

  async read(commit: string): Promise<{ text?: string; version?: string }> {
    const said = await this.ask('GET', `${this.contents}?ref=${encodeURIComponent(commit)}`, { headers: { Accept: 'application/vnd.github.object+json' } })
    if (said.status === 404) return {}
    if (said.status !== 200) throw new GitFailure('git', wordsOf(said))
    const file = data(said)
    if (textOf(file, 'type') !== 'file') throw new GitFailure('notAFile')
    if (typeof file.size === 'number' && file.size > LARGEST_FILE) throw new GitFailure('tooLarge')
    const version = textOf(file, 'sha')
    if (file.encoding === 'base64' && typeof file.content === 'string') return { text: decoded(fromBase64(file.content)), version }
    // Above 1 MB it comes by itself.
    const blob = await this.asked('GET', `/git/blobs/${encodeURIComponent(version)}`, { headers: { Accept: 'application/vnd.github.raw+json' } })
    if (blob.status !== 200) throw new GitFailure('git', wordsOf(blob))
    return { text: decoded(blob.bytes), version }
  }

  protected send({ message, follows }: Change, bytes: Uint8Array): Promise<Said> {
    return this.ask('PUT', this.contents, { body: { message, content: toBase64(bytes), branch: this.place.branch, ...(follows !== undefined && { sha: follows }), author: DRILLGRAM, committer: DRILLGRAM } })
  }

  protected written(said: Said) {
    const { content, commit } = data(said)
    return { commit: textOf(commit, 'sha'), version: textOf(content, 'sha') }
  }

  check(): Promise<void> {
    return this.checked(async () => {
      const said = await this.ask('GET', '')
      if (said.status !== 200) throw new GitFailure(said.status === 404 ? 'noRepository' : 'git')
      const { archived, permissions } = data(said)
      if (archived === true) throw new FieldError('repository', 'The repository is archived: nothing can be written to it.')
      // What the person may; the token may less.
      if (isData(permissions) && permissions.push === false) throw new GitFailure('mayNotWrite')
      const { commit } = await this.tip()
      if (commit === undefined) return
      // GitHub does not say what a token may. An empty blob that nothing names is no commit and no file, and
      // GitHub takes it from one that may write alone.
      const blob = await this.ask('POST', '/git/blobs', { body: { content: '', encoding: 'utf-8' } })
      if (blob.status !== 201) throw new GitFailure(blob.status === 404 ? 'mayNotWrite' : 'git')
    })
  }
}

class GitLab extends Rest {
  private readonly api = `https://${this.place.repository.host}/api/v4`
  protected readonly base = this.api
  private readonly project = `/projects/${encodeURIComponent(this.place.repository.path)}`
  protected readonly mayNot = 'This token may not write to the repository: it needs the scope "api" and the role Developer or higher.'

  protected headers(token: string) {
    return { 'PRIVATE-TOKEN': token }
  }

  private async branch(): Promise<Data | undefined> {
    const said = await this.ask('GET', `${this.project}/repository/branches/${encodeURIComponent(this.place.branch)}`)
    if (said.status === 200) return data(said)
    if (said.status !== 404) throw new GitFailure('git', wordsOf(said))
    const project = await this.ask('GET', this.project)
    if (project.status !== 200) throw new GitFailure('noRepository')
    if (data(project).empty_repo === true) return undefined
    throw new GitFailure('noBranch')
  }

  async tip(): Promise<Tip> {
    const branch = await this.branch()
    return branch ? { commit: textOf(branch.commit, 'id') } : {}
  }

  async read(commit: string): Promise<{ text?: string; version?: string }> {
    const said = await this.ask('GET', `${this.project}/repository/files/${encodeURIComponent(this.place.file)}?ref=${encodeURIComponent(commit)}`)
    if (said.status === 404) return {}
    if (said.status !== 200) throw new GitFailure('git', wordsOf(said))
    const file = data(said)
    if (typeof file.size === 'number' && file.size > LARGEST_FILE) throw new GitFailure('tooLarge')
    if (typeof file.content !== 'string') throw new GitFailure('git')
    return { text: decoded(fromBase64(file.content)), version: textOf(file, 'last_commit_id') }
  }

  protected send({ message, follows }: Change, bytes: Uint8Array): Promise<Said> {
    const action = { action: follows === undefined ? 'create' : 'update', file_path: this.place.file, content: toBase64(bytes), encoding: 'base64', ...(follows !== undefined && { last_commit_id: follows }) }
    return this.ask('POST', `${this.project}/repository/commits`, { body: { branch: this.place.branch, commit_message: message, author_name: DRILLGRAM.name, author_email: DRILLGRAM.email, actions: [action], stats: false } })
  }

  protected written(said: Said) {
    const commit = textOf(data(said), 'id')
    return { commit, version: commit }
  }

  check(): Promise<void> {
    return this.checked(async () => {
      const said = await this.ask('GET', this.project)
      if (said.status !== 200) throw new GitFailure(said.status === 404 && dataIn(said.text)?.message !== '' ? 'noRepository' : 'git')
      const { archived, permissions } = data(said)
      if (archived === true) throw new FieldError('repository', 'The repository is archived: nothing can be written to it.')
      const levels = isData(permissions) ? Object.values(permissions).flatMap((one) => (isData(one) && typeof one.access_level === 'number' ? [one.access_level] : [])) : []
      const branch = await this.branch()
      // Developer is 30; who has no level of their own (an admin, a group's group) is told by the branch.
      if (branch ? branch.can_push === false : levels.length > 0 && Math.max(...levels) < 30) throw new GitFailure('mayNotWrite')
      // `can_push` is the person's right. What the token may, it says itself, unless it is of a kind that does not.
      const self = await this.ask('GET', '/personal_access_tokens/self').catch((failure: unknown) => {
        if (failure instanceof GitFailure && failure.code === 'mayNotRead') return undefined
        throw failure
      })
      const scopes = self?.status === 200 ? data(self).scopes : undefined
      if (Array.isArray(scopes) && scopes.length > 0 && !scopes.includes('api') && !scopes.includes('granular')) throw new GitFailure('mayNotWrite')
    })
  }
}

/** The repository's host as a workspace's file is read and written there. */
export const hostOf = (place: Place, access: Access): Host => new (place.repository.kind === 'github' ? GitHub : GitLab)(place, access)
