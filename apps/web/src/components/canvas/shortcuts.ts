/** Ctrl on most keyboards, the command key on a Mac. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

/**
 * What the keyboard and the mouse do on the canvas, for the legend. The keys themselves are
 * handled in DiagramEditor.vue, useCanvasKeys.ts (the arrow keys), CanvasMarks.vue (camera marks) and DisplayCanvas.vue (the selection):
 * keep them in step. `changes`: it changes the workspace (or comments), so the viewer (J80) has
 * no such key.
 */
export const SHORTCUTS: { what: string; keys: string[]; changes?: true }[] = [
  { what: 'Search', keys: [MOD, 'K'] },
  { what: 'Add shape', keys: ['N'], changes: true },
  { what: 'Go to the next card that way', keys: ['←↑→↓'] },
  { what: 'Move the card with the focus', keys: ['Shift', '←↑→↓'], changes: true },
  { what: 'Open the card with the focus', keys: ['Enter'] },
  { what: 'Up a level', keys: ['Alt', '↑'] },
  { what: 'Edit the line with the focus', keys: ['Enter'], changes: true },
  { what: 'Delete the line with the focus', keys: ['Delete'], changes: true },
  { what: 'Arrange', keys: ['Shift', 'A'], changes: true },
  { what: 'Set a camera mark', keys: ['Hold M', '1–9'] },
  { what: 'Jump to a camera mark', keys: ['M', '1–9'] },
  { what: 'Comment: click where it goes', keys: ['C'], changes: true },
  { what: 'Undo', keys: [MOD, 'Z'], changes: true },
  { what: 'Redo', keys: [MOD, 'Shift', 'Z'], changes: true },
  { what: 'Duplicate the selection', keys: [MOD, 'D'], changes: true },
  { what: 'Group the selection', keys: [MOD, 'G'], changes: true },
  { what: 'Delete the selection', keys: ['Delete'], changes: true },
  { what: 'Add to the selection', keys: [MOD, 'Click'] },
  { what: 'Select with a frame', keys: ['Shift', 'Drag'] },
  { what: 'Write a name, a text or a connector label', keys: ['Double-click'], changes: true },
  { what: 'Quick menu', keys: ['Right-click'], changes: true },
]
