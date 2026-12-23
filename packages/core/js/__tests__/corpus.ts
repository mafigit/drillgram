// The corpus of the differential check: every workspace and event the model's own tests handed
// the reducer, as `pnpm corpus:record` wrote them down (corpus/record.setup.ts), one JSON line
// each, `{ workspace, event }`.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { numberOf } from './byName'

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
 * which they would fill. They are compared in imports*.spec.ts, in session.importDiagram.spec.ts and,
 * every change on a box of such a name, in differential.spec.ts.
 */
export const namesAlone = (file: string): boolean => file.includes('namesOfObjects')

/** What a line of the scene corpus is a scene of, its view and workspace: what it is drawn by (byName.ts). */
export const sceneName = (line: string): string => line.slice(0, line.indexOf(SCENE))
/** The scene of such a line, read without the workspace before it and the display list after it, which are most of it. */
export const sceneIn = (line: string): Record<string, unknown> => {
  const from = line.indexOf(SCENE) + SCENE.length
  return JSON.parse(line.slice(from, line.indexOf(DISPLAY, from))) as Record<string, unknown>
}
/** Where the parts of a line meet: within a text the quotation marks would be escaped. */
const [SCENE, DISPLAY] = [',"scene":', ',"display":']

export interface Chain {
  file: string
  /** Its file, its workspace and its events: what it is picked and seeded by (byName.ts). */
  name: string
  base: Workspace
  events: WorkspaceEvent[]
}

/** A chain named by what is in it: wherever it stands, and whatever comes beside it, it is the same. */
export const chainOf = (file: string, base: Workspace, events: WorkspaceEvent[] = []): Chain => ({ file, name: `${file} ${numberOf(JSON.stringify([base, events]))}`, base, events })

/** Runs of cases in a test file where each case starts from what the one before left, of so many events at least and at most. */
export function chains(least = 3, most = 40): Chain[] {
  const byFile = new Map<string, { workspace: Workspace; event: WorkspaceEvent }[]>()
  for (const { file, line } of corpusCases()) {
    const list = byFile.get(file) ?? []
    list.push(JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent })
    byFile.set(file, list)
  }
  const found: Chain[] = []
  for (const [file, cases] of byFile) {
    let chain: { base: Workspace; events: WorkspaceEvent[] } | undefined
    let left = ''
    const ended = () => {
      if (chain && chain.events.length >= least) found.push(chainOf(file, chain.base, chain.events))
    }
    for (const { workspace, event } of cases) {
      const text = JSON.stringify(workspace)
      if (!chain || text !== left) {
        ended()
        chain = { base: workspace, events: [] }
      }
      chain.events.push(event)
      try {
        left = JSON.stringify(applyEvent(workspace, event))
      } catch {
        // A case the reference refuses: it ends no chain, the log passes over it.
        left = text
      }
      if (chain.events.length >= most) {
        ended()
        chain = undefined
      }
    }
    ended()
  }
  return found
}
