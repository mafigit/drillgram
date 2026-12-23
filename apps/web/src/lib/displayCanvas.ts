import { defineAsyncComponent } from 'vue'

/**
 * The canvas that paints a diagram from its picture (components/canvas/PaintedCanvas.vue, #105, #119) in
 * Vue Flow's place, in the viewer and the editor, in a build with VITE_DISPLAY_CANVAS alone: in none that
 * ships; the journeys play on both. In the editor cards are moved on it by the core in the canvas build,
 * so such a build has VITE_CORE_LOG and VITE_CORE_CANVAS too. The flag is asked right here, at the import: asked for by a name from
 * elsewhere, the bundler sees too late that nothing wants the file, and ships it.
 */
export const PaintedCanvas = import.meta.env.VITE_DISPLAY_CANVAS === '1' ? defineAsyncComponent(() => import('../components/canvas/PaintedCanvas.vue')) : undefined
/** The minimap that stands on it. */
export const CanvasMinimap = import.meta.env.VITE_DISPLAY_CANVAS === '1' ? defineAsyncComponent(() => import('../components/canvas/CanvasMinimap.vue')) : undefined
