import { describe, expect, it } from 'vitest'
import { plainLines, renderMarkdown, textBlocks } from '../markdown'
import type { TextBlock, TextSpan } from '../markdown'
import fc from 'fast-check'
import { markdownOfPlainText } from '@drillgram/model'

/** The rendered HTML as elements, to ask what is in it. */
function page(text: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = renderMarkdown(text)
  return root
}

describe('renderMarkdown', () => {
  it('leaves plain text a paragraph, and a line break a line break', () => {
    expect(renderMarkdown('Sells books to customers')).toBe('<p>Sells books to customers</p>\n')
    expect(page('one\ntwo').querySelectorAll('br')).toHaveLength(1)
  })

  it('renders headings, emphasis, lists, quotes, code, rules and strikethrough', () => {
    const root = page('# Plan\n\n## Next\n\n**bold** *slanted* ~~gone~~ `code`\n\n- one\n- two\n\n1. first\n\n> said\n\n---\n\n```\nlet a = 1\n```')
    expect(root.querySelector('h1')?.textContent).toBe('Plan')
    expect(root.querySelector('h2')?.textContent).toBe('Next')
    expect(root.querySelector('strong')?.textContent).toBe('bold')
    expect(root.querySelector('em')?.textContent).toBe('slanted')
    expect(root.querySelector('s')?.textContent).toBe('gone')
    expect(root.querySelector('p code')?.textContent).toBe('code')
    expect(root.querySelectorAll('ul li')).toHaveLength(2)
    expect(root.querySelectorAll('ol li')).toHaveLength(1)
    expect(root.querySelector('blockquote')?.textContent?.trim()).toBe('said')
    expect(root.querySelector('hr')).not.toBeNull()
    expect(root.querySelector('pre code')?.textContent).toBe('let a = 1\n')
  })

  it('draws a rule for --- also right under a line of text, and makes no heading of that line', () => {
    const root = page('ID string\nTotal Money\n---\nPlace() error')
    expect(root.querySelectorAll('hr')).toHaveLength(1)
    expect(root.querySelector('h1, h2')).toBeNull()
    expect(root.textContent).toContain('Total Money')
  })

  it('renders tables and task lists', () => {
    const root = page('| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n- [ ] open\n- plain')
    expect([...root.querySelectorAll('th')].map((cell) => cell.textContent)).toEqual(['A', 'B'])
    expect([...root.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['1', '2'])
    const boxes = [...root.querySelectorAll<HTMLInputElement>('li input[type=checkbox]')]
    expect(boxes.map((box) => [box.checked, box.disabled])).toEqual([
      [true, true],
      [false, true],
    ])
    expect([...root.querySelectorAll('li')].map((item) => item.textContent?.trim())).toEqual(['done', 'open', 'plain'])
  })

  it('opens links in another tab, also those written as plain addresses', () => {
    const links = [...page('[docs](https://example.com/docs) and https://example.org').querySelectorAll('a')]
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://example.com/docs', 'https://example.org'])
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer nofollow')
    }
  })

  it('loads a picture lazily and without a referrer', () => {
    const picture = page('![logo](https://example.com/logo.png)').querySelector('img')!
    expect(picture.getAttribute('src')).toBe('https://example.com/logo.png')
    expect(picture.getAttribute('alt')).toBe('logo')
    expect(picture.getAttribute('loading')).toBe('lazy')
    expect(picture.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<b onclick="alert(1)">bold</b>',
    'text <iframe src="https://example.com"></iframe>',
    '- [x] <svg onload=alert(1)>',
  ])('shows HTML written in the text as text, and runs none of it: %s', (text) => {
    const root = page(text)
    expect(root.querySelector('script, iframe, svg, b, img')).toBeNull()
    const handlers = [...root.querySelectorAll('*')].flatMap((el) => el.getAttributeNames()).filter((name) => name.startsWith('on'))
    expect(handlers).toEqual([])
    expect(root.textContent).toContain('<')
  })

  it.each([
    '[x](javascript:alert(1))',
    '[x](vbscript:msgbox(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '![x](javascript:alert(1))',
  ])('makes no link out of an address that could run code: %s', (text) => {
    expect(page(text).querySelector('a, img')).toBeNull()
  })
})

describe('plainLines', () => {
  it('gives the text without its marks, a line per block', () => {
    const text =
      '# Plan\n\nShip **fast**, not *sloppy*.\n\n- [x] Model\n- [ ] Editor\n- `code` and a [link](https://example.com)\n\n| A | B |\n| - | - |\n| 1 | 2 |'
    expect(plainLines(text)).toEqual(['Plan', 'Ship fast, not sloppy.', '☑ Model', '☐ Editor', 'code and a link', 'A | B', '1 | 2'])
  })

  it('keeps plain text, line by line, and the lines of a code block', () => {
    expect(plainLines('Sells books\nto customers')).toEqual(['Sells books', 'to customers'])
    expect(plainLines('```\na = 1\nb = 2\n```')).toEqual(['a = 1', 'b = 2'])
    expect(plainLines('')).toEqual([])
  })
})

describe('a drawing\'s plain text as Markdown (J180)', () => {
  /** What the page shows of rendered Markdown: its text, a line to each line break. */
  const shown = (html: string) => {
    const at = document.createElement('div')
    at.innerHTML = html.replace(/<br\s*\/?>\n?/g, '\n')
    return (at.textContent ?? '').replace(/\n+$/, '')
  }

  it('shows the very text a drawing says, marks and all', () => {
    const said = '# of Reads = # of Writes (roughly)\n1. Users can create and upload files\n- Parallel uploading to S3\n-> useful on client startup\nID | Version | Hash\na*b*c _d_ [x](y) `z` ~~w~~ <b> &amp; \\n\n---\n+ more'
    expect(shown(renderMarkdown(markdownOfPlainText(said)))).toBe(said)
  })

  it('shows a gap between paragraphs as a gap between paragraphs', () => {
    const root = page(markdownOfPlainText('Chunks DB Considerations\n\nWithin a single leader\nwe lock\n\n-> If trying'))
    expect([...root.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Chunks DB Considerations', 'Within a single leader\nwe lock', '-> If trying'])
  })

  it('shows any text of printable lines as it is', () => {
    const line = fc.stringMatching(/^[ -~]{1,40}$/).map((s) => s.trim()).filter((s) => s !== '')
    fc.assert(
      fc.property(fc.array(line, { minLength: 1, maxLength: 5 }), (lines) => {
        const said = lines.join('\n')
        expect(shown(renderMarkdown(markdownOfPlainText(said)))).toBe(said)
      }),
      { numRuns: 300 },
    )
  })
})

describe('a text as its blocks, where it is laid out without a page (#116, #119)', () => {
  /** What a page of these blocks would hold: its words, and how many of each element. */
  function held(blocks: TextBlock[]): { words: string; counts: Record<string, number> } {
    let words = ''
    const counts: Record<string, number> = {}
    const count = (tag: string) => (counts[tag] = (counts[tag] ?? 0) + 1)
    const spans = (text: TextSpan[]) => {
      for (const span of text) {
        if (typeof span === 'string') words += span
        else if ('open' in span) count(span.open === 'link' ? 'a' : span.open === 's' ? 's' : span.open)
        else if ('code' in span) words += (count('code'), span.code)
        else if ('picture' in span) count('img')
        else if ('break' in span) count('br')
      }
    }
    const all = (inside: TextBlock[]) => {
      for (const block of inside) {
        if (block.type === 'paragraph') spans(block.text)
        else if (block.type === 'heading') spans((count(`h${block.level}`), block.text))
        else if (block.type === 'rule') count('hr')
        else if (block.type === 'code') words += (count('pre'), count('code'), block.text)
        else if (block.type === 'quote') all((count('blockquote'), block.blocks))
        else if (block.type === 'table') for (const cell of (count('table'), block.rows.flat())) spans((count('cell'), cell))
        else {
          count(block.from === undefined ? 'ul' : 'ol')
          for (const item of block.items) {
            count('li')
            if (item.task !== undefined) count(item.task ? 'done' : 'open')
            all(item.blocks)
          }
        }
      }
    }
    all(blocks)
    return { words: words.replace(/\s+/g, ''), counts }
  }

  const PIECES = ['a', 'two words', ' ', '\n', '\n\n', '**b**', '*c*', '~~d~~', '`e`', '- ', '1. ', '3) ', '- [ ] ', '- [x] ', '> ', '# ', '### ', '---', '```\nf\n```\n', '    ', '| g | h |\n|:-|-:|\n| i |\n', '[j](http://k.example)', 'http://l.example/m', '![n](o.png)', '<b>', '&amp;', '\\*']

  it('holds what the page holds', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...PIECES), { maxLength: 16 }), (pieces) => {
        const text = pieces.join('')
        const root = page(text)
        const counts: Record<string, number> = {}
        for (const tag of ['a', 'strong', 'em', 's', 'code', 'img', 'br', 'h1', 'h3', 'hr', 'pre', 'blockquote', 'table', 'ul', 'ol', 'li']) counts[tag] = root.querySelectorAll(tag).length
        counts.cell = root.querySelectorAll('th, td').length
        counts.done = root.querySelectorAll('input[checked]').length
        counts.open = root.querySelectorAll('input:not([checked])').length
        const said = held(textBlocks(text))
        expect(said.words).toBe((root.textContent ?? '').replace(/\s+/g, ''))
        for (const [tag, count] of Object.entries(counts)) expect(said.counts[tag] ?? 0, tag).toBe(count)
      }),
      { numRuns: 500 },
    )
  })

  it('says where a numbered list starts, which stand apart, and to which side a column is set', () => {
    expect(textBlocks('3. a\n4. b')).toEqual([{ type: 'list', from: 3, tight: true, items: [{ blocks: [{ type: 'paragraph', text: ['a'] }] }, { blocks: [{ type: 'paragraph', text: ['b'] }] }] }])
    expect(textBlocks('- a\n\n- b')).toMatchObject([{ type: 'list', tight: false }])
    expect(textBlocks('|a|b|c|d|\n|-|:-|:-:|-:|')).toMatchObject([{ type: 'table', aligns: ['', 'left', 'center', 'right'] }])
  })
})
