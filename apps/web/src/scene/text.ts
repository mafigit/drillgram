import type { Measure } from './display'

// Text laid out for the display list (#113): cut and broken into lines with the measure a platform
// passes in, as the canvas's CSS does. The core lays text out by the same rules with the fonts it
// carries (packages/core src/text, spike B of #105), and its display list with them on request.

/**
 * The diagram's font and the monospaced one, as CSS font families, for measuring and drawing: the
 * static instances of Geist and Geist Mono the core measures with (#118), which the page serves
 * (assets/fonts/fonts.css, made by packages/core/bin/fonts) and main.css draws with
 * (`--font-sans`, `--font-mono`). Named so that neither the variable font nor a Geist a machine
 * has installed is taken for them; the rest of each list only stands in while a face loads.
 */
export const SANS = "'Geist Static', ui-sans-serif, system-ui, sans-serif"
export const MONO = "'Geist Mono Static', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"

/** How far the letters of Geist reach over their line and under it, in whole pixels as the browsers take them. */
export const above = (size: number) => Math.round(1.005 * size)
export const under = (size: number) => Math.round(0.295 * size)
/** Where the letters of a line stand, from its top: in its middle, the room over them in whole pixels. */
export const baseline = (size: number, line: number) => Math.floor((line - above(size) - under(size)) / 2) + above(size)
/** How far under its middle a text stands, in its own size: half of what Geist reaches over its line and under it. */
export const UNDER_MIDDLE = 0.355

// Lines and cuts fall between grapheme clusters (UAX #29, `Intl.Segmenter`), as the core's do
// (packages/core src/text/wrap.rs, #116 slice 6b): a family of emoji joined by ZWJ, a flag, an
// emoji with its skin tone or a letter with its marks is never cut in two, and no line starts with
// a mark. Until then they fell between UTF-16 units, which cut a pair of surrogates in half.
// Blanks are JavaScript's (`\s`, `trimEnd`), but a blank a mark sits on is part of its cluster
// and no blank between words.

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** A text's grapheme clusters, in order. */
const clustersOf = (text: string): string[] => Array.from(graphemes.segment(text), (part) => part.segment)

/** Whether a cluster is a blank: all of it JavaScript's white space. */
const blank = (cluster: string) => /^\s+$/.test(cluster)

/** A text's words: runs of clusters between blanks. */
function wordsOf(text: string): string[][] {
  const words: string[][] = []
  let word: string[] = []
  for (const cluster of clustersOf(text)) {
    if (!blank(cluster)) word.push(cluster)
    else if (word.length > 0) {
      words.push(word)
      word = []
    }
  }
  if (word.length > 0) words.push(word)
  return words
}

/** So far over its room no more of a text brings it back: letters that stand closer together, or to the "…", are a few px. */
const FAR = 64

/**
 * How many of a text's `all` clusters fit in a width, `least` at least. A long text is not measured whole for each
 * cut: from where it is surely too wide, tried by twice as many each time, one less at a time. A width not known yet
 * (Infinity) says nothing of where that is.
 */
function fitting(all: number, least: number, width: number, wide: (kept: number) => number): number {
  let kept = 16
  const tooWide = (its: number) => its > width + FAR && its !== Infinity
  while (kept < all && !tooWide(wide(kept))) kept *= 2
  kept = Math.min(kept, all)
  while (kept > least && wide(kept) > width) kept--
  return kept
}

/** A text cut to a width, with "…" where it was cut: the clusters that fit with it, without the blanks they end in, or with them (`blanks`). */
export function truncate(text: string, width: number, font: string, measure: Measure, blanks = false): string {
  if (measure(text, font) <= width) return text
  const clusters = clustersOf(text)
  const cut = (kept: number) => {
    const said = clusters.slice(0, kept).join('')
    return `${blanks ? said : said.trimEnd()}…`
  }
  return cut(fitting(clusters.length, 0, width, (kept) => measure(cut(kept), font)))
}

/**
 * A text broken into lines of at most a width, at blanks where it can, at most `most` lines; the
 * last one ends in "…" when the text goes on (as CSS `line-clamp` does). A word too long for a
 * line of its own is broken where the line ends, between clusters.
 */
export function wrap(text: string, width: number, most: number, font: string, measure: Measure): string[] {
  const lines: string[] = []
  let line: string[] = []
  for (const word of wordsOf(text)) {
    const tried = line.length > 0 ? [...line, ' ', ...word] : word
    if (measure(tried.join(''), font) <= width) {
      line = tried
      continue
    }
    if (line.length > 0) lines.push(line.join(''))
    line = word
    while (line.length > 1) {
      const cut = fitting(line.length, 1, width, (kept) => measure(line.slice(0, kept).join(''), font))
      if (cut === line.length) break
      lines.push(line.slice(0, cut).join(''))
      line = line.slice(cut)
    }
  }
  if (line.length > 0) lines.push(line.join(''))
  if (lines.length <= most) return lines
  const kept = lines.slice(0, most)
  kept[most - 1] = truncate(`${kept[most - 1]} ${lines[most]}`, width, font, measure)
  return kept
}

/** What is drawn of a text in its room: a line of it, and all it says where the line is cut short. */
export interface Cut {
  text: string
  full?: string
  /** The room it was cut to, where it was: on the canvas the line starts at its left end then, in the middle or not. */
  room?: number
}

/** A text cut to a width (`truncate`), and what it says in full where it was. `live`: as `text-overflow: ellipsis` cuts it, a blank before the "…" kept (Chromium and WebKit, measured 2026-12-23). */
export function cut(text: string, width: number, font: string, measure: Measure, live = false): Cut {
  const drawn = truncate(text, width, font, measure, live)
  return drawn === text ? { text } : { text: drawn, full: text, room: width }
}

/** A text broken into lines (`wrap`), all of it said in full by the last one where that is cut. */
export function wrapped(text: string, width: number, most: number, font: string, measure: Measure): Cut[] {
  const lines = wrap(text, width, most, font, measure)
  const letters = (said: string) => said.replace(/\s/g, '')
  const whole = letters(lines.join('')) === letters(text)
  return lines.map((line, at) => (whole || at < lines.length - 1 ? { text: line } : { text: line, full: text }))
}
