// The text lint of course content (docs/agents/tutorials.md): the rules a test can check on the
// Markdown of a course. A module's `.md` holds one `##` section per step; a file with none, such
// as the About card, is one card.

export const MAX_STEP_WORDS = 120
export const MAX_QUOTED_WORDS = 6
/** The one site a course may link, with its subdomains. */
export const COURSE_HOSTS: readonly string[] = ['c4model.com']

export interface LintOptions {
  /** The names a Show me link may use (SHOW_ME_ANCHORS). */
  anchors: ReadonlySet<string>
  /** The hosts a link may point at; COURSE_HOSTS unless told otherwise. */
  hosts?: readonly string[]
}

interface Section {
  title?: string
  body: string
}

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu
const countWords = (text: string) => [...text.matchAll(WORD)].length

/** The steps of a file: its `##` sections, or the whole file as one card when it has none. */
function sections(markdown: string): Section[] {
  const parts = markdown.split(/^## +(.*)$/m)
  if (parts.length === 1) return [{ body: markdown.replace(/^# .*$/m, '') }]
  const found: Section[] = []
  for (let i = 1; i < parts.length; i += 2) found.push({ title: parts[i]!.trim(), body: parts[i + 1] ?? '' })
  return found
}

/** The text without code: quotation marks and addresses in code are not prose. */
const withoutCode = (text: string) => text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '')

/** What a reader reads: link texts but not their addresses, no Markdown marks, no code. */
const prose = (text: string) => withoutCode(text).replace(/\]\([^)]*\)/g, ']')

const ADDRESS = /\bhttps?:\/\/[^\s)<>\]"]+|\bwww\.[^\s)<>\]"]+/g

function hostOf(address: string): string {
  try {
    return new URL(address.startsWith('www.') ? `https://${address}` : address).hostname
  } catch {
    return ''
  }
}

const onHost = (host: string, hosts: readonly string[]) => hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))

const QUOTES = [/„([^“”„]*)[“”]/g, /“([^”“]*)”/g, /"([^"\n]*)"/g, /«([^»]*)»/g]

function quotations(text: string): string[] {
  let rest = text
  const found: string[] = []
  for (const quote of QUOTES) {
    rest = rest.replace(quote, (_, inside: string) => {
      found.push(inside.trim())
      return ' '
    })
  }
  for (const [, line] of rest.matchAll(/^ {0,3}>\s?(.*)$/gm)) found.push(line!.trim())
  return found
}

/** What is wrong with a course file's text, one line each; nothing when it keeps the rules. */
export function lintCourseText(name: string, markdown: string, options: LintOptions): string[] {
  const hosts = options.hosts ?? COURSE_HOSTS
  const problems: string[] = []
  for (const { title, body } of sections(markdown)) {
    const where = title === undefined ? name : `${name}, step "${title}"`
    const count = countWords(prose(body))
    if (count > MAX_STEP_WORDS) problems.push(`${where}: ${count} words, at most ${MAX_STEP_WORDS}`)

    const text = withoutCode(body)
    for (const [, anchor] of text.matchAll(/\]\(#show:([^)\s]+)\)/g)) {
      if (!options.anchors.has(anchor!)) problems.push(`${where}: Show me anchor "${anchor}" is not in SHOW_ME_ANCHORS`)
    }
    for (const [found] of text.matchAll(ADDRESS)) {
      const address = found.replace(/[.,;:!?]+$/, '')
      if (!onHost(hostOf(address), hosts)) problems.push(`${where}: address "${address}" is not on ${hosts.join(' or ')}`)
    }
    for (const quoted of quotations(prose(body))) {
      const words = countWords(quoted)
      if (words > MAX_QUOTED_WORDS) problems.push(`${where}: a quotation of ${words} words, at most ${MAX_QUOTED_WORDS}: "${quoted}"`)
    }
  }
  return problems
}
