import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { xmlAttribute, xmlText } from '../../index'
import { parseXml, xmiWalk, xmlDecode } from '../../xmiReadEntry'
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
