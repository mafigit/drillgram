import { computed, ref } from 'vue'

// What another part of the app asks of the workspace menu (WorkspaceMenu.vue, in the top bar):
// Gather (J99) with no other workspace offers to make one there; Clear (J43) to keep a copy first;
// the File menu (J64) the workspace as a file, or a file as a workspace.
const newAsked = ref(0)
const exportAsked = ref(0)
const importAsked = ref(0)
/** "Learn" (Tutorial 2/11): the editor opens the catalogue of tutorials. */
const learnAsked = ref(0)
/** How many workspace menus are on the page: none for a guest, or without a workspace. */
const menus = ref(0)

export function useWorkspaceMenu() {
  return {
    /** Grows by one each time a new workspace is asked for. */
    newAsked,
    askNew: () => newAsked.value++,
    /** Grows by one each time the workspace is asked for as a file. */
    exportAsked,
    askExport: () => exportAsked.value++,
    /** Grows by one each time a workspace file is asked to be opened. */
    importAsked,
    askImport: () => importAsked.value++,
    /** Grows by one each time "Learn" is pressed: the editor opens the tutorials. */
    learnAsked,
    askLearn: () => learnAsked.value++,
    /** A workspace menu is there to answer. */
    present: computed(() => menus.value > 0),
    /** The menu says it is there (mounted) or gone (unmounted). */
    here: (on: boolean) => (menus.value += on ? 1 : -1),
  }
}
