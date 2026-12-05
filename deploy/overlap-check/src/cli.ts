// bin/overlap-check <reference.txt…> [--denylist file] -- <files…>
// Prints one line per hit (file:line: …) and a summary on stderr. Exits 0 when nothing is found,
// 1 on a hit, 2 when called wrong or a file cannot be read. See docs/agents/tutorials.md.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { UsageError, denylistHits, denylistPhrases, parseArgs, referenceIndex, sharedRuns } from './overlap.ts'
import type { Args } from './overlap.ts'

const USAGE = 'usage: overlap-check <reference.txt…> [--denylist file] -- <files…>'

function read(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    throw new UsageError(`cannot read ${path}: ${(error as Error).message}`)
  }
}

function main(argv: readonly string[]): number {
  let args: Args
  let texts: [string, string][]
  let references: [string, Set<string>][]
  let phrases: string[]
  try {
    args = parseArgs(argv)
    references = args.references.map((path) => [basename(path), referenceIndex(read(path))])
    phrases = args.denylist.flatMap((path) => denylistPhrases(read(path)))
    texts = args.files.map((path) => [path, read(path)])
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    process.stderr.write(`overlap-check: ${error.message}\n${USAGE}\n`)
    return 2
  }

  let hits = 0
  let files = 0
  for (const [path, text] of texts) {
    const lines: [number, string][] = []
    for (const [name, index] of references) {
      for (const run of sharedRuns(index, text)) lines.push([run.line, `${run.length} words shared with ${name}: ${run.text}`])
    }
    for (const hit of denylistHits(phrases, text)) lines.push([hit.line, `denylisted phrase: ${hit.phrase}`])
    if (lines.length > 0) files++
    for (const [line, what] of lines.sort((a, b) => a[0] - b[0])) process.stdout.write(`${path}:${line}: ${what}\n`)
    hits += lines.length
  }
  if (hits === 0) {
    process.stderr.write(`overlap-check: OK, ${texts.length} files share no run of 8 or more words and no denylisted phrase\n`)
    return 0
  }
  process.stderr.write(`overlap-check: ${hits} hits in ${files} files: write those parts anew in your own words\n`)
  return 1
}

process.exitCode = main(process.argv.slice(2))
