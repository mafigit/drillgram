import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// What a view shows is plain functions of the workspace (#112): no Vue, no component, no page, so
// that the core in Rust can be checked against them and do the same.
const HERE = join(process.cwd(), 'src/scene')

describe('the scene', () => {
  it('imports nothing of Vue, of a component or of the page', () => {
    const files = readdirSync(HERE).filter((name) => name.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(0)
    const found = files.flatMap((name) =>
      [...readFileSync(join(HERE, name), 'utf8').matchAll(/from '([^']+)'/g)]
        .map((match) => match[1]!)
        .filter((from) => from === 'vue' || from.startsWith('@vue') || from.startsWith('@vueuse') || from.endsWith('.vue') || from.includes('/components/') || from.includes('/composables/'))
        .map((from) => `${name}: ${from}`),
    )
    expect(found).toEqual([])
  })
})
