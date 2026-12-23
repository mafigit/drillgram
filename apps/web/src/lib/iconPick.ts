import { customIcon, iconsImportProblem, splitIconName } from '@drillgram/model'
import type { CustomIconSet, IconSetDetails, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { LibraryPlace, LibrarySet } from './iconLibrary'

// Picking a custom icon (#104): an icon of a library comes into the workspace and onto the card
// as one change, one undo; one the workspace holds is only put on the card.

/**
 * The change that gives a card these icons; `from`: the set and picture of a custom icon the
 * workspace does not hold yet; `says`: the store's words of a change (`wouldSay`). A problem, in a sentence for an error card, when it cannot come.
 */
export function iconPick(ws: Workspace, object: string, icons: string[], says: (event: WorkspaceEvent) => string, from?: { details: IconSetDetails; svg: string }): WorkspaceEvent | { problem: string } {
  const set: WorkspaceEvent = { type: 'objectIconsSet', object, icons }
  const name = icons.find((icon) => icon.includes(':') && !customIcon(ws, icon))
  if (name === undefined) return set
  if (!from) return { problem: `The picture of ${name} is not here yet. Try again in a moment.` }
  const parts = splitIconName(name)!
  const brought = { [parts.name]: from.svg }
  const problem = iconsImportProblem(ws, from.details, brought)
  if (problem) return { problem }
  return { type: 'changesApplied', label: says(set), events: [{ type: 'iconsImported', set: from.details, icons: brought }, set] }
}

export type IconPlace = 'workspace' | LibraryPlace

/** A set as the picker shows it: one tab wherever it is, with the icons the workspace holds marked. */
export interface CatalogueSet extends IconSetDetails {
  names: string[]
  /** The names the workspace holds: those can be picked anywhere the workspace goes. */
  held: string[]
  places: IconPlace[]
}

/** The sets of the workspace and its libraries as tabs: one per prefix, the workspace's details first, by name. */
export function catalogueSets(workspace: readonly CustomIconSet[] | undefined, libraries: readonly { place: LibraryPlace; sets: readonly LibrarySet[] }[]): CatalogueSet[] {
  const byPrefix = new Map<string, CatalogueSet>()
  for (const { icons, ...details } of workspace ?? []) {
    const names = Object.keys(icons)
    byPrefix.set(details.prefix, { ...details, names, held: [...names].sort(), places: ['workspace'] })
  }
  for (const { place, sets } of libraries) {
    for (const { names, ...details } of sets) {
      const known = byPrefix.get(details.prefix)
      if (!known) byPrefix.set(details.prefix, { ...details, names: [...names], held: [], places: [place] })
      else byPrefix.set(details.prefix, { ...known, names: [...new Set([...known.names, ...names])], places: [...known.places, place] })
    }
  }
  return [...byPrefix.values()]
    .map((set) => ({ ...set, names: [...set.names].sort() }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.prefix.localeCompare(b.prefix))
}
