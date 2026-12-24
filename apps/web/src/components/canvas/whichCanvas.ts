import type { Component } from 'vue'
import CanvasMinimap from './CanvasMinimap.vue'
import PaintedCanvas from './PaintedCanvas.vue'

// The canvas the editor stands on, in the app and in the viewer: the one that paints its diagram from a
// picture (#105, #119).

/** The canvas paints a picture: it is given what that is made of, and tells what is pressed on it. */
export const painted: boolean = true
export const Canvas: Component = PaintedCanvas
/** The minimap that stands on it. */
export const Minimap: Component = CanvasMinimap
/** What Vue Flow's canvas has drawn over it by the editor: here it is in the picture. */
export const layers: { Interaction: Component; Timing: Component } | undefined = undefined
