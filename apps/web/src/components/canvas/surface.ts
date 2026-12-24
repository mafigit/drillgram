import { computed, inject, provide } from 'vue'
import type { InjectionKey, Ref } from 'vue'
import type { View } from './fit'
import { CARD } from './geometry'
import type { Box } from './geometry'

// The canvas as what stands on it needs it (the zoom buttons, the camera marks): where the camera
// is, how large the canvas, which cards there are, and how to move the view (DisplayCanvas.vue).

/** A card as the canvas has it. */
export interface Placed {
  id: string
  position: { x: number; y: number }
  width?: unknown
  height?: unknown
  hidden?: boolean
  selected?: boolean
  data?: unknown
}

export interface CanvasSurface {
  /** The element the canvas is, whose edges are the canvas's. */
  root: Readonly<Ref<HTMLElement | null | undefined>>
  /** The camera's place and zoom. */
  transform: Readonly<Ref<readonly [number, number, number]>>
  dimensions: Readonly<Ref<{ width: number; height: number }>>
  minZoom: Readonly<Ref<number>>
  maxZoom: Readonly<Ref<number>>
  getNodes: Readonly<Ref<readonly Placed[]>>
  getNode(id: string): Placed | undefined
  setViewport(view: View): Promise<unknown>
  /** A point of the diagram in the middle, gliding there for so many ms. */
  setCenter(x: number, y: number, how: { zoom: number; duration: number }): Promise<unknown>
  zoomIn(): Promise<unknown>
  zoomOut(): Promise<unknown>
  /** Cards shown large (the tour's). */
  fitView(how: { nodes: { id: string }[]; padding: { top: number; bottom: number; left: number; right: number }; maxZoom: number }): Promise<unknown>
}

const KEY: InjectionKey<CanvasSurface> = Symbol('canvas surface')

/** Makes this component the canvas of what it holds. */
export const provideSurface = (surface: CanvasSurface) => provide(KEY, surface)

/** The canvas this component stands on. */
export function useCanvasSurface(): CanvasSurface {
  const surface = inject(KEY, undefined)
  if (!surface) throw new Error('What stands on a canvas asked for it where there is none.')
  return surface
}

/** A point of the window as one of the diagram. */
export function pointAt({ root, transform }: CanvasSurface, { x, y }: { x: number; y: number }) {
  const { left = 0, top = 0 } = root.value?.getBoundingClientRect() ?? {}
  const [ox, oy, zoom] = transform.value
  return { x: (x - left - ox) / zoom, y: (y - top - oy) / zoom }
}

/** The camera of a canvas as a view. */
export const viewOf = ({ transform }: CanvasSurface) => computed((): View => ({ x: transform.value[0], y: transform.value[1], zoom: transform.value[2] }))

/** The rectangle of a card, in px of the diagram. */
export const rectOf = ({ position, width, height }: Placed): Box => ({ ...position, width: typeof width === 'number' ? width : CARD.width, height: typeof height === 'number' ? height : CARD.height })
