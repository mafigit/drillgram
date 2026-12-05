// Not built yet: the tests say what it does.
export const MIN_RUN = 8

export interface Word {
  text: string
  line: number
}

export interface SharedRun {
  line: number
  length: number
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

export type ReferenceIndex = Set<string>

export function words(_text: string): Word[] {
  return []
}

export function referenceIndex(_text: string, _min = MIN_RUN): ReferenceIndex {
  return new Set()
}

export function sharedRuns(_reference: ReferenceIndex, _text: string, _min = MIN_RUN): SharedRun[] {
  return []
}

export function denylistPhrases(_file: string): string[] {
  return []
}

export function denylistHits(_phrases: readonly string[], _text: string): DenylistHit[] {
  return []
}

export function parseArgs(_argv: readonly string[]): Args {
  return { references: [], denylist: [], files: [] }
}
