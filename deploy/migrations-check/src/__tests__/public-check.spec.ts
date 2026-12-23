// bin/public-check, which bin/pre-push asks before anything goes to the public repository: what of
// it looks at the size of files, also of one that a later commit took out again.
import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../../../bin/public-check', import.meta.url))
const roots: string[] = []
/** A file of this many bytes, in lines as files have them. */
const bytes = (many: number) => 'as large as this\n'.repeat(many / 17 + 1).slice(0, many)
const LARGE = bytes(2_000_001)

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A repository with the script and a first commit. */
function repository(): string {
  const root = mkdtempSync(join(tmpdir(), 'drillgram-public-'))
  roots.push(root)
  mkdirSync(join(root, 'bin'))
  cpSync(script, join(root, 'bin/public-check'))
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Test'], ['config', 'user.email', 'test@example.org'], ['config', 'commit.gpgsign', 'false']]) execFileSync('git', args, { cwd: root })
  commit(root, { 'README.md': 'An app.\n' })
  return root
}

/** A commit that writes these files (null deletes one), and its id. */
function commit(root: string, files: Record<string, string | null>): string {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) rmSync(join(root, file))
    else writeFileSync(join(root, file), text)
  }
  execFileSync('git', ['add', '-A'], { cwd: root })
  execFileSync('git', ['commit', '-q', '-m', 'A change'], { cwd: root })
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
}

/**
 * What the script says. No program it starts gets more than 20 s of a processor's time: a search that
 * goes over a line again and again would hold this test, and stay behind when the test is stopped.
 */
const check = (root: string, ...args: string[]) => spawnSync('bash', ['-c', 'ulimit -c 0 -t 20; exec bin/public-check "$@"', 'bash', ...args], { cwd: root, encoding: 'utf8' })

describe('the check of what goes public', () => {
  it('passes files as large as a repository of sources has them', () => {
    const root = repository()
    const base = commit(root, { 'a file.json': bytes(2_000_000) })
    expect(check(root)).toMatchObject({ status: 0, stderr: '' })
    commit(root, { 'b.txt': 'More.\n' })
    expect(check(root, 'HEAD', base)).toMatchObject({ status: 0, stderr: '' })
  })

  it('goes over a long line once, as a file written by a program has it', () => {
    const root = repository()
    commit(root, { 'one line.json': 'x'.repeat(2_000_000) })
    expect(check(root)).toMatchObject({ status: 0, stderr: '' })
    commit(root, { 'one line.json': `${'x'.repeat(1_000_000)}.${'local'}.net` })
    expect(check(root).status).toBe(1)
  })

  it('does not pass what it could not search', () => {
    const root = repository()
    const git = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    mkdirSync(join(root, 'broken'))
    writeFileSync(join(root, 'broken/git'), `#!/bin/sh\n[ "$1" = grep ] && exit 137\nexec "${git}" "$@"\n`, { mode: 0o755 })
    const { status, stdout, stderr } = spawnSync('bin/public-check', { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${join(root, 'broken')}:${process.env.PATH}` } })
    expect(status).toBe(1)
    expect(stdout).not.toContain('OK')
    expect(stderr).toContain('could not be searched')
  })

  it('refuses a very large file and names it, as the memory a crashed program left', () => {
    const root = repository()
    commit(root, { 'core.1234 of chromium': LARGE })
    const { status, stderr } = check(root)
    expect(status).toBe(1)
    expect(stderr).toContain('core.1234 of chromium: 2000001 bytes')
  })

  it('refuses one that a later commit took out again: it stays in the history', () => {
    const root = repository()
    const base = commit(root, { 'b.txt': 'Some.\n' })
    commit(root, { 'core.1234': LARGE })
    const last = commit(root, { 'core.1234': null })
    expect(check(root, last).status).toBe(0)
    const { status, stderr } = check(root, last, base)
    expect(status).toBe(1)
    expect(stderr).toContain('core.1234: 2000001 bytes')
  })

  it('says nothing of a large file that is public already', () => {
    const root = repository()
    commit(root, { 'old.bin': LARGE })
    const base = commit(root, { 'old.bin': null })
    commit(root, { 'b.txt': 'Some.\n' })
    expect(check(root, 'HEAD', base).status).toBe(0)
  })

  it('refuses a private address wherever it stands in a line, and no number that only looks like one', () => {
    const address = ['10', '1', '2', '3'].join('.')
    for (const line of [address, `at ${address}:80`, `The server is at ${address}.`, `At ${address}. It is old.`]) {
      const root = repository()
      commit(root, { 'a.txt': `${line}\n` })
      expect(check(root).status, line).toBe(1)
    }
    const root = repository()
    commit(root, { 'a.txt': `Version ${address}.4 of it, 1${address}\n` })
    expect(check(root).status).toBe(0)
  })
})
