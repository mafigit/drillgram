import { createHash } from 'node:crypto'

// GitHub and GitLab in memory, for the specs of git sync without a server and for its journey (J200): each
// answers the calls lib/git makes as the host's documentation says (docs/agents/git.md has the pages), and
// refuses any other. No request leaves the machine.

export interface Commit {
  id: string
  parent?: string
  message: string
  author: { name: string; email: string }
  committer: { name: string; email: string }
  /** The path of the file, and what is in it, of every file. */
  files: ReadonlyMap<string, string>
  /** The commit that touched each file last. */
  touched: ReadonlyMap<string, string>
}

/** A request as a host sees it. */
export interface Seen {
  method: string
  url: URL
  headers: Headers
  body: string
}

/** What a host does with a request in the place of its answer: `cut` never answers, `lost` does what was asked and never says so. */
export type Fault = Response | 'cut' | 'lost'

const PERSON = { name: 'Ada', email: 'ada@example.org' }
const hash = (text: string) => createHash('sha1').update(text).digest('hex')
export const blobOf = (text: string) => hash(`blob ${Buffer.byteLength(text)}\0${text}`)
const json = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new Response(status === 304 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } })

/** One repository with its branches, which a host answers for and in which others commit without the app. */
export abstract class StandIn {
  readonly branches = new Map<string, Commit[]>()
  readonly seen: Seen[] = []
  /** The tokens it knows, and what each may do; `everyone`: read only what is public, which nothing is here. */
  readonly tokens = new Map<string, 'write' | 'read'>([['the-token', 'write']])
  archived = false
  /** Asked before each request: what it gives is the answer, or how the connection ends. */
  before: (seen: Seen) => Fault | undefined | void = () => {}

  abstract readonly address: string
  protected abstract readonly origin: string
  protected abstract answer(seen: Seen, may: 'write' | 'read' | undefined): Response

  /** Its `fetch`: what the app calls, and the journey's routes. */
  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    init?.signal?.throwIfAborted()
    const seen: Seen = { method: request.method, url: new URL(request.url), headers: request.headers, body: await request.text() }
    if (seen.url.origin !== this.origin) throw new TypeError(`Nobody is at ${seen.url.origin}.`)
    this.seen.push(seen)
    const fault = this.before(seen)
    if (fault instanceof Response) return fault
    if (fault === 'cut') throw new TypeError('Failed to fetch')
    const given = this.tokenOf(seen.headers)
    const answer = given !== undefined && !this.tokens.has(given) ? json(401, { message: 'Bad credentials' }) : this.answer(seen, given === undefined ? undefined : this.tokens.get(given))
    if (fault === 'lost') throw new TypeError('Failed to fetch')
    return answer
  }

  protected abstract tokenOf(headers: Headers): string | undefined

  tip(branch = 'main'): Commit | undefined {
    return this.branches.get(branch)?.at(-1)
  }
  read(file: string, branch = 'main'): string | undefined {
    return this.tip(branch)?.files.get(file)
  }
  commits(branch = 'main'): Commit[] {
    return this.branches.get(branch) ?? []
  }

  /** Somebody commits a file; `undefined` deletes it. */
  commit(file: string, text: string | undefined, { branch = 'main', message = 'By hand', author = PERSON, committer = PERSON } = {}): Commit {
    const all = this.branches.get(branch) ?? []
    const last = all.at(-1)
    const [files, touched] = [new Map(last?.files), new Map(last?.touched)]
    const id = hash(`${last?.id} ${file} ${text} ${all.length} ${message}`)
    if (text === undefined) files.delete(file)
    else files.set(file, text)
    touched.set(file, id)
    const made: Commit = { id, ...(last && { parent: last.id }), message, author, committer, files, touched }
    this.branches.set(branch, [...all, made])
    return made
  }

  /** The requests that write something, one after the other. */
  writes(): string[] {
    return this.seen.filter(({ method }) => method !== 'GET').map(({ method, url }) => `${method} ${url.pathname}`)
  }

  protected at(ref: string): Commit | undefined {
    return this.tip(ref) ?? [...this.branches.values()].flat().find((commit) => commit.id === ref)
  }
}

/** A repository on GitHub (https://docs.github.com/en/rest). */
export class GitHub extends StandIn {
  readonly address = 'https://github.com/team/diagrams'
  protected readonly origin = 'https://api.github.com'
  /** Files up to this many bytes come in the JSON of `contents`, larger ones as a blob alone. */
  inline = 1_000_000
  /** What the person of the token may do: GitHub says that, not what the token may. */
  mayPush = true

  protected tokenOf(headers: Headers): string | undefined {
    return /^Bearer (.*)$/.exec(headers.get('Authorization') ?? '')?.[1]
  }

  protected answer({ method, url, headers, body }: Seen, may: 'write' | 'read' | undefined): Response {
    const missing = json(404, { message: 'Not Found' })
    const path = url.pathname.split('/').map(decodeURIComponent)
    if (!may || path.slice(1, 4).join('/') !== 'repos/team/diagrams') return missing
    const [area, ...rest] = path.slice(4)
    const empty = this.branches.size === 0
    const denied = json(403, { message: 'Resource not accessible by personal access token' })
    if (area === undefined) return json(200, { archived: this.archived, default_branch: 'main', permissions: { push: this.mayPush, pull: true } })
    if (area === 'git' && rest[0] === 'ref' && rest[1] === 'heads' && method === 'GET') {
      if (empty) return json(409, { message: 'Git Repository is empty.' })
      const tip = this.tip(rest.slice(2).join('/'))
      if (!tip) return missing
      const etag = `W/"${tip.id}"`
      return headers.get('If-None-Match') === etag ? json(304, undefined, { ETag: etag }) : json(200, { ref: `refs/heads/${rest.slice(2).join('/')}`, object: { type: 'commit', sha: tip.id } }, { ETag: etag })
    }
    if (area === 'git' && rest[0] === 'blobs') {
      if (method === 'POST') return may === 'read' ? denied : empty ? json(409, { message: 'Git Repository is empty.' }) : json(201, { sha: blobOf((JSON.parse(body) as { content: string }).content) })
      const text = [...this.branches.values()].flat().flatMap((commit) => [...commit.files.values()]).find((one) => blobOf(one) === rest[1])
      return text === undefined ? missing : new Response(text)
    }
    if (area !== 'contents') return missing
    const file = rest.join('/')
    if (method === 'GET') {
      const files = this.at(url.searchParams.get('ref') ?? 'main')?.files
      if (files && [...files.keys()].some((name) => name.startsWith(`${file}/`))) return json(200, { type: 'dir', entries: [] })
      const text = files?.get(file)
      if (text === undefined) return missing
      const size = Buffer.byteLength(text)
      // In lines of 60, as GitHub sends it.
      const content = Buffer.from(text).toString('base64').replace(/.{1,60}/g, '$&\n')
      return json(200, { type: 'file', path: file, size, sha: blobOf(text), ...(size > this.inline ? { content: '', encoding: 'none' } : { content, encoding: 'base64' }) })
    }
    if (method !== 'PUT') return missing
    if (may === 'read') return denied
    const sent = JSON.parse(body) as { message: string; content: string; sha?: string; branch: string; author?: Commit['author']; committer?: Commit['committer'] }
    if (!empty && !this.branches.has(sent.branch)) return json(404, { message: `Branch ${sent.branch} not found` })
    const now = this.read(file, sent.branch)
    if (now !== undefined && sent.sha === undefined) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' })
    if (sent.sha !== undefined && (now === undefined || blobOf(now) !== sent.sha)) return json(409, { message: `${file} does not match ${sent.sha}` })
    const committer = sent.committer ?? PERSON
    const text = Buffer.from(sent.content, 'base64').toString()
    const made = this.commit(file, text, { branch: sent.branch, message: sent.message, author: sent.author ?? committer, committer })
    return json(now === undefined ? 201 : 200, { content: { path: file, sha: blobOf(text) }, commit: { sha: made.id } })
  }
}

/** A project of GitLab (https://docs.gitlab.com/api/rest/), in a group in a group. */
export class GitLab extends StandIn {
  readonly address = 'https://gitlab.example.org/team/drawings/diagrams'
  protected readonly origin = 'https://gitlab.example.org'
  mayPush = true

  protected tokenOf(headers: Headers): string | undefined {
    return headers.get('PRIVATE-TOKEN') ?? undefined
  }

  protected answer({ method, url, body }: Seen, may: 'write' | 'read' | undefined): Response {
    const says = (status: number, message: string) => json(status, { message })
    const path = url.pathname.split('/').slice(1).map(decodeURIComponent)
    if (path.slice(0, 2).join('/') !== 'api/v4') return new Response('<html>', { status: 404 })
    if (path[2] === 'personal_access_tokens' && path[3] === 'self') return may ? json(200, { active: true, scopes: may === 'write' ? ['api'] : ['read_api'] }) : says(401, '401 Unauthorized')
    if (!may || path[2] !== 'projects' || path[3] !== 'team/drawings/diagrams') return says(404, '404 Project Not Found')
    const [area, kind, name] = path.slice(4)
    if (area === undefined) return json(200, { archived: this.archived, empty_repo: this.branches.size === 0, default_branch: 'main', permissions: { project_access: { access_level: this.mayPush ? 30 : 20 }, group_access: null } })
    if (kind === 'branches') {
      const tip = this.tip(name)
      return tip ? json(200, { name, can_push: this.mayPush, commit: { id: tip.id } }) : says(404, '404 Branch Not Found')
    }
    if (kind === 'files') {
      const commit = this.at(url.searchParams.get('ref') ?? 'main')
      const text = commit?.files.get(name!)
      if (text === undefined) return says(404, '404 File Not Found')
      return json(200, { file_path: name, size: Buffer.byteLength(text), encoding: 'base64', content: Buffer.from(text).toString('base64'), blob_id: blobOf(text), commit_id: commit!.id, last_commit_id: commit!.touched.get(name!) })
    }
    if (kind !== 'commits' || method !== 'POST') return says(404, '404 Not Found')
    if (may === 'read') return json(403, { error: 'insufficient_scope', error_description: 'The request requires higher privileges than provided by the access token.', scope: 'api' })
    const sent = JSON.parse(body) as { branch: string; commit_message: string; author_name: string; author_email: string; actions: { action: string; file_path: string; content: string; last_commit_id?: string }[] }
    const [{ action, file_path, content, last_commit_id }] = sent.actions as [(typeof sent.actions)[0]]
    if (this.branches.size > 0 && !this.branches.has(sent.branch)) return says(400, 'You can only create or edit files when you are on a branch')
    const there = this.read(file_path, sent.branch) !== undefined
    if (action === 'create' && there) return says(400, 'A file with this name already exists')
    if (action === 'update' && !there) return says(400, "A file with this name doesn't exist")
    if (action === 'update' && last_commit_id !== undefined && last_commit_id !== this.tip(sent.branch)!.touched.get(file_path)) return says(400, 'You are attempting to update a file that has changed since you started editing it.')
    const made = this.commit(file_path, Buffer.from(content, 'base64').toString(), { branch: sent.branch, message: sent.commit_message, author: { name: sent.author_name, email: sent.author_email } })
    return json(201, { id: made.id, parent_ids: made.parent ? [made.parent] : [] })
  }
}
