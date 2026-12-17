import { describe, it, expect } from 'vitest'
import { describeEvent } from '../events'
import { DiagramFormatError, validateDiagram } from '../model'
import type { Diagram } from '../model'
import { svgDrawingProblem } from '../svgDrawing'
import type { SvgDrawing } from '../svgDrawing'
import { ROOT_VIEW_ID, changeKind, emptyWorkspace, importDiagram, kindChangeProblem, kindInWords, parseWorkspace, serializeWorkspace, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// A box kept as drawn (J181): what an import has no shape of ours for comes in with its figures as
// SVG, its card shows them, marked, until it is converted to a shape of ours. The figures are
// data, never markup: each is checked for its form, so nothing a drawing says runs in the page.

const DB: SvgDrawing = {
  width: 140,
  height: 140,
  parts: [
    { type: 'ellipse', cx: 70, cy: 18, rx: 70, ry: 18, stroke: 'currentColor', strokeWidth: 2 },
    { type: 'path', d: 'M0 18 L0 122 M140 18 L140 122', stroke: '#1971c2', dash: 'dashed' },
    { type: 'text', x: 25, y: 58, text: 'Orders DB', size: 20, colour: 'currentColor', align: 'left' },
    { type: 'image', x: 0, y: 0, width: 10, height: 10, href: 'data:image/png;base64,iVBORw0KGgo=' },
  ],
}

const drawnDiagram = (svg: unknown): Diagram => ({ level: 'context', elements: [{ id: 'db', kind: 'box', name: 'Orders DB', svg: svg as SvgDrawing }], relationships: [] })

/** A workspace with the box "Orders DB" kept as drawn, on the Overview. */
const drawn = (): Workspace => importDiagram(emptyWorkspace(), ROOT_VIEW_ID, drawnDiagram(DB), { db: { x: 0, y: 0, width: 140, height: 140 } })

describe('svgDrawingProblem', () => {
  it('takes paths, ellipses, texts and images, in their size', () => {
    expect(svgDrawingProblem(DB)).toBeUndefined()
  })

  it('refuses what could run or reach out in the page, and what is no drawing', () => {
    const withPart = (part: unknown) => ({ ...DB, parts: [part] })
    for (const bad of [
      undefined,
      { width: 10, height: 10 },
      { width: -1, height: 10, parts: [] },
      { width: Number.NaN, height: 10, parts: [] },
      withPart({ type: 'script', text: 'alert(1)' }),
      withPart({ type: 'path', d: 'M0 0 L10 10"/><script>alert(1)</script>' }),
      withPart({ type: 'path', d: 'M0 0', stroke: 'url(https://example.com/x)' }),
      withPart({ type: 'path', d: 'M0 0', fill: 'red;background:url(x)' }),
      withPart({ type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'https://example.com/tracker.png' }),
      withPart({ type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'javascript:alert(1)' }),
      withPart({ type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'data:text/html;base64,PHNjcmlwdD4=' }),
      withPart({ type: 'text', x: 0, y: 0, text: 'Hi', size: 0 }),
      withPart({ type: 'ellipse', cx: 0, cy: 0, rx: -1, ry: 1 }),
      withPart({ type: 'path', d: 'M0 0', dash: 'wavy' }),
    ]) {
      expect(svgDrawingProblem(bad), JSON.stringify(bad)).toEqual(expect.any(String))
    }
  })
})

describe('a box kept as drawn', () => {
  it('is checked as a diagram is read and as a workspace is saved', () => {
    expect(() => validateDiagram(drawnDiagram(DB))).not.toThrow()
    expect(() => validateDiagram(drawnDiagram({ ...DB, parts: [{ type: 'image', x: 0, y: 0, width: 1, height: 1, href: 'javascript:alert(1)' }] }))).toThrow(DiagramFormatError)
    const ws = drawn()
    validateWorkspace(ws)
    const bad = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => ({ ...o, svg: { ...DB, parts: [{ type: 'script' }] } })) } }
    expect(() => validateWorkspace(bad as unknown as Workspace)).toThrow(ws.model.objects[0]!.id)
  })

  it('comes onto a workspace with its drawing, kept over saving and loading', () => {
    const ws = drawn()
    expect(ws.model.objects).toEqual([expect.objectContaining({ name: 'Orders DB', kind: 'box', svg: DB })])
    expect(parseWorkspace(serializeWorkspace(ws)).model.objects[0]!.svg).toEqual(DB)
  })

  it('lies where the drawing has it, over another card too, and puts no card of the import out of its place', () => {
    const line: SvgDrawing = { width: 68, height: 8, parts: [{ type: 'path', d: 'M4 4 L64 4' }] }
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'notes', kind: 'box', name: 'Notes', shape: 'text' },
        { id: 'under', kind: 'box', name: 'Line', svg: line },
        { id: 'after', kind: 'box', name: 'After' },
      ],
      relationships: [],
    }
    const places = { notes: { x: 600, y: 260, width: 120, height: 40 }, under: { x: 596, y: 288, width: 68, height: 8 }, after: { x: 600, y: 300, width: 120, height: 40 } }
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram, places)
    validateWorkspace(ws)
    const view = ws.views[0]!
    const id = (name: string) => ws.model.objects.find((o) => o.name === name)!.id
    expect(view.positions[id('Notes')]).toEqual({ x: 600, y: 260 })
    expect(view.positions[id('Line')]).toEqual({ x: 596, y: 288 })
    expect(view.sizes?.[id('Line')]).toEqual({ width: 68, height: 8 })
    // A card of ours that lies on another still goes where it is free.
    expect(view.positions[id('After')]).not.toEqual({ x: 600, y: 300 })
  })

  it('lies with every card of a drawing where the drawing has it, where they lie on each other too', () => {
    // A drawing's places (Excalidraw, draw.io, Miro) are the drawing: a text over a box's edge, a
    // box on another as its shadow. None is moved.
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'back', kind: 'box', name: 'Back' },
        { id: 'front', kind: 'box', name: 'Front' },
        { id: 'words', kind: 'box', name: 'Words', shape: 'text' },
      ],
      relationships: [],
    }
    const places = { back: { x: 609, y: 309, width: 120, height: 60 }, front: { x: 600, y: 300, width: 120, height: 60 }, words: { x: 610, y: 350, width: 200, height: 30 } }
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram, places, {}, true)
    validateWorkspace(ws)
    const view = ws.views[0]!
    const id = (name: string) => ws.model.objects.find((o) => o.name === name)!.id
    expect(view.positions[id('Back')]).toEqual({ x: 609, y: 309 })
    expect(view.positions[id('Front')]).toEqual({ x: 600, y: 300 })
    expect(view.positions[id('Words')]).toEqual({ x: 610, y: 350 })
    // Without, the import makes each card clear of those before it, as before.
    const clear = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram, places)
    expect(clear.views[0]!.positions[clear.model.objects.find((o) => o.name === 'Front')!.id]).not.toEqual({ x: 600, y: 300 })
  })

  it('is a drawing in words, and no kind of ours yet: even the plain box is one to convert it to', () => {
    const ws = drawn()
    const box = ws.model.objects[0]!
    expect(kindInWords(box)).toBe('a drawing')
    expect(kindChangeProblem(ws, box.id, { kind: 'box' })).toBeUndefined()
  })

  it('converts to the shape picked, without its drawing, as one change the history names', () => {
    const ws = drawn()
    const id = ws.model.objects[0]!.id
    const after = changeKind(ws, id, { kind: 'box', shape: 'cylinder' })
    validateWorkspace(after)
    const box = after.model.objects[0]!
    expect(box).toMatchObject({ id, name: 'Orders DB', kind: 'box', shape: 'cylinder' })
    expect(box.svg).toBeUndefined()
    // Where it stands and how large stays.
    expect(after.views[0]!.positions[id]).toEqual(ws.views[0]!.positions[id])
    expect(describeEvent(ws, { type: 'objectKindChanged', object: id, kind: 'box', shape: 'cylinder' })).toBe('Changed "Orders DB" from a drawing to a cylinder')
    expect(changeKind(ws, id, { kind: 'person' }).model.objects[0]!.svg).toBeUndefined()
  })
})

// Text written in a drawing (J180): far out, its card shows it small, as the drawing does,
// where text of ours waits for the room to be read (J98).
describe('a drawing\'s text', () => {
  const notes = (drawnText: unknown): Diagram => ({ level: 'context', elements: [{ id: 'notes', kind: 'box', name: 'Requirements', description: '1\\. Upload files', drawnText: drawnText as true }], relationships: [] })

  it('comes onto a workspace marked as a drawing\'s, kept over saving and loading', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, notes(true), { notes: { x: 0, y: 0, width: 400, height: 220 } })
    expect(ws.model.objects).toEqual([expect.objectContaining({ name: 'Requirements', drawnText: true })])
    expect(parseWorkspace(serializeWorkspace(ws)).model.objects[0]!.drawnText).toBe(true)
  })

  it('is marked with true or not at all', () => {
    expect(() => validateDiagram(notes(true))).not.toThrow()
    expect(() => validateDiagram(notes('yes'))).toThrow(DiagramFormatError)
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, notes(true), {})
    const bad = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => ({ ...o, drawnText: 1 })) } }
    expect(() => validateWorkspace(bad as unknown as Workspace)).toThrow(ws.model.objects[0]!.id)
  })
})
