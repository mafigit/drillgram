import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, emptyWorkspace } from '@drillgram/model'
import type { ModelObject, Workspace } from '@drillgram/model'
import { KIND_LABEL, SHAPE_LIBRARIES, cardType, iconLibraries, isKindOf, kindLibraries, searchShapes } from '../kinds'

const found = (query: string) => searchShapes(SHAPE_LIBRARIES, query).map((shape) => `${shape.library}: ${shape.label}`)

describe('the search for shapes', () => {
  it('finds a shape by a part of its name, in any library, whatever the case', () => {
    // By its name first, then what says so of itself.
    expect(found('contain')).toEqual(['C4: Container', 'C4: Software System', 'C4: Component', 'C4: Deployment Node'])
    expect(found('PYTH')).toEqual(['Code: Python'])
    expect(found('box')[0]).toBe('Basic: Box')
    expect(found('database')).toEqual(['Basic: Database'])
    expect(found('queue')).toEqual(['Basic: Queue'])
  })

  it('finds a shape by what it is for, and every shape of a library by the library', () => {
    expect(found('role')).toEqual(['C4: Person'])
    // SysML's actor (SysML 7/10, J146) is a shape of its library too.
    expect(found('actor')).toEqual(['Code: Swift actor', 'UML: Actor', 'SysML: Actor', 'C4: Person'])
    // The device (#51) last.
    expect(found('c4')).toEqual(['C4: Person', 'C4: Software System', 'C4: Container', 'C4: Component', 'C4: Infrastructure Node', 'C4: Deployment Node', 'C4: Device'])
  })

  it('finds a language by what it has, as that: a trait is a Rust trait', () => {
    expect(found('trait')).toEqual(['Code: Rust trait'])
    const [shape] = searchShapes(SHAPE_LIBRARIES, 'trait')
    expect(shape).toMatchObject({ kind: 'code', technology: 'Rust trait' })
    expect(found('protocol')).toEqual(['Code: Python protocol', 'Code: Swift protocol'])
    // Every word has to be found.
    expect(found('go struct')).toEqual(['Code: Go struct'])
    expect(found('swift actor')).toEqual(['Code: Swift actor'])
  })

  it('finds nothing for nothing, and nothing for what no shape is', () => {
    expect(found('')).toEqual([])
    expect(found('   ')).toEqual([])
    expect(found('unicorn')).toEqual([])
  })
})

describe('the Network library', () => {
  it('has the shapes of a network drawing, each a box with an outline of its own', () => {
    const network = SHAPE_LIBRARIES.find((library) => library.name === 'Network')!
    expect(network.shapes.map((shape) => shape.label)).toEqual([
      'Router',
      'Switch',
      'Layer 3 switch',
      'Firewall',
      'Server',
      'Load balancer',
      'Network storage',
      'Wi-Fi access point',
      'Antenna',
      'Workstation',
      'Laptop',
      'Mobile device',
      'Printer',
      'Internet',
    ])
    expect(network.shapes.every((shape) => shape.kind === 'box' && shape.shape !== undefined)).toBe(true)
    // The internet is the cloud of the Basic library, under the name a network drawing gives it.
    expect(network.shapes.at(-1)).toMatchObject({ shape: 'cloud' })
  })

  it('is found by what its shapes are for', () => {
    expect(found('wifi')).toEqual(['Network: Wi-Fi access point'])
    expect(found('firewall')).toEqual(['Network: Firewall', 'C4: Infrastructure Node'])
    expect(found('router')).toEqual(['Network: Router'])
  })
})

describe('the libraries of the clouds', () => {
  const icons = [
    { name: 'aws-amazon-ec2', title: 'Amazon EC2', set: 'aws', licence: 'CC-BY-ND-2.0' },
    { name: 'aws-aws-lambda', title: 'AWS Lambda', set: 'aws', licence: 'CC-BY-ND-2.0' },
    { name: 'aws-group-region', title: 'Region', set: 'aws', licence: 'CC-BY-ND-2.0' },
    { name: 'gcp-cloud-run', title: 'Cloud Run', set: 'gcp', licence: 'Apache-2.0' },
    { name: 'k8s-pod', title: 'Pod', set: 'k8s', licence: 'Apache-2.0' },
    { name: 'azure-app-services', title: 'App Services', set: 'azure', licence: 'MIT' },
    { name: 'cf-r2', title: 'Cloudflare R2', set: 'cloudflare', licence: 'CC-BY-4.0' },
    { name: 'postgresql', title: 'PostgreSQL', set: 'brands', licence: 'CC0-1.0' },
  ]

  it('has one per cloud, in a fixed order, and no library of brands', () => {
    expect(iconLibraries(icons).map((library) => library.name)).toEqual(['AWS', 'Azure', 'Google Cloud', 'Kubernetes', 'Cloudflare'])
  })

  it('has each icon as a box with the shape Icon, by its name as people sort it, without the group icons of AWS', () => {
    const [aws] = iconLibraries(icons)
    expect(aws!.shapes).toEqual([
      { kind: 'box', label: 'Amazon EC2', about: 'AWS · CC-BY-ND-2.0', icon: 'aws-amazon-ec2', shape: 'icon' },
      { kind: 'box', label: 'AWS Lambda', about: 'AWS · CC-BY-ND-2.0', icon: 'aws-aws-lambda', shape: 'icon' },
    ])
  })

  it('is searched like the others', () => {
    expect(searchShapes(iconLibraries(icons), 'run').map((shape) => `${shape.library}: ${shape.label}`)).toEqual(['Google Cloud: Cloud Run'])
  })
})

describe('the infrastructure node of C4 (J82)', () => {
  it('is in the C4 library beside the other elements, found as "infrastructure" and as a load balancer', () => {
    const c4 = SHAPE_LIBRARIES.find((library) => library.name === 'C4')!
    // The device (#51) is a container drawn as a device, last.
    expect(c4.shapes.map((shape) => shape.kind)).toEqual(['person', 'softwareSystem', 'container', 'component', 'infrastructureNode', 'deploymentNode', 'container'])
    expect(KIND_LABEL.infrastructureNode).toBe('Infrastructure Node')
    expect(found('infrastructure')).toEqual(['C4: Infrastructure Node'])
    expect(found('load balancer')).toEqual(['Network: Load balancer', 'C4: Infrastructure Node'])
  })

  it('says on its card what it is, with its technology', () => {
    expect(cardType({ kind: 'infrastructureNode', external: false, technology: 'nginx' })).toBe('Infrastructure node: nginx')
    expect(cardType({ kind: 'infrastructureNode', external: false })).toBe('Infrastructure node')
  })
})

describe('the device (#51)', () => {
  it('is in the C4 library as a container drawn as a device, and in Basic as a box', () => {
    const c4 = SHAPE_LIBRARIES.find((library) => library.name === 'C4')!
    expect(c4.shapes.at(-1)).toMatchObject({ kind: 'container', label: 'Device', shape: 'device' })
    const basic = SHAPE_LIBRARIES.find((library) => library.name === 'Basic')!
    expect(basic.shapes.at(-1)).toMatchObject({ kind: 'box', label: 'Device', shape: 'device' })
    expect(found('device')).toEqual(expect.arrayContaining(['Basic: Device', 'C4: Device']))
    expect(found('smart lock')).toEqual(['Basic: Device', 'C4: Device'])
  })
})

describe('the kinds a box can be changed to (#58)', () => {
  const sketch = (): Workspace => addObject(addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Staff'), ROOT_VIEW_ID, 'box', 'Admin')
  const names = (ws: Workspace, notation?: Parameters<typeof kindLibraries>[1]) => kindLibraries(ws, notation, SHAPE_LIBRARIES).map((library) => library.name)
  const shape = (library: string, label: string) => SHAPE_LIBRARIES.find((l) => l.name === library)!.shapes.find((s) => s.label === label)!
  const box = (fields: Partial<ModelObject>): ModelObject => ({ id: 'X', name: 'X', kind: 'box', ...fields })

  it('offers Basic and C4 always, and every other library only where the workspace uses it, UML last', () => {
    expect(names(sketch())).toEqual(['Basic', 'C4'])
    let ws = addObject(sketch(), ROOT_VIEW_ID, 'box', 'Decide', { shape: 'manualInput' })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'code', 'Trip', { technology: 'Rust struct' })
    expect(names(ws)).toEqual(['Basic', 'Flowchart', 'C4', 'Code', 'UML'])
    // The open view's notation brings its library along.
    expect(names(sketch(), 'umlState')).toEqual(['Basic', 'C4', 'UML state'])
  })

  it('offers SysML where the workspace uses it or the view is drawn in its notation, after the other libraries', () => {
    expect(names(sketch(), 'sysmlGeneral')).toEqual(['Basic', 'C4', 'SysML'])
    let ws = addObject(sketch(), ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: { metaclass: 'PartDefinition' } })
    expect(names(ws)).toEqual(['Basic', 'C4', 'SysML'])
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Decide', { shape: 'manualInput' })
    expect(names(ws)).toEqual(['Basic', 'Flowchart', 'C4', 'UML', 'SysML'])
  })

  it('knows the SysML shape a box is now', () => {
    expect(isKindOf(box({ sysml: { metaclass: 'PartDefinition' } }), shape('SysML', 'Part def'))).toBe(true)
    expect(isKindOf(box({ sysml: { metaclass: 'PartUsage' } }), shape('SysML', 'Part def'))).toBe(false)
    expect(isKindOf(box({ sysml: { metaclass: 'PartDefinition' } }), shape('Basic', 'Box'))).toBe(false)
    expect(isKindOf(box({ shape: 'folder', sysml: { metaclass: 'Package' } }), shape('SysML', 'Package'))).toBe(true)
  })

  it('knows the shape a box is now, outline and UML included', () => {
    expect(isKindOf(box({}), shape('Basic', 'Box'))).toBe(true)
    expect(isKindOf(box({ shape: 'cylinder' }), shape('Basic', 'Box'))).toBe(false)
    expect(isKindOf(box({ kind: 'container' }), shape('C4', 'Container'))).toBe(true)
    expect(isKindOf(box({ kind: 'container', shape: 'device' }), shape('C4', 'Container'))).toBe(false)
    expect(isKindOf(box({ kind: 'container', shape: 'device' }), shape('C4', 'Device'))).toBe(true)
    expect(isKindOf(box({ kind: 'person', uml: { metaclass: 'Actor' } }), shape('C4', 'Person'))).toBe(false)
    expect(isKindOf(box({ kind: 'person', uml: { metaclass: 'Actor' } }), shape('UML', 'Actor'))).toBe(true)
    expect(isKindOf(box({ kind: 'code', technology: 'Rust trait' }), shape('Code', 'Rust'))).toBe(true)
    expect(isKindOf(box({ kind: 'code', technology: 'Rust trait' }), shape('Code', 'Go'))).toBe(false)
  })
})
