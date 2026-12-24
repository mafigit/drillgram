import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CANVAS } from '../../../e2e/support/canvas'

// A journey asks for what a person sees, by its role and name or through the page object, not for
// a class of the canvas that shows it: a journey stays as it is where the canvas is made another way
// (#119). The parts of the canvas are named in e2e/support/canvas.ts alone (docs/agents/testing.md).
const e2e = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'e2e')
const PARTS = 'support/canvas.ts'

/** The classes the canvas is made of; and the attributes that are parts of their own, by which nothing else asks. */
const PARTS_OF_IT = Object.values(CANVAS)
const ATTRIBUTES = [...new Set(PARTS_OF_IT.flatMap((part) => [...part.matchAll(/^\[(data-[\w-]+)\](?=:not|$)/g)].map(([, name]) => name!)))]
const NAMES = [...new Set(PARTS_OF_IT.flatMap((part) => [...part.matchAll(/[.#]([a-z][\w-]*)/g)].map(([, name]) => name!)))]

type File = { name: string; text: string }

/** The lines that name a part of the canvas by its class, one of the list or that of what is selected; or by an attribute that is a part. */
function byClass(files: File[], names = NAMES): { file: string; at: number; line: string }[] {
  const part = new RegExp(`${ATTRIBUTES.map((name) => `\\[${name}\\]|`).join('')}[.#](${names.join('|')})(?![\\w-])|toHaveClass\\(.*(?:\\\\b|\\b)${CANVAS.selected}(?![\\w-])|contains\\(['"](${names.join('|')}|${CANVAS.selected})['"]\\)`)
  return files.flatMap(({ name, text }) => text.split('\n').flatMap((line, at) => (part.test(line) ? [{ file: name, at: at + 1, line: line.trim() }] : [])))
}

const files: File[] = readdirSync(e2e, { recursive: true, encoding: 'utf8' })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => name.endsWith('.ts') && name !== PARTS)
  .map((name) => ({ name, text: readFileSync(join(e2e, name), 'utf8') }))

describe('the journeys ask by meaning', () => {
  it('finds a line that asks by a class of the canvas, however it asks', () => {
    const asks = [
      "page.locator('.canvas-line')",
      "document.querySelector('.canvas-card')",
      "card.locator('.canvas-text strong')",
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
    expect(NAMES).toContain('canvas-card')
    expect(ATTRIBUTES).toEqual(['data-card-name'])
  })

  it('names a part of the canvas in one place', () => {
    expect(byClass(files).map(({ file, at, line }) => `${file}:${at} ${line}`), `Ask through the page object; what the canvas is made of is said in e2e/${PARTS}`).toEqual([])
  })

  it('names no part of a canvas that the app does not have', () => {
    const src = join(e2e, '..', 'src')
    const app = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(vue|css|ts)$/.test(name) && !name.includes('__tests__')).map((name) => readFileSync(join(src, name), 'utf8')).join('\n')
    expect(NAMES.filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(app))).toEqual([])
  })
})
