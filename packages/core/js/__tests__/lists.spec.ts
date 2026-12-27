// The lists the core has copied from the model (shapes, colours, metaclasses, …) must stay the
// model's: a word the model learns later and the core does not (J75's `layer3Switch`, 2026-12-20)
// makes a change the core refuses, which neither the corpus nor the random logs may ever try.
// Each list is read from the Rust source as it is written there and compared with the model's,
// every copy of it.
import { readFileSync } from 'node:fs'
import * as model from '@drillgram/model'
import { expect, it } from 'vitest'

/** Where the core keeps each list, by the model's name for it, and the name in Rust when another. */
const COPIES: Record<string, string[]> = {
  BOX_SHAPES: ['boxes.rs'],
  ELEMENT_KINDS: ['boxes.rs'],
  LINE_COLOURS: ['boxes.rs'],
  LINE_STYLES: ['boxes.rs'],
  FILL_COLOURS: ['boxes.rs'],
  COLUMN_KEYS: ['boxes.rs'],
  VIEW_NOTATIONS: ['boxes.rs'],
  GROUP_STYLES: ['frames.rs'],
  UML_METACLASSES: ['uml_data.rs'],
  PSEUDOSTATE_KINDS: ['uml_data.rs'],
  MESSAGE_KINDS: ['interactions.rs', 'valid.rs', 'session/story.rs'],
  INTERACTION_OPERATORS: ['interactions.rs', 'valid.rs', 'session/story.rs'],
  TIMELINE_STYLES: ['timing.rs'],
  INTERACTION_NOTATIONS: ['interactions.rs'],
  CONNECTOR_KINDS: ['uml_data.rs', 'valid.rs'],
  SYSML_VIEW_METACLASSES: ['sysml_views.rs'],
}

/** The words of `const NAME: &[&str] = &[ … ];` in a file of `src/`. */
function rustList(file: string, name: string): string[] {
  const source = readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8')
  const found = new RegExp(`const ${name}: &\\[&str\\] =\\s+&\\[([^\\]]*)\\];`).exec(source)
  if (!found) throw new Error(`no list ${name} in src/${file}`)
  return [...found[1]!.matchAll(/"([^"]*)"/g)].map((word) => word[1]!)
}

it.each(Object.entries(COPIES))('keeps %s as the model has it', (name, files) => {
  const theirs = (model as unknown as Record<string, unknown>)[name]
  expect(Array.isArray(theirs), `the model exports ${name}`).toBe(true)
  for (const file of files) expect(rustList(file, name), `src/${file}`).toEqual([...(theirs as string[])])
})
