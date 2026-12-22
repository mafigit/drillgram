// The corpus of the differential check: every workspace and event the model's own tests handed
// the reducer, as `pnpm corpus:record` wrote them down (corpus/record.setup.ts), one JSON line
// each, `{ workspace, event }`.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'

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

/**
 * Whether a file of the corpus is one small workspace over and over, its boxes named as what every
 * object of JavaScript has (`toString`): left out where a test starts from a choice of workspaces,
 * which they would fill. Only the import looks such names up as any other in the web app, too; it
 * is compared on them (imports*.spec.ts, session.importDiagram.spec.ts), and every change they make in
 * differential.spec.ts.
 */
export const namesAlone = (file: string): boolean => file.includes('namesOfObjects')

export interface Chain {
  file: string
  base: Workspace
  events: WorkspaceEvent[]
}

/** Runs of cases in a test file where each case starts from what the one before left. */
export function chains(): Chain[] {
  const byFile = new Map<string, { workspace: Workspace; event: WorkspaceEvent }[]>()
  for (const { file, line } of corpusCases()) {
    const list = byFile.get(file) ?? []
    list.push(JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent })
    byFile.set(file, list)
  }
  const found: Chain[] = []
  for (const [file, cases] of byFile) {
    let chain: Chain | undefined
    let left = ''
    for (const { workspace, event } of cases) {
      const text = JSON.stringify(workspace)
      if (!chain || text !== left) {
        if (chain && chain.events.length >= 3) found.push(chain)
        chain = { file, base: workspace, events: [] }
      }
      let after: Workspace
      try {
        after = applyEvent(workspace, event)
      } catch {
        // A case the reference refuses: it ends no chain, the log passes over it.
        chain.events.push(event)
        left = text
        continue
      }
      chain.events.push(event)
      left = JSON.stringify(after)
      if (chain.events.length >= 40) {
        found.push(chain)
        chain = undefined
      }
    }
    if (chain && chain.events.length >= 3) found.push(chain)
  }
  return found
}
