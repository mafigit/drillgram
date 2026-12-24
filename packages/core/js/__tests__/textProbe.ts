// Where the page has a card's text (`.card-text` of apps/web's main.css with lib/markdown.ts's HTML)
// and where the live picture draws it (apps/web's scene/cardText.ts), both in a page of a real
// browser (cardProbe.ts), so that they can be held against each other: every piece of text with
// where it starts and where its letters stand, and every ground, bar, rule and cell.
import type { Page } from 'playwright-core'
import type { DisplayItem, Measure } from '../../../../apps/web/src/scene/display'
import type * as Looks from '../../../../apps/web/src/scene/cardText'

/** Which text of a card: any card's, a classifier's or a table's, a note's, a code element's. */
export type LookName = 'CARD_TEXT' | 'PART_TEXT' | 'NOTE_TEXT' | 'CODE_TEXT'

/** A piece of a text on one line: what it says, where it starts, where its letters stand, how wide it is. */
export type Word = { text: string; x: number; y: number; width: number; look: string }
/** A ground, a bar, a rule, a cell, a task's box. */
export type Ground = { what: string; x: number; y: number; width: number; height: number }
export interface Seen {
  words: Word[]
  grounds: Ground[]
  height: number
}
export interface Probed {
  page: Seen
  ours: Seen
  /** A heading that Chromium on Linux alone sets a pixel lower, beside the mark of a list: its letters reach a pixel less over their line there (`higher`), the mark's do not. */
  lower: boolean
}
export interface AskedText {
  text: string
  look: LookName
  width: number
}

type InPage = typeof window & { renderMarkdown: (text: string) => string; looks: typeof Looks; widthIn: Measure }

/** The texts as the page has them, and as the live picture draws them. */
export function probedTexts(page: Page, asked: readonly AskedText[]): Promise<Probed[]> {
  return page.evaluate((asked) => {
    const { renderMarkdown, looks, widthIn } = window as InPage
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const CARD = { CARD_TEXT: 'object-card text-center', PART_TEXT: 'object-card is-uml text-center', NOTE_TEXT: 'object-card text-center', CODE_TEXT: 'object-card is-code text-center' }
    // How far letters reach over their line as Chromium on Linux takes it, a pixel less where it would
    // cut them off below: a line's letters stand that much higher there than on any other machine.
    const higher = (size: number) => (Math.round(0.295 * size) < 0.295 * size ? 1 : 0)
    const above = (size: number) => Math.round(1.005 * size) - higher(size)

    function inPage({ text, look, width }: AskedText): { seen: Seen; lower: boolean } {
      const card = document.createElement('div')
      card.className = CARD[look]
      card.style.cssText = 'position:absolute;left:0;top:0;display:block;border:0;padding:0;width:max-content'
      const box = document.createElement('div')
      box.className = `card-text text-muted-foreground text-[11px] leading-snug${look === 'CODE_TEXT' ? ' is-code' : ''}`
      // A note is its text alone: larger than a card's description, from the left. No page lays one out any more, so the look is said here.
      if (look === 'NOTE_TEXT') Object.assign(box.style, { fontSize: '13px', textAlign: 'left' })
      box.innerHTML = renderMarkdown(text)
      card.append(box)
      document.body.replaceChildren(card)
      const css = getComputedStyle(box)
      const pads = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight)
      box.style.width = `${width + (css.boxSizing === 'border-box' ? pads : 0)}px`
      const at = box.getBoundingClientRect()
      const [left, top] = [at.left + parseFloat(css.paddingLeft), at.top + parseFloat(css.paddingTop) + parseFloat(css.borderTopWidth)]
      const words: (Word & { right: number })[] = []
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const own = getComputedStyle(node.parentElement!)
        const size = parseFloat(own.fontSize)
        const block = node.parentElement!.closest('p, li, h1, h2, h3, h4, h5, h6, pre, td, th') ?? box
        const line = parseFloat(getComputedStyle(block).fontSize)
        const said = `${own.fontWeight} ${own.fontStyle} ${size} ${own.fontFamily.includes('Mono') ? 'mono' : 'sans'}`
        let last: (typeof words)[number] | undefined
        for (const { segment, index } of segments.segment(node.data)) {
          if (/^[ \t\n]+$/.test(segment)) {
            // What stands after a tab in code is a piece of its own.
            if (segment === '\t' && own.whiteSpace.startsWith('pre')) last = undefined
            else if (last) last.text += segment
            continue
          }
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + segment.length)
          const rect = [...range.getClientRects()].at(-1)
          if (!rect) continue
          const y = rect.top + above(size) + higher(line) - top
          if (last && Math.abs(last.y - y) < 1) {
            last.text += segment
            last.right = Math.max(last.right, rect.right - left)
          } else {
            last = { text: segment, x: rect.left - left, y, width: 0, right: rect.right - left, look: said }
            words.push(last)
          }
        }
      }
      const grounds: Ground[] = []
      const up = (element: Element) => higher(parseFloat(getComputedStyle(element.closest('p, li, h1, h2, h3, h4, h5, h6, td, th') ?? box).fontSize))
      const add = (what: string, rect: DOMRect, down = 0) => rect.width > 0 && grounds.push({ what, x: rect.left - left, y: rect.top - top + down, width: rect.width, height: rect.height })
      for (const element of box.querySelectorAll('code, pre, hr, blockquote, input, td, th')) {
        const what = element.tagName.toLowerCase()
        if (what === 'code') {
          if (element.parentElement!.tagName !== 'PRE') for (const rect of element.getClientRects()) add(what, rect, up(element))
        } else add(what === 'td' || what === 'th' ? 'cell' : what, element.getBoundingClientRect(), what === 'input' ? up(element) : 0)
      }
      const height = at.height - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - parseFloat(css.borderTopWidth)
      const sizeOf = (element: Element) => parseFloat(getComputedStyle(element).fontSize)
      const lower = Array.from(box.querySelectorAll('li')).some((item) => {
        const first = Array.from(item.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre, li, td, th')).find((child) => child.textContent!.trim() !== '')
        return first !== undefined && higher(sizeOf(first)) > higher(sizeOf(item))
      })
      const seen = { words: words.map(({ right, ...word }) => ({ ...word, text: word.text.trim().replace(/[ \t\n]+/g, ' '), width: right - word.x })), grounds, height }
      return { seen, lower }
    }

    function drawn({ text, look, width }: AskedText): Seen {
      const laid = looks.laidText(text, width, looks[look], widthIn)
      const words: Word[] = []
      const grounds: Ground[] = []
      const walk = (items: readonly DisplayItem[]) => {
        for (const item of items) {
          if (item.type === 'group') walk(item.items)
          else if (item.type === 'rect') grounds.push({ what: 'rect', x: item.x, y: item.y, width: item.width, height: item.height })
          else if (item.type === 'text') words.push({ text: item.text.trim().replace(/[ \t\n]+/g, ' '), x: item.x, y: item.y, width: item.width!, look: `${item.font.weight} ${item.italic ? 'italic' : 'normal'} ${item.font.size} ${item.font.family}` })
        }
      }
      walk(laid.items)
      return { words, grounds, height: laid.height }
    }
    return asked.map((one) => {
      const { seen, lower } = inPage(one)
      return { page: seen, lower, ours: drawn(one) }
    })
  }, asked)
}
