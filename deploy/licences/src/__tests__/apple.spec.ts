import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The Apple apps are built and checked on a Mac (apps/apple/bin/check). That their wrapper of the
// core still builds with the core's crates can be read off its lock file on any machine.
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const read = (file: string) => readFileSync(join(root, file), 'utf8')

/** The packages of a Cargo.lock: each with its versions and what it needs. */
function packages(lock: string): Map<string, { versions: string[]; needs: string[] }> {
  const all = new Map<string, { versions: string[]; needs: string[] }>()
  for (const entry of lock.split('[[package]]\n').slice(1)) {
    const name = /^name = "([^"]+)"$/m.exec(entry)![1]!
    const one = all.get(name) ?? { versions: [], needs: [] }
    one.versions.push(/^version = "([^"]+)"$/m.exec(entry)![1]!)
    one.needs.push(...[.../^dependencies = \[\n([^\]]*)\]/m.exec(entry)?.[1]?.matchAll(/^ "([^" ]+)/gm) ?? []].map((need) => need[1]!))
    all.set(name, one)
  }
  return all
}

describe("the lock file of the Apple apps' wrapper of the core", () => {
  const ours = packages(read('packages/core/Cargo.lock'))
  const wrapper = packages(read('apps/apple/core/Cargo.lock'))

  it('knows every crate the core needs: `cargo build --locked` in apps/apple/core refuses otherwise', () => {
    const named = /^\[dependencies\]\n([\s\S]*?)\n\[/m.exec(read('packages/core/Cargo.toml'))![1]!
    const needs = [...named.matchAll(/^([\w-]+) = /gm)].map((one) => one[1]!)
    expect(needs).toContain('serde_json')
    expect(wrapper.get('drillgram-core')!.needs.sort()).toEqual(needs.sort())
  })

  it("takes them in the core's versions, whose licence texts the app shows", () => {
    const others = [...wrapper].filter(([name]) => name !== 'drillgram-apple-core')
    expect(others.length).toBeGreaterThan(15)
    expect(others.map(([name, { versions }]) => [name, versions])).toEqual(others.map(([name]) => [name, ours.get(name)?.versions]))
  })
})
