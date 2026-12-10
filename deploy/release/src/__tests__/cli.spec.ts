import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../cli.ts', import.meta.url))
const repos: string[] = []

/** A repository of its own, with a first commit. */
function repository(): string {
  const root = mkdtempSync(join(tmpdir(), 'drillgram-release-'))
  repos.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'tag.gpgsign', 'false')
  commit(root, 'chore: Begin', 'README.md')
  return root
}

/** A commit with this message that changes these files. */
function commit(root: string, message: string, ...files: string[]) {
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), `${message}\n`, { flag: 'a' })
  }
  execFileSync('git', ['add', '-A'], { cwd: root })
  execFileSync('git', ['commit', '-q', '-m', message], { cwd: root })
}

const tag = (root: string, name: string) => execFileSync('git', ['tag', name], { cwd: root })
const next = (root: string, ...args: string[]) => execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' }).trim()

afterEach(() => {
  for (const root of repos.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('the next release', () => {
  it('counts from the last helm-v tag when it is given no prefix, as the Helm workflow asks', () => {
    const root = repository()
    tag(root, 'helm-v0.3.0')
    tag(root, 'viewer-v0.9.0')
    commit(root, 'fix: Keep the frame clear', 'apps/web/src/a.ts')
    expect(next(root)).toBe('0.3.1')
  })

  it('counts from the last tag of the prefix it is given', () => {
    const root = repository()
    tag(root, 'helm-v0.3.0')
    tag(root, 'viewer-v0.1.1')
    commit(root, 'feat: Draw a lifeline', 'apps/web/src/a.ts')
    expect(next(root, 'viewer-v')).toBe('0.2.0')
  })

  it('counts only the commits that change the paths it is given', () => {
    const root = repository()
    tag(root, 'viewer-v0.1.1')
    commit(root, 'feat: Spaces on the server', 'apps/server/spaces.go')
    expect(next(root, 'viewer-v', '--', 'apps/web', 'packages')).toBe('')
    commit(root, 'fix: Keep the frame clear', 'packages/model/frame.ts')
    expect(next(root, 'viewer-v', '--', 'apps/web', 'packages')).toBe('0.1.2')
  })

  it('leaves out what a path excludes', () => {
    const root = repository()
    tag(root, 'viewer-v0.1.1')
    commit(root, 'feat: A journey of its own', 'apps/web/e2e/j1.spec.ts')
    expect(next(root, 'viewer-v', '--', 'apps/web', ':(exclude)apps/web/e2e')).toBe('')
  })

  it('counts every commit from 0.0.0 when there is no tag of the prefix yet', () => {
    const root = repository()
    tag(root, 'helm-v0.3.0')
    commit(root, 'feat: The viewer', 'packages/viewer/package.json')
    expect(next(root, 'viewer-v')).toBe('0.1.0')
  })
})
