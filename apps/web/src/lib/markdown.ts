import MarkdownIt from 'markdown-it'

// The text of a card is Markdown (CommonMark with tables, strikethrough, links found in plain
// text, and task lists). It is turned into HTML here, for `v-html`, so this is also where it is
// made safe: HTML written in the text is shown as text, never run (`html: false`), and
// markdown-it refuses links that could run code (`javascript:` and the like).
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true })
// A line of --- is always a rule, also right under a line of text, where Markdown would make
// that line a heading: a code element's fields and methods are divided that way, and a heading
// is written with #.
markdown.disable('lheading')

// A link opens in another tab and tells the other site nothing about this one.
markdown.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  const token = tokens[index]!
  token.attrSet('target', '_blank')
  token.attrSet('rel', 'noopener noreferrer nofollow')
  return self.renderToken(tokens, index, options)
}

// A picture is fetched only when it comes into view, and without a referrer.
const image = markdown.renderer.rules.image!
markdown.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index]!
  token.attrSet('loading', 'lazy')
  token.attrSet('referrerpolicy', 'no-referrer')
  return image(tokens, index, options, env, self)
}

// Task lists: "- [ ] open" and "- [x] done" become boxes. They only show: the text is the truth.
markdown.core.ruler.after('inline', 'task-lists', (state) => {
  const tokens = state.tokens
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i]!
    if (inline.type !== 'inline' || tokens[i - 1]!.type !== 'paragraph_open' || tokens[i - 2]!.type !== 'list_item_open') continue
    const first = inline.children?.[0]
    const mark = first?.type === 'text' ? /^\[([ xX])\] /.exec(first.content) : null
    if (!first || !mark) continue
    first.content = first.content.slice(mark[0].length)
    const box = new state.Token('html_inline', '', 0)
    box.content = `<input type="checkbox" disabled${mark[1] === ' ' ? '' : ' checked'}> `
    inline.children!.unshift(box)
    tokens[i - 2]!.attrJoin('class', 'task')
  }
})

/** The HTML of a Markdown text, safe to put on the page. */
export function renderMarkdown(text: string): string {
  return markdown.render(text)
}

/** What is in a text, in its order: words, marks opened and closed around them, code, a picture by its words, a line's break. */
export type TextSpan =
  | string
  | { open: 'strong' | 'em' | 's' }
  | { open: 'link'; href: string }
  | { close: 'strong' | 'em' | 's' | 'link' }
  | { code: string }
  | { picture: string }
  | { break: true }

/** A block of a Markdown text. */
export type TextBlock =
  | { type: 'paragraph'; text: TextSpan[] }
  | { type: 'heading'; level: number; text: TextSpan[] }
  | { type: 'rule' }
  /** Lines as they are, each with its line break. */
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: TextBlock[] }
  /** `from`: what a numbered one counts from; `tight`: no room between its items' paragraphs; `task`: an item to be done, or done. */
  | { type: 'list'; from?: number; tight: boolean; items: { task?: boolean; blocks: TextBlock[] }[] }
  /** Its rows, the head first, and to which side each column is set. */
  | { type: 'table'; aligns: ('' | 'left' | 'center' | 'right')[]; rows: TextSpan[][][] }

type Token = ReturnType<typeof markdown.parse>[number]

function spansOf(token: Token): TextSpan[] {
  const spans: TextSpan[] = []
  for (const child of token.children ?? []) {
    if (child.type === 'link_open') spans.push({ open: 'link', href: String(child.attrGet('href') ?? '') })
    else if (child.type.endsWith('_open')) spans.push({ open: child.tag as 'strong' })
    else if (child.type === 'link_close') spans.push({ close: 'link' })
    else if (child.type.endsWith('_close')) spans.push({ close: child.tag as 'strong' })
    else if (child.type === 'code_inline') spans.push({ code: child.content })
    else if (child.type === 'image') spans.push({ picture: child.content })
    else if (child.type === 'softbreak' || child.type === 'hardbreak') spans.push({ break: true })
    // The box of a task is said of its item.
    else if (child.type === 'text' && child.content !== '') {
      if (typeof spans.at(-1) === 'string') spans.push(String(spans.pop()) + child.content)
      else spans.push(child.content)
    }
  }
  return spans
}

/** A Markdown text as its blocks, for where it is laid out without a page. The core reads the same (packages/core src/markdown). */
export function textBlocks(text: string): TextBlock[] {
  const tokens = markdown.parse(text, {})
  let at = 0
  /** The blocks up to the token that closes what they are in. */
  function blocks(close?: string): TextBlock[] {
    const found: TextBlock[] = []
    for (; at < tokens.length && tokens[at]!.type !== close; at++) {
      const token = tokens[at]!
      const spans = () => spansOf(tokens[++at]!)
      if (token.type === 'paragraph_open') found.push({ type: 'paragraph', text: spans() })
      else if (token.type === 'heading_open') found.push({ type: 'heading', level: Number(token.tag.slice(1)), text: spans() })
      else if (token.type === 'hr') found.push({ type: 'rule' })
      else if (token.type === 'fence' || token.type === 'code_block') found.push({ type: 'code', text: token.content })
      else if (token.type === 'blockquote_open') found.push({ type: 'quote', blocks: (at++, blocks('blockquote_close')) })
      else if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') found.push(list(token))
      else if (token.type === 'table_open') found.push(table())
    }
    return found
  }
  function list(open: Token): TextBlock {
    const items: { task?: boolean; blocks: TextBlock[] }[] = []
    let tight = true
    const close = open.type.replace('open', 'close')
    for (at++; tokens[at]!.type !== close; at++) {
      const item = tokens[at++]!
      const box = item.attrGet('class') === 'task' ? tokens[at + 1]!.children![0]!.content : undefined
      const from = at
      const inside = blocks('list_item_close')
      if (tokens.slice(from, at).some((one) => one.type === 'paragraph_open' && one.level === item.level + 1 && !one.hidden)) tight = false
      items.push({ ...(box !== undefined && { task: box.includes('checked') }), blocks: inside })
    }
    const from = open.type === 'ordered_list_open' ? Number(open.attrGet('start') ?? 1) : undefined
    return { type: 'list', ...(from !== undefined && { from }), tight, items }
  }
  function table(): TextBlock {
    const rows: TextSpan[][][] = []
    const aligns: ('' | 'left' | 'center' | 'right')[] = []
    for (; tokens[at]!.type !== 'table_close'; at++) {
      const token = tokens[at]!
      if (token.type === 'tr_open') rows.push([])
      if (token.type === 'th_open') aligns.push((String(token.attrGet('style') ?? '').split(':')[1] ?? '') as 'left')
      if (token.type === 'inline') rows.at(-1)!.push(spansOf(token))
    }
    return { type: 'table', aligns, rows }
  }
  return blocks()
}

/** A link in a line of text: its characters, `from` the first, `to` past the last, as JavaScript counts them. */
export interface TextLink {
  from: number
  to: number
  href: string
}

/** A line of text and the links in it, in their order; one that says no address is none. */
export interface SaidLine {
  text: string
  links: TextLink[]
}

/** The part of a line from `from` to `to`, with what of its links lies in it. */
export function partOfLine(line: SaidLine, from: number, to: number): SaidLine {
  const links = line.links.map((link) => ({ from: Math.max(link.from, from) - from, to: Math.min(link.to, to) - from, href: link.href }))
  return { text: line.text.slice(from, to), links: links.filter((link) => link.from < link.to) }
}

/** Lines one after the other in one, with `between` between them. */
export function joinedLines(lines: readonly SaidLine[], between: string): SaidLine {
  const joined: SaidLine = { text: '', links: [] }
  lines.forEach((line, at) => {
    if (at > 0) joined.text += between
    const start = joined.text.length
    joined.links.push(...line.links.map((link) => ({ from: link.from + start, to: link.to + start, href: link.href })))
    joined.text += line.text
  })
  return joined
}

/** A line's own lines, by its `\n`. */
function linesIn(said: SaidLine): SaidLine[] {
  let from = 0
  return said.text.split('\n').map((line) => {
    const part = partOfLine(said, from, from + line.length)
    from += line.length + 1
    return part
  })
}

/** A line without the blanks at its ends. */
function trimmed(line: SaidLine): SaidLine {
  const from = line.text.length - line.text.trimStart().length
  return partOfLine(line, from, Math.max(from, line.text.trimEnd().length))
}

const unlinked = (text: string): SaidLine => ({ text, links: [] })

/**
 * A Markdown text as plain lines, without its marks but with its links, for where nothing but text
 * is drawn: one line per paragraph, heading, list item or table row.
 */
export function saidLines(text: string): SaidLine[] {
  const lines: SaidLine[] = []
  let row: SaidLine[] | undefined
  for (const token of markdown.parse(text, {})) {
    if (token.type === 'tr_open') row = []
    else if (token.type === 'tr_close' && row) {
      lines.push(joinedLines(row, ' | '))
      row = undefined
    } else if (token.type === 'fence' || token.type === 'code_block') {
      lines.push(...token.content.replace(/\n$/, '').split('\n').map(unlinked))
    } else if (token.type === 'inline') {
      const said: SaidLine = { text: '', links: [] }
      let open: { from: number; href: string } | undefined
      for (const child of token.children ?? []) {
        if (child.type === 'link_open') open = { from: said.text.length, href: String(child.attrGet('href') ?? '') }
        else if (child.type === 'link_close') {
          if (open && open.href !== '' && open.from < said.text.length) said.links.push({ from: open.from, to: said.text.length, href: open.href })
          open = undefined
        } else if (child.type === 'softbreak' || child.type === 'hardbreak') said.text += '\n'
        // The box of a task: the only HTML the rules above put in.
        else if (child.type === 'html_inline') said.text += child.content.includes('checked') ? '☑ ' : '☐ '
        else if (!child.type.endsWith('_open') && !child.type.endsWith('_close')) said.text += child.content
      }
      if (row) row.push({ ...said, text: said.text.replace(/\n/g, ' ') })
      else lines.push(...linesIn(said))
    }
  }
  return lines.map(trimmed).filter((line) => line.text !== '')
}

/** A Markdown text as plain lines, their words alone (the SVG and PNG export). */
export const plainLines = (text: string): string[] => saidLines(text).map((line) => line.text)
