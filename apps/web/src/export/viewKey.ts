import { ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES, isStickyNote, openView } from '@drillgram/model'
import type { Nav, TutorialKeyEntry, Workspace } from '@drillgram/model'
import { keyList } from './key'
import type { DiagramKey } from './key'

// The key of a view from the workspace alone (Tutorial 2/11): what the model says is on the view,
// without the canvas. The editor's key (DiagramEditor.vue `diagramKey`) also lists what only a
// drawn diagram knows: the steps and lifelines of a flow or a sequence, an interaction's messages,
// the frames around the opened box. A tutorial's checks get the editor's key in the app; this is
// the key they get where there is no editor, in the course-integrity test (`keyOf`).

/** The key of a view as the workspace says it: its kinds, external boxes, lines, shapes and colours. */
export function viewKey(ws: Workspace, viewId: string): DiagramKey {
  const opened = openView(ws, viewId)
  const view = opened.views.find((one) => one.id === viewId)
  if (!view) return { kinds: [], external: false, relationships: false }
  const objects = new Map(opened.model.objects.map((object) => [object.id, object]))
  const leftOff = new Set(view.leftOff ?? [])
  const cards = Object.keys(view.positions).flatMap((id) => {
    const object = objects.get(id)
    return object && !leftOff.has(id) ? [object] : []
  })
  const plain = cards.filter((card) => !isStickyNote(card))
  const ids = new Set(view.connections)
  const lines = opened.model.connections.filter((connection) => ids.has(connection.id))
  const drawn = (kind: (typeof ELEMENT_KINDS)[number]) =>
    plain.some((card) => card.kind === kind && !(kind === 'box' && (card.uml || card.sysml)) && !(kind === 'person' && card.uml?.metaclass === 'Actor'))
  const shapes = new Map(plain.flatMap((card) => (card.shape && !card.uml && !card.sysml ? [[`${card.kind}:${card.shape}`, { kind: card.kind, shape: card.shape }] as const] : [])))
  return {
    kinds: ELEMENT_KINDS.filter(drawn),
    external: cards.some((card) => card.external),
    relationships: lines.some((line) => !line.uml && !line.sysml),
    linked: cards.some((card) => card.sources !== undefined),
    lineStyles: LINE_STYLES.filter((style) => lines.some((line) => line.line === style)),
    lineColours: LINE_COLOURS.filter((colour) => lines.some((line) => line.colour === colour)),
    fills: FILL_COLOURS.filter((colour) => cards.some((card) => card.fill === colour)),
    icons: [...new Set(cards.flatMap((card) => card.icons ?? []))].map((name) => ({ name, title: name })),
    shapes: [...shapes.values()],
    notes: cards.some((card) => isStickyNote(card)),
  }
}

/** The key's entries of the open view, as a tutorial's checks read them (`TutorialKeyEntry`). */
export function tutorialKey(ws: Workspace, nav: Nav): TutorialKeyEntry[] {
  return keyList(viewKey(ws, nav.view)).map(({ id, words }) => ({ id, words }))
}
