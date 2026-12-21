import type { Measure } from './display'

// Text laid out for the display list (#113): cut and broken into lines with the measure a platform
// passes in, as the canvas's CSS does. Spike B (#105) decides whether the core measures itself.

/**
 * The diagram's font and the monospaced one, as CSS font families, for measuring and drawing: the
 * static instances of Geist and Geist Mono the core measures with (#118), which the page serves
 * (assets/fonts/fonts.css, made by packages/core/bin/fonts) and main.css draws with
 * (`--font-sans`, `--font-mono`). Named so that neither the variable font nor a Geist a machine
 * has installed is taken for them; the rest of each list only stands in while a face loads.
 */
export const SANS = "'Geist Static', ui-sans-serif, system-ui, sans-serif"
export const MONO = "'Geist Mono Static', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"

/** A text cut to a width, with "…" where it was cut. */
export function truncate(text: string, width: number, font: string, measure: Measure): string {
  if (measure(text, font) <= width) return text
  let kept = text
  while (kept.length > 0 && measure(`${kept.trimEnd()}…`, font) > width) kept = kept.slice(0, -1)
  return `${kept.trimEnd()}…`
}

/**
 * A text broken into lines of at most a width, at spaces where it can, at most `most` lines; the
 * last one ends in "…" when the text goes on (as CSS `line-clamp` does).
 */
export function wrap(text: string, width: number, most: number, font: string, measure: Measure): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tried = line ? `${line} ${word}` : word
    if (measure(tried, font) <= width) {
      line = tried
      continue
    }
    if (line) lines.push(line)
    line = word
    // A word too long for a line of its own is broken where the line ends.
    while (measure(line, font) > width && line.length > 1) {
      let cut = line.length - 1
      while (cut > 1 && measure(line.slice(0, cut), font) > width) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  if (line) lines.push(line)
  if (lines.length <= most) return lines
  const kept = lines.slice(0, most)
  kept[most - 1] = truncate(`${kept[most - 1]} ${lines[most]}`, width, font, measure)
  return kept
}
