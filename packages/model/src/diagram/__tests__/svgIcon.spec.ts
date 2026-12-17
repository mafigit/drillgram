import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MAX_ICON_SVG, iconNameOfFile, isSanitisedSvg, readIconify, sanitiseSvg } from '../svgIcon'

// Custom icons (#104): an SVG somebody imports is untrusted, and in a shared workspace or space it
// is somebody else's. It is sanitised once, into one narrow form; everywhere else (where an event
// is applied, where a saved workspace is read, on the server) that form is only checked.

const svg = (inner: string, attributes = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inner}</svg>`
const clean = (text: string) => {
  const result = sanitiseSvg(text)
  if ('refused' in result) throw new Error(`Refused: ${result.refused}`)
  return result.svg
}
const refused = (text: string) => {
  const result = sanitiseSvg(text)
  return 'refused' in result ? result.refused : undefined
}

describe('sanitiseSvg', () => {
  it('writes an icon of an editor in the one narrow form: no declaration, comments, editor data or spaces between tags', () => {
    const drawn = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     width="48" height="48" viewBox="0 0 48 48" version="1.1" inkscape:version="1.3">
  <title>Billing</title>
  <metadata><rdf:RDF/></metadata>
  <inkscape:grid id="grid1"/>
  <g id="layer1" inkscape:label="Layer 1">
    <path d="M 4,4
             H 44 V 44 H 4 Z" style="fill:#3366cc;stroke:none" />
    <circle cx="24" cy="24" r="8" fill="white"/>
  </g>
</svg>`
    expect(clean(drawn)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><g id="layer1"><path d="M 4,4 H 44 V 44 H 4 Z" fill="#3366cc" stroke="none"/><circle cx="24" cy="24" fill="white" r="8"/></g></svg>',
    )
  })

  it('takes nothing that runs or loads from outside', () => {
    const dangerous = svg(
      [
        '<script>alert(1)</script>',
        '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>',
        '<path d="M0 0h24v24H0z" onclick="alert(1)" onload="alert(2)"/>',
        '<use href="https://example.org/sprite.svg#a"/>',
        '<use xlink:href="#shape"/>',
        '<rect width="4" height="4" fill="url(https://example.org/x.svg#g)"/>',
        '<rect width="5" height="5" style="fill:url(&quot;https://example.org/x&quot;);stroke:red"/>',
        '<rect width="6" height="6" fill="url(#local)"/>',
        '<a href="javascript:alert(1)"><path d="M1 1h2"/></a>',
        '<image href="https://example.org/tracker.png" width="1" height="1"/>',
        '<style>@import url(https://example.org/x.css); path { fill: red }</style>',
        '<animate attributeName="href" to="javascript:alert(1)"/>',
      ].join(''),
    )
    expect(clean(dangerous)).toBe(
      svg('<path d="M0 0h24v24H0z"/><use href="#shape"/><rect height="4" width="4"/><rect height="5" stroke="red" width="5"/><rect fill="url(#local)" height="6" width="6"/>'),
    )
  })

  it('gives an icon that has only a width and height a viewBox of that size, so it scales', () => {
    expect(clean('<svg xmlns="http://www.w3.org/2000/svg" width="16px" height="16"><path d="M0 0h16"/></svg>')).toBe(
      svg('<path d="M0 0h16"/>', 'viewBox="0 0 16 16"'),
    )
  })

  it('refuses what is no SVG, an icon with nothing left, and one too large, each saying why', () => {
    expect(refused('<html><body>hi</body></html>')).toBe('This is no SVG.')
    expect(refused('not even XML')).toBe('This is no SVG.')
    expect(refused(svg('<script>alert(1)</script><title>Nothing</title>'))).toBe('Nothing of it can be shown once it is cleaned.')
    expect(refused('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>')).toBe('It has no size: neither a viewBox nor a width and height.')
    const big = svg(Array.from({ length: 2000 }, (_, i) => `<path d="M${i} ${i}h10v10h-10z"/>`).join(''))
    expect(refused(big)).toBe('It is larger than 32 KB once cleaned.')
  })

  it('refuses entities declared in a DOCTYPE: they can grow a small file into a huge one', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>${svg('<path d="&b;"/>')}`
    expect(refused(bomb)).toBe('It declares entities of its own, which an icon must not.')
    // A plain DOCTYPE is only left out.
    expect(clean(`<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${svg('<path d="M0 0h1"/>')}`)).toBe(svg('<path d="M0 0h1"/>'))
  })

  it('reads the entities of XML in values and writes none', () => {
    expect(clean(svg('<path d="M0&#32;0h1" fill="#&#x66;00"/>'))).toBe(svg('<path d="M0 0h1" fill="#f00"/>'))
    // A value that would need one is left out: a quote or an angle bracket is in no icon's data.
    expect(clean(svg('<path d="M0 0h1" id="a&quot;b"/>'))).toBe(svg('<path d="M0 0h1"/>'))
  })
})

describe('isSanitisedSvg', () => {
  it('takes what the sanitiser writes, and nothing that runs, loads from outside or is not in its form', () => {
    expect(isSanitisedSvg(svg('<path d="M0 0h1"/>'))).toBe(true)
    expect(isSanitisedSvg(svg('<rect fill="url(#a)" height="1" width="1"/>'))).toBe(true)
    for (const bad of [
      svg('<script/>'),
      svg('<path d="M0 0h1" onclick="x"/>'),
      svg('<use href="https://example.org/a#b"/>'),
      svg('<rect fill="url(https://example.org/a)" height="1" width="1"/>'),
      svg('<rect fill="URL(data:x)" height="1" width="1"/>'),
      svg('<path d="M0 0h1"/> '),
      svg('text<path d="M0 0h1"/>'),
      svg('<path d="M0 0h1">'),
      svg('<g><path d="M0 0h1"/></path>'),
      `${svg('<path d="M0 0h1"/>')}<svg/>`,
      '<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>',
      svg('<path d="M0 0h1" d="M1 1h1"/>'),
      svg('<path d="M0 0h1" fill="a\\(b"/>'),
      svg('<path d="M0 0h1" fill="é"/>'),
      svg('<svg viewBox="0 0 1 1"/>'),
      svg('<path xmlns="http://www.w3.org/2000/svg" d="M0 0h1"/>'),
      'x'.repeat(MAX_ICON_SVG + 1),
    ]) {
      expect(isSanitisedSvg(bad), bad.slice(0, 120)).toBe(false)
    }
  })

  it('answers as the server does: the cases both play', () => {
    const cases = JSON.parse(readFileSync(new URL('../../../../../apps/server/internal/icons/testdata/svg.json', import.meta.url), 'utf8')) as {
      cases: { name: string; svg: string; ok: boolean }[]
    }
    expect(cases.cases.length).toBeGreaterThan(10)
    for (const { name, svg: text, ok } of cases.cases) expect(isSanitisedSvg(text), name).toBe(ok)
  })
})

// What goes in is anything: text, and trees that look like SVG, with the dangerous parts mixed in.
const TAGS = ['svg', 'g', 'path', 'rect', 'circle', 'use', 'defs', 'linearGradient', 'stop', 'script', 'foreignObject', 'a', 'style', 'image', 'title', 'inkscape:grid', 'animate', 'set', 'iframe', 'clipPath', 'mask']
const ATTRIBUTES = ['d', 'fill', 'stroke', 'style', 'href', 'xlink:href', 'onload', 'onclick', 'id', 'viewBox', 'width', 'height', 'transform', 'clip-path', 'mask', 'xmlns', 'xmlns:xlink', 'class', 'begin', 'to', 'values', 'offset', 'stop-color']
const VALUES = [
  'M0 0h24v24H0z',
  'url(#a)',
  'url(https://example.org/x)',
  'URL( "data:text/html,x" )',
  'javascript:alert(1)',
  '#a',
  'https://example.org/a.svg#b',
  'fill:red;stroke:url(http://x)',
  'fill:url(#g);opacity:.5',
  'red',
  '0 0 24 24',
  '&quot;&lt;&amp;',
  '&#106;avascript:x',
  'u\\rl(http://x)',
  'translate(2 3)',
  '',
  'é',
]
const attribute = fc.tuple(fc.constantFrom(...ATTRIBUTES), fc.oneof(fc.constantFrom(...VALUES), fc.string({ maxLength: 12 })))
const tree: fc.Arbitrary<string> = fc.letrec<{ node: string }>((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.constantFrom('', 'text', '<!-- c -->', '<![CDATA[<script>x</script>]]>', '<?pi x?>', '&amp;'),
    fc
      .tuple(fc.constantFrom(...TAGS), fc.array(attribute, { maxLength: 4 }), fc.array(tie('node'), { maxLength: 3 }), fc.boolean())
      .map(([tag, attributes, children, quote]) => {
        const q = quote ? '"' : "'"
        const said = attributes.map(([name, value]) => ` ${name}=${q}${value.replaceAll(q, '')}${q}`).join('')
        return children.length === 0 ? `<${tag}${said}/>` : `<${tag}${said}>${children.join('')}</${tag}>`
      }),
  ),
})).node
const document = fc.oneof(
  fc.string({ maxLength: 60 }),
  fc.tuple(fc.array(attribute, { maxLength: 4 }), fc.array(tree, { maxLength: 4 })).map(([attributes, children]) =>
    svg(children.join(''), ['viewBox="0 0 24 24"', ...attributes.map(([name, value]) => `${name}="${value.replaceAll('"', '')}"`)].join(' ')),
  ),
)

describe('sanitiseSvg, whatever goes in', () => {
  it('gives out nothing that runs or loads from outside, and only what the check takes', () => {
    fc.assert(
      fc.property(document, (text) => {
        const result = sanitiseSvg(text)
        if ('refused' in result) return
        expect(isSanitisedSvg(result.svg)).toBe(true)
        expect(result.svg).not.toMatch(/<(script|foreignObject|image|a|style|iframe|animate|set)\b/i)
        expect(result.svg).not.toMatch(/\son[a-z]+=/i)
        expect(result.svg).not.toMatch(/url\((?!#)/i)
        expect(result.svg).not.toMatch(/href="(?!#)/)
      }),
      { numRuns: 400 },
    )
  })

  it('is done after once: sanitising twice gives what sanitising once gives', () => {
    fc.assert(
      fc.property(document, (text) => {
        const once = sanitiseSvg(text)
        if ('refused' in once) return
        expect(sanitiseSvg(once.svg)).toEqual(once)
      }),
      { numRuns: 400 },
    )
  })
})

describe('iconNameOfFile', () => {
  it('names an icon by its file: lower case, everything else a hyphen', () => {
    expect(iconNameOfFile('Billing Service.svg')).toBe('billing-service')
    expect(iconNameOfFile('icons/ACME_logo (2).SVG')).toBe('acme-logo-2')
    expect(iconNameOfFile('--weird--.svg')).toBe('weird')
    expect(iconNameOfFile('.svg')).toBeUndefined()
    expect(iconNameOfFile('ünïcode.svg')).toBe('n-code')
  })
})

describe('readIconify', () => {
  const set = {
    prefix: 'demo',
    info: { name: 'Demo Icons', author: { name: 'Demo Studio' }, license: { title: 'MIT', spdx: 'MIT' } },
    width: 24,
    height: 24,
    icons: {
      house: { body: '<path d="M2 10L12 2l10 8v12H2z" fill="currentColor"/>' },
      wide: { body: '<rect width="32" height="16"/>', width: 32, height: 16 },
      shifted: { body: '<path d="M0 0h1"/>', left: -2, top: 4 },
      'Bad Name': { body: '<path d="M0 0h1"/>' },
      empty: { body: '<script>alert(1)</script>' },
    },
    aliases: { home: { parent: 'house' } },
  }

  it("reads a set's details, its licence by SPDX id, and each icon as an SVG of its own", () => {
    const read = readIconify(set)
    if ('refused' in read) throw new Error(read.refused)
    expect(read.details).toEqual({ prefix: 'demo', name: 'Demo Icons', licence: 'MIT', author: 'Demo Studio' })
    expect(read.icons).toEqual({
      house: svg('<path d="M2 10L12 2l10 8v12H2z" fill="currentColor"/>'),
      wide: svg('<rect height="16" width="32"/>', 'viewBox="0 0 32 16"'),
      shifted: svg('<path d="M0 0h1"/>', 'viewBox="-2 4 24 24"'),
    })
    // What could not come is said by name, with the reason; aliases are left out.
    expect(read.refused).toEqual([
      { name: 'Bad Name', reason: 'Its name is not lower-case letters, digits and hyphens.' },
      { name: 'empty', reason: 'Nothing of it can be shown once it is cleaned.' },
    ])
  })

  it('takes the sizes of Iconify by default, 16 by 16, and a set without a licence as such', () => {
    const read = readIconify({ prefix: 'plain', icons: { dot: { body: '<circle cx="8" cy="8" r="4"/>' } } })
    if ('refused' in read) throw new Error(read.refused)
    expect(read.details).toEqual({ prefix: 'plain', name: 'plain', licence: '' })
    expect(read.icons.dot).toBe(svg('<circle cx="8" cy="8" r="4"/>', 'viewBox="0 0 16 16"'))
  })

  it('refuses what is no Iconify set', () => {
    expect(readIconify({ hello: 'world' })).toEqual({ refused: 'This is no Iconify set: it has no prefix and no icons.' })
    expect(readIconify('nope')).toEqual({ refused: 'This is no Iconify set: it has no prefix and no icons.' })
    expect(readIconify({ prefix: 'Bad Prefix', icons: {} })).toEqual({ refused: 'Its prefix "Bad Prefix" is not lower-case letters, digits and hyphens.' })
  })
})
