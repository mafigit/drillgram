import { applyEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { ROOT_VIEW_ID, emptyWorkspace, openView } from '../workspace'
import type { Workspace } from '../workspace'

/** The boxes of one system of `largeWorkspace`, itself among them. */
export const SYSTEM_BOXES = 17

const DESCRIPTION = 'Takes what the step before it made, checks it and hands it on, and says so when it cannot.'
const LINE = { label: 'Hands on to', technology: 'HTTPS' }

/**
 * A workspace as large as asked: software systems on the Overview, each connected to the next, with
 * four containers of three components each and a view inside every box that has parts. One system is
 * made with events, as the editor makes it; the others are that one under ids of their own, so that
 * making a large one takes no longer than writing it down.
 */
export function largeWorkspace(systems: number): Workspace {
  const one = JSON.stringify(oneSystem())
  const parts = Array.from({ length: systems }, (_, s) => JSON.parse(one.replace(/(System|Service|Part)( ?)0/g, `$1$2${s}x`).replace(/"c(\d+)"/g, `"c${s}x$1"`)) as Workspace)
  const lines = parts.slice(1).map((_, i) => ({ id: `l${i}`, from: `System${i}x`, to: `System${i + 1}x`, ...LINE }))
  return {
    model: { objects: parts.flatMap((part) => part.model.objects), connections: [...lines, ...parts.flatMap((part) => part.model.connections)] },
    views: [
      { id: ROOT_VIEW_ID, positions: Object.fromEntries(parts.map((_, i) => [`System${i}x`, { x: (i % 12) * 320, y: Math.floor(i / 12) * 240 }])), connections: lines.map((line) => line.id) },
      ...parts.flatMap((part) => part.views.filter((view) => view.id !== ROOT_VIEW_ID)),
    ],
  }
}

function oneSystem(): Workspace {
  let ws = emptyWorkspace()
  const add = (view: string, kind: 'softwareSystem' | 'container' | 'component', name: string, column: number): string => {
    ws = applyEvent(ws, { type: 'objectAdded', view, kind, name, details: { description: DESCRIPTION, ...(kind !== 'softwareSystem' && { technology: 'TypeScript' }) }, at: { x: column * 320, y: 0 } })
    return ws.model.objects.at(-1)!.id
  }
  const inside = (box: string): string => {
    ws = openView(ws, `inside-${box}`)
    return `inside-${box}`
  }
  const row = (view: string, kind: 'container' | 'component', names: string[]): string[] =>
    names.map((name, column) => add(view, kind, name, column)).map((box, i, boxes) => {
      if (i > 0) ws = applyEvent(ws, { type: 'connected', view, from: boxes[i - 1]!, to: box, ...LINE })
      return box
    })
  const containers = row(inside(add(ROOT_VIEW_ID, 'softwareSystem', 'System 0', 0)), 'container', [0, 1, 2, 3].map((c) => `Service 0.${c}`))
  containers.forEach((container, c) => row(inside(container), 'component', [0, 1, 2].map((k) => `Part 0.${c}.${k}`)))
  return ws
}

/** What a person does to one box, card or line of the last system of a `largeWorkspace`, by what it is called. */
export function plainChanges(systems: number): Record<string, WorkspaceEvent> {
  const s = `${systems - 1}x`
  const [system, box, part, view] = [`System${s}`, `Service${s}3`, `Part${s}32`, `inside-Service${s}3`]
  return {
    'a box added': { type: 'objectAdded', view, kind: 'component', name: 'New' },
    'a box added to the Overview': { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'New' },
    'a card moved': { type: 'objectsMoved', view, moves: [{ object: part, to: { x: 640, y: 400 } }] },
    'a card made larger': { type: 'cardResized', view, object: `Part${s}30`, size: { width: 260, height: 140 } },
    'a card copied': { type: 'objectsCopied', view, copies: [{ object: part }] },
    'cards put in a frame': { type: 'cardsGrouped', view, objects: [part, `Part${s}31`], name: 'Group' },
    'a box renamed': { type: 'objectRenamed', object: part, name: 'Other' },
    'a box with a view of its own renamed': { type: 'objectRenamed', object: box, name: 'Other' },
    'a box edited': { type: 'objectEdited', object: part, name: 'Other', details: { description: 'Else' } },
    'a box tagged': { type: 'objectTagged', object: part, group: 'State', tag: 'New' },
    'a box moved into another': { type: 'objectMovedInto', object: part, into: `Service${s}2` },
    'a box placed on another view': { type: 'objectPlaced', view, object: 'Part0x00' },
    'a box deleted': { type: 'objectsRemoved', objects: [part] },
    'a box deleted with its parts': { type: 'objectsRemoved', objects: [system] },
    'a card deleted': { type: 'cardsRemoved', view, objects: [part] },
    'two boxes connected': { type: 'connected', view, from: `Part${s}30`, to: part, label: 'Asks' },
    'a line labelled': { type: 'connectionLabelled', connection: `c${s}11`, label: 'Says' },
    'a line deleted': { type: 'connectionsRemoved', connections: [`c${s}11`] },
    'a view added': { type: 'viewAdded', view, name: 'More', copy: true },
  }
}
