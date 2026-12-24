import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CANVASES, TODAYS_CANVAS } from '../../../e2e/support/canvas'

// A journey asks for what a person sees, by its role and name or through the page object, not for
// a class of the canvas that shows it: the same journeys are played on another canvas (#119). The
// parts of a canvas are named in e2e/support/canvas.ts alone (docs/agents/testing.md).
const e2e = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'e2e')
const PARTS = 'support/canvas.ts'

/** The lines that may name a part of the canvas, each with the reason. */
const EXCEPTIONS = [
  {
    file: 'j192-looking-around-a-diagram.spec.ts',
    line: "await expect(page.locator('.vue-flow')).toHaveCount(painted ? 0 : 1)",
    why: 'The journey is played on both canvases of the viewer, and asks once whether it is on the one it means to be on.',
  },
  {
    file: 'support/asked.ts',
    line: "export const ON_VUE_FLOW = 'vue-flow'",
    why: 'The name of the project that plays on it, not a part of it.',
  },
]

/** The classes and ids the canvases are made of; and the attributes that are parts of their own, by which nothing else asks. */
const ATTRIBUTES = [...new Set(CANVASES.flatMap((parts) => Object.values(parts)).flatMap((part) => [...part.matchAll(/^\[(data-[\w-]+)\]$/g)].map(([, name]) => name!)))]
const NAMES = [...new Set(CANVASES.flatMap((parts) => Object.values(parts)).flatMap((part) => [...part.matchAll(/[.#]([a-z][\w-]*)/g)].map(([, name]) => name!)))]

type File = { name: string; text: string }

/** The lines that name a part of the canvas by its class: one of Vue Flow, one of the list, or the class of what is selected; or by an attribute that is a part. */
function byClass(files: File[], names = NAMES): { file: string; at: number; line: string }[] {
  const part = new RegExp(`vue-flow|${ATTRIBUTES.map((name) => `\\[${name}\\]|`).join('')}[.#](${names.join('|')})(?![\\w-])|toHaveClass\\(.*(?:\\\\b|\\b)${TODAYS_CANVAS.selected}(?![\\w-])|contains\\(['"](${names.join('|')}|${TODAYS_CANVAS.selected})['"]\\)`)
  return files.flatMap(({ name, text }) => text.split('\n').flatMap((line, at) => (part.test(line) ? [{ file: name, at: at + 1, line: line.trim() }] : [])))
}

const files: File[] = readdirSync(e2e, { recursive: true, encoding: 'utf8' })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => name.endsWith('.ts') && name !== PARTS)
  .map((name) => ({ name, text: readFileSync(join(e2e, name), 'utf8') }))

describe('the journeys ask by meaning', () => {
  it('finds a line that asks by a class of the canvas, however it asks', () => {
    const asks = [
      "page.locator('.vue-flow__node')",
      "document.querySelector('.object-card')",
      "card.locator('.card-text strong')",
      "await expect(card).toHaveClass(/selected/)",
      "await expect(card).not.toHaveClass(/\\bselected\\b/)",
      "el.classList.contains('selected')",
      "card.locator('[data-card-name]')",
    ]
    const fine = ["editor.shapeOf(card)", "await expect(page.locator('html')).toHaveClass(/dark/)", "entry('Group').locator('.card-group')", "editor.selectedCard('Shop')", 'select.selectedOptions[0]!.text']
    expect(byClass([{ name: 'a.spec.ts', text: [...asks, ...fine].join('\n') }]).map(({ line }) => line)).toEqual(asks)
  })

  it('reads the journeys and their page objects', () => {
    const names = files.map(({ name }) => name)
    expect(names).toContain('pages/editor.ts')
    expect(names.filter((name) => name.endsWith('.spec.ts')).length).toBeGreaterThan(150)
    expect(NAMES).toContain('object-card')
    expect(ATTRIBUTES).toEqual(['data-card-name'])
  })

  it('names a part of the canvas in one place, but for the exceptions', () => {
    const excepted = (found: { file: string; line: string }) => EXCEPTIONS.some(({ file, line }) => file === found.file && line === found.line)
    expect(byClass(files).filter((found) => !excepted(found)).map(({ file, at, line }) => `${file}:${at} ${line}`), `Ask through the page object; what the canvas is made of is said in e2e/${PARTS}`).toEqual([])
  })

  it('names no part of a canvas that the app does not have', () => {
    const src = join(e2e, '..', 'src')
    const app = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(vue|css|ts)$/.test(name) && !name.includes('__tests__')).map((name) => readFileSync(join(src, name), 'utf8')).join('\n')
    // Vue Flow's classes are its own.
    expect(NAMES.filter((name) => !name.startsWith('vue-flow') && !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(app))).toEqual([])
    expect(NAMES).toContain('canvas-card')
  })

  it('has no exception that is not needed any more', () => {
    const found = byClass(files)
    expect(EXCEPTIONS.filter(({ file, line }) => !found.some((one) => one.file === file && one.line === line))).toEqual([])
  })
})
