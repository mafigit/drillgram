import { describe, it, expect, beforeEach } from 'vitest'
import { COLOUR_PREVIEWS, COLOUR_PREVIEW_KEY, COLOUR_VISION_MATRICES, useColourPreview } from '../useColourPreview'

// A reader's preview of the canvas (#51, the C4 course's module on colour): in greyscale, or as a
// reader with one of the common colour-vision deficiencies sees it. A setting of this browser,
// like the theme: never a change of the workspace.

const previewed = () => document.documentElement.dataset.colourPreview

describe('useColourPreview', () => {
  beforeEach(() => {
    window.localStorage.clear()
    delete document.documentElement.dataset.colourPreview
  })

  it('shows the canvas in full colour until a preview is chosen', () => {
    expect(useColourPreview().preview.value).toBe('none')
    expect(previewed()).toBeUndefined()
  })

  it('offers greyscale and the three common deficiencies, each with words a reader knows', () => {
    expect(COLOUR_PREVIEWS.map(({ id, name }) => [id, name])).toEqual([
      ['none', 'Full colour'],
      ['greyscale', 'Greyscale'],
      ['protanopia', 'Red-blind (protanopia)'],
      ['deuteranopia', 'Green-blind (deuteranopia)'],
      ['tritanopia', 'Blue-blind (tritanopia)'],
    ])
  })

  it('applies a choice at once, keeps it in this browser and reads it back', () => {
    const { preview, set } = useColourPreview()
    set('deuteranopia')
    expect(preview.value).toBe('deuteranopia')
    expect(previewed()).toBe('deuteranopia')
    expect(window.localStorage.getItem(COLOUR_PREVIEW_KEY)).toBe('deuteranopia')
    delete document.documentElement.dataset.colourPreview
    expect(useColourPreview().preview.value).toBe('deuteranopia')
    expect(previewed()).toBe('deuteranopia')
    set('none')
    expect(previewed()).toBeUndefined()
    expect(window.localStorage.getItem(COLOUR_PREVIEW_KEY)).toBeNull()
  })

  it('ignores a stored value that is no preview', () => {
    window.localStorage.setItem(COLOUR_PREVIEW_KEY, 'sepia')
    expect(useColourPreview().preview.value).toBe('none')
    expect(previewed()).toBeUndefined()
  })

  it('simulates each deficiency with a matrix that keeps white white and grey grey', () => {
    for (const [id, matrix] of Object.entries(COLOUR_VISION_MATRICES)) {
      expect(matrix, id).toHaveLength(3)
      for (const row of matrix) expect(row.reduce((sum, value) => sum + value, 0), id).toBeCloseTo(1, 3)
    }
    expect(Object.keys(COLOUR_VISION_MATRICES)).toEqual(['protanopia', 'deuteranopia', 'tritanopia'])
  })
})
