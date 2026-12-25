// `node deploy/changed-parts/src/again.ts <run>`: a run of a workflow once more where GitHub had no
// machine free for a job of it (.github/workflows/apple-again.yml, for the Macs). Only that: a run in
// which any job failed, ran out of time or was stopped by hand is left as it is, so no test is
// played until it passes. It stays with the run it started again, as GitHub's own token starts no
// workflow by what it does, and gives up after `TRIES`. A newer run has this one's commits too.
import { setTimeout as pause } from 'node:timers/promises'

const TRIES = 6
/** What GitHub notes on a job it found no machine for. */
const NO_MACHINE = 'The job was not acquired by Runner'
/** Between two looks at the run, in ms. */
const PAUSE = Number(process.env.PAUSE ?? 60_000)

interface Run { workflow_id: number; status: string; conclusion: string | null; run_attempt: number }
interface Job { id: number; name: string; conclusion: string | null }

const { GITHUB_API_URL: api, GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env
const id = process.argv[2]
if (!id || !api || !repository || !token) {
  process.stderr.write('again: give the run: again.ts <run>, with GITHUB_API_URL, GITHUB_REPOSITORY and GITHUB_TOKEN\n')
  process.exit(2)
}

async function ask<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  for (let left = 4; ; left -= 1) {
    const response = await fetch(`${api}/repos/${repository}/${path}`, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
    }).catch((error: unknown) => String(error))
    if (typeof response !== 'string' && response.ok) return (await response.json()) as T
    const why = typeof response === 'string' ? response : `${response.status} ${((await response.json().catch(() => ({}))) as { message?: string }).message ?? ''}`
    // A look that got no answer is taken again; a no is a no, and what starts a run is asked once.
    if (method === 'POST' || left === 0 || (typeof response !== 'string' && response.status < 500)) throw new Error(`GitHub on ${method} ${path}: ${why}`)
    await pause(PAUSE)
  }
}

/** The run as it ended, once it has gone further than the try `after`. */
async function ended(after: number): Promise<Run> {
  for (;;) {
    const run = await ask<Run>(`actions/runs/${id}`)
    if (run.status === 'completed' && run.run_attempt > after) return run
    await pause(PAUSE)
  }
}

/** Why the run is left as it is, or how to start it again. */
async function next(run: Run): Promise<{ leave: string } | { rerun: 'rerun' | 'rerun-failed-jobs'; why: string }> {
  if (run.conclusion === 'success') return { leave: 'it is green' }
  const { jobs } = await ask<{ jobs: Job[] }>(`actions/runs/${id}/jobs?per_page=100`)
  const waited: string[] = []
  for (const job of jobs.filter(({ conclusion }) => conclusion !== 'success' && conclusion !== 'skipped')) {
    const notes = await ask<{ message: string | null }[]>(`check-runs/${job.id}/annotations?per_page=100`)
    if (job.conclusion !== 'cancelled' || !notes.some(({ message }) => message?.startsWith(NO_MACHINE))) return { leave: `${job.name} ended as ${job.conclusion}, which is for a person to look at` }
    waited.push(job.name)
  }
  if (waited.length === 0) return { leave: 'none of its jobs waited for a Mac' }
  if (run.run_attempt >= TRIES) return { leave: `GitHub had no Mac in ${TRIES} tries` }
  const newest = (await ask<{ workflow_runs: { id: number }[] }>(`actions/workflows/${run.workflow_id}/runs?branch=main&per_page=1`)).workflow_runs[0]
  if (newest && String(newest.id) !== id) return { leave: `run ${newest.id} is newer and has its commits` }
  return { rerun: jobs.some(({ conclusion }) => conclusion === 'success') ? 'rerun-failed-jobs' : 'rerun', why: `no Mac was free for ${waited.join(', ')}` }
}

try {
  for (let run = await ended(0); ; run = await ended(run.run_attempt)) {
    const to = await next(run)
    if ('leave' in to) {
      console.log(`Run ${id}, try ${run.run_attempt}, is left as it is: ${to.leave}.`)
      break
    }
    console.log(`Run ${id}, try ${run.run_attempt}: ${to.why}. It is started again.`)
    await ask(`actions/runs/${id}/${to.rerun}`, 'POST')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
