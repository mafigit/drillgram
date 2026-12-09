import { shallowRef } from 'vue'
import { api } from '../lib/api'
import type { SpaceInfo } from '../lib/api'
import { onSignedOut } from './useSession'

// The spaces of the signed-in user (J132), with a server: one list for the whole app (the
// sidebar, a space's page, "Move to space…"). The app without a server has none.
const spaces = shallowRef<SpaceInfo[]>([])
/** Whether the list was read once: the sidebar says nothing of none before that. */
const read = shallowRef(false)
onSignedOut(() => {
  spaces.value = []
  read.value = false
})

const byName = (a: SpaceInfo, b: SpaceInfo) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id.localeCompare(b.id)

async function load(): Promise<SpaceInfo[]> {
  spaces.value = await api.get<SpaceInfo[]>('/spaces')
  read.value = true
  return spaces.value
}

async function create(name: string): Promise<SpaceInfo> {
  const made = await api.post<SpaceInfo>('/spaces', { name })
  spaces.value = [...spaces.value, made].sort(byName)
  return made
}

async function rename(id: string, name: string): Promise<SpaceInfo> {
  const renamed = await api.patch<SpaceInfo>(`/spaces/${id}`, { name })
  spaces.value = spaces.value.map((known) => (known.id === id ? renamed : known)).sort(byName)
  return renamed
}

async function remove(id: string): Promise<void> {
  await api.delete(`/spaces/${id}`)
  spaces.value = spaces.value.filter((known) => known.id !== id)
}

/** The spaces a workspace may be moved into: those the user may add to (an editor or owner of). */
const addable = () => spaces.value.filter((space) => space.role !== 'viewer')

export function useSpaces() {
  return { spaces, read, load, create, rename, remove, addable }
}
