// What bin/overlap-check finds: runs of words a file shares with a reference text, and phrases of
// a denylist. Both compare words, not characters: case, punctuation and line breaks do not count.

/** The shortest run of shared words that counts as a hit. */
export const MIN_RUN = 8

export interface Word {
  /** Lower case, with no apostrophe: "Captain's" is "captains". */
  text: string
  /** 1-based. */
  line: number
}

export interface SharedRun {
  /** The line of its first word. */
  line: number
  length: number
  /** Its words, as the file has them after normalising, with one space between. */
  text: string
}

export interface DenylistHit {
  line: number
  phrase: string
}

export interface Args {
  references: string[]
  denylist: string[]
  files: string[]
}

export class UsageError extends Error {}

/** Every run of MIN_RUN words of a reference, each as its words joined by a space. */
export type ReferenceIndex = Set<string>

const WORD = /[\p{L}\p{N}]+(?:['’ʼ‘][\p{L}\p{N}]+)*/gu
const APOSTROPHE = /['’ʼ‘]/g

/** The words of a text, lower case, with the line each is on. Anything not a letter or digit parts them. */
export function words(text: string): Word[] {
  const found: Word[] = []
  text
    .normalize('NFC')
    .split(/\r\n|\r|\n/)
    .forEach((line, i) => {
      for (const [word] of line.matchAll(WORD)) found.push({ text: word.replace(APOSTROPHE, '').toLowerCase(), line: i + 1 })
    })
  return found
}

function windows(list: readonly Word[], size: number): string[] {
  const keys: string[] = []
  for (let i = 0; i + size <= list.length; i++) keys.push(list.slice(i, i + size).map((word) => word.text).join(' '))
  return keys
}

export function referenceIndex(text: string, min = MIN_RUN): ReferenceIndex {
  return new Set(windows(words(text), min))
}

/**
 * Every run of `min` or more words of `text` that the reference has too. Overlapping windows
 * that the reference has join into one run, so a run is reported once with its whole length.
 */
export function sharedRuns(reference: ReferenceIndex, text: string, min = MIN_RUN): SharedRun[] {
  const list = words(text)
  const shared = windows(list, min).map((key) => reference.has(key))
  const runs: SharedRun[] = []
  let i = 0
  while (i < shared.length) {
    if (!shared[i]) {
      i++
      continue
    }
    let last = i
    while (shared[last + 1]) last++
    const run = list.slice(i, last + min)
    runs.push({ line: run[0]!.line, length: run.length, text: run.map((word) => word.text).join(' ') })
    i = last + 1
  }
  return runs
}

/** The phrases of a denylist file: one a line; blank lines and lines starting with # are skipped. */
export function denylistPhrases(file: string): string[] {
  return file
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
}

/** Every place a phrase stands in the text as whole words, in the order of the text. */
export function denylistHits(phrases: readonly string[], text: string): DenylistHit[] {
  const list = words(text)
  const hits: (DenylistHit & { at: number })[] = []
  for (const phrase of phrases) {
    const wanted = words(phrase).map((word) => word.text)
    if (wanted.length === 0) continue
    for (let at = 0; at + wanted.length <= list.length; at++) {
      if (wanted.every((word, k) => list[at + k]!.text === word)) hits.push({ at, line: list[at]!.line, phrase })
    }
  }
  return hits.sort((a, b) => a.at - b.at).map(({ line, phrase }) => ({ line, phrase }))
}

/** `<reference.txt…> [--denylist file] -- <files…>`; --denylist may stand anywhere before `--` and more than once. */
export function parseArgs(argv: readonly string[]): Args {
  const split = argv.indexOf('--')
  if (split < 0) throw new UsageError('no -- before the files')
  const args: Args = { references: [], denylist: [], files: argv.slice(split + 1) }
  const before = argv.slice(0, split)
  for (let i = 0; i < before.length; i++) {
    const arg = before[i]!
    if (arg === '--denylist') {
      const file = before[++i]
      if (file === undefined) throw new UsageError('--denylist needs a file')
      args.denylist.push(file)
    } else if (arg.startsWith('--denylist=')) {
      args.denylist.push(arg.slice('--denylist='.length))
    } else if (arg.startsWith('-')) {
      throw new UsageError(`unknown option ${arg}`)
    } else {
      args.references.push(arg)
    }
  }
  if (args.references.length === 0 && args.denylist.length === 0) throw new UsageError('no reference and no denylist')
  if (args.files.length === 0) throw new UsageError('no file to check')
  return args
}
