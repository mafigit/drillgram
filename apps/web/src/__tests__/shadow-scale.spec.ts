import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The chrome's shadows and corners come from the theme's scales (DESIGN.md), not from numbers
// written by hand where they are used: the critique of 2026-12-13 found two of each (F29, F30).
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../assets/main.css'), 'utf8')

/** Every `box-shadow` value, with its line. */
const shadows = [...css.matchAll(/box-shadow:\s*([^;]+);/g)].map((match) => ({
  line: css.slice(0, match.index).split('\n').length,
  value: match[1]!.replace(/\s+/g, ' ').trim(),
}))

describe('main.css', () => {
  it('casts no grey drop shadow of its own: those are the shadow scale', () => {
    // A ring (no offset, no blur) or a glow in a kind's colour is drawn here; a grey shadow that
    // lifts a thing is one of shadow-xs to shadow-xl.
    const own = shadows.filter((shadow) => /rgb\(0 0 0/.test(shadow.value))
    expect(own).toEqual([])
  })

  it('rounds no chrome corner by 3 or 4 px: those are the radius scale', () => {
    const lines = css.split('\n')
    const odd = lines
      .map((text, index) => ({ line: index + 1, text: text.trim() }))
      .filter(({ text }) => /^border-radius: [34]px;$/.test(text))
      // Notation shapes on the canvas keep their own small corners (DESIGN.md, "Shapes").
      .filter(({ line }) => !notation(lines, line))
    expect(odd).toEqual([])
  })
})

/** Whether the rule a line is in draws a notation shape: its selector names a shape. */
function notation(lines: string[], line: number): boolean {
  for (let at = line - 1; at >= 0; at--) {
    const text = lines[at]!
    if (text.includes('{')) return /shape|notation|uml|sysml|is-code|db-|table/i.test(text)
  }
  return false
}
