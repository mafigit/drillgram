// bin/overlap-check end to end, on made-up texts in a folder of its own.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const bin = fileURLToPath(new URL('../../../../bin/overlap-check', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'overlap-check-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function file(name: string, text: string): string {
  const path = join(dir, name)
  writeFileSync(path, text)
  return path
}

function run(...args: string[]) {
  const done = spawnSync(bin, args, { encoding: 'utf8' })
  return { status: done.status, out: done.stdout, err: done.stderr }
}

const reference = file('orchard.txt', 'Every autumn the orchard opens its gates and families pick apples until the baskets are too heavy to carry home.\n')
const denylist = file('deny.txt', '# made up\nheavy baskets\n')

describe('bin/overlap-check', () => {
  it('passes a file that shares nothing', () => {
    const clean = file('clean.md', '# Picking day\n\nPeople come in October to gather fruit.\n')
    const done = run(reference, '--denylist', denylist, '--', clean)
    expect(done.status).toBe(0)
    expect(done.out).toBe('')
    expect(done.err).toContain('overlap-check: OK')
  })

  it('names the file, line, length and reference of a shared run, and the phrase of a denylist hit, and fails', () => {
    const copied = file('copied.md', '# Picking day\n\nIn October families pick apples until the baskets are too heavy, they say.\nThe heavy baskets wait by the gate.\n')
    const done = run(reference, '--denylist', denylist, '--', copied)
    expect(done.status).toBe(1)
    expect(done.out.trim().split('\n')).toEqual([
      `${copied}:3: 9 words shared with orchard.txt: families pick apples until the baskets are too heavy`,
      `${copied}:4: denylisted phrase: heavy baskets`,
    ])
    expect(done.err).toContain('overlap-check: 2 hits')
  })

  it('says how to call it when called wrong', () => {
    const done = run(reference)
    expect(done.status).toBe(2)
    expect(done.err).toContain('overlap-check <reference.txt…> [--denylist file] -- <files…>')
  })

  it('says which file it cannot read', () => {
    const done = run(join(dir, 'missing.txt'), '--', reference)
    expect(done.status).toBe(2)
    expect(done.err).toContain('missing.txt')
  })
})
