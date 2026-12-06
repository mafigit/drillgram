import { CARD, CARD_GAP, ENCLOSING_FRAME, FRAME, enclosingOf, frameBoxes, frameOfView, holdsCard, openView, validateWorkspace } from '@drillgram/model'
import type { Point, Size, View, Workspace } from '@drillgram/model'
import { labelledFrame } from '../c4/bikeShare'

// Whether a course's workspace is drawn well enough to show a learner (Tutorial 6/11): every view,
// as it is when it is opened, is one `validateWorkspace` takes, and no card stands on another, in
// a frame it is not in, across the frame of the opened box or across the boundary of the box
// around it (J96); no frame stands across another. The test of the catalogue's examples, for every
// view of a workspace (catalogue.spec.ts).

type Box = Point & Size

const overlap = (a: Box, b: Box, gap = 0) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap

/** The frames a card stands in, at any depth, by the ids of their groups. */
function framesOf(view: View, id: string): Set<string> {
  const groups = view.groups ?? []
  const found = new Set<string>()
  for (let at = groups.find((g) => g.members.includes(id)); at; at = groups.find((g) => g.id === at!.parent)) found.add(at.id)
  return found
}

/** Whether a frame stands inside another, at any depth. */
function within(view: View, inner: string, outer: string): boolean {
  const groups = view.groups ?? []
  for (let at = groups.find((g) => g.id === inner); at; at = groups.find((g) => g.id === at!.parent)) if (at.id === outer) return true
  return false
}

/** Every view of a workspace opened, as the editor shows it. */
export function openedViews(ws: Workspace): Workspace {
  return ws.views.reduce((made, view) => openView(made, view.id), ws)
}

/**
 * What is wrong with the drawing of a workspace, view by view, in words; nothing for a good one.
 * `byHand`: a workspace as a learner leaves it, cards where the editor put them and never tidied,
 * held to what the editor keeps by itself: no card on another nor in a frame of a group, and the
 * frame of the opened box (as the model has it, `frameOfView`) and the boundary around it each
 * `CARD_GAP` clear of every card that does not belong in them. The course's own places are held to
 * more: as far from the frame as the view puts its neighbours, the labels of the lines inside too.
 */
export function layoutProblems(workspace: Workspace, { byHand = false } = {}): string[] {
  const ws = openedViews(workspace)
  const problems: string[] = []
  try {
    validateWorkspace(ws)
  } catch (error) {
    problems.push(`not a valid workspace: ${(error as Error).message}`)
  }
  const names = new Map(ws.model.objects.map((o) => [o.id, o.name]))
  const name = (id: string) => names.get(id) ?? id
  for (const view of ws.views) {
    const where = `on ${view.name ?? view.id}`
    const ids = Object.keys(view.positions)
    const card = (id: string): Box => ({ ...view.positions[id]!, width: view.sizes?.[id]?.width ?? CARD.width, height: view.sizes?.[id]?.height ?? CARD.height })
    for (const [i, a] of ids.entries()) {
      for (const b of ids.slice(i + 1)) if (overlap(card(a), card(b), CARD_GAP - 1)) problems.push(`${name(a)} and ${name(b)} stand on each other ${where}`)
    }
    const frames = frameBoxes(view)
    for (const group of view.groups ?? []) {
      const frame = frames.get(group.id)
      if (!frame) continue
      for (const id of ids.filter((id) => !framesOf(view, id).has(group.id))) {
        if (overlap(frame, card(id))) problems.push(`${name(id)} stands in the frame ${group.name} ${where}`)
      }
      for (const other of view.groups ?? []) {
        if (other.id === group.id || within(view, other.id, group.id) || within(view, group.id, other.id)) continue
        const across = frames.get(other.id)
        if (across && group.id < other.id && overlap(frame, across)) problems.push(`the frames ${group.name} and ${other.name} stand across each other ${where}`)
      }
    }
    // Inside a box, what stands around it keeps as far from its frame as the view puts it (`FRAME.gap`).
    // The editor draws that frame around the labels of the lines between its cards too (`labelledFrame`).
    const enclosing = view.flow || view.scope === undefined ? undefined : byHand ? frameOfView(ws, view.id) : labelledFrame(ws, view.id)
    if (enclosing) {
      const gap = byHand ? CARD_GAP - 1 : FRAME.gap - 1
      const outside = ids.filter((id) => !holdsCard(ws, view.id, id) && view.attached?.[id] === undefined)
      for (const id of outside) {
        if (overlap(enclosing, card(id), gap)) problems.push(`${name(id)} stands on the frame of the opened box ${where}`)
      }
      // The boundary of the box around (J96): around that frame and the cards of its other parts.
      const around = enclosingOf(ws, view.id)
      if (around) {
        const boxes = [enclosing, ...around.members.map(card)]
        const x = Math.min(...boxes.map((box) => box.x)) - ENCLOSING_FRAME.side
        const y = Math.min(...boxes.map((box) => box.y)) - ENCLOSING_FRAME.top
        const boundary = { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) + ENCLOSING_FRAME.side - x, height: Math.max(...boxes.map((box) => box.y + box.height)) + ENCLOSING_FRAME.bottom - y }
        for (const id of outside.filter((id) => !around.members.includes(id))) {
          if (overlap(boundary, card(id), CARD_GAP - 1)) problems.push(`${name(id)} stands in the boundary of ${around.box.name} ${where}`)
        }
      }
    }
  }
  return problems
}
