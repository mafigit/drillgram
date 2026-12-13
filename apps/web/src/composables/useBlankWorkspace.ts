import { ref } from 'vue'
import type { Router } from 'vue-router'
import { failureText } from '../lib/api'
import { showError } from './useErrors'
import { useWorkspaces } from './useWorkspaces'

// A blank workspace from Home (J161, J165): "Blank workspace" among the tiles and "New workspace"
// in the sidebar do the same. It asks for nothing: "Untitled", open in the editor at once, renamed
// when the user likes.

/** What Home is making: "blank", or an example's id. One at a time: the presses are busy meanwhile. */
export const making = ref<string>()

/** "Untitled", or "Untitled 2" and on when the user has one of that name. */
function untitled(): string {
  const taken = new Set(useWorkspaces().workspaces.value.map((known) => known.name))
  if (!taken.has('Untitled')) return 'Untitled'
  for (let n = 2; ; n++) if (!taken.has(`Untitled ${n}`)) return `Untitled ${n}`
}

export async function makeBlank(router: Router): Promise<void> {
  if (making.value !== undefined) return
  making.value = 'blank'
  try {
    const made = await useWorkspaces().create(untitled())
    await router.push(`/w/${made.id}`)
  } catch (failure) {
    showError(`A new workspace could not be made. ${failureText(failure)}`)
  } finally {
    making.value = undefined
  }
}
