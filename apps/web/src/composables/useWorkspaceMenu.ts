import { ref } from 'vue'

// What another part of the app asks of the workspace menu (WorkspaceMenu.vue, in the top bar):
// Gather (J99) with no other workspace offers to make one there.
const newAsked = ref(0)

export function useWorkspaceMenu() {
  return {
    /** Grows by one each time a new workspace is asked for. */
    newAsked,
    askNew: () => newAsked.value++,
  }
}
