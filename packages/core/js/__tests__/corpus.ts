// The corpus of the differential check: every workspace and event the model's own tests handed
// the reducer, as `pnpm corpus:record` wrote them down (corpus/record.setup.ts), one JSON line
// each, `{ workspace, event }`.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CORPUS = fileURLToPath(new URL('../../corpus/out', import.meta.url))

export interface Case {
  /** The test file it came from. */
  file: string
  /** The line as it was written: the request to the core as it is. */
  line: string
}

/** Every case of the corpus; none when it was not recorded (`pnpm corpus:record`). */
export function corpusCases(): Case[] {
  if (!existsSync(CORPUS)) return []
  return readdirSync(CORPUS)
    .filter((name) => name.endsWith('.jsonl'))
    .sort()
    .flatMap((file) =>
      readFileSync(join(CORPUS, file), 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => ({ file, line })),
    )
}
