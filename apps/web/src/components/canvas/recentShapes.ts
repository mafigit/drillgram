import { computed, ref } from 'vue'
import { useTechIcons } from '../../composables/useTechIcons'
import { keptPicks, pickedShapes } from '../../session/quickMenu'
import type { Picked } from '../../session/quickMenu'

// The shapes picked last, in "Add shape" or the quick menu: the quick menu offers them. Kept in
// the browser by library and name, so a shape a library no longer has drops out.
const KEY = 'drillgram.recentShapes'

function stored(): Picked[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((p): p is Picked => typeof p?.library === 'string' && typeof p?.label === 'string') : []
  } catch {
    return []
  }
}

const picked = ref(stored())

const icons = () => useTechIcons().value.values()

/** The shapes picked last, the latest first: at most six. */
export const recentShapes = computed(() => pickedShapes(picked.value, icons))

export function rememberShape(shape: Picked) {
  picked.value = keptPicks(picked.value, shape, icons)
  try {
    window.localStorage.setItem(KEY, JSON.stringify(picked.value))
  } catch {
    // Private windows may refuse: the shapes are then forgotten with the page.
  }
}
