import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// What a view shows is plain functions of the workspace (#112): no Vue, no component, no page, so
// that the core in Rust can be checked against them and do the same. That holds for every module of
// the app a file of the scene reaches, wherever it lives; packages (`@drillgram/model`) are plain.
const HERE = join(process.cwd(), 'src/scene')
const VUE = (from: string) => from === 'vue' || from.startsWith('@vue') || from.startsWith('@vueuse') || from.startsWith('@xyflow') || from.endsWith('.vue')

/** The file a relative import names. */
function fileOf(from: string, importer: string): string {
  const base = resolve(dirname(importer), from)
  return [`${base}.ts`, join(base, 'index.ts'), base].find((file) => existsSync(file) && file.endsWith('.ts'))!
}

describe('the scene', () => {
  it('reaches nothing of Vue, of a component or of the page', () => {
    const start = readdirSync(HERE).filter((name) => name.endsWith('.ts')).map((name) => join(HERE, name))
    expect(start.length).toBeGreaterThan(0)
    const seen = new Set<string>()
    const found: string[] = []
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      for (const match of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
        const from = match[1]!
        if (VUE(from) || from.startsWith('@/')) found.push(`${file.slice(HERE.length - 9)}: ${from}`)
        else if (from.startsWith('.')) visit(fileOf(from, file))
      }
    }
    start.forEach(visit)
    expect(found).toEqual([])
  })
})
