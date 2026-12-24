import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// On GitHub one job compiles the layers of the check's image, and only where the cache does not have them yet: it
// asks for them by `bin/ci-check image-key`, one word for what they are made from.
const source = fileURLToPath(new URL('../../../../', import.meta.url))
const DOCKERFILE = 'apps/web/e2e/Dockerfile'
let root: string

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
function write(file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
  git('add', file)
}
/** The layout engine is a repository of its own: what git has of it is the commit it points at. */
const engineAt = (digit: string) => git('update-index', '--add', '--cacheinfo', `160000,${digit.repeat(40)},packages/layout`)
const ask = () => spawnSync('bash', ['bin/ci-check', 'image-key'], { cwd: root, encoding: 'utf8' })
function key() {
  const { status, stdout, stderr } = ask()
  expect(status, stderr).toBe(0)
  expect(stdout).toMatch(/^[0-9a-f]{16}\n$/)
  return stdout
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drillgram-image-'))
  git('init', '-q')
  mkdirSync(join(root, 'bin'))
  copyFileSync(join(source, 'bin/ci-check'), join(root, 'bin/ci-check'))
  write(DOCKERFILE, 'FROM rust AS core\nCOPY packages/layout/src /src/packages/layout/src\nCOPY core/Cargo.toml core/Cargo.lock ./\nCOPY core/src src\nRUN cargo test\nFROM web\nCOPY package.json ./\nCOPY . .\nCOPY --from=core /pkg pkg\n')
  for (const file of ['.dockerignore', 'core/Cargo.toml', 'core/Cargo.lock', 'core/src/lib.rs', 'core/README.md', 'package.json', 'web/main.ts']) write(file, 'A\n')
  engineAt('1')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the layers of the image of the check', () => {
  it('have the same name as long as nothing they are made from changes', () => {
    const before = key()
    write('web/main.ts', 'B\n')
    write('core/README.md', 'B\n')
    write('web/new.ts', 'A\n')
    expect(key()).toBe(before)
  })

  it('have another for each thing that is copied in for them, for the engine at another commit, and for another way to build them', () => {
    const names = [key()]
    for (const file of ['core/src/lib.rs', 'core/src/more.rs', 'core/Cargo.lock', 'package.json', '.dockerignore']) {
      write(file, 'B\n')
      names.push(key())
    }
    engineAt('2')
    names.push(key())
    write(DOCKERFILE, readFileSync(join(root, DOCKERFILE), 'utf8').replace('cargo test', 'cargo test --locked'))
    names.push(key())
    expect(new Set(names).size).toBe(names.length)
    // As it was: the name it had, by which the cache still has them.
    write('core/src/more.rs', 'C\n')
    const other = key()
    write('core/src/more.rs', 'B\n')
    expect(other).not.toBe(names.at(-1))
    expect(key()).toBe(names.at(-1))
  })

  it('have none where git does not have what is copied in: no word that would fit two images', () => {
    write(DOCKERFILE, 'FROM web\nCOPY nowhere ./\nCOPY . .\n')
    const { status, stdout } = ask()
    expect(status).not.toBe(0)
    expect(stdout).toBe('')
  })

  it('are named by all the Dockerfile of the check copies in: each on one line, as it is read', () => {
    const lines = readFileSync(join(source, DOCKERFILE), 'utf8').split('\n')
    const before = lines.slice(0, lines.indexOf('COPY . .'))
    expect(before.length).toBeGreaterThan(20)
    for (const line of before.filter((line) => /^\s*(COPY|ADD)\b/i.test(line))) expect(line).toMatch(/^COPY (--from=\S+ )?[\w./-]+( [\w./-]+)+$/)
  })

  it('are made on GitHub before any other job, which takes them by that name', () => {
    const workflow = readFileSync(join(source, '.github/workflows/ci.yml'), 'utf8')
    expect(workflow).toMatch(/^  ci-check:\n    needs: image$/m)
    expect(workflow).toContain('DRILLGRAM_BUILD_CACHE_TO: type=gha,scope=check-${{ steps.ask.outputs.key }},')
    expect(workflow).toContain("format('type=gha,scope=check-{0} type=gha,scope=check', needs.image.outputs.key)")
    expect(workflow).toContain('-f key="index-check-$key-"')
  })
})
