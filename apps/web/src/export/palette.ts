import { LINE_COLOUR_HEX } from '@drillgram/model'
import type { LineColour } from '@drillgram/model'

/**
 * The colours of an exported diagram: the light theme of `assets/main.css` (a test keeps
 * them equal), as a picture goes into documents, wikis and slides, which are mostly light. They
 * are written as hex, which every program that opens an SVG understands; `oklch()` is not.
 */
export const LIGHT = {
  canvas: 'oklch(0.985 0 0)',
  foreground: 'oklch(0.145 0 0)',
  card: 'oklch(1 0 0)',
  'card-foreground': 'oklch(0.145 0 0)',
  popover: 'oklch(1 0 0)',
  primary: 'oklch(0.205 0 0)',
  muted: 'oklch(0.97 0 0)',
  'muted-foreground': 'oklch(0.53 0 0)',
  border: 'oklch(0.922 0 0)',
  destructive: 'oklch(0.577 0.245 27.325)',
  'kind-box': 'oklch(0.556 0 0)',
  'kind-person': 'oklch(0.62 0.17 240)',
  'kind-softwareSystem': 'oklch(0.55 0.22 275)',
  'kind-container': 'oklch(0.6 0.12 185)',
  'kind-component': 'oklch(0.68 0.16 60)',
  'kind-code': 'oklch(0.55 0.02 260)',
  'kind-infrastructureNode': 'oklch(0.58 0.14 150)',
  'kind-deploymentNode': 'oklch(0.55 0.09 45)',
  note: 'oklch(0.924 0.12 95.746)',
  'note-ink': 'oklch(0.268 0.007 34.298)',
  'note-pin': 'oklch(0.577 0.245 27.325)',
} as const

/**
 * The dark theme of `assets/main.css` (the same test), for a page that shows a picture in the theme of
 * its reader, as Drillgram's README does. What is not here is as in the light: a sticky note is paper.
 */
export const DARK = {
  canvas: 'oklch(0.17 0 0)',
  foreground: 'oklch(0.985 0 0)',
  card: 'oklch(0.205 0 0)',
  'card-foreground': 'oklch(0.985 0 0)',
  popover: 'oklch(0.205 0 0)',
  primary: 'oklch(0.922 0 0)',
  muted: 'oklch(0.269 0 0)',
  'muted-foreground': 'oklch(0.708 0 0)',
  border: 'oklch(1 0 0 / 10%)',
  destructive: 'oklch(0.704 0.191 22.216)',
  'kind-box': 'oklch(0.708 0 0)',
  'kind-person': 'oklch(0.72 0.14 240)',
  'kind-softwareSystem': 'oklch(0.72 0.16 280)',
  'kind-container': 'oklch(0.75 0.12 185)',
  'kind-component': 'oklch(0.8 0.14 70)',
  'kind-code': 'oklch(0.75 0.02 260)',
  'kind-infrastructureNode': 'oklch(0.76 0.14 150)',
  'kind-deploymentNode': 'oklch(0.74 0.09 45)',
  external: 'oklch(0.32 0 0)',
} as const

/** The colours of lines in the dark theme (`--line-*` there); in the light they are the model's. */
export const DARK_LINES: Record<LineColour, string> = {
  red: '#f87171',
  orange: '#fb923c',
  yellow: '#facc15',
  green: '#4ade80',
  teal: '#2dd4bf',
  blue: '#60a5fa',
  purple: '#c084fc',
  pink: '#f472b6',
}

/** `external` is the ground of what is not ours: it is `muted` in the light. */
export type Colour = keyof typeof LIGHT | 'external'

/** An `oklch(L C H)` colour as `#rrggbb`, clipped to sRGB. */
export function oklchToHex(css: string): string {
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(css)
  if (!match) throw new Error(`Not an oklch colour: ${css}`)
  const [lightness, chroma, hue] = match.slice(1).map(Number) as [number, number, number]
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  // OKLab to linear sRGB (Björn Ottosson's matrices).
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return `#${linear
    .map((value) => {
      const clipped = Math.min(1, Math.max(0, value))
      const gamma = clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055
      return Math.round(gamma * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

/** The export's colours, as hex. */
export const COLOURS = Object.fromEntries(
  Object.entries({ ...LIGHT, external: LIGHT.muted }).map(([name, css]) => [name, oklchToHex(css)]),
) as Record<Colour, string>

/** A colour one sees through, `oklch(L C H / P%)`, as it looks on a ground given as hex. */
function over(css: string, ground: string): string {
  const [, colour, share] = /^(oklch\([^/]+?)\s*\/\s*([\d.]+)%\)$/.exec(css) ?? []
  if (colour === undefined) return oklchToHex(css)
  const at = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)
  const top = oklchToHex(`${colour})`)
  const mixed = [0, 1, 2].map((i) => Math.round(at(ground, i) + ((at(top, i) - at(ground, i)) * Number(share)) / 100))
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

/** The colours of the dark theme, as hex; a border, which is seen through there, as it looks on a card. */
export const DARK_COLOURS = {
  ...COLOURS,
  ...Object.fromEntries(Object.entries(DARK).map(([name, css]) => [name, over(css, oklchToHex(DARK.card))])),
} as Record<Colour, string>

/** The theme of a picture. */
export type Theme = 'light' | 'dark'
/** What a theme draws with: its tokens, and the colours of lines. */
export const THEMES: Record<Theme, { tokens: Record<Colour, string>; lines: Record<LineColour, string> }> = {
  light: { tokens: COLOURS, lines: LINE_COLOUR_HEX },
  dark: { tokens: DARK_COLOURS, lines: DARK_LINES },
}
