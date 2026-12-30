import { expect } from '@playwright/test'
import type { BrowserContext, Page, Route } from '@playwright/test'
import { GitHub, GitLab } from '../../src/lib/git/__tests__/standIns.ts'
import type { StandIn } from '../../src/lib/git/__tests__/standIns.ts'

// GitHub and GitLab for a workspace that a browser without a server keeps there (J200): the stand-ins of the
// unit specs, which answer as the hosts' documentation says. What the app asks of api.github.com or of
// gitlab.example.org ends here; the real ones are asked nothing (fixtures.ts lets nothing else out).

/** What each lets a page of another site read of an answer (docs/agents/git.md). */
const EXPOSED = { github: 'ETag, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset', gitlab: 'Link, X-Total' }

export const HOSTS = { GitHub: () => new GitHub(), GitLab: () => new GitLab() }

export interface Host {
  repository: StandIn
  /** The next request that writes is held until `release`, and is done then, though nobody may hear of it any more. */
  hold: () => { asked: Promise<void>; release: () => void }
}

/** Puts a host in the way of what every page of this browser asks of it. */
export async function gitHost(context: BrowserContext, name: keyof typeof HOSTS): Promise<Host> {
  const repository = HOSTS[name]()
  repository.commit('README.md', 'Our diagrams')
  const exposed = name === 'GitHub' ? EXPOSED.github : EXPOSED.gitlab
  let held: { arrived: () => void; released: Promise<void> } | undefined
  await context.route(name === 'GitHub' ? 'https://api.github.com/**' : `${new URL(repository.address).origin}/**`, async (route: Route) => {
    const request = route.request()
    const writes = request.method() !== 'GET' && !request.url().endsWith('/git/blobs')
    if (writes && held) {
      const { arrived, released } = held
      held = undefined
      arrived()
      await released
    }
    let answer: Response
    try {
      answer = await repository.fetch(request.url(), { method: request.method(), headers: await request.allHeaders().then((all) => Object.fromEntries(Object.entries(all).filter(([header]) => !header.startsWith(':')))), body: request.postData() ?? undefined })
    } catch {
      return route.abort('connectionreset')
    }
    // The page that asked may be gone.
    await route.fulfill({ status: answer.status, headers: { ...Object.fromEntries(answer.headers), 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': exposed }, body: Buffer.from(await answer.arrayBuffer()) }).catch(() => {})
  })
  return {
    repository,
    hold() {
      let [arrived, release] = [() => {}, () => {}]
      const asked = new Promise<void>((resolve) => (arrived = resolve))
      const released = new Promise<void>((resolve) => (release = resolve))
      held = { arrived, released }
      return { asked, release }
    },
  }
}

/** The answer of the app to a request under `/api/workspaces/:id/git` of the workspace that is open. */
export interface GitAnswer {
  status: number
  data: unknown
}

/**
 * Asks what the dialog will ask. Without a server nothing goes over the network for it: the answer comes
 * from the app's own part for git, the one the page itself runs, which is found by its file.
 */
export function askGit(page: Page, method: string, rest = '', body?: unknown): Promise<GitAnswer> {
  const workspace = /\/w\/([^/?#]+)/.exec(page.url())![1]!
  return page.evaluate(
    async ({ method, workspace, rest, body }) => {
      type Git = { answer(method: string, workspace: string, rest: string[], body?: unknown): Promise<GitAnswer> }
      const copy = await (await fetch('/sw.js')).text()
      const file = /assets\/gitStart-[\w-]+\.js/.exec(copy)
      if (!file) throw new Error('The build has no part for git.')
      const part = (await import(/* @vite-ignore */ `/${file[0]}`)) as Record<string, Partial<Git>>
      const git = Object.values(part).find((one) => typeof one.answer === 'function') as Git
      const { status, data } = await git.answer(method, workspace, rest.split('/').filter(Boolean), body)
      return { status, data }
    },
    { method, workspace, rest, body },
  )
}

/** How the connected workspace of a browser stands with its repository: the row the app keeps of it (`GitRow`). */
const standsIn = (page: Page) =>
  page.evaluate(async () => {
    const got = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((request.onsuccess = () => resolve(request.result)), (request.onerror = () => reject(request.error))))
    const database = await got(indexedDB.open('drillgram-git'))
    const [row] = await got(database.transaction('git').objectStore('git').getAll())
    database.close()
    return { waits: row?.waitingSince !== undefined, syncs: row?.run !== undefined }
  })

/**
 * Waits until the app has noted that a change is to go to the repository, or, `synced`, that a sync is over and
 * nothing waits. Each comes a moment after what else shows of it (the change is saved, the commit is there), and
 * counts from the time of the page's clock then: a clock that is moved on before it moves the time it is due as well.
 */
export const untilNoted = (page: Page, what: 'waits' | 'synced') => expect.poll(() => standsIn(page)).toEqual({ waits: what === 'waits', syncs: false })

/** Everything a browser keeps of the app but the store that is there for tokens, and what is in that one. */
export function keptIn(page: Page): Promise<{ tokens: string; rest: string }> {
  return page.evaluate(async () => {
    const got = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((request.onsuccess = () => resolve(request.result)), (request.onerror = () => reject(request.error))))
    let [tokens, rest] = ['', JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.documentElement.outerHTML, history.state])]
    for (const { name } of await indexedDB.databases()) {
      const database = await got(indexedDB.open(name!))
      for (const store of database.objectStoreNames) {
        const all = JSON.stringify(await got(database.transaction(store).objectStore(store).getAll()))
        if (store === 'gitTokens') tokens += all
        else rest += all
      }
      database.close()
    }
    for (const cache of await caches.keys()) for (const { url } of await (await caches.open(cache)).keys()) rest += url
    return { tokens, rest }
  })
}
