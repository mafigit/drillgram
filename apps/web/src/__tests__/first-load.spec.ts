import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// What the page loads before a workspace opens (J72): the modules the app's entry and the page of a
// workspace (the route loads it) import, and theirs, as written (`import … from`, `export … from`),
// not those they import when they need them (`import()`, an agent's tools) nor those of workers.
// The OCL parser (Chevrotain, UML 10/15) and the reading of XMI (fast-xml-parser, #37) are loaded
// when they are needed: a constraint's form, the hints' worker, an agent's check, an import of XMI.

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MODEL = resolve(WEB, '../../packages/model')
const model = JSON.parse(readFileSync(join(MODEL, 'package.json'), 'utf8')) as { exports: Record<string, string> }

/** The file a specifier names from a file, or the package's name for one outside the workspace. */
function resolved(specifier: string, from: string): { file: string } | { package: string } {
  if (specifier === '@drillgram/model' || specifier.startsWith('@drillgram/model/')) {
    const entry = model.exports[`.${specifier.slice('@drillgram/model'.length)}`]
    if (!entry) throw new Error(`@drillgram/model exports no ${specifier}`)
    return { file: join(MODEL, entry) }
  }
  const base = specifier.startsWith('@/') ? join(WEB, 'src', specifier.slice(2)) : specifier.startsWith('.') ? resolve(dirname(from), specifier) : undefined
  if (base === undefined) return { package: specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]! }
  for (const file of [base, `${base}.ts`, `${base}.vue`, join(base, 'index.ts')]) if (existsSync(file) && !file.endsWith('/')) if (/\.(ts|vue|js)$/.test(file)) return { file }
  return { package: specifier }
}

/** Every file and package the entry imports as written, and what they import so. */
function firstLoad(...entries: string[]): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>()
  const packages = new Set<string>()
  const todo = [...entries]
  while (todo.length > 0) {
    const file = todo.pop()!
    if (files.has(file)) continue
    files.add(file)
    const text = readFileSync(file, 'utf8')
    // A static import or re-export that brings code: not `import type`, not `export type`.
    for (const found of text.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const target = resolved(found[1]!, file)
      if ('package' in target) packages.add(target.package)
      else if (!target.file.endsWith('.css')) todo.push(target.file)
    }
  }
  return { files, packages }
}

describe('what the page loads before a workspace opens', () => {
  const loaded = firstLoad(join(WEB, 'src/main.ts'), join(WEB, 'src/pages/WorkspacePage.vue'))
  const named = (path: string) => [...loaded.files].some((file) => file.endsWith(path))

  it('reaches the editor and the model at all', () => {
    expect(named('components/DiagramEditor.vue')).toBe(true)
    expect(named('packages/model/src/index.ts')).toBe(true)
  })

  it('has no OCL parser: Chevrotain and the parser come when a constraint needs them', () => {
    expect(loaded.packages.has('chevrotain')).toBe(false)
    expect(named('uml/ocl.ts')).toBe(false)
    expect(named('uml/oclCheck.ts')).toBe(false)
  })

  it('has no reader of XMI: fast-xml-parser and the reader come with an import of XMI', () => {
    expect(loaded.packages.has('fast-xml-parser')).toBe(false)
    expect(named('uml/xmiRead.ts')).toBe(false)
  })

  it('has no SysML v2 parser nor its editor: they come with an import or an export of SysML v2, in a worker', () => {
    expect(named('sysml/text/parser.ts')).toBe(false)
    expect(named('sysml/text/editor.ts')).toBe(false)
    expect(named('sysml/text/export.ts')).toBe(false)
  })
})

describe("what the hints' worker loads when it starts", () => {
  // It starts with the first workspace that opens, beside it: OCL's parser only once a workspace
  // has a constraint, so that a workspace without one opens as fast as before UML 10/15.
  const loaded = firstLoad(join(WEB, 'src/workers/hints.worker.ts'))

  it('has the rules of the hints, without the OCL parser', () => {
    expect([...loaded.files].some((file) => file.endsWith('diagram/hints.ts'))).toBe(true)
    expect(loaded.packages.has('chevrotain')).toBe(false)
    expect([...loaded.files].some((file) => file.endsWith('uml/ocl.ts'))).toBe(false)
  })
})
