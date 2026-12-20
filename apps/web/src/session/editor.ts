import type { AgentEditor } from '../lib/agentEditor'
import { drawnViewOf, keyOfScene, sceneOfView } from '../scene/scene'
import { addBoxEvent, editBoxEvent } from './boxes'
import { copyPlacements, fitsAt } from './places'
import { agentStoreOf, openedOf, sceneInputOf, viewAfterTravel } from './session'
import type { Platform, Session } from './session'

/** What a session with no editor cannot do yet: it comes with #114's next steps. */
const notYet = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} needs the editor open in a browser tab for now.`)
}

/**
 * An agent's editor with no tab (#114): `runAgentTool` (lib/agentEditor.ts) on a session, every
 * command a plain function of it and of the platform. The editor's own (`agentEditorOf` in
 * DiagramEditor.vue) is this with what a screen adds: a new card placed in sight, the canvas's
 * routes, the history's glide.
 */
export function sessionEditor(session: Session, platform: Platform): AgentEditor {
  const opened = () => openedOf(session)
  const placing = () => ({ cardRoom: platform.cardRoom, engine: platform.engine() })
  const input = () => {
    const now = opened()
    return { ws: now.workspace, viewId: now.view.id, input: sceneInputOf(session, platform, now) }
  }
  return {
    store: agentStoreOf(session.store, () => opened().workspace),
    workspace: () => opened().workspace,
    view: () => opened().view,
    navigate: session.navigate,
    addBox: (kind, name, details, at) => addBoxEvent(opened(), placing(), kind, name, details, at),
    editBox: (id, name, details) => editBoxEvent(opened(), placing(), id, name, details),
    showAdded: (before) => Object.keys(opened().view.positions).find((key) => !before.has(key)),
    copies: (ids) => copyPlacements(opened(), platform.engine(), ids),
    arrange: notYet('Arrange'),
    fits: (id, size) => fitsAt(opened(), id, size),
    importDiagram: notYet('Importing'),
    importXmi: notYet('Importing XMI'),
    importExcalidraw: notYet('Importing Excalidraw'),
    importPlantUml: notYet('Importing PlantUML'),
    importDrawio: notYet('Importing draw.io'),
    importSysml: notYet('Importing SysML'),
    exportScene: () => {
      const { ws, viewId, input: given } = input()
      return sceneOfView(ws, viewId, given)
    },
    file: () => ({ name: session.store.name ?? 'Workspace', view: opened().view.id, workspace: opened().workspace }),
    drawnView: () => {
      const { ws, viewId, input: given } = input()
      return drawnViewOf(ws, viewId, given)
    },
    diagramKey: () => {
      const { ws, viewId, input: given } = input()
      return keyOfScene(ws, viewId, given)
    },
    travel: async (position) => {
      const { store } = session
      const from = store.history.value.cursor
      const saved = await store.goToSaved(position)
      const target = viewAfterTravel(store.history.value, from, opened().view.id)
      if (target !== undefined) await session.navigate(target)
      return saved
    },
    otherWorkspaces: platform.otherWorkspaces ?? (async () => []),
    readLandscapes: platform.readLandscapes ?? (async (chosen) => ({ sources: [], unread: chosen.map((one) => one.name) })),
    ...(platform.icons && { icons: platform.icons }),
  }
}
