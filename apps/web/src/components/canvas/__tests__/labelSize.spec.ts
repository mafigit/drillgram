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
    const come = () => {
      font.loaded = true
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
})
