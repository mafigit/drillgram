import { CARD, CARD_GAP, FRAME, frameBoxes, frameOfView, holdsCard, openView, validateWorkspace } from '@drillgram/model'
import type { Point, Size, View, Workspace } from '@drillgram/model'

// Whether a course's workspace is drawn well enough to show a learner (Tutorial 6/11): every view,
// as it is when it is opened, is one `validateWorkspace` takes, and no card stands on another, in
// a frame it is not in, or across the frame of the opened box; no frame stands across another.
// The test of the catalogue's examples, for every view of a workspace (catalogue.spec.ts).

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

/**
 * The frame of the box a view is inside as the editor draws it: around its cards, as the model
 * has it (`frameOfView`), and around the label of each line between two of them. The editor's
 * layout engine puts a label beside its line, on a side it picks, so the label is taken as lying
 * on either side of the line's middle. Its width is the one the editor reckons without a canvas:
 * 7 pixels a letter, with the label's padding.
 */
export function labelledFrame(ws: Workspace, viewId: string): Box | undefined {
  const frame = frameOfView(ws, viewId)
  const view = ws.views.find((v) => v.id === viewId)
  if (!frame || !view) return frame
  const card = (id: string): Box => ({ ...view.positions[id]!, width: view.sizes?.[id]?.width ?? CARD.width, height: view.sizes?.[id]?.height ?? CARD.height })
  const held = (id: string) => Object.hasOwn(view.positions, id) && holdsCard(ws, viewId, id)
  const boxes = [frame]
  for (const line of ws.model.connections) {
    if (!held(line.from) || !held(line.to) || line.from === line.to) continue
    const words = [line.label, line.technology && `[${line.technology}]`].filter(Boolean).join(' ')
    if (words === '') continue
    const [a, b] = [card(line.from), card(line.to)]
    const middle = { x: (a.x + a.width / 2 + b.x + b.width / 2) / 2, y: (a.y + a.height / 2 + b.y + b.height / 2) / 2 }
    const size = { width: words.length * 7 + 12, height: 22 }
    boxes.push({ x: middle.x - size.width - 4 - FRAME.side, y: middle.y - size.height - 4 - FRAME.top, width: 2 * (size.width + 4 + FRAME.side), height: 2 * (size.height + 4) + FRAME.top + FRAME.bottom })
  }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
}

/** Every view of a workspace opened, as the editor shows it. */
export function openedViews(ws: Workspace): Workspace {
  return ws.views.reduce((made, view) => openView(made, view.id), ws)
}

/** What is wrong with the drawing of a workspace, view by view, in words; nothing for a good one. */
export function layoutProblems(workspace: Workspace): string[] {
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
    const enclosing = view.flow || view.scope === undefined ? undefined : labelledFrame(ws, view.id)
    if (enclosing) {
      for (const id of ids.filter((id) => !holdsCard(ws, view.id, id))) {
        if (overlap(enclosing, card(id), FRAME.gap - 1)) problems.push(`${name(id)} stands on the frame of the opened box ${where}`)
      }
    }
  }
  return problems
}
