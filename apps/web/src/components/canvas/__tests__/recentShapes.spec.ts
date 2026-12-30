import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SHAPE_LIBRARIES, searchShapes } from '../kinds'

const KEY = 'drillgram.recentShapes'
/** The module afresh, as a new page load finds it. */
const load = async () => {
  vi.resetModules()
  return import('../recentShapes')
}
const shape = (library: string, label: string) => {
  const found = SHAPE_LIBRARIES.find((l) => l.name === library)!.shapes.find((s) => s.label === label)!
  return { ...found, library }
}
const names = (shapes: { library: string; label: string }[]) => shapes.map((s) => `${s.library}: ${s.label}`)

describe('the shapes picked last', () => {
  beforeEach(() => window.localStorage.clear())

  it('are none at first', async () => {
    const { recentShapes } = await load()
    expect(recentShapes.value).toEqual([])
  })

  it('keeps the last six, the latest first, each once', async () => {
    const { recentShapes, rememberShape } = await load()
    for (const label of ['Person', 'Software System', 'Container', 'Component']) rememberShape(shape('C4', label))
    for (const label of ['Database', 'Queue', 'Cloud']) rememberShape(shape('Basic', label))
    expect(names(recentShapes.value)).toEqual(['Basic: Cloud', 'Basic: Queue', 'Basic: Database', 'C4: Component', 'C4: Container', 'C4: Software System'])
    rememberShape(shape('C4', 'Container'))
    expect(names(recentShapes.value)).toEqual(['C4: Container', 'Basic: Cloud', 'Basic: Queue', 'Basic: Database', 'C4: Component', 'C4: Software System'])
  })

  it('are the shapes of the library, with what they start with', async () => {
    const { recentShapes, rememberShape } = await load()
    rememberShape(shape('Basic', 'Database'))
    rememberShape(shape('Code', 'Python'))
    expect(recentShapes.value).toEqual([shape('Code', 'Python'), shape('Basic', 'Database')])
  })

  it('are kept in the browser, and what no library has any more is left out', async () => {
    const first = await load()
    first.rememberShape(shape('Basic', 'Database'))
    const stored = JSON.parse(window.localStorage.getItem(KEY)!)
    window.localStorage.setItem(KEY, JSON.stringify([{ library: 'Gone', label: 'Thing' }, ...stored, 'nonsense']))
    const again = await load()
    expect(names(again.recentShapes.value)).toEqual(['Basic: Database'])
  })

  it('offers a shape found by a thing of its language as it was picked', async () => {
    const { recentShapes, rememberShape } = await load()
    const trait = searchShapes(SHAPE_LIBRARIES, 'rust trait')[0]!
    expect(trait.label).toBe('Rust trait')
    rememberShape(shape('Code', 'Rust'))
    rememberShape(trait)
    expect(recentShapes.value).toEqual([trait, shape('Code', 'Rust')])
    // Kept by the same two names as ever: one picked before this was mended is offered too.
    const again = await load()
    expect(again.recentShapes.value).toEqual([trait, shape('Code', 'Rust')])
  })

  it('gives no place to a name that nothing has any more', async () => {
    const { recentShapes, rememberShape } = await (async () => {
      const labels = ['Database', 'Queue', 'Cloud', 'Person', 'Box']
      window.localStorage.setItem(KEY, JSON.stringify([{ library: 'Basic', label: 'Gone' }, ...labels.map((label) => ({ library: 'Basic', label }))]))
      return load()
    })()
    const before = names(recentShapes.value)
    expect(before).not.toContain('Basic: Gone')
    rememberShape(shape('C4', 'Container'))
    // Six names were kept, one of them nothing: with one more, all the others are still there.
    expect(names(recentShapes.value)).toEqual(['C4: Container', ...before])
    expect(window.localStorage.getItem(KEY)).not.toContain('Gone')
  })

  it('are none when the browser kept something unreadable', async () => {
    window.localStorage.setItem(KEY, '{not json')
    const { recentShapes } = await load()
    expect(recentShapes.value).toEqual([])
  })
})
