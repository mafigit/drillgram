import { readdirSync, readFileSync } from 'node:fs'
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

// The components' own styles and classes keep to the same scales (the audit of 2026-12-13 found
// a comment pin's shadow and corners, a peer's ring and the alignment guides off them).
const here = dirname(fileURLToPath(import.meta.url))
const components = readdirSync(join(here, '../components'), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.vue') && !file.startsWith('ui/'))
  .map((file) => ({ file, text: readFileSync(join(here, '../components', file), 'utf8') }))
const styleOf = (text: string) => [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n')
/** The layers of a `box-shadow`, split at the commas outside brackets. */
function layers(value: string): string[] {
  const found: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++
    else if (value[i] === ')') depth--
    else if (value[i] === ',' && depth === 0) found.push(value.slice(start, i).trim()), (start = i + 1)
  }
  return [...found, value.slice(start).trim()]
}
/** A grey layer that lifts a thing: offset or blurred. A ring or a dimming spread is no lift. */
const greyDrop = (layer: string) => {
  if (!/rgb\(0 0 0/.test(layer)) return false
  const [x = '0', y = '0', blur = '0'] = layer.replace(/rgb\([^)]*\)/, '').trim().split(/\s+/)
  return [x, y, blur].some((length) => parseFloat(length) !== 0)
}

describe("the components' styles", () => {
  it('cast no grey drop shadow of their own', () => {
    const own = components.flatMap(({ file, text }) =>
      [...styleOf(text).matchAll(/box-shadow:\s*([^;]+);/g)].flatMap((match) => layers(match[1]!.replace(/\s+/g, ' ')).filter(greyDrop).map((layer) => `${file}: ${layer}`)),
    )
    expect(own).toEqual([])
  })

  it('round corners from the scale: a token, fully round, or none', () => {
    const odd = components.flatMap(({ file, text }) =>
      [...styleOf(text).matchAll(/border-radius:\s*([^;]+);/g)]
        .map((match) => match[1]!.trim())
        .filter((value) => !/^(0|inherit|9999px|50%|50% 50% 50% 0)$/.test(value) && !/var\(--radius-[a-z0-9]+\)/.test(value))
        .map((value) => `${file}: ${value}`),
    )
    expect(odd).toEqual([])
  })

  it('give the chrome no hue of Tailwind’s palette: colour is the map’s, from the tokens', () => {
    // White behind a third party's logo and black dimming a dialog's page are no hue.
    const hues = components.flatMap(({ file, text }) =>
      [...text.matchAll(/\b(?:bg|text|border|ring|fill|stroke|outline)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g)].map((match) => `${file}: ${match[0]}`),
    )
    expect(hues).toEqual([])
  })
})
