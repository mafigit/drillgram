import { api } from './api'
import { PIECE, inPieces } from './iconLibrary'
import type { IconLibrary, LibrarySet } from './iconLibrary'

// A space's library of icon sets (#104), on the server (apps/server/internal/api/icons.go): read
// by the space's members, changed by its owners and editors. A large set goes in pieces.

/** The library of a space, on the server. */
export function spaceLibrary(space: { id: string; name: string }): IconLibrary {
  const path = `/spaces/${space.id}/icons`
  return {
    place: 'space',
    where: `the library of the space ${space.name}`,
    async sets() {
      return (await api.get<{ sets: LibrarySet[] }>(path)).sets
    },
    async pictures(prefix, names) {
      if (names.length === 0) return {}
      const found: Record<string, string> = {}
      for (let at = 0; at < names.length; at += 100) {
        const asked = names.slice(at, at + 100).join(',')
        Object.assign(found, (await api.get<{ icons: Record<string, string> }>(`${path}/${prefix}?names=${encodeURIComponent(asked)}`)).icons)
      }
      return found
    },
    async add(details, icons) {
      // The details (and the space's room in a request) go with each piece; a set too large for one comes in several.
      const overhead = JSON.stringify(details).length + 32
      for (const piece of inPieces(icons, PIECE - overhead)) await api.put(`${path}/${details.prefix}`, { ...details, icons: piece })
    },
    async remove(prefix) {
      await api.delete(`${path}/${prefix}`)
    },
  }
}
