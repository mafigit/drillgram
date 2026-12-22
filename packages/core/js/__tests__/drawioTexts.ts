// Seeded draw.io diagrams for the differential of the core's reader (#119; imports.drawings.spec.ts),
// made as somebody draws: shapes of draw.io's and its libraries', groups, containers round their
// cells and round what lies in them, lanes, classes and tables as stacks of rows, HTML labels,
// `<object>` wrappers with placeholders, edges bound, loose, through points and with labels of their
// own, layers; on pages written out or packed, in a file, alone, in an SVG or in a PNG; and with
// what draw.io rarely or never writes.
import { deflateRawSync, deflateSync, constants } from 'node:zlib'
import { brokenXml, pick, seeded } from './xmlTexts'

type Random = () => number
type Attributes = Record<string, string | number>

const chance = (random: Random, of: number) => random() < of
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;')
const attributes = (said: Attributes) => Object.entries(said).map(([key, value]) => ` ${key}="${escaped(String(value))}"`).join('')

const OURS = ['rect', 'rectangle', 'label', 'process', 'ellipse', 'doubleEllipse', 'rhombus', 'triangle', 'hexagon', 'cylinder', 'cylinder2', 'cylinder3', 'datastore', 'cloud', 'document', 'parallelogram', 'trapezoid', 'step', 'card', 'callout', 'note', 'folder', 'tape', 'internalStorage', 'cube', 'cross', 'singleArrow', 'doubleArrow', 'manualInput', 'delay', 'display', 'dataStorage', 'offPageConnector', 'loopLimit', 'sumEllipse', 'orEllipse', 'star', 'text', 'umlActor', 'actor', 'mxgraph.c4.person', 'mxgraph.c4.person2'] as const
const FLOW = ['process', 'decision', 'database', 'document', 'multi-document', 'terminator', 'start_1', 'start_2', 'on-page_reference', 'off-page_reference', 'predefined_process', 'manual_input', 'delay', 'display', 'data', 'preparation', 'stored_data', 'sequential_data', 'paper_tape', 'merge_or_storage', 'extract_or_measurement', 'loop_limit', 'internal_storage', 'card', 'or', 'summing_function', 'collate', 'annotation_1', 'annotation_2', 'summing'] as const
const STENCILS = ['mxgraph.aws4.lambda', 'mxgraph.azure.cloud', 'mxgraph.cisco.routers.router', 'umlLifeline', 'line', 'partialRectangle', 'stencil(7VjbU)', 'Rect', 'toString', ''] as const
const COLOURS = ['#dae8fc', '#D5E8D4', '#ffe6cc', '#fff2cc', '#f8cecc', '#e1d5e7', '#f5f5f5', '#ffffff', '#000000', '#000', '#6c8ebf', '#82b366', '#b85450', '#1e1e1e', 'none', 'default', 'inherit', 'red', 'black', 'BLACK'] as const
const ODD_COLOURS = ['', 'nope', '#12', '#ff000080', 'url(#x)', 'light-dark(#fff, #000)', 'rgb(1,2,3)', 'transparent', 'blue ', '#GGGGGG', '#ABC', 'currentColor'] as const
const NUMBERS = ['0', '1', '2', '4', '12', '20', '0.5', '90', '360', '45'] as const
const ODD_NUMBERS = ['', ' ', 'x', '-1', '-45', '720', '1e3', '0x10', 'Infinity', 'NaN', '1e-7', '100', '1,5', '.5', '5.', '+3', '1e400', '99.996'] as const
const PIXEL = 'data:image/png,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const IMAGES = [PIXEL, PIXEL.replace(',', ';base64,'), 'img/lib/azure2/compute.svg', 'https://example.org/a.png', 'data:image/svg+xml,PHN2Zy8+', 'data:image/jpeg,AAAA', 'data:image/bmp,AAAA', 'data:image/png,not base64!', 'data:image/png,', 'data:text/html,PGI+', ''] as const
const TAME = ['Shop', 'Orders', 'Web App', 'Pay', 'Reads from', 'Notes', 'Bank', 'Größe 名前', 'Cart service', 'Queue'] as const
const PLAIN = ['', ' ', 'two\nlines', 'a\n\n  b\n', '# head\n# more', 'x\n1. one', 'a\n- b', 'a\n*c* _d_ <i> [x](y) `z` ~|', 'a & b', 'x\na &amp; b', '💡', '%room%', '%a% and %b%', '%label% %id%', '%', '%%', '100%', '%nope% %room%', '\u00a0', '日本語\n説明', 'a\r\nb', 'x'.repeat(200)] as const
const HTML = ['<b>Web</b> App', 'Web App<br>Serves <i>pages</i>', '<div>Shop</div><div>Sells things</div>', '<p style="margin:0">a</p><p>b</p>', 'a<br/>b<BR />c', '<ul><li>one</li><li>two</li></ul>', '<table><tr><td>1</td><td>2</td></tr><tr><th>3</th ></tr></table>', '&laquo;interface&raquo;<br><b>Order</b>', '&nbsp;', '&lt;b&gt;', '&#65;&#x42;&#x110000;', '&nope; &amp;amp; &;', 'a < b', '<font color="#fff">x</font>', '<h1>Title</h1>text', '<<b>br>x', '<br', '&Ouml;l &euro;&hellip;', '<span', '<hr>&copy', '&#0;', 'x<!-- y -->z', '<pre>a\nb</pre>', '<brx>y'] as const
const MEMBERS = ['+ id: int', '- total: Money', '# name: String [0..1]', 'count', '+ pay(): void', '- find(id: int, by: Text = "x"): Order', '~ close()', '+ {static} x: int', 'size: int = 0', 'NEW', 'PAID', '$x', 'näme', '1st', 'a note, not a member!', '', '+ /derived: int', 'x: List<T> {readOnly}', '--', '(', 'f(', '名前', 'Ⅷ', '½'] as const
const NAMES = ['Order', '«interface»\nOrder', '<<enumeration>>\nKind', '«enum»\nState', '«dataType» \nMoney', '«entity»\n«interface»\nX', 'Order\n«interface»', '«constructor»\nX', '«»\nX', '« a »', 'Two\nNames', '', '<<Interface>>'] as const
const CELLS = ['PK', 'FK', 'UK', 'pk', 'PK,FK', 'FK , PK', 'PK, UK', 'id', 'int', 'id: int', 'name text', 'name : varchar(20)', '', ' ', 'a:b', 'x'] as const
const ODD_IDS = ['a-b', 'a_b', 'a.b', 'über', '日本', '💡', 'constructor', '__proto__', 'toString', '1', ' ', 'c1', 'c2', 'c3', ''] as const

/** The cells of a page, as the XML in `<root>`; `wild`, with what draw.io rarely or never writes. */
export function madeCells(random: Random, wild: boolean): string {
  const odd = (of = 0.06) => wild && chance(random, of)
  const some = (n: number) => Math.floor(random() * n)
  const grid = pick(random, [1, 10, 20])
  const place = () => (odd(0.02) ? pick(random, ODD_NUMBERS) : (some(40) - 4) * grid + (odd() ? pick(random, [0.5, 1 / 3, 0.005]) : 0))
  const size = () => (odd(0.03) ? pick(random, ['', '0', '-40', '3', 'x', '7.77']) : (some(12) + 1) * 10)
  const colour = () => (odd() ? pick(random, ODD_COLOURS) : pick(random, COLOURS))
  const number = () => (odd() ? pick(random, ODD_NUMBERS) : pick(random, NUMBERS))
  const all: { id: string; vertex: boolean }[] = []
  const xml: string[] = []
  const idOf = () => (odd() ? pick(random, ODD_IDS) : `c${all.length + 1}`)
  const known = () => (all.length === 0 || odd(0.04) ? pick(random, ['nobody', '1', '0', '']) : pick(random, all).id)
  const label = (html: boolean) => (odd(0.004) ? pick(random, ['%constructor%', '&#xD800;', '%valueOf% %a%']) : html && chance(random, 0.6) ? pick(random, HTML) : chance(random, wild ? 0.5 : 0.15) ? pick(random, PLAIN) : pick(random, TAME))
  const looks = () => [
    ...(chance(random, 0.4) ? [`fillColor=${colour()}`] : []),
    ...(chance(random, 0.3) ? [`strokeColor=${colour()}`] : []),
    ...(chance(random, 0.15) ? [`fontColor=${colour()}`] : []),
    ...(chance(random, 0.08) ? [`gradientColor=${colour()}`] : []),
    ...(chance(random, 0.1) ? [`rotation=${number()}`] : []),
    ...(chance(random, 0.15) ? [`strokeWidth=${number()}`] : []),
    ...(chance(random, 0.1) ? [`opacity=${number()}`] : []),
    ...(chance(random, 0.15) ? [`fontSize=${number()}`] : []),
    ...(chance(random, 0.15) ? [`dashed=${pick(random, ['1', '1', '0'])}`] : []),
    ...(chance(random, 0.1) ? [`dashPattern=${pick(random, ['1 1', '1 4', '3 3', '8 8', '1.5', '2,2', ' 1 2', '', '0 1', 'x', '1.6 1'])}`] : []),
    ...(chance(random, 0.05) ? ['fixDash=1'] : []),
    ...(chance(random, 0.15) ? [`verticalLabelPosition=${pick(random, ['bottom', 'top', 'middle'])}`] : []),
    ...(chance(random, 0.15) ? [`verticalAlign=${pick(random, ['bottom', 'top', 'middle'])}`] : []),
    ...(chance(random, 0.1) ? [`perimeter=${pick(random, ['ellipsePerimeter', 'rhombusPerimeter'])}`] : []),
    ...(odd() ? [pick(random, ['=', 'a', ' = ', 'shape', 'image', 'text', 'swimlane=1', 'shape=', ' ellipse ', 'fillColor = red'])] : []),
  ]
  const styled = (parts: string[]) => {
    const said = parts.filter((part) => part !== '').join(';')
    return said === '' ? '' : `${said}${chance(random, 0.9) ? ';' : ''}`
  }
  const geometry = (said: Attributes, inside = '') => `<mxGeometry${attributes(said)} as="geometry"${inside === '' ? '/>' : `>${inside}</mxGeometry>`}`
  const cell = (value: string, style: string, said: Attributes, inside: string, id = idOf()): string => {
    all.push({ id, vertex: said.vertex === 1 })
    const hidden: Attributes = chance(random, 0.03) ? { visible: 0 } : {}
    if (chance(random, 0.12) || /%[^%]+%/.test(value)) {
      const tag = pick(random, ['object', 'UserObject'])
      const data: Attributes = { label: value, ...(chance(random, 0.8) && { placeholders: 1 }), ...(chance(random, 0.6) && { room: pick(random, ['B12', '<b>x</b> & y', '%a%', '']) }), ...(chance(random, 0.4) && { a: 'one' }), id }
      xml.push(`<${tag}${attributes(data)}><mxCell${attributes({ style, ...said, ...hidden })}>${inside}</mxCell></${tag}>`)
    } else xml.push(`<mxCell${attributes({ id, value, style, ...said, ...hidden })}>${inside}</mxCell>`)
    return id
  }
  const vertex = (value: string, style: string, parent: string, x: string | number, y: string | number, width: string | number, height: string | number) =>
    cell(value, style, { vertex: 1, ...(!odd(0.03) && { parent: odd(0.03) ? known() : parent }) }, odd(0.03) ? '' : geometry({ ...(!(x === 0 && chance(random, 0.5)) && { x }), y, width, height, ...(odd(0.03) && { relative: 1 }) }))
  const shapeStyle = (): string[] => {
    const way = random()
    if (way < 0.25) return ['rounded=0']
    if (way < 0.45) return [`shape=${pick(random, OURS)}`]
    if (way < 0.6) return [pick(random, OURS)]
    if (way < 0.7) return [`shape=mxgraph.flowchart.${pick(random, FLOW)}`]
    if (way < 0.8) return [`shape=${pick(random, STENCILS)}`]
    if (way < 0.9) return [pick(random, ['shape=image', 'image', 'image;aspect=fixed']), `image=${pick(random, IMAGES)}`]
    if (way < 0.95) return [pick(random, ['text', 'edgeLabel', 'text;align=left'])]
    return []
  }
  const shape = (parent: string, x = place(), y = place()): string => {
    const html = chance(random, 0.6)
    return vertex(label(html), styled([...shapeStyle(), ...looks(), html ? 'html=1' : '']), parent, x, y, size(), size())
  }
  const layer = () => (chance(random, 0.1) ? 'layer' : '1')
  const stack = (parent: string): void => {
    const html = chance(random, 0.5)
    const isTable = chance(random, 0.4)
    const name = pick(random, NAMES)
    const [width, rows] = [160, some(5)]
    const id = vertex(html ? escaped(name).replace(/&#10;/g, '<br>') : name, styled([isTable && !odd(0.2) ? 'shape=table' : 'swimlane', `childLayout=${isTable ? 'tableLayout' : 'stackLayout'}`, `fontStyle=${pick(random, ['0', '1', '2', '3', '4', '5', '6', '-1', '1.9', '-2', '-3'])}`, html ? 'html=1' : '', ...looks()]), parent, place(), place(), width, 30 + rows * 26)
    for (let row = 0; row < rows; row++) {
      const y = 30 + row * 26
      if (isTable || chance(random, 0.15)) {
        const line = vertex(odd() ? 'row' : '', styled([`shape=${pick(random, ['tableRow', 'tableRow', 'partialRectangle'])}`]), id, 0, y, width, 26)
        const many = some(4)
        for (let at = 0; at < many; at++) {
          const one = vertex(pick(random, CELLS), styled(['shape=partialRectangle', html ? 'html=1' : '']), line, (many - at) * 40, 0, 40, 26)
          if (odd(0.02)) vertex('deep', '', one, 0, 0, 5, 5)
        }
      } else if (chance(random, 0.1)) vertex('', 'line;strokeWidth=1', id, 0, y, width, 8)
      else vertex(pick(random, MEMBERS) + (chance(random, 0.1) ? `\n${pick(random, MEMBERS)}` : ''), styled(['text', ...(odd(0.03) ? ['container=1'] : [])]), id, 0, y, width, 26)
    }
  }
  const container = (parent: string, depth: number): void => {
    const [x, y, width, height] = [some(20) * 20, some(20) * 20, 200 + some(10) * 20, 160 + some(8) * 20]
    const style = pick(random, [['swimlane'], ['shape=swimlane'], ['container=1'], ['rounded=1', 'container=1'], ['group'], ['group', 'container=1'], [], ['shape=mxgraph.aws4.group', 'container=1'], ['swimlane', 'horizontal=0']])
    const id = vertex(style.length === 0 ? '' : label(false), styled([...style, ...(style.length === 0 ? [] : looks())]), parent, x, y, width, height)
    // Its cells inside it, or beside it where it lies.
    const inside = chance(random, 0.65)
    const [ax, ay] = inside ? [0, 0] : [x, y]
    for (let n = some(4); n > 0; n--) {
      if (depth < 3 && chance(random, 0.25)) container(inside ? id : parent, depth + 1)
      else shape(inside ? id : parent, ax + 10 + some(8) * 10, ay + 10 + some(6) * 10)
    }
  }
  const edge = (parent: string): void => {
    const html = chance(random, 0.4)
    const point = (as?: string) => `<mxPoint${attributes({ ...(!odd(0.03) && { x: place() }), y: place(), ...(as !== undefined && { as }) })}/>`
    const loose = chance(random, 0.35)
    const points = chance(random, 0.35) ? `<Array as="points">${Array.from({ length: some(4) }, () => (odd() ? '<other/>' : point())).join('')}</Array>` : ''
    const inside = [...(loose || chance(random, 0.2) ? [point('sourcePoint')] : []), ...(loose || chance(random, 0.2) ? [point('targetPoint')] : []), points].join('')
    const arrows = [...(chance(random, 0.3) ? [`startArrow=${pick(random, ['none', 'classic', 'block', 'ERmany', ''])}`] : []), ...(chance(random, 0.4) ? [`endArrow=${pick(random, ['none', 'none', 'classic', 'open', ''])}`] : [])]
    const id = cell(chance(random, 0.5) ? '' : label(html), styled([...arrows, ...looks(), html ? 'html=1' : '']), { edge: 1, ...(odd(0.02) && { vertex: pick(random, [0, 1]) }), parent, ...(!(loose && chance(random, 0.8)) && { source: known() }), ...(!(loose && chance(random, 0.6)) && { target: known() }) }, odd(0.05) ? '' : geometry({ relative: 1 }, inside))
    if (chance(random, 0.2)) vertex(label(false), 'edgeLabel;resizable=0', id, 0, 0, 0, 0)
    if (chance(random, 0.05)) vertex(label(false), 'swimlane', id, 0, 0, 30, 30)
  }
  xml.push(odd(0.1) ? `<object${attributes({ label: '', room: 'file', id: '0' })}><mxCell/></object>` : '<mxCell id="0"/>', '<mxCell id="1" parent="0"/>')
  if (chance(random, 0.3)) xml.push(`<mxCell${attributes({ id: 'layer', parent: '0', ...(chance(random, 0.4) && { visible: 0 }) })}/>`)
  for (let n = some(wild ? 7 : 9); n > 0; n--) {
    const way = random()
    if (way < 0.5) shape(all.length > 0 && chance(random, 0.1) ? known() : layer())
    else if (way < 0.7) container(layer(), 0)
    else if (way < 0.85) stack(layer())
    else edge(layer())
  }
  for (let n = some(6); n > 0; n--) edge(layer())
  // Cells may come before those they lie in.
  if (odd(0.15)) xml.reverse()
  if (odd(0.05)) xml.splice(some(xml.length), 0, pick(random, ['<object id="o"/>', '<other id="z"/>', '<mxCell/>', 'text', '<object id="p"><b/><mxCell vertex="1" id="q"/></object>']))
  return xml.join(chance(random, 0.5) ? '\n' : '')
}

const model = (cells: string) => `<mxGraphModel dx="800" dy="600" grid="1"><root>${cells}</root></mxGraphModel>`

/** A model as draw.io packs it, in one of the kinds of blocks DEFLATE has, or several. */
export function packed(random: Random, text: string): string {
  const strategy = pick(random, [constants.Z_DEFAULT_STRATEGY, constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY, constants.Z_RLE])
  const bytes = deflateRawSync(encodeURIComponent(text), { level: pick(random, [0, 1, 6, 9]), memLevel: pick(random, [1, 8]), strategy })
  return bytes.toString('base64')
}

/** A file of draw.io, a model copied from it, or an SVG it saved. */
export function madeDrawio(random: Random, wild: boolean): string {
  const odd = (of = 0.05) => wild && chance(random, of)
  const cells = () => (chance(random, 0.1) ? '<mxCell id="0"/><mxCell id="1" parent="0"/>' : madeCells(random, wild))
  const head = chance(random, 0.2) ? pick(random, ['<?xml version="1.0" encoding="UTF-8"?>\n', '<!-- saved -->\n', '\n  ', '<!DOCTYPE mxfile>\n']) : ''
  if (chance(random, 0.2)) return head + (odd(0.1) ? pick(random, ['<mxGraphModel/>', '<mxGraphModel><root/></mxGraphModel>', '<other/>', '<svg/>', '<mxfile/>', '<mxfile><page/></mxfile>']) : model(cells()))
  const page = () => {
    const name = chance(random, 0.8) ? ` name="${pick(random, ['Page-1', 'Overview', 'Details, more', 'A and B', '', '&quot;x&quot;', '2 gradients'])}"` : ''
    const xml = model(cells())
    const way = random()
    if (way < 0.5) return `<diagram${name}>${xml}</diagram>`
    if (way < 0.55) return `<diagram${name}/>`
    if (odd(0.12)) return `<diagram${name}>${pick(random, ['AAAA', 'x', 'jZNN', '=', '====', 'é', packed(random, '<a/>'), packed(random, '%'), Buffer.from('%zz').toString('base64'), deflateRawSync('%zz').toString('base64'), deflateRawSync('%3Ca').toString('base64'), deflateRawSync('<mxGraphModel/>').toString('base64')])}</diagram>`
    const text = packed(random, xml)
    return `<diagram${name}>${chance(random, 0.2) ? text.replace(/.{76}/g, '$&\n') : text}</diagram>`
  }
  const file = `<mxfile host="app.diagrams.net"${chance(random, 0.3) ? ' compressed="true"' : ''}>${Array.from({ length: chance(random, 0.5) ? 1 : 1 + Math.floor(random() * 4) }, page).join('\n')}</mxfile>`
  if (chance(random, 0.1)) return `${head}<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" content="${escaped(odd() ? pick(random, ['<mxfile', '<mxfile>', '<mxfile/>', 'x', '<mxfilex/>']) : file)}"><g/></svg>`
  return head + file
}

/** A diagram broken as a program may: the attributes of its cells swapped, dropped, doubled or made odd, or its XML broken. */
export function brokenDrawio(random: Random, text: string, other: string): string {
  if (chance(random, 0.35)) return brokenXml(random, text, other)
  const said = [...text.matchAll(/ (?:id|value|label|style|parent|source|target|vertex|edge|x|y|width|height|as|relative|visible|name|placeholders)="[^"]*"/g)]
  if (said.length === 0) return brokenXml(random, text, other)
  const [one, two] = [pick(random, said), pick(random, said)]
  const swapped = (with_: string) => text.slice(0, one.index) + with_ + text.slice(one.index + one[0].length)
  const key = one[0].slice(1, one[0].indexOf('='))
  const value = (of: string) => of.slice(of.indexOf('"') + 1, -1)
  switch (Math.floor(random() * 5)) {
    case 0: return swapped('')
    case 1: return swapped(` ${key}="${value(two[0])}"`)
    case 2: {
      const same = said.filter((other_) => other_[0].startsWith(` ${key}=`))
      return swapped(pick(random, same)[0])
    }
    case 3: return swapped(` ${key}="${pick(random, [...ODD_NUMBERS, ...ODD_IDS, ...PLAIN].map(escaped))}"`)
    default: {
      const parts = value(one[0]).split(';')
      parts.splice(Math.floor(random() * parts.length), Math.floor(random() * 2), pick(random, value(two[0]).split(';')))
      return swapped(` ${key}="${parts.join(';')}"`)
    }
  }
}

const chunk = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.from('CRC!')])
}
/** As Java's URLEncoder writes a text: a space as `+`. */
const javaEncoded = (text: string) => encodeURIComponent(text).replace(/%20/g, '+')

/** A PNG with a text of draw.io's in one of the ways it has written them, or a stream of its own. */
export function madePng(random: Random, text: string, wild: boolean): Uint8Array {
  const others = () => Array.from({ length: Math.floor(random() * 3) }, () => pick(random, [chunk('IDAT', Buffer.from([1, 2, 3])), chunk('tEXt', Buffer.from('Title\0x')), chunk('zTXt', Buffer.from('Other\0\0x')), chunk('tEXt', Buffer.from('mxfile')), chunk('pHYs', Buffer.alloc(9))]))
  const pack = (said: string) => {
    const options = { level: pick(random, [0, 1, 9]), strategy: pick(random, [constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY]), memLevel: pick(random, [1, 8]) }
    return chance(random, 0.5) ? deflateRawSync(said, options) : deflateSync(said, options)
  }
  const texts = [
    () => chunk('tEXt', Buffer.from(`mxfile\0${encodeURIComponent(text)}`)),
    () => chunk('tEXt', Buffer.from(`mxfile\0${encodeURIComponent(encodeURIComponent(text))}`)),
    () => chunk('zTXt', Buffer.concat([Buffer.from('mxGraphModel\0\0'), pack(javaEncoded(text))])),
    () => chunk('zTXt', Buffer.concat([Buffer.from('mxfile\0\0'), pack(encodeURIComponent(text))])),
    () => chunk('zTXt', Buffer.concat([Buffer.from('mxGraphModel\0\0'), pack(text)])),
    ...(wild ? [() => chunk('tEXt', Buffer.from(`mxfile\0${pick(random, ['%', '%zz', 'plain', '%2525', '%25zz', '', 'é'])}`)), () => chunk('tEXt', Buffer.from(`mxGraphModel\0${text}`)), () => chunk('zTXt', Buffer.from('mxfile\0')), () => chunk('zTXt', Buffer.concat([Buffer.from('mxfile\0\0'), pack(pick(random, ['', '%', '%+', '\ufeffx', '%EF%BB%BFx']))]))] : []),
  ]
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', Buffer.alloc(13)), ...others(), ...(chance(random, 0.05) ? [] : [pick(random, texts)()]), ...others(), ...(chance(random, 0.8) ? [chunk('IEND', Buffer.alloc(0))] : [])])
}

/** Bytes broken somewhere: cut, a bit turned, a byte changed, put in or taken out, a piece doubled. */
export function brokenBytes(random: Random, bytes: Uint8Array): Uint8Array {
  const at = Math.floor(random() * bytes.length)
  const byte = Buffer.from([Math.floor(random() * 256)])
  const [head, rest] = [bytes.subarray(0, at), bytes.subarray(at)]
  switch (Math.floor(random() * 6)) {
    case 0: return Buffer.from(head)
    case 1: return Buffer.concat([head, byte, rest])
    case 2: return Buffer.concat([head, rest.subarray(1)])
    case 3: return Buffer.concat([head, byte, rest.subarray(1)])
    case 4: return Buffer.concat([head, rest.subarray(0, 9), rest])
    default: return Buffer.concat([head, Buffer.from([(rest[0] ?? 0) ^ (1 << Math.floor(random() * 8))]), rest.subarray(1)])
  }
}

/** A PNG whose diagram is packed as these bytes: what a stream unpacks to is what the PNG says. */
export const streamed = (stream: Uint8Array): Uint8Array => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('zTXt', Buffer.concat([Buffer.from('mxfile\0\0'), stream]))])

/**
 * A block with codes of its own, written bit by bit, that may be wrong in what a packer never gets
 * wrong: no code for the block's end, more lengths than it says it has, too many codes, a repeat
 * of nothing. The code of its lengths has five bits for each of the 19 signs.
 */
function craftedStream(random: Random): Uint8Array {
  const bits: number[] = []
  const put = (value: number, width: number) => Array.from({ length: width }, (_, at) => bits.push((value >> at) & 1))
  const code = (value: number, width: number) => Array.from({ length: width }, (_, at) => bits.push((value >> (width - 1 - at)) & 1))
  const literals = chance(random, 0.1) ? pick(random, [287, 288]) : pick(random, [257, 260, 286])
  const distances = chance(random, 0.1) ? pick(random, [31, 32]) : pick(random, [1, 2, 30])
  put(1, 1), put(2, 2), put(literals - 257, 5), put(distances - 1, 5), put(15, 4)
  Array.from({ length: 19 }, () => put(5, 3))
  if (chance(random, 0.05)) code(16, 5), put(0, 2)
  // The 256 letters and the end have nine bits each, so that a letter's code is its own number, but where a length of 1 comes after them.
  const end = chance(random, 0.15) ? 0 : 9
  for (let at = 0; at < 256; at++) code(9, 5)
  code(end, 5)
  const rest = literals + distances - 257
  let left = rest + (chance(random, 0.15) ? 1 + Math.floor(random() * 3) : 0)
  while (left > 0) {
    if (left >= 11 && chance(random, 0.5)) {
      const many = Math.min(left, 138)
      code(18, 5), put(many - 11, 7)
      left -= many
    } else if (left >= 3 && chance(random, 0.5)) {
      const many = Math.min(left, 6)
      code(16, 5), put(many - 3, 2)
      left -= many
    } else {
      code(chance(random, 0.5) ? 1 : 0, 5)
      left--
    }
  }
  for (const letter of 'shop of all') code(letter.charCodeAt(0), 9)
  code(256, 9)
  put(Math.floor(random() * 256), 8)
  const bytes = Buffer.alloc(Math.ceil(bits.length / 8))
  bits.forEach((bit, at) => (bytes[at >> 3]! |= bit << (at & 7)))
  return bytes
}

/** A DEFLATE stream of a text, whole, one written bit by bit, or a few bits that begin as each kind of block does. */
export function madeStream(random: Random): Uint8Array {
  if (chance(random, 0.1)) return craftedStream(random)
  if (chance(random, 0.25)) {
    const bytes = Buffer.from(Array.from({ length: 4 + Math.floor(random() * 60) }, () => Math.floor(random() * 256)))
    bytes[0] = (bytes[0]! & 0xf8) | Math.floor(random() * 8)
    return bytes
  }
  const word = () => pick(random, ['shop', 'order ', 'a', '<mxCell', '\n', 'ü', '💡', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', String.fromCharCode(33 + Math.floor(random() * 90))])
  const text = Array.from({ length: Math.floor(random() ** 3 * 3000) }, word).join('')
  return deflateRawSync(chance(random, 0.1) ? text.repeat(20) : text, { level: pick(random, [0, 1, 6, 9]), memLevel: pick(random, [1, 3, 9]), strategy: pick(random, [constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY, constants.Z_RLE]) })
}

export { pick, seeded }
