import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const cli = fileURLToPath(new URL('../cli.ts', import.meta.url))
const JOURNEY = 'apps/web/e2e/j1-open.spec.ts'
let root: string

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
function write(file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}
function commit() {
  git('add', '-A')
  git('commit', '-q', '-m', 'A change')
}
const ask = (base = 'main', cwd = root) => spawnSync(process.execPath, [cli, base], { cwd, encoding: 'utf8' })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drillgram-changed-'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  git('config', 'commit.gpgsign', 'false')
  write('.gitignore', 'ignored\n')
  write('docs/a.md', 'A\n')
  write(JOURNEY, 'A\n')
  write('apps/web/src/main.ts', 'A\n')
  commit()
  git('checkout', '-q', '-b', 'work')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('changed-parts', () => {
  it('says nothing is to run where nothing changed', () => {
    const { status, stdout, stderr } = ask()
    expect({ status, stdout }).toEqual({ status: 0, stdout: 'unit=\nprojects=\nspecs=\n' })
    expect(stderr).toContain('Nothing changed since main')
  })

  it('counts what is committed, what is not, and what git does not know yet, from any folder', () => {
    write(JOURNEY, 'B\n')
    commit()
    expect(ask().stdout).toBe('unit=1\nprojects=\nspecs=j1-open.spec.ts\n')
    write('packages/core/src/boxes.rs', 'new\n')
    write('ignored', 'not seen\n')
    const { stdout, stderr } = ask('main', join(root, 'docs'))
    expect(stdout).toBe('unit=1\nprojects=chromium canvas\nspecs=j1-open.spec.ts\n')
    expect(stderr).toContain('  packages/core/src/boxes.rs\n')
    expect(stderr).not.toContain('ignored')
    write('docs/a.md', 'B\n')
    expect(ask().stderr).toContain('  docs/a.md\n')
  })

  it('counts a file that was moved at both places', () => {
    mkdirSync(join(root, 'docs/old'), { recursive: true })
    renameSync(join(root, 'apps/web/src/main.ts'), join(root, 'docs/old/main.ts'))
    commit()
    expect(ask().stdout).toBe('unit=1\nprojects=chromium phone browser-only on-the-model canvas\nspecs=\n')
  })

  it('runs no journey that was taken away', () => {
    rmSync(join(root, JOURNEY))
    expect(ask().stdout).toBe('unit=1\nprojects=\nspecs=\n')
  })

  it('leaves out what main got since', () => {
    write('docs/a.md', 'B\n')
    commit()
    git('checkout', '-q', 'main')
    write('apps/web/src/main.ts', 'B\n')
    commit()
    git('checkout', '-q', 'work')
    expect(ask().stdout).toBe('unit=\nprojects=\nspecs=\n')
  })

  it('does not guess when it cannot tell', () => {
    const { status, stdout, stderr } = ask('origin/none')
    expect({ status, stdout }).toEqual({ status: 2, stdout: '' })
    expect(stderr).toContain('origin/none')
  })
})
