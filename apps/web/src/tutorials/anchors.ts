// No imports: the journeys read this registry as it is (J118).

/** A control of the editor that "Show me" can point at. */
export interface ShowMeAnchor {
  /** What it is called, in words. */
  label: string
  /** Where it is on the page: CSS selectors, the light goes around every one of them that is shown. */
  target: readonly string[]
}

/**
 * The controls a lesson's "Show me" can point at, by name: the one registry. A course names a
 * control only from it, on a step (`showMe`) or as a link in its text (`[Add shape](#show:add-shape)`);
 * the text lint checks both (docs/agents/tutorials.md), the lesson panel finds each control by it
 * and J118 finds every one of them on the page of a course. Add entries at the end.
 */
export const SHOW_ME: Readonly<Record<string, ShowMeAnchor>> = {
  'add-shape': { label: 'Add shape', target: ['button[title^="Add a shape"]'] },
  undo: { label: 'Undo', target: ['button[aria-label="Undo"]'] },
  history: { label: 'History', target: ['button[aria-label="History"]'] },
  hints: { label: 'Hints', target: ['button[aria-label$=" hints"]', 'button[aria-label="1 hint"]', 'button[aria-label="Hints off"]'] },
  views: { label: 'The view tabs', target: ['[data-tour="views"]'] },
  breadcrumb: { label: 'The breadcrumb', target: ['nav[aria-label="Breadcrumb"]'] },
  workspace: { label: 'The workspace menu', target: ['button[aria-label^="Workspace: "]'] },
  key: { label: 'The key', target: ['[aria-label="Key"]'] },
  'model-views': { label: 'Model views', target: ['button[aria-label="Model views"]'] },
  fit: { label: 'Fit to screen', target: ['button[aria-label="Fit to screen"]'] },
  notation: { label: 'Notation', target: ['button[aria-label^="Notation"]'] },
  'new-flow': { label: 'New flow', target: ['button[aria-label="New flow"]'] },
  'add-existing': { label: 'Add existing object', target: ['button[aria-label="Add existing object"]'] },
  theme: { label: 'The menu "More"', target: ['button[aria-label="More"]'] },
  // Of the selected card: its magnifier, and zoomed out the bar over it. Shown only with a card that opens selected (J118).
  open: { label: 'Open', target: [':is(.vue-flow__node, .canvas-card).selected button[aria-label^="Open "]', '[role="toolbar"][aria-label="Selected card"] button[aria-label="Open"]'] },
}

/** The names "Show me" may use. */
export const SHOW_ME_ANCHORS: readonly string[] = Object.keys(SHOW_ME)
