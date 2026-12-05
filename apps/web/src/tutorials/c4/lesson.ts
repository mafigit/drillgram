import { applyEvent, solution } from '@drillgram/model'
import type { Connection, ModelObject, ObjectMatch, Plan, Solution, Workspace, WorkspaceEvent } from '@drillgram/model'
import { BOXES, clearOfFrames, matchOf } from './bikeShare'
import type { BoxKey } from './bikeShare'

// What the modules of the C4 course share: the text of their steps, taken from their Markdown,
// and a few ways of writing their checks and solutions (Tutorial 8/11).

/**
 * The text of each step of a module, from its Markdown: the body of each `##` section, by the
 * step id the section is headed with (docs/agents/tutorials.md). A step whose section is missing
 * throws, so a test finds it at once.
 */
export function stepTexts(markdown: string): (id: string) => string {
  const parts = markdown.split(/^## +(.*)$/m)
  const texts = new Map<string, string>()
  for (let i = 1; i < parts.length; i += 2) texts.set(parts[i]!.trim(), (parts[i + 1] ?? '').trim())
  return (id) => {
    const text = texts.get(id)
    if (text === undefined) throw new Error(`The Markdown has no section "## ${id}"`)
    return text
  }
}

/** A solution written on a plan: its changes, then the cards its new parts grew a frame over moved clear. */
export const part = (build: (plan: Plan) => void): Solution =>
  solution((plan) => {
    build(plan)
    clearOfFrames(plan)
  })

/** Solutions played one after the other, as one. */
export function inTurn(...solutions: readonly Solution[]): Solution {
  return (ws) => {
    const events: WorkspaceEvent[] = []
    let now = ws
    for (const solve of solutions) {
      const made = solve(now)
      now = made.reduce(applyEvent, now)
      events.push(...made)
    }
    return events
  }
}

/** How a box of the example is known, with other names that are right for it too. */
export function role(key: BoxKey, ...names: readonly string[]): ObjectMatch {
  return { ...matchOf(key), name: [BOXES[key].name, ...names] }
}

/** Whether a text says something. */
export const said = (text: string | undefined) => (text ?? '').trim() !== ''

/** The boxes standing right inside one. */
export const partsOf = (ws: Workspace, parent: string | undefined): ModelObject[] =>
  parent === undefined ? [] : ws.model.objects.filter((o) => o.parent === parent)

/** The lines between two boxes, either way round. */
export const linesBetween = (ws: Workspace, a: string, b: string): Connection[] =>
  ws.model.connections.filter((c) => (c.from === a && c.to === b) || (c.from === b && c.to === a))

/** A box's name, or a stand-in. */
export const nameOf = (ws: Workspace, id: string | undefined, fallback = 'the box') => ws.model.objects.find((o) => o.id === id)?.name ?? fallback

/** What a box lacks of its words: its technology, its description; nothing when it has both. */
export function wordsLacking(object: ModelObject): string | undefined {
  if (!said(object.technology)) return `${object.name} has no technology yet`
  if (!said(object.description)) return `${object.name} does not say what it does yet`
  return undefined
}
