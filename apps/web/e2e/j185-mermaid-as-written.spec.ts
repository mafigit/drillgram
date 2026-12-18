import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J185 A Mermaid diagram comes in as it is written: docs/journeys.md#j185-a-mermaid-diagram-comes-in-as-it-is-written

/** A made-up checkout as a flowchart: fills by a class and a style, a dotted arrow, one dashed in blue by its linkStyle, a click. */
const CHECKOUT = [
  '---',
  'title: Checkout',
  '---',
  'flowchart LR',
  '  classDef warn fill:#fca5a5',
  '  cart[Cart] -->|pays| pay([Pay]):::warn',
  '  pay -.-> mail[(Mail)]',
  '  cart --> mail',
  '  linkStyle 2 stroke:#2563eb,stroke-dasharray:4 4',
  '  style cart fill:#bbf7d0',
  '  click cart "https://example.org/cart"',
].join('\n')

/** A class diagram: a namespace round two classes, a note on its own. */
const ORDERING = ['classDiagram', '  namespace Ordering {', '    class Basket', '    class Item', '  }', '  Basket *-- Item', '  note "Prices include VAT"'].join('\n')

/** A state diagram: a note on a state. */
const DOOR = ['stateDiagram-v2', '  [*] --> Shut', '  Shut --> Ajar : push', '  note right of Ajar : Beeps after a minute'].join('\n')

async function importMermaid(page: Page, editor: { openImport: (format: 'Mermaid') => Promise<unknown> }, text: string) {
  await editor.openImport('Mermaid')
  await page.keyboard.insertText(text)
  await page.getByRole('dialog', { name: 'Import Mermaid' }).getByRole('button', { name: 'Import diagram' }).click()
}

async function closeReport(page: Page, says: string) {
  const report = page.getByRole('dialog', { name: 'Imported from Mermaid' })
  await expect(report).toContainText(says)
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('J185 A Mermaid flowchart comes in with its fills, dotted and dashed arrows, and says what it left out', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await importMermaid(page, editor, CHECKOUT)
  await closeReport(page, '3 boxes and 3 connections came in, laid out by Drillgram. Left out: the direction "LR" and 1 click action.')

  // Each node keeps its shape and its fill, the nearest of ours.
  await expect(editor.element('Cart').locator('[data-fill="green"]')).toHaveCount(1)
  await expect(editor.element('Pay').locator('[data-fill="red"]')).toHaveCount(1)
  await expect(editor.element('Pay').getByTestId('card-shape')).toHaveAttribute('data-shape', 'stadium')
  await expect(editor.element('Mail').getByTestId('card-shape')).toHaveAttribute('data-shape', 'cylinder')
  await expect(editor.element('Mail').locator('[data-fill]')).toHaveCount(0)

  // The arrows: with their text, dotted where drawn so, dashed and blue as the linkStyle says.
  await expect(editor.relationship('pays')).toHaveCount(1)
  await expect(editor.line('Pay to Mail')).toHaveAttribute('data-line', 'dotted')
  const toMail = editor.line('Cart to Mail')
  await expect(toMail).toHaveAttribute('data-line', 'dashed')
  await expect(toMail).toHaveAttribute('data-colour', 'blue')

  // One undo takes all of it back.
  await editor.undo()
  await expect(editor.element('Cart')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J185 A class diagram brings its namespace as a frame and its note as a sticky note; a state diagram its note on its state', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await importMermaid(page, editor, ORDERING)
  await closeReport(page, '3 boxes, 1 connection and 1 frame came in, laid out by Drillgram. Nothing was left out.')
  await expect(editor.group('Ordering')).toBeVisible()
  await expect(editor.element('Prices include VAT').getByTestId('card-shape')).toHaveAttribute('data-shape', 'stickyNote')

  await importMermaid(page, editor, DOOR)
  await closeReport(page, 'came in, laid out by Drillgram. Nothing was left out.')
  await expect(editor.element('Beeps after a minute').getByTestId('card-shape')).toHaveAttribute('data-shape', 'stickyNote')
  // Stuck on its state: it lies on it.
  const [note, ajar] = await Promise.all(['Beeps after a minute', 'Ajar'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(note.x).toBeLessThan(ajar.x + ajar.width)
  expect(note.x + note.width).toBeGreaterThan(ajar.x)
  expect(note.y).toBeLessThan(ajar.y + ajar.height)
  expect(note.y + note.height).toBeGreaterThan(ajar.y)
  expect(consoleErrors).toEqual([])
})
