// The text lint of course content (docs/agents/tutorials.md): the rules a test can check on the
// Markdown of a course. A module's `.md` holds one `##` section per step; a file with none, such
// as the About card, is one card. A course's steps (its `.ts`) are checked by the same rules (`lintCourse`).

import type { Quiz, QuizOption, Tutorial } from '@drillgram/model'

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
/** What is wrong with one piece of course text (a step, a hint, an explanation), one line each. */
function lintMarkdown(where: string, body: string, options: LintOptions): string[] {
  const hosts = options.hosts ?? COURSE_HOSTS
  const problems: string[] = []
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
  return problems
}

/** What is wrong with a course file's text, one line each; nothing when it keeps the rules. */
export function lintCourseText(name: string, markdown: string, options: LintOptions): string[] {
  return sections(markdown).flatMap(({ title, body }) => lintMarkdown(title === undefined ? name : `${name}, step "${title}"`, body, options))
}

/** The texts of a quiz with where each stands: its question, then each option, card or item and why it is right or wrong. */
function quizTexts(where: string, quiz: Quiz): [string, string][] {
  const texts: [string, string][] = [[`${where}, question`, quiz.question]]
  const parts: [string, readonly QuizOption[]] | undefined =
    quiz.type === 'choose' ? ['option', quiz.options] : quiz.type === 'sort' ? ['card', quiz.cards] : quiz.type === 'order' ? ['item', quiz.items] : undefined
  if (quiz.type === 'sort') for (const group of quiz.groups) texts.push([`${where}, group "${group.id}"`, group.name])
  for (const option of parts?.[1] ?? []) texts.push([`${where}, ${parts![0]} "${option.id}"`, option.text], [`${where}, ${parts![0]} "${option.id}", why`, option.why])
  return texts
}

/**
 * What is wrong with the texts in a course's steps (its `.ts`): each step's text and its text for
 * touch, its hints, its quiz and what to remember at the end of a module, by the same rules as
 * the Markdown; and every Show me anchor a step names.
 */
export function lintCourse(name: string, tutorial: Tutorial, options: LintOptions): string[] {
  const problems: string[] = []
  for (const module of tutorial.modules) {
    for (const step of module.steps) {
      const where = `${name}, step "${step.id}"`
      const texts: [string, string][] = [[where, step.text]]
      if (step.touch !== undefined) texts.push([`${where}, for touch`, step.touch])
      for (const [at, hint] of (step.hints ?? []).entries()) texts.push([`${where}, hint ${at + 1}`, hint])
      if (step.kind === 'quiz') texts.push(...quizTexts(where, step.quiz))
      for (const [at, text] of texts) problems.push(...lintMarkdown(at, text, options))
      for (const anchor of step.showMe ?? []) {
        if (!options.anchors.has(anchor)) problems.push(`${where}: Show me anchor "${anchor}" is not in SHOW_ME_ANCHORS`)
      }
    }
    if (module.remember !== undefined) problems.push(...lintMarkdown(`${name}, module "${module.id}", what to remember`, module.remember, options))
  }
  return problems
}
