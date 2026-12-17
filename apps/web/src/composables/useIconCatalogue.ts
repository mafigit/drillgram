import { computed, ref, shallowRef, triggerRef } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { customIcon, splitIconName } from '@drillgram/model'
import type { IconSetDetails, Workspace } from '@drillgram/model'
import { api, browserOnly } from '../lib/api'
import type { SpaceRef } from '../lib/api'
import { browserLibrary } from '../lib/iconLibrary'
import type { IconLibrary, LibraryPlace, LibrarySet } from '../lib/iconLibrary'
import { catalogueSets } from '../lib/iconPick'
import type { CatalogueSet } from '../lib/iconPick'
import { spaceLibrary } from '../lib/spaceIconLibrary'
import { svgUrl } from './useIconPictures'

// The custom icon sets the icon picker offers (#104): the workspace's own icons, this browser's
// library and, for a workspace in a space, the space's, one tab per set wherever it is. The
// pictures of a library are fetched by name as the picker shows them; picking one copies it into
// the workspace (iconPick.ts).

export interface IconCatalogue {
  sets: ComputedRef<CatalogueSet[]>
  /** The libraries are being read. */
  loading: Ref<boolean>
  /** Reads the libraries again: when the picker opens, after an import or a removal. */
  refresh(): Promise<void>
  /** The picture of a custom icon: the workspace's, or a library's once fetched. */
  svg(name: string): string | undefined
  url(name: string): string | undefined
  /** Fetches the pictures of these custom icons from their libraries, those the workspace does not hold. */
  want(names: readonly string[]): void
  /** The picture of one custom icon, fetched from its library when the workspace does not hold it (an agent's pick, J7). */
  picture(name: string): Promise<string | undefined>
  /** The details of a set by prefix. */
  details(prefix: string): IconSetDetails | undefined
  /** Where an import goes: the space's library for its owners and editors, else this browser's. */
  target: ComputedRef<IconLibrary>
  /** The set the library an import goes to holds under this prefix, as last read. */
  heldInTarget(prefix: string): IconSetDetails | undefined
  /** Whether the signed-in user may change the space's library. */
  mayEditSpace: ComputedRef<boolean>
  importSet(details: IconSetDetails, icons: Record<string, string>): Promise<void>
  removeFrom(place: LibraryPlace, prefix: string): Promise<void>
}

export function useIconCatalogue(workspace: ComputedRef<Workspace>, space: SpaceRef | null | undefined): IconCatalogue {
  const browser = browserLibrary()
  const inSpace = space && !browserOnly ? spaceLibrary(space) : undefined
  const lists = shallowRef<{ place: LibraryPlace; sets: LibrarySet[] }[]>([])
  const spaceRole = ref<string>()
  const loading = ref(false)
  // Pictures fetched from a library, by the icon's whole name.
  const fetched = shallowRef(new Map<string, string>())
  const asked = new Set<string>()

  async function refresh(): Promise<void> {
    loading.value = true
    try {
      const own = browser
        .sets()
        .then((sets) => ({ place: 'browser' as const, sets }))
        .catch(() => ({ place: 'browser' as const, sets: [] }))
      // Only a member of the space sees its library: the list of one's spaces says so, without a refusal.
      const ofSpace = inSpace
        ? api
            .get<{ id: string; role: string }[]>('/spaces')
            .then(async (mine) => {
              spaceRole.value = mine.find((one) => one.id === space!.id)?.role
              return { place: 'space' as const, sets: spaceRole.value ? await inSpace.sets() : [] }
            })
            .catch(() => ({ place: 'space' as const, sets: [] }))
        : undefined
      lists.value = await Promise.all([own, ...(ofSpace ? [ofSpace] : [])])
    } finally {
      loading.value = false
    }
  }

  const sets = computed(() => catalogueSets(workspace.value.iconSets, lists.value))
  const mayEditSpace = computed(() => spaceRole.value === 'owner' || spaceRole.value === 'editor')
  const target = computed(() => (inSpace && mayEditSpace.value ? inSpace : browser))

  const svg = (name: string) => customIcon(workspace.value, name)?.svg ?? fetched.value.get(name)

  function want(names: readonly string[]): void {
    const byPrefix = new Map<string, string[]>()
    for (const name of names) {
      const parts = splitIconName(name)
      if (!parts || asked.has(name) || customIcon(workspace.value, name)) continue
      asked.add(name)
      byPrefix.set(parts.prefix, [...(byPrefix.get(parts.prefix) ?? []), parts.name])
    }
    for (const [prefix, wanted] of byPrefix) {
      const set = sets.value.find((one) => one.prefix === prefix)
      const library = set?.places.includes('space') && inSpace ? inSpace : browser
      library
        .pictures(prefix, wanted)
        .then((pictures) => {
          for (const [name, picture] of Object.entries(pictures)) fetched.value.set(`${prefix}:${name}`, picture)
          triggerRef(fetched)
        })
        .catch(() => {
          // Asked again the next time the picker shows them.
          for (const name of wanted) asked.delete(`${prefix}:${name}`)
        })
    }
  }

  async function picture(name: string): Promise<string | undefined> {
    const known = svg(name)
    const parts = splitIconName(name)
    if (known !== undefined || !parts) return known
    const set = sets.value.find((one) => one.prefix === parts.prefix)
    if (!set?.names.includes(parts.name)) return undefined
    const library = set.places.includes('space') && inSpace ? inSpace : browser
    const found = (await library.pictures(parts.prefix, [parts.name]))[parts.name]
    if (found !== undefined) {
      fetched.value.set(name, found)
      triggerRef(fetched)
    }
    return found
  }

  function details(prefix: string): IconSetDetails | undefined {
    const set = sets.value.find((one) => one.prefix === prefix)
    return set && { prefix: set.prefix, name: set.name, licence: set.licence, ...(set.author && { author: set.author }) }
  }

  return {
    sets,
    loading,
    refresh,
    svg,
    url: (name) => {
      const picture = svg(name)
      return picture && svgUrl(picture)
    },
    want,
    picture,
    details,
    target,
    mayEditSpace,
    heldInTarget: (prefix) => lists.value.find((list) => list.place === target.value.place)?.sets.find((set) => set.prefix === prefix),
    async importSet(details, icons) {
      await target.value.add(details, icons)
      await refresh()
    },
    async removeFrom(place, prefix) {
      await (place === 'space' && inSpace ? inSpace : browser).remove(prefix)
      for (const name of [...fetched.value.keys()]) if (name.startsWith(`${prefix}:`)) fetched.value.delete(name)
      for (const name of [...asked]) if (name.startsWith(`${prefix}:`)) asked.delete(name)
      triggerRef(fetched)
      await refresh()
    },
  }
}
