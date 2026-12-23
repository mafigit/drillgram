// A card's Markdown read by the core as the web reads it (#116, #119): `textBlocks` against the one
// of apps/web lib/markdown.ts, which reads with markdown-it. The core's reader is its own
// (src/markdown), so it is held to the web's on whatever a person can type: texts made at random
// from pieces of Markdown and what looks like it, short and long, and every character there is
// where it matters which one it is. Nothing is left out: a text the two read differently is a fault.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { plainLines, textBlocks } from '../../../../apps/web/src/lib/markdown'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { markdownText } from './markdownTexts'
import { drawnFor } from './byName'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** Where the core reads a text otherwise than the web, if it does. */
function otherwise(text: string): string | undefined {
  const differs = firstDifference(core.textBlocks(text), textBlocks(text)) ?? firstDifference(core.plainLines(text), plainLines(text))
  return differs && `${JSON.stringify(text)}: ${differs}`
}

describe('a card\'s Markdown', () => {
  it('is read as the web reads it, whatever is typed', () => {
    const said: string[] = []
    const met = new Map<string, number>()
    for (let i = 0; i < 60_000 && said.length < 10; i++) {
      const text = markdownText(drawnFor(`markdown ${i}`), 12)
      const differs = otherwise(text)
      if (differs) said.push(differs)
      for (const [, type] of JSON.stringify(textBlocks(text)).matchAll(/"(?:type|open)":"(\w+)"|"(?:code|picture|task)":/g)) met.set(type ?? 'part', (met.get(type ?? 'part') ?? 0) + 1)
    }
    expect(said).toEqual([])
    // So that the texts are of everything there is: about half of what they hold.
    for (const [type, least] of Object.entries({ paragraph: 40_000, heading: 1800, rule: 850, code: 2400, quote: 2200, list: 8000, table: 1100, link: 50_000, strong: 2000, em: 1400, s: 480 })) expect(met.get(type), type).toBeGreaterThan(least)
  }, 300_000)

  it('is read so letter by letter: signs in any order', () => {
    /** Signs that mean something together, what stands before them and after them. */
    const signs: [name: string, signs: string, before: string, after: string][] = [
      ['a link and its definition', '[[]]()!<>*_`\\ab"&; \n', '', '\n\n[a]: /b'],
      ['marks', '**__~~a b.\\`[]', '', ''],
      ['blocks', '--  \t>1.)#`a\n\n\n=|:+', '', ''],
      ['tables', '|||-- :a\\`\n\n\n', '', ''],
      ['definitions', '[]:: /a<>"\'(\\)\n\n', '', '[a]'],
      ['addresses', 'ab.-@:/?#[]()\'"!,;*&%4_~ \u3000ü\u{10100}', 'http://', ''],
    ]
    const said: string[] = []
    for (const [name, all, before, after] of signs) {
      const one = [...all]
      for (let i = 0; i < 20_000 && said.length < 10; i++) {
        const random = drawnFor(`${name} ${i}`)
        const text = Array.from({ length: 1 + Math.floor(random() * 20) }, () => one[Math.floor(random() * one.length)]!).join('')
        const differs = otherwise(before + text + after)
        if (differs) said.push(`${name}: ${differs}`)
      }
    }
    expect(said).toEqual([])
  }, 300_000)

  it('is read so with every character HTML has a name for, and with names that are nearly one', async () => {
    const names = (await readFile(new URL('../../src/markdown/names.txt', import.meta.url), 'utf8')).trimEnd().split('\n').map((line) => line.split(' ')[0]!)
    expect(names.length).toBe(2125)
    const nearly = (name: string) => [name.toLowerCase(), name.toUpperCase(), name[0]!.toUpperCase() + name.slice(1), name.slice(0, -1), `${name}x`]
    const all = [...new Set(names.flatMap((name) => [name, ...nearly(name)]))]
    const said = all.flatMap((name) => otherwise(`a &${name}; b&${name} [&${name};](/u&${name};)`) ?? [])
    expect(said.slice(0, 5)).toEqual([])
    // The web knows each of them, so none of the list is a name of the crate's own.
    expect(names.filter((name) => JSON.stringify(textBlocks(`a&${name};b`)).includes(`a&${name};b`))).toEqual([])
  }, 300_000)

  it('is read so over many blocks in each other', () => {
    const said = Array.from({ length: 1500 }, (_, i) => otherwise(markdownText(drawnFor(`long markdown ${i}`), 120)))
    expect(said.filter(Boolean).slice(0, 5)).toEqual([])
  }, 300_000)

  it('is read so with every character where it matters what it is', () => {
    /** Beside a mark, in an address, in a host, in a mailbox, in a reference's name in both cases, at a line's ends, percent-encoded. */
    const places: ((c: string) => string)[] = [
      (c) => `a*${c}a*${c}b*\n${c}_a_${c}`,
      (c) => `http://x.io/a${c}b http://a${c}b.c ${c}http://${c}/`,
      (c) => `a${c}b@x.io x@y${c}.de`,
      (c) => `[${c}x]\n\n[${c.toUpperCase()}X]: /u`,
      (c) => `[${c}x]\n\n[${c.toLowerCase()}X]: /u`,
      (c) => `${c}- x\n${c}\nb${c}|a\n-|-\n\`${c}\` \` ${c} \``,
      (c) => `[a](x${c}y) [b](${c}b "t") http://x.io/${encodeURIComponent(c)}`,
    ]
    const said: string[] = []
    // Every character but the surrogates; of the planes with none but ideographs and those for private use, a few.
    for (let code = 0; code < 0x110000 && said.length < 10; code += code < 0x20000 ? 1 : 997) {
      if (code >= 0xd800 && code < 0xe000) continue
      const c = String.fromCodePoint(code)
      for (const place of places) {
        const differs = otherwise(place(c))
        if (differs) said.push(`U+${code.toString(16)} ${differs}`)
      }
    }
    expect(said).toEqual([])
  }, 300_000)

  it('is read to its end however deep it goes and however often a mark is opened', () => {
    const many = (piece: string, times = 3000) => piece.repeat(times)
    const texts = [
      many('['), many('[a](', 1500), many('![', 1500), many('*a '), many('**a* ', 1500), many('_a*b', 1500), many('`', 3000) + 'a', Array.from({ length: 120 }, (_, i) => '`'.repeat(i + 1)).join(' '),
      many('> ', 150) + 'deep', many('- ', 150) + 'deep', Array.from({ length: 120 }, (_, i) => `${' '.repeat(2 * i)}- ${i}`).join('\n'), many('[', 150) + 'a' + many(']', 150), many('<', 3000), many('&', 3000), many('\\', 3001), many('~~a', 1500),
      many('http://x.io/(', 500), many('a@b.co ', 1000), many('//', 1500), many('a|', 500) + '\n' + many('-|', 500) + '\n' + many('b\n', 300), many('[r]: /u\n', 300) + '[r]', many('- a\n\n', 300), `[a](${many('(', 40)}b${many(')', 40)})`, many('!', 40) + ' http://x.io/a' + many('!', 40) + 'b',
    ]
    for (const text of texts) expect(otherwise(text)?.slice(0, 300), text.slice(0, 20)).toBeUndefined()
  }, 120_000)

  it('has tables, definitions, tabs, HTML as text and hosts in other scripts', () => {
    expect(core.textBlocks('| a | b |\n|:--|--:|\n| `x\\|y` | <b>c</b> | left out |\n| alone')).toEqual([
      { type: 'table', aligns: ['left', 'right'], rows: [[['a'], ['b']], [[{ code: 'x|y' }], ['<b>c</b>']], [['alone'], []]] },
    ])
    expect(core.textBlocks('[the *site*][s]\n\n[S]: http://münchen.de/ä "title"')).toEqual([
      { type: 'paragraph', text: [{ open: 'link', href: 'http://xn--mnchen-3ya.de/%C3%A4' }, 'the ', { open: 'em' }, 'site', { close: 'em' }, { close: 'link' }] },
    ])
    expect(core.textBlocks('-\tone\n\n\t\tcode\n2) two')).toEqual([
      { type: 'list', tight: false, items: [{ blocks: [{ type: 'paragraph', text: ['one'] }, { type: 'code', text: 'code\n' }] }] },
      { type: 'list', from: 2, tight: true, items: [{ blocks: [{ type: 'paragraph', text: ['two'] }] }] },
    ])
  })
})
