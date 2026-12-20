import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

// The corpus is recorded on every run from the model's tests (`pnpm corpus:record`), and the
// property tests take the workspaces they start from out of it, by seed. So it must come out the
// same on every run and every machine: the model's property tests play random input, and recorded
// on a seed of their own each time, a floor of the property tests held here and failed on a Mac
// (#105). A few of the model's test files with properties, recorded twice, give the same corpus.

const CORE = fileURLToPath(new URL('../..', import.meta.url))
const FILES = ['src/diagram/__tests__/decisions.spec.ts', 'src/diagram/__tests__/tags.spec.ts', 'src/uml/__tests__/timing.spec.ts']
const folders: string[] = []
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })))

/** What a recording of `FILES` writes, file by file. */
function recorded(): Record<string, string> {
  const out = mkdtempSync(join(tmpdir(), 'drillgram-corpus-'))
  folders.push(out)
  execFileSync('npx', ['vitest', 'run', '--config', 'corpus/record.config.ts', '--reporter=dot', '--silent=true', ...FILES], {
    cwd: CORE,
    env: { ...process.env, DRILLGRAM_CORPUS_OUT: out },
    stdio: 'pipe',
  })
  return Object.fromEntries(readdirSync(out).map((file) => [file, readFileSync(join(out, file), 'utf8')]))
}

describe('the recorded corpus', () => {
  it('is the same on every run', () => {
    const first = recorded()
    expect(Object.keys(first)).toHaveLength(FILES.length)
    const second = recorded()
    for (const file of Object.keys(first)) expect(second[file] === first[file], `${file} differs between two recordings`).toBe(true)
  }, 120_000)
})
