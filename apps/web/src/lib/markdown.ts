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
