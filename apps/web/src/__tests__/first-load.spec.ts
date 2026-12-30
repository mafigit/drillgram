import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// What the page loads before a workspace opens (J72): the modules the app's entry and the page of a
// workspace (the route loads it) import, and theirs, as written (`import … from`, `export … from`),
// not those they import when they need them (`import()`, an agent's tools) nor those of workers.
// The OCL parser (Chevrotain, UML 10/15) and what reads and writes the formats of other tools (J195) are
// loaded when they are needed: a constraint's form, the hints' worker, an agent's check, the File menu.
//
// The model's index names all of the model. The build takes of it what is asked for by name and what that
// needs, as the model's package.json says which of its files do something by being loaded (`sideEffects`):
// so does this.

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MODEL = resolve(WEB, '../../packages/model')
const model = JSON.parse(readFileSync(join(MODEL, 'package.json'), 'utf8')) as { exports: Record<string, string>; sideEffects: string[] }
const DOES_SOMETHING = new Set(model.sideEffects.map((file) => join(MODEL, file)))
/** The files that only name what others have. */
const INDEXES = new Set(['src/index.ts', 'src/uml/index.ts', 'src/sysml/index.ts', 'src/tutorial/index.ts'].map((file) => join(MODEL, file)))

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

/** The files a file names what it exports from (`export … from`), each with the names, `undefined` for all it has. */
const namedFrom = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(/^export\s+(?!type\s)(?:\*|\{([^}]*)\})\s+from\s+['"]([^'"]+)['"]/gm)].map(([, names, from]) => ({
    file: (resolved(from!, file) as { file: string }).file,
    names: names?.split(',').map((name) => name.trim()),
  }))

/** The file of the model that has what an index names so. */
function whereIs(name: string, index: string): string | undefined {
  for (const { file, names } of namedFrom(index)) {
    if (names) {
      if (names.includes(name)) return file
    } else if (INDEXES.has(file)) {
      const found = whereIs(name, file)
      if (found) return found
    } else if (new RegExp(`^export (?:async )?(?:const|let|function\\*?|class|abstract class) ${name}\\b|^export \\{[^}]*\\b${name}\\b[^}]*\\}`, 'm').test(readFileSync(file, 'utf8'))) return file
  }
  return undefined
}

/** What an index brings where these names are asked of it: the files that have them, and those that do something by being loaded. */
function broughtBy(index: string, names: readonly string[]): string[] {
  const loud = (of: string): string[] => namedFrom(of).flatMap(({ file }) => (INDEXES.has(file) ? loud(file) : DOES_SOMETHING.has(file) ? [file] : []))
  return [
    ...loud(index),
    ...names.map((name) => {
      const file = whereIs(name, index)
      if (!file) throw new Error(`Nothing the model's index names has ${name}`)
      return file
    }),
  ]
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
    for (const found of text.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:([^'"`;]*?)\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const target = resolved(found[2]!, file)
      if ('package' in target) packages.add(target.package)
      else if (INDEXES.has(target.file)) {
        const names = /^\{([^}]*)\}$/.exec(found[1]?.trim() ?? '')?.[1]
        if (names === undefined) throw new Error(`${file} asks for all of the model at once`)
        todo.push(...broughtBy(target.file, names.split(',').map((name) => name.trim().replace(/ as .*/s, '')).filter((name) => name !== '' && !name.startsWith('type '))))
      }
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
    expect(named('packages/model/src/diagram/workspace.ts')).toBe(true)
    // Loaded for what it does, though nothing asks for it by name.
    expect(named('packages/model/src/diagram/hints.ts')).toBe(true)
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

describe('working together under a link (J19)', () => {
  it('is no part of what a workspace opens with but for what the editor shows of it: the rest comes with "Start sharing"', () => {
    const { files } = firstLoad(join(WEB, 'src/main.ts'), join(WEB, 'src/pages/WorkspacePage.vue'))
    const link = [...files].map((file) => file.slice(WEB.length + 1)).filter((file) => /^src\/collab\/(?:s[ah]|session)/.test(file)).sort()
    expect(link).toEqual(['src/collab/said.ts', 'src/collab/sharingArriving.ts', 'src/collab/shown.ts'])
  })
})

describe('the lesson of a course (J118)', () => {
  it('is no part of what a workspace opens with, nor of Home, but for where it is shown: its panel and what runs its steps come with the course', () => {
    const { files } = firstLoad(join(WEB, 'src/main.ts'), join(WEB, 'src/pages/WorkspacePage.vue'), join(WEB, 'src/pages/HomePage.vue'))
    const lesson = [...files].map((file) => file.slice(WEB.length + 1)).filter((file) => /esson/.test(file)).sort()
    expect(lesson).toEqual(['src/components/tutorial/LessonColumn.vue', 'src/composables/useLesson.ts', 'src/lib/lessonArriving.ts', 'src/lib/lessonPanelArriving.ts'])
    const engine = [...files].filter((file) => /packages\/model\/src\/tutorial\/(?:checks|match|progress|quiz|solve)\.ts$/.test(file))
    expect(engine).toEqual([])
  })
})

describe('"Sync with git…" (J199)', () => {
  it('is no part of what a workspace opens with but for its frame: its forms come with the File menu', () => {
    const { files } = firstLoad(join(WEB, 'src/pages/WorkspacePage.vue'))
    const git = [...files].map((file) => file.slice(WEB.length + 1)).filter((file) => /git/i.test(file)).sort()
    expect(git).toEqual(['src/components/SyncGitDialog.vue', 'src/composables/useGitSync.ts', 'src/lib/gitDialogArriving.ts'])
  })
})

describe('the formats of other tools', () => {
  const loaded = firstLoad(join(WEB, 'src/main.ts'), join(WEB, 'src/pages/WorkspacePage.vue'))
  const later = firstLoad(join(WEB, 'src/lib/otherFormats.ts'))
  const ofModel = (files: Set<string>) => [...files].filter((file) => file.startsWith(MODEL)).map((file) => file.slice(MODEL.length + 1))
  /** What reads or writes one of them, by the names the model gives such files. */
  const FORMAT = /\/(?:mermaid\w*|d2\w*|plantuml(?!Notations)\w*|xmi\w*|excalidraw|drawio\w*|drawnParts|flowchart|compose|miro\w*|llmText|inflate|format)\.ts$/

  it('are no part of what a workspace opens with (J195)', () => {
    expect(ofModel(loaded.files).filter((file) => FORMAT.test(file))).toEqual([])
    expect(loaded.packages.has('yaml')).toBe(false)
    expect([...loaded.files].filter((file) => /lib\/(?:otherFormats|pastedKind)\.ts$|session\/(?:imports|editor)\.ts$|export\/text\.ts$/.test(file))).toEqual([])
  })

  it('come together, with the File menu', () => {
    for (const file of ['diagram/mermaid', 'diagram/mermaidC4Read', 'diagram/d2', 'diagram/plantuml', 'diagram/xmi', 'diagram/excalidraw', 'diagram/drawio', 'diagram/flowchart', 'diagram/compose', 'diagram/miro', 'diagram/miroPdf', 'diagram/llmText'])
      expect(ofModel(later.files)).toContain(`src/${file}.ts`)
    expect(later.packages.has('yaml')).toBe(true)
  })

  it('leave the page the packages it has, and no other: one more is a choice to make here', () => {
    expect([...loaded.packages].filter((name) => !/^virtual:|\.css(?:\?raw)?$/.test(name)).sort()).toEqual([
      '@drillgram/core',
      '@github/markdown-toolbar-element',
      '@lucide/vue',
      '@vueuse/core',
      'class-variance-authority',
      'cn',
      'markdown-it',
      'reka-ui',
      'tidy-layout',
      'vue',
      'vue-router',
    ])
  })
})

describe("what of the model does something by being loaded", () => {
  it('is what its package.json names, no more and no less: the build leaves out any other file nothing asks for', () => {
    const loud = readdirSync(join(MODEL, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__') && !file.includes('testing/'))
      // A call, or an assignment to what another file has, that stands by itself at the top of the file.
      .filter((file) => /^[A-Za-z_][\w.]*(?:\[[^\]]*\])?(?:\(| = )/m.test(readFileSync(join(MODEL, 'src', file), 'utf8')))
      .map((file) => `./src/${file}`)
    expect([...model.sideEffects].sort()).toEqual(loud.sort())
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
