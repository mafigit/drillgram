import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, kindChangeProblem } from '@drillgram/model'
import type { ModelObject, ObjectDetails, Workspace } from '@drillgram/model'
import AddObjectForm from '../../components/AddObjectForm.vue'
import { boxFormOf } from '../../components/canvas/boxForm'
import { SHAPE_LIBRARIES } from '../../components/canvas/kinds'
import type { Shape } from '../../components/canvas/kinds'
import { sysmlOfForm } from '../../components/canvas/sysmlForm'
import { umlOfForm } from '../../components/canvas/umlForm'
import { parseAgentTool } from '../../lib/agentTools'
import { kindMenu, kindOfShape, shapeLibraries, shapeMenu, shapeTabs, shapesFound } from '../shapeMenus'

// What "Add shape" and "Change kind…" offer (J53, J75, J76, J89, J117, J122), and what a shape makes. The
// components show it; the core's answer is compared with it (packages/core/js/__tests__/shapeMenus.spec.ts).

const ICONS = [
  { name: 'aws-aws-lambda', title: 'AWS Lambda', set: 'aws', licence: 'AWS' },
  { name: 'aws-amazon-aurora', title: 'Amazon Aurora', set: 'aws', licence: 'AWS' },
  { name: 'aws-group-region', title: 'Region', set: 'aws', licence: 'AWS' },
  { name: 'azure-table', title: 'Table', set: 'azure', licence: 'MIT' },
  { name: 'postgresql', title: 'PostgreSQL', set: 'brands', licence: 'CC0-1.0' },
]
const box = (id: string, more: Partial<ModelObject> = {}): ModelObject => ({ id, kind: 'box', name: id, ...more })
const holding = (...objects: ModelObject[]): Workspace => {
  const ws = emptyWorkspace()
  return { ...ws, model: { ...ws.model, objects } }
}
const drawnIn = (notation: 'c4' | 'umlState' | 'sysmlGeneral') => {
  const ws = emptyWorkspace()
  return { ...ws, views: ws.views.map((view) => ({ ...view, notation })) }
}

describe('what "Add shape" offers', () => {
  it('has the clouds’ libraries once the icons are there, before UML’s and SysML’s', () => {
    const names = (icons: typeof ICONS) => shapeLibraries(icons).map((library) => library.name)
    expect(names([]).slice(0, 7)).toEqual(['Basic', 'Flowchart', 'C4', 'Code', 'Network', 'UML', 'UML state'])
    expect(names(ICONS).slice(0, 8)).toEqual(['Basic', 'Flowchart', 'C4', 'Code', 'Network', 'AWS', 'Azure', 'UML'])
    const aws = shapeMenu(emptyWorkspace(), ROOT_VIEW_ID, ICONS).libraries.find((library) => library.name === 'AWS')!
    expect(aws.shapes).toEqual([
      { kind: 'box', label: 'Amazon Aurora', about: 'AWS · AWS', icon: 'aws-amazon-aurora', shape: 'icon', says: 'Add Amazon Aurora', add: { kind: 'box', shape: 'icon', icons: ['aws-amazon-aurora'] } },
      { kind: 'box', label: 'AWS Lambda', about: 'AWS · AWS', icon: 'aws-aws-lambda', shape: 'icon', says: 'Add AWS Lambda', add: { kind: 'box', shape: 'icon', icons: ['aws-aws-lambda'] } },
    ])
  })

  it('opens on the library of the view’s notation, else on the one picked last, with a tab for those at hand', () => {
    const on = (ws: Workspace, picked = {}) => {
      const { first, tabs } = shapeMenu(ws, ROOT_VIEW_ID, [], picked)
      return { first, tabs }
    }
    const free = { ...emptyWorkspace(), views: emptyWorkspace().views.map(({ notation: _, ...view }) => view) }
    expect(on(free)).toEqual({ first: 'Basic', tabs: ['Basic', 'C4'] })
    expect(on(free, { recent: ['Network', 'UML', 'Code', 'Flowchart'] })).toEqual({ first: 'Network', tabs: ['Basic', 'C4', 'Code', 'Network', 'UML'] })
    expect(on(drawnIn('umlState'), { recent: ['Network'] })).toEqual({ first: 'UML state', tabs: ['Basic', 'C4', 'Network', 'UML state'] })
    // UML has no tab on a C4 view, unless picked since it was opened.
    expect(on(drawnIn('c4'), { recent: ['UML', 'Code'] })).toEqual({ first: 'C4', tabs: ['Basic', 'C4', 'Code'] })
    expect(on(drawnIn('c4'), { recent: ['UML', 'Code'], here: ['UML'] })).toEqual({ first: 'UML', tabs: ['Basic', 'C4', 'Code', 'UML'] })
    // One that is there no more, a cloud's before its icons.
    expect(shapeTabs(shapeLibraries([]), undefined, { recent: ['AWS'] })).toEqual({ first: 'Basic', tabs: ['Basic', 'C4'] })
  })

  it('finds "trait" as Rust’s, and says the cloud of a shape of that name elsewhere too', () => {
    const [rust] = shapesFound([], 'trait')
    expect(rust).toMatchObject({ label: 'Rust trait', library: 'Code', says: 'Add Rust trait', add: { kind: 'code', technology: 'Rust trait' } })
    expect(shapesFound(ICONS, 'table').map((shape) => shape.says)).toEqual(expect.arrayContaining(['Add Table', 'Add Table (Azure)']))
    expect(shapesFound(ICONS, ' ')).toEqual([])
  })

  it.each(shapeMenu(emptyWorkspace(), ROOT_VIEW_ID, ICONS).libraries)('says of each shape of $name the box its form makes when only a name is typed, in the words of add_box', async ({ shapes }) => {
    const made = (kind: Shape['kind'], details: ObjectDetails) => {
      const ws = applyEvent(emptyWorkspace(), { type: 'objectAdded', view: ROOT_VIEW_ID, kind, name: 'It', details })
      return ws.model.objects[0]
    }
    for (const shape of shapes) {
      // As the editor does it: the form starts with the shape, what it holds is saved.
      const details = reactive(boxFormOf(shape))
      const form = mount(AddObjectForm, { props: { kind: shape.kind, name: 'It', details } })
      const saved = { ...details, uml: umlOfForm(details.uml) ?? undefined, sysml: sysmlOfForm(details.sysml) ?? undefined, ...(shape.shape === 'icon' && { icons: [shape.icon!] }) }
      form.unmount()
      const { args } = (await parseAgentTool({ name: 'add_box', args: { name: 'It', ...shape.add } })) as { args: { kind: Shape['kind']; name: string } & ObjectDetails }
      const { kind, name: _, ...given } = args
      expect(made(kind, given), shape.says).toEqual(made(shape.kind, saved))
    }
  })
})

describe('what "Change kind…" offers', () => {
  const said = (menu: ReturnType<typeof kindMenu>) => menu?.groups.map((group) => group.name)

  it('has the libraries in use, marks what the box is, and says why it cannot become what is refused', () => {
    const ws = holding(box('Shop', { kind: 'container', technology: 'Go' }), box('Part', { parent: 'Shop' }), box('Lambda', { shape: 'icon', icons: ['aws-aws-lambda'] }))
    const menu = kindMenu(ws, ROOT_VIEW_ID, ws.model.objects[0]!, () => ICONS)!
    expect(menu.title).toBe('Change the kind of "Shop"')
    expect(said(menu)).toEqual(['Basic', 'C4', 'AWS'])
    const all = menu.groups.flatMap((group) => group.shapes)
    expect(all.filter((shape) => shape.now).map((shape) => shape.says)).toEqual(['Container (C4)'])
    expect(all.find((shape) => shape.says === 'AWS Lambda (AWS)')).toMatchObject({ now: false, to: { kind: 'box', shape: 'icon', icon: 'aws-aws-lambda' } })
    for (const shape of all) expect(shape.problem, shape.says).toBe(shape.now ? undefined : kindChangeProblem(ws, 'Shop', kindOfShape(shape)))
  })

  it('says of each kind what the tool makes of the box, and offers none for a note and a port', async () => {
    const shapes = SHAPE_LIBRARIES.flatMap((library) => library.shapes).filter((shape) => shape.pin === undefined)
    const every = holding(box('Host'), box('It', { parent: 'Host' }), ...shapes.map((shape, at) => box(`o${at}`, { kind: shape.kind, ...(shape.shape && { shape: shape.shape }), ...(shape.technology && { technology: shape.technology }), ...(shape.uml && { uml: { metaclass: shape.uml, ...(shape.pseudostate && { kind: shape.pseudostate }) } }), ...(shape.sysml && { sysml: { metaclass: shape.sysml } }) } as Partial<ModelObject>)))
    const menu = kindMenu(every, ROOT_VIEW_ID, every.model.objects[1]!, () => [])!
    expect(said(menu)).toHaveLength(SHAPE_LIBRARIES.length)
    for (const { to, says } of menu.groups.flatMap((group) => group.shapes)) {
      await expect(parseAgentTool({ name: 'change_box_kind', args: { box_id: 'It', ...to } }), says).resolves.toBeDefined()
    }
    for (const none of [box('Note', { shape: 'stickyNote' }), box('Port', { uml: { metaclass: 'Port' } })]) expect(kindMenu(every, ROOT_VIEW_ID, none, () => [])).toBeUndefined()
  })

  it('offers a box kept as drawn (J181) every kind to convert it to', () => {
    const ws = holding(box('Drawn', { svg: { body: '<path/>', width: 1, height: 1 } } as unknown as Partial<ModelObject>))
    const menu = kindMenu(ws, ROOT_VIEW_ID, ws.model.objects[0]!, () => [])!
    expect(menu.title).toBe('Convert "Drawn" to a Drillgram shape')
    expect(menu.groups.flatMap((group) => group.shapes).some((shape) => shape.now || shape.problem !== undefined)).toBe(false)
  })
})
