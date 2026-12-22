import type { AgentEditor } from '../lib/agentEditor'
import { flowStyle, interactionNotation } from '@drillgram/model'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import { frameLinesOf } from '../scene/frameLines'
import { drawnViewOf, keyOfScene, sceneOfView, viewPartsOf } from '../scene/scene'
import { arrangedView } from './arrange'
import { addBoxEvent, editBoxEvent } from './boxes'
import { bringDiagram, bringDrawio, bringExcalidraw, bringPlantUml, bringSysml, bringXmi, fitsInRoom } from './imports'
import type { Importing } from './imports'
import { copyPlacements, fitsAt } from './places'
import { agentStoreOf, openedOf, sceneInputOf, viewAfterTravel } from './session'
import type { Platform, Session } from './session'
import type { Opened } from './places'
import { inPlaceReaders } from './readers'

/** The engine's arrange of a platform: off the page's thread where it has one, else in place. */
export function arrangeOf(platform: Platform): (request: ArrangeRequest) => Promise<ArrangeResponse> {
  return (
    platform.arrange ??
    (async (request) => {
      const engine = platform.engine()
      if (!engine) throw new Error('The layout engine has not loaded.')
      return engine.arrange(request)
    })
  )
}

/** Why the open view cannot be arranged, in an agent's words; none when it can. */
export function arrangeProblem({ view }: Opened, engine: LayoutEngine | undefined): string | undefined {
  if (flowStyle(view) === 'sequence') return 'A flow drawn as a sequence lays itself out: set_flow_style collaboration to arrange its cards.'
  if (interactionNotation(view) === 'umlSequence') return 'A sequence diagram lays itself out: its lifelines stand in their order, its messages in theirs.'
  if (interactionNotation(view) === 'umlTiming') return 'A timing diagram lays itself out: its lifelines are bands in their order, along its time axis.'
  if (!engine || Object.keys(view.positions).length < 2) return 'Arrange needs a diagram with cards and an idle layout engine.'
  return undefined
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
  const store = agentStoreOf(session.store, () => opened().workspace)
  const importing: Importing = {
    opened,
    stored: () => store.workspace.value,
    apply: (event) => store.dispatchSaved(event),
    navigate: session.navigate,
    cardRoom: platform.cardRoom,
    ...(platform.cardFits && { cardFits: platform.cardFits }),
    labelSize: platform.labelSize,
    engine: platform.engine,
    arrange: arrangeOf(platform),
    readers: platform.readers ?? inPlaceReaders,
  }
  return {
    store,
    workspace: () => opened().workspace,
    view: () => opened().view,
    navigate: session.navigate,
    addBox: (kind, name, details, at) => addBoxEvent(opened(), placing(), kind, name, details, at),
    editBox: (id, name, details) => editBoxEvent(opened(), placing(), id, name, details),
    showAdded: (before) => Object.keys(opened().view.positions).find((key) => !before.has(key)),
    copies: (ids) => copyPlacements(opened(), platform.engine(), ids),
    arrange: async (signal, boxIds, shortPaths) => {
      if (boxIds && boxIds.length < 2) throw new Error('Choose at least two boxes to arrange a selection.')
      const now = opened()
      const problem = arrangeProblem(now, platform.engine())
      if (problem !== undefined) throw new Error(problem)
      const engine = platform.engine()!
      const { ws, viewId, input: given } = input()
      const parts = viewPartsOf(ws, viewId, given)
      const arranged = await arrangedView(
        {
          opened: now,
          lines: parts.lines,
          frameLines: frameLinesOf(ws, viewId, parts.cards, parts.lines),
          boundary: parts.frame,
          enclosure: parts.enclosure,
          labelSize: platform.labelSize,
          engine,
          arrange: arrangeOf(platform),
        },
        { selection: boxIds, shortPaths: shortPaths ?? platform.shortPaths?.() ?? false },
      )
      if ('noPlace' in arranged) throw new Error('Arrange found no free place for the cards.')
      // The answer is for the diagram as it was when asked.
      if (opened().workspace !== now.workspace || opened().view.id !== now.view.id) throw new Error('The diagram changed while it was arranged. Try again.')
      signal.throwIfAborted()
      const before = store.workspace.value
      const saved = store.dispatchSaved(arranged.event)
      if (store.workspace.value !== before && !(await saved)) throw new Error('Drillgram could not save the arrangement.')
    },
    fits: (id, size) => fitsAt(opened(), id, size),
    landing: () => {
      const { ws, viewId, input: given } = input()
      const parts = viewPartsOf(ws, viewId, given)
      const lines = { frameLines: frameLinesOf(ws, viewId, parts.cards, parts.lines), lines: parts.lines }
      return { opened: opened(), ...lines, boundary: parts.frame, enclosure: parts.enclosure, labelSize: platform.labelSize, engine: platform.engine() }
    },
    cardFits: (id, size) => {
      const object = opened().workspace.model.objects.find((o) => o.id === id)
      if (!object) return true
      const { name, kind, description, technology, external, shape, columns, uml } = object
      const text = { name, kind, description, technology, external, shape, columns, uml, icons: object.icons?.length ?? 0 }
      return (platform.cardFits ?? fitsInRoom(platform.cardRoom))(text, size)
    },
    importDiagram: (diagram, signal) => bringDiagram(importing, diagram, signal),
    importXmi: (text, signal) => bringXmi(importing, text, signal),
    importExcalidraw: (text, signal) => bringExcalidraw(importing, text, signal),
    importPlantUml: (text, signal) => bringPlantUml(importing, text, signal),
    importDrawio: (text, signal) => bringDrawio(importing, text, signal),
    importSysml: (text, signal) => bringSysml(importing, text, signal),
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
