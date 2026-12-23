import type { Box, Piece } from '../../scene/picture'
import type { Otherwise } from './painter'
import { hintPlaceOf, titleOf, wordsOf } from './pieceWords'

// What stands over the painting (CanvasThings.vue) while cards are held: the elements of the cards, the
// lines and the frames go with what is painted for them, by hand and not by a render, which would look
// at every card there is with every step of the hand. Let go, each is as it was.

export class HeldThings {
  private readonly root: ParentNode
  /** What was changed on which element, and what it was. */
  private readonly was = new Map<HTMLElement | SVGElement, Map<string, string | null>>()
  private readonly found = new Map<string, HTMLElement | SVGElement | null>()

  constructor(root: ParentNode) {
    this.root = root
  }

  /** What is otherwise now; nothing: all is as it was. */
  hold(now: Otherwise | undefined): void {
    const before = new Map([...this.was].map(([element, names]) => [element, new Set(names.keys())]))
    const put = (element: HTMLElement | SVGElement | null | undefined, values: Record<string, string>) => {
      if (!element) return
      const was = this.was.get(element) ?? new Map<string, string | null>()
      this.was.set(element, was)
      for (const [name, value] of Object.entries(values)) {
        if (!was.has(name)) was.set(name, read(element, name))
        write(element, name, value)
        before.get(element)?.delete(name)
      }
    }
    for (const { id, by } of now?.moved ?? []) {
      const element = this.of(id)
      put(element, { transform: element instanceof HTMLElement ? `translate(${by.x}px, ${by.y}px)` : `translate(${by.x} ${by.y})` })
    }
    for (const { id } of now?.gone ?? []) put(this.of(id), { display: 'none' })
    for (const piece of now?.pieces ?? []) this.reshape(piece, put)
    for (const [element, names] of before) {
      const was = this.was.get(element)!
      for (const name of names) {
        write(element, name, was.get(name)!)
        was.delete(name)
      }
      if (was.size === 0) this.was.delete(element)
    }
    if (!now) this.found.clear()
  }

  /** The element of a piece. */
  private of(id: string) {
    if (!this.found.has(id)) this.found.set(id, this.root.querySelector<HTMLElement | SVGElement>(`[data-for="${CSS.escape(id)}"]`))
    return this.found.get(id)
  }

  /** A piece of another shape: a line laid otherwise, a frame as large as what is in it now. */
  private reshape(piece: Piece, put: (element: HTMLElement | SVGElement | null | undefined, values: Record<string, string>) => void): void {
    const element = this.of(piece.id)
    if (!element) return
    const { rect } = piece
    if (element instanceof HTMLElement) {
      if (!rect) return
      const boxed = ({ x, y, width, height }: Box, from = { x: 0, y: 0 }) => ({ left: `${x - from.x}px`, top: `${y - from.y}px`, width: `${width}px`, height: `${height}px` })
      put(element, boxed(rect))
      // The name of a frame around cards stands in it, cut where that is narrower now.
      if (piece.of === 'group') put(element.querySelector<HTMLElement>('.canvas-frame-name'), boxed(titleOf(piece), rect))
      return
    }
    const course = piece.items.find((item) => item.type === 'path')
    if (course) put(element.querySelector<SVGElement>('.canvas-line-hit'), { d: course.d })
    const hint = element.querySelector<SVGElement>('.hint-mark-line')
    if (hint) {
      const { x, y, scale } = hintPlaceOf(piece)
      put(hint, { transform: `translate(${x} ${y}) scale(${scale})` })
    }
    const label = wordsOf(piece).find((block) => block.part === 'label')?.box
    if (!label) return
    put(element.querySelector<SVGElement>('.canvas-label-hit'), { x: String(label.x), y: String(label.y), width: String(label.width), height: String(label.height) })
    put(element.querySelector<SVGElement>('.canvas-label-words'), { x: String(label.x), y: String(label.y + label.height * 0.75) })
  }
}

const read = (element: Element, name: string) => (element instanceof HTMLElement ? element.style.getPropertyValue(name) : element.getAttribute(name))
function write(element: Element, name: string, value: string | null) {
  if (element instanceof HTMLElement) element.style.setProperty(name, value)
  else if (value === null) element.removeAttribute(name)
  else element.setAttribute(name, value)
}
