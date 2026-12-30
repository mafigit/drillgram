import type { BoxShape } from '@drillgram/model'
import { SHAPE_LIBRARIES, iconLibraries } from '../components/canvas/kinds'
import type { FoundShape } from '../components/canvas/kinds'
import { newBox } from './shapeMenus'
import type { LibraryIcon, NewBox } from './shapeMenus'

// What the quick menu offers (J34): on the empty canvas the shapes picked last and "Add existing
// object", on a card what the bar over a selected card does, and Delete. The core says the same
// (`session_editor`, packages/core/src/session/quick_menu.rs), for the native apps.

/** A shape picked in "Add shape" or the quick menu, as the reader's browser or app keeps it. */
export interface Picked {
  library: string
  label: string
}

/** An entry of the quick menu. */
export interface QuickMenuEntry {
  key: string
  says: string
  /** The shape it adds, with its library and what `add_box` takes for it beside a name. */
  shape?: FoundShape & { add: NewBox }
  disabled?: boolean
  /** It takes something away: said in red. */
  destructive?: boolean
}

/**
 * The shapes picked, as the libraries have them now: one a library no longer has drops out. The
 * icons are asked for only when a shape of a cloud's library (J76) was picked: their list is large.
 */
export function pickedShapes(picked: readonly Picked[], icons: () => Iterable<LibraryIcon>): FoundShape[] {
  const ours = new Set(SHAPE_LIBRARIES.map((l) => l.name))
  const clouds = picked.some(({ library }) => !ours.has(library)) ? iconLibraries(icons()) : []
  return picked.flatMap(({ library, label }): FoundShape[] => {
    const shape = [...SHAPE_LIBRARIES, ...clouds].find((l) => l.name === library)?.shapes.find((s) => s.label === label)
    return shape ? [{ ...shape, library }] : []
  })
}

/** The shapes of the ring on the empty canvas: those picked last, the plain box before any. */
export const ringShapes = (picked: readonly FoundShape[]): readonly FoundShape[] =>
  picked.length > 0 ? picked : [{ ...SHAPE_LIBRARIES[0]!.shapes[0]!, library: SHAPE_LIBRARIES[0]!.name }]

/** The ring on the empty canvas; nothing while nothing can be changed. `existing`: the model has a box the view can take. */
export function canvasQuickMenu(shapes: readonly FoundShape[], { existing, locked }: { existing: boolean; locked: boolean }): QuickMenuEntry[] {
  if (locked) return []
  return [
    ...shapes.map((shape, i) => ({
      key: String(i),
      // In sentence case, as a menu says it (J154): "Add box", "Add software system"; a product's
      // icon keeps its name as it is written ("Add AWS Lambda").
      says: `Add ${shape.icon ? shape.label : shape.label.toLowerCase()}`,
      shape: { ...shape, add: newBox(shape) },
    })),
    { key: 'existing', says: 'Add existing object', disabled: !existing },
  ]
}

/** The ring on a card; nothing for a card that is not on the view. */
export function cardQuickMenu(card: { opens?: boolean; shape?: BoxShape } | undefined, locked: boolean): QuickMenuEntry[] {
  if (!card) return []
  return [
    ...(card.opens ? [{ key: 'open', says: 'Open' }] : []),
    ...(locked
      ? []
      : [
          { key: 'edit', says: 'Edit' },
          ...(card.shape === 'stickyNote' ? [] : [{ key: 'icons', says: 'Icons' }]),
          { key: 'connect', says: 'Connect to…' },
          { key: 'delete', says: 'Delete', destructive: true },
        ]),
  ]
}
