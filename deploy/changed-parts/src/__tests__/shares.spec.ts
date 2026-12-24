import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

// GitHub plays the journeys of a slow project in several jobs, a share in each, cut by weights so that each takes
// about as long (`weights` in bin/ci-check). Playwright does not describe the variable the weights are given in: here
// the shares are asked of the Playwright that is installed, by the very commands the jobs give to their container, so
// that a version that has the variable no more, or means something else by it, is seen before a journey is left out.
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const run = promisify(execFile)

/** The shares of each project's journeys, as the jobs of the workflow are. */
const shares = new Map<string, string[]>()
for (const [, part, share] of readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8').matchAll(/^ +- part: (\S+)\n +shard: (\S+)$/gm)) if (part !== 'core') shares.set(part, [...(shares.get(part) ?? []), share])

/** A docker that only says what it is to run in the container. */
const DOCKER = `docker() { if [ "$1" = run ]; then printf '%s' "\${@: -1}"; fi; }
export -f docker
exec bin/ci-check "$@"`
const command = async (...asked: string[]) => (await run('bash', ['-c', DOCKER, 'check', ...asked], { cwd: root, env: { ...process.env, DRILLGRAM_CI_IMAGE: 'made' } })).stdout

/**
 * The journeys a command would play, each by its place and its name, without playing one. One Playwright at a
 * time: they share the cache of what they compiled, and one that reads what another has only half written gives
 * other line numbers. And the list alone, no report on disk.
 */
async function journeys(command: string) {
  const { stdout } = await run('sh', ['-ec', `${command} --list --reporter=list`], { cwd: root, env: { ...process.env, FORCE_COLOR: '0' }, maxBuffer: 1 << 26 })
  return stdout.split('\n').filter((line) => line.includes(' › ')).map((line) => line.trim())
}

describe('the shares of the journeys on GitHub', () => {
  it.each([...shares])('have each journey of %s once, as many in each as its weight says', { timeout: 120_000 }, async (project, cut) => {
    const whole = await journeys(await command(project))
    const parts: string[][] = []
    for (const share of cut) parts.push(await journeys(await command(project, share)))
    expect(whole.length).toBeGreaterThan(100)
    expect(parts.flat().sort()).toEqual([...whole].sort())

    const given = new Set(await Promise.all(cut.map(async (share) => /^PWTEST_SHARD_WEIGHTS=(\S*) /.exec(await command(project, share))?.[1] ?? '')))
    expect([...given], 'one and the same weights in every share').toHaveLength(1)
    const weights = [...given][0].split(':').map(Number)
    expect(weights).toHaveLength(cut.length)
    const all = weights.reduce((sum, weight) => sum + weight, 0)
    // Not to the journey: some are played one after the other, and those stay in one share.
    parts.forEach((part, n) => expect(Math.abs(part.length - (whole.length * weights[n]) / all), `${cut[n]} has ${part.length} of ${whole.length}, by the weights ${weights.join(':')}`).toBeLessThan(10))
  })
})
