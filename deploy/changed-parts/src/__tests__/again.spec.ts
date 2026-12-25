import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The Apple run once more where GitHub had no Mac free (again.ts, from .github/workflows/apple-again.yml),
// played against a GitHub that answers as the real one did on 2026-12-25 (runs 51806519758, 51809431622).

const cli = fileURLToPath(new URL('../again.ts', import.meta.url))
const NO_MAC = 'The job was not acquired by Runner of type hosted even after multiple attempts'
const LATE = 'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.'

interface Job { name: string; conclusion: string; says?: string[] }
const build = (conclusion: string, says?: string[]): Job => ({ name: 'build', conclusion, says })
const share = (n: number, conclusion: string, says?: string[]): Job => ({ name: `journeys ${n}/4`, conclusion, says })
const noMac = [NO_MAC, LATE]
const green = [build('success'), share(1, 'success'), share(2, 'success')]

/** What `again.ts` asks of a GitHub whose run 7 goes as `attempts` say, one after the other. */
async function played(attempts: Job[][], { newest = 7, refuses = false, first = 1 } = {}) {
  let at = 0
  const asked: string[] = []
  const server = createServer((request, response) => {
    const url = request.url!
    const answer = (value: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    const jobs = attempts[at]!
    if (request.method === 'POST') {
      asked.push(url.replace('/repos/o/r/actions/runs/7/', ''))
      if (refuses) return answer({ message: 'Resource not accessible by integration' }, 403)
      at += 1
      return answer({}, 201)
    }
    if (url === '/repos/o/r/actions/runs/7') {
      const conclusion = jobs.every((job) => ['success', 'skipped'].includes(job.conclusion)) ? 'success' : 'failure'
      return answer({ id: 7, workflow_id: 5, status: 'completed', conclusion, run_attempt: first + at })
    }
    if (url.startsWith('/repos/o/r/actions/workflows/5/runs?')) return answer({ workflow_runs: [{ id: newest }] })
    if (url.startsWith('/repos/o/r/actions/runs/7/jobs?')) return answer({ total_count: jobs.length, jobs: jobs.map(({ name, conclusion }, id) => ({ id, name, conclusion })) })
    const noted = /^\/repos\/o\/r\/check-runs\/(\d+)\/annotations/.exec(url)
    if (noted) return answer((jobs[Number(noted[1])]!.says ?? []).map((message) => ({ message })))
    answer({ message: `not asked for in this test: ${url}` }, 404)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const { port } = server.address() as AddressInfo
  const child = spawn(process.execPath, [cli, '7'], {
    env: { PATH: process.env.PATH, GITHUB_API_URL: `http://127.0.0.1:${port}`, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', PAUSE: '0' },
  })
  let said = ''
  child.stdout.on('data', (part) => (said += part))
  child.stderr.on('data', (part) => (said += part))
  const status = await new Promise((ended) => child.on('close', ended))
  server.close()
  return { status, asked, said }
}

describe('again.ts', () => {
  it('starts the run again where no Mac was free for the build, until one was', async () => {
    const run = await played([[build('cancelled', noMac), { name: 'journeys', conclusion: 'skipped' }], [build('cancelled', noMac)], green])
    expect(run).toMatchObject({ status: 0, asked: ['rerun', 'rerun'] })
    expect(run.said).toContain('no Mac was free for build')
  })

  it('starts only the shares again that had no Mac, not the green ones', async () => {
    const run = await played([[build('success'), share(1, 'success'), share(2, 'cancelled', noMac)], green])
    expect(run).toMatchObject({ status: 0, asked: ['rerun-failed-jobs'] })
  })

  it('never starts a run again in which something failed, a share without a Mac beside it or not', async () => {
    expect(await played([[build('success'), share(1, 'failure', ['Process completed with exit code 65.'])]])).toMatchObject({ status: 0, asked: [] })
    const both = await played([[build('success'), share(1, 'failure', ['Process completed with exit code 65.']), share(2, 'cancelled', noMac)]])
    expect(both).toMatchObject({ status: 0, asked: [] })
    expect(both.said).toContain('journeys 1/4')
  })

  it('leaves a run that was cancelled for another reason: by hand, or at its time limit', async () => {
    expect(await played([[build('cancelled', ['The job has exceeded the maximum execution time of 45m0s', 'The operation was canceled.'])]])).toMatchObject({ status: 0, asked: [] })
    expect(await played([[build('cancelled')]])).toMatchObject({ status: 0, asked: [] })
    expect(await played([[]])).toMatchObject({ status: 0, asked: [] })
  })

  it('stops once a test failed in the run it started', async () => {
    const run = await played([[build('cancelled', noMac)], [build('success'), share(1, 'failure', ['Process completed with exit code 65.'])], green])
    expect(run).toMatchObject({ status: 0, asked: ['rerun'] })
  })

  it('leaves the run to a newer one, which has its commits too', async () => {
    expect(await played([[build('cancelled', noMac)], green], { newest: 8 })).toMatchObject({ status: 0, asked: [] })
  })

  it('gives up after six tries in all', async () => {
    const run = await played(Array.from({ length: 9 }, () => [build('cancelled', noMac)]))
    expect(run.asked).toHaveLength(5)
    expect(run).toMatchObject({ status: 0 })
    expect(run.said).toContain('no Mac in 6 tries')
    expect(await played([[build('cancelled', noMac)], green], { first: 6 })).toMatchObject({ asked: [] })
  })

  it('fails, saying why, when GitHub refuses', async () => {
    const run = await played([[build('cancelled', noMac)]], { refuses: true })
    expect(run.status).toBe(1)
    expect(run.said).toContain('Resource not accessible by integration')
  })
})
