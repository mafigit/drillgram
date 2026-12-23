import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'

// The label's font ships with the app and loads after the page: a width measured before it
// came is the width of another font. Once it is there, labels are measured again.
describe('labelSize', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
    Reflect.deleteProperty(document, 'fonts')
  })

  /** A canvas whose letters are 10 px wide until the font has come, 7 px after. */
  function fakeFonts() {
    const font = { loaded: false }
    const listeners: (() => void)[] = []
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { addEventListener: (_: string, listener: () => void) => listeners.push(listener), ready: new Promise(() => {}) },
    })
    const context = { font: '', measureText: (text: string) => ({ width: text.length * (font.loaded ? 7 : 10) }) }
    const create = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = create(tag)
      if (tag === 'canvas') (element as HTMLCanvasElement).getContext = (() => context) as never
      return element
    })
    /** A font face is there; `of` another weight or alphabet, no letter of ours changes with it. */
    const come = (of: 'ours' | 'another' = 'ours') => {
      if (of === 'ours') font.loaded = true
      for (const listener of listeners) listener()
    }
    return { come }
  }

  it('is as wide as the text in the label font, with the padding around it', async () => {
    fakeFonts()
    const { labelSize } = await import('../labelSize')
    expect(labelSize('abcd')).toEqual({ width: 40 + 12, height: 22 })
  })

  it('measures a label again once the font has come, and says so to what was worked out with it', async () => {
    const fonts = fakeFonts()
    const { labelSize } = await import('../labelSize')
    const width = computed(() => labelSize('abcdefghij').width)
    expect(width.value).toBe(100 + 12)
    fonts.come()
    expect(labelSize('abcdefghij').width).toBe(70 + 12)
    expect(width.value).toBe(70 + 12)
  })
  // The browser says so for every face that comes, and once more when all have (`fonts.ready`):
  // what hangs on the widths, a large diagram's lines, is worked out only where one changed.
  it('works nothing out again for a font that changes no width', async () => {
    const fonts = fakeFonts()
    const { labelSize } = await import('../labelSize')
    let worked = 0
    const width = computed(() => (worked++, labelSize('abcdefghij').width + labelSize('abc').width))
    expect(width.value).toBe(130 + 24)
    fonts.come('another')
    expect(width.value).toBe(130 + 24)
    expect(worked).toBe(1)
    fonts.come()
    expect(width.value).toBe(91 + 24)
    expect(worked).toBe(2)
    fonts.come()
    expect(width.value).toBe(91 + 24)
    expect(worked).toBe(2)
  })

  it('measures again what it measured before the font came, though the first widths are the same in both', async () => {
    const fonts = fakeFonts()
    const { labelSize } = await import('../labelSize')
    expect([labelSize('').width, labelSize('abc').width]).toEqual([12, 42])
    fonts.come()
    expect([labelSize('').width, labelSize('abc').width]).toEqual([12, 33])
  })
})
