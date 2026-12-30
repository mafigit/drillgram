import type { BoxShape } from '@drillgram/model'
import { SHAPE_LIBRARIES, iconLibraries, shapeNamed } from '../components/canvas/kinds'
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

/** So many shapes the ring offers. */
const OFFERED = 6

/**
 * Looks a pick up in the libraries as they are now. The icons are asked for only when a shape of a
 * cloud's library (J76) was picked: their list is large. `sure`: the pick is there or gone for
 * good; a cloud's is neither while the icons are not there.
 */
function lookingUp(picked: readonly Picked[], icons: () => Iterable<LibraryIcon>) {
  const ours = new Set(SHAPE_LIBRARIES.map((l) => l.name))
  const clouds = picked.some(({ library }) => !ours.has(library)) ? iconLibraries(icons()) : []
  const libraries = [...SHAPE_LIBRARIES, ...clouds]
  const loaded = clouds.some(({ shapes }) => shapes.length > 0)
  return {
    find: ({ library, label }: Picked) => shapeNamed(libraries, library, label),
    sure: ({ library }: Picked) => ours.has(library) || loaded,
  }
}

/**
 * The first six shapes picked, as the libraries have them now, one found by a thing of its language
 * ("Rust trait") as that. One a library no longer has is passed over and takes no place.
 */
export function pickedShapes(picked: readonly Picked[], icons: () => Iterable<LibraryIcon>): FoundShape[] {
  const { find } = lookingUp(picked, icons)
  return picked.flatMap((one) => find(one) ?? []).slice(0, OFFERED)
}

/** What is kept once a shape is picked: it first, then the others, until six of them are offered; without those gone for good. */
export function keptPicks(picked: readonly Picked[], { library, label }: Picked, icons: () => Iterable<LibraryIcon>): Picked[] {
  const all = [{ library, label }, ...picked.filter((p) => p.library !== library || p.label !== label)]
  const { find, sure } = lookingUp(all, icons)
  let offered = 0
  return all.filter((one) => {
    if (offered === OFFERED) return false
    if (!find(one)) return !sure(one)
    offered += 1
    return true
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
      // icon keeps its name as it is written ("Add AWS Lambda"), and so does a language ("Add Rust").
      says: `Add ${shape.icon || shape.technology ? shape.label : shape.label.toLowerCase()}`,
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
