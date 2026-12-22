// What a selection does to the rest of the view, and whom an action on one of its cards takes with
// it: pure, so that the core has the same rules (packages/core src/canvas/focus.rs, #119).

/** What is in focus: the cards and the lines that fade, the lines that flow. */
export interface Focus {
  cards: ReadonlySet<string>
  edges: ReadonlySet<string>
  flowing: ReadonlySet<string>
}

/** A line of the view and the cards at its ends. */
export interface FocusLine {
  id: string
  from: string
  to: string
}

/**
 * Focus: clicking a card keeps it, its connectors and the cards at their other ends clear, and
 * fades the rest; a card with no connector fades nothing. While a flow plays (J13, `played`) the
 * step that is on, its line and its two cards, are in focus instead. `attached`: the sticky notes
 * by what they are stuck on.
 */
export function focusOf({ cards, selected, lines, attached = {}, played }: { cards: readonly string[]; selected: readonly string[]; lines: readonly FocusLine[]; attached?: Readonly<Record<string, string>>; played?: FocusLine }): Focus {
  // Playing a flow (J13): the step that is on, its line and its two cards, in focus.
  if (played) {
    return {
      cards: new Set(cards.filter((id) => id !== played.from && id !== played.to)),
      edges: new Set(lines.filter((line) => line.id !== played.id).map((line) => line.id)),
      flowing: new Set([played.id]),
    }
  }
  const chosen = new Set(selected)
  const clear = new Set(chosen)
  const edges = new Set<string>()
  // The connectors of a selected card flow, from source to target: which way they run.
  const flowing = new Set<string>()
  if (chosen.size > 0) {
    // A sticky note and the card it is stuck on are clear together.
    for (const [note, on] of Object.entries(attached)) {
      if (chosen.has(note) || chosen.has(on)) clear.add(note).add(on)
    }
    for (const line of lines) {
      if (chosen.has(line.from) || chosen.has(line.to)) {
        clear.add(line.from).add(line.to)
        flowing.add(line.id)
      } else edges.add(line.id)
    }
  }
  // A selection connected to nothing has nothing to bring forward: nothing fades then.
  if (flowing.size === 0) return { cards: new Set<string>(), edges: new Set<string>(), flowing }
  return { cards: new Set(cards.filter((id) => !clear.has(id))), edges, flowing }
}

/** A card of the canvas, as far as an action on it asks. */
export interface ActedOn {
  id: string
  selected?: boolean
  /** It can be left off the view (J94). */
  leavable?: boolean
  /** Not false: it can be moved. */
  draggable?: boolean
}

/**
 * "Leave off this view" on one card of several selected (J94): all of the selection that can be
 * left off, as one change; else the card alone.
 */
export function leavingWith(cards: readonly ActedOn[], id: string): string[] {
  const chosen = cards.filter((card) => card.selected)
  if (chosen.length < 2 || !chosen.some((card) => card.id === id)) return [id]
  return chosen.filter((card) => card.leavable === true).map((card) => card.id)
}

/** Shift and an arrow key on a card (J174) move it and the cards selected with it, as a drag of it would: none where it stays put. */
export function movingWith(cards: readonly ActedOn[], id: string): string[] {
  const card = cards.find((one) => one.id === id)
  if (!card || card.draggable === false) return []
  return card.selected ? cards.filter((one) => one.selected && one.draggable !== false).map((one) => one.id) : [id]
}
