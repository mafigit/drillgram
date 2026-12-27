import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CANVAS } from '../../../e2e/support/canvas'

// A journey asks for what a person sees, by its role and name or through the page object, not for
// a class of the canvas that shows it: a journey stays as it is where the canvas is made another way
// (#119). The parts of the canvas are named in e2e/support/canvas.ts alone (docs/agents/testing.md).
// Nor for a class of anything else on the page: it says how a thing looks today, not what it is.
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

/** What takes a selector, or a class: how a test, and the page it runs in, find an element. */
const TAKES_SELECTOR = new Set(['locator', 'frameLocator', 'waitForSelector', '$', '$$', '$eval', '$$eval', 'querySelector', 'querySelectorAll', 'closest', 'matches'])
/** A class in a selector, once what is in brackets or in quotes is out of it; or its attribute. */
const hasClass = (selector: string) => /\[\s*class\b/.test(selector) || /\.-?[A-Za-z_]/.test(selector.replace(/\[[^\]]*\]|"[^"]*"|'[^']*'/g, ''))

/** The places that find an element by any class at all, written there or in a constant of the file. */
function byAnyClass(files: File[]): { file: string; at: number; line: string }[] {
  return files.flatMap(({ name, text }) => {
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest)
    const constants = new Map<string, ts.Expression>()
    const calls: { of: ts.PropertyAccessExpression; given: ts.Expression }[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) constants.set(node.name.text, node.initializer)
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.arguments[0]) calls.push({ of: node.expression, given: node.arguments[0] })
      ts.forEachChild(node, visit)
    }
    visit(source)
    /** The text of a selector as far as it is written in the file; what is put in from elsewhere is left out. */
    const written = (given: ts.Expression): string => {
      if (ts.isStringLiteralLike(given)) return given.text
      if (ts.isTemplateExpression(given)) return given.head.text + given.templateSpans.map(({ literal }) => literal.text).join('')
      if (ts.isBinaryExpression(given)) return written(given.left) + written(given.right)
      const constant = ts.isIdentifier(given) ? constants.get(given.text) : undefined
      return constant && !ts.isIdentifier(constant) ? written(constant) : ''
    }
    return calls.flatMap(({ of, given }) => {
      const byName = of.name.text === 'getElementsByClassName' || (of.name.text === 'contains' && ts.isPropertyAccessExpression(of.expression) && of.expression.name.text === 'classList')
      if (!(byName ? written(given) !== '' : TAKES_SELECTOR.has(of.name.text) && hasClass(written(given)))) return []
      const { line } = source.getLineAndCharacterOfPosition(of.name.getStart(source))
      return [{ file: name, at: line + 1, line: text.split('\n')[line]!.trim() }]
    })
  })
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
    const fine = ["editor.shapeOf(card)", "await expect(page.locator('html')).toHaveClass(/dark/)", "editor.selectedCard('Shop')", 'select.selectedOptions[0]!.text']
    expect(byClass([{ name: 'a.spec.ts', text: [...asks, ...fine].join('\n') }]).map(({ line }) => line)).toEqual(asks)
  })

  it('finds a line that asks by any other class, however it asks', () => {
    const asks = [
      "entry('Group').locator('.card-group')",
      "editor.keyPanel.locator('svg.lucide-square-square')",
      "painting.locator('[data-of=frameLine].is-chosen')",
      "copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())",
      "document.querySelector<HTMLElement>('main > .side-panel')",
      "getComputedStyle(block.closest('.words') ?? block)",
      "page.locator(`[data-id=\"${id}\"] .hint`)",
      "page.locator('[class*=lucide]')",
      "entry.target.classList.contains('side-panel')",
      "document.getElementsByClassName('side-panel')",
      'page.locator(PANEL)',
      "page.locator('main ' + '.row')",
    ]
    const fine = [
      "const PANEL = '.side-panel'",
      "page.locator('#diagram-tools button:visible, [data-canvas-controls] button:visible')",
      "page.locator('a[href=\"https://example.org/a.b\"]')",
      "editor.key.locator('xpath=..')",
      'page.locator(`[data-piece="${piece.id}"][aria-label*=${JSON.stringify(`: ${label}`)}]`)',
      'this.canvas.locator(`${this.parts.card}.${this.parts.selected}`)',
      "this.canvas.locator(this.parts.card)",
      "this.matches(card) && !this.classList.contains(selected)",
      "page.getByText('shop.jar')",
      "await expect(page.locator('html')).toHaveClass(/dark/)",
    ]
    expect(byAnyClass([{ name: 'a.spec.ts', text: [...asks, ...fine].join('\n') }]).map(({ line }) => line)).toEqual(asks)
    // Written over several lines, it is said where it begins.
    expect(byAnyClass([{ name: 'a.spec.ts', text: "const row = page\n  .locator(\n    '.row',\n  )" }])).toEqual([{ file: 'a.spec.ts', at: 2, line: '.locator(' }])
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

  it('finds nothing by a class: by its role and name, its test id, or through the page object', () => {
    expect(byAnyClass(files).map(({ file, at, line }) => `${file}:${at} ${line}`)).toEqual([])
  })

  it('names no part of a canvas that the app does not have', () => {
    const src = join(e2e, '..', 'src')
    const app = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(vue|css|ts)$/.test(name) && !name.includes('__tests__')).map((name) => readFileSync(join(src, name), 'utf8')).join('\n')
    expect(NAMES.filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(app))).toEqual([])
  })
})
