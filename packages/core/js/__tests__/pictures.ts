// Seeded pictures for the tools of the icons (#119, slice 4c): SVG as editors write it and as
// nobody should, whole files and the bodies of an Iconify set, right, wrong and cut, so that the
// core's reader and cleaner of an icon (src/svg_icon.rs) meet every turn of svgIcon.ts's; the sets
// of a workspace and of the libraries around it.
import type { OutsideSet } from './outside'

type Random = () => number
const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index))
const some = <T>(random: Random, list: readonly T[], odds: number): T[] => list.filter(() => random() < odds)

const ELEMENTS = ['g', 'g', 'defs', 'symbol', 'use', 'path', 'path', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'rect', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'svg', 'script', 'title', 'style', 'a', 'image', 'foreignObject', 'inkscape:grid', 'Path', 'text', '_x', 'g.1'] as const
const KEYS = ['fill', 'stroke', 'd', 'd', 'width', 'height', 'x', 'id', 'href', 'xlink:href', 'clip-path', 'transform', 'opacity', 'viewBox', 'onclick', 'class', 'xmlns', 'xml:space', 'style', 'style', 'points', 'FILL', 'data-x', '"', 'fill"', "it's", '\u{fc}'] as const
const VALUES = ['none', 'red', '#3366cc', 'currentColor', 'M0 0h24v24z', 'M 4,4\n\t  H 44', '  1  ', '', ' ', 'url(#a)', 'url(#a) url(#b)', 'URL(#a)', 'url( #a)', 'url(#1)', 'url(https://example.org/x)', 'url(#a', '#shape', '#1', '#a b', '#', '#a.b-c_d', 'https://example.org', 'a\\b', 'a>b', 'a<b', "it's", '\u{fc}ber', 'a\u{a0}b', '\u{feff}a', 'a\u{85}b', '&amp;', '&lt;', '&quot;', '&apos;', '&#65;', '&#x41;', '&#X41;', '&#0;', '&#xD800;', '&#1114112;', '&#99999999999999999999;', '&#32;&#32;x', '&nbsp;', '&constructor;', '&toString;', 'a&valueOf;b', '&hasOwnProperty;', '& amp;', '&amp;amp;', '&#59;', '&a1;', '~', '\u{7f}'] as const
const STYLES = ['fill:red', 'fill : red ', 'FILL:Red', 'stroke:none!important', 'stroke:none ! important', 'stroke:blue !IMPORTANT  ', 'opacity:.5!important;', 'fill', ':red', 'behavior:url(x)', 'fill:url(&quot;https://x&quot;)', 'fill:url(#a)', 'stro\u{212a}e:red', 'width:4', 'fill:&#59;red', 'fill:a:b', '', ' ; ', 'display:none', 'stroke-width:2\n', 'fill:&#x21;important', 'fill:red!important!important', 'fill:red!importan\u{17f}'] as const
const BOXES = ['0 0 24 24', '0 0 24 24', '0 0 24 24', '0 0 24 24', '0,0,24,24', ' 0  0\n24 , 24 ', ',0 0 24 24', '0 0 24', '0 0 24 24 24', '0 0 0 24', '0 0 -4 24', '-2 4 24.5 1e2', '0 0 0x18 24', '0 0 0b11 0o17', '0 0 0b 24', '0 0 0x 24', '0 0 +24 .5', '0 0 24. 5.', '0 0 . 24', '0 0 Infinity 24', '0 0 1e999 24', '0 0 1e-999 24', '0 0 NaN 24', '0 0 24px 24px', '-0x1 0 24 24', '0 0 1_0 24', '0 0 1e 24', '0 0 1e+2 24', '0 0 1E2 24', '\u{a0}0 0 24\u{3000}24', '0 0 inf 24', '', '0 0 &#50;4 24', '0 0 \u{664} 4'] as const
const LENGTHS = ['16', '24px', ' 24 px ', '1.5', '.5', '5.', '0', '0.0', '-4', '100%', '2em', '16 16', '1e2', '', '24PX', '00', '007'] as const

/** An attribute as written: quoted either way, bare, without a value, with spaces around its `=`. */
function attribute(random: Random, key: string, value: string): string {
  const roll = random()
  if (roll < 0.75) return value.includes('"') ? `${key}='${value}'` : `${key}="${value}"`
  if (roll < 0.85) return `${key} = '${value}'`
  if (roll < 0.92) return `${key}=${value}`
  if (roll < 0.97) return key
  return `${key}=`
}

function attributes(random: Random): string {
  return times(Math.floor(random() * 4), () => {
    const key = pick(random, KEYS)
    const value = key === 'style' ? times(1 + Math.floor(random() * 3), () => pick(random, STYLES)).join(';') : pick(random, VALUES)
    return `${pick(random, [' ', ' ', ' ', '\n  ', '\u{a0}'])}${attribute(random, key, value)}`
  }).join('')
}

/** What stands between the tags and is passed over, or not. */
const BETWEEN = ['', '', '', '', '\n  ', 'text', '<!-- a -->', '<!-->', '<!-- <path d="M9 9"/> -->', '<![CDATA[ <path/> ]]>', '<?pi x?>', '</path>', '</nope>', '</>', '&amp;', '<!x>'] as const

function element(random: Random, depth: number): string {
  const name = pick(random, ELEMENTS)
  const said = attributes(random)
  if (depth > 3 || random() < 0.5) return `<${name}${said}${pick(random, ['/>', '/>', '/>', ' />', `></${name}>`, `></${name} >`, '>'])}`
  const inside = times(Math.floor(random() * 4), () => pick(random, BETWEEN) + element(random, depth + 1)).join('')
  return `<${name}${said}>${inside}${pick(random, BETWEEN)}${random() < 0.95 ? `</${name}>` : ''}`
}

/** What stands inside a root: the body of an icon of a set. */
export const bodyOf = (random: Random): string => {
  const drawn = times(1 + Math.floor(random() * 4), () => element(random, 0)).join(pick(random, BETWEEN))
  return random() < 0.6 ? `${drawn}<path d="M0 0h${Math.floor(random() * 90)}"/>` : drawn
}

const BEFORE = ['', '', '', '', '', '<?xml version="1.0"?>\n', '\u{feff}', '<!-- drawn -->', '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">', '<!DOCTYPE svg [ <!ENTITY a "b"> ]>', '<!doctype svg><!entity x>', '<!', 'words ', '</svg>', '<?xml', '<!-- open', '<![CDATA[ open'] as const

/** A file somebody gives as an icon. */
export function svgText(random: Random): string {
  const roll = random()
  if (roll < 0.04) return pick(random, ['not even XML', '<html><body>hi</body></html>', '<', '<>', '< svg>', '<svg', '<svg ', '<svg>', '<svg/>', '<1/>', ' ', '<svg viewBox="0 0 1 1"', '<svg viewBox="0 0 1 1', '<svg viewBox=', '<svg viewBox', '<svg / viewBox="0 0 1 1">', '<svg =x>', '<svg:svg viewBox="0 0 1 1"><path/></svg:svg>', '<SVG viewBox="0 0 1 1"><path/></SVG>'])
  const size = random() < 0.7 ? ` viewBox="${pick(random, BOXES)}"` : ''
  const length = (name: string) => (random() < 0.4 ? ` ${name}="${pick(random, LENGTHS)}"` : '')
  const root = `<svg xmlns="http://www.w3.org/2000/svg"${size}${length('width')}${length('height')}${random() < 0.2 ? attributes(random) : ''}`
  const text = `${pick(random, BEFORE)}${root}>${bodyOf(random)}</svg>${pick(random, ['', '', '\n', '<svg/>', 'after'])}`
  // Now and then a file cut or with a character gone or put in anywhere.
  if (random() < 0.85) return text
  const at = Math.floor(random() * text.length)
  const points = [...text]
  return pick(random, [points.slice(0, at), [...points.slice(0, at), ...points.slice(at + 1)], [...points.slice(0, at), pick(random, ['<', '>', '"', '/', ' ', '=', '&', "'"]), ...points.slice(at)]]).join('') || ' '
}

/** The names of icons: some an array index, some alike once a file is named by them. */
export const ICON_NAMES = ['billing', 'ledger', 'a-b', 'a--b', 'a-', '12', '7', '007', '4294967295', 'constructor', 'x1', 'cash-box', 'n'.repeat(80)] as const

/** A set in Iconify's JSON form, its details said, half said or not, one icon in a few of a wrong shape. */
export function iconifyText(random: Random): string {
  if (random() < 0.08) return pick(random, ['nope', '{', '[]', 'null', '5', '{}', '{"prefix":"a"}', '{"prefix":"a","icons":[]}', '{"prefix":5,"icons":{}}', '{"prefix":"Bad Prefix","icons":{}}', '{"prefix":"","icons":{}}', '{"prefix":"\\u00fc","icons":{}}', '\u{feff}{"prefix":"a","icons":{}}', '{"prefix":"a","icons":{},}'])
  const size = () => pick(random, [0, 16, 24, -2, 0.5, 1e21, 1e-7, 24.5, '24', null, -0, 12345678901234567890])
  const sizes = (odds: number) => Object.fromEntries(some(random, ['left', 'top', 'width', 'height'], odds).map((key) => [key, random() < 0.6 ? 24 : size()]))
  const turned = () => Object.fromEntries(some(random, ['rotate', 'hFlip', 'vFlip'], 0.08).map((key) => [key, pick(random, [0, 1, false, true, '', 'x', null, [], {}])]))
  const icon = () => (random() < 0.05 ? pick(random, [null, 'x', [], {}, { body: 5 }]) : { body: bodyOf(random), ...sizes(0.2), ...turned() })
  const named = [...some(random, ICON_NAMES, 0.25), ...some(random, ['Bad Name', '', '-a', 'ü', 'a:b', '__proto__', 'n'.repeat(81)], 0.04)]
  // Written by hand: an object of JavaScript would put its own order on the names, and `__proto__` out of it.
  const icons = `{${named.sort(() => random() - 0.5).map((name) => `${JSON.stringify(name)}:${JSON.stringify(icon())}`).join(',')}}`
  const words = (list: readonly unknown[]) => pick(random, list)
  const info = {
    ...(random() < 0.8 && { name: words(['Demo Icons', ' Demo ', '', 5]) }),
    ...(random() < 0.6 && { author: words([{ name: 'Demo Studio' }, { name: ' ' }, {}, 'Demo Studio', null]) }),
    ...(random() < 0.85 && { license: words([{ title: 'MIT', spdx: 'MIT' }, { title: 'Own work' }, { title: ' Own work ', spdx: ' ' }, { spdx: 5 }, 'MIT']) }),
  }
  const rest = { ...(random() < 0.85 && { info: random() < 0.95 ? info : pick(random, [null, [], 'x']) }), ...sizes(0.4) }
  return `{"prefix":${JSON.stringify(pick(random, ['demo', 'demo', 'demo', 'acme', 'aws', 'p'.repeat(41)]))},${JSON.stringify(rest).slice(1, -1)}${Object.keys(rest).length > 0 ? ',' : ''}"icons":${icons}${random() < 0.1 ? ',"aliases":{"home":{"parent":"billing"}}' : ''}}`
}

const plain = (said: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${said}"/></svg>`

/** The sets of the client's libraries, made anew for each session: one in both, one the workspace may hold, a picture that is gone. */
export const libraries = (): { browser: OutsideSet[]; space: OutsideSet[] } => ({
  browser: [
    { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd', icons: { billing: plain('M1 1h2'), ledger: plain('M2 2h2'), '12': plain('M3 3h2'), gone: null } },
    { prefix: 'zoo', name: 'acme Symbols', licence: 'MIT', icons: { lion: plain('M4 4h2'), 'aws-lion': plain('M5 5h2') } },
    { prefix: 'ten', name: '10 marks', licence: 'CC0-1.0', author: '', icons: { a: plain('M6 6h2') } },
  ],
  space: [
    { prefix: 'acme', name: 'Acme of the space', licence: 'MIT', icons: { billing: plain('M7 7h2'), safe: plain('M8 8h2') } },
    { prefix: 'team', name: 'Team & friends', licence: 'Own work', icons: { crown: plain('M9 9h2'), gone: null } },
    { prefix: 'empty', name: 'Empty', licence: 'MIT', icons: {} },
  ],
})
