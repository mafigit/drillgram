import { ref } from 'vue'

// What another part of the app asks of the workspace menu (WorkspaceMenu.vue, in the top bar):
// Gather (J99) with no other workspace offers to make one there; Clear (J43) to keep a copy first.
const newAsked = ref(0)
const exportAsked = ref(0)

export function useWorkspaceMenu() {
  return {
    /** Grows by one each time a new workspace is asked for. */
    newAsked,
    askNew: () => newAsked.value++,
    /** Grows by one each time the workspace is asked for as a file. */
    exportAsked,
    askExport: () => exportAsked.value++,
  }
}
