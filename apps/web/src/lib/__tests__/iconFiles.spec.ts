import { describe, expect, it } from 'vitest'
import { readIconFiles } from '../iconFiles'

// Custom icon sets (#104): the files somebody chooses to import, read and sanitised (in a worker,
// icons.worker.ts): SVG files, one icon each, named by the file; or one set in Iconify's JSON form.

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`

describe('readIconFiles', () => {
  it('reads SVG files as icons named by their files, and says what it leaves out and why', () => {
    const read = readIconFiles([
      { name: 'Billing Service.svg', text: `<?xml version="1.0"?>${svg('M0 0h24')}` },
      { name: 'shipping.svg', text: svg('M1 1h2') },
      { name: 'readme.svg', text: '<html/>' },
      { name: 'empty.svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>' },
    ])
    expect(read).toEqual({
      icons: { 'billing-service': svg('M0 0h24'), shipping: svg('M1 1h2') },
      skipped: [
        { name: 'readme.svg', reason: 'This is no SVG.' },
        { name: 'empty.svg', reason: 'Nothing of it can be shown once it is cleaned.' },
      ],
    })
  })

  it('takes neither of two files that make one name', () => {
    const read = readIconFiles([
      { name: 'a/Logo.svg', text: svg('M0 0h1') },
      { name: 'b/logo.svg', text: svg('M1 1h1') },
      { name: 'other.svg', text: svg('M2 2h1') },
    ])
    expect(read).toEqual({
      icons: { other: svg('M2 2h1') },
      skipped: [
        { name: 'a/Logo.svg', reason: 'Another file makes the same name, logo.' },
        { name: 'b/logo.svg', reason: 'Another file makes the same name, logo.' },
      ],
    })
  })

  it('reads one Iconify set with its details', () => {
    const set = { prefix: 'demo', info: { name: 'Demo', license: { spdx: 'MIT' } }, icons: { dot: { body: '<circle cx="8" cy="8" r="2"/>' } } }
    const read = readIconFiles([{ name: 'icons.json', text: JSON.stringify(set) }])
    expect(read).toEqual({
      details: { prefix: 'demo', name: 'Demo', licence: 'MIT' },
      icons: { dot: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="2"/></svg>' },
      skipped: [],
    })
  })

  it('refuses a JSON file that is no set, and a set with other files beside it', () => {
    expect(readIconFiles([{ name: 'icons.json', text: '{ not json' }])).toEqual({ refused: 'icons.json: This is no Iconify set: it has no prefix and no icons.' })
    const set = JSON.stringify({ prefix: 'demo', icons: {} })
    expect(readIconFiles([{ name: 'icons.json', text: set }, { name: 'a.svg', text: svg('M0 0h1') }])).toEqual({ refused: 'Choose SVG files, or one Iconify set alone.' })
    expect(readIconFiles([])).toEqual({ refused: 'Choose SVG files, or one Iconify set alone.' })
  })
})
