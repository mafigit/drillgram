import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../cli.ts', import.meta.url))
const folder = 'apps/server/internal/store/migrations'
const repos: string[] = []

/** A repository of its own, with a first commit. */
function repository(): string {
  const root = mkdtempSync(join(tmpdir(), 'drillgram-migrations-'))
  repos.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  git('config', 'commit.gpgsign', 'false')
  commit(root, { 'README.md': 'A server.\n' })
  return root
}

/** A commit that writes these files (null deletes one), and its id. */
function commit(root: string, files: Record<string, string | null>): string {
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file)
    if (text === null) rmSync(path)
    else {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, text)
    }
  }
  execFileSync('git', ['add', '-A'], { cwd: root })
  execFileSync('git', ['commit', '-q', '-m', 'A change'], { cwd: root })
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
}

const check = (root: string, ...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' })
const migration = (name: string) => `${folder}/${name}`

afterEach(() => {
  for (const root of repos.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('the migrations check', () => {
  it('passes a commit that adds a migration after those of its base', () => {
    const root = repository()
    const base = commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    commit(root, { [migration('0002_marks.sql')]: 'CREATE TABLE marks (id int);\n' })
    const run = check(root, base)
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
  })

  it('fails a commit that changes a migration of its base, and says which', () => {
    const root = repository()
    const base = commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int, name text);\n' })
    const run = check(root, base)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('0001_users.sql')
  })

  it('fails a migration renamed, as one deleted and one that sorts before another', () => {
    const root = repository()
    const base = commit(root, {
      [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n',
      [migration('0002_marks.sql')]: 'CREATE TABLE marks (id int);\n',
    })
    commit(root, { [migration('0001_users.sql')]: null, [migration('0001_people.sql')]: 'CREATE TABLE users (id int);\n' })
    const run = check(root, base)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('0001_users.sql')
    expect(run.stderr).toContain('0001_people.sql')
  })

  it('checks the commit it is given, not HEAD', () => {
    const root = repository()
    const base = commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    const good = commit(root, { [migration('0002_marks.sql')]: 'CREATE TABLE marks (id int);\n' })
    commit(root, { [migration('0001_users.sql')]: 'DROP TABLE users;\n' })
    expect(check(root, base, good).status).toBe(0)
    expect(check(root, base).status).toBe(1)
  })

  it('passes a branch that main has moved ahead of with a migration of its own', () => {
    const root = repository()
    commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    execFileSync('git', ['switch', '-q', '-c', 'work'], { cwd: root })
    commit(root, { 'README.md': 'A server with marks.\n' })
    execFileSync('git', ['switch', '-q', 'main'], { cwd: root })
    const main = commit(root, { [migration('0002_marks.sql')]: 'CREATE TABLE marks (id int);\n' })
    execFileSync('git', ['switch', '-q', 'work'], { cwd: root })
    const run = check(root, main)
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
  })

  it('fails a branch that adds a migration before one main has gained since it began', () => {
    const root = repository()
    commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    execFileSync('git', ['switch', '-q', '-c', 'work'], { cwd: root })
    commit(root, { [migration('0002_a.sql')]: 'CREATE TABLE a (id int);\n' })
    execFileSync('git', ['switch', '-q', 'main'], { cwd: root })
    const main = commit(root, { [migration('0002_marks.sql')]: 'CREATE TABLE marks (id int);\n' })
    execFileSync('git', ['switch', '-q', 'work'], { cwd: root })
    const run = check(root, main)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('0002_a.sql')
  })

  it('ignores what changes outside the folder of the migrations', () => {
    const root = repository()
    const base = commit(root, { [migration('0001_users.sql')]: 'CREATE TABLE users (id int);\n' })
    commit(root, { 'README.md': 'Another server.\n' })
    expect(check(root, base).status).toBe(0)
  })

  it('says so, and fails, when it does not know the base', () => {
    const root = repository()
    const run = check(root, '0123456789abcdef0123456789abcdef01234567')
    expect(run.status).toBe(2)
    expect(run.stderr).toContain('0123456789abcdef0123456789abcdef01234567')
  })
})
