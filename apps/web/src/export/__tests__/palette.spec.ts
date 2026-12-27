import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LIGHT, oklchToHex } from '../palette'

describe('oklchToHex', () => {
  it('gives white, black and greys exactly', () => {
    expect(oklchToHex('oklch(1 0 0)')).toBe('#ffffff')
    expect(oklchToHex('oklch(0 0 0)')).toBe('#000000')
    // Tailwind's neutral-50, which is the canvas.
    expect(oklchToHex('oklch(0.985 0 0)')).toBe('#fafafa')
  })

  it('gives the sRGB colour of a hue', () => {
    // CSS Color 4's red in OKLCH.
    expect(oklchToHex('oklch(0.62796 0.25768 29.2339)')).toBe('#ff0000')
  })

  it('clips what sRGB cannot show', () => {
    // By CSS Color 4's matrices its linear red is -0.40, its green 1.29, its blue -0.04.
    expect(oklchToHex('oklch(0.9 0.4 150)')).toBe('#00ff00')
  })

  it('refuses what is not oklch', () => {
    expect(() => oklchToHex('#fff')).toThrow()
  })
})

describe('LIGHT', () => {
  it('is the light theme of main.css', () => {
    const css = readFileSync(resolve(__dirname, '../../assets/main.css'), 'utf8')
    const root = /:root\s*\{([^}]*)\}/.exec(css)![1]!
    const tokens = Object.fromEntries([...root.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]))
    for (const [name, value] of Object.entries(LIGHT)) expect([name, tokens[name]]).toEqual([name, value])
  })

  // The Apple apps are checked on a Mac; that they know every colour of the picture shows here.
  it("is what the Apple apps draw with, colour by colour, and their dark theme has each of them too", () => {
    const swift = (file: string) => readFileSync(resolve(__dirname, '../../../../apple/DrillgramKit/Sources/DrillgramKit', file), 'utf8')
    const named = (text: string) => Object.fromEntries([...text.matchAll(/"([\w-]+)": "([^"]+)"/g)].map((m) => [m[1], m[2]]))
    const light = /let light: \[String: String\] = \[\n([\s\S]*?)\n {2}\]/.exec(swift('Palette.swift'))![1]!
    expect(named(light)).toEqual(LIGHT)
    const dark = /let dark = Theme\([^\n]*\n([\s\S]*?)\n {2}\]\)/.exec(swift('Theme.swift'))![1]!
    const notes = Object.keys(LIGHT).filter((name) => name.startsWith('note'))
    expect([...Object.keys(named(dark)), ...notes].filter((name, at, all) => all.indexOf(name) === at).sort()).toEqual(Object.keys(LIGHT).sort())
  })

  // So does a sign that is moved or drawn anew: the app has a copy of each, and its own check reads
  // them from the file named here (PainterTests.swift).
  it('has the signs of the kinds the Apple apps draw, sign by sign', () => {
    const file = 'apps/web/src/export/itemElement.ts'
    const read = (path: string) => readFileSync(resolve(__dirname, '../../../../..', path), 'utf8')
    const web = /const KIND_SHAPES[^{]*\{\n([\s\S]*?)\n\}/.exec(read(file))![1]!
    const signs = Object.fromEntries([...web.matchAll(/(\w+):\s*'([^']*)'/g)].map((m) => [m[1], m[2]]))
    expect(Object.keys(signs)).toHaveLength(8)
    const swift = /let kinds: \[String: String\] = \[\n([\s\S]*?)\n {2}\]/.exec(read('apps/apple/DrillgramKit/Sources/DrillgramKit/Palette.swift'))![1]!
    expect(Object.fromEntries([...swift.matchAll(/"(\w+)": #"(.*)"#,/g)].map((m) => [m[1], m[2]]))).toEqual(signs)
    expect(read('apps/apple/DrillgramKit/Tests/DrillgramKitTests/PainterTests.swift')).toContain(`source("${file}")`)
  })
})
