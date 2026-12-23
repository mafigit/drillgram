import { workOf } from '../../testing/work'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError, xmlAttribute, xmlText } from '../../index'
import { parseXml, readXmiDiagram, xmiWalk, xmlDecode } from '../../xmiReadEntry'
import type { XmiElement } from '../../xmiReadEntry'

// What XMI writes of a text and reads of it again, at its fast paths (#43): a text with nothing to
// escape is written as it is, a value with no reference read as it is, and the tree walked with a
// stack. Each against the plain way, on any text: control characters and halves of pairs too,
// which the round trips of whole diagrams do not make (their texts are printable).

/** Without the characters XML 1.0 has no place for, as the writer always did. */
// eslint-disable-next-line no-control-regex
const legal = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
const plainAttribute = (value: string) =>
  legal(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;')
const plainText = (value: string) => legal(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')

/** Any text: of every code unit, or of the characters that matter here. */
const anyText = fc.oneof(
  fc.string({ unit: 'binary' }),
  fc.string({ unit: fc.constantFrom('a', ' ', '&', '<', '>', '"', "'", '\n', '\r', '\t', '\u0000', '\u0008', '\u001F', '\uD83D', '\uDE00', '￾', '￿', 'é') }),
)

describe('a text in XMI', () => {
  it('is written as the plain escaping writes it, in an attribute and between tags', () => {
    fc.assert(
      fc.property(anyText, (value) => {
        expect(xmlAttribute(value)).toBe(plainAttribute(value))
        expect(xmlText(value)).toBe(plainText(value))
      }),
    )
  })

  it('is read back as written, whatever it holds', () => {
    fc.assert(
      fc.property(anyText, anyText, (value, text) => {
        const read = parseXml(`<a v="${xmlAttribute(value)}">${xmlText(text)}</a>`)
        expect(read.attributes.v).toBe(legal(value))
        expect(read.text).toBe(legal(text))
      }),
    )
  })

  it('reads a reference as the plain decoding does, and a text without one as it is', () => {
    const plainDecode = (text: string) =>
      text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) =>
        name.startsWith('#x') ? String.fromCodePoint(parseInt(name.slice(2), 16)) : name.startsWith('#') ? String.fromCodePoint(parseInt(name.slice(1), 10)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name] ?? whole,
      )
    const withReferences = fc.string({ unit: fc.constantFrom('a', '&', ';', '#', 'x', '4', '1', 'amp', 'lt', 'nope') })
    fc.assert(
      fc.property(fc.oneof(anyText, withReferences), (text) => {
        expect(xmlDecode(text)).toBe(plainDecode(text))
      }),
    )
  })
})

describe('the tree of an XML file', () => {
  it('is walked root first, then each child with all in it, in order, as a recursive walk does', () => {
    const recursive = (element: XmiElement): XmiElement[] => [element, ...element.children.flatMap(recursive)]
    // Four levels deep at most, of up to three children each.
    const node = (depth: number): fc.Arbitrary<string> =>
      fc.tuple(fc.constantFrom('a', 'b', 'c'), depth === 0 ? fc.constant([]) : fc.array(node(depth - 1), { maxLength: 3 })).map(([tag, children]) => `<${tag}>${children.join('')}</${tag}>`)
    const tree = node(4)
    fc.assert(
      fc.property(tree, (xml) => {
        const root = parseXml(xml)
        expect([...xmiWalk(root)]).toEqual(recursive(root))
      }),
    )
  })
})

// A file may declare entities of its own in its DOCTYPE (`<!ENTITY uml "http://…">`) and use them
// as `&uml;`, in an attribute or a text, a namespace too: they are read as XML reads them. One
// that never ends (it refers to itself) or grows past all measure (a billion laughs) is refused, as
// is one outside the file (`SYSTEM`), which Drillgram never fetches.
describe('the entities a file declares', () => {
  const doctype = (declarations: string) => `<?xml version="1.0"?>\n<!DOCTYPE shed [\n${declarations}\n]>\n`

  it('are read where they are used, as if their text were written there', () => {
    // Names of letters, digits and `_`: the validator of fast-xml-parser takes no other in a text
    // (XML would take `.`, `-` and `:` too); the entities of real files are named so (`uml`).
    const name = fc.stringMatching(/^[a-z][a-z0-9_]{0,6}$/).filter((one) => !['amp', 'lt', 'gt', 'quot', 'apos'].includes(one))
    const value = fc.string({ unit: fc.constantFrom('a', 'Z', ' ', '&', '<', '>', '"', 'é', '1') })
    fc.assert(
      fc.property(fc.uniqueArray(fc.tuple(name, value), { minLength: 1, maxLength: 4, selector: ([one]) => one }), (entities) => {
        // Each entity after the first also refers to the one before it.
        const declared = entities.map(([one, text], at) => `<!ENTITY ${one} "${xmlAttribute(text)}${at > 0 ? `&${entities[at - 1]![0]};` : ''}">`).join('\n')
        const meant: string[] = []
        for (const [at, [, text]] of entities.entries()) meant.push(text + (at > 0 ? meant[at - 1]! : ''))
        const used = entities.map(([one]) => `&${one};`)
        const read = parseXml(`${doctype(declared)}<shed tool="${used.join('|')}">${used.join('/')}<rake/></shed>`)
        const written = parseXml(`<shed tool="${xmlAttribute(meant.join('|'))}">${xmlText(meant.join('/'))}<rake/></shed>`)
        expect(read.attributes).toEqual(written.attributes)
        expect(read.text).toBe(written.text)
        expect(read.children.map((one) => one.local)).toEqual(['rake'])
      }),
    )
  })

  it('give a namespace its URI, so that a model is found where an entity names its namespace', () => {
    const text = `${doctype('<!ENTITY uml "http://www.omg.org/spec/UML/20161101">\n<!ENTITY who "Pots &amp; pans">')}<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="&uml;">
  <uml:Model xmi:id="m" name="Kitchen"><packagedElement xmi:type="uml:Class" xmi:id="c" name="Shelf of &who;"/></uml:Model>
</xmi:XMI>`
    const read = readXmiDiagram(text)
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Shelf of Pots & pans'])
  })

  it('leave a parameter entity and a comment in the DOCTYPE alone', () => {
    // A parameter entity is the DTD's own, no text of the document: `&kinds;` names none, and stays as written.
    const read = parseXml(`${doctype('<!-- <!ENTITY tool "spade"> -->\n<!ENTITY % kinds "a | b">\n<!ENTITY tool "rake">')}<shed tool="&tool;" kinds="&kinds;"/>`)
    expect(read.attributes).toEqual({ tool: 'rake', kinds: '&kinds;' })
  })

  it('refuse an entity that refers to itself, at once or through another', () => {
    expect(() => parseXml(`${doctype('<!ENTITY a "x&b;">\n<!ENTITY b "y&a;">')}<shed tool="&a;"/>`)).toThrow('This is no XML: the entity a refers to itself.')
  })

  it('refuse a file whose entities grow past all measure, and read each of them once', () => {
    // Each ten times the one before it: the last is 3,000,000,000 characters.
    const laughs = ['<!ENTITY lol0 "lol">', ...Array.from({ length: 9 }, (_, n) => `<!ENTITY lol${n + 1} "${`&lol${n};`.repeat(10)}">`)].join('\n')
    const text = `${doctype(laughs)}<shed tool="&lol9;"/>`
    expect(() => parseXml(text)).toThrow(DiagramFormatError)
    expect(() => parseXml(text)).toThrow('Drillgram does not read: its entities make more than')
    // Some 1,100 steps: one entity read again at each of its uses makes millions.
    expect(workOf(() => expect(() => parseXml(text)).toThrow())).toBeLessThan(5_000)
  })

  it('are found after a comment that names a DOCTYPE itself', () => {
    const read = parseXml(`<?xml version="1.0"?>\n<!-- an old <!DOCTYPE shed> -->\n<!DOCTYPE shed [<!ENTITY % kinds "a"> <!ENTITY tool "hoe">]>\n<shed tool="&tool;"/>`)
    expect(read.attributes.tool).toBe('hoe')
  })

  it('refuse an entity that holds markup, which Drillgram does not read as elements', () => {
    expect(() => parseXml(`${doctype('<!ENTITY rack "<hook/>">')}<shed>&rack;</shed>`)).toThrow('This is XML Drillgram does not read: the entity rack holds markup.')
    expect(() => parseXml(`${doctype('<!ENTITY rack "&#60;hook/>">')}<shed tool="&rack;"/>`)).toThrow('the entity rack holds markup.')
  })

  it('refuse an entity outside the file, which is never fetched', () => {
    expect(() => parseXml(`${doctype('<!ENTITY tools SYSTEM "tools.xml">')}<shed>&tools;</shed>`)).toThrow('Drillgram does not read: the entity tools is outside the file (tools.xml), and it is not fetched.')
  })
})

describe('a web page in place of a file', () => {
  it('is said to be one, not a mistake of XML at some character', () => {
    const page = '<!DOCTYPE html>\n<!--[if lt IE 7]> <html class="old"> <![endif]-->\n<html lang="en"><head><title>Just a moment</title></head><body><script>if (a && b) go()</script></body></html>'
    expect(() => parseXml(page)).toThrow('This is a web page (HTML), not the file: a site may have shown a page in place of it. Download the file itself.')
    expect(() => readXmiDiagram(`﻿  <html><body>Not found</body></html>`)).toThrow('This is a web page (HTML)')
  })

  it('is no file whose first element is another, whatever its comments stand before', () => {
    expect(parseXml('<!-- a --><a><!-- b --><html></html></a>').children.map((child) => child.local)).toEqual(['html'])
  })

  it('is looked for past any number of comments at once', () => {
    // Each comment more took twice as long: 40 of them froze the page.
    const comments = '<!-- a -->\n'.repeat(20_000)
    expect(parseXml(`${comments}<a/>`).local).toBe('a')
    expect(() => parseXml(`${comments}<html></html>`)).toThrow('This is a web page (HTML)')
  })
})
