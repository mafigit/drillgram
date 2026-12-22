import { tableOf } from '../own'
// SVG icons that people bring (#104). Such a file is untrusted, and in a shared workspace or
// space it is somebody else's. It is sanitised once, here, into one narrow form: an allow-list of
// elements and attributes, values of plain ASCII without quotes, angle brackets, ampersands or
// backslashes, no `url()` but to an id of its own, no `href` but to one, no text, no spaces
// between tags, attributes in the order of their names. Everywhere else (where an event is
// applied, where a saved workspace is read, on the server: apps/server/internal/icons) that form
// is only checked, by `isSanitisedSvg`, which needs no parser. The cases of the check are shared
// with the server: apps/server/internal/icons/testdata/svg.json.

/** The most an icon may be once it is sanitised, in characters (which are bytes: the form is ASCII). */
export const MAX_ICON_SVG = 32 * 1024
/** The most a file may be before it is sanitised: an editor's file carries much that goes. */
export const MAX_ICON_FILE = 1024 * 1024
/** A part of an icon's name, and a set's prefix: lower-case letters, digits and hyphens. */
export const ICON_PART = /^[a-z0-9][a-z0-9-]*$/

const NS = 'http://www.w3.org/2000/svg'
const ROOT = `<svg xmlns="${NS}"`

/** The elements an icon may have: shapes, groups and what they refer to inside the icon. */
const ELEMENTS: ReadonlySet<string> = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect',
  'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask',
])
/** The elements that draw something, if they are not only defined for others to use. */
const DRAWN: ReadonlySet<string> = new Set(['path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'use'])
const DEFINED_ONLY: ReadonlySet<string> = new Set(['defs', 'clipPath', 'mask', 'symbol', 'linearGradient', 'radialGradient'])

/** What a style may say, as an attribute of its own: SVG's presentation attributes the icon keeps. */
const PRESENTATION = [
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'clip-path', 'clip-rule', 'mask', 'color',
  'display', 'visibility', 'stop-color', 'stop-opacity', 'vector-effect', 'shape-rendering', 'paint-order', 'overflow',
]
const STYLE_PROPERTIES: ReadonlySet<string> = new Set(PRESENTATION)
/** The attributes an icon may have, on any of its elements. `xmlns` only on the root, and only SVG's. */
const ATTRIBUTES: ReadonlySet<string> = new Set([
  ...PRESENTATION,
  'viewBox', 'preserveAspectRatio', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr',
  'd', 'points', 'pathLength', 'transform', 'id', 'href', 'offset', 'gradientUnits', 'gradientTransform', 'spreadMethod',
  'clipPathUnits', 'maskUnits', 'maskContentUnits',
])

/** Printable ASCII without `"`, `&`, `<`, `>` and `\`: nothing that needs an entity, nothing that escapes in CSS. */
const PLAIN = /^[\x20\x21\x23-\x25\x27-\x3B\x3D\x3F-\x5B\x5D-\x7E]*$/
const LOCAL_ID = /^#[A-Za-z_][\w.-]*$/
const LOCAL_URL = /url\(#[A-Za-z_][\w.-]*\)/g

/** Whether a value of an attribute may stand in an icon: plain, and pointing at nothing outside it. */
function fineValue(name: string, value: string): boolean {
  if (!PLAIN.test(value)) return false
  if (name === 'href') return LOCAL_ID.test(value)
  return !/url\(/i.test(value.replace(LOCAL_URL, ''))
}

const TAG = /<(\/?)([A-Za-z]+)((?: [A-Za-z][A-Za-z0-9-]*="[^"]*")*)(\/?)>/y
const ATTRIBUTE = / ([A-Za-z][A-Za-z0-9-]*)="([^"]*)"/g

/**
 * Whether a text is an icon in the form `sanitiseSvg` writes: one `svg` of SVG's namespace with
 * a viewBox, only elements and attributes of the allow-list, values that are plain and point at
 * nothing outside the icon, no text, nothing between the tags, at most `MAX_ICON_SVG`.
 */
export function isSanitisedSvg(text: unknown): boolean {
  if (typeof text !== 'string' || text.length > MAX_ICON_SVG || !text.startsWith(ROOT)) return false
  const open: string[] = []
  let at = 0
  while (at < text.length) {
    TAG.lastIndex = at
    const tag = TAG.exec(text)
    if (!tag) return false
    at = TAG.lastIndex
    const [, end, name, attributes, closed] = tag as unknown as [string, string, string, string, string]
    if (end) {
      if (attributes || closed || open.pop() !== name) return false
      if (open.length === 0) return at === text.length
      continue
    }
    const root = at === tag[0].length
    if (root ? name !== 'svg' : name === 'svg' || !ELEMENTS.has(name)) return false
    const seen = new Set<string>()
    for (const [, key, value] of attributes.matchAll(ATTRIBUTE) as Iterable<[string, string, string]>) {
      if (seen.has(key)) return false
      seen.add(key)
      if (key === 'xmlns' ? !root || value !== NS : !ATTRIBUTES.has(key) || !fineValue(key, value)) return false
    }
    if (root && (closed || !seen.has('viewBox'))) return false
    if (!closed) open.push(name)
  }
  return false
}

interface Element {
  name: string
  attributes: Map<string, string>
  children: Element[]
}

/** What sanitising gives: the icon, or why there is none, in a sentence for its user. */
export type Sanitised = { svg: string } | { refused: string }

const NO_SVG = 'This is no SVG.'
const ENTITIES_DECLARED = 'It declares entities of its own, which an icon must not.'
const NOTHING_LEFT = 'Nothing of it can be shown once it is cleaned.'
const NO_SIZE = 'It has no size: neither a viewBox nor a width and height.'
const TOO_LARGE = 'It is larger than 32 KB once cleaned.'
const FILE_TOO_LARGE = 'The file is larger than 1 MB: too large for an icon.'

/**
 * An SVG in the narrow form of an icon (see above): what may run, load from outside or is no
 * part of the picture is left out, a `style` becomes attributes, a root of a width and height
 * alone gets their viewBox, so it scales. Sanitising what this gave gives it again.
 */
export function sanitiseSvg(text: string): Sanitised {
  if (typeof text !== 'string') return { refused: NO_SVG }
  if (text.length > MAX_ICON_FILE) return { refused: FILE_TOO_LARGE }
  const root = parse(text)
  if (typeof root === 'string') return { refused: root }
  if (root.name !== 'svg') return { refused: NO_SVG }
  const viewBox = sizeOf(root)
  if (viewBox === undefined) return { refused: NO_SIZE }
  const kept = cleaned(root, true)
  kept.attributes.delete('width')
  kept.attributes.delete('height')
  kept.attributes.set('viewBox', viewBox)
  if (!draws(kept)) return { refused: NOTHING_LEFT }
  const svg = written(kept, true)
  return svg.length > MAX_ICON_SVG ? { refused: TOO_LARGE } : { svg }
}

/** The viewBox of the root: its own when it is four numbers and a size, else one of its width and height. */
function sizeOf(root: Element): string | undefined {
  const box = root.attributes.get('viewBox')?.trim().split(/[\s,]+/)
  if (box?.length === 4 && box.every((n) => Number.isFinite(Number(n)) && n !== '') && Number(box[2]) > 0 && Number(box[3]) > 0) return box.join(' ')
  const length = (name: string) => {
    const said = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/.exec(root.attributes.get(name) ?? '')
    return said && Number(said[1]) > 0 ? said[1] : undefined
  }
  const [width, height] = [length('width'), length('height')]
  return width && height ? `0 0 ${width} ${height}` : undefined
}

/** An element with only what an icon may have: elements of the allow-list, their attributes, styles as attributes. */
function cleaned(element: Element, root: boolean): Element {
  const attributes = new Map<string, string>()
  const keep = (name: string, value: string) => {
    const tidy = value.replace(/\s+/g, ' ').trim()
    if (ATTRIBUTES.has(name) && fineValue(name, tidy)) attributes.set(name, tidy)
  }
  for (const [name, value] of element.attributes) {
    if (name === 'style') continue
    keep(name === 'xlink:href' ? 'href' : name, value)
  }
  // A style says more than an attribute, as CSS has it.
  for (const declaration of (element.attributes.get('style') ?? '').split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 0) continue
    const property = declaration.slice(0, colon).trim().toLowerCase()
    const value = declaration.slice(colon + 1).replace(/!important\s*$/i, '')
    if (STYLE_PROPERTIES.has(property)) keep(property, value)
  }
  const children = element.children
    .filter((child) => ELEMENTS.has(child.name) && child.name !== 'svg')
    .map((child) => cleaned(child, false))
    // A `use` that points at nothing inside the icon draws nothing.
    .filter((child) => child.name !== 'use' || child.attributes.has('href'))
  return { name: root ? 'svg' : element.name, attributes, children }
}

/** Whether an element draws something: a shape that is not only defined for others. */
function draws(element: Element): boolean {
  return element.children.some((child) => !DEFINED_ONLY.has(child.name) && (DRAWN.has(child.name) || draws(child)))
}

function written(element: Element, root: boolean): string {
  const names = [...element.attributes.keys()].sort()
  const attributes = (root ? ` xmlns="${NS}"` : '') + names.map((name) => ` ${name}="${element.attributes.get(name)}"`).join('')
  if (element.children.length === 0) return `<${element.name}${attributes}/>`
  return `<${element.name}${attributes}>${element.children.map((child) => written(child, false)).join('')}</${element.name}>`
}

const NAMED_ENTITIES: Record<string, string> = tableOf({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })

/** A value with XML's entities read; an entity XML does not know stays as it is written (and is then no plain value). */
function decoded(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (entity, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
    }
    return NAMED_ENTITIES[name] ?? entity
  })
}

const NAME = /[A-Za-z_][\w:.-]*/y
const ATTRIBUTE_NAME = /[^\s=/>]+/y
const UNQUOTED = /[^\s>]+/y

/**
 * The first element of an XML text with all inside it, read leniently: declarations,
 * comments, CDATA and text are passed over. A refusal when it is no XML at all, or declares
 * entities (which can grow a small file into a huge one).
 */
function parse(text: string): Element | string {
  const stack: Element[] = []
  let root: Element | undefined
  let at = 0
  const skipTo = (end: string) => {
    const found = text.indexOf(end, at)
    at = found < 0 ? text.length : found + end.length
  }
  while (at < text.length) {
    const lt = text.indexOf('<', at)
    if (lt < 0) break
    at = lt
    if (text.startsWith('<?', at)) skipTo('?>')
    else if (text.startsWith('<!--', at)) skipTo('-->')
    else if (text.startsWith('<![CDATA[', at)) skipTo(']]>')
    else if (text.startsWith('<!', at)) {
      const close = text.indexOf('>', at)
      const declaration = text.slice(at, close < 0 ? undefined : close)
      if (declaration.includes('[') || /<!ENTITY/i.test(text)) return ENTITIES_DECLARED
      at = close < 0 ? text.length : close + 1
    } else if (text.startsWith('</', at)) {
      NAME.lastIndex = at + 2
      const name = NAME.exec(text)?.[0]
      skipTo('>')
      const open = name === undefined ? -1 : stack.map((element) => element.name).lastIndexOf(name)
      if (open >= 0) stack.length = open
      if (root && stack.length === 0) break
    } else {
      NAME.lastIndex = at + 1
      const name = NAME.exec(text)?.[0]
      if (name === undefined) return NO_SVG
      at = NAME.lastIndex
      const element: Element = { name, attributes: new Map(), children: [] }
      let closed = false
      for (;;) {
        while (at < text.length && /\s/.test(text[at]!)) at++
        if (at >= text.length) return NO_SVG
        if (text.startsWith('/>', at)) {
          closed = true
          at += 2
          break
        }
        if (text[at] === '>') {
          at++
          break
        }
        ATTRIBUTE_NAME.lastIndex = at
        const attribute = ATTRIBUTE_NAME.exec(text)?.[0]
        if (attribute === undefined) return NO_SVG
        at = ATTRIBUTE_NAME.lastIndex
        while (/\s/.test(text[at] ?? '')) at++
        let value = ''
        if (text[at] === '=') {
          at++
          while (/\s/.test(text[at] ?? '')) at++
          const quote = text[at]
          if (quote === '"' || quote === "'") {
            const end = text.indexOf(quote, at + 1)
            if (end < 0) return NO_SVG
            value = text.slice(at + 1, end)
            at = end + 1
          } else {
            UNQUOTED.lastIndex = at
            value = UNQUOTED.exec(text)?.[0] ?? ''
            at += value.length
          }
        }
        element.attributes.set(attribute, decoded(value))
      }
      if (stack.length > 0) stack.at(-1)!.children.push(element)
      else if (root) break
      else root = element
      if (!closed) stack.push(element)
      else if (stack.length === 0) break
    }
  }
  return root ?? NO_SVG
}

/** The name of an icon from its file's: lower case, everything but letters and digits a hyphen. Nothing left: none. */
export function iconNameOfFile(fileName: string): string | undefined {
  const base = (fileName.split(/[\\/]/).pop() ?? '').replace(/\.svg$/i, '')
  return slug(base)
}

/** A prefix for a set of this name, as an icon's name is made of a file's. */
export function iconPrefixOf(name: string): string | undefined {
  return slug(name)?.slice(0, 40).replace(/-+$/, '')
}

function slug(text: string): string | undefined {
  const made = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return made === '' ? undefined : made
}

/** What a set says of itself. */
export interface IconSetInfo {
  prefix: string
  name: string
  /** Its licence, as an SPDX id where there is one ("MIT"), or in words ("Own work"); empty when not said. */
  licence: string
  author?: string
}

/** A set read from a file: its details, its icons sanitised by name, and what could not come, each with why. */
export type ReadIconSet = { details: IconSetInfo; icons: Record<string, string>; skipped: { name: string; reason: string }[] } | { refused: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const number = (...values: unknown[]) => values.find((value): value is number => typeof value === 'number' && Number.isFinite(value))

/**
 * A set of Iconify's JSON form (`@iconify-json/*`, `icons.json`): its prefix, name, author and
 * licence (`info.license.spdx`), and each icon as an SVG of its own, sanitised. Aliases are left out.
 */
export function readIconify(json: unknown): ReadIconSet {
  if (!isObject(json) || typeof json.prefix !== 'string' || !isObject(json.icons)) return { refused: 'This is no Iconify set: it has no prefix and no icons.' }
  const prefix = json.prefix
  if (!ICON_PART.test(prefix)) return { refused: `Its prefix "${prefix}" is not lower-case letters, digits and hyphens.` }
  const info = isObject(json.info) ? json.info : {}
  const licence = isObject(info.license) ? text(info.license.spdx) || text(info.license.title) : ''
  const author = isObject(info.author) ? text(info.author.name) : ''
  const details: IconSetInfo = { prefix, name: text(info.name) || prefix, licence, ...(author && { author }) }
  const icons: Record<string, string> = {}
  const skipped: { name: string; reason: string }[] = []
  for (const [name, icon] of Object.entries(json.icons)) {
    if (!ICON_PART.test(name)) {
      skipped.push({ name, reason: 'Its name is not lower-case letters, digits and hyphens.' })
      continue
    }
    if (!isObject(icon) || typeof icon.body !== 'string') {
      skipped.push({ name, reason: 'It has no picture.' })
      continue
    }
    if (icon.rotate || icon.hFlip || icon.vFlip) {
      skipped.push({ name, reason: 'It is turned or mirrored, which the import does not take.' })
      continue
    }
    const box = [number(icon.left, json.left) ?? 0, number(icon.top, json.top) ?? 0, number(icon.width, json.width) ?? 16, number(icon.height, json.height) ?? 16]
    const sanitised = sanitiseSvg(`<svg xmlns="${NS}" viewBox="${box.join(' ')}">${icon.body}</svg>`)
    if ('refused' in sanitised) skipped.push({ name, reason: sanitised.refused })
    else icons[name] = sanitised.svg
  }
  return { details, icons, skipped }
}
