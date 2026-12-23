import { computed, shallowRef } from 'vue'
import { applyComment, changeWords, describeEvent, emptyWorkspace, goTo, record, restore, startHistory, undoFloor } from '@drillgram/model'
import type { History, Workspace } from '@drillgram/model'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { openedOn, triedOn } from '../lib/tried'

/**
 * A workspace kept in memory with its change log, no server and no browser storage (#114): a
 * session with no editor, its tests, later a preview in the native apps. Every change is applied
 * and logged at once; saving always succeeds.
 */
export function memoryStore(start: Workspace | History, now: () => string = () => new Date().toISOString()): WorkspaceStore {
  const history = shallowRef<History>('log' in start ? start : startHistory(start))
  const saved = async () => true
  const store: WorkspaceStore = {
    workspace: computed(() => history.value.states[history.value.cursor]!),
    history,
    words: (from, to) => changeWords(history.value, from, to),
    tried: (event, view) => triedOn(store.workspace.value, event, view),
    wouldSay: (event) => describeEvent(store.workspace.value, event),
    opened: (...views) => openedOn(store.workspace.value, views),
    dispatch: (event, by) => {
      history.value = record(history.value, event, now(), by)
    },
    dispatchSaved: (event, by) => {
      store.dispatch(event, by)
      return saved()
    },
    comments: computed(() => history.value.comments),
    comment: (event) => {
      history.value = { ...history.value, comments: applyComment(history.value.comments, event, now()) }
    },
    undo: () => {
      if (history.value.cursor > undoFloor(history.value)) history.value = goTo(history.value, history.value.cursor - 1)
    },
    redo: () => {
      history.value = goTo(history.value, history.value.cursor + 1)
    },
    goTo: (position) => {
      history.value = goTo(history.value, position)
    },
    goToSaved: (position) => {
      store.goTo(position)
      return saved()
    },
    restore: () => {
      history.value = restore(history.value, history.value.cursor)
    },
    canUndo: computed(() => history.value.cursor > undoFloor(history.value)),
    canRedo: computed(() => history.value.cursor < history.value.log.length),
    clear: async () => {
      history.value = startHistory(emptyWorkspace())
    },
    bring: (from) => {
      history.value = goTo(from.log.reduce((made, { event, at, by, who }) => record(made, event, at, by, who), startHistory(from.base)), from.cursor)
    },
    pull: async () => {},
    unwritten: () => [],
  }
  return store
}
