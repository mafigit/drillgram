// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
import { coreNotices, crateNotices, cssPackages, fontNotice, isCoreFile, isPageFont, noticesOf, packageOf } from '../../licences.vite'

const require = createRequire(import.meta.url)

describe('the package a file of the build comes from', () => {
  it('is the one pnpm keeps it in, scoped or not, whatever Vite adds to the address', () => {
    expect(packageOf('/w/node_modules/.pnpm/vue@3.5.44/node_modules/vue/dist/vue.runtime.esm-bundler.js')).toEqual({ name: 'vue', dir: '/w/node_modules/.pnpm/vue@3.5.44/node_modules/vue' })
    expect(packageOf('\0/w/node_modules/.pnpm/@vueuse+core@14.0.0/node_modules/@vueuse/core/dist/index.js?commonjs-proxy')).toEqual({
      name: '@vueuse/core',
      dir: '/w/node_modules/.pnpm/@vueuse+core@14.0.0/node_modules/@vueuse/core',
    })
  })

  it('is the layout engine for its files, and none for the app and the model, which are ours', () => {
    expect(packageOf('/w/packages/layout/pkg/tidy_layout.wasm?url')).toEqual({ name: 'tidy-layout', dir: '/w/packages/layout' })
    expect(packageOf('/w/apps/web/src/main.ts')).toBeUndefined()
    expect(packageOf('/w/packages/model/src/index.ts')).toBeUndefined()
    expect(packageOf('\0virtual:tech-icons')).toBeUndefined()
  })
})

describe('the notices of the packages in a build', () => {
  const vue = dirname(require.resolve('vue/package.json'))

  it('name each package with its version and licence, and hold its licence file as it is', () => {
    const text = noticesOf([vue])
    expect(text).toMatch(/^vue \d+\.\d+\.\d+ \(MIT\)$/m)
    expect(text).toContain('Copyright (c) 2018-present, Yuxi (Evan) You')
    expect(text).toContain('Permission is hereby granted, free of charge')
  })

  it('say where the icons and the engine are told of, once each package, in order of name', () => {
    const text = noticesOf([vue, vue, dirname(require.resolve('@vueuse/core/package.json'))])
    expect(text.match(/^vue \d/gm)).toHaveLength(1)
    expect(text.indexOf('@vueuse/core')).toBeLessThan(text.indexOf('\nvue '))
    expect(text).toContain('tech-icons/NOTICE.txt')
  })
})

describe('the packages a stylesheet of the app takes in', () => {
  it('are those it imports by name, found where the stylesheet would find them', () => {
    const found = cssPackages(new URL('../assets/main.css', import.meta.url).pathname)
    expect(found.map((dir) => dir.split('/node_modules/').at(-1))).toEqual(['tailwindcss', 'tw-animate-css'])
  })
})

describe("the notice of the layout engine's crates", () => {
  it('stands beside the engine, with every crate in it, its licence and its text', () => {
    const text = noticesOf([dirname(require.resolve('vue/package.json'))], [crateNotices()])
    for (const crate of ['serde', 'serde_json', 'memchr']) expect(text).toMatch(new RegExp(`^${crate} \\d+\\.\\d+\\.\\d+ \\(.*MIT.*\\)$`, 'm'))
    expect(text).toMatch(/^Rust's standard library \d/m)
    expect(text).toContain('Copyright (c) 2015 Andrew Gallant')
    expect(text.indexOf(crateNotices().title)).toBeLessThan(text.indexOf('\nvue '))
  })
})

describe("the notice of the core's crates (#119)", () => {
  it('is given for a build that holds the core, with every crate in it, its licence and its text', () => {
    expect(isCoreFile('/w/packages/core/pkg/drillgram_small.wasm?url')).toBe(true)
    expect(isCoreFile('../../packages/core/pkg/drillgram_small.wasm')).toBe(true)
    expect(isCoreFile('/w/packages/core/pkg/drillgram_canvas.wasm?url')).toBe(true)
    // Its JavaScript is ours, like the app's.
    expect(isCoreFile('/w/packages/core/js/index.ts')).toBe(false)
    expect(isCoreFile('/w/packages/layout/pkg/tidy_layout.wasm?url')).toBe(false)
    const text = noticesOf([dirname(require.resolve('vue/package.json'))], [coreNotices(), crateNotices()])
    expect(text).toContain(coreNotices().title)
    expect(text).toContain(crateNotices().title)
    for (const crate of ['serde_json', 'unicode-segmentation', 'rustybuzz']) expect(text).toMatch(new RegExp(`^${crate} \\d+\\.\\d+\\.\\d+ \\(.*MIT.*\\)$`, 'm'))
  })
})

describe("the notice of the page's fonts (#118)", () => {
  it('is given for their files, with the Open Font License and its holder, under the packages they were made from', () => {
    expect(isPageFont('/w/apps/web/src/assets/fonts/geist-latin-400.woff2')).toBe(true)
    expect(isPageFont('src/assets/fonts/geist-mono-symbols2-600.woff2')).toBe(true)
    expect(isPageFont('/w/apps/web/src/assets/fonts/fonts.css')).toBe(false)
    const notice = fontNotice()
    expect(notice.title).toMatch(/^Geist and Geist Mono, .* @fontsource-variable\/geist 5\.3\.0 and @fontsource-variable\/geist-mono 5\.3\.1 \(OFL-1\.1\)$/)
    expect(notice.text).toContain('Copyright 2024 The Geist Project Authors')
    expect(notice.text).toContain('SIL OPEN FONT LICENSE Version 1.1')
    const text = noticesOf([dirname(require.resolve('vue/package.json'))], [notice])
    expect(text).toContain(notice.title)
    expect(text.indexOf(notice.title)).toBeLessThan(text.indexOf('\nvue '))
  })
})
