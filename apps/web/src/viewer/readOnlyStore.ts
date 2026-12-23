import { computed, shallowRef } from 'vue'
import { startHistory } from '@drillgram/model'
import type { DiagramFile } from '@drillgram/model'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { openedOn } from '../lib/tried'

/** The diagrams of a file for the editor, which looks at them and never changes them (J80). */
export function readOnlyStore({ name, workspace }: DiagramFile): WorkspaceStore {
  const nothing = async () => false
  return {
    workspace: computed(() => workspace),
    history: shallowRef(startHistory(workspace)),
    words: () => [],
    tried: () => ({ changed: false }),
    wouldSay: () => '',
    opened: (...views) => openedOn(workspace, views),
    dispatch: () => {},
    dispatchSaved: nothing,
    comments: computed(() => []),
    comment: () => {},
    undo: () => {},
    redo: () => {},
    goTo: () => {},
    goToSaved: nothing,
    restore: () => {},
    canUndo: computed(() => false),
    canRedo: computed(() => false),
    clear: async () => {},
    bring: () => {},
    pull: async () => {},
    readOnly: true,
    name,
  }
}
