import { partOfLine } from '../lib/markdown'
import type { SaidLine, TextLink } from '../lib/markdown'
import type { Measure } from './display'
import { cut, wrap } from './text'
import type { Cut } from './text'

// Lines of Markdown's text laid out as any text is (text.ts), with their links where they are drawn.
// A file of its own: the core's check puts text.ts alone into a browser's page
// (packages/core js/__tests__/textBrowser.spec.ts).

/** A line of Markdown's text broken into lines of at most a width (`wrap`), each with the links in it. */
export function wrapLine(line: SaidLine, width: number, font: string, measure: Measure): SaidLine[] {
  const drawn = wrap(line.text, width, Infinity, font, measure)
  if (line.links.length === 0) return drawn.map((text) => ({ text, links: [] }))
  // Where in the line each unit of what is drawn comes from: a blank stands for a run of them, or
  // for none, and where a line was broken they are left out.
  let at = 0
  const blankAt = (index: number) => /\s/.test(line.text[index] ?? '')
  return drawn.map((text) => {
    const from = Array.from({ length: text.length }, (_, i) => {
      const isBlank = /\s/.test(text[i]!)
      while (blankAt(at)) at++
      return isBlank ? at - 1 : at++
    })
    const links = line.links.flatMap((link): TextLink[] => {
      const inside = from.flatMap((one, i) => (one >= link.from && one < link.to ? [i] : []))
      return inside.length === 0 ? [] : [{ from: inside[0]!, to: inside.at(-1)! + 1, href: link.href }]
    })
    return { text, links }
  })
}

/** A line of Markdown's text cut to a width (`cut`), with the links in what is left of it. */
export function cutLine(line: SaidLine, width: number, font: string, measure: Measure): SaidLine & Cut {
  const drawn = cut(line.text, width, font, measure)
  return drawn.full === undefined ? line : { ...partOfLine(line, 0, drawn.text.length - 1), ...drawn }
}
