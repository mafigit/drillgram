import { defineAsyncComponent } from 'vue'

/**
 * The canvas that paints a diagram from its picture (components/canvas/DisplayCanvas.vue, #105) in
 * Vue Flow's place in the viewer, in a build with VITE_DISPLAY_CANVAS alone: in none that ships; the
 * journeys play on both. The flag is asked right here, at the import: asked for by a name from
 * elsewhere, the bundler sees too late that nothing wants the file, and ships it.
 */
export const DisplayCanvas = import.meta.env.VITE_DISPLAY_CANVAS === '1' ? defineAsyncComponent(() => import('../components/canvas/DisplayCanvas.vue')) : undefined
/** The minimap that stands on it. */
export const CanvasMinimap = import.meta.env.VITE_DISPLAY_CANVAS === '1' ? defineAsyncComponent(() => import('../components/canvas/CanvasMinimap.vue')) : undefined
