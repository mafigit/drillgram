// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { unstable_readConfig, unstable_startWorker } from 'wrangler'

// Which requests of the app without a server reach the Worker (wrangler.jsonc), asked of
// Cloudflare's own router of static assets, in wrangler's local runtime. The Worker here is a
// stand-in that marks what it answers; the files are a few of their own.
//
// The app's files are sent without the Worker. Through it, each costs a request of the Worker
// on Cloudflare, and in wrangler's local runtime 13 ms instead of 1 at the least, and seconds
// when the machine is busy: the journeys of `browser-only` found the page still white after 5 s
// (issue #42, context/operations.md). A file of `assets/` that is not there reaches the Worker,
// which answers it with 404, not with the app's page (J72); so do the Worker's own addresses.

const WEB = fileURLToPath(new URL('../../../', import.meta.url))

/** Marks every answer it gives, and leaves the rest to the static assets. */
const STAND_IN = `export default {
  async fetch(request, env) {
    const file = await env.ASSETS.fetch(request)
    const answer = new Response(file.body, file)
    answer.headers.set('X-Worker', 'yes')
    return answer
  },
}`

let folder = ''
let worker: Awaited<ReturnType<typeof unstable_startWorker>> | undefined
let site: URL

type Answer = { status: number; worker: boolean; text: string }

/**
 * A request as a browser sends it for a page of the site: a script, a socket, or the page
 * itself. Through node:http, which sends `Sec-Fetch-Mode` as given (`fetch` puts its own).
 */
function ask(path: string, mode: 'cors' | 'navigate' | 'websocket', method = 'GET'): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const sent = request(new URL(path, site), { method, headers: { 'Sec-Fetch-Mode': mode } }, (answer) => {
      let text = ''
      answer.setEncoding('utf8')
      answer.on('data', (part: string) => (text += part))
      answer.on('end', () => resolve({ status: answer.statusCode ?? 0, worker: answer.headers['x-worker'] === 'yes', text }))
    })
    sent.on('error', reject)
    sent.end()
  })
}

describe('the site on Cloudflare (wrangler.jsonc)', () => {
  beforeAll(async () => {
    const config = unstable_readConfig({ config: join(WEB, 'wrangler.jsonc') })
    folder = mkdtempSync(join(tmpdir(), 'drillgram-routing-'))
    mkdirSync(join(folder, 'files/assets'), { recursive: true })
    writeFileSync(join(folder, 'files/index.html'), '<!doctype html><title>Drillgram</title>')
    writeFileSync(join(folder, 'files/sw.js'), 'self.addEventListener("fetch", () => {})')
    writeFileSync(join(folder, 'files/assets/index-abc.js'), 'export const app = 1')
    writeFileSync(join(folder, 'stand-in.js'), STAND_IN)
    writeFileSync(
      join(folder, 'wrangler.json'),
      JSON.stringify({
        name: 'drillgram-routing',
        main: 'stand-in.js',
        compatibility_date: config.compatibility_date,
        compatibility_flags: config.compatibility_flags,
        assets: { ...config.assets, directory: 'files' },
      }),
    )
    worker = await unstable_startWorker({
      config: join(folder, 'wrangler.json'),
      sendMetrics: false,
      dev: { server: { hostname: '127.0.0.1', port: 0 }, inspector: false, watch: false, persist: false, logLevel: 'none' },
    })
    site = await worker.url
    // `url` is the address of wrangler's proxy, there as soon as the proxy is; the Worker is
    // bundled and loaded into the runtime after that, and the proxy holds every request until it
    // is. That came to 0.4 s on an idle machine and, under load, to 6 s more after an 11 s start:
    // in the first test's 5 s, which failed (2026-12-04). `worker.fetch` waits for that load, and
    // the setup waits for it here, in its own time.
    await (await worker.fetch(new URL('/', site))).arrayBuffer()
  }, 60_000)

  afterAll(async () => {
    await worker?.dispose()
    if (folder) rmSync(folder, { recursive: true, force: true })
  })

  it('sends the files of the app without the Worker', async () => {
    for (const path of ['/assets/index-abc.js', '/sw.js']) {
      const file = await ask(path, 'cors')
      expect(file, path).toMatchObject({ status: 200, worker: false })
    }
  })

  it('sends the page of the app for an address of the app without the Worker', async () => {
    for (const path of ['/', '/w/some-workspace']) {
      const page = await ask(path, 'navigate')
      expect(page, path).toMatchObject({ status: 200, worker: false })
      expect(page.text, path).toContain('<title>Drillgram</title>')
    }
  })

  it('leaves a file of assets/ that is not there to the Worker', async () => {
    expect(await ask('/assets/index-gone.js', 'cors')).toMatchObject({ worker: true })
  })

  it("leaves the Worker's own addresses to the Worker", async () => {
    const asked = [
      await ask('/mcp', 'cors', 'POST'),
      await ask('/api/agent/socket', 'websocket'),
      await ask('/signal/some-room', 'websocket'),
      await ask('/api/agent/help', 'cors'),
    ]
    expect(asked.map((answer) => answer.worker)).toEqual([true, true, true, true])
  })
})
