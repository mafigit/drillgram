// Cases written by hand for what neither the corpus nor the random logs reach. Each is played
// like a case of the corpus: the reference (`applyEvent`) says what is right, the core must agree.
import type { Workspace, WorkspaceEvent } from '@drillgram/model'

export interface Crafted {
  why: string
  workspace: Workspace
  event: WorkspaceEvent
}

const box = (id: string, extra: object = {}) => ({
  id,
  kind: 'box' as const,
  name: id,
  ...extra,
})

export const CRAFTED: Crafted[] = [
  {
    why: 'a note taken off the middle of its card is as far from free room above as below: the upper place wins',
    workspace: {
      model: {
        objects: [box('Card'), box('Note', { shape: 'stickyNote' })],
        connections: [],
      },
      views: [
        {
          id: 'landscape',
          positions: { Card: { x: 200, y: 200 }, Note: { x: 230, y: 180 } },
          connections: [],
          sizes: { Note: { width: 160, height: 160 } },
          attached: { Note: 'Card' },
        },
      ],
    } as Workspace,
    event: { type: 'noteDetached', view: 'landscape', note: 'Note' },
  },
]
