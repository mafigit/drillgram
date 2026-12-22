// Seeded XML for the differential of the core's reader of it (#119; imports.drawings.spec.ts):
// documents with namespaces, attributes, text, references, CDATA, comments, processing
// instructions, a DOCTYPE with entities; and what is not quite XML, which the reference's parser
// takes in ways of its own.
import { pick, seeded } from './sysmlTexts'

type Random = () => number
const chance = (random: Random, of: number) => random() < of

const TAGS = ['a', 'b', 'c', 'uml:Model', 'xmi:XMI', 'packagedElement', 'mxCell', 'x-y', 'a.b', '_z', 'A1', 'über', 'ownedAttribute'] as const
const ODD_TAGS = ['toString', 'valueOf', 'constructor', '__proto__', 'prototype', 'hasOwnProperty', '1a', 'a:b:c', ':a', 'a:', 'x:constructor', '日本', '𝒳', '\u1680a', 'a\u1680b', '\ufeffa', 'a\ufeffb', '\u00a0a', 'a\u00a0', '-a', 'a/b', "a'b", 'a"b', 'a=b', '\u00d7', 'isPrototypeOf', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', '\u0378', 'ab\u0301'] as const
const NAMES = ['id', 'name', 'value', 'style', 'xmi:id', 'xmi:type', 'xmi:idref', 'xmi:uuid', 'href', 'x', 'base_Class', 'xml:space', 'u:id'] as const
const ODD_NAMES = ['toString', 'valueOf', 'hasOwnProperty', 'prototype', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', 'constructor', '__proto__', '1', 'a:b:c', ':x', 'x:', 'isPrototypeOf', 'über', 'a\u16801', 'a\ufeffb', 'xmlnsx:id', 'xmlns:toString', '𝒳', 'a/b'] as const
const VALUES = ['', 'x', 'Shop', 'uml:Class', 'a b', '1', '&lt;b&gt;', '&amp;amp;', '&#65;', '&#x41;', '&quot;q&apos;', 'a > b', "it's", 'say "x"', '  pad ', 'two\nlines', 'tab\tin', 'über 日本 💡', '&e1;', '&e2; &e1;', '&nope;', 'a&b', 'a & b', '&;', '&#;', '&#x;', '&#xZ;', 'a/', '/', '='] as const
const ODD_VALUES = ['&#0;', '&#1114111;', '&#x110000;', '&#99999999999999999999;', '&#xD800;', '&#xDE00;', '&constructor;', '&toString;', '&self;', '&out;', '&markup;', '&a-b;', '&a.b;', '&_x;', '&:x;', '<', 'a<b>c', '&#X41;', '&AMP;', '&#00065;', `&${'n'.repeat(20)};`, `&${'n'.repeat(21)};`] as const
const TEXTS = ['', ' ', '\n  ', 'text', 'more text', '&lt;', '&amp;', '&#169;', '&e1;', '&e2;', '日本', '💡', '\r\n', '\r', ']]>', '>', '"', "'", '\u00a0', '\ufeff'] as const
const ODD_TEXTS = ['&', '&x', '& ', '&;', '&#', '&#;', '&#x;', '&#xg;', '&a-b;', '&nope;', '<', '< a>', '<>', '</>', '</b/>', '<!x>', '<!xml>', '<!xml>in</!xml>', '<!x a="1"/>', '<!x "', "<!x '>", '<!-->', '<!--->', '<!---->', '<!-- -- -->', '<!- x ->', '<![x]]>', '<![日本]]>', '<![CDATA[]]>', '<![CDATA[', '<![CDATA[x]]', '<!--', '<!-- x', '<?', '<?x', '<?>', '<??>', '<?x "?>', '<?x constructor="1"?>', '<?xml version="1.0"?>', '<!DOCTYPE a>', '<!DOCTYPE a [<!ENTITY z "1">]>', '<!DOCTYPE a [<!ATTLIST a b CDATA "c">]>', '<!DOCTYPE a [<!-- > -->]>', '<!DOCTYPE a "<">', '<!DOCTYPE a <b>>', '<!DOCTYPE', '<!D>', '<!DOCTYPE a>x<!DOCTYPE b>', '</b\t>', '</b x>', '</ b>', '<b/ >', '<b//>', '<b / x="1">', '<b x="1"y="2"/>', '<b x>', '<b x=1>', '<b x= "1"/>', '<b x ="1"/>', '<b ="1"/>', '<b x="1" x="2"/>', '<b\tx="a\tb"\t/>', '<b\nx="1"\n/>', '<b x="1', '<b x="/"/>', '<b x="1"/ >', '𝒳', '<𝒳/>'] as const
const SPACES = [' ', ' ', ' ', '\n', '\n  ', '\t', '  '] as const

export function madeXml(random: Random, wild: boolean): string {
  const odd = (of = 0.05) => wild && chance(random, of)
  const some = (n: number) => Math.floor(random() * n)
  const quoted = () => {
    const value = odd(0.06) ? pick(random, ODD_VALUES) : pick(random, VALUES)
    const quote = value.includes('"') ? "'" : value.includes("'") ? '"' : pick(random, ['"', "'"])
    return `${quote}${value}${quote}`
  }
  const attributes = () => {
    const names = new Set(Array.from({ length: some(4) }, () => (odd(0.06) ? pick(random, ODD_NAMES) : pick(random, NAMES))))
    const spaces = chance(random, 0.15) ? [`xmlns${pick(random, ['', ':x', ':xmi', ':uml', ':u'])}=${pick(random, ['"urn:x"', '"http://www.omg.org/spec/XMI/20131001"', '"http://schema.omg.org/spec/XMI/2.1"', "'HTTP://SCHEMA.OMG.ORG/SPEC/xmi'", '""', '"http://www.omg.org/spec/UML/20131001"'])}`] : []
    return [...[...names].map((name) => `${name}${odd(0.03) ? ' ' : ''}=${odd(0.03) ? '\n' : ''}${quoted()}`), ...spaces].map((said) => `${pick(random, SPACES)}${said}`).join('')
  }
  const text = () => (odd(0.12) ? pick(random, ODD_TEXTS) : chance(random, 0.12) ? `<![CDATA[${pick(random, ['x', '<b>', '&lt;', '&e1;', '', ' ', ']]', '日本'])}]]>` : chance(random, 0.1) ? `<!--${pick(random, [' note ', '<b>', '', 'a-b', '&x'])}-->` : chance(random, 0.05) ? `<?${pick(random, ['pi', 'pi x="1"', 'x y=\'?>\'', 'xml-stylesheet href="a"'])}?>` : pick(random, TEXTS))
  const element = (depth: number): string => {
    const tag = odd(0.03) ? pick(random, ODD_TAGS) : pick(random, TAGS)
    const start = `<${tag}${attributes()}${chance(random, 0.1) ? pick(random, SPACES) : ''}`
    if (chance(random, 0.3)) return `${start}/>`
    const inside = Array.from({ length: depth > 4 ? 0 : some(4) }, () => (chance(random, 0.6) ? element(depth + 1) : text())).join('')
    return `${start}>${text()}${inside}</${odd(0.015) ? pick(random, TAGS) : tag}${chance(random, 0.05) ? ' ' : ''}>`
  }
  const root = pick(random, ['', '', ' xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001"', ' xmlns="urn:a" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1"'])
  const entity = () =>
    `<!ENTITY ${pick(random, ['e1', 'e2', 'e2', 'self', 'out', 'markup', '% p', 'constructor', 'a.b', 'amp'])} ${pick(random, ['"one"', "'two'", '"&e1;"', '"&e1;&e1;"', '"&self;"', '"&#60;b"', '"<b/>"', '"&#38;e1;"', '"&lt;"', '"&#x41;&#xZ;"', 'SYSTEM "x.txt"', 'PUBLIC "p" "x.txt"', '"&nope;"', '"&#xD800;"', '"&#x110000;"', '"a>b"', 'x', '"open'])}>`
  const doctype = () =>
    `<!DOCTYPE ${pick(random, ['a', 'mxfile', 'a SYSTEM "x"', "a PUBLIC 'p' 'q>'"])}${chance(random, 0.7) ? ` [${Array.from({ length: some(4) }, () => pick(random, [entity(), entity(), '<!-- ] -->', "<!-- it's -->", '<?pi ]?>', '\n', '<!ELEMENT a ANY>', '%p;', '<!ATTLIST a b CDATA "]">'])).join('')}]` : ''}>`
  const before = [
    ...(odd(0.05) ? ['\ufeff'] : []),
    ...(odd(0.05) ? [' '] : []),
    ...(chance(random, 0.4) ? [pick(random, ['<?xml version="1.0" encoding="UTF-8"?>', "<?xml version='1.0'?>\n", '<?xml?>'])] : []),
    ...(chance(random, 0.2) ? [pick(random, ['<!-- a note -->\n', '<?pi?>', '\n', '<!-- <html> -->'])] : []),
    ...(chance(random, 0.35) ? [doctype() + pick(random, ['', '\n'])] : []),
    ...(odd(0.05) ? [pick(random, ['x', '&amp;', '<!DOCTYPE html>', '<html>', '<!doctype HTML >', '<!-- --><html ', '<?xml version="1.0"?>', '<a/>', ...ODD_TEXTS])] : []),
  ]
  const [tag, main] = [pick(random, TAGS), `<`]
  const body = chance(random, 0.1) ? element(0) : `${main}${tag}${root}${attributes()}>${Array.from({ length: some(5) }, () => (chance(random, 0.7) ? element(1) : text())).join('')}</${tag}>`
  const after = [...(chance(random, 0.2) ? [pick(random, ['\n', '<!-- end -->', '<?pi?>', ' '])] : []), ...(odd(0.06) ? [pick(random, [element(3), text(), 'x', '&amp;', ...ODD_TEXTS])] : [])]
  const made = [...before, body, ...after].join('')
  return chance(random, 0.1) ? made.replace(/\n/g, '\r\n') : made
}

/** What breaks XML, put into a text or in place of a character of it. */
const BITS = ['<', '>', '/', '"', "'", '=', '&', ';', '!', '?', '-', '--', '[', ']', ']]>', '<!--', '-->', '<![CDATA[', '<?', '?>', ' ', '\n', '\t', '\r', '#', ':', 'x', '1', '</a>', '<a>', '<b/>', '&#', '&lt;', '\u1680', '\ufeff', '\u00a0', '日', '💡', '<!DOCTYPE', '<!x', '%', '|', '.'] as const

/** An XML text broken somewhere: cut, a few characters gone or doubled, one put in, a piece of another in it, two of its tags swapped, one dropped or doubled. */
export function brokenXml(random: Random, text: string, other: string): string {
  const at = () => Math.floor(random() * (text.length + 1))
  let made = text
  switch (Math.floor(random() * 9)) {
    case 0: made = text.slice(0, at()); break
    case 1: { const from = at(); made = text.slice(0, from) + text.slice(from + 1 + Math.floor(random() * 3)); break }
    case 2: case 3: { const from = at(); made = text.slice(0, from) + pick(random, BITS) + text.slice(from); break }
    case 4: { const from = at(); made = text.slice(0, from) + pick(random, BITS) + text.slice(from + 1); break }
    case 5: { const from = at(); const n = Math.floor(random() * 20); made = text.slice(0, from + n) + text.slice(from); break }
    case 6: { const from = Math.floor(random() * other.length); const to = at(); made = text.slice(0, to) + other.slice(from, from + Math.floor(random() * 60)) + text.slice(to); break }
    default: {
      const tags = text.split(/(?=<)/)
      const one = () => Math.floor(random() * tags.length)
      const [a, b] = [one(), one()]
      if (random() < 0.4) [tags[a], tags[b]] = [tags[b]!, tags[a]!]
      else if (random() < 0.5) tags.splice(a, 1)
      else tags.splice(b, 0, tags[a]!)
      made = tags.join('')
    }
  }
  return made.replace(/\p{Surrogate}/gu, '\ufffd')
}

export { pick, seeded }
