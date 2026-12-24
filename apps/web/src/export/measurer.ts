import fontsCss from '../assets/fonts/fonts.css?raw'
import type { Measure } from '../scene/display'
import { MONO, SANS } from '../scene/text'
import { parseFaces } from './fonts'

// The measure a drawing's texts are laid out with in a page: the page's own fonts, as it draws them.

/** The faces of the page's fonts (#118). */
export const PAGE_FACES = parseFaces(fontsCss)

/** Every weight of the diagram's font and of the monospaced one that the stylesheet declares, as CSS fonts. */
const FONTS = PAGE_FACES.map((face) => `${face.weight} 12px ${face.family === 'mono' ? MONO : SANS}`).filter((font, at, all) => all.indexOf(font) === at)

/** The characters of a text, each once: what decides the faces it needs. */
const sampleOf = (texts: string) => [...new Set(texts || 'A')].join('')

/** Whether every face the texts need is loaded: they can be measured at once. */
export function facesReady(texts: string): boolean {
  const sample = sampleOf(texts)
  return FONTS.every((font) => document.fonts.check(font, sample))
}

/**
 * Measures in the page's fonts as they are now: only where the faces are ready is it what is drawn.
 * To a part of a pixel, as the core does: Chromium on Linux by default fits every letter to whole
 * ones, 7 px off on a line of a card's text, and the canvas's painting (main.css) does not either.
 */
export function measureNow(): Measure {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return (text, font) => text.length * (Number(/(\d+)px/.exec(font)?.[1] ?? 12) * 0.6)
  context.textRendering = 'geometricPrecision'
  return (text, font) => {
    context.font = font
    return context.measureText(text).width
  }
}

/**
 * Measures text in the fonts of the canvas, once they are loaded: every weight of both, the faces
 * of each subset that a character of `texts` needs (Latin with none), so no text is measured in a
 * stand-in while its face is on its way.
 */
export async function measurer(texts = ''): Promise<Measure> {
  const sample = sampleOf(texts)
  await Promise.all(FONTS.map((font) => document.fonts.load(font, sample)))
  return measureNow()
}
