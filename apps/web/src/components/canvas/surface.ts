import { computed, inject, provide } from 'vue'
import type { InjectionKey, Ref } from 'vue'
import { storeToRefs, useVueFlow, useVueFlowStore } from '@xyflow/vue'
import type { View } from './fit'
import { CARD } from './geometry'
import type { Box } from './geometry'

// The canvas as what stands on it needs it (the zoom buttons, the camera marks): where the camera
// is, how large the canvas, which cards there are, and how to move the view. Vue Flow's, or that
// of the canvas that paints the display list (DisplayCanvas.vue), so that neither the controls nor
// their rules care which one is under them.

/** A card as the canvas has it. */
export interface Placed {
  id: string
  position: { x: number; y: number }
  width?: unknown
  height?: unknown
  /** As large as it came out on the page. */
  measured?: { width?: number; height?: number }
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
  /**
   * The canvas gives the zoom to its styles itself (`--zoom`), only where it is asked for: written on
   * the canvas at each step of a zoom, it has the browser style all that is in it anew.
   */
  ownZoom?: true
  zoomIn(): Promise<unknown>
  zoomOut(): Promise<unknown>
  /** Cards shown large (the tour's). */
  fitView(how: { nodes: { id: string }[]; padding: { top: number; bottom: number; left: number; right: number }; maxZoom: number }): Promise<unknown>
}

const KEY: InjectionKey<CanvasSurface> = Symbol('canvas surface')

/** Whether the canvas around is not Vue Flow's. */
export const ownSurface = () => inject(KEY, undefined)

/** Makes this component the canvas of what it holds. */
export const provideSurface = (surface: CanvasSurface) => provide(KEY, surface)

const CARDS: InjectionKey<Readonly<Ref<readonly Placed[]>>> = Symbol('cards of the canvas')

/**
 * Makes these the cards of Vue Flow's canvas for what stands on it: where they are to be. Vue Flow
 * itself is given them in pieces (inPieces.ts), and a camera that asked it would show where some were.
 */
export const provideCards = (cards: Readonly<Ref<readonly Placed[]>>) => provide(CARDS, cards)

/** The canvas this component stands on. */
export function useCanvasSurface(): CanvasSurface {
  const own = ownSurface()
  if (own) return own
  const { zoomIn, zoomOut, fitView, setViewport, setCenter, ...flow } = useVueFlow()
  const getNodes = inject(CARDS, flow.getNodes)
  const byId = computed(() => new Map(getNodes.value.map((card) => [card.id, card])))
  const getNode = (id: string) => byId.value.get(id)
  const { transform, dimensions, vueFlowRef, minZoom, maxZoom } = storeToRefs(useVueFlowStore())
  return { root: vueFlowRef, transform, dimensions, minZoom, maxZoom, getNodes, getNode, setViewport, setCenter, zoomIn: () => zoomIn(), zoomOut: () => zoomOut(), fitView }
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
