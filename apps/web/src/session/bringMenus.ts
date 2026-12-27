import { INTERACTION_DIAGRAM, ROOT_VIEW_ID, interactionNotation } from '@drillgram/model'
import type { View, Workspace } from '@drillgram/model'

// What brings boxes in from the examples (J90) and from other workspaces (J99) says and offers: the
// entries of "Import", when they are offered, the words of their dialogs, what the list of other
// workspaces shows, and what could not be read. The core says the same (`session_editor`,
// packages/core/src/session/bring_menus.rs), for the native apps.

/** An entry of "Import" in the File menu, in its group (J162). */
interface ImportEntry {
  label: string
  hint: string
  group: string
}
const GROUP = 'Examples and workspaces'
export const EXAMPLES_ENTRY: ImportEntry = { label: 'Examples', hint: 'C4, AWS, Google Cloud', group: GROUP }
export const GATHER_ENTRY: ImportEntry = { label: 'From other workspaces', hint: 'Their people and systems, here', group: GROUP }

export interface ExamplesMenu {
  entry: ImportEntry
  title: string
  /** What the catalogue is, and where the one added goes. */
  says: string
  /** The workspace is empty: an example fills it, its Overview first. Else it comes onto the open view. */
  here: boolean
  /** Why none can come onto the open view, for the card that is shown once one is picked. */
  refused?: string
}

/** What the catalogue of examples says under its title. */
export const examplesSay = (here: boolean): string =>
  `Whole sets of diagrams to build on. ${here ? 'The one you add fills this workspace; Undo takes it back.' : 'The one you add comes onto this diagram, beside what is there; Undo takes it back.'}`

/** Why no example can come onto a view, beside what is there; none where it can. */
function exampleRefused(view: View): string | undefined {
  const drawing = interactionNotation(view)
  if (!view.flow && view.context === undefined && drawing === undefined) return undefined
  const why = view.flow
    ? 'a flow shows its steps'
    : drawing !== undefined
      ? `a ${INTERACTION_DIAGRAM[drawing]} draws an interaction, its cards are its lifelines`
      : 'a System Context view fills itself'
  return `An example goes onto a diagram of boxes: ${why}. Open another view and add it there.`
}

/** What "Examples" says on the open view (J90). */
export function examplesMenu(ws: Workspace, viewId: string): ExamplesMenu {
  const here = ws.model.objects.length === 0
  const view = ws.views.find((one) => one.id === viewId)
  const refused = here || !view ? undefined : exampleRefused(view)
  return { entry: EXAMPLES_ENTRY, title: 'Examples', says: examplesSay(here), here, ...(refused !== undefined && { refused }) }
}

export interface GatherMenu {
  entry: ImportEntry
  title: string
  says: string
  /** The other workspaces to tick, in the order they are listed; `gathered`: a source already. */
  workspaces: { id: string; name: string; gathered: boolean }[]
  /** There is no other: what a landscape needs, and the button that makes a workspace. */
  none?: { says: string; make: string }
  /** What was gathered from, by the name it had then; `now`: the one it has, which it is read again under. */
  sources: { workspace: string; name: string; now: string }[]
  /** The list's title, the mark of a source in it, the title of the sources, the two buttons (`update` where there are sources), and what is said where the list could not be read. */
  words: { workspaces: string; gathered: string; sources: string; update: string; gather: string; unlisted: string }
}

/** "From other workspaces" is offered (J99): on the Overview, and not to a guest, whose workspaces are not the host's. */
export const gatherOffered = (viewId: string, guest: boolean): boolean => viewId === ROOT_VIEW_ID && !guest

/** What the dialog of "From other workspaces" shows: of the open workspace, its `sources`, and all those `known` to the user. */
export function gatherMenu(current: string, sources: readonly { workspace: string; name: string }[], known: readonly { id: string; name: string }[]): GatherMenu {
  const others = known.filter((one) => one.id !== current)
  return {
    entry: GATHER_ENTRY,
    title: 'Import from other workspaces',
    says: 'The people and software systems on the Overview of each workspace come here as linked boxes, with what connects them. Their names and descriptions stay theirs; Undo takes it back.',
    workspaces: others.map(({ id, name }) => ({ id, name, gathered: sources.some((source) => source.workspace === id) })),
    ...(others.length === 0 && {
      none: {
        says: 'There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its Overview; then gather them here.',
        make: 'New workspace',
      },
    }),
    sources: sources.map(({ workspace, name }) => ({ workspace, name, now: others.find((one) => one.id === workspace)?.name ?? name })),
    words: {
      workspaces: 'Workspaces',
      gathered: 'gathered',
      sources: 'Sources',
      update: 'Update from sources',
      gather: 'Gather',
      unlisted: 'The list of workspaces could not be read. Try again in a moment.',
    },
  }
}

/** What is said of the workspaces that gave nothing, a card each, by their names; and at the field where none gave anything (`read`: how many did). */
export function gatherSaid({ read, unread, later, broken }: { read: number; unread: readonly string[]; later?: readonly string[]; broken?: readonly string[] }): { cards: string[]; problem?: string } {
  const stays = 'What came from it stays as it was.'
  return {
    cards: [
      ...(unread.length > 0 ? [`${unread.join(', ')} could not be read: it is gone, or no longer shared with you. ${stays}`] : []),
      ...(later ? [`${later.join(', ')} ${later.length > 1 ? 'hold' : 'holds'} a change that this version of Drillgram cannot read. ${stays}`] : []),
      ...(broken ? [`${broken.join(', ')} could not be read: something in Drillgram broke over it. ${stays}`] : []),
    ],
    ...(read === 0 && { problem: 'No workspace could be read. Try again in a moment.' }),
  }
}
