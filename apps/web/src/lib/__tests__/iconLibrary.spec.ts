// @vitest-environment node
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { browserLibrary, inPieces } from '../iconLibrary'

// Custom icon sets (#104): without a space, a set lives in this browser's library (IndexedDB), on
// this device only; a space keeps one on the server (spaceLibrary). Both answer alike.

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`
const ACME = { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }

describe('browserLibrary', () => {
  it('keeps sets with their icons, lists them with their names, and gives pictures by name', async () => {
    const storage = new IDBFactory()
    const library = browserLibrary(storage)
    expect(library.place).toBe('browser')
    expect(library.where).toBe("this browser's library")
    expect(await library.sets()).toEqual([])
    await library.add(ACME, { shipping: svg('M1 1h1'), billing: svg('M0 0h1') })
    await library.add({ prefix: 'demo', name: 'Demo', licence: 'MIT' }, { dot: svg('M2 2h1') })
    // Another tab, or the next visit: the same library.
    const again = browserLibrary(storage)
    expect(await again.sets()).toEqual([
      { ...ACME, names: ['billing', 'shipping'] },
      { prefix: 'demo', name: 'Demo', licence: 'MIT', names: ['dot'] },
    ])
    expect(await again.pictures('acme', ['billing', 'nothing'])).toEqual({ billing: svg('M0 0h1') })
    expect(await again.pictures('none', ['billing'])).toEqual({})
  })

  it('adds to a set it holds; refuses another set under its prefix and another picture under a name', async () => {
    const library = browserLibrary(new IDBFactory())
    await library.add(ACME, { billing: svg('M0 0h1') })
    await library.add(ACME, { billing: svg('M0 0h1'), shipping: svg('M1 1h1') })
    expect((await library.sets())[0]?.names).toEqual(['billing', 'shipping'])
    await expect(library.add({ ...ACME, licence: 'MIT' }, { other: svg('M3 3h1') })).rejects.toThrow('The library holds another set with the prefix "acme": Acme symbols, Own work, by Acme Ltd.')
    await expect(library.add(ACME, { billing: svg('M9 9h1') })).rejects.toThrow('The library holds another picture under the name acme:billing.')
    await expect(library.add(ACME, { bad: '<svg><script/></svg>' })).rejects.toThrow('The icon acme:bad is no cleaned SVG.')
    await expect(library.add({ ...ACME, prefix: 'aws' }, { x: svg('M0 0h1') })).rejects.toThrow('The prefix "aws" is that of one of the app\'s own sets.')
    expect((await library.sets())[0]?.names).toEqual(['billing', 'shipping'])
  })

  it('takes a set out with its icons', async () => {
    const library = browserLibrary(new IDBFactory())
    await library.add(ACME, { billing: svg('M0 0h1') })
    await library.remove('acme')
    expect(await library.sets()).toEqual([])
    expect(await library.pictures('acme', ['billing'])).toEqual({})
  })
})

describe('inPieces', () => {
  it('cuts icons into pieces of at most the size a request may carry, each icon whole', () => {
    const icons = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`i${i}`, svg(`M${i} 0${'h1'.repeat(200)}`)]))
    const pieces = inPieces(icons, 1500)
    expect(pieces.length).toBeGreaterThan(1)
    expect(Object.assign({}, ...pieces)).toEqual(icons)
    for (const piece of pieces) expect(JSON.stringify(piece).length).toBeLessThanOrEqual(1500)
    expect(inPieces({}, 1500)).toEqual([])
  })
})
