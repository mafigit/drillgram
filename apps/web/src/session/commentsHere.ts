import { ownOf, threadPlace } from '@drillgram/model'
import type { CommentThread, Point, View, Workspace } from '@drillgram/model'

// The comments of the open diagram (J17), as the canvas and "Comments" show them. The core says
// the same (`session_editor`'s `comments` and `comment`, packages/core/src/session/editor.rs).

/** The threads of a view: the open ones, each where its pin is now, and the resolved. */
export function commentsHere(threads: readonly CommentThread[], ws: Workspace, viewId: string): { pins: (CommentThread & { place: Point })[]; resolved: CommentThread[] } {
  const here = threads.filter((thread) => thread.view === viewId)
  return {
    pins: here.filter((thread) => !thread.resolved).map((thread) => ({ ...thread, place: threadPlace(thread, ws) })),
    resolved: here.filter((thread) => thread.resolved),
  }
}

/** The card a comment placed there stands on, and where on it: so that its pin goes where the card does. None for a card not on the view. */
export function cardUnder(view: View, at: Point, card: string | undefined): { object: string; offset: Point } | undefined {
  const position = card === undefined ? undefined : ownOf(view.positions, card)
  return card !== undefined && position ? { object: card, offset: { x: at.x - position.x, y: at.y - position.y } } : undefined
}
