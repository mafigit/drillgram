import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { oklchToHex } from '../export/palette'

// WCAG 2.2 AA, 1.4.11 (PRODUCT.md): the keyboard's focus ring and the stroke of a field keep 3:1
// against the grounds they stand on, in every theme of main.css (#94).

const css = readFileSync(resolve(__dirname, '../assets/main.css'), 'utf8')

/** The custom properties a rule of main.css sets, by its selector exactly. */
function rule(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const body = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1]
  if (body === undefined) throw new Error(`No rule ${selector} in main.css`)
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
}

/** Each theme as the cascade gives it to `<html>`: the rules it carries, in order. */
const THEMES: Record<string, string[]> = {
  Light: [':root'],
  Dark: [':root', '.dark'],
  'Solarized Light': [':root', '.solarized'],
  'Solarized Dark': [':root', '.dark', '.solarized', '.solarized.dark'],
  'Catppuccin Latte': [':root', '.catppuccin'],
  'Catppuccin Mocha': [':root', '.dark', '.catppuccin', '.catppuccin.dark'],
}

type Rgba = [number, number, number, number]

/** A token's colour in sRGB (0–1) with its alpha: oklch(), #hex, rgb() and var() as main.css writes them. */
function colour(tokens: Record<string, string>, value: string): Rgba {
  const reference = /^var\(--([\w-]+)\)$/.exec(value)
  if (reference) return colour(tokens, tokens[reference[1]!]!)
  const alphaOf = (text: string | undefined) => (text === undefined ? 1 : text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text))
  const oklch = /^oklch\(\s*([\d.]+\s+[\d.]+\s+[\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/.exec(value)
  if (oklch) return [...hex(oklchToHex(`oklch(${oklch[1]})`)), alphaOf(oklch[2])]
  const rgb = /^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/.exec(value)
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255, alphaOf(rgb[4])]
  if (/^#[0-9a-f]{6}$/i.test(value)) return [...hex(value), 1]
  throw new Error(`A colour this test cannot read: ${value}`)
}

function hex(value: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as [number, number, number]
}

/** What the eye sees of a colour laid over an opaque ground: browsers blend in sRGB as stored. */
function over([r, g, b, a]: Rgba, ground: Rgba): [number, number, number] {
  return [r * a + ground[0] * (1 - a), g * a + ground[1] * (1 - a), b * a + ground[2] * (1 - a)]
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(front: Rgba, ground: Rgba): number {
  const [a, b] = [luminance(over(front, ground)), luminance(over(ground, ground))].sort((x, y) => y - x)
  return Math.round(((a! + 0.05) / (b! + 0.05)) * 100) / 100
}

describe('the contrast arithmetic', () => {
  it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
    expect(contrast([0, 0, 0, 1], [1, 1, 1, 1])).toBe(21)
    expect(contrast([0.5, 0.2, 0.9, 1], [0.5, 0.2, 0.9, 1])).toBe(1)
  })

  it('blends a see-through colour into its ground first', () => {
    expect(contrast([0, 0, 0, 0], [1, 1, 1, 1])).toBe(1)
    // Half black on white is a middle grey: about 4:1.
    expect(contrast([0, 0, 0, 0.5], [1, 1, 1, 1])).toBeCloseTo(4, 1)
  })
})

describe.each(Object.entries(THEMES))('%s', (_name, selectors) => {
  const tokens = Object.assign({}, ...selectors.map(rule)) as Record<string, string>
  const grounds = ['background', 'card', 'popover']

  it.each(grounds)('rings the keyboard focus at 3:1 or more on --%s', (ground) => {
    expect(contrast(colour(tokens, tokens.ring!), colour(tokens, tokens[ground]!))).toBeGreaterThanOrEqual(3)
  })

  it.each(grounds)('strokes a field at 3:1 or more on --%s', (ground) => {
    expect(contrast(colour(tokens, tokens.input!), colour(tokens, tokens[ground]!))).toBeGreaterThanOrEqual(3)
  })
})
